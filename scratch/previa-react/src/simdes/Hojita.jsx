import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react'
import { XIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useEscalaTexto } from './escala'

/**
 * Hojita, la mascota de SIMDES. Es la hoja del logo hecha personaje:
 *  - Una hoja de verdad (punta, base y nervadura central). La mitad que da al
 *    sol es más clara y la divide la nervadura, como en una hoja real.
 *  - La cara vive en la panza de la hoja: ojos grandes con brillo, boca y
 *    cejas en tinta oscura (se leen en los dos temas y en 24 px).
 *  - Dos bracitos que son hojitas: saludan, señalan lo que explica y se tapan
 *    los ojos cuando escribes una contraseña. El tallito es su piecito.
 *  - Quieta casi siempre (respira y parpadea a destiempo). Se mueve cuando tú
 *    haces algo: la tocas (se aplasta y rebota), cambia lo que dice (salta) o
 *    escribes (te mira). Las siete caras son las de la app (utils/mascota.js).
 */
// Silueta erguida y redonda, como la campana y la bolsa de devl: punta arriba, panza abajo.
const CUERPO = 'M33 3 C41 9 54 20 54 36 C54 49.5 44.5 58 32 58 C19.5 58 10 49.5 10 36 C10 21 23 9.5 33 3 Z'
// El brillo de devl: una franja blanca translúcida del lado de la luz.
const BRILLO = 'M16.5 30 C17.5 21 23.5 14 30.5 9.5 C31.6 8.8 32.6 10.2 31.7 11.1 C26 16.5 21.6 23.2 20.4 31.2 C20.1 33.4 16.2 33.3 16.5 30 Z'
const OJO = { i: [25.5, 36], d: [38.5, 36] }
// Las caras de la app, dibujadas como devl: ojos de punto blanco, cejas y boca de trazo blanco.
const CARAS = {
  contento: { boca: 'M27 43 Q32 47 37 43' },
  feliz: { boca: 'M26 42.5 Q32 49.5 38 42.5', ojos: 'arco' },
  saludo: { boca: 'M26 42.5 Q32 49.5 38 42.5', guino: true },
  pensativo: { boca: 'M28.5 45 Q32 44.4 35.5 45', arriba: true, cejas: 'M21.5 30 L27.5 29.2 M36.5 29.2 L42.5 30' },
  preocupado: { boca: 'M27 45 Q29.5 43 32 45 Q34.5 47 37 45', cejas: 'M21.5 30.8 L27.5 29 M36.5 29 L42.5 30.8' },
  triste: { boca: 'M27.5 46.5 Q32 42.4 36.5 46.5', cejas: 'M21.5 29 L27.5 30.6 M36.5 30.6 L42.5 29', lagrima: true },
  sorprendido: { o: true, cejas: 'M21.5 29 Q24.5 27 27.5 28.6 M36.5 28.6 Q39.5 27 42.5 29' },
  // Las nuevas, para los momentos de la app:
  dormida: { ojos: 'cerrados', boca: 'M29.5 45 Q32 46.2 34.5 45', zzz: true },               // sin pendientes, de noche
  enamorada: { ojos: 'corazon', boca: 'M26 42.5 Q32 49.5 38 42.5', mejillas: true },          // propuesta aprobada
  festejando: { ojos: 'arco', abierta: true, mejillas: true, brazos: 'arriba', brillitos: true }, // instalación terminada
  acalorada: { boca: 'M27 44 Q32 47.5 37 44', lengua: true, sudor: true, cejas: 'M21.5 30.6 L27.5 29.4 M36.5 29.4 L42.5 30.6' }, // déficit alto, temporada seca
  mareada: { ojos: 'espiral', boca: 'M27 45 Q29.5 43 32 45 Q34.5 47 37 45' },                // el cálculo falló
  timida: { abajo: true, boca: 'M29 44.5 Q32 46 35 44.5', mejillas: true, brazos: 'juntos' }, // sin parcelas todavía
}
export const ANIMO_DE = { success: 'feliz', warning: 'preocupado', info: 'pensativo', error: 'triste' }
// Los bracitos: dónde se pegan al cuerpo y cómo se ponen en cada postura
// (ángulo en grados; 0 = la hojita apunta hacia arriba).
const BRAZO = { i: [11, 41], d: [53, 41] }
const POSTURA = {
  reposo: { i: { rotate: -128 }, d: { rotate: 128 } },
  saludo: { i: { rotate: -128 }, d: { rotate: [14, 50, 14] } },
  derecha: { i: { rotate: -128 }, d: { rotate: 86 } },
  izquierda: { i: { rotate: -86 }, d: { rotate: 128 } },
  arriba: { i: { rotate: -128 }, d: { rotate: 18 } },
  abajo: { i: { rotate: -128 }, d: { rotate: 168 } },
  tapada: { i: { x: 9, y: 2, rotate: 64 }, d: { x: -9, y: 2, rotate: -64 } },
  festejo: { i: { rotate: [-20, -40, -20] }, d: { rotate: [20, 40, 20] } },
  juntos: { i: { x: 8, y: 6, rotate: 150 }, d: { x: -8, y: 6, rotate: -150 } },
}

export const Hojita = forwardRef(function Hojita({ animo = 'contento', tam = 40, mirar = null, tapada = false, señala = null, sombra = true, onClick, className }, ref) {
  const c = CARAS[animo] ?? CARAS.contento
  const reduce = useReducedMotion()
  const caja = useRef(null)
  tam = tam * useEscalaTexto() // crece con el tamaño de texto de Preferencias
  const grad = useId().replace(/:/g, '')
  const [parpado, setParpado] = useState(false)
  const px = useSpring(0, { stiffness: 170, damping: 18 })
  const py = useSpring(0, { stiffness: 170, damping: 18 })
  const sx = useMotionValue(1), sy = useMotionValue(1)
  const sombraEscala = useTransform(sy, [0.84, 1, 1.14], [1.18, 1, 0.78])
  const saltar = () => {
    if (reduce) return
    animate(sy, [1, 0.84, 1.1, 0.98, 1], { duration: 0.55, ease: 'easeOut' })
    animate(sx, [1, 1.12, 0.94, 1.01, 1], { duration: 0.55, ease: 'easeOut' })
  }
  useImperativeHandle(ref, () => ({ saltar }))
  const previo = useRef(animo)
  useEffect(() => { if (previo.current !== animo) { previo.current = animo; saltar() } }) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (reduce) return
    let t
    const ciclo = () => { t = setTimeout(() => { setParpado(true); setTimeout(() => setParpado(false), 110); ciclo() }, 2600 + Math.random() * 3800) }
    ciclo()
    return () => clearTimeout(t)
  }, [reduce])
  const apuntar = (x, y) => {
    const r = caja.current?.getBoundingClientRect()
    if (!r) return
    const dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2)
    const d = Math.hypot(dx, dy) || 1
    px.set((dx / d) * Math.min(1.6, d / 60)); py.set((dy / d) * Math.min(1.3, d / 60))
  }
  useEffect(() => { if (mirar) apuntar(mirar.x, mirar.y) }) // eslint-disable-line react-hooks/exhaustive-deps

  const postura = tapada ? 'tapada' : señala ?? (c.brazos === 'arriba' ? 'festejo' : c.brazos === 'juntos' ? 'juntos' : animo === 'saludo' ? 'saludo' : 'reposo')
  const blanco = { fill: 'none', stroke: 'white', strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round' }
  const ojo = (k) => {
    const [x, y0] = OJO[k], y = c.arriba ? y0 - 1 : y0
    // Feliz (y el guiño) entrecierran los ojos en arco, como la campana de devl dormida.
    if (c.ojos === 'arco' || (c.guino && k === 'd')) return <path key={k} d={`M${x - 3.6} ${y + 1} Q${x} ${y - 3.2} ${x + 3.6} ${y + 1}`} {...blanco} strokeWidth="2.8" />
    if (c.ojos === 'cerrados') return <path key={k} d={`M${x - 3.4} ${y} Q${x} ${y + 2.6} ${x + 3.4} ${y}`} {...blanco} strokeWidth="2.4" />
    if (c.ojos === 'corazon') return (
      <motion.path key={k} d={`M${x} ${y + 3.4} C${x - 5.2} ${y} ${x - 3.6} ${y - 4.2} ${x} ${y - 1.8} C${x + 3.6} ${y - 4.2} ${x + 5.2} ${y} ${x} ${y + 3.4} Z`} fill="var(--color-rose-400)" stroke="white" strokeWidth="1.2"
        animate={reduce ? undefined : { scale: [1, 1.18, 1] }} transition={{ duration: 0.9, repeat: Infinity }} style={{ transformBox: 'fill-box', originX: 0.5, originY: 0.5 }} />)
    if (c.ojos === 'espiral') return (
      <motion.path key={k} d={`M${x} ${y} m-0.6 0 a0.6 0.6 0 1 1 1.2 0 a1.6 1.6 0 1 1 -3 0 a2.6 2.6 0 1 1 5 0 a3.4 3.4 0 1 1 -6.6 0`} {...blanco} strokeWidth="1.5"
        animate={reduce ? undefined : { rotate: 360 }} transition={{ duration: 1.6, repeat: Infinity, ease: 'linear' }} style={{ transformBox: 'fill-box', originX: 0.5, originY: 0.5 }} />)
    if (c.abajo) return (
      <g key={k}>
        <ellipse cx={x} cy={y} rx="3.6" ry="4" fill="white" />
        <circle cx={x + (k === 'i' ? 0.8 : -0.8)} cy={y + 1.6} r="2.2" fill="var(--hj-tinta)" />
      </g>
    )
    return (
      <g key={k}>
        <motion.ellipse cx={x} cy={y} rx="3.6" ry="4" initial={false} animate={{ ry: parpado ? 0.45 : 4 }} transition={{ duration: 0.07 }} fill="white" />
        {!parpado && (
          <motion.g style={{ x: px, y: py }}>
            <circle cx={x} cy={y + (c.arriba ? -1.2 : 0.4)} r="2.3" fill="var(--hj-tinta)" />
            <circle cx={x + 0.9} cy={y + (c.arriba ? -2 : -0.5)} r="0.8" fill="white" />
          </motion.g>
        )}
      </g>
    )
  }
  const brazo = (k) => {
    const [x, y] = BRAZO[k], p = POSTURA[postura][k]
    const repite = ((postura === 'saludo' && k === 'd') || postura === 'festejo') && !reduce
    return (
      <g key={`brazo-${k}`} transform={`translate(${x} ${y})`}>
        <motion.g initial={false} animate={{ x: 0, y: 0, ...p }} transition={repite ? { duration: 0.9, repeat: Infinity, ease: 'easeInOut' } : { type: 'spring', stiffness: 300, damping: 17 }}>
          <path d="M0 0 C4 -2.4 5.6 -10.5 0 -15 C-5.6 -10.5 -4 -2.4 0 0 Z" fill={`url(#${grad})`} />
          <path d="M-1.2 -3 C-2.4 -6.5 -2 -10 -0.4 -12.4" fill="none" stroke="white" strokeOpacity="0.3" strokeWidth="1.1" strokeLinecap="round" />
        </motion.g>
      </g>
    )
  }
  const Raiz = onClick ? motion.button : motion.span
  return (
    <Raiz ref={caja} type={onClick ? 'button' : undefined} onClick={(e) => { saltar(); onClick?.(e) }} aria-hidden={onClick ? undefined : 'true'}
      whileHover={onClick && !reduce ? { y: -1.5 } : undefined}
      className={cn('relative inline-block shrink-0 [--hj-hi:var(--color-lime-300)] [--hj:var(--color-green-500)] [--hj-deep:var(--color-green-700)] [--hj-tinta:var(--color-green-950)] dark:[--hj-hi:var(--color-lime-300)] dark:[--hj:var(--color-green-500)] dark:[--hj-deep:var(--color-green-800)]', onClick && 'cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}
      style={{ width: tam, height: tam }}>
      <motion.svg viewBox="0 0 64 64" className="relative size-full overflow-visible" style={{ scaleX: sx, scaleY: sy, transformOrigin: '47% 95%' }}
        animate={reduce ? undefined : { scaleY: [1, 1.022, 1] }} transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}>
        <defs>
          <linearGradient id={grad} x1="0.15" x2="0.85" y1="0" y2="1">
            <stop offset="0" stopColor="var(--hj-hi)" /><stop offset="0.55" stopColor="var(--hj)" /><stop offset="1" stopColor="var(--hj-deep)" />
          </linearGradient>
        </defs>
        {/* La sombra que respira (la de los dibujos de devl) */}
        {sombra && <motion.ellipse cx="32" cy="62.5" rx="16" ry="2.3" className="fill-foreground/10" style={{ scaleX: sombraEscala, transformBox: 'fill-box', originX: 0.5 }} />}
        <path d="M32 57 Q31.5 60 29 62.5" fill="none" stroke="var(--hj-deep)" strokeWidth="2.8" strokeLinecap="round" />
        <path d={CUERPO} fill={`url(#${grad})`} />
        <path d={BRILLO} fill="white" fillOpacity="0.22" />
        {/* La nervadura, apenas: blanca y translúcida, de la base a la punta por fuera de la cara */}
        <path d="M33 4.5 Q32 11 32.4 18" fill="none" stroke="white" strokeOpacity="0.35" strokeWidth="1.4" strokeLinecap="round" />
        {(c.ojos === 'arco' || c.guino || c.mejillas || tapada) && <g fill="var(--color-rose-300)" opacity="0.7"><ellipse cx="19.5" cy="42" rx="3" ry="1.9" /><ellipse cx="44.5" cy="42" rx="3" ry="1.9" /></g>}
        {!tapada && <>{ojo('i')}{ojo('d')}</>}
        {tapada && <g {...blanco} strokeWidth="2.4"><path d="M22.5 36.5 Q25.5 38.4 28.5 36.5" /><path d="M35.5 36.5 Q38.5 38.4 41.5 36.5" /></g>}
        {c.cejas && !tapada && <path d={c.cejas} {...blanco} strokeWidth="2" />}
        {c.boca && <motion.path d={c.boca} initial={false} animate={{ d: tapada ? CARAS.contento.boca : c.boca }} transition={{ type: 'spring', stiffness: 260, damping: 20 }} {...blanco} />}
        {c.o && !tapada && <motion.ellipse cx="32" cy="45" rx="2.6" ry="3.2" fill="white" initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 400, damping: 14 }} style={{ transformBox: 'fill-box', originX: 0.5, originY: 0.5 }} />}
        {c.lagrima && !tapada && <motion.path d="M41 39.5 q-1.8 2.9 0 4 q1.8 -1.1 0 -4Z" fill="var(--color-sky-300)" animate={reduce ? undefined : { y: [0, 3.5, 0], opacity: [1, 1, 0.4] }} transition={{ duration: 2.4, repeat: Infinity }} />}
        {c.abierta && <g><path d="M26 42 Q32 52 38 42 Z" fill="var(--hj-tinta)" stroke="white" strokeWidth="1.6" strokeLinejoin="round" /><path d="M28.5 46.5 Q32 44.8 35.5 46.5 Q32 49.6 28.5 46.5 Z" fill="var(--color-rose-400)" /></g>}
        {c.lengua && <path d="M30.2 45.6 Q32 50 33.8 45.6 Z" fill="var(--color-rose-400)" />}
        {c.sudor && <motion.path d="M47 22 q-2.2 3.6 0 5 q2.2 -1.4 0 -5Z" fill="var(--color-sky-300)" stroke="white" strokeWidth="0.8"
          animate={reduce ? undefined : { y: [0, 6, 6], opacity: [0, 1, 0] }} transition={{ duration: 1.8, repeat: Infinity, ease: 'easeIn' }} />}
        {c.zzz && !reduce && [0, 1, 2].map((n) => (
          <motion.text key={n} x={48 + n * 5} y={22 - n * 6} className="fill-green-700 font-semibold dark:fill-lime-300" style={{ fontSize: 6 + n * 2 }}
            animate={{ opacity: [0, 1, 0], y: [0, -5] }} transition={{ duration: 2.6, delay: n * 0.8, repeat: Infinity }}>z</motion.text>
        ))}
        {c.brillitos && !reduce && [[8, 14], [56, 12], [58, 30]].map(([x, y], n) => (
          <motion.path key={n} d={`M${x} ${y - 3} L${x + 0.9} ${y - 0.9} L${x + 3} ${y} L${x + 0.9} ${y + 0.9} L${x} ${y + 3} L${x - 0.9} ${y + 0.9} L${x - 3} ${y} L${x - 0.9} ${y - 0.9} Z`} fill="var(--color-amber-300)"
            animate={{ scale: [0, 1, 0], rotate: [0, 45] }} transition={{ duration: 1.2, delay: n * 0.35, repeat: Infinity }} style={{ transformBox: 'fill-box', originX: 0.5, originY: 0.5 }} />
        ))}
        {brazo('i')}{brazo('d')}
      </motion.svg>
    </Raiz>
  )
})

/**
 * Lo que dice Hojita: un globo que sale de ella, y ella señala hacia él con
 * un bracito. `lado` dice dónde queda ella respecto al globo.
 */
export function Consejo({ animo = 'pensativo', titulo, children, acciones, onCerrar, className, lado = 'izquierda', tam = 48 }) {
  const derecha = lado === 'derecha'
  return (
    <motion.div layout initial={{ opacity: 0, scale: 0.94, y: 6 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.94, y: 6 }}
      transition={{ type: 'spring', stiffness: 420, damping: 32 }} style={{ transformOrigin: derecha ? '100% 100%' : '0% 100%' }}
      className={cn('flex items-end gap-2', derecha && 'flex-row-reverse', className)}>
      <Hojita animo={animo} tam={tam} señala={derecha ? 'izquierda' : 'derecha'} />
      <div className={cn('relative mb-3 min-w-0 flex-1 rounded-2xl border bg-popover p-3.5 text-sm shadow-lg/5', derecha ? 'rounded-br-[6px]' : 'rounded-bl-[6px]')}>
        {onCerrar && <button type="button" onClick={onCerrar} aria-label="Cerrar el consejo de Hojita" className="absolute top-2 right-2 grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-accent"><XIcon className="size-3.5" /></button>}
        {titulo && <p className={cn('font-medium', onCerrar && 'pe-7')}>{titulo}</p>}
        <div className={cn('text-muted-foreground', titulo && 'mt-0.5')}>{children}</div>
        {acciones && <div className="mt-2.5 flex flex-wrap gap-2">{acciones}</div>}
      </div>
    </motion.div>
  )
}
