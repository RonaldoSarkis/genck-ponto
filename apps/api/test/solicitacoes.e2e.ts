import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { beforeAll, describe, expect, it } from 'vitest';
import { entrar, req, SENHA } from './cliente';

const URL_BANCO = process.env.URL_BANCO_TESTE!;
let gestor: string;
let gestorCarla: string;
let gestorOutro: string;
let colaborador: string;
let anaId: string;

beforeAll(async () => {
  const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
  const base = await prisma.usuario.findUniqueOrThrow({ where: { email: 'admin@genck.local' } });
  const outro = await prisma.usuario.findUniqueOrThrow({ where: { email: 'admin@outro.local' } });
  const carla = await prisma.colaborador.findFirstOrThrow({ where: { nome: 'Carla Mendes' } });
  anaId = (await prisma.colaborador.findFirstOrThrow({ where: { nome: 'Ana Souza' } })).id;
  const senhaHash = await argon2.hash(SENHA);
  await prisma.usuario.createMany({
    data: [
      { clienteId: base.clienteId, nome: 'Gestor Pedidos', email: 'gestor.pedidos@genck.local', perfil: 'GESTOR', senhaHash },
      { clienteId: base.clienteId, nome: 'Carla Gestora', email: 'carla.gestora@genck.local', perfil: 'GESTOR', senhaHash, colaboradorId: carla.id },
      { clienteId: outro.clienteId, nome: 'Gestor de Outro Cliente', email: 'gestor.pedidos@outro.local', perfil: 'GESTOR', senhaHash },
    ],
  });
  await prisma.$disconnect();
  gestor = (await entrar('gestor.pedidos@genck.local')).token;
  gestorCarla = (await entrar('carla.gestora@genck.local')).token;
  gestorOutro = (await entrar('gestor.pedidos@outro.local')).token;
  colaborador = (await entrar('colaborador@genck.local')).token;
  await req('GET', '/justificativas', { token: gestor }); // cria a lista padrão
});

const pedir = (corpo: object, token = colaborador) => req('POST', '/solicitacoes', { token, corpo });
const avisos = async (token: string) => (await req('GET', '/notificacoes', { token })).corpo;

describe('solicitações do colaborador', () => {
  it('marcação esquecida: pedido, aviso ao gestor, aprovação que inclui a marcação', async () => {
    expect((await pedir({ tipo: 'INCLUSAO_MARCACAO', data: '2099-01-01', hora: '08:00', motivo: 'Data no futuro' })).status).toBe(400);
    expect((await pedir({ tipo: 'INCLUSAO_MARCACAO', data: '2026-11-24', hora: '08:00', motivo: 'ok' })).status).toBe(400); // motivo curto
    const p = await pedir({ tipo: 'INCLUSAO_MARCACAO', data: '2026-11-24', hora: '08:00', motivo: 'Esqueci de bater a entrada' });
    expect(p.status).toBe(201);

    const g = await avisos(gestor);
    expect(g.naoLidas).toBeGreaterThan(0);
    expect(g.itens[0]).toMatchObject({ titulo: 'Nova solicitação', texto: 'Ana Souza pediu inclusão de marcação.' });
    expect((await avisos(gestorOutro)).itens).toHaveLength(0);

    expect((await req('GET', '/solicitacoes', { token: colaborador })).status).toBe(403);
    expect((await req('POST', `/solicitacoes/${p.corpo.id}/aprovar`, { token: colaborador, corpo: {} })).status).toBe(403);
    expect((await req('POST', `/solicitacoes/${p.corpo.id}/aprovar`, { token: gestorOutro, corpo: {} })).status).toBe(404);

    const ok = await req('POST', `/solicitacoes/${p.corpo.id}/aprovar`, { token: gestor, corpo: { resposta: 'Confirmado com a equipe' } });
    expect(ok.status).toBe(201);
    expect((await req('POST', `/solicitacoes/${p.corpo.id}/aprovar`, { token: gestor, corpo: {} })).status).toBe(409);

    const cartao = (await req('GET', `/cartao-ponto/${anaId}?inicio=2026-11-24&fim=2026-11-24`, { token: gestor })).corpo;
    expect(cartao.dias[0].marcacoes).toContainEqual(expect.objectContaining({ hora: '08:00', tipo: 'INCLUIDA', motivo: 'Solicitado pelo colaborador: Esqueci de bater a entrada' }));

    const c = await avisos(colaborador);
    expect(c.itens[0]).toMatchObject({ titulo: 'Solicitação aprovada' });
    expect((await req('POST', '/notificacoes/lidas', { token: colaborador })).status).toBe(204);
    expect((await avisos(colaborador)).naoLidas).toBe(0);
  });

  it('duas aprovações ao mesmo tempo executam a ação uma vez só', async () => {
    const p = await pedir({ tipo: 'INCLUSAO_MARCACAO', data: '2026-11-25', hora: '12:00', motivo: 'Esqueci a saída do almoço' });
    const [a, b] = await Promise.all([
      req('POST', `/solicitacoes/${p.corpo.id}/aprovar`, { token: gestor, corpo: {} }),
      req('POST', `/solicitacoes/${p.corpo.id}/aprovar`, { token: gestor, corpo: {} }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
    expect(await prisma.ajusteMarcacao.count({ where: { colaboradorId: anaId, motivo: 'Solicitado pelo colaborador: Esqueci a saída do almoço' } })).toBe(1);
    await prisma.$disconnect();
  });

  it('justificativa: recusa exige motivo e não lança nada', async () => {
    const opcoes = (await req('GET', '/solicitacoes/opcoes', { token: colaborador })).corpo;
    const atestado = opcoes.find((j: { nome: string }) => j.nome === 'Atestado médico');
    expect(atestado).toBeTruthy();
    const p = await pedir({ tipo: 'ABONO', justificativaId: atestado.id, dataInicio: '2026-11-26', motivo: 'Consulta médica, atestado entregue no RH' });
    expect(p.status).toBe(201);
    expect((await req('POST', `/solicitacoes/${p.corpo.id}/recusar`, { token: gestor, corpo: {} })).status).toBe(400);
    expect((await req('POST', `/solicitacoes/${p.corpo.id}/recusar`, { token: gestor, corpo: { resposta: 'Atestado não recebido' } })).status).toBe(201);
    const dia = (await req('GET', `/cartao-ponto/${anaId}?inicio=2026-11-26&fim=2026-11-26`, { token: gestor })).corpo.dias[0];
    expect(dia.abonos).toHaveLength(0);
    const minhas = (await req('GET', '/solicitacoes/minhas', { token: colaborador })).corpo;
    expect(minhas.find((s: { id: string }) => s.id === p.corpo.id)).toMatchObject({ status: 'RECUSADA', resposta: 'Atestado não recebido' });
  });

  it('férias: regras da CLT já na abertura; colaborador pode cancelar o próprio pedido', async () => {
    const sexta = await pedir({ tipo: 'FERIAS', dataInicio: '2027-02-05', dataFim: '2027-02-24', motivo: 'Viagem em família' });
    expect(sexta.status).toBe(400);
    expect(sexta.corpo.message).toMatch(/2 dias que antecedem/);
    const p = await pedir({ tipo: 'FERIAS', dataInicio: '2027-02-01', dataFim: '2027-02-20', motivo: 'Viagem em família' });
    expect(p.status).toBe(201);
    expect((await req('POST', `/solicitacoes/${p.corpo.id}/cancelar`, { token: gestor })).status).toBe(404); // só quem pediu cancela
    expect((await req('POST', `/solicitacoes/${p.corpo.id}/cancelar`, { token: colaborador })).status).toBe(204);
    expect((await req('POST', `/solicitacoes/${p.corpo.id}/cancelar`, { token: colaborador })).status).toBe(409);
  });

  it('ninguém aprova o próprio pedido', async () => {
    const p = await pedir({ tipo: 'INCLUSAO_MARCACAO', data: '2026-11-24', hora: '17:00', motivo: 'Esqueci a saída' }, gestorCarla);
    expect(p.status).toBe(201);
    const r = await req('POST', `/solicitacoes/${p.corpo.id}/aprovar`, { token: gestorCarla, corpo: {} });
    expect(r.status).toBe(403);
    // O próprio gestor não recebe aviso do pedido que ele mesmo fez.
    expect((await avisos(gestorCarla)).itens.some((n: { texto: string }) => n.texto.startsWith('Carla Mendes'))).toBe(false);
  });

  it('banco de dados impede apagar ou reescrever uma solicitação', async () => {
    const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
    const s = await prisma.solicitacao.findFirstOrThrow({ where: { status: 'APROVADA' } });
    await expect(prisma.solicitacao.delete({ where: { id: s.id } })).rejects.toThrow(/não podem ser excluídas/);
    await expect(prisma.solicitacao.update({ where: { id: s.id }, data: { status: 'RECUSADA' } })).rejects.toThrow(/uma vez/);
    const pend = await prisma.solicitacao.findFirstOrThrow({ where: { status: 'PENDENTE' } });
    await expect(prisma.solicitacao.update({ where: { id: pend.id }, data: { motivo: 'Texto trocado depois' } })).rejects.toThrow(/uma vez/);
    await prisma.$disconnect();
  });
});
