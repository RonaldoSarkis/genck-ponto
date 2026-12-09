import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { crc16Kermit, lerAfd } from './parser';
import { dataHora671, gerarAej, gerarAfdRepP, hashTipo7, LINHA_ASSINATURA, RegistroRepP } from './portaria671';

const reg = (nsr: number, iso: string): RegistroRepP => ({ nsr, dataHora: new Date(iso), cpf: '52998224725', gravadoEm: new Date(iso), coletor: '02', offline: false });
const empregador = { documento: '11222333000181', razaoSocial: 'Comércio Exemplo Ltda' };

describe('AFD do REP-P (leiaute 004)', () => {
  const regs = [reg(1, '2026-10-31T11:00:00Z'), reg(2, '2026-11-02T11:00:00Z'), reg(3, '2026-11-02T20:00:00Z')];
  const afd = gerarAfdRepP({ empregador, inpi: '12345', desenvolvedor: { documento: '11444777000161', nome: 'Genck' }, inicio: '2026-11-01', fim: '2026-11-30', geradoEm: new Date('2026-12-01T12:00:00Z'), registros: regs });
  const linhas = afd.split('\r\n');

  it('tamanhos e posições do leiaute', () => {
    expect(linhas[0]).toHaveLength(302);
    expect(linhas[0].slice(250, 253)).toBe('004');
    expect(linhas[0].slice(189, 206)).toBe('00000000000012345');
    expect(crc16Kermit(linhas[0].slice(0, 298))).toBe(linhas[0].slice(298));
    expect(linhas[1]).toHaveLength(137);
    expect(linhas[1].slice(9, 10)).toBe('7');
    expect(linhas[1].slice(10, 34)).toBe('2026-11-02T08:00:00-0300');
    expect(linhas[1].slice(70, 72)).toBe('02');
    expect(linhas[3]).toBe('999999999' + '0'.repeat(45) + '000000002' + '9');
    expect(linhas[4]).toBe(LINHA_ASSINATURA);
    expect(afd.endsWith('\r\n')).toBe(true);
  });

  it('hash encadeado desde o primeiro registro, mesmo fora do período', () => {
    const h1 = hashTipo7(regs[0], null);
    const esperado = createHash('sha256').update(linhas[1].slice(0, 73) + h1).digest('hex');
    expect(linhas[1].slice(73)).toBe(esperado);
    expect(linhas[2].slice(73)).toBe(createHash('sha256').update(linhas[2].slice(0, 73) + esperado).digest('hex'));
  });

  it('o próprio leitor de AFD do sistema aceita o arquivo', () => {
    const r = lerAfd(afd);
    expect(r).toMatchObject({ invalidas: 0, assinado: true });
    expect(r.marcacoes).toHaveLength(2);
    expect(r.cabecalho?.documentoEmpregador).toBe('11222333000181');
  });

  it('data e hora no fuso de Brasília', () => {
    expect(dataHora671(new Date('2026-01-01T02:30:00Z'))).toBe('2025-12-31T23:30:00-0300');
  });
});

describe('AEJ (versão 002)', () => {
  const aej = gerarAej({
    empregador,
    inicio: '2026-11-01',
    fim: '2026-11-30',
    geradoEm: new Date('2026-12-01T12:00:00Z'),
    reps: [{ id: 1, tipo: 3, numero: '12345' }],
    vinculos: [{ id: 1, cpf: '52998224725', nome: 'Ana | Souza' }],
    horarios: [{ codigo: 'H1-1', duracaoMin: 480, pares: [['08:00', '12:00'], ['13:00', '17:00']] }],
    marcacoes: [
      { vinculo: 1, dataHora: new Date('2026-11-02T11:00:00Z'), rep: 1, tipo: 'E', seq: 1, fonte: 'O', horario: 'H1-1' },
      { vinculo: 1, dataHora: new Date('2026-11-02T15:00:00Z'), tipo: 'S', seq: 1, fonte: 'I', motivo: 'Esqueceu' },
    ],
    ausencias: [
      { vinculo: 1, tipo: 1, data: '2026-11-08' },
      { vinculo: 1, tipo: 3, data: '2026-11-03', minutos: 60, movimentoBanco: 1 },
    ],
    programa: { nome: 'Genck Ponto', versao: '0.2.0', desenvolvedor: { documento: '11444777000161', nome: 'Genck Soluções', email: 'contato@genck.com.br' } },
  });
  const linhas = aej.split('\r\n');

  it('registros na ordem, com separador e trailer', () => {
    expect(linhas[0]).toBe('01|1|11222333000181|||Comércio Exemplo Ltda|2026-11-01|2026-11-30|2026-12-01T09:00:00-0300|002');
    expect(linhas[1]).toBe('02|1|3|00000000000012345');
    expect(linhas[2]).toBe('03|1|52998224725|Ana   Souza'); // o "|" do nome não quebra o arquivo
    expect(linhas[3]).toBe('04|H1-1|480|0800|1200|1300|1700');
    expect(linhas[4]).toBe('05|1|2026-11-02T08:00:00-0300|1|E|001|O|H1-1|');
    expect(linhas[5]).toBe('05|1|2026-11-02T12:00:00-0300||S|001|I||Esqueceu');
    expect(linhas[6]).toBe('07|1|1|2026-11-08||');
    expect(linhas[7]).toBe('07|1|3|2026-11-03|60|1');
    expect(linhas[8]).toBe('08|Genck Ponto|0.2.0|1|11444777000161|Genck Soluções|contato@genck.com.br');
    expect(linhas[9]).toBe('99|1|1|1|1|2|0|2|1');
    expect(linhas[10]).toBe(LINHA_ASSINATURA);
  });
});
