import { useQuery } from '@tanstack/react-query';
import { Building2, Clock, Plane, UserCheck, Users } from 'lucide-react';
import { api, fmt } from '../api';
import { Cartao, Selo, Titulo, Vazio } from '../components/ui';

interface Resumo {
  empresas: number;
  colaboradoresAtivos: number;
  marcacoesHoje: number;
  presentesHoje: number;
  afastadosHoje: number;
  ultimasMarcacoes: Array<{ id: string; colaborador: string; dataHora: string; origem: string; nsr: number }>;
}

export function Painel() {
  const { data } = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Resumo>('/dashboard'), refetchInterval: 30_000 });

  const cards = [
    { rotulo: 'Colaboradores ativos', valor: data?.colaboradoresAtivos, icone: Users },
    { rotulo: 'Presentes hoje', valor: data?.presentesHoje, icone: UserCheck },
    { rotulo: 'Marcações hoje', valor: data?.marcacoesHoje, icone: Clock },
    { rotulo: 'Em férias ou afastados', valor: data?.afastadosHoje, icone: Plane },
    { rotulo: 'Empresas', valor: data?.empresas, icone: Building2 },
  ];

  return (
    <>
      <Titulo titulo="Painel" subtitulo="Visão geral do ponto da sua equipe hoje." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {cards.map(({ rotulo, valor, icone: Icone }) => (
          <Cartao key={rotulo}>
            <div className="flex items-center justify-between">
              <span className="text-sm text-texto-suave">{rotulo}</span>
              <span className="rounded-full bg-genck-50 p-2 text-genck-600">
                <Icone size={18} />
              </span>
            </div>
            <div className="mt-3 font-display text-3xl font-semibold">{valor ?? '–'}</div>
          </Cartao>
        ))}
      </div>

      <Cartao className="mt-6">
        <h2 className="mb-4 font-semibold">Últimas marcações</h2>
        {!data?.ultimasMarcacoes.length ? (
          <Vazio>Nenhuma marcação registrada ainda.</Vazio>
        ) : (
          <ul className="divide-y divide-borda">
            {data.ultimasMarcacoes.map((m) => (
              <li key={m.id} className="flex items-center justify-between py-3 text-sm">
                <span className="font-medium">{m.colaborador}</span>
                <span className="flex items-center gap-3 text-texto-suave">
                  <Selo cor="azul">{m.origem}</Selo>
                  NSR {m.nsr} · {fmt.dataHora(m.dataHora)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Cartao>
    </>
  );
}
