import { useMutation } from '@tanstack/react-query';
import { KeyRound, MailCheck } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { ErroApi, post } from '../api';
import { Logo } from '../components/Logo';
import { Botao, Campo, Cartao } from '../components/ui';

function Moldura({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-fundo p-4">
      <Cartao className="w-full max-w-md p-8">
        <Logo />
        {children}
        <p className="mt-6 text-center text-sm">
          <Link to="/login" className="text-genck-600 hover:underline">
            Voltar para o login
          </Link>
        </p>
      </Cartao>
    </div>
  );
}

/** Pedido do link de recuperação. A resposta é sempre a mesma, exista ou não o e-mail. */
export function EsqueciSenha() {
  const [email, setEmail] = useState('');
  const pedir = useMutation({ mutationFn: () => post<{ mensagem: string }>('/auth/recuperar', { email }) });
  const enviar = (e: FormEvent) => (e.preventDefault(), pedir.mutate());
  return (
    <Moldura>
      {pedir.data ? (
        <>
          <h1 className="mt-6 flex items-center gap-2 text-xl font-semibold">
            <MailCheck className="text-genck-600" /> Confira seu e-mail
          </h1>
          <p className="mt-2 text-sm text-texto-suave">{pedir.data.mensagem}</p>
          <p className="mt-2 text-sm text-texto-suave">O link vale por 30 minutos e funciona uma única vez.</p>
        </>
      ) : (
        <form onSubmit={enviar} className="mt-6 space-y-4">
          <h1 className="text-xl font-semibold">Esqueci minha senha</h1>
          <p className="text-sm text-texto-suave">Informe o e-mail de acesso. Se ele estiver cadastrado, você recebe um link para criar uma senha nova.</p>
          <Campo rotulo="E-mail" type="email" required autoComplete="username" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
          {pedir.error && <p className="text-sm text-red-600">{(pedir.error as Error).message}</p>}
          <Botao type="submit" className="w-full" disabled={pedir.isPending}>
            Enviar link
          </Botao>
        </form>
      )}
    </Moldura>
  );
}

// Lido uma vez, ao carregar: o token vem no fragmento (#t=...) e some da barra de endereço em seguida.
let tokenCapturado: string | null | undefined;
function lerToken() {
  if (tokenCapturado === undefined) {
    tokenCapturado = new URLSearchParams(window.location.hash.slice(1)).get('t');
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
  }
  return tokenCapturado;
}

export function RedefinirSenha() {
  const [token] = useState(lerToken);
  const [nova, setNova] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const redefinir = useMutation({ mutationFn: () => post('/auth/recuperar/confirmar', { token, novaSenha: nova }) });
  const diferente = confirmacao.length > 0 && confirmacao !== nova;
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (!diferente) redefinir.mutate();
  };
  const erro = redefinir.error as ErroApi | null;

  if (!token) {
    return (
      <Moldura>
        <h1 className="mt-6 text-xl font-semibold">Link incompleto</h1>
        <p className="mt-2 text-sm text-texto-suave">Abra o link exatamente como chegou no e-mail, ou peça um novo.</p>
      </Moldura>
    );
  }
  if (redefinir.isSuccess) {
    return (
      <Moldura>
        <h1 className="mt-6 text-xl font-semibold">Senha criada</h1>
        <p className="mt-2 text-sm text-texto-suave">Pronto. Por segurança, as sessões abertas foram encerradas. Entre com a senha nova.</p>
      </Moldura>
    );
  }
  return (
    <Moldura>
      <form onSubmit={enviar} className="mt-6 space-y-4">
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <KeyRound className="text-genck-600" /> Criar senha nova
        </h1>
        <Campo rotulo="Senha nova" type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={nova} onChange={(e) => setNova(e.target.value)} />
        <Campo rotulo="Repita a senha nova" type="password" autoComplete="new-password" required value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} erro={diferente ? 'As senhas não conferem.' : undefined} />
        <p className="rounded-genck bg-fundo p-3 text-xs text-texto-suave">Pelo menos 12 caracteres. Não use seu nome, seu e-mail, sequências nem senhas comuns.</p>
        {erro && (
          <div className="text-sm text-red-600">
            {erro.erros?.length ? erro.erros.map((x) => <p key={x.mensagem}>{x.mensagem}</p>) : <p>{erro.message}</p>}
            {erro.message.includes('expirou') && (
              <Link to="/esqueci-senha" className="text-genck-600 underline">
                Pedir um link novo
              </Link>
            )}
          </div>
        )}
        <Botao type="submit" className="w-full" disabled={redefinir.isPending || diferente}>
          Salvar senha nova
        </Botao>
      </form>
    </Moldura>
  );
}
