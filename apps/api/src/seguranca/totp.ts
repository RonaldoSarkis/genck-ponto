import { createHmac, randomBytes } from 'node:crypto';

/** TOTP (RFC 6238) com HMAC-SHA1, 6 dígitos e passo de 30 s: compatível com Google Authenticator, Microsoft Authenticator e similares. */

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Codificar(buf: Buffer): string {
  let bits = 0;
  let valor = 0;
  let out = '';
  for (const byte of buf) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALFABETO[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALFABETO[(valor << (5 - bits)) & 31];
  return out;
}

export function base32Decodificar(texto: string): Buffer {
  const limpo = texto.replace(/=+$/, '').replace(/\s/g, '').toUpperCase();
  let bits = 0;
  let valor = 0;
  const out: number[] = [];
  for (const ch of limpo) {
    const i = ALFABETO.indexOf(ch);
    if (i < 0) throw new Error('Base32 inválido');
    valor = (valor << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const novoSegredoTotp = () => base32Codificar(randomBytes(20));

export const passoAtual = (agoraMs = Date.now()) => Math.floor(agoraMs / 1000 / 30);

export function codigoTotp(segredo: string | Buffer, passo: number, digitos = 6): string {
  const chave = typeof segredo === 'string' ? base32Decodificar(segredo) : segredo;
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(passo));
  const hmac = createHmac('sha1', chave).update(contador).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const bin = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digitos;
  return String(bin).padStart(digitos, '0');
}

/**
 * Verifica o código aceitando ±1 passo (relógio do celular adiantado/atrasado).
 * Retorna o passo usado, para impedir que o mesmo código seja reutilizado.
 */
export function verificarTotp(segredo: string, codigo: string, ultimoPassoUsado: number | null, agoraMs = Date.now()): number | null {
  if (!/^\d{6}$/.test(codigo)) return null;
  const atual = passoAtual(agoraMs);
  for (const p of [atual - 1, atual, atual + 1]) {
    if (ultimoPassoUsado !== null && p <= ultimoPassoUsado) continue;
    if (codigoTotp(segredo, p) === codigo) return p;
  }
  return null;
}

export function uriOtpauth(segredo: string, conta: string, emissor = 'Genck Ponto') {
  const rotulo = encodeURIComponent(`${emissor}:${conta}`);
  return `otpauth://totp/${rotulo}?secret=${segredo}&issuer=${encodeURIComponent(emissor)}&algorithm=SHA1&digits=6&period=30`;
}
