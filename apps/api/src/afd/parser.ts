/**
 * Leitura do AFD (Arquivo Fonte de Dados) gerado pelos relógios de ponto.
 *
 * Layouts aceitos:
 * - Portaria MTP 671/2021 (Anexo I): cabeçalho de 302 posições, marcação tipo 3 (REP-C) com
 *   data/hora ISO com fuso e CPF do trabalhador, e tipo 7 (REP-P).
 * - Portaria MTE 1.510/2009 (relógios antigos ainda em uso): cabeçalho de 232 posições,
 *   marcação tipo 3 com data DDMMAAAA, hora HHMM e PIS do trabalhador.
 *
 * O arquivo é só lido: nada nele é executado, e textos livres (razão social) não são usados
 * para decisões. Os registros de outros tipos (2, 4, 5, 6) são contados e ignorados.
 */

export type LayoutAfd = '671' | '1510';

export interface CabecalhoAfd {
  layout: LayoutAfd;
  tipoEmpregador: '1' | '2'; // 1 = CNPJ, 2 = CPF
  documentoEmpregador: string;
  numeroSerie: string;
  dataInicial: string | null;
  dataFinal: string | null;
}

export interface MarcacaoAfd {
  linha: number;
  nsr: number;
  dataHora: Date;
  /** CPF com 11 dígitos (layout 671). */
  cpf?: string;
  /** PIS com 11 dígitos (layout 1510). */
  pis?: string;
}

export interface Aviso {
  linha: number;
  motivo: string;
}

export interface ResultadoAfd {
  cabecalho: CabecalhoAfd | null;
  marcacoes: MarcacaoAfd[];
  avisos: Aviso[];
  invalidas: number;
  totalLinhas: number;
  outrosRegistros: number;
}

export const MAX_LINHAS = 500_000;
const MAX_AVISOS = 200;

/** Decodifica como UTF-8; se não for UTF-8 válido, como ISO-8859-1 (padrão de muitos relógios). */
export function decodificar(buf: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('latin1').decode(buf);
  }
}

const so = (s: string, re: RegExp) => re.test(s);
const DIGITOS = /^\d+$/;

function dataIso671(s: string): Date | null {
  // AAAA-MM-DDThh:mm:00-0300 (24 posições)
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})([+-])(\d{2})(\d{2})$/.exec(s);
  if (!m) return null;
  const [, a, me, d, h, mi, se, sinal, oh, om] = m;
  const data = new Date(`${a}-${me}-${d}T${h}:${mi}:${se}${sinal}${oh}:${om}`);
  return Number.isNaN(data.getTime()) ? null : validarCalendario(data, a, me, d, h, mi, sinal, oh, om);
}

function validarCalendario(data: Date, a: string, me: string, d: string, h: string, mi: string, sinal: string, oh: string, om: string) {
  // Recusa datas como 31/02 que o JavaScript "corrige" sozinho.
  const deslocMin = (sinal === '-' ? -1 : 1) * (Number(oh) * 60 + Number(om));
  const local = new Date(data.getTime() + deslocMin * 60_000);
  const ok =
    local.getUTCFullYear() === Number(a) &&
    local.getUTCMonth() + 1 === Number(me) &&
    local.getUTCDate() === Number(d) &&
    local.getUTCHours() === Number(h) &&
    local.getUTCMinutes() === Number(mi);
  return ok ? data : null;
}

function data1510(ddmmaaaa: string, hhmm: string): Date | null {
  if (!so(ddmmaaaa, /^\d{8}$/) || !so(hhmm, /^\d{4}$/)) return null;
  const d = ddmmaaaa.slice(0, 2);
  const m = ddmmaaaa.slice(2, 4);
  const a = ddmmaaaa.slice(4, 8);
  const h = hhmm.slice(0, 2);
  const mi = hhmm.slice(2, 4);
  // Relógios da 1.510 gravam hora local sem fuso: Brasília (UTC-3, sem horário de verão desde 2019).
  const data = new Date(`${a}-${m}-${d}T${h}:${mi}:00-03:00`);
  if (Number.isNaN(data.getTime())) return null;
  return validarCalendario(data, a, m, d, h, mi, '-', '03', '00');
}

function dataSimples1510(ddmmaaaa: string) {
  return /^\d{8}$/.test(ddmmaaaa) ? `${ddmmaaaa.slice(4, 8)}-${ddmmaaaa.slice(2, 4)}-${ddmmaaaa.slice(0, 2)}` : null;
}

export function lerAfd(conteudo: string): ResultadoAfd {
  const linhas = conteudo.replace(/^﻿/, '').split(/\r?\n/);
  while (linhas.length && linhas[linhas.length - 1].trim() === '') linhas.pop();
  const r: ResultadoAfd = { cabecalho: null, marcacoes: [], avisos: [], invalidas: 0, totalLinhas: linhas.length, outrosRegistros: 0 };
  const avisar = (linha: number, motivo: string) => {
    if (r.avisos.length < MAX_AVISOS) r.avisos.push({ linha, motivo });
  };
  if (linhas.length > MAX_LINHAS) {
    avisar(0, `Arquivo com mais de ${MAX_LINHAS} linhas`);
    return r;
  }

  for (let i = 0; i < linhas.length; i++) {
    const n = i + 1;
    const l = linhas[i].replace(/\s+$/, '');
    if (!l) continue;
    const nsrTxt = l.slice(0, 9);
    const tipo = l.charAt(9);

    if (tipo === '1' && nsrTxt === '000000000') {
      if (r.cabecalho) {
        avisar(n, 'Cabeçalho repetido ignorado');
        continue;
      }
      const tipoEmp = l.charAt(10);
      if (tipoEmp !== '1' && tipoEmp !== '2') {
        avisar(n, 'Cabeçalho com tipo de empregador inválido');
        continue;
      }
      if (l.length >= 298) {
        r.cabecalho = {
          layout: '671',
          tipoEmpregador: tipoEmp,
          documentoEmpregador: l.slice(11, 25).trim(),
          numeroSerie: l.slice(189, 206).trim(),
          dataInicial: /^\d{4}-\d{2}-\d{2}$/.test(l.slice(206, 216)) ? l.slice(206, 216) : null,
          dataFinal: /^\d{4}-\d{2}-\d{2}$/.test(l.slice(216, 226)) ? l.slice(216, 226) : null,
        };
      } else if (l.length >= 232) {
        r.cabecalho = {
          layout: '1510',
          tipoEmpregador: tipoEmp,
          documentoEmpregador: l.slice(11, 25).trim(),
          numeroSerie: l.slice(187, 204).trim(),
          dataInicial: dataSimples1510(l.slice(204, 212)),
          dataFinal: dataSimples1510(l.slice(212, 220)),
        };
      } else avisar(n, 'Cabeçalho com tamanho fora do padrão');
      continue;
    }
    if (nsrTxt === '999999999') continue; // trailer
    if (!DIGITOS.test(nsrTxt)) {
      r.invalidas++;
      avisar(n, 'Linha sem NSR numérico');
      continue;
    }
    const nsr = Number(nsrTxt);

    if (tipo === '3' || tipo === '7') {
      if (!r.cabecalho) {
        r.invalidas++;
        avisar(n, 'Marcação antes do cabeçalho');
        continue;
      }
      if (r.cabecalho.layout === '671') {
        if (l.length < 46) {
          r.invalidas++;
          avisar(n, 'Marcação com tamanho fora do padrão');
          continue;
        }
        const dataHora = dataIso671(l.slice(10, 34));
        const cpf12 = l.slice(34, 46);
        if (!dataHora || !DIGITOS.test(cpf12)) {
          r.invalidas++;
          avisar(n, 'Data/hora ou CPF inválido');
          continue;
        }
        r.marcacoes.push({ linha: n, nsr, dataHora, cpf: cpf12.slice(-11) });
      } else {
        if (tipo !== '3' || l.length < 34) {
          r.invalidas++;
          avisar(n, 'Marcação com tamanho fora do padrão');
          continue;
        }
        const dataHora = data1510(l.slice(10, 18), l.slice(18, 22));
        const pis12 = l.slice(22, 34);
        if (!dataHora || !DIGITOS.test(pis12)) {
          r.invalidas++;
          avisar(n, 'Data/hora ou PIS inválido');
          continue;
        }
        r.marcacoes.push({ linha: n, nsr, dataHora, pis: pis12.slice(-11) });
      }
      continue;
    }
    if (['2', '4', '5', '6'].includes(tipo)) {
      r.outrosRegistros++;
      continue;
    }
    r.invalidas++;
    avisar(n, 'Tipo de registro desconhecido');
  }

  // Sequência de NSR: falhas e repetições indicam arquivo incompleto ou adulterado.
  const ordenadas = [...r.marcacoes].sort((a, b) => a.nsr - b.nsr);
  for (let i = 1; i < ordenadas.length; i++) {
    if (ordenadas[i].nsr === ordenadas[i - 1].nsr) avisar(ordenadas[i].linha, `NSR ${ordenadas[i].nsr} repetido no arquivo`);
  }
  return r;
}

/** Mostra só o fim do documento (LGPD: avisos e telas não precisam do CPF/PIS inteiro). */
export const mascarar = (doc: string) => `***.${doc.slice(-5, -2)}-${doc.slice(-2)}`;
