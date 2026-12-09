/** Fuso padrão das empresas (Brasília). Fuso por empresa entra numa fase seguinte. */
export const FUSO_PADRAO = 'America/Sao_Paulo';

/** Converte "HH:mm" em minutos desde a meia-noite. */
export function hhmmParaMin(v: string): number {
  const [h, m] = v.split(':').map(Number);
  return h * 60 + m;
}

/** Converte minutos em "HH:mm" (aceita negativos, ex.: "-01:30"). */
export function minParaHhmm(total: number): string {
  const sinal = total < 0 ? '-' : '';
  const abs = Math.abs(Math.round(total));
  return `${sinal}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/** Data local (AAAA-MM-DD), minutos do dia e dia da semana de um instante, no fuso informado. */
export function partesLocais(instante: Date, fuso = FUSO_PADRAO) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: fuso,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      weekday: 'short',
    })
      .formatToParts(instante)
      .map((x) => [x.type, x.value]),
  );
  const dias = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return {
    data: `${p.year}-${p.month}-${p.day}`,
    minutos: Number(p.hour) * 60 + Number(p.minute),
    diaSemana: dias.indexOf(p.weekday),
  };
}

/** Lista as datas (AAAA-MM-DD) entre início e fim, inclusive. */
export function datasEntre(inicio: string, fim: string, maximo = 400): string[] {
  const out: string[] = [];
  const d = new Date(`${inicio}T12:00:00Z`);
  const f = new Date(`${fim}T12:00:00Z`);
  // Teto de segurança: um período enorme na URL não pode gerar milhões de datas na memória.
  while (d <= f && out.length < maximo) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** Dia da semana (0 = domingo) de uma data AAAA-MM-DD. */
export function diaSemanaDe(data: string): number {
  return new Date(`${data}T12:00:00Z`).getUTCDay();
}
