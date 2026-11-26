import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api, DIAS, post } from '../api';
import { Botao, Campo, Cartao, Modal, Titulo, Vazio } from '../components/ui';
import { Horario, HorarioDia } from './tipos';

const padrao = (): HorarioDia[] =>
  DIAS.map((_, d) =>
    d === 0 ? { diaSemana: d, folga: true } : { diaSemana: d, folga: false, entrada1: '08:00', saida1: '12:00', entrada2: '13:00', saida2: '17:00' },
  );

function resumoDia(d?: HorarioDia) {
  if (!d || d.folga) return 'Folga';
  return [d.entrada1 && `${d.entrada1}–${d.saida1}`, d.entrada2 && `${d.entrada2}–${d.saida2}`].filter(Boolean).join(' / ');
}

export function Horarios() {
  const qc = useQueryClient();
  const { data = [] } = useQuery({ queryKey: ['horarios'], queryFn: () => api<Horario[]>('/horarios') });
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState('');
  const [tolerancia, setTolerancia] = useState(10);
  const [dias, setDias] = useState<HorarioDia[]>(padrao);

  const criar = useMutation({
    mutationFn: () =>
      post('/horarios', {
        nome,
        toleranciaMinutos: tolerancia,
        dias: dias.map((d) => (d.folga ? { diaSemana: d.diaSemana, folga: true } : { ...d, entrada2: d.entrada2 || null, saida2: d.saida2 || null })),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['horarios'] });
      setAberto(false);
      setNome('');
      setDias(padrao());
    },
  });
  const mudar = (i: number, p: Partial<HorarioDia>) => setDias(dias.map((d, j) => (i === j ? { ...d, ...p } : d)));
  const enviar = (e: FormEvent) => (e.preventDefault(), criar.mutate());

  return (
    <>
      <Titulo
        titulo="Horários"
        subtitulo="Jornadas de trabalho por dia da semana."
        acoes={
          <Botao onClick={() => setAberto(true)}>
            <Plus size={16} /> Novo horário
          </Botao>
        }
      />
      {!data.length ? (
        <Cartao>
          <Vazio>Nenhum horário cadastrado.</Vazio>
        </Cartao>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {data.map((h) => (
            <Cartao key={h.id}>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-semibold">{h.nome}</h2>
                <span className="text-xs text-texto-suave">
                  Tolerância {h.toleranciaMinutos} min · {h._count.colaboradores} colaborador(es)
                </span>
              </div>
              <dl className="grid grid-cols-[3rem_1fr] gap-y-1 text-sm">
                {DIAS.map((rotulo, d) => (
                  <div key={d} className="contents">
                    <dt className="text-texto-suave">{rotulo}</dt>
                    <dd className="tabular-nums">{resumoDia(h.dias.find((x) => x.diaSemana === d))}</dd>
                  </div>
                ))}
              </dl>
            </Cartao>
          ))}
        </div>
      )}

      <Modal aberto={aberto} titulo="Novo horário" onFechar={() => setAberto(false)}>
        <form onSubmit={enviar} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
            <Campo rotulo="Nome" required value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Comercial 44h" />
            <Campo rotulo="Tolerância diária (min)" type="number" min={0} max={10} value={tolerancia} onChange={(e) => setTolerancia(Number(e.target.value))} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-texto-suave">
                <tr>
                  <th className="py-2">Dia</th>
                  <th>Folga</th>
                  <th>Entrada</th>
                  <th>Saída</th>
                  <th>Entrada</th>
                  <th>Saída</th>
                </tr>
              </thead>
              <tbody>
                {dias.map((d, i) => (
                  <tr key={d.diaSemana}>
                    <td className="py-1 font-medium">{DIAS[d.diaSemana]}</td>
                    <td>
                      <input type="checkbox" checked={d.folga} onChange={(e) => mudar(i, { folga: e.target.checked })} />
                    </td>
                    {(['entrada1', 'saida1', 'entrada2', 'saida2'] as const).map((k) => (
                      <td key={k} className="pr-1">
                        <input
                          type="time"
                          disabled={d.folga}
                          value={d[k] ?? ''}
                          onChange={(e) => mudar(i, { [k]: e.target.value })}
                          className="w-full rounded-lg border border-borda px-2 py-1 disabled:bg-fundo disabled:text-texto-suave"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {criar.error && <p className="text-sm text-red-600">{(criar.error as Error).message}</p>}
          <div className="flex justify-end gap-2">
            <Botao type="button" variante="secundario" onClick={() => setAberto(false)}>Cancelar</Botao>
            <Botao type="submit" disabled={criar.isPending}>Salvar</Botao>
          </div>
        </form>
      </Modal>
    </>
  );
}
