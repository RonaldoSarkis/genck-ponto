import { useMutation } from '@tanstack/react-query';
import { Copy, ShieldCheck } from 'lucide-react';
import QRCode from 'qrcode';
import { FormEvent, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { post, Sessao } from '../api';
import { useAuth } from '../auth';
import { Logo } from '../components/Logo';
import { Botao, Cartao } from '../components/ui';

/** Configuração obrigatória da verificação em duas etapas (TOTP) para administradores e gestores. */
export function ConfigurarMfa() {
  const { sessao, aplicarSessao, sair } = useAuth();
  const navegar = useNavigate();
  const [dados, setDados] = useState<{ segredo: string; qr: string } | null>(null);
  const [codigo, setCodigo] = useState('');
  const [recuperacao, setRecuperacao] = useState<string[] | null>(null);
  const [novaSessao, setNovaSessao] = useState<Sessao | null>(null);

  const gerar = useMutation({
    mutationFn: () => post<{ segredo: string; uri: string }>('/auth/mfa/configurar'),
    // O QR é gerado localmente no navegador: o segredo não passa por nenhum serviço externo.
    onSuccess: async (r) => setDados({ segredo: r.segredo, qr: await QRCode.toDataURL(r.uri, { margin: 1, width: 220 }) }),
  });
  useEffect(() => {
    gerar.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ativar = useMutation({
    mutationFn: () => post<Sessao & { codigosRecuperacao: string[] }>('/auth/mfa/ativar', { codigo }),
    onSuccess: (r) => {
      setDados(null); // descarta o segredo da tela
      setRecuperacao(r.codigosRecuperacao);
      setNovaSessao({ token: r.token, usuario: r.usuario });
    },
  });

  const concluir = () => {
    if (novaSessao) aplicarSessao(novaSessao);
    navegar(novaSessao?.usuario.perfil === 'COLABORADOR' ? '/meu-ponto' : '/', { replace: true });
  };
  const enviar = (e: FormEvent) => (e.preventDefault(), ativar.mutate());

  return (
    <div className="flex min-h-screen items-center justify-center bg-fundo p-4">
      <Cartao className="w-full max-w-lg p-8">
        <Logo />
        {recuperacao ? (
          <>
            <h1 className="mt-6 text-xl font-semibold">Guarde seus códigos de recuperação</h1>
            <p className="mt-2 text-sm text-texto-suave">
              Cada código funciona uma única vez, se você perder o celular. Eles <strong>não serão mostrados de novo</strong>. Guarde em local seguro, como um
              gerenciador de senhas.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2 rounded-genck bg-fundo p-4 font-mono text-sm">
              {recuperacao.map((c) => (
                <span key={c}>{c}</span>
              ))}
            </div>
            <div className="mt-6 flex justify-between gap-2">
              <Botao variante="secundario" onClick={() => navigator.clipboard.writeText(recuperacao.join('\n'))}>
                <Copy size={16} /> Copiar
              </Botao>
              <Botao onClick={concluir}>Já guardei, continuar</Botao>
            </div>
          </>
        ) : (
          <form onSubmit={enviar}>
            <h1 className="mt-6 flex items-center gap-2 text-xl font-semibold">
              <ShieldCheck className="text-genck-600" /> Ative a verificação em duas etapas
            </h1>
            <p className="mt-2 text-sm text-texto-suave">
              Olá, {sessao?.usuario.nome}. Por segurança, contas de administrador e gestor precisam de um segundo fator. Leia o código QR com o Google
              Authenticator, Microsoft Authenticator ou outro aplicativo autenticador.
            </p>
            {dados ? (
              <div className="mt-5 flex flex-col items-center gap-3">
                <img src={dados.qr} alt="Código QR para o aplicativo autenticador" className="h-[220px] w-[220px] rounded-genck border border-borda" />
                <details className="text-center text-xs text-texto-suave">
                  <summary className="cursor-pointer">Não consegue ler o QR? Digite a chave</summary>
                  <code className="mt-2 block break-all font-mono text-sm text-texto">{dados.segredo.match(/.{1,4}/g)?.join(' ')}</code>
                </details>
              </div>
            ) : (
              <p className="mt-5 text-sm text-texto-suave">{gerar.isError ? (gerar.error as Error).message : 'Gerando código...'}</p>
            )}
            <label className="mt-5 block">
              <span className="mb-1 block text-xs font-medium text-texto-suave">Código de 6 dígitos do aplicativo</span>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                required
                value={codigo}
                onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))}
                className="w-full rounded-genck border border-borda px-3 py-2.5 text-center font-display text-2xl tracking-[0.4em] outline-none focus:border-genck-600 focus:ring-4 focus:ring-genck-600/10"
              />
            </label>
            {ativar.error && <p className="mt-2 text-sm text-red-600">{(ativar.error as Error).message}</p>}
            <div className="mt-6 flex justify-between">
              <Botao type="button" variante="fantasma" onClick={() => sair()}>
                Sair
              </Botao>
              <Botao type="submit" disabled={ativar.isPending || !dados}>
                Ativar
              </Botao>
            </div>
          </form>
        )}
      </Cartao>
    </div>
  );
}
