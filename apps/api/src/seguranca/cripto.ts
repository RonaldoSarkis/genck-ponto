import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from './config';

const chave = () => Buffer.from(config().DATA_ENCRYPTION_KEY, 'base64');

/** Cifra um texto com AES-256-GCM. Formato: v1.<iv>.<tag>.<cifrado> (base64url). */
export function cifrar(texto: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chave(), iv);
  const dados = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), dados.toString('base64url')].join('.');
}

export function decifrar(pacote: string): string {
  const [versao, iv, tag, dados] = pacote.split('.');
  if (versao !== 'v1') throw new Error('Formato de dado cifrado desconhecido');
  const d = createDecipheriv('aes-256-gcm', chave(), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(dados, 'base64url')), d.final()]).toString('utf8');
}

export const sha256 = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');

/** Token aleatório de alta entropia (256 bits). */
export const tokenAleatorio = (bytes = 32) => randomBytes(bytes).toString('base64url');

export function iguaisSeguro(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
