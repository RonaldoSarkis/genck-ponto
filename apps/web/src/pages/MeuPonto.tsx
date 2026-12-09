import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Fingerprint, MapPin } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, fmt, post } from '../api';
import { useAuth } from '../auth';
import { Botao, Cartao, Titulo } from '../components/ui';
import { PeriodoAquisitivo, ROTULO_AFASTAMENTO, TabelaPeriodos } from './Afastamentos';
import { ResumoSaldo, SaldoBanco } from './BancoHoras';

interface Comprovante {
  titulo: string;
  empregador: string;
  cnpj: string;
  trabalhador: string;
  cpf: string;
  dataHora: string;
  nsr: number;
  codigoVerificacao: string;
}

function posicao(): Promise<{ latitude?: number; longitude?: number }> {
  return new Promise((ok) => {
    if (!navigator.geolocation) return ok({});
    navigator.geolocation.getCurrentPosition(
      (p) => ok({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
      () => ok({}),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  });
}

export function MeuPonto() {
  const { sessao } = useAuth();
  const qc = useQueryClient();
  const [agora, setAgora] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(agora);
  const vinculado = !!sessao?.usuario.colaboradorId;
  const { data: cartao } = useQuery({
    queryKey: ['meu-cartao', hoje],
    queryFn: () => api<{ dias: Array<{ marcacoes: Array<{ id: string; hora: string }> }> }>(`/cartao-ponto/meu?inicio=${hoje}&fim=${hoje}`),
    enabled: vinculado,
  });

  const { data: banco } = useQuery({
    queryKey: ['meu-banco'],
    queryFn: () => api<SaldoBanco>('/banco-horas/meu/saldo'),
    enabled: vinculado,
    staleTime: 5 * 60_000,
  });

  const { data: afast } = useQuery({
    queryKey: ['meus-afastamentos'],
    queryFn: () => api<{ afastamentos: Array<{ id: string; tipo: string; inicio: string; fim: string }>; ferias: { periodos: PeriodoAquisitivo[] } }>('/afastamentos/meus'),
    enabled: vinculado,
    staleTime: 5 * 60_000,
  });

  const registrar = useMutation({
    mutationFn: async () => post<{ comprovante: Comprovante }>('/marcacoes/registrar', { origem: 'WEB', ...(await posicao()) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['meu-cartao'] }),
  });
  const comp = registrar.data?.comprovante;

  return (
    <>
      <Titulo titulo="Meu ponto" subtitulo="Registre sua entrada, intervalo e saída." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Cartao className="flex flex-col items-center py-10 text-center">
          <div className="text-sm text-texto-suave first-letter:uppercase">
            {agora.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', timeZone: 'America/Sao_Paulo' })}
          </div>
          <div className="mt-2 font-display text-6xl font-semibold tabular-nums text-marinho">
            {agora.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
          </div>
          {vinculado ? (
            <Botao className="mt-8 px-8 py-4 text-base" disabled={registrar.isPending} onClick={() => registrar.mutate()}>
              <Fingerprint size={20} /> {registrar.isPending ? 'Registrando...' : 'Registrar ponto'}
            </Botao>
          ) : (
            <p className="mt-8 max-w-xs text-sm text-texto-suave">Seu usuário não está vinculado a um colaborador, então não pode registrar ponto.</p>
          )}
          {registrar.error && <p className="mt-4 text-sm text-red-600">{(registrar.error as Error).message}</p>}
          <p className="mt-4 flex items-center gap-1 text-xs text-texto-suave">
            <MapPin size={12} /> A localização é registrada junto com a marcação, se você permitir.
          </p>
          {cartao && (
            <div className="mt-6 w-full max-w-xs">
              <div className="mb-2 text-xs font-medium text-texto-suave">Marcações de hoje</div>
              <div className="flex flex-wrap justify-center gap-2">
                {cartao.dias[0]?.marcacoes.length ? (
                  cartao.dias[0].marcacoes.map((m) => (
                    <span key={m.id} className="rounded-full bg-genck-50 px-3 py-1 text-sm font-medium text-genck-700 tabular-nums">
                      {m.hora}
                    </span>
                  ))
                ) : (
                  <span className="text-sm text-texto-suave">Nenhuma ainda</span>
                )}
              </div>
            </div>
          )}
        </Cartao>

        {comp && (
          <Cartao className="border-genck-600/30">
            <div className="flex items-center gap-2 text-emerald-700">
              <CheckCircle2 size={20} /> <span className="font-semibold">Ponto registrado</span>
            </div>
            <h2 className="mt-4 text-sm font-semibold uppercase tracking-wide text-texto-suave">{comp.titulo}</h2>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-texto-suave">Empregador</dt>
              <dd>{comp.empregador}</dd>
              <dt className="text-texto-suave">CNPJ</dt>
              <dd>{fmt.cnpj(comp.cnpj)}</dd>
              <dt className="text-texto-suave">Trabalhador</dt>
              <dd>{comp.trabalhador}</dd>
              <dt className="text-texto-suave">CPF</dt>
              <dd>{fmt.cpf(comp.cpf)}</dd>
              <dt className="text-texto-suave">Data e hora</dt>
              <dd className="font-semibold">{fmt.dataHora(comp.dataHora)}</dd>
              <dt className="text-texto-suave">NSR</dt>
              <dd>{String(comp.nsr).padStart(9, '0')}</dd>
              <dt className="text-texto-suave">Código</dt>
              <dd className="break-all font-mono text-xs">{comp.codigoVerificacao}</dd>
            </dl>
          </Cartao>
        )}

        {banco?.possuiBanco && (
          <Cartao>
            <h2 className="mb-3 font-semibold">Meu banco de horas</h2>
            <ResumoSaldo saldo={banco} />
            {!!banco.vencendo30DiasMin && (
              <p className="mt-3 text-sm text-amber-700">Você tem horas que vencem nos próximos 30 dias. Combine a compensação com seu gestor.</p>
            )}
          </Cartao>
        )}

        {afast && (
          <Cartao>
            <h2 className="mb-3 font-semibold">Minhas férias</h2>
            <TabelaPeriodos periodos={afast.ferias.periodos} />
            {!!afast.afastamentos.length && (
              <>
                <div className="mb-1 mt-4 text-xs font-medium text-texto-suave">Férias e afastamentos lançados</div>
                <ul className="text-sm">
                  {afast.afastamentos.slice(0, 6).map((a) => (
                    <li key={a.id} className="flex justify-between border-b border-borda py-1">
                      <span>{ROTULO_AFASTAMENTO[a.tipo]}</span>
                      <span className="tabular-nums">{fmt.data(a.inicio)} a {fmt.data(a.fim)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Cartao>
        )}
      </div>
    </>
  );
}
