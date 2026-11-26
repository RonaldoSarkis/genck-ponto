import type { Request } from 'express';

export const CABECALHO_CSRF = 'x-genck-ponto';

function origemDoReferer(referer?: string) {
  if (!referer) return undefined;
  try {
    return new URL(referer).origin;
  } catch {
    return 'invalida';
  }
}

/**
 * Defesa contra CSRF nas rotas que usam o cookie de sessão:
 * exige o cabeçalho próprio (formulários de outros sites não conseguem enviá-lo sem CORS)
 * e, quando o navegador informa a origem, ela precisa estar na lista permitida.
 */
export function verificarOrigem(req: Request, permitidas: string[]): boolean {
  if (req.headers[CABECALHO_CSRF] !== '1') return false;
  const origem = req.headers.origin ?? origemDoReferer(req.headers.referer);
  return !origem || permitidas.includes(origem);
}
