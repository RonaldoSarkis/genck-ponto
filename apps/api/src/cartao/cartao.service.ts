import { Injectable, NotFoundException } from '@nestjs/common';
import { apurarDia, apurarDiaEmAndamento, DIA_FUTURO, ResultadoApuracao } from '../apuracao/apuracao';
import { datasEntre, diaSemanaDe, minParaHhmm, partesLocais } from '../apuracao/tempo';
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

@Injectable()
export class CartaoService {
  constructor(private readonly prisma: PrismaService) {}

  async gerar(clienteId: string, colaboradorId: string, inicio: string, fim: string) {
    const datas = datasEntre(inicio, fim).slice(0, MAX_DIAS);
    const colaborador = await this.prisma.colaborador.findFirst({
      where: { id: colaboradorId, empresa: { clienteId } },
      include: { empresa: true, horario: { include: { dias: true } } },
    });
    if (!colaborador) throw new NotFoundException('Colaborador não encontrado');

    // Fuso de Brasília (UTC-3, sem horário de verão desde 2019) para os limites da consulta.
    const de = new Date(`${datas[0]}T00:00:00-03:00`);
    const ate = new Date(`${datas[datas.length - 1]}T23:59:59-03:00`);

    const [marcacoes, ajustes, feriados] = await Promise.all([
      this.prisma.marcacao.findMany({ where: { colaboradorId, dataHora: { gte: de, lte: ate } }, orderBy: { dataHora: 'asc' } }),
      this.prisma.ajusteMarcacao.findMany({
        where: { colaboradorId, OR: [{ dataHora: { gte: de, lte: ate } }, { marcacao: { dataHora: { gte: de, lte: ate } } }] },
      }),
      this.prisma.feriado.findMany({ where: { clienteId, data: { gte: new Date(`${datas[0]}T00:00:00Z`), lte: new Date(`${datas[datas.length - 1]}T00:00:00Z`) } } }),
    ]);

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
    const totais = { previstoMin: 0, trabalhadoMin: 0, extrasMin: 0, debitoMin: 0, noturnoReduzidoMin: 0, faltas: 0, inconsistencias: 0 };
    const dias = datas.map((data) => {
      const diaSemana = diaSemanaDe(data);
      const lista = (porDia.get(data) ?? []).sort((a, b) => a.minutos - b.minutos);
      const jornadaDia = colaborador.horario?.dias.find((d) => d.diaSemana === diaSemana) ?? null;
      const foraDoContrato =
        data < colaborador.admissao.toISOString().slice(0, 10) ||
        (colaborador.demissao && data > colaborador.demissao.toISOString().slice(0, 10));

      const entrada = {
        marcacoes: lista.filter((m) => !m.desconsiderada).map((m) => m.minutos),
        jornada: foraDoContrato ? { folga: true } : jornadaDia,
        feriado: feriadosSet.has(data),
        toleranciaMinutos: colaborador.horario?.toleranciaMinutos ?? 10,
      };
      const apuracao: ResultadoApuracao =
        data > hoje && !lista.length ? DIA_FUTURO : data === hoje ? apurarDiaEmAndamento(entrada) : apurarDia(entrada);
      totais.previstoMin += apuracao.previstoMin;
      totais.trabalhadoMin += apuracao.trabalhadoMin;
      totais.extrasMin += apuracao.extrasMin;
      totais.debitoMin += apuracao.debitoMin;
      totais.noturnoReduzidoMin += apuracao.noturnoReduzidoMin;
      if (apuracao.situacao === 'FALTA') totais.faltas++;
      if (apuracao.inconsistente) totais.inconsistencias++;

      return {
        data,
        diaSemana,
        feriado: feriadosSet.get(data) ?? null,
        marcacoes: lista.map(({ minutos: _m, ...resto }) => resto),
        apuracao,
      };
    });

    return {
      colaborador: { id: colaborador.id, nome: colaborador.nome, cpf: colaborador.cpf, matricula: colaborador.matricula, horario: colaborador.horario?.nome ?? null },
      empresa: { razaoSocial: colaborador.empresa.razaoSocial, cnpj: colaborador.empresa.cnpj },
      periodo: { inicio: datas[0], fim: datas[datas.length - 1] },
      dias,
      totais,
    };
  }
}
