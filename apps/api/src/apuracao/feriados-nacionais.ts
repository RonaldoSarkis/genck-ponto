/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano). */
export function pascoa(ano: number): string {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

function somarDias(iso: string, dias: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/**
 * Feriados nacionais (Lei 662/1949, Lei 6.802/1980, Lei 14.759/2023) e a Sexta-feira Santa.
 * Feriados estaduais, municipais e pontos facultativos (Carnaval, Corpus Christi) são cadastrados à parte.
 */
export function feriadosNacionais(ano: number): Array<{ data: string; descricao: string }> {
  const f = (md: string, descricao: string) => ({ data: `${ano}-${md}`, descricao });
  const lista = [
    f('01-01', 'Confraternização Universal'),
    { data: somarDias(pascoa(ano), -2), descricao: 'Sexta-feira Santa' },
    f('04-21', 'Tiradentes'),
    f('05-01', 'Dia do Trabalho'),
    f('09-07', 'Independência do Brasil'),
    f('10-12', 'Nossa Senhora Aparecida'),
    f('11-02', 'Finados'),
    f('11-15', 'Proclamação da República'),
    f('12-25', 'Natal'),
  ];
  if (ano >= 2024) lista.push(f('11-20', 'Dia Nacional de Zumbi e da Consciência Negra'));
  return lista.sort((a, b) => a.data.localeCompare(b.data));
}
