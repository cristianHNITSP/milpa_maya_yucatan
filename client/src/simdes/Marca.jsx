import { useId } from 'react'

/**
 * El ícono de SIMDES: Hojita, la mascota, sosteniendo una gota de agua en una milpa con sol. Es la misma
 * ilustración del favicon (public/favicon.svg); con colores propios, así se ve igual en claro y en oscuro.
 * `tecnico`: lleva en la esquina un medidor en oro, la insignia del equipo técnico.
 */
export function Mata({ className = 'size-8', tecnico = false }) {
  const u = useId().replace(/:/g, '')
  const k = Object.fromEntries(['cielo', 'hoja', 'oro', 'agua', 'lomaA', 'lomaB', 'marco'].map((n) => [n, `${n}-${u}`]))
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
          <linearGradient id={k.cielo} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#CFE6EE"/><stop offset="1" stopColor="#F1F5EA"/></linearGradient>
          <linearGradient id={k.hoja} x1="0.15" x2="0.85" y1="0" y2="1"><stop offset="0" stopColor="#BEF264"/><stop offset="0.55" stopColor="#22C55E"/><stop offset="1" stopColor="#15803D"/></linearGradient>
          <linearGradient id={k.oro} x1="0.2" x2="0.8" y1="0" y2="1"><stop offset="0" stopColor="#FBE38A"/><stop offset="0.55" stopColor="#E2BE4E"/><stop offset="1" stopColor="#B98F1C"/></linearGradient>
          <linearGradient id={k.agua} x1="0.2" x2="0.8" y1="0" y2="1"><stop offset="0" stopColor="#9BD6F2"/><stop offset="0.6" stopColor="#3B9CCB"/><stop offset="1" stopColor="#1F6E93"/></linearGradient>
          <linearGradient id={k.lomaA} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#B9E7C8"/><stop offset="1" stopColor="#8FD0A6"/></linearGradient>
          <linearGradient id={k.lomaB} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#7DB95C"/><stop offset="1" stopColor="#4C7A26"/></linearGradient>
          <clipPath id={k.marco}><rect width="64" height="64" rx="16"/></clipPath>
        </defs>
        <g clipPath={`url(#${k.marco})`}>
          <rect width="64" height="64" fill={`url(#${k.cielo})`}/>
          <circle cx="16" cy="14" r="6.6" fill={`url(#${k.oro})`}/>
          <path d="M11.6 12.2 C12.4 9.6 14.6 8.2 17 8.2" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="1.4" strokeLinecap="round"/>
          <path d="M0 44 C14 37 30 38 44 43 C52 46 58 45 64 42 L64 64 L0 64 Z" fill={`url(#${k.lomaA})`}/>
          <path d="M0 52 C16 46 34 47 64 53 L64 64 L0 64 Z" fill={`url(#${k.lomaB})`}/>
          <path d="M6 61 C22 53 40 54 58 60" fill="none" stroke="#fff" strokeOpacity="0.16" strokeWidth="1.4" strokeLinecap="round"/>
          <ellipse cx="27" cy="55.4" rx="11" ry="2" fill="#15401A" fillOpacity="0.22"/>
          <g transform="translate(7.6 17) scale(0.6)">
            <path d="M32 57 Q31.5 60 29 62.5" fill="none" stroke="#15803D" strokeWidth="2.8" strokeLinecap="round"/>
            <g transform="translate(11 41) rotate(-128)"><path d="M0 0 C4 -2.4 5.6 -10.5 0 -15 C-5.6 -10.5 -4 -2.4 0 0 Z" fill={`url(#${k.hoja})`}/></g>
            <path d="M33 3 C41 9 54 20 54 36 C54 49.5 44.5 58 32 58 C19.5 58 10 49.5 10 36 C10 21 23 9.5 33 3 Z" fill={`url(#${k.hoja})`}/>
            <path d="M16.5 30 C17.5 21 23.5 14 30.5 9.5 C31.6 8.8 32.6 10.2 31.7 11.1 C26 16.5 21.6 23.2 20.4 31.2 C20.1 33.4 16.2 33.3 16.5 30 Z" fill="#fff" fillOpacity="0.22"/>
            <path d="M33 4.5 Q32 11 32.4 18" fill="none" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.4" strokeLinecap="round"/>
            <g fill="#FDA4AF" opacity="0.7"><ellipse cx="19.5" cy="42" rx="3" ry="1.9"/><ellipse cx="44.5" cy="42" rx="3" ry="1.9"/></g>
            <ellipse cx="25.5" cy="36" rx="3.6" ry="4" fill="#fff"/><circle cx="25.5" cy="36.4" r="2.3" fill="#052E16"/><circle cx="26.4" cy="35.5" r="0.8" fill="#fff"/>
            <ellipse cx="38.5" cy="36" rx="3.6" ry="4" fill="#fff"/><circle cx="38.5" cy="36.4" r="2.3" fill="#052E16"/><circle cx="39.4" cy="35.5" r="0.8" fill="#fff"/>
            <path d="M26 42.5 Q32 49.5 38 42.5" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round"/>
            <g transform="translate(53 41) rotate(38)"><path d="M0 0 C4 -2.4 5.6 -10.5 0 -15 C-5.6 -10.5 -4 -2.4 0 0 Z" fill={`url(#${k.hoja})`}/></g>
          </g>
          <path d="M47.4 20.5 C50.8 24.6 53.2 27.6 53.2 31 C53.2 34.4 50.6 37 47.4 37 C44.2 37 41.6 34.4 41.6 31 C41.6 27.6 44 24.6 47.4 20.5 Z" fill={`url(#${k.agua})`}/>
          <path d="M44.6 29.6 C44.8 27.8 45.8 26.4 47 25.2" fill="none" stroke="#fff" strokeOpacity="0.65" strokeWidth="1.5" strokeLinecap="round"/>
          <path d="M55 19 l1 2.4 l2.4 1 l-2.4 1 l-1 2.4 l-1 -2.4 l-2.4 -1 l2.4 -1 Z" fill="#fff" fillOpacity="0.9"/>
          <path d="M38 24 l0.7 1.6 l1.6 0.7 l-1.6 0.7 l-0.7 1.6 l-0.7 -1.6 l-1.6 -0.7 l1.6 -0.7 Z" fill="#fff" fillOpacity="0.75"/>
        </g>
      
      {tecnico && (
        <g>
          <circle cx="51" cy="51" r="13" fill="var(--oro)" stroke="var(--barra, var(--background))" strokeWidth="4" />
          <path d="M44.8 54.4a6.8 6.8 0 1 1 12.4 0" fill="none" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" />
          <path d="M51 53.2l3.2-4.4" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" />
        </g>
      )}
    </svg>
  )
}

/**
 * El sello de la barra: la silueta de Hojita en plano (hoja blanca, ojos y sonrisa en el color primario, un
 * punto de oro) sobre el verde de la app. La ilustración completa (la milpa, el sol, la gota) se ve bien
 * grande, en el acceso, y en el favicon; a 28 o 32 px dentro de la barra se vuelve ruido, y ahí manda la
 * silueta. `tecnico`: lleva en la esquina el medidor en oro del equipo técnico.
 */
export function Sello({ className = 'size-8', tecnico = false }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="var(--primary)" />
      <g transform="translate(6.4 6.4) scale(0.8)">
        <path d="M33 3 C41 9 54 20 54 36 C54 49.5 44.5 58 32 58 C19.5 58 10 49.5 10 36 C10 21 23 9.5 33 3 Z" fill="var(--primary-foreground)" />
        <path d="M33 6.5 Q32 15 32.4 25" fill="none" stroke="var(--primary)" strokeOpacity="0.28" strokeWidth="2" strokeLinecap="round" />
        <circle cx="25.5" cy="38" r="3.1" fill="var(--primary)" />
        <circle cx="38.5" cy="38" r="3.1" fill="var(--primary)" />
        <path d="M26.5 45 Q32 50.5 37.5 45" fill="none" stroke="var(--primary)" strokeWidth="2.6" strokeLinecap="round" />
      </g>
      <circle cx="51.5" cy="13" r="5" fill="var(--oro)" />
      {tecnico && (
        <g>
          <circle cx="51" cy="51" r="13" fill="var(--oro)" stroke="var(--barra, var(--background))" strokeWidth="4" />
          <path d="M44.8 54.4a6.8 6.8 0 1 1 12.4 0" fill="none" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" />
          <path d="M51 53.2l3.2-4.4" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" />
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
