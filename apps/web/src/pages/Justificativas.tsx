import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api, patch, post } from '../api';
import { Botao, Campo, Cartao, Modal, Selo, Titulo, Vazio } from '../components/ui';

interface Justificativa {
  id: string;
  nome: string;
  abona: boolean;
  compensaBanco: boolean;
  ativo: boolean;
}

export function Justificativas() {
  const qc = useQueryClient();
  const { data = [], isLoading } = useQuery({ queryKey: ['justificativas'], queryFn: () => api<Justificativa[]>('/justificativas') });
  const atualizar = () => qc.invalidateQueries({ queryKey: ['justificativas'] });
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState('');
  const [abona, setAbona] = useState(true);
  const [compensaBanco, setCompensaBanco] = useState(false);
  const criar = useMutation({ mutationFn: () => post('/justificativas', { nome, abona, compensaBanco: abona && compensaBanco }), onSuccess: () => (setAberto(false), setNome(''), atualizar()) });
  const alternar = useMutation({ mutationFn: (j: Justificativa) => patch(`/justificativas/${j.id}`, { ativo: !j.ativo }), onSuccess: atualizar });
  const enviar = (e: FormEvent) => (e.preventDefault(), criar.mutate());

  return (
    <>
      <Titulo
        titulo="Justificativas"
        subtitulo="Motivos usados para justificar faltas, atrasos e saídas no cartão de ponto."
        acoes={
          <Botao onClick={() => setAberto(true)}>
            <Plus size={16} /> Nova justificativa
          </Botao>
        }
      />
      <Cartao className="p-0">
        {!data.length ? (
          <Vazio>{isLoading ? 'Carregando…' : 'Nenhuma justificativa.'}</Vazio>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-borda text-left text-xs text-texto-suave">
              <tr>
                <th className="px-5 py-3 font-medium">Nome</th>
                <th className="px-5 py-3 font-medium">Efeito</th>
                <th className="px-5 py-3 font-medium">Situação</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {data.map((j) => (
                <tr key={j.id}>
                  <td className="px-5 py-3 font-medium">{j.nome}</td>
                  <td className="px-5 py-3">{j.abona ? <Selo cor="azul">Abona (conta como trabalhado)</Selo> : <Selo cor="amarelo">Só registra o motivo</Selo>}{' '}
                    {j.compensaBanco && <Selo cor="verde">Desconta do banco de horas</Selo>}</td>
                  <td className="px-5 py-3">{j.ativo ? <Selo cor="verde">Ativa</Selo> : <Selo>Inativa</Selo>}</td>
                  <td className="px-5 text-right">
                    <Botao variante="fantasma" onClick={() => alternar.mutate(j)}>
                      {j.ativo ? 'Desativar' : 'Reativar'}
                    </Botao>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Cartao>
      <p className="mt-3 text-xs text-texto-suave">Justificativas lançadas nunca são apagadas: ao cancelar, o registro fica guardado com quem cancelou e quando.</p>

      <Modal aberto={aberto} titulo="Nova justificativa" onFechar={() => setAberto(false)}>
        <form onSubmit={enviar} className="space-y-4">
          <Campo rotulo="Nome" required value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Doação de sangue" />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={abona} onChange={(e) => setAbona(e.target.checked)} /> Abona: o tempo justificado conta como trabalhado
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" disabled={!abona} checked={abona && compensaBanco} onChange={(e) => setCompensaBanco(e.target.checked)} /> Folga compensatória: o tempo abonado sai do banco de horas
          </label>
          {criar.error && <p className="text-sm text-red-600">{(criar.error as Error).message}</p>}
          <div className="flex justify-end gap-2">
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
