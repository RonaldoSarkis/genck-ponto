/**
 * Gera arquivos AFD de exemplo (layout da Portaria 671), usados nos testes e na demonstração.
 * O CRC-16 das linhas é preenchido com "0000": o Genck Ponto não depende dele para importar.
 */
const pad = (s: string, n: number) => s.padEnd(n, ' ').slice(0, n);
const nsr = (n: number) => String(n).padStart(9, '0');

/** Data/hora no formato do AFD 671, no fuso de Brasília: AAAA-MM-DDThh:mm:00-0300. */
export function dataHoraAfd(d: Date) {
  const local = new Date(d.getTime() - 3 * 3600_000).toISOString();
  return `${local.slice(0, 16)}:00-0300`;
}

export function gerarAfd671(p: { cnpj: string; razaoSocial: string; serie: string; marcacoes: Array<{ nsr: number; dataHora: Date; cpf: string }> }) {
  const datas = p.marcacoes.map((m) => dataHoraAfd(m.dataHora).slice(0, 10)).sort();
  const cab =
    '000000000' + '1' + '1' + p.cnpj.padStart(14, '0') + ''.padEnd(14, ' ') + pad(p.razaoSocial, 150) + p.serie.padStart(17, '0') +
    (datas[0] ?? '2026-01-01') + (datas[datas.length - 1] ?? '2026-01-01') + dataHoraAfd(new Date()) + '003' + '1' + '00000000000000' + pad('Exemplo Genck', 30) + '0000';
  const linhas = p.marcacoes.map((m) => nsr(m.nsr) + '3' + dataHoraAfd(m.dataHora) + m.cpf.padStart(12, '0') + '0000');
  const trailer = '999999999' + nsr(0) + nsr(p.marcacoes.length) + nsr(0) + nsr(0) + nsr(0) + '9' + nsr(0);
  return [cab, ...linhas, trailer].join('\r\n') + '\r\n';
}
