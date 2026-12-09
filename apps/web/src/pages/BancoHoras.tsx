import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Scale } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api, fmt, patch, post } from '../api';
import { useAuth } from '../auth';
import { Botao, Campo, Cartao, Modal, Selecao, Selo, Titulo, Vazio } from '../components/ui';
import { Colaborador } from './tipos';

interface Regra {
  id: string;
  nome: string;
  validadeMeses: number;
  extrasParaBanco: boolean;
  debitosDoBanco: boolean;
  faltasDoBanco: boolean;
  multiplicadorDescanso: string | number;
  ativo: boolean;
  _count: { colaboradores: number };
}
interface ItemSaldo {
  id: string;
  nome: string;
  matricula: string | null;
  regra?: string;
  saldoMin?: number;
  vencidoMin?: number;
  vencendo30DiasMin?: number;
  diasPendentes?: number;
}
export interface SaldoBanco {
  possuiBanco: boolean;
  regra?: { nome: string; validadeMeses: number };
  inicio?: string;
  referencia?: string;
  saldoMin?: number;
  vencidoMin?: number;
  vencendo30DiasMin?: number;
  diasPendentes?: number;
  lotes?: Array<{ origem: string; restanteMin: number; venceEm: string }>;
}
interface Lancamento {
  id: string;
  data: string;
  tipo: 'SALDO_INICIAL' | 'AJUSTE' | 'PAGAMENTO';
  minutos: number;
  motivo: string;
  criadoEm: string;
  canceladoEm: string | null;
  autor: { nome: string };
  canceladoPor: { nome: string } | null;
}

const TIPOS = { SALDO_INICIAL: 'Saldo inicial', AJUSTE: 'Ajuste', PAGAMENTO: 'Pagamento em folha' };

/** "10:30" -> 630. Aceita também só horas ("8"). */
function paraMinutos(texto: string) {
  const m = /^(\d{1,4})(?::([0-5]\d))?$/.exec(texto.trim());
  return m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : NaN;
}

const corSaldo = (v = 0) => (v < 0 ? 'text-red-700' : v > 0 ? 'text-emerald-700' : '');

export function BancoHoras() {
  const { sessao } = useAuth();
  const admin = sessao?.usuario.perfil === 'ADMIN';
  const [pagina, setPagina] = useState(1);
  const [aberto, setAberto] = useState<ItemSaldo | null>(null);
  const saldos = useQuery({ queryKey: ['banco-saldos', pagina], queryFn: () => api<{ total: number; porPagina: number; itens: ItemSaldo[] }>(`/banco-horas/saldos?pagina=${pagina}`) });
  const paginas = saldos.data ? Math.max(Math.ceil(saldos.data.total / saldos.data.porPagina), 1) : 1;

  return (
    <>
      <Titulo titulo="Banco de horas" subtitulo="Saldo de cada colaborador, com horas a vencer, horas vencidas e lançamentos manuais." />
      <Cartao className="mb-6 p-0">
        {!saldos.data?.itens.length ? (
          <Vazio>{saldos.isLoading ? 'Calculando saldos…' : 'Nenhum colaborador no banco de horas. Crie uma regra e vincule os colaboradores abaixo.'}</Vazio>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-borda text-left text-xs text-texto-suave">
                <tr>
                  <th className="px-5 py-3 font-medium">Colaborador</th>
                  <th className="px-3 py-3 font-medium">Regra</th>
                  <th className="px-3 py-3 font-medium">Saldo</th>
                  <th className="px-3 py-3 font-medium">Vence em 30 dias</th>
                  <th className="px-3 py-3 font-medium">Vencido (pagar)</th>
                  <th className="px-3 py-3 font-medium">Pendências</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {saldos.data.itens.map((i) => (
                  <tr key={i.id}>
                    <td className="px-5 py-3 font-medium">{i.nome}</td>
                    <td className="px-3 py-3">{i.regra}</td>
                    <td className={`px-3 py-3 font-semibold tabular-nums ${corSaldo(i.saldoMin)}`}>{fmt.minutos(i.saldoMin ?? 0)}</td>
                    <td className="px-3 py-3 tabular-nums">{i.vencendo30DiasMin ? <Selo cor="amarelo">{fmt.minutos(i.vencendo30DiasMin)}</Selo> : '—'}</td>
                    <td className="px-3 py-3 tabular-nums">{i.vencidoMin ? <Selo cor="vermelho">{fmt.minutos(i.vencidoMin)}</Selo> : '—'}</td>
                    <td className="px-3 py-3">{i.diasPendentes ? <Selo cor="amarelo">{i.diasPendentes} dia(s) inconsistente(s)</Selo> : '—'}</td>
                    <td className="px-3 text-right">
                      <Botao variante="fantasma" onClick={() => setAberto(i)}>
                        Detalhes
                      </Botao>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {paginas > 1 && (
          <div className="flex items-center justify-end gap-2 border-t border-borda px-5 py-2 text-sm">
            <Botao variante="fantasma" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>Anterior</Botao>
            <span>{pagina} de {paginas}</span>
            <Botao variante="fantasma" disabled={pagina >= paginas} onClick={() => setPagina(pagina + 1)}>Próxima</Botao>
          </div>
        )}
      </Cartao>
      <p className="-mt-4 mb-6 text-xs text-texto-suave">
        Créditos são usados do mais antigo para o mais novo. O que não for compensado dentro da validade vence e deve ser pago como hora extra. Dias com marcação
        inconsistente só entram no banco depois de corrigidos.
      </p>

      <div className="grid gap-6 xl:grid-cols-2">
        <Regras admin={admin} />
        {admin && <Vinculos />}
      </div>

      {aberto && <Detalhe item={aberto} onFechar={() => setAberto(null)} />}
    </>
  );
}

function Regras({ admin }: { admin: boolean }) {
  const qc = useQueryClient();
  const { data = [] } = useQuery({ queryKey: ['banco-regras'], queryFn: () => api<Regra[]>('/banco-horas/regras') });
  const [novo, setNovo] = useState(false);
  const [f, setF] = useState({ nome: '', validadeMeses: 6, extrasParaBanco: true, debitosDoBanco: true, faltasDoBanco: false, multiplicadorDescanso: 1 });
  const atualizar = () => qc.invalidateQueries({ queryKey: ['banco-regras'] });
  const criar = useMutation({ mutationFn: () => post('/banco-horas/regras', f), onSuccess: () => (setNovo(false), atualizar()) });
  const alternar = useMutation({ mutationFn: (r: Regra) => patch(`/banco-horas/regras/${r.id}`, { ativo: !r.ativo }), onSuccess: atualizar });
  const enviar = (e: FormEvent) => (e.preventDefault(), criar.mutate());
  const marcar = (k: 'extrasParaBanco' | 'debitosDoBanco' | 'faltasDoBanco', rotulo: string) => (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} /> {rotulo}
    </label>
  );

  return (
    <Cartao>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-semibold">Regras</h2>
        {admin && (
          <Botao onClick={() => setNovo(true)}>
            <Plus size={16} /> Nova regra
          </Botao>
        )}
      </div>
      {!data.length ? (
        <Vazio>Nenhuma regra cadastrada.</Vazio>
      ) : (
        <ul className="divide-y divide-borda text-sm">
          {data.map((r) => (
            <li key={r.id} className="flex items-start justify-between gap-3 py-3">
              <div>
                <div className="font-medium">
                  {r.nome} {!r.ativo && <Selo>Inativa</Selo>}
                </div>
                <div className="text-xs text-texto-suave">
                  Validade de {r.validadeMeses} {r.validadeMeses === 1 ? 'mês' : 'meses'} · extras {r.extrasParaBanco ? 'vão para o banco' : 'pagas na folha'} · atrasos{' '}
                  {r.debitosDoBanco ? 'descontam do banco' : 'descontam na folha'} · faltas {r.faltasDoBanco ? 'descontam do banco' : 'descontam na folha'}
                  {Number(r.multiplicadorDescanso) !== 1 && ` · folga/feriado vale ${Number(r.multiplicadorDescanso)}x`} · {r._count.colaboradores} colaborador(es)
                </div>
              </div>
              {admin && (
                <Botao variante="fantasma" onClick={() => alternar.mutate(r)}>
                  {r.ativo ? 'Desativar' : 'Reativar'}
                </Botao>
              )}
            </li>
          ))}
        </ul>
      )}

      <Modal aberto={novo} titulo="Nova regra de banco de horas" onFechar={() => setNovo(false)}>
        <form onSubmit={enviar} className="space-y-4">
          <Campo rotulo="Nome" required value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} placeholder="Ex.: Acordo individual 6 meses" />
          <Campo
            rotulo="Validade das horas (meses)"
            type="number"
            min={1}
            max={12}
            required
            value={f.validadeMeses}
            onChange={(e) => setF({ ...f, validadeMeses: Number(e.target.value) })}
          />
          <p className="-mt-2 text-xs text-texto-suave">CLT, art. 59: até 6 meses no acordo individual escrito; até 12 meses com acordo ou convenção coletiva.</p>
          {marcar('extrasParaBanco', 'Horas extras vão para o banco')}
          {marcar('debitosDoBanco', 'Atrasos e saídas antecipadas descontam do banco')}
          {marcar('faltasDoBanco', 'Faltas de dia inteiro descontam do banco')}
          <Campo
            rotulo="Horas em folga ou feriado valem (multiplicador)"
            type="number"
            min={1}
            max={3}
            step={0.25}
            value={f.multiplicadorDescanso}
            onChange={(e) => setF({ ...f, multiplicadorDescanso: Number(e.target.value) })}
          />
          {criar.error && <p className="text-sm text-red-600">{(criar.error as Error).message}</p>}
          <div className="flex justify-end gap-2">
            <Botao type="button" variante="secundario" onClick={() => setNovo(false)}>Cancelar</Botao>
            <Botao type="submit" disabled={criar.isPending}>Salvar</Botao>
          </div>
        </form>
      </Modal>
    </Cartao>
  );
}

function Vinculos() {
  const qc = useQueryClient();
  const { data: colaboradores = [] } = useQuery({
    queryKey: ['colaboradores', ''],
    queryFn: () => api<Array<Colaborador & { regraBanco?: { id: string; nome: string } | null; bancoInicio?: string | null }>>('/colaboradores?busca='),
  });
  const { data: regras = [] } = useQuery({ queryKey: ['banco-regras'], queryFn: () => api<Regra[]>('/banco-horas/regras') });
  const [colaboradorId, setColaboradorId] = useState('');
  const [regraBancoId, setRegraBancoId] = useState('');
  const [inicio, setInicio] = useState('');
  const salvar = useMutation({
    mutationFn: () => patch(`/banco-horas/colaboradores/${colaboradorId}`, { regraBancoId: regraBancoId || null, bancoInicio: inicio || null }),
    onSuccess: () => {
      for (const k of ['colaboradores', 'banco-regras', 'banco-saldos']) qc.invalidateQueries({ queryKey: [k] });
    },
  });
  const escolher = (id: string) => {
    setColaboradorId(id);
    const c = colaboradores.find((x) => x.id === id);
    setRegraBancoId(c?.regraBanco?.id ?? '');
    setInicio(c?.bancoInicio?.slice(0, 10) ?? '');
  };

  return (
    <Cartao>
      <h2 className="mb-4 font-semibold">Colaboradores no banco</h2>
      <form onSubmit={(e) => (e.preventDefault(), salvar.mutate())} className="space-y-4">
        <Selecao rotulo="Colaborador" required value={colaboradorId} onChange={(e) => escolher(e.target.value)}>
          <option value="">Selecione…</option>
          {colaboradores.filter((c) => c.ativo).map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome} {c.regraBanco ? `(${c.regraBanco.nome})` : ''}
            </option>
          ))}
        </Selecao>
        <Selecao rotulo="Regra" value={regraBancoId} onChange={(e) => setRegraBancoId(e.target.value)}>
          <option value="">Fora do banco de horas</option>
          {regras.filter((r) => r.ativo).map((r) => (
            <option key={r.id} value={r.id}>{r.nome}</option>
          ))}
        </Selecao>
        <Campo rotulo="Início do banco (vazio = desde a admissão)" type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} disabled={!regraBancoId} />
        {salvar.error && <p className="text-sm text-red-600">{(salvar.error as Error).message}</p>}
        {salvar.isSuccess && <p className="text-sm text-emerald-700">Salvo.</p>}
        <div className="flex justify-end">
          <Botao type="submit" disabled={!colaboradorId || salvar.isPending}>Salvar</Botao>
        </div>
      </form>
    </Cartao>
  );
}

function Detalhe({ item, onFechar }: { item: ItemSaldo; onFechar(): void }) {
  const qc = useQueryClient();
  const saldo = useQuery({ queryKey: ['banco-saldo', item.id], queryFn: () => api<SaldoBanco>(`/banco-horas/${item.id}/saldo`) });
  const lanc = useQuery({ queryKey: ['banco-lancamentos', item.id], queryFn: () => api<Lancamento[]>(`/banco-horas/${item.id}/lancamentos`) });
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const [f, setF] = useState({ data: hoje, tipo: 'AJUSTE' as Lancamento['tipo'], sentido: 'credito', horas: '', motivo: '' });
  const atualizar = () => {
    for (const k of ['banco-saldo', 'banco-lancamentos', 'banco-saldos']) qc.invalidateQueries({ queryKey: [k] });
  };
  const lancar = useMutation({
    mutationFn: () => {
      const min = paraMinutos(f.horas);
      if (!min) throw new Error('Informe as horas no formato HH:mm');
      const debito = f.tipo === 'PAGAMENTO' || f.sentido === 'debito';
      return post(`/banco-horas/${item.id}/lancamentos`, { data: f.data, tipo: f.tipo, minutos: debito ? -min : min, motivo: f.motivo });
    },
    onSuccess: () => (setF({ ...f, horas: '', motivo: '' }), atualizar()),
  });
  const cancelar = useMutation({ mutationFn: (id: string) => post(`/banco-horas/lancamentos/${id}/cancelar`), onSuccess: atualizar });
  const s = saldo.data;

  return (
    <Modal aberto titulo={`Banco de horas: ${item.nome}`} onFechar={onFechar}>
      {!s ? (
        <Vazio>Calculando…</Vazio>
      ) : (
        <>
          <ResumoSaldo saldo={s} />
          {!!s.lotes?.length && (
            <div className="mt-4">
              <div className="mb-1 text-xs font-medium text-texto-suave">Créditos em aberto (usados do mais antigo para o mais novo)</div>
              <ul className="text-sm">
                {s.lotes.map((l) => (
                  <li key={l.origem} className="flex justify-between border-b border-borda py-1">
                    <span>Gerado em {fmt.data(l.origem)}</span>
                    <span className="tabular-nums">{fmt.minutos(l.restanteMin)} · vence em {fmt.data(l.venceEm)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      <form onSubmit={(e) => (e.preventDefault(), lancar.mutate())} className="mt-6 grid gap-3 rounded-genck border border-borda p-4 sm:grid-cols-2">
        <div className="font-medium sm:col-span-2">Novo lançamento</div>
        <Selecao rotulo="Tipo" value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as Lancamento['tipo'] })}>
          {Object.entries(TIPOS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Selecao>
        <Selecao rotulo="Sentido" value={f.tipo === 'PAGAMENTO' ? 'debito' : f.sentido} disabled={f.tipo === 'PAGAMENTO'} onChange={(e) => setF({ ...f, sentido: e.target.value })}>
          <option value="credito">Crédito (soma)</option>
          <option value="debito">Débito (subtrai)</option>
        </Selecao>
        <Campo rotulo="Data" type="date" required value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} />
        <Campo rotulo="Horas (HH:mm)" required value={f.horas} placeholder="Ex.: 10:30" onChange={(e) => setF({ ...f, horas: e.target.value })} />
        <Campo rotulo="Motivo" required minLength={5} maxLength={300} className="sm:col-span-2" value={f.motivo} onChange={(e) => setF({ ...f, motivo: e.target.value })} />
        {lancar.error && <p className="text-sm text-red-600 sm:col-span-2">{(lancar.error as Error).message}</p>}
        <div className="flex justify-end sm:col-span-2">
          <Botao type="submit" disabled={lancar.isPending}>Lançar</Botao>
        </div>
      </form>

      <div className="mt-6">
        <div className="mb-1 text-xs font-medium text-texto-suave">Lançamentos manuais</div>
        {!lanc.data?.length ? (
          <p className="text-sm text-texto-suave">Nenhum lançamento.</p>
        ) : (
          <ul className="divide-y divide-borda text-sm">
            {lanc.data.map((l) => (
              <li key={l.id} className={`flex items-start justify-between gap-3 py-2 ${l.canceladoEm ? 'opacity-60' : ''}`}>
                <div>
                  <div>
                    <span className="font-medium">{TIPOS[l.tipo]}</span> em {fmt.data(l.data)} ·{' '}
                    <span className={`tabular-nums ${corSaldo(l.minutos)}`}>{l.minutos > 0 ? '+' : ''}{fmt.minutos(l.minutos)}</span>
                  </div>
                  <div className="text-xs text-texto-suave">
                    {l.motivo} · por {l.autor.nome} em {fmt.dataHora(l.criadoEm)}
                    {l.canceladoEm && ` · cancelado por ${l.canceladoPor?.nome ?? '—'} em ${fmt.dataHora(l.canceladoEm)}`}
                  </div>
                </div>
                {!l.canceladoEm && (
                  <Botao variante="fantasma" disabled={cancelar.isPending} onClick={() => cancelar.mutate(l.id)}>
                    Cancelar
                  </Botao>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

export function ResumoSaldo({ saldo: s }: { saldo: SaldoBanco }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          ['Saldo', s.saldoMin ?? 0, corSaldo(s.saldoMin)],
          ['Vence em 30 dias', s.vencendo30DiasMin ?? 0, s.vencendo30DiasMin ? 'text-amber-700' : ''],
          ['Vencido (a pagar)', s.vencidoMin ?? 0, s.vencidoMin ? 'text-red-700' : ''],
        ].map(([r, v, c]) => (
          <div key={r as string} className="rounded-genck bg-fundo p-3">
            <div className="text-xs text-texto-suave">{r}</div>
            <div className={`font-display text-xl font-semibold tabular-nums ${c}`}>{fmt.minutos(v as number)}</div>
          </div>
        ))}
      </div>
      <p className="mt-2 flex items-center gap-1 text-xs text-texto-suave">
        <Scale size={12} /> Regra: {s.regra?.nome} · apurado desde {s.inicio && fmt.data(s.inicio)} até {s.referencia && fmt.data(s.referencia)}
        {!!s.diasPendentes && ` · ${s.diasPendentes} dia(s) com marcação inconsistente ainda fora do saldo`}
      </p>
    </>
  );
}
