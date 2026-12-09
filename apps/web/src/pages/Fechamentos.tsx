import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Lock, Printer, ShieldCheck } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, DIAS, fmt, post } from '../api';
import { useAuth } from '../auth';
import { Logo } from '../components/Logo';
import { Botao, Campo, Cartao, Modal, Selecao, Selo, Titulo, Vazio } from '../components/ui';
import { ROTULO_AFASTAMENTO } from './Afastamentos';
import { SITUACAO } from './CartaoPonto';
import { Empresa } from './tipos';

type StatusEspelho = 'PENDENTE' | 'ASSINADO' | 'CONTESTADO';
const STATUS: Record<StatusEspelho, { rotulo: string; cor: 'amarelo' | 'verde' | 'vermelho' }> = {
  PENDENTE: { rotulo: 'Aguardando assinatura', cor: 'amarelo' },
  ASSINADO: { rotulo: 'Assinado', cor: 'verde' },
  CONTESTADO: { rotulo: 'Contestado', cor: 'vermelho' },
};

interface Fechamento {
  id: string;
  inicio: string;
  fim: string;
  fechadoEm: string;
  reabertoEm: string | null;
  motivoReabertura: string | null;
  empresa: { razaoSocial: string };
  fechadoPor: { nome: string };
  reabertoPor: { nome: string } | null;
  espelhos: { pendentes: number; assinados: number; contestados: number };
}
interface DadosEspelho {
  empresa: { razaoSocial: string; cnpj: string };
  colaborador: { nome: string; cpf: string; matricula?: string | null; horario: string | null };
  periodo: { inicio: string; fim: string };
  dias: Array<{
    data: string;
    diaSemana: number;
    feriado: string | null;
    afastamento: string | null;
    marcacoes: Array<{ hora: string; tipo: string; desconsiderada: boolean }>;
    abonos: Array<{ justificativa: string }>;
    apuracao: { situacao: string; previstoMin: number; trabalhadoMin: number; extrasMin: number; debitoMin: number };
    banco: { creditoMin: number; debitoMin: number } | null;
  }>;
  totais: { previstoMin: number; trabalhadoMin: number; abonadoMin: number; extrasMin: number; debitoMin: number; noturnoReduzidoMin: number; faltas: number; bancoCreditoMin: number; bancoDebitoMin: number };
  bancoDeHoras: { regra: string; saldoMin: number; vencidoMin: number } | null;
}
interface Espelho {
  id: string;
  status: StatusEspelho;
  criadoEm: string;
  respondidoEm: string | null;
  contestacao: string | null;
  hash: string;
  integro: boolean;
  substituido: boolean;
  dados: DadosEspelho;
}

const mesAnterior = () => {
  const d = new Date();
  d.setMonth(d.getMonth() - 1);
  return d.toISOString().slice(0, 7);
};
const limitesDoMes = (mes: string) => {
  const [a, m] = mes.split('-').map(Number);
  return { inicio: `${mes}-01`, fim: new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10) };
};

/** Gestão: fechar mês, acompanhar assinaturas e reabrir. */
export function Fechamentos() {
  const { sessao } = useAuth();
  const admin = sessao?.usuario.perfil === 'ADMIN';
  const qc = useQueryClient();
  const { data: empresas = [] } = useQuery({ queryKey: ['empresas'], queryFn: () => api<Empresa[]>('/empresas') });
  const lista = useQuery({ queryKey: ['fechamentos'], queryFn: () => api<Fechamento[]>('/fechamentos') });
  const [novo, setNovo] = useState(false);
  // O aviso de contestação abre direto o fechamento (/fechamentos/:id).
  const { id: doLink } = useParams();
  const [aberto, setAberto] = useState<string | null>(doLink && /^[0-9a-f-]{36}$/.test(doLink) ? doLink : null);

  return (
    <>
      <Titulo
        titulo="Fechamento do período"
        subtitulo="Fechar congela o espelho de ponto de cada colaborador, bloqueia ajustes nas datas fechadas e pede a assinatura de cada um."
        acoes={
          <Botao onClick={() => setNovo(true)}>
            <Lock size={16} /> Fechar período
          </Botao>
        }
      />
      <Cartao className="p-0">
        {!lista.data?.length ? (
          <Vazio>{lista.isLoading ? 'Carregando…' : 'Nenhum período fechado ainda.'}</Vazio>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-borda text-left text-xs text-texto-suave">
                <tr>
                  <th className="px-5 py-3 font-medium">Período</th>
                  <th className="px-3 py-3 font-medium">Empresa</th>
                  <th className="px-3 py-3 font-medium">Assinaturas</th>
                  <th className="px-3 py-3 font-medium">Fechado por</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {lista.data.map((f) => (
                  <tr key={f.id} className={f.reabertoEm ? 'opacity-60' : ''}>
                    <td className="px-5 py-3 font-medium tabular-nums">
                      {fmt.data(f.inicio)} a {fmt.data(f.fim)} {f.reabertoEm && <Selo>Reaberto</Selo>}
                    </td>
                    <td className="px-3 py-3">{f.empresa.razaoSocial}</td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">
                        <Selo cor="verde">{f.espelhos.assinados} assinados</Selo>
                        {!!f.espelhos.pendentes && <Selo cor="amarelo">{f.espelhos.pendentes} aguardando</Selo>}
                        {!!f.espelhos.contestados && <Selo cor="vermelho">{f.espelhos.contestados} contestados</Selo>}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-xs text-texto-suave">
                      {f.fechadoPor.nome} em {fmt.dataHora(f.fechadoEm)}
                      {f.reabertoEm && <div>Reaberto por {f.reabertoPor?.nome} em {fmt.dataHora(f.reabertoEm)}: "{f.motivoReabertura}"</div>}
                    </td>
                    <td className="px-3 text-right">
                      <Botao variante="fantasma" onClick={() => setAberto(f.id)}>Detalhes</Botao>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Cartao>
      {novo && <NovoFechamento empresas={empresas} onFechar={() => setNovo(false)} onFeito={() => qc.invalidateQueries({ queryKey: ['fechamentos'] })} />}
      {aberto && <DetalheFechamento id={aberto} admin={admin} onFechar={() => setAberto(null)} />}
    </>
  );
}

function NovoFechamento({ empresas, onFechar, onFeito }: { empresas: Empresa[]; onFechar(): void; onFeito(): void }) {
  const [empresaId, setEmpresaId] = useState(empresas[0]?.id ?? '');
  const [mes, setMes] = useState(mesAnterior());
  const p = limitesDoMes(mes);
  const filtro = new URLSearchParams({ empresaId, ...p }).toString();
  const previa = useQuery({
    queryKey: ['fechamento-previa', filtro],
    queryFn: () => api<{ colaboradores: Array<{ id: string; nome: string; inconsistencias: number; faltas: number; solicitacoesPendentes: number }> }>(`/fechamentos/previa?${filtro}`),
    enabled: !!empresaId,
    retry: false,
  });
  const fechar = useMutation({ mutationFn: () => post('/fechamentos', { empresaId, ...p }), onSuccess: () => (onFeito(), onFechar()) });
  const atencao = previa.data?.colaboradores.filter((c) => c.inconsistencias || c.solicitacoesPendentes) ?? [];

  return (
    <Modal aberto titulo="Fechar período" onFechar={onFechar}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Selecao rotulo="Empresa" value={empresaId} onChange={(e) => setEmpresaId(e.target.value)}>
          {empresas.map((e) => (
            <option key={e.id} value={e.id}>{e.razaoSocial}</option>
          ))}
        </Selecao>
        <Campo rotulo="Mês" type="month" value={mes} onChange={(e) => setMes(e.target.value)} />
      </div>
      <div className="mt-4 text-sm">
        {previa.isLoading ? (
          <p className="text-texto-suave">Conferindo o período…</p>
        ) : previa.error ? (
          <p className="text-red-600">{(previa.error as Error).message}</p>
        ) : previa.data ? (
          <>
            <p>
              <strong>{previa.data.colaboradores.length}</strong> colaborador(es) de {fmt.data(p.inicio)} a {fmt.data(p.fim)}.
            </p>
            {atencao.length ? (
              <div className="mt-3 rounded-genck bg-amber-50 p-3 text-amber-800">
                <div className="font-medium">Antes de fechar, confira:</div>
                <ul className="mt-1 list-disc pl-5">
                  {atencao.map((c) => (
                    <li key={c.id}>
                      {c.nome}: {c.inconsistencias ? `${c.inconsistencias} dia(s) com marcação inconsistente` : ''}
                      {c.inconsistencias && c.solicitacoesPendentes ? ' e ' : ''}
                      {c.solicitacoesPendentes ? `${c.solicitacoesPendentes} solicitação(ões) aguardando resposta` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="mt-2 flex items-center gap-1 text-emerald-700"><CheckCircle2 size={16} /> Nada pendente.</p>
            )}
          </>
        ) : null}
      </div>
      <p className="mt-4 text-xs text-texto-suave">Depois de fechado, ajustes, justificativas, afastamentos e lançamentos de banco nessas datas ficam bloqueados. Só o administrador reabre, informando o motivo.</p>
      {fechar.error && <p className="mt-2 text-sm text-red-600">{(fechar.error as Error).message}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <Botao variante="secundario" onClick={onFechar}>Cancelar</Botao>
        <Botao disabled={!previa.data || fechar.isPending} onClick={() => fechar.mutate()}>
          {fechar.isPending ? 'Fechando…' : 'Fechar período'}
        </Botao>
      </div>
    </Modal>
  );
}

function DetalheFechamento({ id, admin, onFechar }: { id: string; admin: boolean; onFechar(): void }) {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['fechamento', id],
    queryFn: () =>
      api<{
        id: string;
        inicio: string;
        fim: string;
        reabertoEm: string | null;
        empresa: { razaoSocial: string };
        espelhos: Array<{ id: string; status: StatusEspelho; respondidoEm: string | null; contestacao: string | null; colaborador: { nome: string } }>;
      }>(`/fechamentos/${id}`),
  });
  const [ver, setVer] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const reabrir = useMutation({
    mutationFn: () => post(`/fechamentos/${id}/reabrir`, { motivo }),
    onSuccess: () => {
      for (const k of ['fechamentos', 'fechamento']) qc.invalidateQueries({ queryKey: [k] });
    },
  });
  const espelho = useQuery({ queryKey: ['espelho', ver], queryFn: () => api<Espelho>(`/fechamentos/espelhos/${ver}`), enabled: !!ver });

  if (ver && espelho.data) {
    return (
      <Modal aberto titulo="Espelho de ponto" onFechar={() => setVer(null)}>
        <VisaoEspelho e={espelho.data} />
        <div className="mt-4 flex justify-end print:hidden">
          <Botao variante="secundario" onClick={() => setVer(null)}>Voltar</Botao>
        </div>
      </Modal>
    );
  }
  return (
    <Modal aberto titulo={data ? `${data.empresa.razaoSocial} · ${fmt.data(data.inicio)} a ${fmt.data(data.fim)}` : 'Fechamento'} onFechar={onFechar}>
      {!data ? (
        <Vazio>Carregando…</Vazio>
      ) : (
        <>
          <ul className="divide-y divide-borda text-sm">
            {data.espelhos.map((e) => (
              <li key={e.id} className="flex items-start justify-between gap-3 py-2">
                <div>
                  <div className="font-medium">{e.colaborador.nome}</div>
                  {e.respondidoEm && <div className="text-xs text-texto-suave">em {fmt.dataHora(e.respondidoEm)}</div>}
                  {e.contestacao && <div className="text-xs text-red-700">"{e.contestacao}"</div>}
                </div>
                <div className="flex items-center gap-2">
                  <Selo cor={STATUS[e.status].cor}>{STATUS[e.status].rotulo}</Selo>
                  <Botao variante="fantasma" onClick={() => setVer(e.id)}>Ver</Botao>
                </div>
              </li>
            ))}
          </ul>
          {admin && !data.reabertoEm && (
            <form onSubmit={(e: FormEvent) => (e.preventDefault(), reabrir.mutate())} className="mt-6 rounded-genck border border-borda p-4">
              <div className="mb-2 text-sm font-medium">Reabrir o período</div>
              <p className="mb-3 text-xs text-texto-suave">Use para corrigir algo contestado. Os espelhos atuais ficam guardados como histórico e, ao fechar de novo, cada colaborador assina a versão nova.</p>
              <Campo rotulo="Motivo" required minLength={5} maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
              {reabrir.error && <p className="mt-2 text-sm text-red-600">{(reabrir.error as Error).message}</p>}
              <div className="mt-3 flex justify-end">
                <Botao type="submit" variante="secundario" disabled={reabrir.isPending}>Reabrir</Botao>
              </div>
            </form>
          )}
        </>
      )}
    </Modal>
  );
}

/** Espelho congelado, pronto para conferir e imprimir. */
export function VisaoEspelho({ e }: { e: Espelho }) {
  const d = e.dados;
  return (
    <div className="text-sm">
      <div className="hidden print:block"><Logo /></div>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-borda pb-3">
        <div>
          <div className="font-semibold">{d.colaborador.nome}</div>
          <div className="text-xs text-texto-suave">
            CPF {fmt.cpf(d.colaborador.cpf)} · {d.empresa.razaoSocial} (CNPJ {fmt.cnpj(d.empresa.cnpj)}) · Horário: {d.colaborador.horario ?? 'não definido'}
          </div>
          <div className="text-xs text-texto-suave">Período: {fmt.data(d.periodo.inicio)} a {fmt.data(d.periodo.fim)}</div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Selo cor={STATUS[e.status].cor}>{STATUS[e.status].rotulo}</Selo>
          {e.substituido && <Selo>Substituído por um fechamento novo</Selo>}
          <Botao variante="fantasma" className="print:hidden" onClick={() => window.print()}><Printer size={14} /> Imprimir</Botao>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="mt-2 w-full text-xs">
          <thead className="text-left text-texto-suave">
            <tr>
              <th className="py-1 pr-2 font-medium">Dia</th>
              <th className="px-2 py-1 font-medium">Marcações</th>
              <th className="px-2 py-1 font-medium">Trab.</th>
              <th className="px-2 py-1 font-medium">Extras</th>
              <th className="px-2 py-1 font-medium">Débito</th>
              <th className="px-2 py-1 font-medium">Situação</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borda tabular-nums">
            {d.dias.map((x) => (
              <tr key={x.data}>
                <td className="whitespace-nowrap py-1 pr-2">{fmt.data(x.data).slice(0, 5)} {DIAS[x.diaSemana]}</td>
                <td className="px-2 py-1">
                  {x.marcacoes.filter((m) => !m.desconsiderada).map((m) => `${m.hora}${m.tipo === 'INCLUIDA' ? '*' : ''}`).join('  ')}
                </td>
                <td className="px-2 py-1">{x.apuracao.trabalhadoMin ? fmt.minutos(x.apuracao.trabalhadoMin) : ''}</td>
                <td className="px-2 py-1 text-emerald-700">{x.apuracao.extrasMin ? fmt.minutos(x.apuracao.extrasMin) : ''}</td>
                <td className="px-2 py-1 text-red-700">{x.apuracao.debitoMin ? fmt.minutos(x.apuracao.debitoMin) : ''}</td>
                <td className="px-2 py-1">
                  {[x.feriado, x.afastamento ? ROTULO_AFASTAMENTO[x.afastamento] : null, ...x.abonos.map((a) => a.justificativa), ['NORMAL', 'AFASTADO'].includes(x.apuracao.situacao) ? null : SITUACAO[x.apuracao.situacao]?.rotulo]
                    .filter(Boolean)
                    .filter((v, i, a) => a.indexOf(v) === i)
                    .join(' · ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-4">
        {[
          ['Previsto', fmt.minutos(d.totais.previstoMin)],
          ['Trabalhado', fmt.minutos(d.totais.trabalhadoMin)],
          ['Extras', fmt.minutos(d.totais.extrasMin)],
          ['Débito', fmt.minutos(d.totais.debitoMin)],
          ['Abonado', fmt.minutos(d.totais.abonadoMin)],
          ['Noturno', fmt.minutos(d.totais.noturnoReduzidoMin)],
          ['Faltas', String(d.totais.faltas)],
          ...(d.bancoDeHoras ? [['Banco de horas (saldo no fim)', fmt.minutos(d.bancoDeHoras.saldoMin)]] : []),
        ].map(([r, v]) => (
          <div key={r} className="rounded-genck bg-fundo px-3 py-2">
            <div className="text-[11px] text-texto-suave">{r}</div>
            <div className="font-semibold tabular-nums">{v}</div>
          </div>
        ))}
      </div>
      <p className="mt-3 flex items-start gap-1 break-all text-[11px] text-texto-suave">
        <ShieldCheck size={12} className="mt-0.5 shrink-0" />
        <span>
          * marcação incluída por ajuste. Código de integridade (SHA-256): {e.hash} · {e.integro ? 'conteúdo íntegro' : 'ATENÇÃO: conteúdo não confere'}
          {e.status === 'ASSINADO' && e.respondidoEm && ` · assinado eletronicamente em ${fmt.dataHora(e.respondidoEm)}`}
          {e.contestacao && ` · contestado: "${e.contestacao}"`}
        </span>
      </p>
    </div>
  );
}

/** Colaborador: conferir, assinar ou contestar. */
export function MeusEspelhos() {
  const qc = useQueryClient();
  const lista = useQuery({
    queryKey: ['meus-espelhos'],
    queryFn: () => api<Array<{ id: string; status: StatusEspelho; criadoEm: string; fechamento: { inicio: string; fim: string; reabertoEm: string | null } }>>('/fechamentos/meus-espelhos'),
  });
  const [aberto, setAberto] = useState<string | null>(null);
  const espelho = useQuery({ queryKey: ['meu-espelho', aberto], queryFn: () => api<Espelho>(`/fechamentos/meus-espelhos/${aberto}`), enabled: !!aberto });
  const [acao, setAcao] = useState<'assinar' | 'contestar' | null>(null);
  const [texto, setTexto] = useState('');
  const responder = useMutation({
    mutationFn: () => post(`/fechamentos/meus-espelhos/${aberto}/${acao}`, acao === 'assinar' ? { senha: texto } : { motivo: texto }),
    onSuccess: () => {
      setAcao(null);
      setTexto('');
      for (const k of ['meus-espelhos', 'meu-espelho']) qc.invalidateQueries({ queryKey: [k] });
    },
  });
  const e = espelho.data;
  const podeResponder = e && e.status === 'PENDENTE' && !e.substituido;

  return (
    <>
      <Titulo titulo="Meus espelhos de ponto" subtitulo="Ao fechar o mês, a empresa envia seu espelho. Confira e assine, ou conteste se algo estiver errado." />
      <Cartao className="p-0">
        {!lista.data?.length ? (
          <Vazio>{lista.isLoading ? 'Carregando…' : 'Nenhum espelho disponível ainda.'}</Vazio>
        ) : (
          <ul className="divide-y divide-borda">
            {lista.data.map((x) => (
              <li key={x.id} className={`flex items-center justify-between gap-3 px-5 py-3 text-sm ${x.fechamento.reabertoEm ? 'opacity-60' : ''}`}>
                <div>
                  <div className="font-medium tabular-nums">{fmt.data(x.fechamento.inicio)} a {fmt.data(x.fechamento.fim)}</div>
                  {x.fechamento.reabertoEm && <div className="text-xs text-texto-suave">Período reaberto para correção</div>}
                </div>
                <div className="flex items-center gap-2">
                  <Selo cor={STATUS[x.status].cor}>{STATUS[x.status].rotulo}</Selo>
                  <Botao variante={x.status === 'PENDENTE' && !x.fechamento.reabertoEm ? 'primario' : 'fantasma'} onClick={() => setAberto(x.id)}>
                    {x.status === 'PENDENTE' && !x.fechamento.reabertoEm ? 'Conferir e assinar' : 'Ver'}
                  </Botao>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Cartao>

      <Modal aberto={!!aberto} titulo="Espelho de ponto" onFechar={() => (setAberto(null), setAcao(null))}>
        {!e ? (
          <Vazio>Carregando…</Vazio>
        ) : (
          <>
            <VisaoEspelho e={e} />
            {podeResponder && !acao && (
              <div className="mt-4 flex justify-end gap-2 print:hidden">
                <Botao variante="secundario" onClick={() => setAcao('contestar')}>Contestar</Botao>
                <Botao onClick={() => setAcao('assinar')}>Assinar</Botao>
              </div>
            )}
            {acao && (
              <form onSubmit={(ev) => (ev.preventDefault(), responder.mutate())} className="mt-4 space-y-3 rounded-genck border border-borda p-4 print:hidden">
                {acao === 'assinar' ? (
                  <>
                    <p className="text-sm">Para assinar, confirme sua senha. Ficam registrados a data, o horário, o endereço de rede e o código de integridade deste espelho.</p>
                    <Campo rotulo="Sua senha" type="password" autoComplete="current-password" required value={texto} onChange={(ev) => setTexto(ev.target.value)} />
                  </>
                ) : (
                  <Campo rotulo="O que está errado?" required minLength={5} maxLength={300} value={texto} onChange={(ev) => setTexto(ev.target.value)} />
                )}
                {responder.error && <p className="text-sm text-red-600">{(responder.error as Error).message}</p>}
                <div className="flex justify-end gap-2">
                  <Botao type="button" variante="secundario" onClick={() => (setAcao(null), setTexto(''))}>Voltar</Botao>
                  <Botao type="submit" disabled={responder.isPending}>{acao === 'assinar' ? 'Assinar espelho' : 'Enviar contestação'}</Botao>
                </div>
              </form>
            )}
          </>
        )}
      </Modal>
    </>
  );
}
