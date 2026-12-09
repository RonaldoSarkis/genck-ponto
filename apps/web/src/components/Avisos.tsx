import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, fmt, post } from '../api';

interface Aviso {
  id: string;
  titulo: string;
  texto: string;
  link: string | null;
  criadoEm: string;
  lidaEm: string | null;
}

/** Sino de avisos. Atualiza a cada minuto enquanto a aba está aberta. */
export function Avisos({ claro = false }: { claro?: boolean }) {
  const qc = useQueryClient();
  const ir = useNavigate();
  const [aberto, setAberto] = useState(false);
  const { data } = useQuery({ queryKey: ['notificacoes'], queryFn: () => api<{ itens: Aviso[]; naoLidas: number }>('/notificacoes'), refetchInterval: 60_000 });
  const lidas = useMutation({ mutationFn: () => post('/notificacoes/lidas'), onSuccess: () => qc.invalidateQueries({ queryKey: ['notificacoes'] }) });
  const alternar = () => {
    if (!aberto && data?.naoLidas) lidas.mutate();
    setAberto(!aberto);
  };

  return (
    <div className="relative">
      <button
        onClick={alternar}
        aria-label={`Avisos${data?.naoLidas ? ` (${data.naoLidas} novos)` : ''}`}
        className={`relative rounded-full p-2 ${claro ? 'text-white/80 hover:bg-white/10 hover:text-white' : 'text-texto-suave hover:bg-genck-50'}`}
      >
        <Bell size={20} />
        {!!data?.naoLidas && (
          <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-semibold text-white">
            {data.naoLidas > 9 ? '9+' : data.naoLidas}
          </span>
        )}
      </button>
      {aberto && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setAberto(false)} />
          <div className="absolute left-0 z-50 mt-2 w-80 max-w-[90vw] overflow-hidden rounded-genck border border-borda bg-white text-texto shadow-xl">
            <div className="border-b border-borda px-4 py-2 text-sm font-semibold">Avisos</div>
            {!data?.itens.length ? (
              <p className="px-4 py-6 text-center text-sm text-texto-suave">Nenhum aviso.</p>
            ) : (
              <ul className="max-h-96 divide-y divide-borda overflow-auto">
                {data.itens.map((a) => (
                  <li key={a.id}>
                    <button
                      className={`w-full px-4 py-3 text-left text-sm hover:bg-fundo ${a.lidaEm ? '' : 'bg-genck-50/60'}`}
                      onClick={() => {
                        setAberto(false);
                        if (a.link?.startsWith('/')) ir(a.link);
                      }}
                    >
                      <div className="font-medium">{a.titulo}</div>
                      <div className="text-texto-suave">{a.texto}</div>
                      <div className="mt-1 text-xs text-texto-suave">{fmt.dataHora(a.criadoEm)}</div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
