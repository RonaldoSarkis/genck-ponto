import { describe, expect, it } from 'vitest';
import { ContextoFerias, diasEntre, periodosAquisitivos, validarFerias } from './ferias';

describe('periodosAquisitivos', () => {
  it('gera um período por ano de contrato, com limite concessivo e saldo', () => {
    const p = periodosAquisitivos('2024-03-04', '2026-12-09', [{ aquisitivoInicio: '2024-03-04', inicio: '2025-07-01', fim: '2025-07-20' }]);
    expect(p.map((x) => [x.inicio, x.fim, x.limiteConcessivo])).toEqual([
      ['2024-03-04', '2025-03-03', '2026-03-03'],
      ['2025-03-04', '2026-03-03', '2027-03-03'],
      ['2026-03-04', '2027-03-03', '2028-03-03'],
    ]);
    expect(p[0]).toMatchObject({ gozados: 20, saldo: 10, vencido: true, emAquisicao: false });
    expect(p[1]).toMatchObject({ saldo: 30, vencido: false });
    expect(p[2].emAquisicao).toBe(true);
  });

  it('para na demissão', () => {
    expect(periodosAquisitivos('2024-03-04', '2026-12-09', [], '2025-01-10')).toHaveLength(1);
  });

  it('admissão em 29/02 vira 28/02 nos anos comuns', () => {
    expect(periodosAquisitivos('2024-02-29', '2025-06-01', [])[1].inicio).toBe('2025-02-28');
  });
});

describe('validarFerias', () => {
  const periodo = periodosAquisitivos('2025-03-04', '2026-12-09', [])[0];
  const ctx = (anteriores: Array<{ inicio: string; fim: string }> = [], saldo = 30): ContextoFerias => ({
    periodo: { ...periodo, saldo },
    anteriores,
    feriados: new Set(['2026-12-25']),
    diasRepouso: new Set([0]),
  });

  it('aceita 30 dias começando numa segunda', () => {
    expect(validarFerias('2026-06-01', '2026-06-30', ctx())).toEqual([]);
    expect(diasEntre('2026-06-01', '2026-06-30')).toBe(30);
  });

  it('recusa começar a 2 dias do domingo ou de feriado', () => {
    expect(validarFerias('2026-06-05', '2026-06-24', ctx())[0]).toMatch(/2 dias que antecedem/); // sexta
    expect(validarFerias('2026-12-23', '2027-01-11', ctx())[0]).toMatch(/2 dias que antecedem/); // véspera de Natal
    expect(validarFerias('2026-06-04', '2026-06-23', ctx())).toEqual([]); // quinta
  });

  it('cada fração tem no mínimo 5 dias e uma delas 14', () => {
    expect(validarFerias('2026-06-01', '2026-06-04', ctx())).toContain('Cada período de férias precisa ter pelo menos 5 dias');
    // 10 + 10 deixaria só 10 dias para a última fração: nenhuma chegaria a 14.
    expect(validarFerias('2026-08-03', '2026-08-12', ctx([{ inicio: '2026-06-01', fim: '2026-06-10' }], 20))).toContain('Um dos períodos de férias precisa ter pelo menos 14 dias');
    expect(validarFerias('2026-08-03', '2026-08-12', ctx([{ inicio: '2026-06-01', fim: '2026-06-14' }], 16))).toEqual([]);
  });

  it('no máximo 3 frações e sem passar do saldo', () => {
    const tres = [
      { inicio: '2026-06-01', fim: '2026-06-14' },
      { inicio: '2026-07-01', fim: '2026-07-05' },
      { inicio: '2026-08-03', fim: '2026-08-07' },
    ];
    expect(validarFerias('2026-09-01', '2026-09-06', ctx(tres, 6))).toContain('As férias podem ser divididas em no máximo 3 períodos');
    expect(validarFerias('2026-06-01', '2026-06-30', ctx([], 20))[0]).toMatch(/só 20 dia/);
  });
});
