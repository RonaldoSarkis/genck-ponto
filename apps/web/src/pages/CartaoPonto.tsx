import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCheck, Plus, Printer, X } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api, DIAS, fmt, post } from '../api';
import { Botao, Campo, Cartao, Modal, Selecao, Selo, Titulo, Vazio } from '../components/ui';
import { Colaborador } from './tipos';
import { ROTULO_AFASTAMENTO } from './Afastamentos';

interface Marcacao {
  id: string;
  hora: string;
  tipo: 'ORIGINAL' | 'INCLUIDA';
  nsr?: number;
  desconsiderada: boolean;
  motivo?: string;
}
interface Abono {
  id: string;
  justificativa: string;
  abona: boolean;
  inicio: string | null;
  fim: string | null;
  observacao: string | null;
}
export interface Dia {
  data: string;
  diaSemana: number;
  feriado: string | null;
  afastamento?: { id: string; tipo: string } | null;
  marcacoes: Marcacao[];
  abonos: Abono[];
  apuracao: { previstoMin: number; trabalhadoMin: number; abonadoMin: number; extrasMin: number; debitoMin: number; noturnoReduzidoMin: number; situacao: string; inconsistente: boolean };
  banco?: { creditoMin: number; debitoMin: number } | null;
}
interface Justificativa {
  id: string;
  nome: string;
  abona: boolean;
  ativo: boolean;
}
export interface CartaoResp {
  colaborador: { nome: string; cpf: string; matricula?: string; horario: string | null };
  empresa: { razaoSocial: string; cnpj: string };
  bancoDeHoras?: { regra: string; inicio: string } | null;
  dias: Dia[];
  totais: { bancoCreditoMin: number; bancoDebitoMin: number; previstoMin: number; trabalhadoMin: number; abonadoMin: number; extrasMin: number; debitoMin: number; noturnoReduzidoMin: number; faltas: number; faltasJustificadas: number; inconsistencias: number };
}

export const SITUACAO: Record<string, { rotulo: string; cor: 'cinza' | 'azul' | 'verde' | 'vermelho' | 'amarelo' }> = {
  NORMAL: { rotulo: 'Normal', cor: 'verde' },
  FALTA: { rotulo: 'Falta', cor: 'vermelho' },
  FALTA_JUSTIFICADA: { rotulo: 'Falta justificada', cor: 'amarelo' },
  ABONADO: { rotulo: 'Abonado', cor: 'azul' },
  FOLGA: { rotulo: 'Folga', cor: 'cinza' },
  FERIADO: { rotulo: 'Feriado', cor: 'azul' },
  INCOMPLETO: { rotulo: 'Incompleto', cor: 'amarelo' },
  SEM_HORARIO: { rotulo: 'Sem horário', cor: 'cinza' },
  FUTURO: { rotulo: '–', cor: 'cinza' },
  EM_ANDAMENTO: { rotulo: 'Hoje', cor: 'azul' },
  AFASTADO: { rotulo: 'Afastado', cor: 'azul' },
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

  const { data: justificativas = [] } = useQuery({ queryKey: ['justificativas'], queryFn: () => api<Justificativa[]>('/justificativas') });
  const ativas = justificativas.filter((j) => j.ativo);
  const [justificar, setJustificar] = useState<string | null>(null);
  const [abono, setAbono] = useState({ justificativaId: '', dataFim: '', diaInteiro: true, inicio: '', fim: '', observacao: '' });
  const lancar = useMutation({
    mutationFn: () =>
      post('/abonos', {
        colaboradorId: id,
        justificativaId: abono.justificativaId || ativas[0]?.id,
        dataInicio: justificar,
        dataFim: abono.diaInteiro && abono.dataFim ? abono.dataFim : undefined,
        inicio: abono.diaInteiro ? null : abono.inicio,
        fim: abono.diaInteiro ? null : abono.fim,
        observacao: abono.observacao || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cartao'] });
      setJustificar(null);
      setAbono({ justificativaId: '', dataFim: '', diaInteiro: true, inicio: '', fim: '', observacao: '' });
    },
  });
  const cancelarAbono = useMutation({ mutationFn: (abonoId: string) => post(`/abonos/${abonoId}/cancelar`), onSuccess: () => qc.invalidateQueries({ queryKey: ['cartao'] }) });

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
          <div className={`mb-6 grid gap-4 sm:grid-cols-4 ${data.bancoDeHoras ? "xl:grid-cols-8" : "xl:grid-cols-7"}`}>
            {[
              ['Previsto', fmt.minutos(data.totais.previstoMin)],
              ['Trabalhado', fmt.minutos(data.totais.trabalhadoMin)],
              ['Abonado', fmt.minutos(data.totais.abonadoMin)],
              ['Extras', fmt.minutos(data.totais.extrasMin)],
              ['Débito', fmt.minutos(data.totais.debitoMin)],
              ['Faltas', data.totais.faltasJustificadas ? `${data.totais.faltas} (+${data.totais.faltasJustificadas} just.)` : String(data.totais.faltas)],
              ['Inconsistências', String(data.totais.inconsistencias)],
              ...(data.bancoDeHoras ? [['Banco no período', fmt.minutos(data.totais.bancoCreditoMin - data.totais.bancoDebitoMin)]] : []),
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
                    {data.bancoDeHoras && <th className="px-3 py-2 font-medium">Banco</th>}
                    <th className="px-3 py-2 font-medium">Situação</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {data.dias.map((d) => {
                    const s = d.afastamento && d.apuracao.situacao === 'AFASTADO' ? { rotulo: ROTULO_AFASTAMENTO[d.afastamento.tipo] ?? 'Afastado', cor: 'azul' as const } : SITUACAO[d.apuracao.situacao];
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
                          {d.abonos.map((a) => (
                            <div key={a.id} className="mt-1 flex items-center gap-1 text-xs text-genck-700" title={a.observacao ?? ''}>
                              <FileCheck size={12} /> {a.justificativa}
                              {a.inicio && ` ${a.inicio}–${a.fim}`}
                              {!a.abona && <span className="text-texto-suave">(sem abono)</span>}
                              <button
                                onClick={() => cancelarAbono.mutate(a.id)}
                                className="ml-1 rounded-full p-0.5 text-texto-suave hover:bg-red-50 hover:text-red-600 print:hidden"
                                title="Cancelar justificativa"
                                aria-label={`Cancelar ${a.justificativa}`}
                              >
                                <X size={12} />
                              </button>
                            </div>
                          ))}
                        </td>
                        <td className="px-3 py-2 tabular-nums">{fmt.minutos(d.apuracao.previstoMin)}</td>
                        <td className="px-3 py-2 tabular-nums">{fmt.minutos(d.apuracao.trabalhadoMin)}</td>
                        <td className="px-3 py-2 tabular-nums text-emerald-700">{d.apuracao.extrasMin ? fmt.minutos(d.apuracao.extrasMin) : ''}</td>
                        <td className="px-3 py-2 tabular-nums text-red-700">{d.apuracao.debitoMin ? fmt.minutos(d.apuracao.debitoMin) : ''}</td>
                        {data.bancoDeHoras && <td className="px-3 py-2 tabular-nums">{d.banco ? <MovBanco m={d.banco} /> : ''}</td>}
                        <td className="px-3 py-2"><Selo cor={s.cor}>{s.rotulo}</Selo></td>
                        <td className="whitespace-nowrap px-3 py-2 print:hidden">
                          <button onClick={() => setAjuste({ tipo: 'INCLUSAO', data: d.data })} className="rounded-full p-1 text-texto-suave hover:bg-genck-50 hover:text-genck-600" title="Incluir marcação" aria-label="Incluir marcação">
                            <Plus size={16} />
                          </button>
                          <button onClick={() => setJustificar(d.data)} className="rounded-full p-1 text-texto-suave hover:bg-genck-50 hover:text-genck-600" title="Justificar ou abonar" aria-label="Justificar ou abonar">
                            <FileCheck size={16} />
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

      <Modal aberto={!!justificar} titulo={`Justificar ${justificar ? fmt.data(justificar) : ''}`} onFechar={() => setJustificar(null)}>
        <form onSubmit={(e) => (e.preventDefault(), lancar.mutate())} className="space-y-4">
          <Selecao rotulo="Justificativa" value={abono.justificativaId || ativas[0]?.id || ''} onChange={(e) => setAbono({ ...abono, justificativaId: e.target.value })}>
            {ativas.map((j) => (
              <option key={j.id} value={j.id}>
                {j.nome}
                {j.abona ? '' : ' (não abona)'}
              </option>
            ))}
          </Selecao>
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" checked={abono.diaInteiro} onChange={() => setAbono({ ...abono, diaInteiro: true })} /> Dia inteiro
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" checked={!abono.diaInteiro} onChange={() => setAbono({ ...abono, diaInteiro: false, dataFim: '' })} /> Só um período do dia
            </label>
          </div>
          {abono.diaInteiro ? (
            <Campo rotulo="Até (opcional, para vários dias)" type="date" min={justificar ?? undefined} value={abono.dataFim} onChange={(e) => setAbono({ ...abono, dataFim: e.target.value })} />
          ) : (
            <div className="grid grid-cols-2 gap-4">
              <Campo rotulo="Das" type="time" required value={abono.inicio} onChange={(e) => setAbono({ ...abono, inicio: e.target.value })} />
              <Campo rotulo="Até" type="time" required value={abono.fim} onChange={(e) => setAbono({ ...abono, fim: e.target.value })} />
            </div>
          )}
          <Campo rotulo="Observação (opcional)" maxLength={300} value={abono.observacao} onChange={(e) => setAbono({ ...abono, observacao: e.target.value })} placeholder="Ex.: CID não informado, atestado de 2 dias" />
          <p className="text-xs text-texto-suave">Evite registrar diagnóstico ou CID na observação: é dado de saúde (dado sensível pela LGPD).</p>
          {lancar.error && <p className="text-sm text-red-600">{(lancar.error as Error).message}</p>}
          <div className="flex justify-end gap-2">
            <Botao type="button" variante="secundario" onClick={() => setJustificar(null)}>
              Cancelar
            </Botao>
            <Botao type="submit" disabled={lancar.isPending || !ativas.length}>
              Lançar
            </Botao>
          </div>
        </form>
      </Modal>
    </>
  );
}

function MovBanco({ m }: { m: { creditoMin: number; debitoMin: number } }) {
  const v = m.creditoMin - m.debitoMin;
  if (!m.creditoMin && !m.debitoMin) return null;
  return <span className={v < 0 ? 'text-red-700' : 'text-emerald-700'}>{v > 0 ? '+' : ''}{fmt.minutos(v)}</span>;
}
