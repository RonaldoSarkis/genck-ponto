import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { beforeAll, describe, expect, it } from 'vitest';
import { entrar, req, SENHA } from './cliente';

const URL_BANCO = process.env.URL_BANCO_TESTE!;
let gestor: string;
let colaborador: string;
let brunoId: string;
let deB: string;

beforeAll(async () => {
  const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
  const base = await prisma.usuario.findUniqueOrThrow({ where: { email: 'admin@genck.local' } });
  await prisma.usuario.create({
    data: { clienteId: base.clienteId, nome: 'Gestor Afastamentos', email: 'gestor.afast@genck.local', perfil: 'GESTOR', senhaHash: await argon2.hash(SENHA) },
  });
  brunoId = (await prisma.colaborador.findFirstOrThrow({ where: { nome: 'Bruno Lima' } })).id;
  deB = (await prisma.colaborador.findFirstOrThrow({ where: { nome: 'Pessoa de Outro Cliente' } })).id;
  await prisma.$disconnect();
  gestor = (await entrar('gestor.afast@genck.local')).token;
  colaborador = (await entrar('colaborador@genck.local')).token;
});

const criar = (corpo: object, token = gestor) => req('POST', '/afastamentos', { token, corpo: { colaboradorId: brunoId, ...corpo } });

describe('afastamentos e férias', () => {
  it('licença tira a jornada dos dias: sem falta e sem débito', async () => {
    const r = await criar({ tipo: 'LICENCA_MEDICA', inicio: '2026-10-05', fim: '2026-10-20', observacao: 'CID J11 - não deveria ir para a auditoria' });
    expect(r.status).toBe(201);
    const cartao = (await req('GET', `/cartao-ponto/${brunoId}?inicio=2026-10-04&fim=2026-10-21`, { token: gestor })).corpo;
    const d = (data: string) => cartao.dias.find((x: { data: string }) => x.data === data);
    expect(d('2026-10-06')).toMatchObject({ afastamento: { tipo: 'LICENCA_MEDICA' }, apuracao: { situacao: 'AFASTADO', previstoMin: 0, debitoMin: 0 } });
    expect(d('2026-10-21').apuracao.situacao).toBe('FALTA');
    expect(cartao.totais).toMatchObject({ diasAfastado: 16 });

    const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
    const aud = await prisma.auditoria.findMany({ where: { entidadeId: r.corpo.id } });
    expect(aud).toHaveLength(1);
    expect(JSON.stringify(aud)).not.toMatch(/CID/);
    await prisma.$disconnect();
  });

  it('recusa período sobreposto, invertido, antes da admissão e de outro cliente', async () => {
    expect((await criar({ tipo: 'OUTRO', inicio: '2026-10-20', fim: '2026-10-22' })).status).toBe(409);
    expect((await criar({ tipo: 'OUTRO', inicio: '2026-10-25', fim: '2026-10-22' })).status).toBe(400);
    expect((await criar({ tipo: 'OUTRO', inicio: '2020-01-01', fim: '2020-01-02' })).status).toBe(400);
    expect((await criar({ tipo: 'OUTRO', inicio: '2026-10-25', fim: '2036-10-22' })).status).toBe(400);
    expect((await criar({ colaboradorId: deB, tipo: 'OUTRO', inicio: '2026-10-25', fim: '2026-10-26' })).status).toBe(404);
  });

  it('férias seguem a CLT: início, frações e saldo do período aquisitivo', async () => {
    const antes = (await req('GET', `/afastamentos/ferias/${brunoId}`, { token: gestor })).corpo;
    expect(antes.periodos[0]).toMatchObject({ inicio: '2025-01-02', fim: '2026-01-01', limiteConcessivo: '2027-01-01', saldo: 30, emAquisicao: false });

    const sexta = await criar({ tipo: 'FERIAS', inicio: '2026-11-06', fim: '2026-11-20' });
    expect(sexta.status).toBe(400);
    expect(sexta.corpo.message).toMatch(/2 dias que antecedem/);
    expect((await criar({ tipo: 'FERIAS', inicio: '2026-11-03', fim: '2026-11-06' })).status).toBe(400); // 4 dias

    const ok = await criar({ tipo: 'FERIAS', inicio: '2026-11-03', fim: '2026-11-12' });
    expect(ok.status).toBe(201);
    expect(ok.corpo.aquisitivoInicio.slice(0, 10)).toBe('2025-01-02');
    const dez = await criar({ tipo: 'FERIAS', inicio: '2026-11-16', fim: '2026-11-25' });
    expect(dez.status).toBe(400);
    expect(dez.corpo.message).toMatch(/14 dias/);

    const depois = (await req('GET', `/afastamentos/ferias/${brunoId}`, { token: gestor })).corpo;
    expect(depois.periodos[0]).toMatchObject({ gozados: 10, saldo: 20, fracoes: 1 });
  });

  it('cancelar devolve o saldo; não cancela duas vezes; banco de dados bloqueia apagar e alterar', async () => {
    const lista = (await req('GET', `/afastamentos?colaboradorId=${brunoId}`, { token: gestor })).corpo;
    const ferias = lista.find((a: { tipo: string }) => a.tipo === 'FERIAS');
    expect((await req('POST', `/afastamentos/${ferias.id}/cancelar`, { token: gestor })).status).toBe(204);
    expect((await req('POST', `/afastamentos/${ferias.id}/cancelar`, { token: gestor })).status).toBe(409);
    expect((await req('GET', `/afastamentos/ferias/${brunoId}`, { token: gestor })).corpo.periodos[0].saldo).toBe(30);

    const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
    await expect(prisma.afastamento.delete({ where: { id: ferias.id } })).rejects.toThrow(/não podem ser excluídos/);
    const ativo = await prisma.afastamento.findFirstOrThrow({ where: { canceladoEm: null } });
    await expect(prisma.afastamento.update({ where: { id: ativo.id }, data: { fim: new Date('2030-01-01') } })).rejects.toThrow(/só podem ser cancelados/);
    await prisma.$disconnect();
  });

  it('colaborador vê só os próprios, sem a observação; não acessa a gestão', async () => {
    expect((await req('GET', '/afastamentos', { token: colaborador })).status).toBe(403);
    expect((await criar({ tipo: 'OUTRO', inicio: '2026-12-01', fim: '2026-12-02' }, colaborador)).status).toBe(403);
    const meus = await req('GET', '/afastamentos/meus', { token: colaborador });
    expect(meus.status).toBe(200);
    expect(meus.corpo.ferias.periodos.length).toBeGreaterThan(0);
    expect(JSON.stringify(meus.corpo)).not.toMatch(/observacao/);
    expect((await req('GET', `/afastamentos/ferias/${deB}`, { token: gestor })).status).toBe(404);
  });

  it('painel conta os afastados de hoje', async () => {
    const r = await req('GET', '/dashboard', { token: gestor });
    expect(typeof r.corpo.afastadosHoje).toBe('number');
  });
});
