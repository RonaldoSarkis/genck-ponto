import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api, ErroApi, fmt, post } from '../api';
import { useAuth } from '../auth';
import { Botao, Campo, Cartao, Modal, Titulo, Vazio } from '../components/ui';
import { Empresa } from './tipos';

export function Empresas() {
  const { sessao } = useAuth();
  const qc = useQueryClient();
  const { data = [] } = useQuery({ queryKey: ['empresas'], queryFn: () => api<Empresa[]>('/empresas') });
  const [aberto, setAberto] = useState(false);
  const [form, setForm] = useState({ razaoSocial: '', nomeFantasia: '', cnpj: '', endereco: '' });
  const criar = useMutation({
    mutationFn: () => post('/empresas', form),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['empresas'] });
      setAberto(false);
      setForm({ razaoSocial: '', nomeFantasia: '', cnpj: '', endereco: '' });
    },
  });
  const erros = Object.fromEntries(((criar.error as ErroApi)?.erros ?? []).map((e) => [e.campo, e.mensagem]));
  const enviar = (e: FormEvent) => (e.preventDefault(), criar.mutate());

  return (
    <>
      <Titulo
        titulo="Empresas"
        subtitulo="Empresas (CNPJ) atendidas por este cadastro."
        acoes={
          sessao?.usuario.perfil === 'ADMIN' && (
            <Botao onClick={() => setAberto(true)}>
              <Plus size={16} /> Nova empresa
            </Botao>
          )
        }
      />
      <Cartao className="p-0">
        {!data.length ? (
          <Vazio>Nenhuma empresa cadastrada.</Vazio>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-borda text-left text-xs text-texto-suave">
              <tr>
                <th className="px-5 py-3 font-medium">Razão social</th>
                <th className="px-5 py-3 font-medium">CNPJ</th>
                <th className="px-5 py-3 font-medium">Departamentos</th>
                <th className="px-5 py-3 font-medium">Colaboradores</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {data.map((e) => (
                <tr key={e.id}>
                  <td className="px-5 py-3">
                    <div className="font-medium">{e.razaoSocial}</div>
                    <div className="text-xs text-texto-suave">{e.nomeFantasia}</div>
                  </td>
                  <td className="px-5 py-3 tabular-nums">{fmt.cnpj(e.cnpj)}</td>
                  <td className="px-5 py-3">{e.departamentos.map((d) => d.nome).join(', ') || '–'}</td>
                  <td className="px-5 py-3">{e._count.colaboradores}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Cartao>

      <Modal aberto={aberto} titulo="Nova empresa" onFechar={() => setAberto(false)}>
        <form onSubmit={enviar} className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="Razão social" required value={form.razaoSocial} onChange={(e) => setForm({ ...form, razaoSocial: e.target.value })} erro={erros.razaoSocial} className="sm:col-span-2" />
          <Campo rotulo="Nome fantasia" value={form.nomeFantasia} onChange={(e) => setForm({ ...form, nomeFantasia: e.target.value })} />
          <Campo rotulo="CNPJ" required value={form.cnpj} onChange={(e) => setForm({ ...form, cnpj: e.target.value })} erro={erros.cnpj} />
          <Campo rotulo="Endereço" value={form.endereco} onChange={(e) => setForm({ ...form, endereco: e.target.value })} className="sm:col-span-2" />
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
