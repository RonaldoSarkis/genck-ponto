import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, X } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api, fmt, post } from '../api';
import { Botao, Campo, Cartao, Modal, Selecao, Selo, Titulo, Vazio } from '../components/ui';

type Status = 'PENDENTE' | 'APROVADA' | 'RECUSADA' | 'CANCELADA';
interface Solicitacao {
  id: string;
  tipo: 'INCLUSAO_MARCACAO' | 'ABONO' | 'FERIAS';
  status: Status;
  dataHora: string | null;
  dataInicio: string | null;
  dataFim: string | null;
  horaInicio: string | null;
  horaFim: string | null;
  motivo: string;
  criadoEm: string;
  respondidoEm: string | null;
  resposta: string | null;
  colaborador?: { nome: string; matricula: string | null };
  justificativa: { nome: string } | null;
  respondidoPor: { nome: string } | null;
}

const TIPO = { INCLUSAO_MARCACAO: 'Marcação esquecida', ABONO: 'Justificativa', FERIAS: 'Férias' };
const STATUS: Record<Status, { rotulo: string; cor: 'amarelo' | 'verde' | 'vermelho' | 'cinza' }> = {
  PENDENTE: { rotulo: 'Aguardando', cor: 'amarelo' },
  APROVADA: { rotulo: 'Aprovada', cor: 'verde' },
  RECUSADA: { rotulo: 'Recusada', cor: 'vermelho' },
  CANCELADA: { rotulo: 'Cancelada', cor: 'cinza' },
};

function oQue(s: Solicitacao) {
  if (s.tipo === 'INCLUSAO_MARCACAO' && s.dataHora) return `Incluir ${fmt.dataHora(s.dataHora).slice(0, 17)}`;
  const periodo = s.dataInicio && s.dataFim && s.dataFim !== s.dataInicio ? `${fmt.data(s.dataInicio)} a ${fmt.data(s.dataFim)}` : s.dataInicio ? fmt.data(s.dataInicio) : '';
  if (s.tipo === 'ABONO') return `${s.justificativa?.nome ?? 'Justificativa'} · ${periodo}${s.horaInicio ? ` das ${s.horaInicio} às ${s.horaFim}` : ''}`;
  return `Férias · ${periodo}`;
}

function Linha({ s, acoes, mostrarColaborador }: { s: Solicitacao; acoes?: React.ReactNode; mostrarColaborador?: boolean }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          {mostrarColaborador && <span className="font-semibold">{s.colaborador?.nome}</span>}
          <Selo cor="azul">{TIPO[s.tipo]}</Selo>
          <Selo cor={STATUS[s.status].cor}>{STATUS[s.status].rotulo}</Selo>
        </div>
        <div className="mt-1 text-sm font-medium">{oQue(s)}</div>
        <div className="text-sm text-texto-suave">"{s.motivo}"</div>
        <div className="mt-1 text-xs text-texto-suave">
          Pedido em {fmt.dataHora(s.criadoEm)}
          {s.respondidoEm && s.status !== 'CANCELADA' && ` · respondido por ${s.respondidoPor?.nome ?? '—'} em ${fmt.dataHora(s.respondidoEm)}`}
          {s.resposta && ` · "${s.resposta}"`}
        </div>
      </div>
      {acoes}
    </li>
  );
}

/** Caixa de entrada do gestor. */
export function Solicitacoes() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status | ''>('PENDENTE');
  const [recusando, setRecusando] = useState<Solicitacao | null>(null);
  const [motivo, setMotivo] = useState('');
  const lista = useQuery({ queryKey: ['solicitacoes', status], queryFn: () => api<Solicitacao[]>(`/solicitacoes${status ? `?status=${status}` : ''}`) });
  const atualizar = () => {
    for (const k of ['solicitacoes', 'cartao', 'afastamentos', 'notificacoes']) qc.invalidateQueries({ queryKey: [k] });
  };
  const aprovar = useMutation({ mutationFn: (id: string) => post(`/solicitacoes/${id}/aprovar`, {}), onSuccess: atualizar });
  const recusar = useMutation({
    mutationFn: () => post(`/solicitacoes/${recusando!.id}/recusar`, { resposta: motivo }),
    onSuccess: () => (setRecusando(null), setMotivo(''), atualizar()),
  });

  return (
    <>
      <Titulo titulo="Solicitações" subtitulo="Pedidos dos colaboradores. Ao aprovar, o sistema já inclui a marcação, lança a justificativa ou programa as férias." />
      <div className="mb-4 flex flex-wrap gap-2">
        {(['PENDENTE', 'APROVADA', 'RECUSADA', 'CANCELADA', ''] as const).map((s) => (
          <Botao key={s || 'todas'} variante={status === s ? 'primario' : 'secundario'} onClick={() => setStatus(s)}>
            {s ? STATUS[s].rotulo : 'Todas'}
          </Botao>
        ))}
      </div>
      {aprovar.error && <p className="mb-3 text-sm text-red-600">{(aprovar.error as Error).message}</p>}
      <Cartao className="p-0">
        {!lista.data?.length ? (
          <Vazio>{lista.isLoading ? 'Carregando…' : 'Nenhuma solicitação.'}</Vazio>
        ) : (
          <ul className="divide-y divide-borda">
            {lista.data.map((s) => (
              <Linha
                key={s.id}
                s={s}
                mostrarColaborador
                acoes={
                  s.status === 'PENDENTE' && (
                    <div className="flex gap-2">
                      <Botao variante="secundario" onClick={() => setRecusando(s)}>
                        <X size={16} /> Recusar
                      </Botao>
                      <Botao disabled={aprovar.isPending} onClick={() => aprovar.mutate(s.id)}>
                        <Check size={16} /> Aprovar
                      </Botao>
                    </div>
                  )
                }
              />
            ))}
          </ul>
        )}
      </Cartao>
      <p className="mt-3 text-xs text-texto-suave">Ninguém aprova o próprio pedido. Pedidos e respostas ficam registrados e não podem ser apagados.</p>

      <Modal aberto={!!recusando} titulo="Recusar solicitação" onFechar={() => setRecusando(null)}>
        <form onSubmit={(e) => (e.preventDefault(), recusar.mutate())} className="space-y-4">
          <Campo rotulo="Motivo da recusa (o colaborador verá)" required minLength={5} maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          {recusar.error && <p className="text-sm text-red-600">{(recusar.error as Error).message}</p>}
          <div className="flex justify-end gap-2">
            <Botao type="button" variante="secundario" onClick={() => setRecusando(null)}>Voltar</Botao>
            <Botao type="submit" disabled={recusar.isPending}>Recusar</Botao>
          </div>
        </form>
      </Modal>
    </>
  );
}

/** Pedidos do próprio colaborador. */
export function MinhasSolicitacoes() {
  const qc = useQueryClient();
  const [novo, setNovo] = useState(false);
  const lista = useQuery({ queryKey: ['minhas-solicitacoes'], queryFn: () => api<Solicitacao[]>('/solicitacoes/minhas') });
  const cancelar = useMutation({ mutationFn: (id: string) => post(`/solicitacoes/${id}/cancelar`), onSuccess: () => qc.invalidateQueries({ queryKey: ['minhas-solicitacoes'] }) });

  return (
    <>
      <Titulo
        titulo="Minhas solicitações"
        subtitulo="Peça a inclusão de uma marcação esquecida, uma justificativa ou férias. Seu gestor recebe o pedido."
        acoes={
          <Botao onClick={() => setNovo(true)}>
            <Plus size={16} /> Nova solicitação
          </Botao>
        }
      />
      <Cartao className="p-0">
        {!lista.data?.length ? (
          <Vazio>{lista.isLoading ? 'Carregando…' : 'Você ainda não fez nenhum pedido.'}</Vazio>
        ) : (
          <ul className="divide-y divide-borda">
            {lista.data.map((s) => (
              <Linha
                key={s.id}
                s={s}
                acoes={
                  s.status === 'PENDENTE' && (
                    <Botao variante="fantasma" disabled={cancelar.isPending} onClick={() => cancelar.mutate(s.id)}>
                      Cancelar pedido
                    </Botao>
                  )
                }
              />
            ))}
          </ul>
        )}
      </Cartao>
      {novo && <NovaSolicitacao onFechar={() => setNovo(false)} onSalvo={() => qc.invalidateQueries({ queryKey: ['minhas-solicitacoes'] })} />}
    </>
  );
}

function NovaSolicitacao({ onFechar, onSalvo }: { onFechar(): void; onSalvo(): void }) {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const [f, setF] = useState({ tipo: 'INCLUSAO_MARCACAO', data: hoje, hora: '', justificativaId: '', dataInicio: hoje, dataFim: '', horaInicio: '', horaFim: '', motivo: '' });
  const opcoes = useQuery({ queryKey: ['solicitacoes-opcoes'], queryFn: () => api<Array<{ id: string; nome: string }>>('/solicitacoes/opcoes'), enabled: f.tipo === 'ABONO' });
  const salvar = useMutation({
    mutationFn: () => {
      const corpo =
        f.tipo === 'INCLUSAO_MARCACAO'
          ? { tipo: f.tipo, data: f.data, hora: f.hora, motivo: f.motivo }
          : f.tipo === 'ABONO'
            ? {
                tipo: f.tipo,
                justificativaId: f.justificativaId,
                dataInicio: f.dataInicio,
                ...(f.dataFim ? { dataFim: f.dataFim } : {}),
                ...(f.horaInicio ? { horaInicio: f.horaInicio, horaFim: f.horaFim } : {}),
                motivo: f.motivo,
              }
            : { tipo: f.tipo, dataInicio: f.dataInicio, dataFim: f.dataFim, motivo: f.motivo };
      return post('/solicitacoes', corpo);
    },
    onSuccess: () => (onSalvo(), onFechar()),
  });
  const enviar = (e: FormEvent) => (e.preventDefault(), salvar.mutate());

  return (
    <Modal aberto titulo="Nova solicitação" onFechar={onFechar}>
      <form onSubmit={enviar} className="grid gap-4 sm:grid-cols-2">
        <Selecao rotulo="O que você precisa?" className="sm:col-span-2" value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}>
          <option value="INCLUSAO_MARCACAO">Incluir uma marcação que esqueci</option>
          <option value="ABONO">Justificar falta, atraso ou saída</option>
          <option value="FERIAS">Pedir férias</option>
        </Selecao>
        {f.tipo === 'INCLUSAO_MARCACAO' && (
          <>
            <Campo rotulo="Dia" type="date" required max={hoje} value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} />
            <Campo rotulo="Hora" type="time" required value={f.hora} onChange={(e) => setF({ ...f, hora: e.target.value })} />
          </>
        )}
        {f.tipo === 'ABONO' && (
          <>
            <Selecao rotulo="Justificativa" required className="sm:col-span-2" value={f.justificativaId} onChange={(e) => setF({ ...f, justificativaId: e.target.value })}>
              <option value="">Selecione…</option>
              {(opcoes.data ?? []).map((j) => (
                <option key={j.id} value={j.id}>{j.nome}</option>
              ))}
            </Selecao>
            <Campo rotulo="Dia (ou início)" type="date" required max={hoje} value={f.dataInicio} onChange={(e) => setF({ ...f, dataInicio: e.target.value })} />
            <Campo rotulo="Até (opcional)" type="date" min={f.dataInicio} value={f.dataFim} onChange={(e) => setF({ ...f, dataFim: e.target.value })} />
            <Campo rotulo="Das (opcional)" type="time" value={f.horaInicio} onChange={(e) => setF({ ...f, horaInicio: e.target.value })} />
            <Campo rotulo="Às" type="time" required={!!f.horaInicio} value={f.horaFim} onChange={(e) => setF({ ...f, horaFim: e.target.value })} />
          </>
        )}
        {f.tipo === 'FERIAS' && (
          <>
            <Campo rotulo="Início" type="date" required min={hoje} value={f.dataInicio} onChange={(e) => setF({ ...f, dataInicio: e.target.value })} />
            <Campo rotulo="Fim" type="date" required min={f.dataInicio} value={f.dataFim} onChange={(e) => setF({ ...f, dataFim: e.target.value })} />
          </>
        )}
        <Campo rotulo="Motivo" required minLength={5} maxLength={300} className="sm:col-span-2" value={f.motivo} onChange={(e) => setF({ ...f, motivo: e.target.value })} />
        <p className="-mt-2 text-xs text-texto-suave sm:col-span-2">Não escreva diagnóstico nem CID. O atestado deve ser entregue pelo canal combinado com o RH.</p>
        {salvar.error && <p className="text-sm text-red-600 sm:col-span-2">{(salvar.error as Error).message}</p>}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Botao type="button" variante="secundario" onClick={onFechar}>Cancelar</Botao>
          <Botao type="submit" disabled={salvar.isPending}>Enviar pedido</Botao>
        </div>
      </form>
    </Modal>
  );
}
