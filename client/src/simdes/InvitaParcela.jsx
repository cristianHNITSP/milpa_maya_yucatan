import { useMemo } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { PlusIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { Hojita } from '@/simdes/Hojita'
import { cn } from '@/lib/utils'

// Lo que ve quien aún no tiene parcelas al abrir el buscador del mapa: el gesto real (tocar cuatro esquinas
// y que se cierre el contorno), una invitación y los pueblos de por aquí para empezar a mirar.

// Pueblos de Yucatán para «cerca de donde miras» (de ahí salen los cuatro más cercanos al centro del mapa).
const PUEBLOS = [
  { nombre: 'Mérida', lng: -89.624, lat: 20.967 }, { nombre: 'Valladolid', lng: -88.202, lat: 20.689 }, { nombre: 'Tizimín', lng: -88.15, lat: 21.143 },
  { nombre: 'Izamal', lng: -89.018, lat: 20.934 }, { nombre: 'Progreso', lng: -89.663, lat: 21.283 }, { nombre: 'Ticul', lng: -89.537, lat: 20.395 },
  { nombre: 'Motul', lng: -89.283, lat: 21.095 }, { nombre: 'Tekax', lng: -89.288, lat: 20.204 }, { nombre: 'Peto', lng: -88.92, lat: 20.127 },
  { nombre: 'Oxkutzcab', lng: -89.419, lat: 20.304 },
]
export const pueblosCerca = (centro, n = 4) => {
  if (!centro) return PUEBLOS.slice(0, n)
  const d = (p) => (p.lng - centro.lng) ** 2 + (p.lat - centro.lat) ** 2
  return [...PUEBLOS].sort((a, b) => d(a) - d(b)).slice(0, n)
}

/* ¿Cómo se marca una parcela?
   Sobre el terreno (perspectiva oblicua, luz por caras: docs/metodologia-ilustraciones-pdf.md §4.1 y §4.2) un
   dedo toca cuatro esquinas, cada una deja su chincheta dorada (como las del asistente) y el contorno se va
   cerrando hasta llenarse. Dos vueltas y descansa en la parcela terminada: en reposo no hay nada en movimiento.
   Solo `transform` y `opacity`; los trazos crecen escalando la línea desde su esquina. */
const E = [[38, 77], [120, 79], [150, 60], [62, 56]] // las cuatro esquinas, sobre la cara de arriba del terreno
const T = [0.12, 0.26, 0.4, 0.54] // en qué momento del ciclo se toca cada una
const DURACION = 5.8
const SALIDA = [172, 102]
const ORIGEN = ['0% 0%', '0% 100%', '100% 100%', '100% 0%'] // desde qué esquina de su caja crece cada borde

// Las vueltas como UNA animación: cada propiedad lleva sus fotogramas del ciclo; la 1.ª vuelta se desvanece al final
// (`salida`) y la 2.ª se queda, así descansa con la parcela completa.
function pista(frames, salida) {
  const f1 = [...frames, [0.93, frames.at(-1)[1]], [0.99, salida]]
  const todos = [...f1.map(([t, v]) => [t / 2, v]), ...frames.map(([t, v]) => [(1 + t) / 2, v])]
  return { v: todos.map(([, v]) => v), t: todos.map(([t]) => t) }
}
function anim(props) {
  const initial = {}, animate = {}, transition = {}
  for (const [k, [frames, salida]] of Object.entries(props)) {
    const { v, t } = pista(frames, salida)
    initial[k] = v[0]
    animate[k] = v
    transition[k] = { duration: DURACION * 2, times: t, ease: 'linear' }
  }
  return { initial, animate, transition }
}
const esquina = (k) => anim({
  opacity: [[[0, 0], [T[k] - 0.005, 0], [T[k] + 0.02, 1]], 0],
  scale: [[[0, 0.2], [T[k] - 0.005, 0.2], [T[k] + 0.03, 1.25], [T[k] + 0.06, 1]], 0.2],
})
const onda = (k) => anim({
  opacity: [[[0, 0], [T[k] - 0.005, 0.55], [T[k] + 0.07, 0]], 0],
  scale: [[[0, 0.3], [T[k] - 0.005, 0.3], [T[k] + 0.07, 2.4]], 0.3],
})
// El borde k va de la esquina k a la siguiente; el 4.º cierra el contorno.
const borde = (k) => {
  const ini = k < 3 ? T[k + 1] - 0.03 : T[3] + 0.06
  return anim({ opacity: [[[0, 0], [ini, 0], [ini + 0.001, 1]], 0], scale: [[[0, 0], [ini, 0], [ini + 0.07, 1]], 0] })
}
const relleno = anim({ opacity: [[[0, 0], [T[3] + 0.13, 0], [T[3] + 0.22, 1]], 0] })
const dedo = anim({
  x: [[[0, SALIDA[0]], ...E.flatMap(([x], k) => [[T[k] - 0.05, x], [T[k] + 0.03, x]]), [0.74, SALIDA[0] - 12]], SALIDA[0] - 12],
  y: [[[0, SALIDA[1]], ...E.flatMap(([, y], k) => [[T[k] - 0.05, y], [T[k] + 0.03, y]]), [0.74, SALIDA[1] + 2]], SALIDA[1] + 2],
  opacity: [[[0, 0], [0.05, 1], [0.72, 1], [0.78, 0]], 0],
})
// El dedo se hunde un poco en cada toque.
const toque = anim({ scale: [[[0, 1], ...T.flatMap((t) => [[t - 0.02, 1], [t, 0.82], [t + 0.04, 1]])], 1] })

const PUNTOS = E.map((p) => p.join(',')).join(' ')
const filo = { stroke: 'color-mix(in srgb, black 70%, white)', strokeWidth: 0.8, strokeLinejoin: 'round' }
const PIN = 'M0 0C-3.4 -4 -5 -6 -5 -7.6a5 5 0 0 1 10 0C5 -6 3.4 -4 0 0z' // la punta en (0,0)

// El terreno como bloque con espesor: tierra con su capa de abajo y granos fijos, surcos en la cara de arriba, luz desde la
// izquierda (más clara a la izquierda, más oscura a la derecha) y sombra en el suelo. Todo estático: solo se mueve el trazo.
const mezcla = (c, p, con) => `color-mix(in srgb, ${c} ${p}%, ${con})`
const PUNTO = (t) => [10 + 40 * t, 84 - 34 * t] // el borde izquierdo de la cara de arriba, de 0 (frente) a 1 (fondo)
const SURCOS = Array.from({ length: 8 }, (_, i) => {
  const [x0, y0] = PUNTO(i / 8), [x1, y1] = PUNTO((i + 1) / 8)
  return `${x0},${y0} ${x0 + 130},${y0} ${x1 + 130},${y1} ${x1},${y1}`
})
// Granos de tierra (x, y, radio) en la cara del frente y en el costado; posiciones fijas, sin azar.
const GRANOS = [[16, 91, 0.7], [27, 95, 0.9], [38, 90, 0.6], [49, 96, 0.8], [58, 92, 0.7], [71, 95, 0.6], [83, 90, 0.9], [94, 94, 0.7], [105, 97, 0.6], [117, 91, 0.8], [128, 95, 0.7], [135, 92, 0.6], [22, 87, 0.5], [64, 87, 0.5], [99, 88, 0.5], [122, 87, 0.5]]
const GRANOS_LADO = [[146, 88, 0.6], [153, 85, 0.7], [160, 80, 0.6], [167, 76, 0.7], [173, 70, 0.6], [150, 94, 0.5], [165, 86, 0.5]]

function Terreno() {
  return (
    <>
      <defs>
        <linearGradient id="tp-luz" gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="180" y2="0">
          <stop offset="0" stopColor="white" stopOpacity="0.22" /><stop offset="0.55" stopColor="white" stopOpacity="0" /><stop offset="1" stopColor="black" stopOpacity="0.16" />
        </linearGradient>
        <linearGradient id="tp-frente" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="black" stopOpacity="0.1" /><stop offset="1" stopColor="black" stopOpacity="0.22" />
        </linearGradient>
      </defs>
      {/* La sombra que da el bloque sobre el suelo (a la derecha y abajo, de donde no llega la luz) */}
      <ellipse cx="108" cy="104" rx="92" ry="6" fill="black" opacity="0.1" />
      <ellipse cx="116" cy="103" rx="70" ry="3.6" fill="black" opacity="0.12" />
      {/* Costado derecho: oscuro, con su capa de arriba (tierra negra) y la de abajo */}
      <polygon points="140,100 180,66 180,50 140,84" fill={mezcla('var(--tierra)', 62, 'black')} {...filo} />
      <polygon points="140,88 180,54 180,50 140,84" fill={mezcla('var(--tierra)', 42, 'black')} />
      {GRANOS_LADO.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill={i % 2 ? 'black' : 'white'} opacity={i % 2 ? 0.22 : 0.18} />)}
      {/* Frente: capa de tierra negra y, debajo, el kancab más claro */}
      <polygon points="10,84 140,84 140,100 10,100" fill={mezcla('var(--tierra)', 88, 'white')} {...filo} />
      <rect x="10" y="84" width="130" height="4.5" fill={mezcla('var(--tierra)', 55, 'black')} />
      <rect x="10" y="84" width="130" height="16" fill="url(#tp-frente)" />
      {GRANOS.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill={i % 3 ? 'black' : 'white'} opacity={i % 3 ? 0.2 : 0.3} />)}
      {/* Cara de arriba: el verde con sus surcos (una franja sí, otra no) y la luz encima */}
      <polygon points="10,84 140,84 180,50 50,50" fill={mezcla('var(--primary)', 58, 'white')} {...filo} />
      {SURCOS.map((p, i) => <polygon key={i} points={p} fill={i % 2 ? mezcla('var(--tierra)', 38, 'transparent') : mezcla('var(--primary)', 34, 'transparent')} />)}
      <polygon points="10,84 140,84 180,50 50,50" fill="url(#tp-luz)" />
      <line x1="10.6" y1="83.6" x2="139.4" y2="83.6" stroke="white" strokeOpacity="0.55" strokeWidth="0.7" />
    </>
  )
}

export function TrazoDeParcela() {
  const calma = useReducedMotion()
  const fin = { opacity: 1, scale: 1 }
  const a = (cfg, fijo) => (calma ? { initial: false, animate: fijo } : cfg)
  return (
    <svg viewBox="0 38 200 76" role="img" aria-label="Se tocan las cuatro esquinas del terreno en el mapa y el contorno de la parcela se cierra" className="block h-auto w-full">
      <Terreno />
      <motion.polygon points={PUNTOS} fill="color-mix(in srgb, var(--primary) 26%, transparent)" {...a(relleno, { opacity: 1 })} />
      {E.map(([x, y], k) => {
        const [x2, y2] = E[(k + 1) % 4]
        return <motion.line key={`b${k}`} x1={x} y1={y} x2={x2} y2={y2} stroke="var(--primary)" strokeWidth="2.4" strokeLinecap="round" vectorEffect="non-scaling-stroke" style={{ transformOrigin: ORIGEN[k] }} {...a(borde(k), fin)} />
      })}
      {E.map(([x, y], k) => (
        <g key={`e${k}`} transform={`translate(${x} ${y})`}>
          <motion.circle r="5" fill="var(--oro)" {...a(onda(k), { opacity: 0, scale: 0.3 })} />
          <motion.g style={{ transformOrigin: '50% 100%' }} {...a(esquina(k), fin)}>
            <ellipse cx="2.6" cy="0.4" rx="4.6" ry="1.5" fill="black" opacity="0.28" />
            <path d={PIN} fill="var(--oro)" stroke="color-mix(in srgb, black 70%, white)" strokeWidth="0.9" strokeLinejoin="round" />
            <path d="M-3.6 -8.6a3.7 3.7 0 0 1 2.6 -3" fill="none" stroke="white" strokeOpacity="0.7" strokeWidth="0.9" strokeLinecap="round" />
            <circle cx="0" cy="-7.6" r="1.9" fill="white" />
          </motion.g>
        </g>
      ))}
      {!calma && (
        <motion.g {...dedo}>
          <motion.path d="M0 0V15L4.2 11.3L7.2 18L9.8 16.9L6.9 10.4H12.2Z" fill="black" stroke="white" strokeWidth="1.2" strokeLinejoin="round" {...toque} style={{ transformOrigin: '0% 0%' }} />
        </motion.g>
      )}
    </svg>
  )
}

// `irA` (pueblos para mirar) es opcional: sin él no hay «Cerca de donde miras» (Mis parcelas). `grande`: más aire y dibujo.
export function InvitaParcela({ abrirNueva, centro, irA, grande, deshabilitada }) {
  const pueblos = useMemo(() => pueblosCerca(centro?.()), [centro])
  return (
    <div className="grid gap-3 p-3">
      <div className={cn('mx-auto w-full', grande ? 'max-w-72' : 'max-w-60')}><TrazoDeParcela /></div>
      <div className="flex items-center gap-2.5">
        <Hojita tam={44} animo="contento" className="shrink-0" />
        <div className="min-w-0">
          <p className="font-semibold text-sm leading-tight">Aún no tienes parcelas</p>
        </div>
      </div>
      <Button className="w-full" onClick={abrirNueva} disabled={deshabilitada}><PlusIcon />Trazar mi primera parcela</Button>
      {irA && <div className="grid gap-1.5">
        <p className="px-0.5 text-muted-foreground text-xs">Cerca de donde miras</p>
        <div className="flex flex-wrap gap-1.5">
          {pueblos.map((p) => (
            <button key={p.nombre} type="button" onClick={() => irA({ lng: p.lng, lat: p.lat, zoom: 13.5, nombre: p.nombre })}
              className="h-8 rounded-full border bg-background px-3 font-medium text-xs outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring dark:bg-input/16">{p.nombre}</button>
          ))}
        </div>
      </div>}
    </div>
  )
}
