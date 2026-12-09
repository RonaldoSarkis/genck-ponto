import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api, fmt, post } from '../api';
import { Botao, Campo, Cartao, Modal, Selecao, Selo, Titulo, Vazio } from '../components/ui';
import { Colaborador } from './tipos';

export const ROTULO_AFASTAMENTO: Record<string, string> = {
  FERIAS: 'Férias',
  LICENCA_MEDICA: 'Licença médica / INSS',
  ACIDENTE_TRABALHO: 'Acidente de trabalho',
  LICENCA_MATERNIDADE: 'Licença-maternidade',
  LICENCA_PATERNIDADE: 'Licença-paternidade',
  LICENCA_CASAMENTO: 'Licença casamento',
  LICENCA_LUTO: 'Licença luto',
  SERVICO_MILITAR: 'Serviço militar',
  LICENCA_NAO_REMUNERADA: 'Licença não remunerada',
  SUSPENSAO: 'Suspensão',
  OUTRO: 'Outro afastamento',
};

interface Afastamento {
  id: string;
  tipo: string;
  inicio: string;
  fim: string;
  observacao: string | null;
  criadoEm: string;
  canceladoEm: string | null;
  colaborador: { id: string; nome: string; matricula: string | null };
  autor: { nome: string };
  canceladoPor: { nome: string } | null;
}
export interface PeriodoAquisitivo {
  inicio: string;
  fim: string;
  limiteConcessivo: string;
  direito: number;
  gozados: number;
  saldo: number;
  fracoes: number;
  emAquisicao: boolean;
  vencido: boolean;
}

const dias = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;

export function Afastamentos() {
  const qc = useQueryClient();
  const [colaboradorId, setColaboradorId] = useState('');
  const [verCancelados, setVerCancelados] = useState(false);
  const [novo, setNovo] = useState(false);
  const { data: colaboradores = [] } = useQuery({ queryKey: ['colaboradores', ''], queryFn: () => api<Colaborador[]>('/colaboradores?busca=') });
  const filtro = new URLSearchParams({ ...(colaboradorId ? { colaboradorId } : {}), ...(verCancelados ? { incluirCancelados: 'true' } : {}) }).toString();
  const lista = useQuery({ queryKey: ['afastamentos', filtro], queryFn: () => api<Afastamento[]>(`/afastamentos?${filtro}`) });
  const atualizar = () => {
    for (const k of ['afastamentos', 'ferias', 'cartao']) qc.invalidateQueries({ queryKey: [k] });
  };
  const cancelar = useMutation({ mutationFn: (id: string) => post(`/afastamentos/${id}/cancelar`), onSuccess: atualizar });

  return (
    <>
      <Titulo
        titulo="Férias e afastamentos"
        subtitulo="Períodos em que o colaborador não tem jornada: não geram falta nem débito no cartão de ponto."
        acoes={
          <Botao onClick={() => setNovo(true)}>
            <Plus size={16} /> Novo lançamento
          </Botao>
        }
      />
      <Cartao className="mb-6 flex flex-wrap items-end gap-4">
        <Selecao rotulo="Colaborador" className="min-w-64 flex-1" value={colaboradorId} onChange={(e) => setColaboradorId(e.target.value)}>
          <option value="">Todos</option>
          {colaboradores.map((c) => (
            <option key={c.id} value={c.id}>{c.nome}</option>
          ))}
        </Selecao>
        <label className="flex items-center gap-2 pb-3 text-sm">
          <input type="checkbox" checked={verCancelados} onChange={(e) => setVerCancelados(e.target.checked)} /> Mostrar cancelados
        </label>
      </Cartao>

      {colaboradorId && <Ferias colaboradorId={colaboradorId} />}

      <Cartao className="p-0">
        {!lista.data?.length ? (
          <Vazio>{lista.isLoading ? 'Carregando…' : 'Nenhum lançamento.'}</Vazio>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-borda text-left text-xs text-texto-suave">
                <tr>
                  <th className="px-5 py-3 font-medium">Colaborador</th>
                  <th className="px-3 py-3 font-medium">Tipo</th>
                  <th className="px-3 py-3 font-medium">Período</th>
                  <th className="px-3 py-3 font-medium">Dias</th>
                  <th className="px-3 py-3 font-medium">Lançado por</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {lista.data.map((a) => (
                  <tr key={a.id} className={a.canceladoEm ? 'opacity-60' : ''}>
                    <td className="px-5 py-3 font-medium">{a.colaborador.nome}</td>
                    <td className="px-3 py-3">
                      <Selo cor={a.tipo === 'FERIAS' ? 'verde' : 'azul'}>{ROTULO_AFASTAMENTO[a.tipo]}</Selo>
                      {a.observacao && <div className="mt-1 text-xs text-texto-suave">{a.observacao}</div>}
                    </td>
                    <td className="px-3 py-3 tabular-nums">{fmt.data(a.inicio)} a {fmt.data(a.fim)}</td>
                    <td className="px-3 py-3 tabular-nums">{dias(a.inicio, a.fim)}</td>
                    <td className="px-3 py-3 text-xs text-texto-suave">
                      {a.autor.nome} em {fmt.dataHora(a.criadoEm)}
                      {a.canceladoEm && <div>Cancelado por {a.canceladoPor?.nome ?? '—'} em {fmt.dataHora(a.canceladoEm)}</div>}
                    </td>
                    <td className="px-3 text-right">
                      {!a.canceladoEm && (
                        <Botao variante="fantasma" disabled={cancelar.isPending} onClick={() => cancelar.mutate(a.id)}>
                          Cancelar
                        </Botao>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Cartao>
      <p className="mt-3 text-xs text-texto-suave">Lançamentos nunca são apagados: ao cancelar, o registro fica guardado com quem cancelou e quando.</p>

      {novo && <NovoAfastamento colaboradores={colaboradores} inicial={colaboradorId} onFechar={() => setNovo(false)} onSalvo={atualizar} />}
    </>
  );
}

function Ferias({ colaboradorId }: { colaboradorId: string }) {
  const { data } = useQuery({ queryKey: ['ferias', colaboradorId], queryFn: () => api<{ admissao: string; periodos: PeriodoAquisitivo[] }>(`/afastamentos/ferias/${colaboradorId}`) });
  if (!data) return null;
  return (
    <Cartao className="mb-6">
      <h2 className="mb-3 font-semibold">Períodos aquisitivos de férias</h2>
      <TabelaPeriodos periodos={data.periodos} />
    </Cartao>
  );
}

export function TabelaPeriodos({ periodos }: { periodos: PeriodoAquisitivo[] }) {
  if (!periodos.length) return <p className="text-sm text-texto-suave">Nenhum período aquisitivo ainda.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-texto-suave">
          <tr>
            <th className="py-2 pr-3 font-medium">Período aquisitivo</th>
            <th className="px-3 py-2 font-medium">Gozar até</th>
            <th className="px-3 py-2 font-medium">Gozados</th>
            <th className="px-3 py-2 font-medium">Saldo</th>
            <th className="px-3 py-2 font-medium">Situação</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-borda tabular-nums">
          {[...periodos].reverse().map((p) => (
            <tr key={p.inicio}>
              <td className="py-2 pr-3">{fmt.data(p.inicio)} a {fmt.data(p.fim)}</td>
              <td className="px-3 py-2">{fmt.data(p.limiteConcessivo)}</td>
              <td className="px-3 py-2">{p.gozados} dia(s){p.fracoes > 1 ? ` em ${p.fracoes} períodos` : ''}</td>
              <td className="px-3 py-2 font-semibold">{p.saldo} dia(s)</td>
              <td className="px-3 py-2">
                {p.vencido ? (
                  <Selo cor="vermelho">Vencido: pagar em dobro</Selo>
                ) : p.emAquisicao ? (
                  <Selo>Em aquisição</Selo>
                ) : p.saldo ? (
                  <Selo cor="amarelo">A programar</Selo>
                ) : (
                  <Selo cor="verde">Concluído</Selo>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NovoAfastamento({ colaboradores, inicial, onFechar, onSalvo }: { colaboradores: Colaborador[]; inicial: string; onFechar(): void; onSalvo(): void }) {
  const [f, setF] = useState({ colaboradorId: inicial, tipo: 'FERIAS', inicio: '', fim: '', aquisitivoInicio: '', observacao: '' });
  const ferias = useQuery({
    queryKey: ['ferias', f.colaboradorId],
    queryFn: () => api<{ periodos: PeriodoAquisitivo[] }>(`/afastamentos/ferias/${f.colaboradorId}`),
    enabled: !!f.colaboradorId && f.tipo === 'FERIAS',
  });
  const salvar = useMutation({
    mutationFn: () =>
      post('/afastamentos', {
        colaboradorId: f.colaboradorId,
        tipo: f.tipo,
        inicio: f.inicio,
        fim: f.fim,
        ...(f.tipo === 'FERIAS' && f.aquisitivoInicio ? { aquisitivoInicio: f.aquisitivoInicio } : {}),
        observacao: f.observacao || null,
      }),
    onSuccess: () => (onSalvo(), onFechar()),
  });
  const enviar = (e: FormEvent) => (e.preventDefault(), salvar.mutate());

  return (
    <Modal aberto titulo="Novo lançamento de férias ou afastamento" onFechar={onFechar}>
      <form onSubmit={enviar} className="grid gap-4 sm:grid-cols-2">
        <Selecao rotulo="Colaborador" required className="sm:col-span-2" value={f.colaboradorId} onChange={(e) => setF({ ...f, colaboradorId: e.target.value, aquisitivoInicio: '' })}>
          <option value="">Selecione…</option>
          {colaboradores.filter((c) => c.ativo).map((c) => (
            <option key={c.id} value={c.id}>{c.nome}</option>
          ))}
        </Selecao>
        <Selecao rotulo="Tipo" className="sm:col-span-2" value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}>
          {Object.entries(ROTULO_AFASTAMENTO).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Selecao>
        <Campo rotulo="Início" type="date" required value={f.inicio} onChange={(e) => setF({ ...f, inicio: e.target.value })} />
        <Campo rotulo="Fim" type="date" required value={f.fim} min={f.inicio} onChange={(e) => setF({ ...f, fim: e.target.value })} />
        {f.inicio && f.fim && f.fim >= f.inicio && <p className="-mt-2 text-xs text-texto-suave sm:col-span-2">{dias(f.inicio, f.fim)} dia(s) corridos</p>}
        {f.tipo === 'FERIAS' && (
          <Selecao rotulo="Período aquisitivo" className="sm:col-span-2" value={f.aquisitivoInicio} onChange={(e) => setF({ ...f, aquisitivoInicio: e.target.value })}>
            <option value="">O mais antigo com saldo</option>
            {(ferias.data?.periodos ?? []).filter((p) => p.saldo > 0).map((p) => (
              <option key={p.inicio} value={p.inicio}>
                {fmt.data(p.inicio)} a {fmt.data(p.fim)} · saldo {p.saldo} dia(s){p.emAquisicao ? ' (em aquisição)' : ''}
              </option>
            ))}
          </Selecao>
        )}
        <Campo rotulo="Observação" className="sm:col-span-2" maxLength={300} value={f.observacao} onChange={(e) => setF({ ...f, observacao: e.target.value })} />
        <p className="-mt-2 text-xs text-texto-suave sm:col-span-2">
          Não registre CID nem diagnóstico: é dado de saúde (LGPD, dado sensível). A observação não aparece para o colaborador nem na trilha de auditoria.
          {f.tipo === 'FERIAS' && ' Férias: até 3 períodos, um com 14 dias ou mais e os outros com pelo menos 5; não podem começar nos 2 dias antes de feriado ou do repouso semanal.'}
        </p>
        {salvar.error && <p className="text-sm text-red-600 sm:col-span-2">{(salvar.error as Error).message}</p>}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Botao type="button" variante="secundario" onClick={onFechar}>Cancelar</Botao>
          <Botao type="submit" disabled={salvar.isPending}>Salvar</Botao>
        </div>
      </form>
    </Modal>
  );
}
