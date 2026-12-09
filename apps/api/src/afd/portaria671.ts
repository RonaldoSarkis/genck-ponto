/**
 * Arquivos fiscais da Portaria MTP 671/2021, conforme os leiautes publicados pelo MTE:
 * - AFD do REP-P (Anexo I, leiaute 004): cabeçalho tipo 1, marcações tipo 7 com hash SHA-256 encadeado, trailer tipo 9.
 * - AEJ (Anexo II, versão 002): registros 01 a 08 e 99, separados por "|".
 * Os dois terminam com a linha "ASSINATURA_DIGITAL_EM_ARQUIVO_P7S"; a assinatura em si vai num arquivo .p7s à parte.
 */
import { createHash } from 'node:crypto';
import { crc16Kermit } from './parser';

export const LINHA_ASSINATURA = 'ASSINATURA_DIGITAL_EM_ARQUIVO_P7S'.padEnd(100, ' ');
const FIM = '\r\n';

/** Texto com caracteres fora do ISO-8859-1 trocados, sem quebras e sem o separador do AEJ. */
export function textoSeguro(s: string, max: number) {
  return s
    .replace(/[\r\n|]/g, ' ')
    .replace(/[^\x20-\x7E -ÿ]/g, '?')
    .slice(0, max);
}
const alfa = (s: string, n: number) => textoSeguro(s, n).padEnd(n, ' ');
const num = (v: string | number, n: number) => String(v).replace(/\D/g, '').padStart(n, '0').slice(-n);

/** AAAA-MM-ddThh:mm:00-0300 (Brasília, sem horário de verão desde 2019). */
export function dataHora671(d: Date) {
  return `${new Date(d.getTime() - 3 * 3600_000).toISOString().slice(0, 16)}:00-0300`;
}

export interface RegistroRepP {
  nsr: number;
  dataHora: Date;
  cpf: string;
  gravadoEm: Date;
  /** 01 aplicativo móvel, 02 navegador, 03 aplicativo desktop, 04 dispositivo, 05 outro. */
  coletor: '01' | '02' | '03' | '04' | '05';
  offline: boolean;
}

/** Campos 1 a 7 do registro tipo 7, como aparecem no arquivo. */
function campos7(r: RegistroRepP) {
  return num(r.nsr, 9) + '7' + dataHora671(r.dataHora) + num(r.cpf, 12) + dataHora671(r.gravadoEm) + r.coletor + (r.offline ? '1' : '0');
}

/** SHA-256 dos campos 1 a 7 seguidos do hash do registro anterior (se houver). */
export function hashTipo7(r: RegistroRepP, anterior: string | null) {
  return createHash('sha256').update(campos7(r) + (anterior ?? '')).digest('hex');
}

/** Encadeia os hashes desde o primeiro registro; devolve as linhas tipo 7 a partir de "desde". */
export function linhasTipo7(registros: RegistroRepP[], incluir: (r: RegistroRepP) => boolean) {
  let anterior: string | null = null;
  const linhas: string[] = [];
  for (const r of registros) {
    const h = hashTipo7(r, anterior);
    if (incluir(r)) linhas.push(campos7(r) + h);
    anterior = h;
  }
  return linhas;
}

export interface Empregador {
  documento: string; // CNPJ (14) ou CPF (11)
  razaoSocial: string;
  cnoOuCaepf?: string | null;
}
export interface Desenvolvedor {
  documento?: string;
  nome: string;
  email?: string;
}

export function gerarAfdRepP(p: {
  empregador: Empregador;
  inpi?: string;
  desenvolvedor: Desenvolvedor;
  inicio: string;
  fim: string;
  geradoEm: Date;
  registros: RegistroRepP[];
}) {
  const tipoEmp = p.empregador.documento.length === 14 ? '1' : '2';
  const tipoDev = (p.desenvolvedor.documento ?? '').length === 11 ? '2' : '1';
  const cabecalho =
    '000000000' +
    '1' +
    tipoEmp +
    alfa(p.empregador.documento, 14) +
    num(p.empregador.cnoOuCaepf ?? '', 14) +
    alfa(p.empregador.razaoSocial, 150) +
    num(p.inpi ?? '', 17) +
    p.inicio +
    p.fim +
    dataHora671(p.geradoEm) +
    '004' +
    tipoDev +
    alfa(p.desenvolvedor.documento ?? '', 14) +
    alfa('', 30); // modelo: só para REP-C
  const tipo7 = linhasTipo7(p.registros, (r) => {
    const d = dataHora671(r.dataHora).slice(0, 10);
    return d >= p.inicio && d <= p.fim;
  });
  const trailer = '999999999' + num(0, 9) + num(0, 9) + num(0, 9) + num(0, 9) + num(0, 9) + num(tipo7.length, 9) + '9';
  return [cabecalho + crc16Kermit(cabecalho), ...tipo7, trailer, LINHA_ASSINATURA].join(FIM) + FIM;
}

// ---------------- AEJ ----------------

export interface Aej {
  empregador: Empregador;
  inicio: string;
  fim: string;
  geradoEm: Date;
  reps: Array<{ id: number; tipo: 1 | 2 | 3; numero?: string }>;
  vinculos: Array<{ id: number; cpf: string; nome: string; matriculaEsocial?: string | null }>;
  horarios: Array<{ codigo: string; duracaoMin: number; pares: Array<[string, string]> }>;
  marcacoes: Array<{
    vinculo: number;
    dataHora: Date;
    rep?: number;
    tipo: 'E' | 'S' | 'D';
    seq: number;
    fonte: 'O' | 'I' | 'P' | 'X' | 'T';
    horario?: string;
    motivo?: string;
  }>;
  ausencias: Array<{ vinculo: number; tipo: 1 | 2 | 3 | 4; data: string; minutos?: number; movimentoBanco?: 1 | 2 }>;
  programa: { nome: string; versao: string; desenvolvedor: Desenvolvedor };
}

const hhmm = (h: string) => h.replace(':', '');

export function gerarAej(a: Aej) {
  const l: string[][] = [];
  const doc = a.empregador.documento;
  const caepfOuCno = a.empregador.cnoOuCaepf?.replace(/\D/g, '') ?? '';
  l.push([
    '01',
    doc.length === 14 ? '1' : '2',
    doc,
    caepfOuCno.length === 14 ? caepfOuCno : '',
    caepfOuCno.length === 12 ? caepfOuCno : '',
    textoSeguro(a.empregador.razaoSocial, 150),
    a.inicio,
    a.fim,
    dataHora671(a.geradoEm),
    '002',
  ]);
  for (const r of a.reps) l.push(['02', String(r.id), String(r.tipo), r.numero ? num(r.numero, 17) : '']);
  for (const v of a.vinculos) l.push(['03', String(v.id), num(v.cpf, 11), textoSeguro(v.nome, 150)]);
  for (const h of a.horarios) l.push(['04', textoSeguro(h.codigo, 30), String(h.duracaoMin), ...h.pares.flatMap(([e, s]) => [hhmm(e), hhmm(s)])]);
  for (const m of a.marcacoes) {
    l.push([
      '05',
      String(m.vinculo),
      dataHora671(m.dataHora),
      m.rep ? String(m.rep) : '',
      m.tipo,
      String(m.seq).padStart(3, '0'),
      m.fonte,
      m.horario ? textoSeguro(m.horario, 30) : '',
      m.motivo ? textoSeguro(m.motivo, 150) : '',
    ]);
  }
  for (const v of a.vinculos) if (v.matriculaEsocial) l.push(['06', String(v.id), textoSeguro(v.matriculaEsocial, 30)]);
  for (const x of a.ausencias) {
    l.push(['07', String(x.vinculo), String(x.tipo), x.data, x.tipo === 3 ? String(x.minutos ?? 0) : '', x.tipo === 3 ? String(x.movimentoBanco ?? 1) : '']);
  }
  const d = a.programa.desenvolvedor;
  l.push(['08', textoSeguro(a.programa.nome, 150), textoSeguro(a.programa.versao, 8), (d.documento ?? '').length === 11 ? '2' : '1', d.documento ?? '', textoSeguro(d.nome, 150), textoSeguro(d.email ?? '', 50)]);
  const conta = (t: string) => String(l.filter((x) => x[0] === t).length);
  l.push(['99', ...['01', '02', '03', '04', '05', '06', '07', '08'].map(conta)]);
  return [...l.map((x) => x.join('|')), LINHA_ASSINATURA].join(FIM) + FIM;
}
