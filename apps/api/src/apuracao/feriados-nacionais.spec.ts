import { describe, expect, it } from 'vitest';
import { feriadosNacionais, pascoa } from './feriados-nacionais';

describe('feriados nacionais', () => {
  it.each([
    [2024, '2024-03-31'],
    [2025, '2025-04-20'],
    [2026, '2026-04-05'],
    [2027, '2027-03-28'],
  ])('Páscoa de %i', (ano, data) => expect(pascoa(ano)).toBe(data));

  it('2026 tem 10 feriados nacionais, com Sexta-feira Santa em 03/04', () => {
    const l = feriadosNacionais(2026);
    expect(l).toHaveLength(10);
    expect(l.find((f) => f.descricao === 'Sexta-feira Santa')?.data).toBe('2026-04-03');
    expect(l.map((f) => f.data)).toContain('2026-11-20');
  });
});
