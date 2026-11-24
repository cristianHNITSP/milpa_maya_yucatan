/**
 * Dibujos del campo al estilo de las ilustraciones de devl (degradados suaves, brillo arriba a la
 * izquierda, sombra al pie): los cultivos (maíz, calabaza, frijol y una planta para los demás) y el
 * corte de la tierra con la mancha de agua de un gotero. Los cultivos salen como TEXTO SVG para usarse
 * igual en la chincheta del asistente (DOM), en la imagen del mapa grande y en la paleta del paso 2.
 */
import { motion } from 'motion/react'
import { useId } from 'react'

/** Qué dibujo le toca a un cultivo del catálogo, por su nombre. */
export const tipoCultivo = (nombre = '') => (/ma[ií]z|milpa|elote/i.test(nombre) ? 'maiz' : /calabaz/i.test(nombre) ? 'calabaza' : /frijol|ib[eé]s|jud[ií]a/i.test(nombre) ? 'frijol' : 'planta')

/** El dibujo de un cultivo en un cuadro de 32×32 (texto SVG; `p` hace únicos los ids de degradado). */
export function iconoCultivoSvg(nombre, p = 'c') {
  const t = tipoCultivo(nombre)
  if (t === 'maiz') {
    const granos = []
    for (let f = 0; f < 6; f++) for (let c = 0; c < 3; c++) {
      const x = 13.2 + c * 2.8 + (f % 2) * 0.7, y = 6.8 + f * 2.7
      granos.push(`<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="1.25" ry="1.15" fill="url(#${p}g)"/>`)
    }
    return `<defs>
<linearGradient id="${p}m" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#ffe27a"/><stop offset="1" stop-color="#f2a91d"/></linearGradient>
<radialGradient id="${p}g" cx="0.35" cy="0.3" r="0.8"><stop offset="0" stop-color="#fff3b8"/><stop offset="0.55" stop-color="#ffcf3f"/><stop offset="1" stop-color="#e59a12"/></radialGradient>
<linearGradient id="${p}h" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#a7dc5c"/><stop offset="1" stop-color="#3f8f2a"/></linearGradient>
</defs>
<ellipse cx="16" cy="29" rx="7" ry="1.6" fill="#000" opacity="0.14"/>
<path d="M16 3.5c4.2 0 5.6 5 5.6 10.6S19.8 25 16 25s-5.6-5.3-5.6-10.9S11.8 3.5 16 3.5Z" fill="url(#${p}m)"/>
${granos.join('')}
<path d="M9.2 27.6c-1.6-6.2-.4-11.8 2.6-15.4.6 4.6 2.2 9 5.4 13.8-2.7 1.6-5.4 2-8 1.6Z" fill="url(#${p}h)"/>
<path d="M22.8 27.6c1.6-6.2.4-11.8-2.6-15.4-.6 4.6-2.2 9-5.4 13.8 2.7 1.6 5.4 2 8 1.6Z" fill="url(#${p}h)" opacity="0.92"/>
<path d="M13.1 7.2c.8-1.9 2-2.7 3.1-2.9" stroke="#fff" stroke-width="1.1" stroke-linecap="round" fill="none" opacity="0.75"/>`
  }
  if (t === 'calabaza') {
    return `<defs>
<radialGradient id="${p}c" cx="0.38" cy="0.32" r="0.75"><stop offset="0" stop-color="#ffb46a"/><stop offset="0.6" stop-color="#f07a22"/><stop offset="1" stop-color="#c4520f"/></radialGradient>
<linearGradient id="${p}t" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#9fd35a"/><stop offset="1" stop-color="#3d8a2b"/></linearGradient>
</defs>
<ellipse cx="16" cy="29" rx="9" ry="1.6" fill="#000" opacity="0.14"/>
<path d="M16 10.5c-2.2-1.4-6-1.6-8.6.9-3.4 3.2-3.4 10.6.6 13.9 2.4 2 5.6 2.2 8 1.3 2.4.9 5.6.7 8-1.3 4-3.3 4-10.7.6-13.9-2.6-2.5-6.4-2.3-8.6-.9Z" fill="url(#${p}c)"/>
<path d="M16 11v15.6M11.6 11.2c-1.8 4.2-1.8 10.2.4 15M20.4 11.2c1.8 4.2 1.8 10.2-.4 15" stroke="#b9470c" stroke-width="0.9" fill="none" opacity="0.5"/>
<path d="M15.2 11.2c.2-3 1-4.8 2.6-6" stroke="#4d7a25" stroke-width="2" stroke-linecap="round" fill="none"/>
<path d="M18 6.4c2.6-1.8 5.4-1.4 6.8.4-2 1.8-4.6 2.2-6.8-.4Z" fill="url(#${p}t)"/>
<ellipse cx="11.2" cy="15.4" rx="1.6" ry="3" fill="#fff" opacity="0.32" transform="rotate(18 11.2 15.4)"/>`
  }
  if (t === 'frijol') {
    return `<defs>
<linearGradient id="${p}v" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#b4e06a"/><stop offset="1" stop-color="#4c9a2e"/></linearGradient>
<radialGradient id="${p}b" cx="0.35" cy="0.3" r="0.8"><stop offset="0" stop-color="#b98be8"/><stop offset="0.6" stop-color="#7d4fbf"/><stop offset="1" stop-color="#4f2c86"/></radialGradient>
</defs>
<ellipse cx="16" cy="29" rx="9" ry="1.6" fill="#000" opacity="0.14"/>
<path d="M6.5 21.5C8 12 15.5 5.2 25.2 4.6c1 .1 1.2 1 .4 1.6-8 4-12.6 10.4-14.2 17.4-.3 1.3-1.6 1.9-2.8 1.4l-1.2-.5c-.8-.4-1.1-1.4-.9-3Z" fill="url(#${p}v)"/>
<path d="M11 17.4c1.6-3.4 4-6.4 7.4-8.6" stroke="#e8f7c8" stroke-width="1" stroke-linecap="round" fill="none" opacity="0.6"/>
<ellipse cx="17.6" cy="22.8" rx="4.2" ry="3" fill="url(#${p}b)" transform="rotate(-18 17.6 22.8)"/>
<ellipse cx="24" cy="20.4" rx="3.6" ry="2.6" fill="url(#${p}b)" transform="rotate(14 24 20.4)"/>
<ellipse cx="16.4" cy="21.6" rx="1.2" ry="0.7" fill="#fff" opacity="0.55" transform="rotate(-18 16.4 21.6)"/>
<ellipse cx="23" cy="19.4" rx="1" ry="0.6" fill="#fff" opacity="0.55" transform="rotate(14 23 19.4)"/>`
  }
  return `<defs><linearGradient id="${p}l" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#b6e36b"/><stop offset="1" stop-color="#3f8f2a"/></linearGradient></defs>
<ellipse cx="16" cy="29" rx="7" ry="1.6" fill="#000" opacity="0.14"/>
<path d="M16 28V14" stroke="#4d7a25" stroke-width="2" stroke-linecap="round"/>
<path d="M16 17c-6.5.4-10.4-3.6-10-9.6 6.2-.4 10 3.4 10 9.6Z" fill="url(#${p}l)"/>
<path d="M16 15c.4-6.4 4.8-10.4 11-10-.2 6.4-4.6 10.2-11 10Z" fill="url(#${p}l)"/>
<path d="M9 10.4c1.8.4 3.4 1.6 4.4 3.4" stroke="#fff" stroke-width="1" stroke-linecap="round" fill="none" opacity="0.55"/>`
}

/** El ícono de un cultivo como componente (paleta del paso 2, tarjetas). */
export function IconoCultivo({ nombre, className }) {
  const p = `ic${useId().replace(/[^a-z0-9]/gi, '')}`
  return <svg viewBox="0 0 32 32" className={className} aria-hidden="true" dangerouslySetInnerHTML={{ __html: iconoCultivoSvg(nombre, p) }} />
}

// Cada tierra: tamaño y cuántos granos, y la forma de la mancha de agua de un gotero (ancho, hondo):
// angosta y honda en arena, ancha y somera en barro (calculos/desde_parcela.py, ancho mojado por textura).
// Por `clave` del catálogo, no por id: el id es de serie y cambia de una base a otra. `semilla`: la de los granos.
const TIERRAS_DIBUJO = {
  arenoso: { semilla: 1, grano: 3.4, granos: 16, bulbo: [9, 22], tono: ['#e8c48a', '#c99a55'] },
  franco_arenoso: { semilla: 12, grano: 2.7, granos: 24, bulbo: [12, 19], tono: ['#d9ae74', '#b8854a'] },
  franco: { semilla: 2, grano: 2.1, granos: 36, bulbo: [15, 16], tono: ['#c89a64', '#9e7140'] },
  franco_arcilloso: { semilla: 13, grano: 1.6, granos: 52, bulbo: [18.5, 13], tono: ['#b7845a', '#8a5b37'] },
  arcilloso: { semilla: 3, grano: 1.2, granos: 70, bulbo: [22, 10.5], tono: ['#a1704d', '#73492e'] },
}

/** ¿Tiene dibujo esta tierra (por clave)? Para no pintar un recuadro vacío donde no lo hay. */
export const hayDibujoTierra = (clave) => clave in TIERRAS_DIBUJO

/** El corte de una tierra (su `clave`) con su mancha de agua, al estilo devl. `activo`: la mancha crece. */
export function DibujoTierra({ clave, activo }) {
  const u = useId().replace(/[^a-z0-9]/gi, '')
  const t = TIERRAS_DIBUJO[clave]
  if (!t) return null
  let semilla = t.semilla * 131
  const azar = () => { semilla = (semilla * 9301 + 49297) % 233280; return semilla / 233280 }
  const granos = Array.from({ length: t.granos }, () => [6 + azar() * 108, 26 + azar() * 40, 0.7 + azar() * 0.5])
  return (
    <svg viewBox="0 0 120 72" className="size-full" aria-hidden="true">
      <defs>
        <linearGradient id={`${u}cielo`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="color-mix(in srgb, var(--info) 14%, var(--card))" /><stop offset="1" stopColor="var(--card)" /></linearGradient>
        <linearGradient id={`${u}suelo`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={t.tono[0]} /><stop offset="1" stopColor={t.tono[1]} /></linearGradient>
        <radialGradient id={`${u}grano`} cx="0.35" cy="0.3" r="0.8"><stop offset="0" stopColor="#fff" stopOpacity="0.55" /><stop offset="0.35" stopColor={t.tono[1]} /><stop offset="1" stopColor="#4a2f1c" /></radialGradient>
        <radialGradient id={`${u}agua`} cx="0.5" cy="0.15" r="0.9"><stop offset="0" stopColor="var(--agua)" stopOpacity="0.85" /><stop offset="0.7" stopColor="var(--agua)" stopOpacity="0.45" /><stop offset="1" stopColor="var(--agua)" stopOpacity="0" /></radialGradient>
        <linearGradient id={`${u}hoja`} x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#b6e36b" /><stop offset="1" stopColor="#3f8f2a" /></linearGradient>
        <clipPath id={`${u}corte`}><rect x="2" y="20" width="116" height="50" rx="9" /></clipPath>
      </defs>
      <rect width="120" height="72" fill={`url(#${u}cielo)`} />
      <g clipPath={`url(#${u}corte)`}>
        <rect x="2" y="20" width="116" height="50" fill={`url(#${u}suelo)`} />
        {granos.map(([x, y, s], k) => <circle key={k} cx={x} cy={y} r={t.grano * s} fill={`url(#${u}grano)`} opacity={0.85} />)}
        <motion.ellipse cx="60" cy={21 + t.bulbo[1] / 2} rx={t.bulbo[0]} ry={t.bulbo[1]} fill={`url(#${u}agua)`}
          initial={false} animate={activo ? { scale: [0.55, 1.08, 1] } : { scale: 1 }} transition={{ duration: 1 }} style={{ transformOrigin: '60px 21px' }} />
        <rect x="2" y="20" width="116" height="5" fill="#000" opacity="0.08" />
      </g>
      {/* El pasto de la orilla, la manguera con su gotero y una plantita. */}
      <path d="M2 21c8-2 14 1 22-1s14 1 22-.5 14 1.2 22-.5 14 1 22-.8 14 1 26-.2v3H2Z" fill="color-mix(in srgb, var(--success) 70%, #2f6b22)" opacity="0.9" />
      <rect x="40" y="15.5" width="40" height="4" rx="2" fill="color-mix(in srgb, var(--foreground) 70%, transparent)" />
      <rect x="44" y="16.2" width="10" height="1.1" rx="0.55" fill="#fff" opacity="0.35" />
      <motion.path d="M60 20.5c1.6 2.4 1.6 3.6 0 4.2-1.6-.6-1.6-1.8 0-4.2Z" fill="var(--agua)"
        animate={{ y: [0, 4, 0], opacity: [1, 0.2, 1] }} transition={{ duration: 1.8, repeat: Infinity, ease: 'easeIn' }} />
      <path d="M92 20V12" stroke="#4d7a25" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M92 14.5c-4.6.2-7.2-2.4-6.9-6.6 4.3-.3 6.9 2.4 6.9 6.6Z" fill={`url(#${u}hoja)`} />
      <path d="M92 13c.3-4.4 3.3-7.1 7.6-6.9-.2 4.4-3.2 7-7.6 6.9Z" fill={`url(#${u}hoja)`} />
    </svg>
  )
}
