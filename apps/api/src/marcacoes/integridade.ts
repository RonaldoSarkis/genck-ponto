import { createHash } from 'node:crypto';

/** Hash encadeado da marcação: qualquer alteração no histórico quebra a cadeia. */
export function hashMarcacao(m: {
  hashAnterior: string | null;
  empresaId: string;
  nsr: number;
  cpf: string;
  dataHora: Date;
}): string {
  return createHash('sha256')
    .update([m.hashAnterior ?? '', m.empresaId, m.nsr, m.cpf, m.dataHora.toISOString()].join('|'))
    .digest('hex');
}
