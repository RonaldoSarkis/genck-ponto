import { useMutation, useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { api, baixar } from '../api';
import { Empresa } from '../pages/tipos';
import { Botao, Campo, Cartao, Selecao } from './ui';

const ontem = () => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
};

/** Arquivos para a fiscalização (Portaria 671): AFD do REP-P e AEJ. */
export function ArquivosFiscais() {
  const { data: empresas = [] } = useQuery({ queryKey: ['empresas'], queryFn: () => api<Empresa[]>('/empresas') });
  const { data: cfg } = useQuery({ queryKey: ['arquivos-fiscais-cfg'], queryFn: () => api<{ inpi: boolean; desenvolvedor: boolean }>('/arquivos-fiscais/configuracao') });
  const [empresaId, setEmpresaId] = useState('');
  const [inicio, setInicio] = useState(ontem().slice(0, 8) + '01');
  const [fim, setFim] = useState(ontem());
  const emp = empresaId || empresas[0]?.id;
  const baixarArquivo = useMutation({ mutationFn: (tipo: 'afd' | 'aej') => baixar(`/arquivos-fiscais/${tipo}/${emp}?inicio=${inicio}&fim=${fim}`) });

  return (
    <Cartao className="mt-6">
      <h2 className="font-semibold">Arquivos para a fiscalização (Portaria 671)</h2>
      <p className="mt-1 text-sm text-texto-suave">
        AFD: marcações feitas pelo aplicativo e pelo navegador (o sistema atua como REP-P), com hash encadeado. AEJ: jornada tratada de todos os colaboradores (até 62 dias).
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <Selecao rotulo="Empresa" value={emp ?? ''} onChange={(e) => setEmpresaId(e.target.value)}>
          {empresas.map((e) => (
            <option key={e.id} value={e.id}>{e.razaoSocial}</option>
          ))}
        </Selecao>
        <Campo rotulo="De" type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} />
        <Campo rotulo="Até" type="date" value={fim} onChange={(e) => setFim(e.target.value)} />
      </div>
      {cfg && (!cfg.inpi || !cfg.desenvolvedor) && (
        <p className="mt-3 rounded-genck bg-amber-50 p-3 text-sm text-amber-800">
          Falta configurar no servidor {[!cfg.inpi && 'o número de registro do programa no INPI (REP_P_INPI)', !cfg.desenvolvedor && 'o CNPJ e o e-mail do desenvolvedor (DESENVOLVEDOR_DOC e DESENVOLVEDOR_EMAIL)'].filter(Boolean).join(' e ')}.
          Os arquivos saem com esses campos zerados até lá.
        </p>
      )}
      {baixarArquivo.error && <p className="mt-3 text-sm text-red-600">{(baixarArquivo.error as Error).message}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Botao variante="secundario" disabled={!emp || baixarArquivo.isPending} onClick={() => baixarArquivo.mutate('afd')}>
          <Download size={16} /> Baixar AFD
        </Botao>
        <Botao variante="secundario" disabled={!emp || baixarArquivo.isPending} onClick={() => baixarArquivo.mutate('aej')}>
          <Download size={16} /> Baixar AEJ
        </Botao>
      </div>
      <p className="mt-3 text-xs text-texto-suave">A assinatura digital (arquivo .p7s com certificado ICP-Brasil da empresa) ainda é feita fora do sistema.</p>
    </Cartao>
  );
}
