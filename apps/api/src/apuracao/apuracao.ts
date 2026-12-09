import { hhmmParaMin } from './tempo';

export interface JornadaDia {
  folga: boolean;
  entrada1?: string | null;
  saida1?: string | null;
  entrada2?: string | null;
  saida2?: string | null;
}

export interface EntradaApuracao {
  /** Marcações válidas do dia, em minutos desde a meia-noite local. */
  marcacoes: number[];
  jornada: JornadaDia | null;
  feriado: boolean;
  /** Tolerância diária total (CLT art. 58, §1º). */
  toleranciaMinutos: number;
  /** Justificativas do dia que abonam (atestado, folga compensatória...). */
  abono?: { diaInteiro: boolean; minutos: number };
  /** Falta justificada sem abono (ex.: falta não remunerada com motivo registrado). */
  justificadoSemAbono?: boolean;
}

export type Situacao = 'NORMAL' | 'FALTA' | 'FALTA_JUSTIFICADA' | 'ABONADO' | 'FOLGA' | 'FERIADO' | 'INCOMPLETO' | 'SEM_HORARIO' | 'FUTURO' | 'EM_ANDAMENTO' | 'AFASTADO';

export interface ResultadoApuracao {
  previstoMin: number;
  trabalhadoMin: number;
  /** Tempo abonado por justificativa: conta como trabalhado, mas nunca gera hora extra. */
  abonadoMin: number;
  extrasMin: number;
  debitoMin: number;
  /** Minutos-relógio trabalhados entre 22h e 5h. */
  noturnoMin: number;
  /** Horas noturnas convertidas pela hora reduzida de 52min30s (CLT art. 73, §1º). */
  noturnoReduzidoMin: number;
  situacao: Situacao;
  inconsistente: boolean;
}

const NOTURNO: Array<[number, number]> = [
  [0, 5 * 60],
  [22 * 60, 24 * 60],
];

function sobreposicao(a: [number, number], b: [number, number]) {
  return Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));
}

/** Intervalos previstos da jornada do dia. */
export function intervalosJornada(j: JornadaDia | null): Array<[number, number]> {
  if (!j || j.folga) return [];
  const pares: Array<[string | null | undefined, string | null | undefined]> = [
    [j.entrada1, j.saida1],
    [j.entrada2, j.saida2],
  ];
  return pares
    .filter((p): p is [string, string] => !!p[0] && !!p[1])
    .map(([e, s]) => {
      const ini = hhmmParaMin(e);
      let fim = hhmmParaMin(s);
      if (fim <= ini) fim += 24 * 60; // período que atravessa a meia-noite
      return [ini, fim];
    });
}

/** Dia ainda não ocorrido: nada é previsto nem cobrado. */
export const DIA_FUTURO: ResultadoApuracao = {
  previstoMin: 0,
  trabalhadoMin: 0,
  abonadoMin: 0,
  extrasMin: 0,
  debitoMin: 0,
  noturnoMin: 0,
  noturnoReduzidoMin: 0,
  situacao: 'FUTURO',
  inconsistente: false,
};

/** Dia de hoje: mostra o que já foi trabalhado, sem cobrar falta nem apontar inconsistência antes do fim do dia. */
export function apurarDiaEmAndamento(e: EntradaApuracao): ResultadoApuracao {
  const r = apurarDia(e);
  return { ...r, extrasMin: 0, debitoMin: 0, inconsistente: false, situacao: 'EM_ANDAMENTO' };
}

/**
 * Apura um dia de trabalho.
 * Regras da Fase 1: pares entrada/saída em ordem; número ímpar de marcações marca o dia como
 * inconsistente (a última fica sem par); diferença dentro da tolerância diária é desconsiderada.
 * Jornadas que viram a meia-noite com marcações em dois dias entram na Fase 2.
 */
export function apurarDia(e: EntradaApuracao): ResultadoApuracao {
  const marcacoes = [...e.marcacoes].sort((a, b) => a - b);
  const pares: Array<[number, number]> = [];
  for (let i = 0; i + 1 < marcacoes.length; i += 2) pares.push([marcacoes[i], marcacoes[i + 1]]);
  const inconsistente = marcacoes.length % 2 === 1;

  const trabalhadoMin = pares.reduce((s, [a, b]) => s + (b - a), 0);
  const noturnoMin = pares.reduce((s, p) => s + NOTURNO.reduce((t, n) => t + sobreposicao(p, n), 0), 0);
  const noturnoReduzidoMin = Math.round((noturnoMin * 60) / 52.5);

  const semJornada = e.jornada === null;
  const previstoMin =
    e.feriado || semJornada ? 0 : intervalosJornada(e.jornada).reduce((s, [a, b]) => s + (b - a), 0);

  // O abono cobre só o que falta para completar a jornada prevista.
  const faltante = Math.max(previstoMin - trabalhadoMin, 0);
  const abonadoMin = e.abono ? Math.min(e.abono.diaInteiro ? previstoMin : e.abono.minutos, faltante) : 0;

  let diferenca = trabalhadoMin + abonadoMin - previstoMin;
  if (previstoMin > 0 && Math.abs(diferenca) <= e.toleranciaMinutos) diferenca = 0;

  let situacao: Situacao;
  if (inconsistente) situacao = 'INCOMPLETO';
  else if (e.feriado) situacao = 'FERIADO';
  else if (semJornada) situacao = 'SEM_HORARIO';
  else if (e.jornada?.folga) situacao = 'FOLGA';
  else if (marcacoes.length === 0 && previstoMin > 0) {
    situacao = abonadoMin >= previstoMin ? 'ABONADO' : e.justificadoSemAbono || abonadoMin > 0 ? 'FALTA_JUSTIFICADA' : 'FALTA';
  } else situacao = 'NORMAL';

  return {
    previstoMin,
    trabalhadoMin,
    abonadoMin,
    extrasMin: Math.max(diferenca, 0),
    debitoMin: Math.max(-diferenca, 0),
    noturnoMin,
    noturnoReduzidoMin,
    situacao,
    inconsistente,
  };
}
