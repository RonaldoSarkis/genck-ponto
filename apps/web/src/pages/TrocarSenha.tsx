import { KeyRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { FormSenha } from '../components/FormSenha';
import { Logo } from '../components/Logo';
import { Botao, Cartao } from '../components/ui';

/** Primeiro acesso (ou senha redefinida pelo administrador): troca obrigatória da senha provisória. */
export function TrocarSenha() {
  const { sessao, aplicarSessao, sair } = useAuth();
  const navegar = useNavigate();
  return (
    <div className="flex min-h-screen items-center justify-center bg-fundo p-4">
      <Cartao className="w-full max-w-md p-8">
        <Logo />
        <h1 className="mt-6 flex items-center gap-2 text-xl font-semibold">
          <KeyRound className="text-genck-600" /> Crie sua senha
        </h1>
        <p className="mt-2 mb-5 text-sm text-texto-suave">
          Olá, {sessao?.usuario.nome}. Você entrou com uma senha provisória. Defina agora uma senha só sua. Ninguém da Genck nem o administrador vai
          conhecê-la.
        </p>
        <FormSenha
          rotuloAtual="Senha provisória"
          aoConcluir={(s) => {
            aplicarSessao(s);
            navegar('/', { replace: true });
          }}
        />
        <Botao variante="fantasma" className="mt-3 w-full" onClick={() => sair()}>
          Sair
        </Botao>
      </Cartao>
    </div>
  );
}
