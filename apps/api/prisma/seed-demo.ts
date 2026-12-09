/**
 * Dados da DEMO local: empresa fictícia, 6 colaboradores e cerca de 3 semanas de marcações
 * com situações reais (atrasos, horas extras, esquecimentos, falta, ajustes).
 * Todos os nomes, CPFs e CNPJs são fictícios (dígitos válidos, pessoas inexistentes).
 * A senha dos usuários vem de SEED_SENHA, gerada aleatoriamente pelo script de inicialização.
 * Roda só uma vez. Se os dados já existem, só completa o que versões novas da demo trouxeram
 * (relógio cadastrado, justificativas), sem mexer no que você já fez.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { JUSTIFICATIVAS_PADRAO } from '../src/justificativas/justificativas.controller';
import { hashMarcacao } from '../src/marcacoes/integridade';

/** Número de série do relógio fictício da demo (o arquivo demo/exemplos/AFD_exemplo_recepcao.txt usa o mesmo). */
export const SERIE_DEMO = '00004004330001234';

const prisma = new PrismaClient();
const ARGON2 = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

const PESSOAS = [
  { nome: 'Ana Souza', cpf: '52998224725', matricula: '001', perfil: 'pontual' },
  { nome: 'Bruno Lima', cpf: '11144477735', matricula: '002', perfil: 'extras' },
  { nome: 'Carla Mendes', cpf: '39053344705', matricula: '003', perfil: 'atrasos' },
  { nome: 'Diego Ferreira', cpf: '15350946056', matricula: '004', perfil: 'esquece' },
  { nome: 'Elisa Rocha', cpf: '71428793860', matricula: '005', perfil: 'pontual' },
  { nome: 'Felipe Costa', cpf: '86288366757', matricula: '006', perfil: 'falta' },
] as const;

const FERIADOS_2026 = [
  ['2026-01-01', 'Confraternização Universal'],
  ['2026-02-16', 'Carnaval'],
  ['2026-02-17', 'Carnaval'],
  ['2026-04-03', 'Sexta-feira Santa'],
  ['2026-04-21', 'Tiradentes'],
  ['2026-05-01', 'Dia do Trabalho'],
  ['2026-06-04', 'Corpus Christi'],
  ['2026-09-07', 'Independência do Brasil'],
  ['2026-10-12', 'Nossa Senhora Aparecida'],
  ['2026-11-02', 'Finados'],
  ['2026-11-15', 'Proclamação da República'],
  ['2026-11-20', 'Dia da Consciência Negra'],
  ['2026-12-25', 'Natal'],
] as const;

/** Variação determinística (mesma demo sempre que recriar). */
function ruido(semente: number, amplitude: number) {
  const x = Math.sin(semente * 9301 + 49297) * 233280;
  return Math.round((x - Math.floor(x)) * amplitude * 2 - amplitude);
}

const hora = (data: string, minutos: number) =>
  new Date(`${data}T${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}:00-03:00`);

function marcacoesDoDia(perfil: string, data: string, sabado: boolean, s: number): number[] | null {
  const j = sabado ? [8 * 60, 12 * 60] : [8 * 60, 12 * 60, 13 * 60, 17 * 60];
  const base = j.map((m, i) => m + ruido(s + i, 4));
  switch (perfil) {
    case 'extras':
      if (!sabado && s % 3 === 0) base[3] += 75; // fica até mais tarde
      return base;
    case 'atrasos':
      if (s % 4 === 1) base[0] += 25; // atraso na entrada
      return base;
    case 'esquece':
      if (s % 5 === 2) return base.slice(0, base.length - 1); // esqueceu de registrar a saída
      return base;
    case 'falta':
      if (s % 7 === 3) return null; // falta
      return base;
    default:
      return base;
  }
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Dados de demonstração bloqueados em produção');
  const senha = process.env.SEED_SENHA;
  if (!senha || senha.length < 12) throw new Error('Defina SEED_SENHA com ao menos 12 caracteres');

  const existente = await prisma.usuario.findUnique({ where: { email: 'admin@demo.genck' } });
  if (existente) {
    await completar(existente.clienteId);
    console.log('Demo já preparada.');
    return;
  }

  const cliente = await prisma.cliente.create({ data: { nome: 'Genck Soluções (demonstração)' } });
  const empresa = await prisma.empresa.create({
    data: {
      clienteId: cliente.id,
      razaoSocial: 'Comércio Exemplo Ltda',
      nomeFantasia: 'Loja Exemplo',
      cnpj: '11222333000181',
      endereco: 'Sorocaba - SP',
      departamentos: { create: [{ nome: 'Vendas' }, { nome: 'Administrativo' }, { nome: 'Estoque' }] },
    },
    include: { departamentos: true },
  });

  const dias = [0, 1, 2, 3, 4, 5, 6].map((d) =>
    d === 0
      ? { diaSemana: d, folga: true }
      : d === 6
        ? { diaSemana: d, folga: false, entrada1: '08:00', saida1: '12:00' }
        : { diaSemana: d, folga: false, entrada1: '08:00', saida1: '12:00', entrada2: '13:00', saida2: '17:00' },
  );
  const horario = await prisma.horario.create({ data: { clienteId: cliente.id, nome: 'Comercial 44h', toleranciaMinutos: 10, dias: { create: dias } } });
  await prisma.horario.create({
    data: {
      clienteId: cliente.id,
      nome: 'Meio período (manhã)',
      toleranciaMinutos: 10,
      dias: { create: [0, 1, 2, 3, 4, 5, 6].map((d) => (d === 0 || d === 6 ? { diaSemana: d, folga: true } : { diaSemana: d, folga: false, entrada1: '08:00', saida1: '12:00' })) },
    },
  });
  const funcoes = await Promise.all(['Vendedor(a)', 'Assistente administrativo', 'Estoquista'].map((nome) => prisma.funcao.create({ data: { clienteId: cliente.id, nome } })));
  for (const [data, descricao] of FERIADOS_2026) {
    await prisma.feriado.create({ data: { clienteId: cliente.id, data: new Date(`${data}T00:00:00Z`), descricao } });
  }

  const colaboradores = [];
  for (const [i, p] of PESSOAS.entries()) {
    colaboradores.push({
      perfil: p.perfil,
      registro: await prisma.colaborador.create({
        data: {
          nome: p.nome,
          cpf: p.cpf,
          matricula: p.matricula,
          empresaId: empresa.id,
          departamentoId: empresa.departamentos[i % 3].id,
          funcaoId: funcoes[i % 3].id,
          horarioId: horario.id,
          admissao: new Date('2025-03-03'),
        },
      }),
    });
  }

  const senhaHash = await argon2.hash(senha, ARGON2);
  const admin = await prisma.usuario.create({ data: { clienteId: cliente.id, nome: 'Administrador da Demo', email: 'admin@demo.genck', senhaHash, perfil: 'ADMIN' } });
  await prisma.usuario.create({
    data: { clienteId: cliente.id, nome: 'Ana Souza', email: 'colaborador@demo.genck', senhaHash, perfil: 'COLABORADOR', colaboradorId: colaboradores[0].registro.id },
  });

  // Marcações dos últimos 21 dias (até ontem), em ordem cronológica, com NSR e hash encadeado.
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const feriados = new Set<string>(FERIADOS_2026.map(([d]) => d));
  const registros: Array<{ colaboradorId: string; cpf: string; dataHora: Date }> = [];
  for (let k = 21; k >= 1; k--) {
    const d = new Date(`${hoje}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - k);
    const data = d.toISOString().slice(0, 10);
    const ds = d.getUTCDay();
    if (ds === 0 || feriados.has(data)) continue;
    for (const [i, c] of colaboradores.entries()) {
      const ms = marcacoesDoDia(c.perfil, data, ds === 6, k * 10 + i);
      for (const m of ms ?? []) registros.push({ colaboradorId: c.registro.id, cpf: c.registro.cpf, dataHora: hora(data, m) });
    }
  }
  registros.sort((a, b) => a.dataHora.getTime() - b.dataHora.getTime());
  let anterior: string | null = null;
  for (const [i, r] of registros.entries()) {
    const nsr = i + 1;
    const hash = hashMarcacao({ hashAnterior: anterior, empresaId: empresa.id, nsr, cpf: r.cpf, dataHora: r.dataHora });
    await prisma.marcacao.create({
      data: { empresaId: empresa.id, colaboradorId: r.colaboradorId, nsr, dataHora: r.dataHora, origem: i % 4 === 0 ? 'APP' : 'RELOGIO', hash, hashAnterior: anterior },
    });
    anterior = hash;
  }

  const { atestado } = await completar(cliente.id);

  // Um atestado lançado na primeira falta do Felipe, para mostrar o abono no cartão.
  const felipe = colaboradores[5].registro;
  for (let k = 21; k >= 1 && atestado; k--) {
    const d = new Date(`${hoje}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - k);
    const data = d.toISOString().slice(0, 10);
    if (d.getUTCDay() === 0 || feriados.has(data) || registros.some((r) => r.colaboradorId === felipe.id && r.dataHora.toISOString().startsWith(data))) continue;
    await prisma.abono.create({ data: { colaboradorId: felipe.id, justificativaId: atestado.id, data: new Date(`${data}T00:00:00Z`), observacao: 'Atestado de 1 dia', autorId: admin.id } });
    break;
  }

  // Um ajuste já tratado pelo gestor, para mostrar como aparece no cartão.
  const diego = colaboradores[3].registro;
  const ultimaDoDiego = await prisma.marcacao.findFirst({ where: { colaboradorId: diego.id }, orderBy: { dataHora: 'desc' } });
  if (ultimaDoDiego) {
    const data = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(ultimaDoDiego.dataHora);
    await prisma.ajusteMarcacao.create({
      data: { colaboradorId: diego.id, tipo: 'INCLUSAO', dataHora: hora(data, 17 * 60 + 2), motivo: 'Esqueceu de registrar a saída (confirmado pelo gestor)', autorId: admin.id },
    });
  }

  console.log(`Demo preparada: ${colaboradores.length} colaboradores e ${registros.length} marcações.`);
}

/** Itens que entraram em versões novas da demo. Idempotente: pode rodar de novo sem duplicar. */
async function completar(clienteId: string) {
  const empresa = await prisma.empresa.findFirstOrThrow({ where: { clienteId }, orderBy: { criadoEm: 'asc' } });
  let relogio = await prisma.equipamento.findFirst({ where: { empresaId: empresa.id, numeroSerie: SERIE_DEMO } });
  if (!relogio) {
    relogio = await prisma.equipamento.create({
      data: { empresaId: empresa.id, nome: 'Recepção', tipo: 'REP_C', fabricante: 'Control iD', modelo: 'iDClass 671', numeroSerie: SERIE_DEMO, ip: '192.168.0.20' },
    });
  }
  await prisma.justificativa.createMany({ data: JUSTIFICATIVAS_PADRAO.map((j) => ({ ...j, clienteId })), skipDuplicates: true });
  const atestado = await prisma.justificativa.findFirst({ where: { clienteId, nome: 'Atestado médico' } });
  await prepararBancoDeHoras(clienteId);
  await prepararFerias(clienteId);
  await prepararSolicitacoes(clienteId);
  return { relogio, atestado };
}

/** Fase 2: regra de banco de horas com quatro colaboradores e um saldo trazido do "sistema anterior". Só na primeira vez. */
async function prepararBancoDeHoras(clienteId: string) {
  if (await prisma.regraBancoHoras.count({ where: { clienteId } })) return;
  const regra = await prisma.regraBancoHoras.create({ data: { clienteId, nome: 'Acordo individual 6 meses', validadeMeses: 6, multiplicadorDescanso: 1 } });
  await prisma.regraBancoHoras.create({ data: { clienteId, nome: 'Convenção coletiva 12 meses', validadeMeses: 12, multiplicadorDescanso: 2 } });
  const admin = await prisma.usuario.findFirstOrThrow({ where: { clienteId, perfil: 'ADMIN' }, orderBy: { criadoEm: 'asc' } });
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const inicio = new Date(`${hoje}T00:00:00Z`);
  inicio.setUTCDate(inicio.getUTCDate() - 21);
  const membros = await prisma.colaborador.findMany({ where: { empresa: { clienteId }, cpf: { in: ['52998224725', '11144477735', '39053344705', '71428793860'] } } });
  for (const c of membros) {
    await prisma.colaborador.update({ where: { id: c.id }, data: { regraBancoId: regra.id, bancoInicio: inicio } });
  }
  const bruno = membros.find((c) => c.cpf === '11144477735');
  if (bruno) {
    await prisma.lancamentoBanco.create({
      data: { colaboradorId: bruno.id, data: inicio, tipo: 'SALDO_INICIAL', minutos: 12 * 60, motivo: 'Saldo trazido do sistema anterior', autorId: admin.id },
    });
  }
}

/** Fase 2: férias programadas da Elisa (começam numa segunda, daqui a umas duas semanas). Só na primeira vez. */
async function prepararFerias(clienteId: string) {
  if (await prisma.afastamento.count({ where: { colaborador: { empresa: { clienteId } } } })) return;
  const elisa = await prisma.colaborador.findFirst({ where: { empresa: { clienteId }, cpf: '71428793860' } });
  const admin = await prisma.usuario.findFirst({ where: { clienteId, perfil: 'ADMIN' }, orderBy: { criadoEm: 'asc' } });
  if (!elisa || !admin) return;
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const inicio = new Date(`${hoje}T00:00:00Z`);
  inicio.setUTCDate(inicio.getUTCDate() + 14 + ((8 - inicio.getUTCDay()) % 7)); // segunda-feira
  const fim = new Date(inicio);
  fim.setUTCDate(fim.getUTCDate() + 19); // 20 dias
  await prisma.afastamento.create({
    data: { colaboradorId: elisa.id, tipo: 'FERIAS', inicio, fim, aquisitivoInicio: elisa.admissao, observacao: 'Primeira parte das férias', autorId: admin.id },
  });
}

/** Fase 2: um pedido da Ana esperando o gestor, com o aviso no sino. Só na primeira vez. */
async function prepararSolicitacoes(clienteId: string) {
  if (await prisma.solicitacao.count({ where: { colaborador: { empresa: { clienteId } } } })) return;
  const ana = await prisma.usuario.findFirst({ where: { clienteId, email: 'colaborador@demo.genck' }, include: { colaborador: true } });
  const declaracao = await prisma.justificativa.findFirst({ where: { clienteId, nome: 'Declaração de comparecimento' } });
  if (!ana?.colaborador || !declaracao) return;
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const dia = new Date(`${hoje}T00:00:00Z`);
  dia.setUTCDate(dia.getUTCDate() - (dia.getUTCDay() === 1 ? 3 : dia.getUTCDay() === 0 ? 2 : 1)); // último dia útil
  await prisma.solicitacao.create({
    data: {
      colaboradorId: ana.colaborador.id,
      solicitanteId: ana.id,
      tipo: 'ABONO',
      justificativaId: declaracao.id,
      dataInicio: dia,
      dataFim: dia,
      horaInicio: '14:00',
      horaFim: '16:00',
      motivo: 'Levei meu filho ao dentista; a declaração está com o RH',
    },
  });
  const gestores = await prisma.usuario.findMany({ where: { clienteId, perfil: { in: ['ADMIN', 'GESTOR'] } }, select: { id: true } });
  await prisma.notificacao.createMany({
    data: gestores.map((g) => ({ usuarioId: g.id, titulo: 'Nova solicitação', texto: `${ana.colaborador!.nome} pediu justificativa.`, link: '/solicitacoes' })),
  });
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
