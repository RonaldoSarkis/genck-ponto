import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { req, SENHA } from './cliente';
import { smtpFalso } from './smtp-falso';

const URL_BANCO = process.env.URL_BANCO_TESTE!;
const smtp = smtpFalso(2525);
const EMAIL = 'colaborador@genck.local';

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function ultimoLink(para: string) {
  for (let i = 0; i < 40; i++) {
    const m = [...smtp.mensagens].reverse().find((x) => x.para === para);
    if (m) {
      // quoted-printable pode quebrar linhas com "=" no fim
      const texto = m.dados.replace(/=\n/g, '').replace(/=3D/g, '=');
      return /\/redefinir-senha#t=([A-Za-z0-9_-]+)/.exec(texto)?.[1] ?? null;
    }
    await esperar(100);
  }
  return null;
}

beforeAll(() => esperar(100));
afterAll(() => smtp.fechar());

describe('esqueci minha senha', () => {
  it('a tela de login sabe que a recuperação por e-mail está ligada', async () => {
    expect((await req('GET', '/auth/recuperar')).corpo).toEqual({ recuperacaoPorEmail: true });
  });

  it('responde igual para e-mail existente e inexistente; só o existente recebe o link', async () => {
    const a = await req('POST', '/auth/recuperar', { corpo: { email: 'ninguem@genck.local' } });
    const b = await req('POST', '/auth/recuperar', { corpo: { email: EMAIL } });
    expect(a.status).toBe(202);
    expect(b.status).toBe(202);
    expect(a.corpo).toEqual(b.corpo);
    expect(await ultimoLink(EMAIL)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(smtp.mensagens.some((m) => m.para === 'ninguem@genck.local')).toBe(false);
  });

  it('o banco guarda só o hash do token', async () => {
    const token = (await ultimoLink(EMAIL))!;
    const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
    const todos = JSON.stringify(await prisma.redefinicaoSenha.findMany());
    await prisma.$disconnect();
    expect(todos).not.toContain(token);
  });

  it('link troca a senha uma única vez, encerra sessões e exige senha forte', async () => {
    const login = await req('POST', '/auth/login', { corpo: { email: EMAIL, senha: SENHA } });
    const token = (await ultimoLink(EMAIL))!;
    expect((await req('POST', '/auth/recuperar/confirmar', { corpo: { token, novaSenha: 'curta' } })).status).toBe(400);
    expect((await req('POST', '/auth/recuperar/confirmar', { corpo: { token, novaSenha: 'nuvem rasteira no quintal' } })).status).toBe(204);
    expect((await req('POST', '/auth/recuperar/confirmar', { corpo: { token, novaSenha: 'outra frase bem comprida' } })).status).toBe(400);
    expect((await req('GET', '/auth/me', { token: login.corpo.token })).status).toBe(401);
    expect((await req('POST', '/auth/login', { corpo: { email: EMAIL, senha: SENHA } })).status).toBe(401);
    expect((await req('POST', '/auth/login', { corpo: { email: EMAIL, senha: 'nuvem rasteira no quintal' } })).status).toBe(200);
  });

  it('pedido novo invalida o link anterior; token inventado é recusado', async () => {
    // limpa antes: sem isso, o link do teste anterior podia ser lido como "primeiro"
    // e o e-mail atrasado do primeiro pedido como "segundo"
    smtp.mensagens.length = 0;
    await req('POST', '/auth/recuperar', { corpo: { email: EMAIL } });
    const primeiro = await ultimoLink(EMAIL);
    smtp.mensagens.length = 0;
    await req('POST', '/auth/recuperar', { corpo: { email: EMAIL } });
    const segundo = await ultimoLink(EMAIL);
    expect(segundo).not.toBe(primeiro);
    expect((await req('POST', '/auth/recuperar/confirmar', { corpo: { token: primeiro, novaSenha: 'frase longa de teste aqui' } })).status).toBe(400);
    expect((await req('POST', '/auth/recuperar/confirmar', { corpo: { token: 'x'.repeat(43), novaSenha: 'frase longa de teste aqui' } })).status).toBe(400);
    // devolve a senha original para os demais testes
    expect((await req('POST', '/auth/recuperar/confirmar', { corpo: { token: segundo, novaSenha: SENHA } })).status).toBe(204);
  });

  it('limita pedidos: no máximo 3 links por hora para a mesma conta (o limite por IP fica alto só nos testes)', async () => {
    smtp.mensagens.length = 0;
    for (let i = 0; i < 2; i++) await req('POST', '/auth/recuperar', { corpo: { email: EMAIL } });
    await esperar(1500);
    // já houve 3 pedidos na última hora antes destes: nenhum e-mail novo
    expect(smtp.mensagens.filter((m) => m.para === EMAIL)).toHaveLength(0);
  });
});
