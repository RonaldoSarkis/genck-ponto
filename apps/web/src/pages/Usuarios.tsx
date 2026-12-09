import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, Lock, Plus, ShieldOff, UserCog } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api, ErroApi, fmt, patch, post } from '../api';
import { useAuth } from '../auth';
import { Botao, Campo, Cartao, Modal, Selecao, Selo, Titulo, Vazio } from '../components/ui';

type Perfil = 'ADMIN' | 'GESTOR' | 'COLABORADOR';

interface UsuarioLista {
  id: string;
  nome: string;
  email: string;
  perfil: Perfil;
  ativo: boolean;
  mfaAtivo: boolean;
  trocarSenha: boolean;
  bloqueado: boolean;
  ultimoLoginEm: string | null;
  colaborador: { id: string; nome: string } | null;
}

const PERFIL: Record<Perfil, string> = { ADMIN: 'Administrador', GESTOR: 'Gestor', COLABORADOR: 'Colaborador' };

type Acao = { tipo: 'senha' | 'mfa'; usuario: UsuarioLista } | null;

export function Usuarios() {
  const qc = useQueryClient();
  const { sessao } = useAuth();
  const eu = sessao!.usuario.id;
  const { data = [], isLoading } = useQuery({ queryKey: ['usuarios'], queryFn: () => api<UsuarioLista[]>('/usuarios') });
  const { data: colaboradores = [] } = useQuery({ queryKey: ['colaboradores'], queryFn: () => api<Array<{ id: string; nome: string }>>('/colaboradores') });
  const atualizar = () => qc.invalidateQueries({ queryKey: ['usuarios'] });

  const [novo, setNovo] = useState(false);
  const [editando, setEditando] = useState<UsuarioLista | null>(null);
  const [confirmar, setConfirmar] = useState<Acao>(null);
  const [senhaGerada, setSenhaGerada] = useState<{ nome: string; email: string; senha: string } | null>(null);

  const vinculados = new Set(data.map((u) => u.colaborador?.id).filter(Boolean));
  const livres = colaboradores.filter((c) => !vinculados.has(c.id));

  const redefinir = useMutation({
    mutationFn: async (a: NonNullable<Acao>) => {
      if (a.tipo === 'senha') {
        const r = await post<{ senhaProvisoria: string }>(`/usuarios/${a.usuario.id}/redefinir-senha`);
        setSenhaGerada({ nome: a.usuario.nome, email: a.usuario.email, senha: r.senhaProvisoria });
      } else await post(`/usuarios/${a.usuario.id}/redefinir-mfa`);
    },
    onSuccess: () => {
      setConfirmar(null);
      atualizar();
    },
  });
  const desbloquear = useMutation({ mutationFn: (id: string) => post(`/usuarios/${id}/desbloquear`), onSuccess: atualizar });

  return (
    <>
      <Titulo
        titulo="Usuários"
        subtitulo="Quem acessa o sistema e com qual perfil."
        acoes={
          <Botao onClick={() => setNovo(true)}>
            <Plus size={16} /> Novo acesso
          </Botao>
        }
      />
      <Cartao className="overflow-x-auto p-0">
        {!data.length ? (
          <Vazio>{isLoading ? 'Carregando…' : 'Nenhum usuário.'}</Vazio>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-borda text-left text-xs text-texto-suave">
              <tr>
                <th className="px-5 py-3">Nome</th>
                <th>Perfil</th>
                <th>Situação</th>
                <th>Último acesso</th>
                <th className="px-5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {data.map((u) => (
                <tr key={u.id} className="border-b border-borda last:border-0">
                  <td className="px-5 py-3">
                    <div className="font-medium">
                      {u.nome} {u.id === eu && <span className="text-xs text-texto-suave">(você)</span>}
                    </div>
                    <div className="text-xs text-texto-suave">{u.email}</div>
                    {u.colaborador && <div className="text-xs text-texto-suave">Colaborador: {u.colaborador.nome}</div>}
                  </td>
                  <td>{PERFIL[u.perfil]}</td>
                  <td className="space-x-1">
                    {!u.ativo ? <Selo cor="cinza">Inativo</Selo> : <Selo cor="verde">Ativo</Selo>}
                    {u.bloqueado && <Selo cor="vermelho">Bloqueado</Selo>}
                    {u.trocarSenha && <Selo cor="amarelo">Senha provisória</Selo>}
                    {u.perfil !== 'COLABORADOR' && !u.mfaAtivo && <Selo cor="amarelo">Sem 2 etapas</Selo>}
                  </td>
                  <td className="text-texto-suave">{u.ultimoLoginEm ? fmt.dataHora(u.ultimoLoginEm) : 'Nunca'}</td>
                  <td className="px-5">
                    <div className="flex justify-end gap-1">
                      <BotaoIcone titulo="Editar" onClick={() => setEditando(u)} icone={UserCog} />
                      {u.id !== eu && <BotaoIcone titulo="Gerar senha provisória" onClick={() => setConfirmar({ tipo: 'senha', usuario: u })} icone={KeyRound} />}
                      {u.id !== eu && u.mfaAtivo && <BotaoIcone titulo="Redefinir duas etapas" onClick={() => setConfirmar({ tipo: 'mfa', usuario: u })} icone={ShieldOff} />}
                      {u.bloqueado && <BotaoIcone titulo="Desbloquear" onClick={() => desbloquear.mutate(u.id)} icone={Lock} />}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Cartao>

      <NovoUsuario
        aberto={novo}
        livres={livres}
        onFechar={() => setNovo(false)}
        onCriado={(r) => {
          setNovo(false);
          atualizar();
          setSenhaGerada({ nome: r.usuario.nome, email: r.usuario.email, senha: r.senhaProvisoria });
        }}
      />
      {editando && <EditarUsuario usuario={editando} eu={eu} livres={livres} onFechar={() => setEditando(null)} onSalvo={() => (setEditando(null), atualizar())} />}

      <Modal aberto={!!confirmar} titulo={confirmar?.tipo === 'senha' ? 'Gerar senha provisória' : 'Redefinir verificação em duas etapas'} onFechar={() => setConfirmar(null)}>
        {confirmar && (
          <>
            <p className="text-sm text-texto-suave">
              {confirmar.tipo === 'senha'
                ? `A senha atual de ${confirmar.usuario.nome} deixa de funcionar e as sessões abertas são encerradas. Uma senha provisória será mostrada uma vez para você entregar à pessoa, que terá de trocá-la no primeiro acesso.`
                : `${confirmar.usuario.nome} terá de configurar o aplicativo autenticador de novo no próximo acesso. As sessões abertas são encerradas. Use só se a pessoa perdeu o celular e os códigos de recuperação, e confirme a identidade dela antes.`}
            </p>
            {redefinir.error && <p className="mt-3 text-sm text-red-600">{(redefinir.error as Error).message}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <Botao variante="secundario" onClick={() => setConfirmar(null)}>
                Cancelar
              </Botao>
              <Botao onClick={() => redefinir.mutate(confirmar)} disabled={redefinir.isPending}>
                Confirmar
              </Botao>
            </div>
          </>
        )}
      </Modal>

      <Modal aberto={!!senhaGerada} titulo="Senha provisória" onFechar={() => setSenhaGerada(null)}>
        {senhaGerada && (
          <>
            <p className="text-sm text-texto-suave">
              Entregue a senha abaixo a <strong>{senhaGerada.nome}</strong> ({senhaGerada.email}) por um canal seguro, de preferência pessoalmente ou por
              telefone. Ela <strong>não será mostrada de novo</strong> e precisa ser trocada no primeiro acesso.
            </p>
            <div className="mt-4 rounded-genck bg-fundo p-4 text-center font-mono text-lg tracking-wider">{senhaGerada.senha}</div>
            <div className="mt-6 flex justify-between gap-2">
              <Botao variante="secundario" onClick={() => navigator.clipboard.writeText(senhaGerada.senha)}>
                <Copy size={16} /> Copiar
              </Botao>
              <Botao onClick={() => setSenhaGerada(null)}>Pronto</Botao>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}

function BotaoIcone({ titulo, onClick, icone: Icone }: { titulo: string; onClick(): void; icone: typeof UserCog }) {
  return (
    <button title={titulo} aria-label={titulo} onClick={onClick} className="rounded-full p-2 text-texto-suave hover:bg-fundo hover:text-genck-600">
      <Icone size={16} />
    </button>
  );
}

function NovoUsuario({
  aberto,
  livres,
  onFechar,
  onCriado,
}: {
  aberto: boolean;
  livres: Array<{ id: string; nome: string }>;
  onFechar(): void;
  onCriado(r: { usuario: UsuarioLista; senhaProvisoria: string }): void;
}) {
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [perfil, setPerfil] = useState<Perfil>('GESTOR');
  const [colaboradorId, setColaboradorId] = useState('');
  const criar = useMutation({
    mutationFn: () => post<{ usuario: UsuarioLista; senhaProvisoria: string }>('/usuarios', { nome, email, perfil, colaboradorId: colaboradorId || null }),
    onSuccess: (r) => {
      setNome('');
      setEmail('');
      setColaboradorId('');
      onCriado(r);
    },
  });
  const enviar = (e: FormEvent) => (e.preventDefault(), criar.mutate());
  const erro = criar.error as ErroApi | null;
  return (
    <Modal aberto={aberto} titulo="Novo acesso" onFechar={onFechar}>
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="Nome" required value={nome} onChange={(e) => setNome(e.target.value)} />
          <Campo rotulo="E-mail" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Selecao rotulo="Perfil" value={perfil} onChange={(e) => setPerfil(e.target.value as Perfil)}>
            <option value="GESTOR">Gestor (trata o ponto)</option>
            <option value="ADMIN">Administrador (tudo, inclusive usuários)</option>
            <option value="COLABORADOR">Colaborador (só o próprio ponto)</option>
          </Selecao>
          <Selecao rotulo={perfil === 'COLABORADOR' ? 'Colaborador vinculado' : 'Colaborador vinculado (opcional)'} value={colaboradorId} onChange={(e) => setColaboradorId(e.target.value)} required={perfil === 'COLABORADOR'}>
            <option value="">—</option>
            {livres.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </Selecao>
        </div>
        <p className="text-xs text-texto-suave">
          O sistema gera uma senha provisória forte. A pessoa troca no primeiro acesso. Gestores e administradores também configuram a verificação em duas
          etapas.
        </p>
        {erro && <p className="text-sm text-red-600">{erro.erros?.[0]?.mensagem ?? erro.message}</p>}
        <div className="flex justify-end gap-2">
          <Botao type="button" variante="secundario" onClick={onFechar}>
            Cancelar
          </Botao>
          <Botao type="submit" disabled={criar.isPending}>
            Criar acesso
          </Botao>
        </div>
      </form>
    </Modal>
  );
}

function EditarUsuario({
  usuario,
  eu,
  livres,
  onFechar,
  onSalvo,
}: {
  usuario: UsuarioLista;
  eu: string;
  livres: Array<{ id: string; nome: string }>;
  onFechar(): void;
  onSalvo(): void;
}) {
  const [nome, setNome] = useState(usuario.nome);
  const [perfil, setPerfil] = useState<Perfil>(usuario.perfil);
  const [ativo, setAtivo] = useState(usuario.ativo);
  const [colaboradorId, setColaboradorId] = useState(usuario.colaborador?.id ?? '');
  const proprio = usuario.id === eu;
  const opcoes = usuario.colaborador ? [usuario.colaborador, ...livres] : livres;
  const salvar = useMutation({
    mutationFn: () => patch(`/usuarios/${usuario.id}`, { nome, ...(proprio ? {} : { perfil, ativo }), colaboradorId: colaboradorId || null }),
    onSuccess: onSalvo,
  });
  const enviar = (e: FormEvent) => (e.preventDefault(), salvar.mutate());
  return (
    <Modal aberto titulo={`Editar ${usuario.nome}`} onFechar={onFechar}>
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="Nome" required value={nome} onChange={(e) => setNome(e.target.value)} />
          <Campo rotulo="E-mail" value={usuario.email} disabled />
          <Selecao rotulo="Perfil" value={perfil} disabled={proprio} onChange={(e) => setPerfil(e.target.value as Perfil)}>
            <option value="GESTOR">Gestor</option>
            <option value="ADMIN">Administrador</option>
            <option value="COLABORADOR">Colaborador</option>
          </Selecao>
          <Selecao rotulo="Colaborador vinculado" value={colaboradorId} onChange={(e) => setColaboradorId(e.target.value)}>
            <option value="">—</option>
            {opcoes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </Selecao>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={ativo} disabled={proprio} onChange={(e) => setAtivo(e.target.checked)} /> Acesso ativo
        </label>
        {proprio && <p className="text-xs text-texto-suave">Você não pode mudar o próprio perfil nem desativar o próprio acesso.</p>}
        <p className="text-xs text-texto-suave">Mudar perfil, vínculo ou desativar encerra as sessões abertas dessa pessoa.</p>
        {salvar.error && <p className="text-sm text-red-600">{(salvar.error as Error).message}</p>}
        <div className="flex justify-end gap-2">
          <Botao type="button" variante="secundario" onClick={onFechar}>
            Cancelar
          </Botao>
          <Botao type="submit" disabled={salvar.isPending}>
            Salvar
          </Botao>
        </div>
      </form>
    </Modal>
  );
}
