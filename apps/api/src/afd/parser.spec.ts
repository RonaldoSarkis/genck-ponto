import { describe, expect, it } from 'vitest';
import { crc16Kermit, decodificar, lerAfd, mascarar } from './parser';

const pad = (s: string, n: number) => s.padEnd(n, ' ').slice(0, n);
const nsr = (n: number) => String(n).padStart(9, '0');
const c = (l: string) => l + crc16Kermit(l);

export function cabecalho671(cnpj: string, serie: string) {
  return c(
    '000000000' + '1' + '1' + cnpj.padStart(14, '0') + ''.padEnd(14, ' ') + pad('EMPRESA DEMONSTRAÇÃO LTDA', 150) + serie.padStart(17, '0') +
    '2026-11-01' + '2026-11-30' + '2026-12-01T08:00:00-0300' + '003' + '1' + '11222333000181' + pad('iDClass 671', 30),
  );
}
export const marcacao671 = (n: number, iso: string, cpf: string) => c(nsr(n) + '3' + iso + cpf.padStart(12, '0'));

export function cabecalho1510(cnpj: string, serie: string) {
  return '000000000' + '1' + '1' + cnpj.padStart(14, '0') + ''.padEnd(12, '0') + pad('EMPRESA ANTIGA', 150) + serie.padStart(17, '0') + '01112026' + '30112026' + '01122026' + '0800';
}
export const marcacao1510 = (n: number, ddmmaaaa: string, hhmm: string, pis: string) => nsr(n) + '3' + ddmmaaaa + hhmm + pis.padStart(12, '0');

describe('leitura de AFD', () => {
  it('lê o layout da Portaria 671 (CPF e data com fuso)', () => {
    const txt = [cabecalho671('11222333000181', '00004004330000123'), marcacao671(1, '2026-11-03T08:01:00-0300', '52998224725'), nsr(2) + '5' + 'x'.repeat(80), '999999999' + '0'.repeat(55)].join('\r\n');
    const r = lerAfd(txt);
    expect(r.cabecalho).toMatchObject({ layout: '671', documentoEmpregador: '11222333000181', numeroSerie: '00004004330000123', dataInicial: '2026-11-01' });
    expect(r.marcacoes).toHaveLength(1);
    expect(r.marcacoes[0].cpf).toBe('52998224725');
    expect(r.marcacoes[0].dataHora.toISOString()).toBe('2026-11-03T11:01:00.000Z');
    expect(r.outrosRegistros).toBe(1);
    expect(r.invalidas).toBe(0);
  });

  it('lê o layout antigo da Portaria 1.510 (PIS e hora de Brasília)', () => {
    const r = lerAfd([cabecalho1510('11222333000181', '123'), marcacao1510(7, '03112026', '1745', '12345678919')].join('\n'));
    expect(r.cabecalho?.layout).toBe('1510');
    expect(r.cabecalho?.numeroSerie).toBe('00000000000000123');
    expect(r.marcacoes[0]).toMatchObject({ nsr: 7, pis: '12345678919' });
    expect(r.marcacoes[0].dataHora.toISOString()).toBe('2026-11-03T20:45:00.000Z');
  });

  it('recusa datas impossíveis, linhas truncadas e lixo, sem parar a leitura', () => {
    const r = lerAfd(
      [cabecalho671('11222333000181', '1'), marcacao671(1, '2026-02-31T08:00:00-0300', '52998224725'), nsr(2) + '3' + '2026-11', 'abc', marcacao671(3, '2026-11-03T08:00:00-0300', '52998224725')].join('\n'),
    );
    expect(r.marcacoes.map((m) => m.nsr)).toEqual([3]);
    expect(r.invalidas).toBe(3);
    expect(r.avisos.map((a) => a.linha)).toEqual([2, 3, 4]);
  });

  it('aponta NSR repetido e marcação sem cabeçalho', () => {
    expect(lerAfd(marcacao671(1, '2026-11-03T08:00:00-0300', '1')).invalidas).toBe(1);
    const r = lerAfd([cabecalho671('1', '1'), marcacao671(5, '2026-11-03T08:00:00-0300', '1'), marcacao671(5, '2026-11-03T09:00:00-0300', '1')].join('\n'));
    expect(r.avisos.some((a) => a.motivo.includes('repetido'))).toBe(true);
  });

  it('CRC-16/KERMIT: vetor de referência e linha adulterada recusada', () => {
    expect(crc16Kermit('123456789')).toBe('2189');
    const boa = marcacao671(1, '2026-11-03T08:00:00-0300', '52998224725');
    const adulterada = boa.replace('T08:00', 'T07:00'); // troca a hora e mantém o CRC antigo
    const r = lerAfd([cabecalho671('1', '1'), boa, adulterada.replace(nsr(1), nsr(2))].join('\n'));
    expect(r.marcacoes.map((m) => m.nsr)).toEqual([1]);
    expect(r.avisos[0].motivo).toContain('CRC-16 inválido');
    expect(r.crcConferidos).toBe(2);
  });

  it('decodifica ISO-8859-1 e mascara documentos', () => {
    expect(decodificar(Buffer.from([0x45, 0x4d, 0x50, 0x52, 0x45, 0x53, 0x41, 0x20, 0xc7]))).toBe('EMPRESA Ç');
    expect(mascarar('52998224725')).toBe('***.247-25');
  });
});

describe('gerador de exemplo', () => {
  it('produz um arquivo que o leitor aceita sem avisos', async () => {
    const { gerarAfd671 } = await import('./exemplo');
    const txt = gerarAfd671({ cnpj: '11222333000181', razaoSocial: 'Teste', serie: '99', marcacoes: [{ nsr: 1, dataHora: new Date('2026-11-03T11:01:00Z'), cpf: '52998224725' }] });
    const r = lerAfd(txt);
    expect(r.avisos).toEqual([]);
    expect(r.marcacoes[0].dataHora.toISOString()).toBe('2026-11-03T11:01:00.000Z');
  });
});
