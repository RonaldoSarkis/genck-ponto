import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { beforeAll, describe, expect, it } from 'vitest';
import { entrar, req, SENHA } from './cliente';

const URL_BANCO = process.env.URL_BANCO_TESTE!;
let admin: string;
let adminId: string;
const provisorias: string[] = [];

beforeAll(async () => {
  // Administrador próprio deste arquivo (os outros testes gastam os códigos do admin padrão).
  const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
  const base = await prisma.usuario.findUniqueOrThrow({ where: { email: 'admin@genck.local' } });
  const u = await prisma.usuario.create({
    data: { clienteId: base.clienteId, nome: 'Admin Usuarios', email: 'admin.usuarios@genck.local', perfil: 'ADMIN', senhaHash: await argon2.hash(SENHA) },
  });
  adminId = u.id;
  await prisma.$disconnect();
  admin = (await entrar('admin.usuarios@genck.local')).token;
});

describe('gestão de usuários', () => {
  it('só administradores acessam', async () => {
    const { token } = await entrar('colaborador@genck.local');
    expect((await req('GET', '/usuarios', { token })).status).toBe(403);
  });

  it('lista sem expor hash de senha nem segredo do MFA', async () => {
    const r = await req('GET', '/usuarios', { token: admin });
    expect(r.status).toBe(200);
    const texto = JSON.stringify(r.corpo);
    expect(texto).not.toMatch(/senhaHash|argon2|mfaSegredo|mfaCodigos/);
    expect(r.corpo.some((u: { email: string }) => u.email === 'admin@outro.local')).toBe(false);
  });

  it('cria acesso com senha provisória que obriga a troca no primeiro login', async () => {
    const c = await req('POST', '/usuarios', { token: admin, corpo: { nome: 'Gestora Nova', email: 'gestora@genck.local', perfil: 'GESTOR' } });
    expect(c.status).toBe(201);
    const provisoria: string = c.corpo.senhaProvisoria;
    provisorias.push(provisoria);
    expect(provisoria).toMatch(/^[A-Za-z2-9]{4}(-[A-Za-z2-9]{4}){3}$/);

    const login = await req('POST', '/auth/login', { corpo: { email: 'gestora@genck.local', senha: provisoria } });
    expect(login.status).toBe(200);
    expect(login.corpo.usuario.trocarSenha).toBe(true);
    const t = login.corpo.token;
    const bloqueado = await req('GET', '/colaboradores', { token: t });
    expect(bloqueado.status).toBe(403);
    expect(bloqueado.corpo.codigo).toBe('TROCA_SENHA_OBRIGATORIA');
    // nem o MFA pode ser configurado antes da troca
    expect((await req('POST', '/auth/mfa/configurar', { token: t })).status).toBe(403);

    // política de senha
    const fraca = await req('POST', '/auth/senha', { token: t, corpo: { senhaAtual: provisoria, novaSenha: 'gestora12345' } });
    expect(fraca.status).toBe(400);
    const errada = await req('POST', '/auth/senha', { token: t, corpo: { senhaAtual: 'nao-e-esta', novaSenha: 'ventania sobre o morro azul' } });
    expect(errada.status).toBe(401);

    const ok = await req('POST', '/auth/senha', { token: t, corpo: { senhaAtual: provisoria, novaSenha: 'ventania sobre o morro azul' } });
    expect(ok.status).toBe(200);
    expect(ok.corpo.usuario.trocarSenha).toBe(false);
    expect(ok.corpo.usuario.mfaPendente).toBe(true);
    // o token antigo foi encerrado
    expect((await req('GET', '/auth/me', { token: t })).status).toBe(401);
    // a senha provisória não vale mais
    expect((await req('POST', '/auth/login', { corpo: { email: 'gestora@genck.local', senha: provisoria } })).status).toBe(401);
  });

  it('não aceita e-mail repetido nem colaborador sem vínculo', async () => {
    expect((await req('POST', '/usuarios', { token: admin, corpo: { nome: 'Xavier', email: 'gestora@genck.local', perfil: 'GESTOR' } })).status).toBe(409);
    expect((await req('POST', '/usuarios', { token: admin, corpo: { nome: 'Sem Vinculo', email: 'sv@genck.local', perfil: 'COLABORADOR' } })).status).toBe(400);
  });

  it('não deixa vincular colaborador de outro cliente', async () => {
    const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
    const deB = await prisma.colaborador.findFirstOrThrow({ where: { nome: 'Pessoa de Outro Cliente' } });
    const userB = await prisma.usuario.findUniqueOrThrow({ where: { email: 'admin@outro.local' } });
    await prisma.$disconnect();
    expect((await req('POST', '/usuarios', { token: admin, corpo: { nome: 'Intruso', email: 'intruso@genck.local', perfil: 'COLABORADOR', colaboradorId: deB.id } })).status).toBe(404);
    expect((await req('PATCH', `/usuarios/${userB.id}`, { token: admin, corpo: { ativo: false } })).status).toBe(404);
    expect((await req('POST', `/usuarios/${userB.id}/redefinir-senha`, { token: admin })).status).toBe(404);
  });

  it('admin não rebaixa nem desativa a si mesmo, e não redefine a própria senha por aqui', async () => {
    expect((await req('PATCH', `/usuarios/${adminId}`, { token: admin, corpo: { perfil: 'GESTOR' } })).status).toBe(403);
    expect((await req('PATCH', `/usuarios/${adminId}`, { token: admin, corpo: { ativo: false } })).status).toBe(403);
    expect((await req('POST', `/usuarios/${adminId}/redefinir-senha`, { token: admin })).status).toBe(403);
  });

  it('desativar ou mudar perfil encerra as sessões na hora; redefinir senha invalida a antiga', async () => {
    const lista = (await req('GET', '/usuarios', { token: admin })).corpo as Array<{ id: string; email: string }>;
    const colab = lista.find((u) => u.email === 'colaborador@genck.local')!;
    const s = await entrar('colaborador@genck.local');
    expect((await req('PATCH', `/usuarios/${colab.id}`, { token: admin, corpo: { ativo: false } })).status).toBe(200);
    expect((await req('GET', '/auth/me', { token: s.token })).status).toBe(401);
    expect((await req('POST', '/auth/login', { corpo: { email: 'colaborador@genck.local', senha: SENHA } })).status).toBe(401);
    expect((await req('PATCH', `/usuarios/${colab.id}`, { token: admin, corpo: { ativo: true } })).status).toBe(200);

    const r = await req('POST', `/usuarios/${colab.id}/redefinir-senha`, { token: admin });
    expect(r.status).toBe(200);
    provisorias.push(r.corpo.senhaProvisoria);
    expect((await req('POST', '/auth/login', { corpo: { email: 'colaborador@genck.local', senha: SENHA } })).status).toBe(401);
    const novo = await req('POST', '/auth/login', { corpo: { email: 'colaborador@genck.local', senha: r.corpo.senhaProvisoria } });
    expect(novo.corpo.usuario.trocarSenha).toBe(true);
    // devolve a senha original para os demais testes
    const volta = await req('POST', '/auth/senha', { token: novo.corpo.token, corpo: { senhaAtual: r.corpo.senhaProvisoria, novaSenha: SENHA } });
    expect(volta.status).toBe(200);
  });

  it('ações ficam na auditoria e nos eventos, sem a senha provisória', async () => {
    const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
    const tipos = (await prisma.eventoSeguranca.groupBy({ by: ['tipo'] })).map((t) => t.tipo);
    const tudo = JSON.stringify([await prisma.eventoSeguranca.findMany(), await prisma.auditoria.findMany()]);
    await prisma.$disconnect();
    expect(tipos).toEqual(expect.arrayContaining(['USUARIO_CRIADO', 'USUARIO_ALTERADO', 'SENHA_REDEFINIDA', 'SENHA_ALTERADA']));
    expect(provisorias).toHaveLength(2);
    for (const p of provisorias) expect(tudo).not.toContain(p);
  });
});
