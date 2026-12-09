import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api, ErroApi, fmt, post } from '../api';
import { Botao, Campo, Cartao, Modal, Selecao, Selo, Titulo, Vazio } from '../components/ui';
import { Colaborador, Empresa, Horario } from './tipos';

const VAZIO = { nome: '', cpf: '', pis: '', matricula: '', email: '', admissao: '', empresaId: '', departamentoId: '', horarioId: '' };

export function Colaboradores() {
  const qc = useQueryClient();
  const [busca, setBusca] = useState('');
  const { data = [], isLoading } = useQuery({
    queryKey: ['colaboradores', busca],
    queryFn: () => api<Colaborador[]>(`/colaboradores?busca=${encodeURIComponent(busca)}`),
  });
  const { data: empresas = [] } = useQuery({ queryKey: ['empresas'], queryFn: () => api<Empresa[]>('/empresas') });
  const { data: horarios = [] } = useQuery({ queryKey: ['horarios'], queryFn: () => api<Horario[]>('/horarios') });

  const [aberto, setAberto] = useState(false);
  const [form, setForm] = useState(VAZIO);
  const empresa = empresas.find((e) => e.id === form.empresaId);
  const criar = useMutation({
    mutationFn: () =>
      post('/colaboradores', {
        ...form,
        departamentoId: form.departamentoId || null,
        horarioId: form.horarioId || null,
        pis: form.pis || undefined,
        matricula: form.matricula || undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['colaboradores'] });
      setAberto(false);
      setForm(VAZIO);
    },
  });
  const erros = Object.fromEntries(((criar.error as ErroApi)?.erros ?? []).map((e) => [e.campo, e.mensagem]));
  const campo = (k: keyof typeof VAZIO) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }), erro: erros[k] });
  const enviar = (e: FormEvent) => (e.preventDefault(), criar.mutate());

  return (
    <>
      <Titulo
        titulo="Colaboradores"
        subtitulo="Cadastro dos trabalhadores e seus horários."
        acoes={
          <Botao onClick={() => (setForm({ ...VAZIO, empresaId: empresas[0]?.id ?? '' }), setAberto(true))}>
            <Plus size={16} /> Novo colaborador
          </Botao>
        }
      />
      <Cartao className="p-0">
        <div className="flex items-center gap-2 border-b border-borda px-5 py-3">
          <Search size={16} className="text-texto-suave" />
          <input placeholder="Buscar por nome, matrícula ou CPF" value={busca} onChange={(e) => setBusca(e.target.value)} className="w-full text-sm outline-none" />
        </div>
        {isLoading ? (
          <Vazio>Carregando...</Vazio>
        ) : !data.length ? (
          <Vazio>Nenhum colaborador encontrado.</Vazio>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-borda text-left text-xs text-texto-suave">
                <tr>
                  <th className="px-5 py-3 font-medium">Nome</th>
                  <th className="px-5 py-3 font-medium">CPF</th>
                  <th className="px-5 py-3 font-medium">Matrícula</th>
                  <th className="px-5 py-3 font-medium">Empresa</th>
                  <th className="px-5 py-3 font-medium">Horário</th>
                  <th className="px-5 py-3 font-medium">Admissão</th>
                  <th className="px-5 py-3 font-medium">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {data.map((c) => (
                  <tr key={c.id}>
                    <td className="px-5 py-3 font-medium">{c.nome}</td>
                    <td className="px-5 py-3 tabular-nums">{fmt.cpf(c.cpf)}</td>
                    <td className="px-5 py-3">{c.matricula ?? '–'}</td>
                    <td className="px-5 py-3">{c.empresa.razaoSocial}</td>
                    <td className="px-5 py-3">{c.horario?.nome ?? <Selo cor="amarelo">Sem horário</Selo>}</td>
                    <td className="px-5 py-3">{fmt.data(c.admissao)}</td>
                    <td className="px-5 py-3">{c.ativo ? <Selo cor="verde">Ativo</Selo> : <Selo>Inativo</Selo>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Cartao>

      <Modal aberto={aberto} titulo="Novo colaborador" onFechar={() => setAberto(false)}>
        <form onSubmit={enviar} className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="Nome completo" required {...campo('nome')} className="sm:col-span-2" />
          <Campo rotulo="CPF" required {...campo('cpf')} />
          <Campo rotulo="PIS" {...campo('pis')} />
          <Campo rotulo="Matrícula" {...campo('matricula')} />
          <Campo rotulo="Data de admissão" type="date" required {...campo('admissao')} />
          <Campo rotulo="E-mail" type="email" {...campo('email')} className="sm:col-span-2" />
          <Selecao rotulo="Empresa" required value={form.empresaId} onChange={(e) => setForm({ ...form, empresaId: e.target.value, departamentoId: '' })}>
            <option value="">Selecione</option>
            {empresas.map((e) => <option key={e.id} value={e.id}>{e.razaoSocial}</option>)}
          </Selecao>
          <Selecao rotulo="Departamento" value={form.departamentoId} onChange={(e) => setForm({ ...form, departamentoId: e.target.value })}>
            <option value="">Nenhum</option>
            {empresa?.departamentos.map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}
          </Selecao>
          <Selecao rotulo="Horário de trabalho" value={form.horarioId} onChange={(e) => setForm({ ...form, horarioId: e.target.value })} className="sm:col-span-2">
            <option value="">Sem horário</option>
            {horarios.map((h) => <option key={h.id} value={h.id}>{h.nome}</option>)}
          </Selecao>
          {criar.error && !Object.keys(erros).length && <p className="text-sm text-red-600 sm:col-span-2">{(criar.error as Error).message}</p>}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Botao type="button" variante="secundario" onClick={() => setAberto(false)}>Cancelar</Botao>
            <Botao type="submit" disabled={criar.isPending}>Salvar</Botao>
          </div>
        </form>
      </Modal>
    </>
  );
}
