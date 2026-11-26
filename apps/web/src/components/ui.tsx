import { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

export function Botao({ variante = 'primario', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: 'primario' | 'secundario' | 'fantasma' }) {
  const estilos = {
    primario: 'bg-genck-600 text-white hover:bg-genck-700 shadow-sm',
    secundario: 'bg-white text-texto border border-borda hover:bg-fundo',
    fantasma: 'text-texto-suave hover:bg-fundo',
  }[variante];
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed ${estilos} ${className}`}
      {...p}
    />
  );
}

export function Campo({ rotulo, erro, className = '', ...p }: InputHTMLAttributes<HTMLInputElement> & { rotulo: string; erro?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-xs font-medium text-texto-suave">{rotulo}</span>
      <input
        className="w-full rounded-genck border border-borda bg-white px-3 py-2.5 text-sm outline-none transition focus:border-genck-600 focus:ring-4 focus:ring-genck-600/10"
        {...p}
      />
      {erro && <span className="mt-1 block text-xs text-red-600">{erro}</span>}
    </label>
  );
}

export function Selecao({ rotulo, children, className = '', ...p }: SelectHTMLAttributes<HTMLSelectElement> & { rotulo: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-xs font-medium text-texto-suave">{rotulo}</span>
      <select
        className="w-full rounded-genck border border-borda bg-white px-3 py-2.5 text-sm outline-none focus:border-genck-600 focus:ring-4 focus:ring-genck-600/10"
        {...p}
      >
        {children}
      </select>
    </label>
  );
}

export function Cartao({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-genck border border-borda bg-white p-5 shadow-sm ${className}`}>{children}</div>;
}

export function Titulo({ titulo, subtitulo, acoes }: { titulo: string; subtitulo?: string; acoes?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{titulo}</h1>
        {subtitulo && <p className="mt-1 text-sm text-texto-suave">{subtitulo}</p>}
      </div>
      {acoes}
    </div>
  );
}

export function Selo({ children, cor = 'cinza' }: { children: ReactNode; cor?: 'cinza' | 'azul' | 'verde' | 'vermelho' | 'amarelo' }) {
  const c = {
    cinza: 'bg-fundo text-texto-suave',
    azul: 'bg-genck-50 text-genck-700',
    verde: 'bg-emerald-50 text-emerald-700',
    vermelho: 'bg-red-50 text-red-700',
    amarelo: 'bg-amber-50 text-amber-700',
  }[cor];
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${c}`}>{children}</span>;
}

export function Modal({ aberto, titulo, onFechar, children }: { aberto: boolean; titulo: string; onFechar(): void; children: ReactNode }) {
  if (!aberto) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-marinho/60 p-4" onClick={onFechar}>
      <div className="max-h-[90vh] w-full max-w-2xl overflow-auto rounded-genck bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="mb-4 text-lg font-semibold">{titulo}</h2>
        {children}
      </div>
    </div>
  );
}

export function Vazio({ children }: { children: ReactNode }) {
  return <div className="py-10 text-center text-sm text-texto-suave">{children}</div>;
}
