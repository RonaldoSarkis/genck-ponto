/**
 * Banco de horas (CLT art. 59, §§ 2º, 5º e 6º).
 *
 * - Horas extras viram crédito; atrasos e saídas antecipadas viram débito (conforme a regra).
 * - Débitos consomem primeiro os créditos mais antigos (fila FIFO).
 * - Crédito não compensado dentro da validade (6 meses no acordo individual, até 12 no coletivo)
 *   vence e precisa ser pago como hora extra: sai do saldo e aparece como "vencido".
 * - Saldo negativo (devedor) é quitado pelos próximos créditos.
 */

export interface RegraBanco {
  validadeMeses: number;
  /** Extras do dia vão para o banco (senão são pagas na folha). */
  extrasParaBanco: boolean;
  /** Atrasos e saídas antecipadas são descontados do banco (senão, da folha). */
  debitosDoBanco: boolean;
  /** Faltas de dia inteiro também saem do banco (o comum é descontar na folha). */
  faltasDoBanco: boolean;
  /** Multiplicador das horas trabalhadas em folga ou feriado (ex.: 2 = cada hora vale duas). */
  multiplicadorDescanso: number;
}

export interface DiaParaBanco {
  data: string;
  extrasMin: number;
  debitoMin: number;
  situacao: string;
  descanso: boolean; // folga ou feriado
  /** Minutos de folga compensatória (abono que usa o banco). */
  compensadoMin: number;
}

export interface MovimentoDia {
  data: string;
  creditoMin: number;
  debitoMin: number;
}

/** Quanto cada dia credita e debita no banco, segundo a regra. */
export function movimentoDoDia(d: DiaParaBanco, r: RegraBanco): MovimentoDia {
  const credito = r.extrasParaBanco ? Math.round(d.extrasMin * (d.descanso ? r.multiplicadorDescanso : 1)) : 0;
  const falta = d.situacao === 'FALTA' || d.situacao === 'FALTA_JUSTIFICADA';
  const debito = (falta ? r.faltasDoBanco : r.debitosDoBanco) ? d.debitoMin : 0;
  return { data: d.data, creditoMin: credito, debitoMin: debito + d.compensadoMin };
}

export interface Lancamento {
  data: string;
  /** Positivo = crédito, negativo = débito. */
  minutos: number;
  /** Pagamento em folha: consome primeiro as horas vencidas. */
  pagamento?: boolean;
}

export interface SaldoBanco {
  saldoMin: number;
  /** Créditos que passaram da validade sem compensação: devem ser pagos como hora extra. */
  vencidoMin: number;
  /** Créditos que vencem nos próximos 30 dias. */
  vencendo30DiasMin: number;
  creditosMin: number;
  debitosMin: number;
  /** Lotes de crédito ainda abertos, do mais antigo para o mais novo. */
  lotes: Array<{ origem: string; restanteMin: number; venceEm: string }>;
}

export function somarMeses(iso: string, meses: number) {
  const [a, m, d] = iso.split('-').map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 + meses, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimo));
  return alvo.toISOString().slice(0, 10);
}

function somarDias(iso: string, dias: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Calcula o saldo na data de referência (normalmente hoje). */
export function calcularSaldo(movimentos: MovimentoDia[], lancamentos: Lancamento[], regra: RegraBanco, referencia: string): SaldoBanco {
  type Evento = { data: string; credito: number; debito: number; pagamento: boolean };
  const eventos: Evento[] = [
    ...movimentos.map((m) => ({ data: m.data, credito: m.creditoMin, debito: m.debitoMin, pagamento: false })),
    ...lancamentos.map((l) => ({ data: l.data, credito: Math.max(l.minutos, 0), debito: Math.max(-l.minutos, 0), pagamento: !!l.pagamento })),
  ]
    .filter((e) => e.data <= referencia)
    .sort((a, b) => a.data.localeCompare(b.data));

  const lotes: Array<{ origem: string; restante: number; vence: string }> = [];
  let devedor = 0; // débitos sem crédito para cobrir
  let vencido = 0;
  let creditos = 0;
  let debitos = 0;

  const expirarAte = (data: string) => {
    while (lotes.length && lotes[0].vence < data) {
      vencido += lotes[0].restante;
      lotes.shift();
    }
  };

  for (const e of eventos) {
    expirarAte(e.data);
    creditos += e.credito;
    debitos += e.debito;
    if (e.credito) {
      let c = e.credito;
      const quita = Math.min(c, devedor);
      devedor -= quita;
      c -= quita;
      if (c) lotes.push({ origem: e.data, restante: c, vence: somarMeses(e.data, regra.validadeMeses) });
    }
    if (e.debito) {
      let d = e.debito;
      if (e.pagamento) {
        const p = Math.min(d, vencido); // pagamento quita primeiro o que venceu
        vencido -= p;
        d -= p;
      }
      while (d && lotes.length) {
        const usar = Math.min(d, lotes[0].restante);
        lotes[0].restante -= usar;
        d -= usar;
        if (!lotes[0].restante) lotes.shift();
      }
      devedor += d;
    }
  }
  expirarAte(referencia);

  const aberto = lotes.reduce((t, l) => t + l.restante, 0);
  const limite30 = somarDias(referencia, 30);
  return {
    saldoMin: aberto - devedor,
    vencidoMin: vencido,
    vencendo30DiasMin: lotes.filter((l) => l.vence <= limite30).reduce((t, l) => t + l.restante, 0),
    creditosMin: creditos,
    debitosMin: debitos,
    lotes: lotes.map((l) => ({ origem: l.origem, restanteMin: l.restante, venceEm: l.vence })),
  };
}
