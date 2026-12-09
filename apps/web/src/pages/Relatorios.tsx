import { useQuery } from '@tanstack/react-query';
import { Download, FileText, Printer, Table } from 'lucide-react';
import { useState } from 'react';
import { api, DIAS, fmt } from '../api';
import { Logo } from '../components/Logo';
import { Botao, Campo, Cartao, Selecao, Titulo, Vazio } from '../components/ui';
import { ROTULO_AFASTAMENTO } from './Afastamentos';
import { CartaoResp, SITUACAO } from './CartaoPonto';
import { Colaborador, Empresa } from './tipos';

interface LinhaResumo {
  colaborador: { id: string; nome: string; cpf: string; matricula?: string | null; horario: string | null };
  empresa: string;
  totais: CartaoResp['totais'];
}

function mesAnterior() {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const d = new Date(`${hoje.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  const ini = d.toISOString().slice(0, 10);
  const fim = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  return { inicio: ini, fim };
}

/** Célula de CSV segura: escapa aspas e neutraliza fórmulas (=, +, -, @) que o Excel executaria. */
function celula(v: string | number) {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function baixarCsv(nome: string, linhas: Array<Array<string | number>>) {
  // BOM para o Excel reconhecer UTF-8; ponto e vírgula é o separador padrão no Brasil.
  const csv = '﻿' + linhas.map((l) => l.map(celula).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

export function Relatorios() {
  const [aba, setAba] = useState<'resumo' | 'espelho'>('resumo');
  const [periodo, setPeriodo] = useState(mesAnterior);
  const [empresaId, setEmpresaId] = useState('');
  const [colaboradorId, setColaboradorId] = useState('');
  const { data: empresas = [] } = useQuery({ queryKey: ['empresas'], queryFn: () => api<Empresa[]>('/empresas') });
  const { data: colaboradores = [] } = useQuery({ queryKey: ['colaboradores', ''], queryFn: () => api<Colaborador[]>('/colaboradores?busca=') });

  const filtro = new URLSearchParams({ inicio: periodo.inicio, fim: periodo.fim, ...(empresaId ? { empresaId } : {}), ...(colaboradorId ? { colaboradorIds: colaboradorId } : {}) }).toString();
  const resumo = useQuery({ queryKey: ['rel-resumo', filtro], queryFn: () => api<{ linhas: LinhaResumo[] }>(`/relatorios/resumo?${filtro}`), enabled: aba === 'resumo' });
  const espelhos = useQuery({ queryKey: ['rel-espelhos', filtro], queryFn: () => api<CartaoResp[]>(`/relatorios/espelhos?${filtro}`), enabled: aba === 'espelho' });
  const erro = (aba === 'resumo' ? resumo.error : espelhos.error) as Error | null;

  const exportar = () => {
    const l = resumo.data?.linhas ?? [];
    baixarCsv(`resumo-ponto_${periodo.inicio}_${periodo.fim}.csv`, [
      ['Colaborador', 'Matrícula', 'Empresa', 'Previsto', 'Trabalhado', 'Abonado', 'Extras', 'Débito', 'Noturno (reduzido)', 'Faltas', 'Faltas justificadas', 'Inconsistências', 'Banco de horas (período)'],
      ...l.map((x) => [
        x.colaborador.nome,
        x.colaborador.matricula ?? '',
        x.empresa,
        fmt.minutos(x.totais.previstoMin),
        fmt.minutos(x.totais.trabalhadoMin),
        fmt.minutos(x.totais.abonadoMin),
        fmt.minutos(x.totais.extrasMin),
        fmt.minutos(x.totais.debitoMin),
        fmt.minutos(x.totais.noturnoReduzidoMin),
        x.totais.faltas,
        x.totais.faltasJustificadas,
        x.totais.inconsistencias,
        fmt.minutos(x.totais.bancoCreditoMin - x.totais.bancoDebitoMin),
      ]),
    ]);
  };

  return (
    <>
      <div className="print:hidden">
        <Titulo
          titulo="Relatórios"
          subtitulo="Resumo do período e espelho de ponto para assinatura."
          acoes={
            <div className="flex gap-2">
              {aba === 'resumo' && (
                <Botao variante="secundario" onClick={exportar} disabled={!resumo.data?.linhas.length}>
                  <Download size={16} /> Exportar CSV
                </Botao>
              )}
              <Botao variante="secundario" onClick={() => window.print()}>
                <Printer size={16} /> Imprimir ou salvar PDF
              </Botao>
            </div>
          }
        />
        <div className="mb-4 flex gap-2">
          <Botao variante={aba === 'resumo' ? 'primario' : 'secundario'} onClick={() => setAba('resumo')}>
            <Table size={16} /> Resumo do período
          </Botao>
          <Botao variante={aba === 'espelho' ? 'primario' : 'secundario'} onClick={() => setAba('espelho')}>
            <FileText size={16} /> Espelho de ponto
          </Botao>
        </div>
        <Cartao className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Campo rotulo="De" type="date" value={periodo.inicio} onChange={(e) => setPeriodo({ ...periodo, inicio: e.target.value })} />
          <Campo rotulo="Até" type="date" value={periodo.fim} onChange={(e) => setPeriodo({ ...periodo, fim: e.target.value })} />
          <Selecao rotulo="Empresa" value={empresaId} onChange={(e) => setEmpresaId(e.target.value)}>
            <option value="">Todas</option>
            {empresas.map((e) => (
              <option key={e.id} value={e.id}>
                {e.razaoSocial}
              </option>
            ))}
          </Selecao>
          <Selecao rotulo="Colaborador" value={colaboradorId} onChange={(e) => setColaboradorId(e.target.value)}>
            <option value="">Todos</option>
            {colaboradores.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </Selecao>
        </Cartao>
        {erro && <p className="mb-4 text-sm text-red-600">{erro.message}</p>}
      </div>

      {aba === 'resumo' ? <Resumo linhas={resumo.data?.linhas} carregando={resumo.isLoading} periodo={periodo} /> : <Espelhos lista={espelhos.data} carregando={espelhos.isLoading} periodo={periodo} />}
    </>
  );
}

function Resumo({ linhas, carregando, periodo }: { linhas?: LinhaResumo[]; carregando: boolean; periodo: { inicio: string; fim: string } }) {
  if (!linhas?.length) return <Cartao><Vazio>{carregando ? 'Calculando…' : 'Nenhum colaborador no período.'}</Vazio></Cartao>;
  const soma = (k: keyof CartaoResp['totais']) => linhas.reduce((t, l) => t + l.totais[k], 0);
  return (
    <Cartao className="overflow-x-auto p-0 print:border-0 print:shadow-none">
      <div className="hidden px-5 pt-4 print:block">
        <Logo />
        <h1 className="mt-3 text-lg font-semibold">
          Resumo do ponto · {fmt.data(periodo.inicio)} a {fmt.data(periodo.fim)}
        </h1>
      </div>
      <table className="w-full text-sm print:text-xs">
        <thead className="border-b border-borda text-left text-xs text-texto-suave">
          <tr>
            <th className="px-5 py-3 font-medium">Colaborador</th>
            {['Previsto', 'Trabalhado', 'Abonado', 'Extras', 'Débito', 'Noturno', 'Faltas', 'Incons.', 'Banco'].map((h) => (
              <th key={h} className="px-3 py-3 text-right font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-borda tabular-nums">
          {linhas.map((l) => (
            <tr key={l.colaborador.id}>
              <td className="px-5 py-2">
                <div className="font-medium">{l.colaborador.nome}</div>
                <div className="text-xs text-texto-suave">{l.empresa}</div>
              </td>
              <td className="px-3 text-right">{fmt.minutos(l.totais.previstoMin)}</td>
              <td className="px-3 text-right">{fmt.minutos(l.totais.trabalhadoMin)}</td>
              <td className="px-3 text-right">{l.totais.abonadoMin ? fmt.minutos(l.totais.abonadoMin) : ''}</td>
              <td className="px-3 text-right text-emerald-700">{l.totais.extrasMin ? fmt.minutos(l.totais.extrasMin) : ''}</td>
              <td className="px-3 text-right text-red-700">{l.totais.debitoMin ? fmt.minutos(l.totais.debitoMin) : ''}</td>
              <td className="px-3 text-right">{l.totais.noturnoReduzidoMin ? fmt.minutos(l.totais.noturnoReduzidoMin) : ''}</td>
              <td className="px-3 text-right">
                {l.totais.faltas || ''}
                {l.totais.faltasJustificadas ? <span className="text-texto-suave"> +{l.totais.faltasJustificadas}j</span> : ''}
              </td>
              <td className="px-3 text-right">{l.totais.inconsistencias ? <span className="text-amber-700">{l.totais.inconsistencias}</span> : ''}</td>
              <td className="px-3 text-right">{l.totais.bancoCreditoMin || l.totais.bancoDebitoMin ? fmt.minutos(l.totais.bancoCreditoMin - l.totais.bancoDebitoMin) : ''}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-borda font-semibold tabular-nums">
          <tr>
            <td className="px-5 py-3">Total ({linhas.length})</td>
            <td className="px-3 text-right">{fmt.minutos(soma('previstoMin'))}</td>
            <td className="px-3 text-right">{fmt.minutos(soma('trabalhadoMin'))}</td>
            <td className="px-3 text-right">{fmt.minutos(soma('abonadoMin'))}</td>
            <td className="px-3 text-right">{fmt.minutos(soma('extrasMin'))}</td>
            <td className="px-3 text-right">{fmt.minutos(soma('debitoMin'))}</td>
            <td className="px-3 text-right">{fmt.minutos(soma('noturnoReduzidoMin'))}</td>
            <td className="px-3 text-right">{soma('faltas')}</td>
            <td className="px-3 text-right">{soma('inconsistencias')}</td>
            <td className="px-3 text-right">{fmt.minutos(soma('bancoCreditoMin') - soma('bancoDebitoMin'))}</td>
          </tr>
        </tfoot>
      </table>
      <p className="px-5 py-3 text-xs text-texto-suave">Faltas: "+Nj" são faltas justificadas sem abono. Noturno em horas reduzidas (52min30s). Banco: movimento do período (créditos menos débitos); o saldo acumulado fica na tela Banco de horas.</p>
    </Cartao>
  );
}

function Espelhos({ lista, carregando, periodo }: { lista?: CartaoResp[]; carregando: boolean; periodo: { inicio: string; fim: string } }) {
  if (!lista?.length) return <Cartao><Vazio>{carregando ? 'Gerando…' : 'Nenhum colaborador no período.'}</Vazio></Cartao>;
  return (
    <div className="space-y-6 print:space-y-0">
      {lista.map((c) => (
        <Cartao key={c.colaborador.cpf + c.empresa.cnpj} className="quebra-pagina print:border-0 print:p-0 print:shadow-none">
          <div className="flex items-start justify-between gap-4 border-b border-borda pb-3">
            <div>
              <h2 className="text-base font-semibold">Espelho de ponto</h2>
              <p className="text-xs text-texto-suave">
                Período de {fmt.data(periodo.inicio)} a {fmt.data(periodo.fim)}
              </p>
            </div>
            <Logo />
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-4">
            <div>
              <dt className="text-texto-suave">Empregador</dt>
              <dd className="font-medium">{c.empresa.razaoSocial}</dd>
            </div>
            <div>
              <dt className="text-texto-suave">CNPJ</dt>
              <dd>{fmt.cnpj(c.empresa.cnpj)}</dd>
            </div>
            <div>
              <dt className="text-texto-suave">Colaborador</dt>
              <dd className="font-medium">
                {c.colaborador.nome}
                {c.colaborador.matricula ? ` (${c.colaborador.matricula})` : ''}
              </dd>
            </div>
            <div>
              <dt className="text-texto-suave">CPF · Horário</dt>
              <dd>
                {fmt.cpf(c.colaborador.cpf)} · {c.colaborador.horario ?? 'não definido'}
              </dd>
            </div>
          </dl>
          <table className="mt-3 w-full text-xs tabular-nums">
            <thead className="border-y border-borda text-left text-texto-suave">
              <tr>
                <th className="py-1.5 pr-2 font-medium">Dia</th>
                <th className="pr-2 font-medium">Marcações</th>
                <th className="pr-2 text-right font-medium">Trab.</th>
                <th className="pr-2 text-right font-medium">Abon.</th>
                <th className="pr-2 text-right font-medium">Extras</th>
                <th className="pr-2 text-right font-medium">Débito</th>
                <th className="font-medium">Ocorrência</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {c.dias.map((d) => (
                <tr key={d.data}>
                  <td className="whitespace-nowrap py-1 pr-2">
                    {fmt.data(d.data).slice(0, 5)} {DIAS[d.diaSemana]}
                  </td>
                  <td className="pr-2">
                    {d.marcacoes
                      .filter((m) => !m.desconsiderada)
                      .map((m) => `${m.hora}${m.tipo === 'INCLUIDA' ? '*' : ''}`)
                      .join('  ')}
                  </td>
                  <td className="pr-2 text-right">{d.apuracao.trabalhadoMin ? fmt.minutos(d.apuracao.trabalhadoMin) : ''}</td>
                  <td className="pr-2 text-right">{d.apuracao.abonadoMin ? fmt.minutos(d.apuracao.abonadoMin) : ''}</td>
                  <td className="pr-2 text-right">{d.apuracao.extrasMin ? fmt.minutos(d.apuracao.extrasMin) : ''}</td>
                  <td className="pr-2 text-right">{d.apuracao.debitoMin ? fmt.minutos(d.apuracao.debitoMin) : ''}</td>
                  <td>{[d.feriado, d.afastamento ? ROTULO_AFASTAMENTO[d.afastamento.tipo] : null, ...d.abonos.map((a) => a.justificativa), ['NORMAL', 'FUTURO', 'EM_ANDAMENTO'].includes(d.apuracao.situacao) ? null : SITUACAO[d.apuracao.situacao]?.rotulo].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ')}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-borda font-semibold">
              <tr>
                <td className="py-1.5" colSpan={2}>
                  Totais · previsto {fmt.minutos(c.totais.previstoMin)} · faltas {c.totais.faltas}
                  {c.totais.faltasJustificadas ? ` (+${c.totais.faltasJustificadas} justificadas)` : ''}
                </td>
                <td className="pr-2 text-right">{fmt.minutos(c.totais.trabalhadoMin)}</td>
                <td className="pr-2 text-right">{fmt.minutos(c.totais.abonadoMin)}</td>
                <td className="pr-2 text-right">{fmt.minutos(c.totais.extrasMin)}</td>
                <td className="pr-2 text-right">{fmt.minutos(c.totais.debitoMin)}</td>
                <td>Noturno {fmt.minutos(c.totais.noturnoReduzidoMin)}</td>
              </tr>
            </tfoot>
          </table>
          <p className="mt-2 text-[10px] text-texto-suave">* marcação incluída por ajuste do empregador. Marcações originais preservadas conforme a Portaria MTP 671/2021.</p>
          <div className="mt-10 grid grid-cols-2 gap-10 text-center text-xs">
            <div className="border-t border-texto pt-1">{c.empresa.razaoSocial}</div>
            <div className="border-t border-texto pt-1">{c.colaborador.nome}</div>
          </div>
        </Cartao>
      ))}
    </div>
  );
}
