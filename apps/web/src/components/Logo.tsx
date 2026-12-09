/** Marca Genck Ponto. Substitua por /brand/genck-logo-*.webp quando os arquivos oficiais forem adicionados. */
export function Logo({ claro = false }: { claro?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 64 64" className="h-9 w-9 shrink-0" aria-hidden>
        <rect width="64" height="64" rx="14" fill={claro ? '#ffffff' : '#2044D6'} />
        <path d="M44 22a15 15 0 1 0 2 15H33v-7h21" fill="none" stroke={claro ? '#2044D6' : '#ffffff'} strokeWidth="7" strokeLinecap="round" />
      </svg>
      <div className="leading-none">
        <div className={`font-display text-lg font-bold tracking-wide ${claro ? 'text-white' : 'text-genck-600'}`}>GENCK</div>
        <div className={`text-[10px] font-semibold tracking-[0.3em] ${claro ? 'text-ciano' : 'text-texto-suave'}`}>PONTO</div>
      </div>
    </div>
  );
}
