import { describe, expect, it } from 'vitest';
import { apurarDia, apurarDiaEmAndamento, JornadaDia } from './apuracao';
import { hhmmParaMin as m, minParaHhmm, partesLocais } from './tempo';

const comercial: JornadaDia = { folga: false, entrada1: '08:00', saida1: '12:00', entrada2: '13:00', saida2: '17:00' };

describe('apurarDia', () => {
  it('dia normal sem extras nem débitos', () => {
    const r = apurarDia({ marcacoes: [m('08:00'), m('12:00'), m('13:00'), m('17:00')], jornada: comercial, feriado: false, toleranciaMinutos: 10 });
    expect(r).toMatchObject({ previstoMin: 480, trabalhadoMin: 480, extrasMin: 0, debitoMin: 0, situacao: 'NORMAL' });
  });

  it('desconsidera diferença dentro da tolerância de 10 minutos', () => {
    const r = apurarDia({ marcacoes: [m('08:05'), m('12:00'), m('13:00'), m('17:03')], jornada: comercial, feriado: false, toleranciaMinutos: 10 });
    expect(r.trabalhadoMin).toBe(478);
    expect(r.debitoMin).toBe(0);
  });

  it('conta toda a diferença quando passa da tolerância', () => {
    const r = apurarDia({ marcacoes: [m('08:00'), m('12:00'), m('13:00'), m('18:00')], jornada: comercial, feriado: false, toleranciaMinutos: 10 });
    expect(r.extrasMin).toBe(60);
    const atraso = apurarDia({ marcacoes: [m('08:30'), m('12:00'), m('13:00'), m('17:00')], jornada: comercial, feriado: false, toleranciaMinutos: 10 });
    expect(atraso.debitoMin).toBe(30);
  });

  it('marca falta quando não há marcações em dia de trabalho', () => {
    const r = apurarDia({ marcacoes: [], jornada: comercial, feriado: false, toleranciaMinutos: 10 });
    expect(r).toMatchObject({ situacao: 'FALTA', debitoMin: 480 });
  });

  it('número ímpar de marcações deixa o dia inconsistente', () => {
    const r = apurarDia({ marcacoes: [m('08:00'), m('12:00'), m('13:00')], jornada: comercial, feriado: false, toleranciaMinutos: 10 });
    expect(r.inconsistente).toBe(true);
    expect(r.situacao).toBe('INCOMPLETO');
    expect(r.trabalhadoMin).toBe(240);
  });

  it('trabalho em folga ou feriado é todo hora extra', () => {
    const folga = apurarDia({ marcacoes: [m('08:00'), m('12:00')], jornada: { folga: true }, feriado: false, toleranciaMinutos: 10 });
    expect(folga).toMatchObject({ extrasMin: 240, situacao: 'FOLGA' });
    const feriado = apurarDia({ marcacoes: [m('08:00'), m('12:00')], jornada: comercial, feriado: true, toleranciaMinutos: 10 });
    expect(feriado).toMatchObject({ previstoMin: 0, extrasMin: 240, situacao: 'FERIADO' });
  });

  it('calcula adicional noturno com hora reduzida', () => {
    const r = apurarDia({ marcacoes: [m('18:00'), m('23:00')], jornada: { folga: false, entrada1: '18:00', saida1: '23:00' }, feriado: false, toleranciaMinutos: 10 });
    expect(r.noturnoMin).toBe(60);
    expect(r.noturnoReduzidoMin).toBe(69);
  });
});

describe('justificativas e abonos', () => {
  const base = { jornada: comercial, feriado: false, toleranciaMinutos: 10 };
  it('atestado de dia inteiro abona a jornada e não conta falta', () => {
    const r = apurarDia({ ...base, marcacoes: [], abono: { diaInteiro: true, minutos: 0 } });
    expect(r).toMatchObject({ situacao: 'ABONADO', abonadoMin: 480, debitoMin: 0, extrasMin: 0 });
  });
  it('abono parcial cobre só o que faltou e nunca vira hora extra', () => {
    // consulta médica das 08:00 às 10:00; chegou às 10:00
    const r = apurarDia({ ...base, marcacoes: [m('10:00'), m('12:00'), m('13:00'), m('17:00')], abono: { diaInteiro: false, minutos: 120 } });
    expect(r).toMatchObject({ abonadoMin: 120, debitoMin: 0, extrasMin: 0, situacao: 'NORMAL' });
    const sobra = apurarDia({ ...base, marcacoes: [m('08:00'), m('12:00'), m('13:00'), m('17:00')], abono: { diaInteiro: false, minutos: 120 } });
    expect(sobra).toMatchObject({ abonadoMin: 0, extrasMin: 0 });
  });
  it('justificativa sem abono registra o motivo mas mantém o débito', () => {
    const r = apurarDia({ ...base, marcacoes: [], justificadoSemAbono: true });
    expect(r).toMatchObject({ situacao: 'FALTA_JUSTIFICADA', debitoMin: 480, abonadoMin: 0 });
  });
});

describe('apurarDiaEmAndamento', () => {
  it('não cobra falta nem aponta inconsistência no dia de hoje', () => {
    const r = apurarDiaEmAndamento({ marcacoes: [m('08:00')], jornada: comercial, feriado: false, toleranciaMinutos: 10 });
    expect(r).toMatchObject({ situacao: 'EM_ANDAMENTO', debitoMin: 0, inconsistente: false });
  });
});

describe('tempo', () => {
  it('formata minutos', () => {
    expect(minParaHhmm(90)).toBe('01:30');
    expect(minParaHhmm(-45)).toBe('-00:45');
  });
  it('converte instante para o horário de Brasília', () => {
    const p = partesLocais(new Date('2026-11-26T11:30:00Z'));
    expect(p).toEqual({ data: '2026-11-26', minutos: 8 * 60 + 30, diaSemana: 4 });
  });
});
