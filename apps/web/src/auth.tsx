import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { aoEventosDeSessao, definirToken, post, renovarSessao, Sessao, UsuarioSessao } from './api';

type ResultadoLogin = { tipo: 'ok'; sessao: Sessao } | { tipo: 'mfa'; desafio: string };

interface Contexto {
  sessao: Sessao | null;
  carregando: boolean;
  entrar(email: string, senha: string): Promise<ResultadoLogin>;
  confirmarMfa(desafio: string, codigo: string): Promise<Sessao>;
  aplicarSessao(s: Sessao): void;
  marcarMfaPendente(): void;
  sair(): Promise<void>;
}

const AuthContext = createContext<Contexto | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Sessao | null>(null);
  const [carregando, setCarregando] = useState(true);

  const aplicarSessao = (s: Sessao | null) => {
    definirToken(s?.token ?? null);
    setSessao(s);
  };

  useEffect(() => {
    aoEventosDeSessao(
      () => aplicarSessao(null),
      () => setSessao((s) => (s ? { ...s, usuario: { ...s.usuario, mfaPendente: true } as UsuarioSessao } : s)),
      () => setSessao((s) => (s ? { ...s, usuario: { ...s.usuario, trocarSenha: true } as UsuarioSessao } : s)),
    );
    // Restaura a sessão pelo cookie httpOnly (se existir) ao abrir o painel.
    renovarSessao()
      .then((s) => aplicarSessao(s))
      .finally(() => setCarregando(false));
  }, []);

  async function entrar(email: string, senha: string): Promise<ResultadoLogin> {
    const r = await post<Sessao | { mfaNecessario: true; desafio: string }>('/auth/login', { email, senha });
    if ('mfaNecessario' in r) return { tipo: 'mfa', desafio: r.desafio };
    aplicarSessao(r);
    return { tipo: 'ok', sessao: r };
  }

  async function confirmarMfa(desafio: string, codigo: string) {
    const s = await post<Sessao>('/auth/mfa/verificar', { desafio, codigo });
    aplicarSessao(s);
    return s;
  }

  async function sair() {
    await post('/auth/sair').catch(() => undefined);
    aplicarSessao(null);
  }

  return (
    <AuthContext.Provider
      value={{
        sessao,
        carregando,
        entrar,
        confirmarMfa,
        aplicarSessao,
        marcarMfaPendente: () => setSessao((s) => (s ? { ...s, usuario: { ...s.usuario, mfaPendente: true } } : s)),
        sair,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const c = useContext(AuthContext);
  if (!c) throw new Error('useAuth fora do AuthProvider');
  return c;
}
