import { Eye, EyeOff, Lock, Mail, ShieldCheck } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { Botao } from '../components/ui';
import { Logo } from '../components/Logo';

export function Login() {
  const { entrar, confirmarMfa } = useAuth();
  const [desafio, setDesafio] = useState<string | null>(null);
  const [codigo, setCodigo] = useState('');
  const navegar = useNavigate();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [verSenha, setVerSenha] = useState(false);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);
  const { data: opcoes } = useQuery({ queryKey: ['opcoes-recuperacao'], queryFn: () => api<{ recuperacaoPorEmail: boolean }>('/auth/recuperar') });

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setCarregando(true);
    try {
      if (desafio) {
        const s = await confirmarMfa(desafio, codigo);
        navegar(s.usuario.perfil === 'COLABORADOR' ? '/meu-ponto' : '/', { replace: true });
        return;
      }
      const r = await entrar(email, senha);
      setSenha(''); // não mantém a senha na memória da tela
      if (r.tipo === 'mfa') {
        setDesafio(r.desafio);
        return;
      }
      navegar(r.sessao.usuario.mfaPendente ? '/configurar-mfa' : r.sessao.usuario.perfil === 'COLABORADOR' ? '/meu-ponto' : '/', { replace: true });
    } catch (err) {
      setErro((err as Error).message);
      if (desafio && /expirada/i.test((err as Error).message)) setDesafio(null);
    } finally {
      setCarregando(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="flex items-center justify-center bg-white px-6 py-12">
        <form onSubmit={enviar} className="w-full max-w-sm space-y-5">
          <Logo />
          <div>
            <h1 className="text-2xl font-semibold">{desafio ? 'Verificação em duas etapas' : 'Entrar no Genck Ponto'}</h1>
            <p className="mt-1 text-sm text-texto-suave">{desafio ? 'Digite o código de 6 dígitos do seu aplicativo autenticador.' : 'Use seu e-mail e senha de acesso.'}</p>
          </div>
          {desafio ? (
            <label className="block">
              <span className="mb-1 flex items-center gap-1 text-xs font-medium text-texto-suave">
                <ShieldCheck size={14} /> Código do aplicativo autenticador
              </span>
              <input
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                maxLength={20}
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
                className="w-full rounded-genck border border-borda px-3 py-2.5 text-center font-display text-2xl tracking-[0.4em] outline-none focus:border-genck-600 focus:ring-4 focus:ring-genck-600/10"
              />
              <span className="mt-1 block text-xs text-texto-suave">Sem acesso ao celular? Use um dos códigos de recuperação.</span>
            </label>
          ) : (
          <>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-texto-suave">E-mail</span>
            <div className="flex items-center gap-2 rounded-genck border border-borda px-3 focus-within:border-genck-600 focus-within:ring-4 focus-within:ring-genck-600/10">
              <Mail size={16} className="text-texto-suave" />
              <input type="email" required autoComplete="username" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className="w-full py-2.5 text-sm outline-none" />
            </div>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-texto-suave">Senha</span>
            <div className="flex items-center gap-2 rounded-genck border border-borda px-3 focus-within:border-genck-600 focus-within:ring-4 focus-within:ring-genck-600/10">
              <Lock size={16} className="text-texto-suave" />
              <input type={verSenha ? 'text' : 'password'} required autoComplete="current-password" maxLength={256} value={senha} onChange={(e) => setSenha(e.target.value)} className="w-full py-2.5 text-sm outline-none" />
              <button type="button" onClick={() => setVerSenha(!verSenha)} className="text-texto-suave" aria-label="Mostrar senha">
                {verSenha ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>
          </>
          )}
          {erro && <div className="rounded-genck bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</div>}
          <Botao type="submit" disabled={carregando} className="w-full">
            {carregando ? 'Verificando...' : desafio ? 'Confirmar código' : 'Entrar'}
          </Botao>
          {opcoes?.recuperacaoPorEmail ? (
            <p className="text-center text-sm">
              <Link to="/esqueci-senha" className="font-medium text-genck-600 hover:underline">
                Esqueci minha senha
              </Link>
            </p>
          ) : (
            <p className="text-center text-xs text-texto-suave">Esqueceu a senha? Fale com o administrador da sua empresa.</p>
          )}
        </form>
      </div>
      <div className="relative hidden overflow-hidden bg-marinho lg:flex lg:flex-col lg:justify-center lg:px-16">
        <div className="absolute -left-32 -top-32 h-96 w-96 rounded-full bg-genck-600/40 blur-3xl" />
        <div className="absolute -bottom-40 right-0 h-96 w-96 rounded-full bg-ciano/20 blur-3xl" />
        <div className="relative max-w-md text-white">
          <span className="text-xs font-semibold tracking-[0.2em] text-ciano">CONTROLE DE PONTO · SOROCABA E REGIÃO</span>
          <h2 className="mt-4 text-4xl font-semibold leading-tight">Controle de ponto para a rotina da sua equipe.</h2>
          <p className="mt-4 text-white/70">
            Registro pelo celular ou pelo relógio de ponto, cartão de ponto sempre em dia e suporte próximo da Genck Soluções.
          </p>
        </div>
      </div>
    </div>
  );
}
