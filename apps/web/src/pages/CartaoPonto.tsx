import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Printer, X } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api, DIAS, fmt, post } from '../api';
import { Botao, Campo, Cartao, Modal, Selecao, Selo, Titulo, Vazio } from '../components/ui';
import { Colaborador } from './tipos';

interface Marcacao {
  id: string;
  hora: string;
  tipo: 'ORIGINAL' | 'INCLUIDA';
  nsr?: number;
  desconsiderada: boolean;
  motivo?: string;
}
interface Dia {
  data: string;
  diaSemana: number;
  feriado: string | null;
  marcacoes: Marcacao[];
  apuracao: { previstoMin: number; trabalhadoMin: number; extrasMin: number; debitoMin: number; noturnoReduzidoMin: number; situacao: string; inconsistente: boolean };
}
interface CartaoResp {
  colaborador: { nome: string; cpf: string; matricula?: string; horario: string | null };
  empresa: { razaoSocial: string; cnpj: string };
  dias: Dia[];
  totais: { previstoMin: number; trabalhadoMin: number; extrasMin: number; debitoMin: number; noturnoReduzidoMin: number; faltas: number; inconsistencias: number };
}

const SITUACAO: Record<string, { rotulo: string; cor: 'cinza' | 'azul' | 'verde' | 'vermelho' | 'amarelo' }> = {
  NORMAL: { rotulo: 'Normal', cor: 'verde' },
  FALTA: { rotulo: 'Falta', cor: 'vermelho' },
  FOLGA: { rotulo: 'Folga', cor: 'cinza' },
  FERIADO: { rotulo: 'Feriado', cor: 'azul' },
  INCOMPLETO: { rotulo: 'Incompleto', cor: 'amarelo' },
  SEM_HORARIO: { rotulo: 'Sem horário', cor: 'cinza' },
  FUTURO: { rotulo: '–', cor: 'cinza' },
  EM_ANDAMENTO: { rotulo: 'Hoje', cor: 'azul' },
};

/** Mês exibido ao abrir: o atual, ou o anterior nos primeiros dias do mês (quando ainda há pouco a ver). */
function mesInicial() {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  if (Number(hoje.slice(8, 10)) > 7) return hoje.slice(0, 7);
  const d = new Date(`${hoje.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
}
function limites(mes: string) {
  const [a, m] = mes.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return { inicio: `${mes}-01`, fim: `${mes}-${String(ultimo).padStart(2, '0')}` };
}

export function CartaoPonto() {
  const qc = useQueryClient();
  const { data: colaboradores = [] } = useQuery({ queryKey: ['colaboradores', ''], queryFn: () => api<Colaborador[]>('/colaboradores?busca=') });
  const [colaboradorId, setColaboradorId] = useState('');
  const [mes, setMes] = useState(mesInicial);
  const { inicio, fim } = limites(mes);
  const id = colaboradorId || colaboradores[0]?.id;

  const { data, isLoading } = useQuery({
    queryKey: ['cartao', id, inicio, fim],
    queryFn: () => api<CartaoResp>(`/cartao-ponto/${id}?inicio=${inicio}&fim=${fim}`),
    enabled: !!id,
  });

  const [ajuste, setAjuste] = useState<{ tipo: 'INCLUSAO' | 'DESCONSIDERACAO'; data?: string; marcacao?: Marcacao } | null>(null);
  const [hora, setHora] = useState('');
  const [motivo, setMotivo] = useState('');
  const salvarAjuste = useMutation({
    mutationFn: () =>
      post('/marcacoes/ajustes', {
        colaboradorId: id,
        tipo: ajuste!.tipo,
        motivo,
        ...(ajuste!.tipo === 'INCLUSAO' ? { dataHora: `${ajuste!.data}T${hora}:00-03:00` } : { marcacaoId: ajuste!.marcacao!.id }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cartao'] });
      setAjuste(null);
      setHora('');
      setMotivo('');
    },
  });
  const enviar = (e: FormEvent) => (e.preventDefault(), salvarAjuste.mutate());

  return (
    <>
      <Titulo
        titulo="Cartão de ponto"
        subtitulo="Marcações, apuração diária e ajustes do período."
        acoes={
          <Botao variante="secundario" onClick={() => window.print()}>
            <Printer size={16} /> Imprimir
          </Botao>
        }
      />
      <Cartao className="mb-6 grid gap-4 sm:grid-cols-[1fr_12rem]">
        <Selecao rotulo="Colaborador" value={id ?? ''} onChange={(e) => setColaboradorId(e.target.value)}>
          {colaboradores.map((c) => <option key={c.id} value={c.id}>{c.nome}{c.matricula ? ` (${c.matricula})` : ''}</option>)}
        </Selecao>
        <Campo rotulo="Mês" type="month" value={mes} onChange={(e) => setMes(e.target.value)} />
      </Cartao>

      {!id ? (
        <Cartao><Vazio>Cadastre um colaborador para ver o cartão de ponto.</Vazio></Cartao>
      ) : isLoading || !data ? (
        <Cartao><Vazio>Carregando...</Vazio></Cartao>
      ) : (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-3 xl:grid-cols-6">
            {[
              ['Previsto', fmt.minutos(data.totais.previstoMin)],
              ['Trabalhado', fmt.minutos(data.totais.trabalhadoMin)],
              ['Extras', fmt.minutos(data.totais.extrasMin)],
              ['Débito', fmt.minutos(data.totais.debitoMin)],
              ['Faltas', String(data.totais.faltas)],
              ['Inconsistências', String(data.totais.inconsistencias)],
            ].map(([r, v]) => (
              <Cartao key={r} className="py-4">
                <div className="text-xs text-texto-suave">{r}</div>
                <div className="mt-1 font-display text-xl font-semibold tabular-nums">{v}</div>
              </Cartao>
            ))}
          </div>

          <Cartao className="p-0">
            <div className="border-b border-borda px-5 py-3 text-sm">
              <span className="font-semibold">{data.colaborador.nome}</span>
              <span className="text-texto-suave"> · CPF {fmt.cpf(data.colaborador.cpf)} · {data.empresa.razaoSocial} · Horário: {data.colaborador.horario ?? 'não definido'}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-borda text-left text-xs text-texto-suave">
                  <tr>
                    <th className="px-5 py-2 font-medium">Dia</th>
                    <th className="px-3 py-2 font-medium">Marcações</th>
                    <th className="px-3 py-2 font-medium">Previsto</th>
                    <th className="px-3 py-2 font-medium">Trabalhado</th>
                    <th className="px-3 py-2 font-medium">Extras</th>
                    <th className="px-3 py-2 font-medium">Débito</th>
                    <th className="px-3 py-2 font-medium">Situação</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {data.dias.map((d) => {
                    const s = SITUACAO[d.apuracao.situacao];
                    return (
                      <tr key={d.data} className={d.diaSemana === 0 ? 'bg-fundo/60' : ''}>
                        <td className="whitespace-nowrap px-5 py-2 tabular-nums">
                          {fmt.data(d.data).slice(0, 5)} <span className="text-texto-suave">{DIAS[d.diaSemana]}</span>
                          {d.feriado && <div className="text-xs text-genck-600">{d.feriado}</div>}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-1">
                            {d.marcacoes.map((m) => (
                              <button
                                key={m.id}
                                title={m.motivo ?? (m.nsr ? `NSR ${m.nsr}` : '')}
                                disabled={m.tipo !== 'ORIGINAL' || m.desconsiderada}
                                onClick={() => setAjuste({ tipo: 'DESCONSIDERACAO', marcacao: m })}
                                className={`rounded-md px-1.5 py-0.5 tabular-nums ${m.desconsiderada ? 'text-texto-suave line-through' : m.tipo === 'INCLUIDA' ? 'bg-amber-50 text-amber-700' : 'bg-genck-50 text-genck-700 hover:bg-genck-600 hover:text-white'}`}
                              >
                                {m.hora}
                                {m.tipo === 'INCLUIDA' && '*'}
                              </button>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-2 tabular-nums">{fmt.minutos(d.apuracao.previstoMin)}</td>
                        <td className="px-3 py-2 tabular-nums">{fmt.minutos(d.apuracao.trabalhadoMin)}</td>
                        <td className="px-3 py-2 tabular-nums text-emerald-700">{d.apuracao.extrasMin ? fmt.minutos(d.apuracao.extrasMin) : ''}</td>
                        <td className="px-3 py-2 tabular-nums text-red-700">{d.apuracao.debitoMin ? fmt.minutos(d.apuracao.debitoMin) : ''}</td>
                        <td className="px-3 py-2"><Selo cor={s.cor}>{s.rotulo}</Selo></td>
                        <td className="px-3 py-2 print:hidden">
                          <button onClick={() => setAjuste({ tipo: 'INCLUSAO', data: d.data })} className="rounded-full p-1 text-texto-suave hover:bg-genck-50 hover:text-genck-600" title="Incluir marcação">
                            <Plus size={16} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="px-5 py-3 text-xs text-texto-suave">
              * marcação incluída por ajuste. Clique numa marcação original para desconsiderá-la. As marcações originais nunca são apagadas (Portaria 671/2021).
            </p>
          </Cartao>
        </>
      )}

      <Modal
        aberto={!!ajuste}
        titulo={ajuste?.tipo === 'INCLUSAO' ? `Incluir marcação em ${ajuste.data && fmt.data(ajuste.data)}` : `Desconsiderar marcação das ${ajuste?.marcacao?.hora}`}
        onFechar={() => setAjuste(null)}
      >
        <form onSubmit={enviar} className="space-y-4">
          {ajuste?.tipo === 'INCLUSAO' && <Campo rotulo="Horário" type="time" required value={hora} onChange={(e) => setHora(e.target.value)} />}
          <Campo rotulo="Motivo" required minLength={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: esqueceu de registrar a saída" />
          {salvarAjuste.error && <p className="text-sm text-red-600">{(salvarAjuste.error as Error).message}</p>}
          <div className="flex justify-end gap-2">
            <Botao type="button" variante="secundario" onClick={() => setAjuste(null)}>
              <X size={16} /> Cancelar
            </Botao>
            <Botao type="submit" disabled={salvarAjuste.isPending}>Salvar ajuste</Botao>
          </div>
        </form>
      </Modal>
    </>
  );
}
