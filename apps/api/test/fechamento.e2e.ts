import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { beforeAll, describe, expect, it } from 'vitest';
import { entrar, req, SENHA } from './cliente';

const URL_BANCO = process.env.URL_BANCO_TESTE!;
let admin: string;
let gestor: string;
let colaborador: string;
let gestorOutro: string;
let empresaId: string;
let joaoId: string;
let fechamentoId: string;
const periodo = { inicio: '2026-10-01', fim: '2026-10-31' };

beforeAll(async () => {
  const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
  const base = await prisma.usuario.findUniqueOrThrow({ where: { email: 'admin@genck.local' } });
  const outro = await prisma.usuario.findUniqueOrThrow({ where: { email: 'admin@outro.local' } });
  const horario = await prisma.horario.findFirstOrThrow({ where: { clienteId: base.clienteId } });
  // Empresa só deste teste: fechar outubro aqui não atrapalha os outros testes.
  const empresa = await prisma.empresa.create({ data: { clienteId: base.clienteId, razaoSocial: 'Filial Fechamento Ltda', cnpj: '04252011000110' } });
  empresaId = empresa.id;
  const joao = await prisma.colaborador.create({ data: { empresaId, nome: 'João Prado', cpf: '29537914806', horarioId: horario.id, admissao: new Date('2025-01-02') } });
  joaoId = joao.id;
  await prisma.colaborador.create({ data: { empresaId, nome: 'Marta Reis', cpf: '86423335882', horarioId: horario.id, admissao: new Date('2025-01-02') } });
  const senhaHash = await argon2.hash(SENHA);
  await prisma.usuario.createMany({
    data: [
      { clienteId: base.clienteId, nome: 'Admin Fechamento', email: 'admin.fech@genck.local', perfil: 'ADMIN', senhaHash },
      { clienteId: base.clienteId, nome: 'Gestor Fechamento', email: 'gestor.fech@genck.local', perfil: 'GESTOR', senhaHash },
      { clienteId: base.clienteId, nome: 'João Prado', email: 'joao@genck.local', perfil: 'COLABORADOR', senhaHash, colaboradorId: joao.id },
      { clienteId: outro.clienteId, nome: 'Gestor Outro Fech', email: 'gestor.fech@outro.local', perfil: 'GESTOR', senhaHash },
    ],
  });
  await prisma.$disconnect();
  admin = (await entrar('admin.fech@genck.local')).token;
  gestor = (await entrar('gestor.fech@genck.local')).token;
  colaborador = (await entrar('joao@genck.local')).token;
  gestorOutro = (await entrar('gestor.fech@outro.local')).token;
});

const incluir = (dataHora: string) =>
  req('POST', '/marcacoes/ajustes', { token: gestor, corpo: { colaboradorId: joaoId, tipo: 'INCLUSAO', dataHora: `${dataHora}:00-03:00`, motivo: 'Teste do fechamento' } });

describe('fechamento do período e assinatura do espelho', () => {
  it('valida quem fecha e o período', async () => {
    expect((await req('POST', '/fechamentos', { token: colaborador, corpo: { empresaId, ...periodo } })).status).toBe(403);
    expect((await req('POST', '/fechamentos', { token: gestor, corpo: { empresaId, inicio: '2026-10-01', fim: '2099-01-01' } })).status).toBe(400);
    expect((await req('POST', '/fechamentos', { token: gestorOutro, corpo: { empresaId, ...periodo } })).status).toBe(404);
    const previa = await req('GET', `/fechamentos/previa?empresaId=${empresaId}&inicio=${periodo.inicio}&fim=${periodo.fim}`, { token: gestor });
    expect(previa.corpo.colaboradores.map((c: { nome: string }) => c.nome)).toEqual(['João Prado', 'Marta Reis']);
  });

  it('fecha, congela o espelho e bloqueia alterações nas datas fechadas', async () => {
    expect((await incluir('2026-10-05T08:00')).status).toBe(201);
    const f = await req('POST', '/fechamentos', { token: gestor, corpo: { empresaId, ...periodo } });
    expect(f.status).toBe(201);
    expect(f.corpo.espelhos).toBe(2);
    fechamentoId = f.corpo.id;
    expect((await req('POST', '/fechamentos', { token: gestor, corpo: { empresaId, inicio: '2026-10-15', fim: '2026-11-05' } })).status).toBe(409);

    const bloqueado = await incluir('2026-10-06T08:00');
    expect(bloqueado.status).toBe(409);
    expect(bloqueado.corpo.message).toMatch(/está fechado/);
    const j = (await req('GET', '/justificativas', { token: gestor })).corpo[0];
    expect((await req('POST', '/abonos', { token: gestor, corpo: { colaboradorId: joaoId, justificativaId: j.id, dataInicio: '2026-10-30', dataFim: '2026-11-02' } })).status).toBe(409);
    expect((await req('POST', '/afastamentos', { token: gestor, corpo: { colaboradorId: joaoId, tipo: 'OUTRO', inicio: '2026-10-31', fim: '2026-11-03' } })).status).toBe(409);
    expect((await incluir('2026-11-03T08:00')).status).toBe(201); // fora do período, liberado

    // Segunda barreira: o banco de dados recusa mesmo sem passar pela API.
    const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
    const autor = await prisma.usuario.findUniqueOrThrow({ where: { email: 'gestor.fech@genck.local' } });
    await expect(
      prisma.ajusteMarcacao.create({ data: { colaboradorId: joaoId, tipo: 'INCLUSAO', dataHora: new Date('2026-10-07T11:00:00Z'), motivo: 'Direto no banco', autorId: autor.id } }),
    ).rejects.toThrow(/PERIODO_FECHADO/);
    await prisma.$disconnect();
  });

  it('colaborador confere e assina com a senha; o espelho não muda depois', async () => {
    const meus = (await req('GET', '/fechamentos/meus-espelhos', { token: colaborador })).corpo;
    expect(meus).toHaveLength(1);
    const e = (await req('GET', `/fechamentos/meus-espelhos/${meus[0].id}`, { token: colaborador })).corpo;
    expect(e).toMatchObject({ status: 'PENDENTE', integro: true, substituido: false });
    expect(e.dados.dias).toHaveLength(31);
    expect(e.dados.dias[4].marcacoes).toContainEqual(expect.objectContaining({ hora: '08:00', tipo: 'INCLUIDA' }));

    expect((await req('POST', `/fechamentos/meus-espelhos/${meus[0].id}/assinar`, { token: colaborador, corpo: { senha: 'senha-errada-123' } })).status).toBe(401);
    expect((await req('POST', `/fechamentos/meus-espelhos/${meus[0].id}/assinar`, { token: gestor, corpo: { senha: SENHA } })).status).toBe(403);
    const ok = await req('POST', `/fechamentos/meus-espelhos/${meus[0].id}/assinar`, { token: colaborador, corpo: { senha: SENHA } });
    expect(ok.status).toBe(201);
    expect(ok.corpo).toEqual({ status: 'ASSINADO', hash: e.hash });
    expect((await req('POST', `/fechamentos/meus-espelhos/${meus[0].id}/assinar`, { token: colaborador, corpo: { senha: SENHA } })).status).toBe(409);

    const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
    await expect(prisma.espelhoPonto.update({ where: { id: meus[0].id }, data: { dados: { adulterado: true } } })).rejects.toThrow(/uma resposta/);
    await expect(prisma.espelhoPonto.delete({ where: { id: meus[0].id } })).rejects.toThrow(/não podem ser excluídos/);
    const ev = await prisma.eventoSeguranca.count({ where: { tipo: 'ASSINATURA_FALHOU' } });
    expect(ev).toBe(1);
    await prisma.$disconnect();

    const d = (await req('GET', `/fechamentos/${fechamentoId}`, { token: gestor })).corpo;
    expect(d.espelhos.map((x: { status: string }) => x.status).sort()).toEqual(['ASSINADO', 'PENDENTE']);
    expect((await req('GET', `/fechamentos/${fechamentoId}`, { token: gestorOutro })).status).toBe(404);
  });

  it('só o administrador reabre, com motivo; depois fecha de novo e o colaborador contesta', async () => {
    expect((await req('POST', `/fechamentos/${fechamentoId}/reabrir`, { token: gestor, corpo: { motivo: 'Corrigir marcação' } })).status).toBe(403);
    expect((await req('POST', `/fechamentos/${fechamentoId}/reabrir`, { token: admin, corpo: { motivo: 'x' } })).status).toBe(400);
    expect((await req('POST', `/fechamentos/${fechamentoId}/reabrir`, { token: admin, corpo: { motivo: 'Corrigir marcação do dia 6' } })).status).toBe(201);
    expect((await req('POST', `/fechamentos/${fechamentoId}/reabrir`, { token: admin, corpo: { motivo: 'De novo' } })).status).toBe(409);
    expect((await incluir('2026-10-06T08:00')).status).toBe(201);

    expect((await req('POST', '/fechamentos', { token: gestor, corpo: { empresaId, ...periodo } })).status).toBe(201);
    const meus = (await req('GET', '/fechamentos/meus-espelhos', { token: colaborador })).corpo;
    expect(meus).toHaveLength(2);
    const antigo = (await req('GET', `/fechamentos/meus-espelhos/${meus[1].id}`, { token: colaborador })).corpo;
    expect(antigo).toMatchObject({ status: 'ASSINADO', substituido: true });

    expect((await req('POST', `/fechamentos/meus-espelhos/${meus[0].id}/contestar`, { token: colaborador, corpo: { motivo: 'Faltou a saída do dia 6' } })).status).toBe(201);
    const avisos = (await req('GET', '/notificacoes', { token: gestor })).corpo.itens;
    expect(avisos[0]).toMatchObject({ titulo: 'Espelho contestado' });
  });
});
