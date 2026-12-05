import { useId, useRef } from 'react'
import { motion, useInView, useReducedMotion } from 'motion/react'
import { Kbd } from '@/components/coss/kbd'
import { useModoEntrada } from '@/lib/modoEntrada'
import { cn } from '@/lib/utils'

/**
 * Los gestos de las guías, dibujados y en bucle (el estilo de «Marcar» de la guía del trazo: fondo verde
 * suave, trazo oro, el dedo o el cursor que lo hace). Baratos: SVG con transform y opacidad; se detienen
 * fuera de la vista y con «reducir movimiento» se quedan en su cuadro final.
 *
 *   <GestoGuia tipo="acercar" tactil={movil} className="h-28" />
 *
 * `tipo`: marcar (tocar cada esquina) · tocar (un toque o clic) · acercar (pellizco o rueda) · mover
 * (arrastrar el mapa) · girar (dos dedos girando, o clic derecho con el ratón) · pintar (arrastrar sobre
 * varios mecates) · mantener (dejar presionado).
 * `tactil`: el dedo o el cursor del ratón. Si no se dice, sale del modo de entrada real (lib/modoEntrada.js),
 * no del ancho de la pantalla.
 *
 * `GestoModo` (abajo) dibuja el gesto que le toca a la persona y, con teclado, las teclas que lo hacen.
 */
const ETIQUETA = {
  marcar: 'Toca cada esquina de tu terreno en el mapa',
  tocar: 'Un toque en el mapa',
  acercar: 'Para acercar el mapa',
  mover: 'Arrastra el mapa para moverlo',
  girar: 'Para girar e inclinar el mapa',
  pintar: 'Arrastra sobre varios mecates para pintarlos',
  mantener: 'Deja presionado hasta que salga el menú',
}
const ORO = 'var(--oro)'
const CAJA = { transformBox: 'fill-box', transformOrigin: 'center' }

function Fondo() {
  return (
    <>
      <rect width="100" height="100" rx="10" fill="color-mix(in srgb, var(--success) 10%, var(--card))" />
      {[[14, 14, 7], [90, 44, 6], [62, 92, 8], [8, 58, 5], [50, 52, 3]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill="color-mix(in srgb, var(--success) 32%, transparent)" />)}
    </>
  )
}

/** El dedo (la punta en 0,0). */
const Dedo = () => (
  <path d="M0 0 c-1.2 0 -2.2 1 -2.2 2.2 v7.5 l-1.6 -1.4 c-1 -0.8 -2.4 -0.6 -3 0.4 c-0.5 0.8 -0.4 1.8 0.2 2.5 l5.2 6.3 c1 1.2 2.4 1.9 4 1.9 h3.5 c3 0 5.4 -2.4 5.4 -5.4 v-5.2 c0 -1.1 -0.9 -2 -2 -2 c-0.4 0 -0.8 0.1 -1.1 0.3 c-0.3 -0.9 -1.1 -1.5 -2 -1.5 c-0.5 0 -1 0.2 -1.3 0.5 c-0.4 -0.7 -1.1 -1.1 -1.9 -1.1 c-0.3 0 -0.6 0.1 -0.9 0.2 v-2.5 c0 -1.2 -1 -2.2 -2.3 -2.2 z"
    fill="var(--card)" stroke="var(--foreground)" strokeWidth="0.9" strokeLinejoin="round" />
)
/** El cursor del ratón (la punta en 0,0). */
const Cursor = () => <path d="M0 0 L0 15 L3.9 11.6 L6.6 17.6 L9.4 16.3 L6.7 10.4 L11.6 10.2 Z" fill="var(--card)" stroke="var(--foreground)" strokeWidth="1" strokeLinejoin="round" />
const Puntero = ({ tactil }) => (tactil ? <Dedo /> : <Cursor />)

/** Un pedazo de mapa con una parcela (para acercar y mover), recortado a su recuadro. */
function Mapita({ clip, children }) {
  return (
    <g clipPath={`url(#${clip})`}>
      {children}
    </g>
  )
}
const Parcela = () => (
  <>
    {[20, 40, 60, 80].map((v) => <path key={v} d={`M${v} 8 V92 M8 ${v} H92`} stroke="color-mix(in srgb, var(--success) 30%, transparent)" strokeWidth="0.8" />)}
    <path d="M36 38 L64 34 L68 62 L40 66 Z" fill="color-mix(in srgb, var(--oro) 16%, transparent)" stroke={ORO} strokeWidth="1.8" strokeLinejoin="round" />
  </>
)

export function GestoGuia({ tipo = 'marcar', tactil: tactilProp, className }) {
  const modo = useModoEntrada()
  const tactil = tactilProp ?? modo.tactil
  const ref = useRef(null)
  const dentro = useInView(ref, { amount: 0.1 })
  const reducir = useReducedMotion()
  const vivo = dentro && !reducir
  const clip = useId().replace(/:/g, '')
  // En vivo, los fotogramas; quieto (fuera de la vista o sin movimiento), el cuadro final.
  const A = (cuadros, fin) => (vivo ? cuadros : fin)
  const bucle = (T, times, ease = 'easeInOut') => (vivo ? { duration: T, times, repeat: Infinity, ease } : { duration: 0 })
  const T = 4.6
  let cuerpo = null

  if (tipo === 'marcar') {
    const P = [[24, 30], [74, 22], [80, 70], [30, 78]]
    const t = P.map((_, i) => 0.06 + i * 0.16)
    cuerpo = (
      <>
        <motion.path d={`M${P.map((q) => q.join(' ')).join(' L')} Z`} fill="color-mix(in srgb, var(--oro) 16%, transparent)" stroke={ORO} strokeWidth="1.8" strokeLinejoin="round"
          initial={false} animate={A({ pathLength: [0, 0, 1, 1, 0], fillOpacity: [0, 0, 0, 1, 0] }, { pathLength: 1, fillOpacity: 1 })} transition={bucle(5.2, [0, 0.08, 0.72, 0.9, 1])} />
        {P.map(([x, y], i) => (
          <g key={i}>
            <motion.circle cx={x} cy={y} r="3.2" fill="var(--background)" stroke={ORO} strokeWidth="1.6" style={CAJA} initial={false}
              animate={A({ scale: [0, 0, 1, 1, 0] }, { scale: 1 })} transition={bucle(5.2, [0, t[i], t[i] + 0.04, 0.9, 1], 'linear')} />
            {vivo && <motion.circle cx={x} cy={y} r="3" fill="none" stroke={ORO} strokeWidth="0.8" style={CAJA}
              animate={{ scale: [1, 1, 3.2, 3.2], opacity: [0, 0.9, 0, 0] }} transition={bucle(5.2, [0, t[i], t[i] + 0.12, 1], 'linear')} />}
          </g>
        ))}
        <motion.g initial={false} animate={A({ x: [P[0][0], ...P.map((q) => q[0]), P[0][0]], y: [P[0][1] + 14, ...P.map((q) => q[1]), P[0][1] + 14] }, { x: P[3][0], y: P[3][1] })} transition={bucle(5.2, [0, ...t, 1])}>
          <Puntero tactil={tactil} />
        </motion.g>
      </>
    )
  } else if (tipo === 'tocar') {
    cuerpo = (
      <>
        <path d="M30 70 Q50 60 74 72 M24 34 Q50 40 78 28" fill="none" stroke="color-mix(in srgb, var(--success) 35%, transparent)" strokeWidth="1.4" strokeLinecap="round" />
        {vivo && <motion.circle cx="50" cy="50" r="4" fill="none" stroke={ORO} strokeWidth="1.2" style={CAJA} animate={{ scale: [0.6, 0.6, 4.4, 4.4], opacity: [0, 0.9, 0, 0] }} transition={bucle(T / 2, [0, 0.3, 0.75, 1], 'easeOut')} />}
        <motion.circle cx="50" cy="50" r="3.6" fill={ORO} stroke="var(--background)" strokeWidth="1.2" style={CAJA} initial={false}
          animate={A({ scale: [0, 0, 1, 1, 0] }, { scale: 1 })} transition={bucle(T / 2, [0, 0.28, 0.4, 0.92, 1], 'easeOut')} />
        <motion.g initial={false} animate={A({ x: [64, 50, 50, 50, 64], y: [78, 50, 52, 50, 78] }, { x: 50, y: 50 })} transition={bucle(T / 2, [0, 0.26, 0.32, 0.9, 1])}>
          <Puntero tactil={tactil} />
        </motion.g>
      </>
    )
  } else if (tipo === 'acercar') {
    const escala = A({ scale: [1, 1, 1.7, 1.7, 1] }, { scale: 1.7 })
    cuerpo = (
      <>
        <defs><clipPath id={clip}><rect x="6" y="6" width="88" height="88" rx="8" /></clipPath></defs>
        <Mapita clip={clip}>
          <motion.g style={{ transformOrigin: '52px 50px' }} initial={false} animate={escala} transition={bucle(T, [0, 0.12, 0.55, 0.85, 1])}><Parcela /></motion.g>
        </Mapita>
        {tactil ? (
          <>
            {[[-1, [40, 52], [24, 40]], [1, [60, 52], [76, 66]]].map(([k, de, a]) => (
              <motion.g key={k} initial={false} animate={A({ x: [de[0], de[0], a[0], a[0], de[0]], y: [de[1], de[1], a[1], a[1], de[1]] }, { x: a[0], y: a[1] })} transition={bucle(T, [0, 0.12, 0.55, 0.85, 1])}>
                <g transform="scale(0.8)"><Dedo /></g>
              </motion.g>
            ))}
          </>
        ) : (
          // Ratón: la rueda gira hacia el frente y el mapa se acerca.
          <g transform="translate(70 56)">
            <rect x="0" y="0" width="17" height="28" rx="8.5" fill="var(--card)" stroke="var(--foreground)" strokeWidth="1" />
            <path d="M0 11 H17 M8.5 0 V11" stroke="var(--foreground)" strokeWidth="0.8" fill="none" />
            <motion.rect x="6.8" y="3" width="3.4" height="6" rx="1.7" fill={ORO} initial={false} animate={A({ y: [3, 3, 1.2, 3.4, 1.2, 3], opacity: [1, 1, 0.5, 1, 0.5, 1] }, { y: 3 })} transition={bucle(T, [0, 0.1, 0.25, 0.4, 0.55, 0.62], 'linear')} />
          </g>
        )}
      </>
    )
  } else if (tipo === 'mover') {
    const x = A({ x: [0, 0, -22, -22, 0] }, { x: -22 })
    cuerpo = (
      <>
        <defs><clipPath id={clip}><rect x="6" y="6" width="88" height="88" rx="8" /></clipPath></defs>
        <Mapita clip={clip}>
          <motion.g initial={false} animate={x} transition={bucle(T, [0, 0.12, 0.6, 0.85, 1])}><Parcela /></motion.g>
        </Mapita>
        <motion.g initial={false} animate={A({ x: [64, 64, 42, 42, 64], y: [74, 74, 74, 74, 74] }, { x: 42, y: 74 })} transition={bucle(T, [0, 0.12, 0.6, 0.85, 1])}>
          <Puntero tactil={tactil} />
        </motion.g>
        {/* La flecha de hacia dónde se arrastra */}
        <path d="M60 88 H34 m5 -4 l-5 4 l5 4" fill="none" stroke={ORO} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" opacity="0.9" />
      </>
    )
  } else if (tipo === 'girar') {
    // El mapa gira y lo que lo gira (dos dedos, o el ratón con su botón derecho) gira con él.
    const giro = A({ rotate: [0, 0, -38, -38, 0] }, { rotate: -38 })
    const tr = bucle(T, [0, 0.12, 0.6, 0.85, 1])
    const eje = { transformOrigin: '50px 50px' }
    cuerpo = (
      <>
        <defs><clipPath id={clip}><rect x="6" y="6" width="88" height="88" rx="8" /></clipPath></defs>
        <Mapita clip={clip}>
          <motion.g style={eje} initial={false} animate={giro} transition={tr}><Parcela /></motion.g>
        </Mapita>
        {tactil ? (
          <motion.g style={eje} initial={false} animate={giro} transition={tr}>
            <g transform="translate(30 58) scale(0.8)"><Dedo /></g>
            <g transform="translate(70 40) scale(0.8)"><Dedo /></g>
          </motion.g>
        ) : (
          <g transform="translate(70 56)">
            <rect x="0" y="0" width="17" height="28" rx="8.5" fill="var(--card)" stroke="var(--foreground)" strokeWidth="1" />
            <path d="M8.5 0 a8.5 8.5 0 0 1 8.5 8.5 V11 H8.5 Z" fill={ORO} />
            <path d="M0 11 H17 M8.5 0 V11" stroke="var(--foreground)" strokeWidth="0.8" fill="none" />
          </g>
        )}
      </>
    )
  } else if (tipo === 'pintar') {
    const celdas = [[0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [1, 1], [2, 1], [3, 1]]
    cuerpo = (
      <>
        {celdas.map(([c, f]) => (
          <motion.rect key={`${c}${f}`} x={14 + c * 18} y={30 + f * 18} width="17" height="17" rx="2.5" stroke="color-mix(in srgb, var(--success) 60%, transparent)" strokeWidth="0.8" initial={false}
            animate={A({ fill: ['var(--card)', 'var(--card)', 'var(--oro)', 'var(--oro)', 'var(--card)'] }, { fill: f === 0 ? 'var(--oro)' : 'var(--card)' })}
            transition={bucle(T, f === 0 ? [0, 0.1 + c * 0.1, 0.17 + c * 0.1, 0.9, 1] : [0, 0.97, 0.98, 0.99, 1], 'linear')} />
        ))}
        <motion.g initial={false} animate={A({ x: [20, 20, 70, 70, 20], y: [44, 44, 44, 44, 44] }, { x: 70, y: 44 })} transition={bucle(T, [0, 0.08, 0.5, 0.9, 1], 'linear')}>
          <Puntero tactil={tactil} />
        </motion.g>
      </>
    )
  } else if (tipo === 'mantener') {
    cuerpo = (
      <>
        <circle cx="42" cy="46" r="9" fill="none" stroke="color-mix(in srgb, var(--oro) 28%, transparent)" strokeWidth="2.2" />
        <motion.circle cx="42" cy="46" r="9" fill="none" stroke={ORO} strokeWidth="2.2" strokeLinecap="round" style={{ rotate: -90, ...CAJA }} initial={false}
          animate={A({ pathLength: [0, 0, 1, 1, 0] }, { pathLength: 1 })} transition={bucle(T, [0, 0.08, 0.5, 0.9, 1], 'linear')} />
        {/* El menú que sale al terminar de llenarse */}
        <motion.g initial={false} style={{ transformBox: 'fill-box', transformOrigin: '0% 50%' }} animate={A({ scale: [0, 0, 1, 1, 0], opacity: [0, 0, 1, 1, 0] }, { scale: 1, opacity: 1 })} transition={bucle(T, [0, 0.5, 0.58, 0.9, 1], 'easeOut')}>
          {[0, 1, 2].map((k) => <rect key={k} x="56" y={32 + k * 11} width="30" height="8.5" rx="4.2" fill="var(--card)" stroke={k === 0 ? ORO : 'var(--border)'} strokeWidth="1" />)}
        </motion.g>
        <g transform="translate(42 46)">
          <motion.g initial={false} animate={A({ y: [4, 0, 0, 0, 4] }, { y: 0 })} transition={bucle(T, [0, 0.08, 0.5, 0.9, 1])}>
            <Puntero tactil={tactil} />
          </motion.g>
        </g>
      </>
    )
  }

  return (
    <motion.svg ref={ref} viewBox="0 0 100 100" className={className} role="img" aria-label={ETIQUETA[tipo] ?? ETIQUETA.marcar}>
      <Fondo />
      {cuerpo}
    </motion.svg>
  )
}

// Las teclas de cada gesto, con un pulso que va de una a otra (solo mientras se ven).
const TECLAS_GESTO = {
  mover: [['←', '↑', '↓', '→']],
  acercar: [['+', '−']],
  girar: [['Shift'], ['←', '→', '↑', '↓']],
}
function Teclas({ filas }) {
  const ref = useRef(null)
  const dentro = useInView(ref, { amount: 0.1 })
  const reducir = useReducedMotion()
  return (
    <span ref={ref} className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1">
      {filas.map((fila, f) => (
        <span key={f} className="inline-flex items-center gap-1">
          {f > 0 && <span className="text-muted-foreground text-xs">+</span>}
          {fila.map((t, j) => {
            const k = filas.slice(0, f).flat().length + j
            return (
              <motion.span key={t} className="inline-flex" initial={false}
                animate={dentro && !reducir ? { scale: [1, 1, 1.25, 1, 1] } : { scale: 1 }}
                transition={{ duration: 2.8, times: [0, 0.06, 0.14, 0.24, 1], repeat: Infinity, delay: k * 0.3 }}>
                <Kbd className="h-6 min-w-6 text-sm">{t}</Kbd>
              </motion.span>
            )
          })}
        </span>
      ))}
    </span>
  )
}

/**
 * El gesto que le toca a la persona: el dedo (táctil), el ratón, y las teclas si usa teclado o está en una
 * computadora. `mini`: solo el dibujo, llenando su caja (la tira compacta de la guía).
 */
export function GestoModo({ gesto = 'mover', mini = false, className }) {
  const modo = useModoEntrada()
  const teclas = !mini && (modo.teclado || !modo.tactil) ? TECLAS_GESTO[gesto] : null
  return (
    <div className={cn('flex flex-col items-center', !mini && 'gap-2', className)}>
      <GestoGuia tipo={gesto} tactil={modo.tactil} className={mini ? 'size-full' : 'mx-auto h-24 w-24'} />
      {teclas && <Teclas filas={teclas} />}
    </div>
  )
}
