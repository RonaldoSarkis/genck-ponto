const CHAVE = 'genck-ponto-sessao';

export interface UsuarioSessao {
  id: string;
  nome: string;
  email: string;
  perfil: 'ADMIN' | 'GESTOR' | 'COLABORADOR';
  colaboradorId: string | null;
}

export interface Sessao {
  token: string;
  usuario: UsuarioSessao;
}

export function lerSessao(): Sessao | null {
  const s = localStorage.getItem(CHAVE);
  return s ? (JSON.parse(s) as Sessao) : null;
}

export function salvarSessao(s: Sessao | null) {
  if (s) localStorage.setItem(CHAVE, JSON.stringify(s));
  else localStorage.removeItem(CHAVE);
}

export class ErroApi extends Error {
  constructor(
    mensagem: string,
    public status: number,
    public erros?: Array<{ campo: string; mensagem: string }>,
  ) {
    super(mensagem);
  }
}

export async function api<T>(caminho: string, opcoes: RequestInit = {}): Promise<T> {
  const sessao = lerSessao();
  const resp = await fetch(`/api${caminho}`, {
    ...opcoes,
    headers: {
      'Content-Type': 'application/json',
      ...(sessao ? { Authorization: `Bearer ${sessao.token}` } : {}),
      ...opcoes.headers,
    },
  });
  if (resp.status === 401 && sessao) {
    salvarSessao(null);
    window.location.href = '/login';
  }
  const corpo = resp.status === 204 ? null : await resp.json().catch(() => null);
  if (!resp.ok) {
    const msg = corpo?.mensagem ?? (Array.isArray(corpo?.message) ? corpo.message.join(', ') : corpo?.message) ?? 'Erro inesperado';
    throw new ErroApi(msg, resp.status, corpo?.erros);
  }
  return corpo as T;
}

export const post = <T,>(caminho: string, dados: unknown) => api<T>(caminho, { method: 'POST', body: JSON.stringify(dados) });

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
