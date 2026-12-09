import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { beforeAll, describe, expect, it } from 'vitest';
import { entrar, req, SENHA } from './cliente';

const URL_BANCO = process.env.URL_BANCO_TESTE!;
let admin: string;
let gestor: string;
let colaborador: string;
let carlaId: string;
let deB: string;
let regraId: string;

beforeAll(async () => {
  const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
  const base = await prisma.usuario.findUniqueOrThrow({ where: { email: 'admin@genck.local' } });
  const senhaHash = await argon2.hash(SENHA);
  await prisma.usuario.createMany({
    data: [
      { clienteId: base.clienteId, nome: 'Admin Banco', email: 'admin.banco@genck.local', perfil: 'ADMIN', senhaHash },
      { clienteId: base.clienteId, nome: 'Gestor Banco', email: 'gestor.banco@genck.local', perfil: 'GESTOR', senhaHash },
    ],
  });
  carlaId = (await prisma.colaborador.findFirstOrThrow({ where: { nome: 'Carla Mendes' } })).id;
  deB = (await prisma.colaborador.findFirstOrThrow({ where: { nome: 'Pessoa de Outro Cliente' } })).id;
  await prisma.$disconnect();
  admin = (await entrar('admin.banco@genck.local')).token;
  gestor = (await entrar('gestor.banco@genck.local')).token;
  colaborador = (await entrar('colaborador@genck.local')).token;
});

const incluir = (dataHora: string) =>
  req('POST', '/marcacoes/ajustes', { token: gestor, corpo: { colaboradorId: carlaId, tipo: 'INCLUSAO', dataHora: `${dataHora}:00-03:00`, motivo: 'Teste do banco de horas' } });
const saldo = async (referencia: string) => (await req('GET', `/banco-horas/${carlaId}/saldo?referencia=${referencia}`, { token: gestor })).corpo;

describe('banco de horas', () => {
  it('regra: só admin cria, e respeita os limites da CLT', async () => {
    const corpo = { nome: 'Acordo individual', validadeMeses: 1 };
    expect((await req('POST', '/banco-horas/regras', { token: gestor, corpo })).status).toBe(403);
    expect((await req('POST', '/banco-horas/regras', { token: admin, corpo: { ...corpo, validadeMeses: 13 } })).status).toBe(400);
    expect((await req('POST', '/banco-horas/regras', { token: admin, corpo: { ...corpo, multiplicadorDescanso: 5 } })).status).toBe(400);
    const r = await req('POST', '/banco-horas/regras', { token: admin, corpo });
    expect(r.status).toBe(201);
    expect(r.corpo).toMatchObject({ extrasParaBanco: true, debitosDoBanco: true, faltasDoBanco: false });
    regraId = r.corpo.id;
    expect((await req('POST', '/banco-horas/regras', { token: admin, corpo })).status).toBe(409);
  });

  it('alteração parcial da regra não volta os outros campos ao padrão', async () => {
    await req('PATCH', `/banco-horas/regras/${regraId}`, { token: admin, corpo: { faltasDoBanco: true } });
    const r = await req('PATCH', `/banco-horas/regras/${regraId}`, { token: admin, corpo: { nome: 'Acordo individual 1 mês' } });
    expect(r.corpo.faltasDoBanco).toBe(true);
    await req('PATCH', `/banco-horas/regras/${regraId}`, { token: admin, corpo: { faltasDoBanco: false } });
  });

  it('vincula o colaborador e calcula crédito, débito e folga compensatória', async () => {
    expect((await req('PATCH', `/banco-horas/colaboradores/${deB}`, { token: admin, corpo: { regraBancoId: regraId } })).status).toBe(404);
    expect((await req('PATCH', `/banco-horas/colaboradores/${carlaId}`, { token: admin, corpo: { regraBancoId: regraId, bancoInicio: '2026-09-14' } })).status).toBe(200);

    // Segunda: 1 hora extra. Terça: 30 min de atraso. Quarta: folga compensatória.
    for (const h of ['2026-09-14T08:00', '2026-09-14T12:00', '2026-09-14T13:00', '2026-09-14T18:00', '2026-09-15T08:30', '2026-09-15T12:00', '2026-09-15T13:00', '2026-09-15T17:00']) {
      expect((await incluir(h)).status).toBe(201);
    }
    const folga = (await req('GET', '/justificativas', { token: gestor })).corpo.find((j: { nome: string }) => j.nome === 'Folga compensatória');
    expect(folga.compensaBanco).toBe(true);
    expect((await req('POST', '/abonos', { token: gestor, corpo: { colaboradorId: carlaId, justificativaId: folga.id, dataInicio: '2026-09-16' } })).status).toBe(201);

    const cartao = (await req('GET', `/cartao-ponto/${carlaId}?inicio=2026-09-13&fim=2026-09-17`, { token: gestor })).corpo;
    expect(cartao.bancoDeHoras).toMatchObject({ inicio: '2026-09-14' });
    expect(cartao.dias.map((d: { banco: unknown }) => d.banco)).toEqual([
      null, // antes do início do banco
      { creditoMin: 60, debitoMin: 0 },
      { creditoMin: 0, debitoMin: 30 },
      { creditoMin: 0, debitoMin: 480 },
      { creditoMin: 0, debitoMin: 0 }, // falta inteira: desconto na folha, não no banco
    ]);
    expect(cartao.totais).toMatchObject({ bancoCreditoMin: 60, bancoDebitoMin: 510 });
    expect(await saldo('2026-09-30')).toMatchObject({ possuiBanco: true, saldoMin: -450 });
  });

  it('saldo inicial, vencimento e pagamento das horas vencidas', async () => {
    const lancar = (corpo: object, token = gestor) => req('POST', `/banco-horas/${carlaId}/lancamentos`, { token, corpo });
    expect((await lancar({ data: '2026-09-14', tipo: 'PAGAMENTO', minutos: 60, motivo: 'Pagamento errado' })).status).toBe(400);
    expect((await lancar({ data: '2026-09-14', tipo: 'AJUSTE', minutos: 0, motivo: 'Sem minutos' })).status).toBe(400);
    expect((await lancar({ data: '2026-09-14', tipo: 'SALDO_INICIAL', minutos: 600, motivo: 'Saldo do sistema anterior' }, colaborador)).status).toBe(403);
    expect((await lancar({ data: '2026-09-14', tipo: 'SALDO_INICIAL', minutos: 600, motivo: 'Saldo do sistema anterior' })).status).toBe(201);

    expect(await saldo('2026-09-30')).toMatchObject({ saldoMin: 150, vencidoMin: 0 });
    expect(await saldo('2026-10-14')).toMatchObject({ saldoMin: 150, vencendo30DiasMin: 150 });
    expect(await saldo('2026-10-15')).toMatchObject({ saldoMin: 0, vencidoMin: 150 });

    const pago = await lancar({ data: '2026-10-16', tipo: 'PAGAMENTO', minutos: -150, motivo: 'Pago na folha de outubro' });
    expect(pago.status).toBe(201);
    expect(await saldo('2026-10-20')).toMatchObject({ saldoMin: 0, vencidoMin: 0 });

    expect((await req('POST', `/banco-horas/lancamentos/${pago.corpo.id}/cancelar`, { token: gestor })).status).toBe(204);
    expect((await req('POST', `/banco-horas/lancamentos/${pago.corpo.id}/cancelar`, { token: gestor })).status).toBe(409);
    expect(await saldo('2026-10-20')).toMatchObject({ vencidoMin: 150 });

    const lista = await req('GET', `/banco-horas/${carlaId}/lancamentos`, { token: gestor });
    expect(lista.corpo).toHaveLength(2);
    expect(JSON.stringify(lista.corpo)).not.toMatch(/senha/i);
  });

  it('lista de saldos, isolamento e acesso do colaborador', async () => {
    const s = await req('GET', '/banco-horas/saldos', { token: gestor });
    expect(s.corpo.itens.map((i: { nome: string }) => i.nome)).toEqual(['Carla Mendes']);
    expect((await req('GET', `/banco-horas/${deB}/saldo`, { token: gestor })).status).toBe(404);
    expect((await req('GET', `/banco-horas/${deB}/lancamentos`, { token: gestor })).status).toBe(404);
    expect((await req('GET', `/banco-horas/${carlaId}/saldo`, { token: colaborador })).status).toBe(403);
    expect((await req('GET', '/banco-horas/meu/saldo', { token: colaborador })).corpo).toEqual({ possuiBanco: false });
  });

  it('justificativa que compensa precisa abonar, e alteração parcial preserva os campos', async () => {
    expect((await req('POST', '/justificativas', { token: gestor, corpo: { nome: 'Compensa sem abonar', abona: false, compensaBanco: true } })).status).toBe(400);
    const j = (await req('POST', '/justificativas', { token: gestor, corpo: { nome: 'Folga de aniversário', compensaBanco: true } })).corpo;
    const r = await req('PATCH', `/justificativas/${j.id}`, { token: gestor, corpo: { ativo: false } });
    expect(r.corpo).toMatchObject({ ativo: false, abona: true, compensaBanco: true });
    expect((await req('PATCH', `/justificativas/${j.id}`, { token: gestor, corpo: { abona: false } })).status).toBe(400);
  });

  it('lançamento não pode ser apagado nem alterado no banco de dados', async () => {
    const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
    const l = await prisma.lancamentoBanco.findFirstOrThrow({ where: { canceladoEm: null } });
    await expect(prisma.lancamentoBanco.delete({ where: { id: l.id } })).rejects.toThrow(/não podem ser excluídos/);
    await expect(prisma.lancamentoBanco.update({ where: { id: l.id }, data: { minutos: 9999 } })).rejects.toThrow(/só podem ser cancelados/);
    await prisma.$disconnect();
  });
});
