import { describe, expect, it } from 'vitest';
import { base32Codificar, base32Decodificar, codigoTotp, verificarTotp } from './totp';

// Vetores oficiais da RFC 6238 (SHA-1, segredo "12345678901234567890"), truncados para 6 dígitos.
const SEGREDO = Buffer.from('12345678901234567890');

describe('TOTP (RFC 6238)', () => {
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1234567890, '005924'],
    [2000000000, '279037'],
  ])('tempo %i gera %s', (t, esperado) => {
    expect(codigoTotp(SEGREDO, Math.floor(t / 30))).toBe(esperado);
  });

  it('base32 ida e volta', () => {
    expect(base32Decodificar(base32Codificar(SEGREDO)).equals(SEGREDO)).toBe(true);
  });

  it('aceita o código atual e rejeita reutilização', () => {
    const s = base32Codificar(SEGREDO);
    const agora = 1234567890 * 1000;
    const passo = verificarTotp(s, '005924', null, agora);
    expect(passo).toBe(Math.floor(1234567890 / 30));
    expect(verificarTotp(s, '005924', passo, agora)).toBeNull();
    expect(verificarTotp(s, '000000', null, agora)).toBeNull();
    expect(verificarTotp(s, 'abc', null, agora)).toBeNull();
  });
});
