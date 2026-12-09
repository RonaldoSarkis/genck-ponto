/**
 * Férias (CLT arts. 130, 134 e 137).
 *
 * - A cada 12 meses de contrato (período aquisitivo) o colaborador ganha 30 dias.
 * - As férias devem ser concedidas nos 12 meses seguintes (período concessivo); depois disso, pagas em dobro.
 * - Podem ser divididas em até 3 períodos: um com pelo menos 14 dias e os demais com pelo menos 5.
 * - Não podem começar nos 2 dias que antecedem feriado ou o repouso semanal.
 *
 * Fora do automático (o gestor confere): redução de dias por faltas (art. 130) e
 * perda do direito por licenças longas (art. 133).
 */

export const DIAS_DIREITO = 30;
export const MAX_FRACOES = 3;

export interface FeriasGozo {
  aquisitivoInicio: string;
  inicio: string;
  fim: string;
}

export interface PeriodoAquisitivo {
  inicio: string;
  fim: string;
  /** Último dia para começar a gozar sem pagamento em dobro. */
  limiteConcessivo: string;
  direito: number;
  gozados: number;
  saldo: number;
  fracoes: number;
  /** Período aquisitivo ainda em andamento na data de referência. */
  emAquisicao: boolean;
  /** Passou o limite concessivo com saldo. */
  vencido: boolean;
}

export function diasEntre(inicio: string, fim: string) {
  return Math.round((Date.parse(`${fim}T00:00:00Z`) - Date.parse(`${inicio}T00:00:00Z`)) / 86_400_000) + 1;
}

export function somarDias(iso: string, dias: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function somarAnos(iso: string, anos: number) {
  const [a, m, d] = iso.split('-').map(Number);
  const alvo = new Date(Date.UTC(a + anos, m - 1, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimo));
  return alvo.toISOString().slice(0, 10);
}

/** Períodos aquisitivos desde a admissão até a referência, com o que já foi gozado em cada um. */
export function periodosAquisitivos(admissao: string, referencia: string, gozos: FeriasGozo[], demissao?: string | null): PeriodoAquisitivo[] {
  const ate = demissao && demissao < referencia ? demissao : referencia;
  const lista: PeriodoAquisitivo[] = [];
  // Teto de 60 anos de contrato: protege contra datas absurdas.
  for (let inicio = admissao, n = 0; inicio <= ate && n < 60; inicio = somarAnos(admissao, ++n)) {
    const fim = somarDias(somarAnos(admissao, n + 1), -1);
    const doPeriodo = gozos.filter((g) => g.aquisitivoInicio === inicio);
    const gozados = doPeriodo.reduce((t, g) => t + diasEntre(g.inicio, g.fim), 0);
    const limiteConcessivo = somarAnos(fim, 1);
    const saldo = Math.max(DIAS_DIREITO - gozados, 0);
    lista.push({
      inicio,
      fim,
      limiteConcessivo,
      direito: DIAS_DIREITO,
      gozados,
      saldo,
      fracoes: doPeriodo.length,
      emAquisicao: fim >= ate,
      vencido: saldo > 0 && limiteConcessivo < referencia,
    });
  }
  return lista;
}

export interface ContextoFerias {
  periodo: PeriodoAquisitivo;
  /** Gozos já lançados para o mesmo período aquisitivo. */
  anteriores: Array<{ inicio: string; fim: string }>;
  /** Datas de feriado (AAAA-MM-DD). */
  feriados: Set<string>;
  /** Dias da semana de repouso (0 = domingo). */
  diasRepouso: Set<number>;
}

/** Retorna a lista de problemas; vazia quando o lançamento respeita a CLT. */
export function validarFerias(inicio: string, fim: string, c: ContextoFerias): string[] {
  const erros: string[] = [];
  const dias = diasEntre(inicio, fim);
  if (dias < 5) erros.push('Cada período de férias precisa ter pelo menos 5 dias');
  if (dias > c.periodo.saldo) erros.push(`O período aquisitivo tem só ${c.periodo.saldo} dia(s) de saldo`);
  if (c.anteriores.length >= MAX_FRACOES) erros.push('As férias podem ser divididas em no máximo 3 períodos');

  // Ao menos um período com 14 dias ou mais: se este não tem, ainda precisa caber depois.
  const todos = [...c.anteriores.map((a) => diasEntre(a.inicio, a.fim)), dias];
  if (!todos.some((d) => d >= 14)) {
    const restante = c.periodo.saldo - dias;
    const fracoesRestantes = MAX_FRACOES - todos.length;
    if (restante < 14 || fracoesRestantes < 1) erros.push('Um dos períodos de férias precisa ter pelo menos 14 dias');
  }

  for (const d of [somarDias(inicio, 1), somarDias(inicio, 2)]) {
    const ds = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (c.feriados.has(d) || c.diasRepouso.has(ds)) {
      erros.push('As férias não podem começar nos 2 dias que antecedem feriado ou repouso semanal');
      break;
    }
  }
  return erros;
}
