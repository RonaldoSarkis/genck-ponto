/**
 * Cliente HTTP do painel.
 * Segurança: o token de acesso (15 min) fica só na memória da aba, nunca em localStorage.
 * A renovação usa um cookie httpOnly que o JavaScript não consegue ler.
 */

export interface UsuarioSessao {
  id: string;
  nome: string;
  email: string;
  perfil: 'ADMIN' | 'GESTOR' | 'COLABORADOR';
  colaboradorId: string | null;
  mfaAtivo: boolean;
  mfaPendente: boolean;
  trocarSenha: boolean;
}

export interface Sessao {
  token: string;
  usuario: UsuarioSessao;
}

const CSRF = { 'x-genck-ponto': '1' };

let tokenAcesso: string | null = null;
let aoPerderSessao: () => void = () => {};
let aoExigirMfa: () => void = () => {};
let aoExigirTrocaSenha: () => void = () => {};

export function definirToken(t: string | null) {
  tokenAcesso = t;
}
export function aoEventosDeSessao(perder: () => void, exigirMfa: () => void, exigirTrocaSenha: () => void) {
  aoPerderSessao = perder;
  aoExigirMfa = exigirMfa;
  aoExigirTrocaSenha = exigirTrocaSenha;
}

export class ErroApi extends Error {
  constructor(
    mensagem: string,
    public status: number,
    public erros?: Array<{ campo: string; mensagem: string }>,
    public codigo?: string,
  ) {
    super(mensagem);
  }
}

async function ler(resp: Response) {
  const corpo = resp.status === 204 ? null : await resp.json().catch(() => null);
  if (!resp.ok) {
    const msg = corpo?.mensagem ?? (Array.isArray(corpo?.message) ? corpo.message.join(', ') : corpo?.message) ?? 'Erro inesperado';
    throw new ErroApi(resp.status === 429 ? 'Muitas tentativas. Aguarde um minuto e tente de novo.' : msg, resp.status, corpo?.erros, corpo?.codigo);
  }
  return corpo;
}

// Uma renovação por vez, mesmo que várias requisições recebam 401 juntas.
let renovando: Promise<Sessao | null> | null = null;
export function renovarSessao(): Promise<Sessao | null> {
  renovando ??= fetch('/api/auth/renovar', { method: 'POST', credentials: 'same-origin', headers: CSRF })
    .then(async (r) => (r.ok ? ((await r.json()) as Sessao) : null))
    .catch(() => null)
    .then((s) => {
      tokenAcesso = s?.token ?? null;
      return s;
    })
    .finally(() => {
      renovando = null;
    });
  return renovando;
}

export async function api<T>(caminho: string, opcoes: RequestInit = {}, tentarRenovar = true): Promise<T> {
  const resp = await fetch(`/api${caminho}`, {
    ...opcoes,
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...CSRF,
      ...(tokenAcesso ? { Authorization: `Bearer ${tokenAcesso}` } : {}),
      ...opcoes.headers,
    },
  });
  if (resp.status === 401 && tentarRenovar && !caminho.startsWith('/auth/')) {
    if (await renovarSessao()) return api<T>(caminho, opcoes, false);
    aoPerderSessao();
  }
  try {
    return (await ler(resp)) as T;
  } catch (e) {
    if (e instanceof ErroApi && e.codigo === 'MFA_OBRIGATORIO') aoExigirMfa();
    if (e instanceof ErroApi && e.codigo === 'TROCA_SENHA_OBRIGATORIA') aoExigirTrocaSenha();
    throw e;
  }
}

/** Baixa um arquivo da API (com o token da sessão) e salva com o nome que o servidor indicar. */
export async function baixar(caminho: string, tentarRenovar = true): Promise<void> {
  const resp = await fetch(`/api${caminho}`, { credentials: 'same-origin', headers: { ...CSRF, ...(tokenAcesso ? { Authorization: `Bearer ${tokenAcesso}` } : {}) } });
  if (resp.status === 401 && tentarRenovar) {
    if (await renovarSessao()) return baixar(caminho, false);
    aoPerderSessao();
  }
  if (!resp.ok) await ler(resp);
  const nome = /filename="([^"]+)"/.exec(resp.headers.get('content-disposition') ?? '')?.[1] ?? 'arquivo.txt';
  const url = URL.createObjectURL(await resp.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

export const patch = <T,>(caminho: string, dados: unknown) => api<T>(caminho, { method: 'PATCH', body: JSON.stringify(dados) });
export const post = <T,>(caminho: string, dados?: unknown) => api<T>(caminho, { method: 'POST', body: dados === undefined ? undefined : JSON.stringify(dados) });

export const fmt = {
  minutos(total: number) {
    const sinal = total < 0 ? '-' : '';
    const a = Math.abs(Math.round(total));
    return `${sinal}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
  },
  dataHora(iso: string) {
    return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  },
  data(iso: string) {
    const [a, m, d] = iso.slice(0, 10).split('-');
    return `${d}/${m}/${a}`;
  },
  cpf(v: string) {
    return v.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  },
  cnpj(v: string) {
    return v.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  },
};

export const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
