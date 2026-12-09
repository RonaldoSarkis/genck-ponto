import { Injectable, NotFoundException } from '@nestjs/common';
import { calcularSaldo, Lancamento, MovimentoDia, movimentoDoDia, RegraBanco } from '../apuracao/banco-horas';
import { apurarDia, apurarDiaEmAndamento, DIA_FUTURO, ResultadoApuracao } from '../apuracao/apuracao';
import { datasEntre, diaSemanaDe, hhmmParaMin, minParaHhmm, partesLocais } from '../apuracao/tempo';
import { PrismaService } from '../prisma/prisma.service';

export interface MarcacaoCartao {
  id: string;
  hora: string;
  tipo: 'ORIGINAL' | 'INCLUIDA';
  nsr?: number;
  origem?: string;
  desconsiderada: boolean;
  motivo?: string;
}

/** Limite de período por consulta, para proteger o servidor. */
const MAX_DIAS = 62;
/** Até onde o saldo do banco olha para trás (validade máxima legal de 12 meses + folga). */
const MESES_HISTORICO_BANCO = 18;

function regraDe(r: { validadeMeses: number; extrasParaBanco: boolean; debitosDoBanco: boolean; faltasDoBanco: boolean; multiplicadorDescanso: { toString(): string } }): RegraBanco {
  return {
    validadeMeses: r.validadeMeses,
    extrasParaBanco: r.extrasParaBanco,
    debitosDoBanco: r.debitosDoBanco,
    faltasDoBanco: r.faltasDoBanco,
    multiplicadorDescanso: Number(r.multiplicadorDescanso.toString()),
  };
}

function somarDias(iso: string, dias: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

@Injectable()
export class CartaoService {
  constructor(private readonly prisma: PrismaService) {}

  async gerar(clienteId: string, colaboradorId: string, inicio: string, fim: string) {
    const datas = datasEntre(inicio, fim, MAX_DIAS);
    const colaborador = await this.prisma.colaborador.findFirst({
      where: { id: colaboradorId, empresa: { clienteId } },
      include: { empresa: true, horario: { include: { dias: true } }, regraBanco: true },
    });
    if (!colaborador) throw new NotFoundException('Colaborador não encontrado');

    // Fuso de Brasília (UTC-3, sem horário de verão desde 2019) para os limites da consulta.
    const de = new Date(`${datas[0]}T00:00:00-03:00`);
    const ate = new Date(`${datas[datas.length - 1]}T23:59:59-03:00`);

    const [marcacoes, ajustes, feriados, abonos, afastamentos] = await Promise.all([
      this.prisma.marcacao.findMany({ where: { colaboradorId, dataHora: { gte: de, lte: ate } }, orderBy: { dataHora: 'asc' } }),
      this.prisma.ajusteMarcacao.findMany({
        where: { colaboradorId, OR: [{ dataHora: { gte: de, lte: ate } }, { marcacao: { dataHora: { gte: de, lte: ate } } }] },
      }),
      this.prisma.feriado.findMany({ where: { clienteId, data: { gte: new Date(`${datas[0]}T00:00:00Z`), lte: new Date(`${datas[datas.length - 1]}T00:00:00Z`) } } }),
      this.prisma.abono.findMany({
        where: { colaboradorId, canceladoEm: null, data: { gte: new Date(`${datas[0]}T00:00:00Z`), lte: new Date(`${datas[datas.length - 1]}T00:00:00Z`) } },
        include: { justificativa: { select: { nome: true, abona: true, compensaBanco: true } } },
        orderBy: { criadoEm: 'asc' },
      }),
      this.prisma.afastamento.findMany({
        where: {
          colaboradorId,
          canceladoEm: null,
          inicio: { lte: new Date(`${datas[datas.length - 1]}T00:00:00Z`) },
          fim: { gte: new Date(`${datas[0]}T00:00:00Z`) },
        },
        select: { id: true, tipo: true, inicio: true, fim: true },
      }),
    ]);
    const afastamentoDe = (data: string) =>
      afastamentos.find((a) => a.inicio.toISOString().slice(0, 10) <= data && a.fim.toISOString().slice(0, 10) >= data);
    const abonosPorDia = new Map<string, typeof abonos>();
    for (const a of abonos) {
      const k = a.data.toISOString().slice(0, 10);
      abonosPorDia.set(k, [...(abonosPorDia.get(k) ?? []), a]);
    }

    const desconsideradas = new Map(ajustes.filter((a) => a.tipo === 'DESCONSIDERACAO').map((a) => [a.marcacaoId!, a.motivo]));
    const porDia = new Map<string, Array<MarcacaoCartao & { minutos: number }>>();
    const adicionar = (instante: Date, item: MarcacaoCartao) => {
      const p = partesLocais(instante);
      const lista = porDia.get(p.data) ?? [];
      lista.push({ ...item, hora: minParaHhmm(p.minutos), minutos: p.minutos });
      porDia.set(p.data, lista);
    };
    for (const m of marcacoes) {
      adicionar(m.dataHora, { id: m.id, hora: '', tipo: 'ORIGINAL', nsr: m.nsr, origem: m.origem, desconsiderada: desconsideradas.has(m.id), motivo: desconsideradas.get(m.id) });
    }
    for (const a of ajustes.filter((x) => x.tipo === 'INCLUSAO' && x.dataHora)) {
      adicionar(a.dataHora!, { id: a.id, hora: '', tipo: 'INCLUIDA', desconsiderada: false, motivo: a.motivo });
    }
    const feriadosSet = new Map(feriados.map((f) => [f.data.toISOString().slice(0, 10), f.descricao]));

    const hoje = partesLocais(new Date()).data;
    const regra = colaborador.regraBanco && colaborador.regraBanco.ativo ? regraDe(colaborador.regraBanco) : null;
    const inicioBanco = colaborador.bancoInicio?.toISOString().slice(0, 10) ?? colaborador.admissao.toISOString().slice(0, 10);
    const totais = {
      diasAfastado: 0,
      bancoCreditoMin: 0,
      bancoDebitoMin: 0, previstoMin: 0, trabalhadoMin: 0, abonadoMin: 0, extrasMin: 0, debitoMin: 0, noturnoReduzidoMin: 0, faltas: 0, faltasJustificadas: 0, inconsistencias: 0 };
    const dias = datas.map((data) => {
      const diaSemana = diaSemanaDe(data);
      const lista = (porDia.get(data) ?? []).sort((a, b) => a.minutos - b.minutos);
      const jornadaDia = colaborador.horario?.dias.find((d) => d.diaSemana === diaSemana) ?? null;
      const foraDoContrato =
        data < colaborador.admissao.toISOString().slice(0, 10) ||
        (colaborador.demissao && data > colaborador.demissao.toISOString().slice(0, 10));

      const doDia = abonosPorDia.get(data) ?? [];
      const afastamento = foraDoContrato ? undefined : afastamentoDe(data);
      const abonam = doDia.filter((a) => a.justificativa.abona);
      const entrada = {
        abono: abonam.length
          ? {
              diaInteiro: abonam.some((a) => !a.inicio || !a.fim),
              minutos: abonam.reduce((t, a) => t + (a.inicio && a.fim ? Math.max(hhmmParaMin(a.fim) - hhmmParaMin(a.inicio), 0) : 0), 0),
            }
          : undefined,
        justificadoSemAbono: doDia.some((a) => !a.justificativa.abona),
        marcacoes: lista.filter((m) => !m.desconsiderada).map((m) => m.minutos),
        // Em férias ou afastado não há jornada prevista: sem falta e sem débito.
        jornada: foraDoContrato || afastamento ? { folga: true } : jornadaDia,
        feriado: feriadosSet.has(data),
        toleranciaMinutos: colaborador.horario?.toleranciaMinutos ?? 10,
      };
      let apuracao: ResultadoApuracao =
        data > hoje && !lista.length && !doDia.length ? DIA_FUTURO : data === hoje ? apurarDiaEmAndamento(entrada) : apurarDia(entrada);
      if (afastamento && !apuracao.inconsistente) apuracao = { ...apuracao, situacao: 'AFASTADO' };
      if (afastamento) totais.diasAfastado++;
      totais.previstoMin += apuracao.previstoMin;
      totais.trabalhadoMin += apuracao.trabalhadoMin;
      totais.abonadoMin += apuracao.abonadoMin;
      totais.extrasMin += apuracao.extrasMin;
      totais.debitoMin += apuracao.debitoMin;
      totais.noturnoReduzidoMin += apuracao.noturnoReduzidoMin;
      if (apuracao.situacao === 'FALTA') totais.faltas++;
      if (apuracao.situacao === 'FALTA_JUSTIFICADA') totais.faltasJustificadas++;
      if (apuracao.inconsistente) totais.inconsistencias++;

      // Banco de horas: só dias fechados (nem hoje nem futuro), sem inconsistência e dentro da vigência.
      let banco: MovimentoDia | null = null;
      if (regra && data >= inicioBanco && data < hoje && !apuracao.inconsistente && !foraDoContrato) {
        const compensa = abonam.filter((a) => a.justificativa.compensaBanco);
        const compensaMin = compensa.some((a) => !a.inicio || !a.fim)
          ? apuracao.abonadoMin
          : compensa.reduce((t, a) => t + Math.max(hhmmParaMin(a.fim!) - hhmmParaMin(a.inicio!), 0), 0);
        banco = movimentoDoDia(
          {
            data,
            extrasMin: apuracao.extrasMin,
            debitoMin: apuracao.debitoMin,
            situacao: apuracao.situacao,
            descanso: apuracao.situacao === 'FOLGA' || apuracao.situacao === 'FERIADO',
            compensadoMin: Math.min(compensaMin, apuracao.abonadoMin),
          },
          regra,
        );
        totais.bancoCreditoMin += banco.creditoMin;
        totais.bancoDebitoMin += banco.debitoMin;
      }

      return {
        data,
        diaSemana,
        feriado: feriadosSet.get(data) ?? null,
        afastamento: afastamento ? { id: afastamento.id, tipo: afastamento.tipo } : null,
        marcacoes: lista.map(({ minutos: _m, ...resto }) => resto),
        abonos: doDia.map((a) => ({ id: a.id, justificativa: a.justificativa.nome, abona: a.justificativa.abona, inicio: a.inicio, fim: a.fim, observacao: a.observacao })),
        apuracao,
        banco: banco && { creditoMin: banco.creditoMin, debitoMin: banco.debitoMin },
      };
    });

    return {
      colaborador: { id: colaborador.id, nome: colaborador.nome, cpf: colaborador.cpf, matricula: colaborador.matricula, horario: colaborador.horario?.nome ?? null },
      empresa: { razaoSocial: colaborador.empresa.razaoSocial, cnpj: colaborador.empresa.cnpj },
      periodo: { inicio: datas[0], fim: datas[datas.length - 1] },
      bancoDeHoras: regra ? { regra: colaborador.regraBanco!.nome, inicio: inicioBanco } : null,
      dias,
      totais,
    };
  }

  /**
   * Saldo do banco de horas na data de referência.
   * Recalculado a partir das marcações (janelas de 62 dias), olhando no máximo 18 meses para trás.
   * Com o fechamento de período, os meses fechados passam a usar o saldo congelado.
   */
  async saldoBanco(clienteId: string, colaboradorId: string, referencia?: string) {
    const colaborador = await this.prisma.colaborador.findFirst({
      where: { id: colaboradorId, empresa: { clienteId } },
      include: { regraBanco: true },
    });
    if (!colaborador) throw new NotFoundException('Colaborador não encontrado');
    if (!colaborador.regraBanco) return { possuiBanco: false as const };

    const hoje = partesLocais(new Date()).data;
    const ref = referencia && referencia < hoje ? referencia : hoje;
    const regra = regraDe(colaborador.regraBanco);
    const limite = new Date(`${ref}T12:00:00Z`);
    limite.setUTCMonth(limite.getUTCMonth() - MESES_HISTORICO_BANCO);
    const inicio = [colaborador.bancoInicio, colaborador.admissao]
      .filter((d): d is Date => !!d)
      .map((d) => d.toISOString().slice(0, 10))
      .concat(limite.toISOString().slice(0, 10))
      .sort()
      .pop()!;

    const movimentos: MovimentoDia[] = [];
    let pendentes = 0;
    for (let de = inicio; de <= ref; de = somarDias(de, MAX_DIAS)) {
      const ate = [somarDias(de, MAX_DIAS - 1), ref].sort()[0];
      const cartao = await this.gerar(clienteId, colaboradorId, de, ate);
      for (const d of cartao.dias) {
        if (d.banco) movimentos.push({ data: d.data, ...d.banco });
        if (d.apuracao.inconsistente && d.data < hoje) pendentes++;
      }
    }

    const registros = await this.prisma.lancamentoBanco.findMany({
      where: { colaboradorId, canceladoEm: null, data: { gte: new Date(`${inicio}T00:00:00Z`), lte: new Date(`${ref}T00:00:00Z`) } },
      orderBy: [{ data: 'asc' }, { criadoEm: 'asc' }],
    });
    const lancamentos: Lancamento[] = registros.map((l) => ({ data: l.data.toISOString().slice(0, 10), minutos: l.minutos, pagamento: l.tipo === 'PAGAMENTO' }));

    return {
      possuiBanco: true as const,
      regra: { id: colaborador.regraBanco.id, nome: colaborador.regraBanco.nome, ...regra },
      inicio,
      referencia: ref,
      diasPendentes: pendentes,
      ...calcularSaldo(movimentos, lancamentos, regra, ref),
    };
  }
}
