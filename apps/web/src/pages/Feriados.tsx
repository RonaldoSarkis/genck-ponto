import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Plus, Trash2 } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api, DIAS, fmt, post } from '../api';
import { Botao, Campo, Cartao, Modal, Selecao, Titulo, Vazio } from '../components/ui';

interface Feriado {
  id: string;
  data: string;
  descricao: string;
}

export function Feriados() {
  const qc = useQueryClient();
  const anoAtual = new Date().getFullYear();
  const [ano, setAno] = useState(anoAtual);
  const { data = [], isLoading } = useQuery({ queryKey: ['feriados', ano], queryFn: () => api<Feriado[]>(`/feriados?ano=${ano}`) });
  const atualizar = () => qc.invalidateQueries({ queryKey: ['feriados', ano] });
  const [aberto, setAberto] = useState(false);
  const [form, setForm] = useState({ data: '', descricao: '' });
  const [aviso, setAviso] = useState('');

  const nacionais = useMutation({
    mutationFn: () => post<{ incluidos: number }>('/feriados/nacionais', { ano }),
    onSuccess: (r) => (setAviso(r.incluidos ? `${r.incluidos} feriado(s) nacional(is) incluído(s).` : 'Os feriados nacionais deste ano já estavam cadastrados.'), atualizar()),
  });
  const criar = useMutation({
    mutationFn: () => post('/feriados', form),
    onSuccess: () => (setAberto(false), setForm({ data: '', descricao: '' }), atualizar()),
  });
  const excluir = useMutation({ mutationFn: (id: string) => api(`/feriados/${id}`, { method: 'DELETE' }), onSuccess: atualizar });
  const enviar = (e: FormEvent) => (e.preventDefault(), criar.mutate());

  return (
    <>
      <Titulo
        titulo="Feriados"
        subtitulo="Dias sem jornada prevista. Valem para todas as empresas do cadastro."
        acoes={
          <div className="flex flex-wrap items-end gap-2">
            <Selecao rotulo="Ano" value={ano} onChange={(e) => (setAno(Number(e.target.value)), setAviso(''))} className="w-28">
              {[anoAtual - 1, anoAtual, anoAtual + 1].map((a) => (
                <option key={a}>{a}</option>
              ))}
            </Selecao>
            <Botao variante="secundario" onClick={() => nacionais.mutate()} disabled={nacionais.isPending}>
              <CalendarPlus size={16} /> Incluir nacionais de {ano}
            </Botao>
            <Botao onClick={() => setAberto(true)}>
              <Plus size={16} /> Novo feriado
            </Botao>
          </div>
        }
      />
      {aviso && <p className="mb-4 rounded-genck bg-genck-50 p-3 text-sm text-genck-700">{aviso}</p>}
      <Cartao className="p-0">
        {!data.length ? (
          <Vazio>{isLoading ? 'Carregando…' : `Nenhum feriado cadastrado em ${ano}.`}</Vazio>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-borda text-left text-xs text-texto-suave">
              <tr>
                <th className="px-5 py-3 font-medium">Data</th>
                <th className="px-5 py-3 font-medium">Dia</th>
                <th className="px-5 py-3 font-medium">Descrição</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {data.map((f) => (
                <tr key={f.id}>
                  <td className="px-5 py-3 tabular-nums">{fmt.data(f.data)}</td>
                  <td className="px-5 py-3 text-texto-suave">{DIAS[new Date(`${f.data}T12:00:00Z`).getUTCDay()]}</td>
                  <td className="px-5 py-3">{f.descricao}</td>
                  <td className="px-5 text-right">
                    <button title="Excluir" aria-label={`Excluir ${f.descricao}`} onClick={() => excluir.mutate(f.id)} className="rounded-full p-2 text-texto-suave hover:bg-fundo hover:text-red-600">
                      <Trash2 size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Cartao>
      <p className="mt-3 text-xs text-texto-suave">Feriados estaduais, municipais e pontos facultativos (Carnaval, Corpus Christi) são cadastrados manualmente.</p>

      <Modal aberto={aberto} titulo="Novo feriado" onFechar={() => setAberto(false)}>
        <form onSubmit={enviar} className="grid gap-4 sm:grid-cols-[12rem_1fr]">
          <Campo rotulo="Data" type="date" required value={form.data} onChange={(e) => setForm({ ...form, data: e.target.value })} />
          <Campo rotulo="Descrição" required value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} placeholder="Ex.: Aniversário da cidade" />
          {criar.error && <p className="text-sm text-red-600 sm:col-span-2">{(criar.error as Error).message}</p>}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Botao type="button" variante="secundario" onClick={() => setAberto(false)}>
              Cancelar
            </Botao>
            <Botao type="submit" disabled={criar.isPending}>
              Salvar
            </Botao>
          </div>
        </form>
      </Modal>
    </>
  );
}
