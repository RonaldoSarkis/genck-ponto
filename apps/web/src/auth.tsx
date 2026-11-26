import { createContext, ReactNode, useContext, useState } from 'react';
import { lerSessao, post, salvarSessao, Sessao } from './api';

interface Contexto {
  sessao: Sessao | null;
  entrar(email: string, senha: string): Promise<Sessao>;
  sair(): void;
}

const AuthContext = createContext<Contexto | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Sessao | null>(lerSessao);

  async function entrar(email: string, senha: string) {
    const s = await post<Sessao>('/auth/login', { email, senha });
    salvarSessao(s);
    setSessao(s);
    return s;
  }

  function sair() {
    salvarSessao(null);
    setSessao(null);
  }

  return <AuthContext.Provider value={{ sessao, entrar, sair }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const c = useContext(AuthContext);
  if (!c) throw new Error('useAuth fora do AuthProvider');
  return c;
}
