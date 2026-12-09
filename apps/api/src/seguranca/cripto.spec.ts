import { randomBytes } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';

beforeAll(() => {
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  process.env.JWT_SECRET = 'x'.repeat(40);
  process.env.DATABASE_URL = 'postgresql://x';
  process.env.CORS_ORIGIN = 'http://localhost:5173';
});

describe('cifragem AES-256-GCM', () => {
  it('cifra e decifra, com IV diferente a cada vez', async () => {
    const { cifrar, decifrar } = await import('./cripto');
    const a = cifrar('segredo');
    expect(a).not.toContain('segredo');
    expect(cifrar('segredo')).not.toBe(a);
    expect(decifrar(a)).toBe('segredo');
  });

  it('detecta adulteração', async () => {
    const { cifrar, decifrar } = await import('./cripto');
    const partes = cifrar('segredo').split('.');
    partes[3] = Buffer.from('outro').toString('base64url');
    expect(() => decifrar(partes.join('.'))).toThrow();
  });
});

describe('sanitizar', () => {
  it('remove campos sensíveis em qualquer nível', async () => {
    const { sanitizar, mascararEmail } = await import('./sanitizar');
    expect(sanitizar({ nome: 'Ana', cpf: '123', extra: { senha: 'x' } })).toEqual({ nome: 'Ana', cpf: '[protegido]', extra: { senha: '[protegido]' } });
    expect(mascararEmail('ronaldo@genck.com.br')).toBe('r******@genck.com.br');
  });
});
