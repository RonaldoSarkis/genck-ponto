import { ShieldCheck, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../auth';
import { FormSenha } from '../components/FormSenha';
import { Cartao, Selo, Titulo } from '../components/ui';

const PERFIL: Record<string, string> = { ADMIN: 'Administrador', GESTOR: 'Gestor', COLABORADOR: 'Colaborador' };

export function MinhaConta() {
  const { sessao, aplicarSessao } = useAuth();
  const [ok, setOk] = useState(false);
  const u = sessao!.usuario;
  return (
    <>
      <Titulo titulo="Minha conta" subtitulo="Seus dados de acesso e segurança." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Cartao>
          <h2 className="mb-4 font-semibold">Dados de acesso</h2>
          <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
            <dt className="text-texto-suave">Nome</dt>
            <dd>{u.nome}</dd>
            <dt className="text-texto-suave">E-mail</dt>
            <dd>{u.email}</dd>
            <dt className="text-texto-suave">Perfil</dt>
            <dd>{PERFIL[u.perfil]}</dd>
            <dt className="text-texto-suave">Duas etapas</dt>
            <dd className="flex items-center gap-2">
              {u.mfaAtivo ? (
                <>
                  <ShieldCheck size={16} className="text-emerald-600" /> <Selo cor="verde">Ativa</Selo>
                </>
              ) : (
                <>
                  <ShieldAlert size={16} className="text-amber-600" /> <Selo cor="amarelo">Desativada</Selo>
                </>
              )}
            </dd>
          </dl>
          <p className="mt-4 text-xs text-texto-suave">
            Perdeu o celular do autenticador e os códigos de recuperação? Peça ao administrador para redefinir a verificação em duas etapas.
          </p>
        </Cartao>
        <Cartao>
          <h2 className="mb-1 font-semibold">Trocar senha</h2>
          <p className="mb-4 text-xs text-texto-suave">Ao trocar, as sessões abertas em outros aparelhos são encerradas.</p>
          {ok && <p className="mb-3 rounded-genck bg-emerald-50 p-3 text-sm text-emerald-700">Senha alterada. As outras sessões foram encerradas.</p>}
          <FormSenha
            aoConcluir={(s) => {
              aplicarSessao(s);
              setOk(true);
            }}
          />
        </Cartao>
      </div>
    </>
  );
}
