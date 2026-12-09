import { codigoTotp, passoAtual } from '../src/seguranca/totp';

export const BASE = 'http://localhost:3100/api';
export const SENHA = 'Senha-De-Teste-123!';
export const ORIGEM = 'http://localhost:5173';

export interface Resp {
  status: number;
  corpo: any;
  cookie?: string;
  cabecalhos: Headers;
}

export async function req(metodo: string, caminho: string, opcoes: { token?: string; corpo?: unknown; cookie?: string; csrf?: boolean; origem?: string } = {}): Promise<Resp> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opcoes.token) h.Authorization = `Bearer ${opcoes.token}`;
  if (opcoes.cookie) h.Cookie = opcoes.cookie;
  if (opcoes.csrf) h['x-genck-ponto'] = '1';
  if (opcoes.origem) h.Origin = opcoes.origem;
  const r = await fetch(BASE + caminho, { method: metodo, headers: h, body: opcoes.corpo ? JSON.stringify(opcoes.corpo) : undefined });
  const texto = await r.text();
  const setCookie = r.headers.get('set-cookie') ?? undefined;
  return { status: r.status, corpo: texto ? JSON.parse(texto) : null, cookie: setCookie?.split(';')[0], cabecalhos: r.headers };
}

/** Faz login completo; se o usuário precisar de MFA, configura e ativa. Retorna token e cookie. */
export async function entrar(email: string) {
  const r = await req('POST', '/auth/login', { corpo: { email, senha: SENHA } });
  if (r.status !== 200) throw new Error(`login falhou: ${r.status} ${JSON.stringify(r.corpo)}`);
  if (r.corpo.mfaNecessario) throw new Error('use entrarComMfa');
  if (!r.corpo.usuario.mfaPendente) return { token: r.corpo.token as string, cookie: r.cookie!, segredo: null as string | null };
  const cfg = await req('POST', '/auth/mfa/configurar', { token: r.corpo.token });
  const at = await req('POST', '/auth/mfa/ativar', { token: r.corpo.token, corpo: { codigo: codigoTotp(cfg.corpo.segredo, passoAtual()) } });
  if (at.status !== 200) throw new Error(`ativar MFA falhou: ${at.status} ${JSON.stringify(at.corpo)}`);
  return { token: at.corpo.token as string, cookie: at.cookie!, segredo: cfg.corpo.segredo as string, recuperacao: at.corpo.codigosRecuperacao as string[] };
}
