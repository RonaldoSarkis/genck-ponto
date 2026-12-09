import { useMutation } from '@tanstack/react-query';
import { Eye, EyeOff } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { ErroApi, post, Sessao } from '../api';
import { Botao, Campo } from './ui';

const MIN = 12;

/** Formulário de troca da própria senha. A política completa é validada no servidor. */
export function FormSenha({ aoConcluir, rotuloAtual = 'Senha atual' }: { aoConcluir(s: Sessao): void; rotuloAtual?: string }) {
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [mostrar, setMostrar] = useState(false);

  const trocar = useMutation({
    mutationFn: () => post<Sessao>('/auth/senha', { senhaAtual: atual, novaSenha: nova }),
    onSuccess: (s) => {
      setAtual('');
      setNova('');
      setConfirmacao('');
      aoConcluir(s);
    },
  });

  const curta = nova.length > 0 && nova.length < MIN;
  const diferente = confirmacao.length > 0 && confirmacao !== nova;
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (!curta && !diferente) trocar.mutate();
  };
  const erro = trocar.error as ErroApi | null;
  const tipo = mostrar ? 'text' : 'password';

  return (
    <form onSubmit={enviar} className="space-y-4">
      <Campo rotulo={rotuloAtual} type={tipo} autoComplete="current-password" required value={atual} onChange={(e) => setAtual(e.target.value)} />
      <Campo
        rotulo="Senha nova"
        type={tipo}
        autoComplete="new-password"
        required
        minLength={MIN}
        maxLength={128}
        value={nova}
        onChange={(e) => setNova(e.target.value)}
        erro={curta ? `Faltam ${MIN - nova.length} caractere(s).` : undefined}
      />
      <Campo
        rotulo="Repita a senha nova"
        type={tipo}
        autoComplete="new-password"
        required
        value={confirmacao}
        onChange={(e) => setConfirmacao(e.target.value)}
        erro={diferente ? 'As senhas não conferem.' : undefined}
      />
      <ul className="space-y-1 rounded-genck bg-fundo p-3 text-xs text-texto-suave">
        <li>Pelo menos {MIN} caracteres. Uma frase com palavras soltas funciona bem.</li>
        <li>Não use seu nome, seu e-mail, sequências (123456) nem senhas comuns.</li>
        <li>Não reaproveite a senha de outro serviço.</li>
      </ul>
      <button type="button" onClick={() => setMostrar(!mostrar)} className="flex items-center gap-1 text-xs text-genck-600">
        {mostrar ? <EyeOff size={14} /> : <Eye size={14} />} {mostrar ? 'Ocultar senhas' : 'Mostrar senhas'}
      </button>
      {erro && (
        <div className="text-sm text-red-600">
          {erro.erros?.length ? erro.erros.map((x) => <p key={x.mensagem}>{x.mensagem}</p>) : <p>{erro.message}</p>}
        </div>
      )}
      <Botao type="submit" className="w-full" disabled={trocar.isPending || curta || diferente || !nova}>
        Salvar senha nova
      </Botao>
    </form>
  );
}
