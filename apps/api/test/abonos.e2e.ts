import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { beforeAll, describe, expect, it } from 'vitest';
import { entrar, req, SENHA } from './cliente';

const URL_BANCO = process.env.URL_BANCO_TESTE!;
let token: string;
let anaId: string;
let deB: string;

beforeAll(async () => {
  const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
  const base = await prisma.usuario.findUniqueOrThrow({ where: { email: 'admin@genck.local' } });
  await prisma.usuario.create({ data: { clienteId: base.clienteId, nome: 'Gestor Abonos', email: 'gestor.abonos@genck.local', perfil: 'GESTOR', senhaHash: await argon2.hash(SENHA) } });
  anaId = (await prisma.colaborador.findFirstOrThrow({ where: { nome: 'Ana Souza' } })).id;
  deB = (await prisma.colaborador.findFirstOrThrow({ where: { nome: 'Pessoa de Outro Cliente' } })).id;
  await prisma.$disconnect();
  token = (await entrar('gestor.abonos@genck.local')).token;
});

const dia = async (data: string) => (await req('GET', `/cartao-ponto/${anaId}?inicio=${data}&fim=${data}`, { token })).corpo.dias[0];

describe('justificativas e abonos', () => {
  it('cria a lista padrão no primeiro acesso', async () => {
    const r = await req('GET', '/justificativas', { token });
    expect(r.corpo.map((j: { nome: string }) => j.nome)).toContain('Atestado médico');
  });

  it('atestado abona o dia; cancelar devolve a falta; cancelar de novo é recusado', async () => {
    const atestado = (await req('GET', '/justificativas', { token })).corpo.find((j: { nome: string }) => j.nome === 'Atestado médico');
    expect((await dia('2026-10-05')).apuracao.situacao).toBe('FALTA');
    const l = await req('POST', '/abonos', { token, corpo: { colaboradorId: anaId, justificativaId: atestado.id, dataInicio: '2026-10-05', dataFim: '2026-10-06', observacao: 'Atestado de 2 dias' } });
    expect(l.status).toBe(201);
    expect(l.corpo.dias).toBe(2);
    const d = await dia('2026-10-05');
    expect(d.apuracao).toMatchObject({ situacao: 'ABONADO', abonadoMin: 480, debitoMin: 0 });
    expect(d.abonos[0].justificativa).toBe('Atestado médico');

    expect((await req('POST', `/abonos/${d.abonos[0].id}/cancelar`, { token })).status).toBe(204);
    expect((await dia('2026-10-05')).apuracao.situacao).toBe('FALTA');
    expect((await req('POST', `/abonos/${d.abonos[0].id}/cancelar`, { token })).status).toBe(409);
  });

  it('valida período, horário e isolamento entre clientes', async () => {
    const j = (await req('GET', '/justificativas', { token })).corpo[0];
    const base = { colaboradorId: anaId, justificativaId: j.id };
    expect((await req('POST', '/abonos', { token, corpo: { ...base, dataInicio: '2026-01-01', dataFim: '2026-03-01' } })).status).toBe(400);
    expect((await req('POST', '/abonos', { token, corpo: { ...base, dataInicio: '2026-10-07', inicio: '10:00', fim: '09:00' } })).status).toBe(400);
    expect((await req('POST', '/abonos', { token, corpo: { ...base, dataInicio: '2026-10-07', inicio: '10:00' } })).status).toBe(400);
    expect((await req('POST', '/abonos', { token, corpo: { ...base, colaboradorId: deB, dataInicio: '2026-10-07' } })).status).toBe(404);
  });

  it('abono não pode ser apagado nem alterado no banco, só cancelado uma vez', async () => {
    const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
    const a = await prisma.abono.findFirstOrThrow({ where: { canceladoEm: null } });
    await expect(prisma.abono.delete({ where: { id: a.id } })).rejects.toThrow(/não podem ser excluídos/);
    await expect(prisma.abono.update({ where: { id: a.id }, data: { data: new Date('2020-01-01') } })).rejects.toThrow(/só podem ser cancelados/);
    await prisma.$disconnect();
  });

  it('cartão com período enorme na URL não derruba o servidor', async () => {
    const r = await req('GET', `/cartao-ponto/${anaId}?inicio=1000-01-01&fim=9999-12-31`, { token });
    expect(r.status).toBe(200);
    expect(r.corpo.dias.length).toBeLessThanOrEqual(62);
  });
});

describe('relatórios', () => {
  it('resumo e espelhos trazem só colaboradores do próprio cliente e respeitam o limite de período', async () => {
    const r = await req('GET', '/relatorios/resumo?inicio=2026-10-01&fim=2026-10-31', { token });
    expect(r.status).toBe(200);
    expect(r.corpo.linhas.length).toBeGreaterThan(0);
    expect(JSON.stringify(r.corpo)).not.toContain('Pessoa de Outro Cliente');
    const so = await req('GET', `/relatorios/espelhos?inicio=2026-10-01&fim=2026-10-31&colaboradorIds=${deB}`, { token });
    expect(so.corpo).toEqual([]);
    const um = await req('GET', `/relatorios/espelhos?inicio=2026-10-01&fim=2026-10-31&colaboradorIds=${anaId}`, { token });
    expect(um.corpo).toHaveLength(1);
    expect(um.corpo[0].dias).toHaveLength(31);
    expect((await req('GET', '/relatorios/resumo?inicio=2026-01-01&fim=2026-12-31', { token })).status).toBe(400);
    const { token: colab } = await entrar('colaborador@genck.local');
    expect((await req('GET', '/relatorios/resumo?inicio=2026-10-01&fim=2026-10-31', { token: colab })).status).toBe(403);
  });
});
