import { createHash } from 'node:crypto';

/** JSON com chaves em ordem: o PostgreSQL (jsonb) reordena as chaves, então o hash usa esta forma. */
export function jsonCanonico(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(jsonCanonico).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${jsonCanonico((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

export const hashDe = (v: unknown) => createHash('sha256').update(jsonCanonico(v)).digest('hex');
