/** La mata de SIMDES: tallo, dos hojas y el elote en oro. */
export function Mata({ className = 'size-8' }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="var(--color-primary)" />
      <path d="M16 26V9" stroke="var(--color-primary-foreground)" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M16 17c-4-1-6-4-6-7 3 0 6 2 6 7Zm0 4c4-1 6-4 6-7-3 0-6 2-6 7Z" fill="var(--color-primary-foreground)" />
      <circle cx="16" cy="7" r="2" fill="var(--color-oro)" />
    </svg>
  )
}

export function Marca({ plegada }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <Mata className="size-8 shrink-0" />
      <span className={`grid leading-tight transition-opacity duration-150 ${plegada ? 'pointer-events-none opacity-0' : ''}`}>
        <b className="font-semibold text-[15px] tracking-tight">SIM<span className="text-primary">DES</span></b>
        <small className="text-muted-foreground text-xs">CICY, riego solar</small>
      </span>
    </span>
  )
}
