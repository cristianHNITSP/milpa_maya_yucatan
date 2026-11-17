/* Droplet Ring de devl.dev (https://devl.dev/r/droplet-ring.json), hecho MENÚ. Del original se conservan:
   el filtro goo, los resortes `launch`/`gather`, las gotas que se hinchan en la orilla del disco al
   brotar cada ficha, el giro de -20° al recogerse, el vaivén de las fichas ya en su sitio y los dos
   aros (el punteado y el fino junto al disco). Cambia lo que pide un menú: controlado (`abierto`), sin
   el ciclo automático de la demo, y CERRADO NO DEJA NADA (en la demo el disco se queda: aquí se quedaba
   un punto con el número encima de la hoja, reportado). Cada opción va en su ÁNGULO (grados, 0 = arriba,
   horario), así un menú de rumbos queda en su lugar.
   Vive sobre el MAPA (esquinas, equipo): el aro y las fichas son claros en los dos temas, como las
   chinchetas; en oscuro, el fondo del tema hacía un hueco negro sobre la foto. */
import { motion, useReducedMotion } from 'motion/react'
import { useId } from 'react'
import { cn } from '@/lib/utils'

const lanzar = { type: 'spring', stiffness: 170, damping: 15, mass: 0.9 }
const juntar = { type: 'spring', stiffness: 210, damping: 26 }
const ESCALON = 0.06 // devl usa 0.1 en su vitrina; en un menú se espera menos
const CLARO = 'color-mix(in srgb, var(--card) 8%, white)'
const TINTA = 'color-mix(in srgb, black 82%, white)'

/**
 * `opciones`: [{ clave, etiqueta, angulo, activa, titulo, color? }]; `centro`: lo que va en el disco (también
 * es una opción: `onCentro`). `tam`: lado del escenario en px.
 */
export function DropletRing({ abierto, opciones, centro, onElegir, onCentro, centroActivo = false, tituloCentro = 'Que lo elija Hojita', tam = 208, label = 'Menú', className }) {
  const filtro = `droplet-ring-goo-${useId().replace(/:/g, '')}`
  const calma = useReducedMotion()
  const radio = tam * 0.37, disco = Math.round(tam * 0.3), gota = Math.round(disco * 0.4), crece = disco / 2 - gota * 0.3
  const lugar = (a) => { const r = ((a - 90) * Math.PI) / 180; return { x: Math.cos(r) * radio, y: Math.sin(r) * radio } }
  const n = opciones.length
  const mov = (i) => (calma ? { duration: 0 } : abierto ? { ...lanzar, delay: i * ESCALON } : { ...juntar, delay: (n - i) * 0.03 })
  // El disco se va DESPUÉS de recoger las fichas (se las traga y desaparece).
  const irse = calma ? { duration: 0 } : { delay: n * 0.03 + 0.12, duration: 0.32, ease: 'easeIn' }
  return (
    <div role="menu" aria-label={label} aria-hidden={!abierto} className={cn('relative', abierto ? 'pointer-events-auto' : 'pointer-events-none', className)} style={{ width: tam, height: tam }}>
      <motion.svg aria-hidden className="absolute inset-0 size-full overflow-visible" style={{ color: TINTA }} initial={false}
        animate={{ opacity: abierto ? 1 : 0, scale: abierto || calma ? 1 : 0.8 }} transition={abierto ? { duration: 0.25 } : { duration: 0.2, delay: n * 0.02 }}>
        <circle cx={tam / 2} cy={tam / 2} r={radio + 26} fill="color-mix(in srgb, white 52%, transparent)" />
        <circle cx={tam / 2} cy={tam / 2} r={radio} fill="none" stroke="currentColor" strokeDasharray="3 7" strokeLinecap="round" strokeOpacity={0.32} />
        <circle cx={tam / 2} cy={tam / 2} r={disco / 2 + 14} fill="none" stroke="currentColor" strokeOpacity={0.14} />
      </motion.svg>
      <svg aria-hidden className="absolute size-0">
        <filter colorInterpolationFilters="sRGB" height="140%" id={filtro} width="140%" x="-20%" y="-20%">
          <feGaussianBlur in="SourceGraphic" result="blur" stdDeviation="7" />
          <feColorMatrix in="blur" result="goo" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10" />
          <feComposite in="SourceGraphic" in2="goo" operator="atop" />
        </filter>
      </svg>
      {/* El disco y las gotas que brotan de su orilla (líquido). */}
      <div aria-hidden className="absolute inset-0" style={{ filter: `url(#${filtro})` }}>
        <motion.div className="absolute top-1/2 left-1/2 rounded-full bg-primary" initial={false}
          animate={abierto ? { scale: calma ? 1 : [0, 1.06, 0.97, 1] } : { scale: 0 }}
          transition={abierto ? { duration: calma ? 0 : 0.55, ease: 'easeOut' } : irse}
          style={{ height: disco, width: disco, marginLeft: -disco / 2, marginTop: -disco / 2 }} />
        {opciones.map((o, i) => {
          const p = lugar(o.angulo), largo = Math.hypot(p.x, p.y) || 1, rim = { x: (p.x / largo) * crece, y: (p.y / largo) * crece }
          const quieta = calma || !abierto
          return (
            <motion.div key={`${o.clave}-${abierto}`} className="absolute top-1/2 left-1/2 rounded-full bg-primary" initial={false}
              animate={quieta ? { x: 0, y: 0, scale: 0 } : { x: [0, rim.x, 0], y: [0, rim.y, 0], scale: [0.6, 1, 0.6] }}
              transition={quieta ? { duration: 0 } : { delay: i * ESCALON, duration: 0.5, ease: ['easeOut', 'easeInOut'], times: [0, 0.26, 1] }}
              style={{ height: gota, width: gota, marginLeft: -gota / 2, marginTop: -gota / 2 }} />
          )
        })}
      </div>
      {/* Las opciones: brotan a su lugar del anillo con resorte, se mecen y, al cerrar, regresan girando. */}
      {opciones.map((o, i) => {
        const p = lugar(o.angulo)
        return (
          <motion.button key={o.clave} type="button" role="menuitemradio" aria-checked={Boolean(o.activa)} aria-label={o.titulo ?? (typeof o.etiqueta === 'string' ? o.etiqueta : undefined)} title={o.titulo} onClick={() => onElegir?.(o)} tabIndex={abierto ? 0 : -1}
            initial={false} animate={abierto ? { x: p.x, y: p.y, scale: 1, rotate: 0, opacity: 1 } : { x: 0, y: 0, scale: 0.35, rotate: -20, opacity: 0 }} transition={mov(i)}
            className="absolute top-1/2 left-1/2 -mt-[22px] -ml-[22px] size-11 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <motion.span animate={calma || !abierto ? { y: 0 } : { y: [0, -3, 0, 2, 0] }}
              transition={calma || !abierto ? { duration: 0.2 } : { delay: 0.8 + i * 0.2, duration: 4 + (i % 3) * 0.7, ease: 'easeInOut', repeat: Number.POSITIVE_INFINITY }}
              className={cn('grid size-full place-items-center rounded-[inherit] font-semibold text-xs shadow-md shadow-black/20 transition-[background-color,transform] duration-150 active:scale-90',
                o.color ? (o.activa ? 'ring-[3px] ring-white outline-2 outline-black/25' : 'ring-1 ring-black/15')
                  : o.activa ? 'bg-primary text-primary-foreground ring-2 ring-primary-foreground/70' : 'ring-1 ring-black/10')}
              // `color`: la ficha va de ese color (p. ej. el de cada zona de riego); la activa lleva un aro blanco.
              style={o.color ? { background: o.color, color: 'white' } : o.activa ? undefined : { background: CLARO, color: TINTA }}>
              {o.etiqueta}
            </motion.span>
          </motion.button>
        )
      })}
      <motion.button type="button" role="menuitemradio" aria-checked={centroActivo} onClick={onCentro} tabIndex={abierto ? 0 : -1} title={tituloCentro} aria-label={tituloCentro}
        initial={false} animate={{ opacity: abierto ? 1 : 0, scale: abierto || calma ? 1 : 0.4 }} transition={abierto ? { duration: 0.25, delay: calma ? 0 : 0.12 } : irse}
        className="absolute top-1/2 left-1/2 grid place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" style={{ width: disco, height: disco, marginLeft: -disco / 2, marginTop: -disco / 2 }}>
        {centro}
      </motion.button>
    </div>
  )
}
