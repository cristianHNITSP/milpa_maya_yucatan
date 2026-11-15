/**
 * La mata de SIMDES: tallo, dos hojas y el elote en oro (es también el favicon).
 * `tecnico`: lleva en la esquina un medidor en oro, la insignia del equipo técnico.
 */
export function Mata({ className = 'size-8', tecnico = false }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="var(--primary)" />
      <path d="M16 26V9" stroke="var(--primary-foreground)" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M16 17c-4-1-6-4-6-7 3 0 6 2 6 7Zm0 4c4-1 6-4 6-7-3 0-6 2-6 7Z" fill="var(--primary-foreground)" />
      <circle cx="16" cy="7" r="2" fill="var(--oro)" />
      {tecnico && (
        <g>
          <circle cx="25.5" cy="25.5" r="6.5" fill="var(--oro)" stroke="var(--barra, var(--background))" strokeWidth="2" />
          <path d="M22.4 27.2a3.4 3.4 0 1 1 6.2 0" fill="none" stroke="var(--primary)" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M25.5 26.6l1.6-2.2" stroke="var(--primary)" strokeWidth="1.5" strokeLinecap="round" />
        </g>
      )}
    </svg>
  )
}

/** Debajo del nombre, para quién es esta SIMDES. */
export const SUBTITULO = { tecnico: 'Equipo técnico', admin: 'Administración', superadmin: 'Administración', invitado: 'Sin cuenta, de prueba' }
export const subtituloDe = (rol) => SUBTITULO[rol] ?? 'Riego solar para tu milpa'

/** El nombre: SIMDES con su «MX». */
export function Nombre() {
  return <b className="flex items-baseline gap-1 font-semibold text-[15px] tracking-tight">SIM<span className="-ms-1 text-primary">DES</span><span className="rounded bg-primary/12 px-1 font-semibold text-[9px] text-primary leading-[14px] tracking-wide">MX</span></b>
}
