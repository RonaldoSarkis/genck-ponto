import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileUp, History, Plus } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api, ErroApi, fmt, post } from '../api';
import { useAuth } from '../auth';
import { ArquivosFiscais } from '../components/ArquivosFiscais';
import { Botao, Campo, Cartao, Modal, Selecao, Selo, Titulo, Vazio } from '../components/ui';
import { Empresa } from './tipos';

interface Equipamento {
  id: string;
  nome: string;
  tipo: 'REP_C' | 'REP_A' | 'REP_P';
  fabricante: string | null;
  modelo: string | null;
  numeroSerie: string | null;
  ip: string | null;
  ativo: boolean;
  empresa: { razaoSocial: string };
  _count: { marcacoes: number };
  importacoes: Array<{ criadoEm: string; importadas: number }>;
}

interface Importacao {
  id: string;
  nomeArquivo: string;
  hashArquivo: string;
  layout: string;
  totalRegistros: number;
  importadas: number;
  duplicadas: number;
  semColaborador: number;
  invalidas: number;
  avisos: Array<{ linha: number; motivo: string }>;
  criadoEm: string;
  equipamento?: string;
  autor?: string;
}

const TIPO = { REP_C: 'REP-C (relógio)', REP_A: 'REP-A (alternativo)', REP_P: 'REP-P (programa)' };
const MODELOS = ['iDClass 671', 'iDClass 373', 'iDClass', 'iDFlex', 'iDFace', 'Henry Prisma', 'Henry Hexa', 'Henry Orion', 'Henry Super Fácil', 'Henry 8X'];
const MAX_MB = 10;

export function Equipamentos() {
  const { sessao } = useAuth();
  const admin = sessao!.usuario.perfil === 'ADMIN';
  const qc = useQueryClient();
  const { data = [], isLoading } = useQuery({ queryKey: ['equipamentos'], queryFn: () => api<Equipamento[]>('/equipamentos') });
  const [novo, setNovo] = useState(false);
  const [importando, setImportando] = useState<Equipamento | null>(null);
  const [historico, setHistorico] = useState(false);

  return (
    <>
      <Titulo
        titulo="Relógios e AFD"
        subtitulo="Relógios de ponto (REP) e importação do Arquivo Fonte de Dados."
        acoes={
          <div className="flex gap-2">
            <Botao variante="secundario" onClick={() => setHistorico(true)}>
              <History size={16} /> Importações
            </Botao>
            {admin && (
              <Botao onClick={() => setNovo(true)}>
                <Plus size={16} /> Novo relógio
              </Botao>
            )}
          </div>
        }
      />
      {!data.length ? (
        <Cartao>
          <Vazio>{isLoading ? 'Carregando…' : 'Nenhum relógio cadastrado. Cadastre o relógio para importar o AFD dele.'}</Vazio>
        </Cartao>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {data.map((e) => (
            <Cartao key={e.id}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold">{e.nome}</h2>
                  <p className="text-xs text-texto-suave">{e.empresa.razaoSocial}</p>
                </div>
                {e.ativo ? <Selo cor="verde">Ativo</Selo> : <Selo>Inativo</Selo>}
              </div>
              <dl className="mt-3 grid grid-cols-[7rem_1fr] gap-y-1 text-sm">
                <dt className="text-texto-suave">Tipo</dt>
                <dd>{TIPO[e.tipo]}</dd>
                <dt className="text-texto-suave">Modelo</dt>
                <dd>{[e.fabricante, e.modelo].filter(Boolean).join(' · ') || '–'}</dd>
                <dt className="text-texto-suave">Nº de série</dt>
                <dd className="tabular-nums">{e.numeroSerie ?? <span className="text-amber-700">não informado</span>}</dd>
                <dt className="text-texto-suave">Marcações</dt>
                <dd>{e._count.marcacoes}</dd>
                <dt className="text-texto-suave">Última carga</dt>
                <dd>{e.importacoes[0] ? `${fmt.dataHora(e.importacoes[0].criadoEm)} (${e.importacoes[0].importadas} novas)` : 'Nunca'}</dd>
              </dl>
              {e.ativo && (
                <Botao variante="secundario" className="mt-4" onClick={() => setImportando(e)}>
                  <FileUp size={16} /> Importar AFD
                </Botao>
              )}
            </Cartao>
          ))}
        </div>
      )}

      {novo && <NovoEquipamento onFechar={() => setNovo(false)} onSalvo={() => (setNovo(false), qc.invalidateQueries({ queryKey: ['equipamentos'] }))} />}
      {importando && (
        <ImportarAfd
          equipamento={importando}
          onFechar={() => setImportando(null)}
          onImportado={() => {
            qc.invalidateQueries({ queryKey: ['equipamentos'] });
            qc.invalidateQueries({ queryKey: ['importacoes'] });
          }}
        />
      )}
      {historico && <Historico onFechar={() => setHistorico(false)} />}
      <ArquivosFiscais />
    </>
  );
}

function NovoEquipamento({ onFechar, onSalvo }: { onFechar(): void; onSalvo(): void }) {
  const { data: empresas = [] } = useQuery({ queryKey: ['empresas'], queryFn: () => api<Empresa[]>('/empresas') });
  const [f, setF] = useState({ empresaId: '', nome: '', tipo: 'REP_C', fabricante: 'Control iD', modelo: 'iDClass 671', numeroSerie: '', ip: '' });
  const criar = useMutation({ mutationFn: () => post('/equipamentos', { ...f, empresaId: f.empresaId || empresas[0]?.id }), onSuccess: onSalvo });
  const erros = Object.fromEntries(((criar.error as ErroApi)?.erros ?? []).map((e) => [e.campo, e.mensagem]));
  const enviar = (e: FormEvent) => (e.preventDefault(), criar.mutate());
  const mudar = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal aberto titulo="Novo relógio" onFechar={onFechar}>
      <form onSubmit={enviar} className="grid gap-4 sm:grid-cols-2">
        <Selecao rotulo="Empresa" value={f.empresaId} onChange={mudar('empresaId')} className="sm:col-span-2">
          {empresas.map((e) => (
            <option key={e.id} value={e.id}>
              {e.razaoSocial}
            </option>
          ))}
        </Selecao>
        <Campo rotulo="Nome (local)" required value={f.nome} onChange={mudar('nome')} placeholder="Ex.: Recepção" erro={erros.nome} />
        <Selecao rotulo="Tipo" value={f.tipo} onChange={mudar('tipo')}>
          {Object.entries(TIPO).map(([v, r]) => (
            <option key={v} value={v}>
              {r}
            </option>
          ))}
        </Selecao>
        <Selecao rotulo="Fabricante" value={f.fabricante} onChange={mudar('fabricante')}>
          <option>Control iD</option>
          <option>Henry</option>
          <option>Outro</option>
        </Selecao>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-texto-suave">Modelo</span>
          <input list="modelos" value={f.modelo} onChange={mudar('modelo')} className="w-full rounded-genck border border-borda bg-white px-3 py-2.5 text-sm" />
          <datalist id="modelos">
            {MODELOS.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>
        <Campo rotulo="Número de série (fabricação)" value={f.numeroSerie} onChange={mudar('numeroSerie')} placeholder="17 dígitos, na etiqueta do relógio" erro={erros.numeroSerie} />
        <Campo rotulo="IP na rede (opcional)" value={f.ip} onChange={mudar('ip')} placeholder="192.168.0.20" erro={erros.ip} />
        <p className="text-xs text-texto-suave sm:col-span-2">
          Com o número de série, o sistema confere se cada AFD importado é mesmo deste relógio. A coleta automática pela rede (Control iD e Henry) entra na
          Fase 3.
        </p>
        {criar.error && !Object.keys(erros).length && <p className="text-sm text-red-600 sm:col-span-2">{(criar.error as Error).message}</p>}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Botao type="button" variante="secundario" onClick={onFechar}>
            Cancelar
          </Botao>
          <Botao type="submit" disabled={criar.isPending || !empresas.length}>
            Salvar
          </Botao>
        </div>
      </form>
    </Modal>
  );
}

function ImportarAfd({ equipamento, onFechar, onImportado }: { equipamento: Equipamento; onFechar(): void; onImportado(): void }) {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [resultado, setResultado] = useState<Importacao | null>(null);
  const grande = !!arquivo && arquivo.size > MAX_MB * 1024 * 1024;
  const importar = useMutation({
    mutationFn: () =>
      api<Importacao>(`/afd/importar/${equipamento.id}?nome=${encodeURIComponent(arquivo!.name)}`, {
        method: 'POST',
        body: arquivo,
        headers: { 'Content-Type': 'application/octet-stream' },
      }),
    onSuccess: (r) => (setResultado(r), onImportado()),
  });
  const erro = importar.error as ErroApi | null;
  return (
    <Modal aberto titulo={`Importar AFD · ${equipamento.nome}`} onFechar={onFechar}>
      {resultado ? (
        <ResumoImportacao i={resultado} />
      ) : (
        <form onSubmit={(e) => (e.preventDefault(), importar.mutate())} className="space-y-4">
          <p className="text-sm text-texto-suave">
            Exporte o AFD pelo pendrive (porta fiscal) ou pelo software do relógio e escolha o arquivo aqui. Aceita os layouts da Portaria 671 e da antiga
            1.510. Reenviar o mesmo arquivo não duplica marcações.
          </p>
          <input
            type="file"
            accept=".txt,.afd,text/plain"
            onChange={(e) => (setArquivo(e.target.files?.[0] ?? null), importar.reset())}
            className="block w-full text-sm file:mr-3 file:rounded-full file:border-0 file:bg-genck-50 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-genck-700"
          />
          {grande && <p className="text-sm text-red-600">O arquivo passa de {MAX_MB} MB. Exporte um período menor.</p>}
          {erro && (
            <div className="text-sm text-red-600">
              <p>{erro.message}</p>
              {erro.erros?.map((x) => (
                <p key={x.campo + x.mensagem}>
                  {x.campo}: {x.mensagem}
                </p>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Botao type="button" variante="secundario" onClick={onFechar}>
              Cancelar
            </Botao>
            <Botao type="submit" disabled={!arquivo || grande || importar.isPending}>
              {importar.isPending ? 'Importando…' : 'Importar'}
            </Botao>
          </div>
        </form>
      )}
      {resultado && (
        <div className="mt-6 flex justify-end">
          <Botao onClick={onFechar}>Fechar</Botao>
        </div>
      )}
    </Modal>
  );
}

function ResumoImportacao({ i }: { i: Importacao }) {
  const numeros = [
    ['Novas marcações', i.importadas, 'text-emerald-700'],
    ['Já importadas antes', i.duplicadas, 'text-texto-suave'],
    ['Pessoa não cadastrada', i.semColaborador, i.semColaborador ? 'text-amber-700' : 'text-texto-suave'],
    ['Linhas inválidas', i.invalidas, i.invalidas ? 'text-red-600' : 'text-texto-suave'],
  ] as const;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {numeros.map(([r, n, cor]) => (
          <div key={r} className="rounded-genck bg-fundo p-3">
            <div className={`text-2xl font-semibold ${cor}`}>{n}</div>
            <div className="text-xs text-texto-suave">{r}</div>
          </div>
        ))}
      </div>
      <p className="text-xs text-texto-suave">
        {i.nomeArquivo} · layout Portaria {i.layout === '671' ? '671' : '1.510'} · {i.totalRegistros} registro(s) de marcação · SHA-256{' '}
        <span className="font-mono">{i.hashArquivo.slice(0, 16)}…</span>
      </p>
      {!!i.avisos.length && (
        <div>
          <h3 className="mb-2 text-sm font-semibold">Avisos</h3>
          <ul className="max-h-48 space-y-1 overflow-auto rounded-genck border border-borda p-3 text-xs">
            {i.avisos.map((a, k) => (
              <li key={k}>
                {a.linha ? <span className="text-texto-suave">Linha {a.linha}: </span> : null}
                {a.motivo}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Historico({ onFechar }: { onFechar(): void }) {
  const { data = [], isLoading } = useQuery({ queryKey: ['importacoes'], queryFn: () => api<Importacao[]>('/afd/importacoes') });
  const [aberta, setAberta] = useState<Importacao | null>(null);
  return (
    <Modal aberto titulo="Importações de AFD" onFechar={onFechar}>
      {aberta ? (
        <>
          <ResumoImportacao i={aberta} />
          <Botao variante="secundario" className="mt-4" onClick={() => setAberta(null)}>
            Voltar
          </Botao>
        </>
      ) : !data.length ? (
        <Vazio>{isLoading ? 'Carregando…' : 'Nenhuma importação ainda.'}</Vazio>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-texto-suave">
            <tr>
              <th className="py-2">Quando</th>
              <th>Relógio</th>
              <th>Arquivo</th>
              <th className="text-right">Novas</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borda">
            {data.map((i) => (
              <tr key={i.id} className="cursor-pointer hover:bg-fundo" onClick={() => setAberta(i)}>
                <td className="py-2">{fmt.dataHora(i.criadoEm)}</td>
                <td>{i.equipamento}</td>
                <td className="max-w-40 truncate">{i.nomeArquivo}</td>
                <td className="text-right">{i.importadas}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}
