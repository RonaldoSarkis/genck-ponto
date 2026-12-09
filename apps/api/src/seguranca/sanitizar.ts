/** Campos que nunca devem ir para auditoria ou logs em texto aberto. */
const SENSIVEIS = /^(senha|senhaHash|token|refresh|segredo|mfa.*|cpf|pis|authorization|cookie)$/i;

/** Remove/mascara dados sensíveis antes de gravar em auditoria ou log. */
export function sanitizar(dados: unknown): unknown {
  if (Array.isArray(dados)) return dados.map(sanitizar);
  if (dados instanceof Date) return dados.toISOString();
  if (dados && typeof dados === 'object') {
    return Object.fromEntries(
      Object.entries(dados as Record<string, unknown>).map(([k, v]) => [k, SENSIVEIS.test(k) ? '[protegido]' : sanitizar(v)]),
    );
  }
  return dados;
}

/** Mascara e-mail para logs: ronaldo@x.com -> r*****@x.com */
export function mascararEmail(email: string): string {
  const [u, d] = email.split('@');
  return d ? `${u.slice(0, 1)}${'*'.repeat(Math.max(u.length - 1, 1))}@${d}` : '[e-mail inválido]';
}
