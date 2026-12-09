import { describe, expect, it } from 'vitest';
import { calcularSaldo, movimentoDoDia, RegraBanco, somarMeses } from './banco-horas';

const regra: RegraBanco = { validadeMeses: 6, extrasParaBanco: true, debitosDoBanco: true, faltasDoBanco: false, multiplicadorDescanso: 1 };
const dia = (data: string, extrasMin = 0, debitoMin = 0, extra: Partial<{ situacao: string; descanso: boolean; compensadoMin: number }> = {}) => ({
  data,
  extrasMin,
  debitoMin,
  situacao: 'NORMAL',
  descanso: false,
  compensadoMin: 0,
  ...extra,
});

describe('movimentoDoDia', () => {
  it('extras viram crédito e atrasos viram débito', () => {
    expect(movimentoDoDia(dia('2026-11-03', 60), regra)).toEqual({ data: '2026-11-03', creditoMin: 60, debitoMin: 0 });
    expect(movimentoDoDia(dia('2026-11-04', 0, 30), regra)).toEqual({ data: '2026-11-04', creditoMin: 0, debitoMin: 30 });
  });

  it('falta só sai do banco quando a regra manda', () => {
    const falta = dia('2026-11-05', 0, 480, { situacao: 'FALTA' });
    expect(movimentoDoDia(falta, regra).debitoMin).toBe(0);
    expect(movimentoDoDia(falta, { ...regra, faltasDoBanco: true }).debitoMin).toBe(480);
  });

  it('aplica o multiplicador em folga e feriado', () => {
    expect(movimentoDoDia(dia('2026-11-15', 240, 0, { descanso: true }), { ...regra, multiplicadorDescanso: 2 }).creditoMin).toBe(480);
  });

  it('não credita quando as extras são pagas na folha', () => {
    expect(movimentoDoDia(dia('2026-11-03', 60), { ...regra, extrasParaBanco: false }).creditoMin).toBe(0);
  });

  it('folga compensatória debita o banco', () => {
    expect(movimentoDoDia(dia('2026-11-06', 0, 0, { situacao: 'ABONADO', compensadoMin: 480 }), regra).debitoMin).toBe(480);
  });
});

describe('somarMeses', () => {
  it('ajusta para o último dia do mês', () => {
    expect(somarMeses('2026-08-31', 6)).toBe('2027-02-28');
    expect(somarMeses('2026-01-15', 12)).toBe('2027-01-15');
  });
});

describe('calcularSaldo', () => {
  it('soma créditos e débitos usando primeiro os créditos mais antigos', () => {
    const s = calcularSaldo(
      [
        { data: '2026-01-10', creditoMin: 60, debitoMin: 0 },
        { data: '2026-02-10', creditoMin: 120, debitoMin: 0 },
        { data: '2026-03-01', creditoMin: 0, debitoMin: 90 },
      ],
      [],
      regra,
      '2026-03-01',
    );
    expect(s.saldoMin).toBe(90);
    expect(s.lotes).toEqual([{ origem: '2026-02-10', restanteMin: 90, venceEm: '2026-08-10' }]);
  });

  it('crédito não compensado vence após a validade', () => {
    const s = calcularSaldo([{ data: '2026-01-10', creditoMin: 60, debitoMin: 0 }], [], regra, '2026-07-11');
    expect(s).toMatchObject({ saldoMin: 0, vencidoMin: 60 });
    const noDia = calcularSaldo([{ data: '2026-01-10', creditoMin: 60, debitoMin: 0 }], [], regra, '2026-07-10');
    expect(noDia).toMatchObject({ saldoMin: 60, vencidoMin: 0, vencendo30DiasMin: 60 });
  });

  it('saldo devedor é quitado pelos próximos créditos', () => {
    const s = calcularSaldo(
      [
        { data: '2026-01-10', creditoMin: 0, debitoMin: 100 },
        { data: '2026-01-11', creditoMin: 60, debitoMin: 0 },
      ],
      [],
      regra,
      '2026-01-31',
    );
    expect(s.saldoMin).toBe(-40);
    expect(s.lotes).toEqual([]);
  });

  it('pagamento em folha quita primeiro as horas vencidas', () => {
    const s = calcularSaldo(
      [
        { data: '2026-01-10', creditoMin: 60, debitoMin: 0 },
        { data: '2026-06-01', creditoMin: 30, debitoMin: 0 },
      ],
      [{ data: '2026-07-20', minutos: -70, pagamento: true }],
      regra,
      '2026-07-31',
    );
    expect(s).toMatchObject({ vencidoMin: 0, saldoMin: 20 });
  });

  it('ajuste manual entra como crédito ou débito e ignora o que vem depois da referência', () => {
    const s = calcularSaldo(
      [{ data: '2026-12-01', creditoMin: 500, debitoMin: 0 }],
      [{ data: '2026-01-05', minutos: 45 }],
      regra,
      '2026-02-01',
    );
    expect(s).toMatchObject({ saldoMin: 45, creditosMin: 45 });
  });
});
