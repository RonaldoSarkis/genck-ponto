import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { beforeAll, describe, expect, it } from 'vitest';
import { lerAfd } from '../src/afd/parser';
import { BASE, entrar, req, SENHA } from './cliente';

const URL_BANCO = process.env.URL_BANCO_TESTE!;
let gestor: string;
let colaborador: string;
let gestorOutro: string;
let empresaId: string;
const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

beforeAll(async () => {
  const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
  const base = await prisma.usuario.findUniqueOrThrow({ where: { email: 'admin@genck.local' } });
  const outro = await prisma.usuario.findUniqueOrThrow({ where: { email: 'admin@outro.local' } });
  empresaId = (await prisma.empresa.findFirstOrThrow({ where: { clienteId: base.clienteId, cnpj: '11222333000181' } })).id;
  const senhaHash = await argon2.hash(SENHA);
  await prisma.usuario.createMany({
    data: [
      { clienteId: base.clienteId, nome: 'Gestor Fiscal', email: 'gestor.fiscal@genck.local', perfil: 'GESTOR', senhaHash },
      { clienteId: outro.clienteId, nome: 'Gestor Fiscal Outro', email: 'gestor.fiscal@outro.local', perfil: 'GESTOR', senhaHash },
    ],
  });
  await prisma.$disconnect();
  gestor = (await entrar('gestor.fiscal@genck.local')).token;
  colaborador = (await entrar('colaborador@genck.local')).token;
  gestorOutro = (await entrar('gestor.fiscal@outro.local')).token;
});

const baixar = async (caminho: string, token: string) => {
  const r = await fetch(BASE + caminho, { headers: { Authorization: `Bearer ${token}` } });
  return { status: r.status, tipo: r.headers.get('content-type'), disposicao: r.headers.get('content-disposition'), texto: Buffer.from(await r.arrayBuffer()).toString('latin1') };
};

describe('arquivos fiscais da Portaria 671', () => {
  it('AFD do REP-P traz as marcações do aplicativo com hash e o leitor do sistema aceita', async () => {
    // 400 = outro teste já registrou ponto há menos de 1 minuto: a marcação de hoje existe do mesmo jeito.
    expect([201, 400]).toContain((await req('POST', '/marcacoes/registrar', { token: colaborador, corpo: { origem: 'APP' } })).status);
    const r = await baixar(`/arquivos-fiscais/afd/${empresaId}?inicio=${hoje}&fim=${hoje}`, gestor);
    expect(r.status).toBe(200);
    expect(r.tipo).toContain('ISO-8859-1');
    expect(r.disposicao).toMatch(/attachment; filename="AFD_REP-P_11222333000181_/);
    const linhas = r.texto.split('\r\n');
    expect(linhas[0]).toHaveLength(302);
    const tipo7 = linhas.filter((l) => l.charAt(9) === '7');
    expect(tipo7.length).toBeGreaterThan(0);
    expect(tipo7.every((l) => l.length === 137 && /[0-9a-f]{64}$/.test(l))).toBe(true);
    expect(tipo7.every((l) => ['01', '02'].includes(l.slice(70, 72)))).toBe(true);
    const lido = lerAfd(r.texto);
    expect(lido).toMatchObject({ invalidas: 0, assinado: true });
  });

  it('AEJ com registros obrigatórios, trailer e assinatura', async () => {
    const r = await baixar(`/arquivos-fiscais/aej/${empresaId}?inicio=2026-11-01&fim=2026-11-30`, gestor);
    expect(r.status).toBe(200);
    const linhas = r.texto.trimEnd().split('\r\n');
    expect(linhas[0]).toMatch(/^01\|1\|11222333000181\|\|\|.+\|2026-11-01\|2026-11-30\|\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00-0300\|002$/);
    expect(linhas.some((l) => l.startsWith('02|1|3|'))).toBe(true);
    expect(linhas.some((l) => l.startsWith('03|') && l.includes('|52998224725|'))).toBe(true);
    expect(linhas.some((l) => l.startsWith('07|'))).toBe(true);
    const trailer = linhas[linhas.length - 2].split('|');
    expect(trailer[0]).toBe('99');
    for (const [i, t] of ['01', '02', '03', '04', '05', '06', '07', '08'].entries()) {
      expect(Number(trailer[i + 1])).toBe(linhas.filter((l) => l.startsWith(`${t}|`)).length);
    }
    expect(linhas[linhas.length - 1].trim()).toBe('ASSINATURA_DIGITAL_EM_ARQUIVO_P7S');
  });

  it('permissões, isolamento e limites', async () => {
    expect((await baixar(`/arquivos-fiscais/aej/${empresaId}?inicio=2026-11-01&fim=2026-11-30`, colaborador)).status).toBe(403);
    expect((await baixar(`/arquivos-fiscais/afd/${empresaId}?inicio=2026-11-01&fim=2026-11-30`, gestorOutro)).status).toBe(404);
    expect((await baixar(`/arquivos-fiscais/aej/${empresaId}?inicio=2026-01-01&fim=2026-11-30`, gestor)).status).toBe(400);
    expect((await baixar(`/arquivos-fiscais/aej/${empresaId}?inicio=${hoje}&fim=${hoje}`, gestor)).status).toBe(400);
  });
});
