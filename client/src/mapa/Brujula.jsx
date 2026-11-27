import { useRef, useState } from 'react'
import { AnimatePresence, motion, useMotionValue, useTransform } from 'motion/react'
import { BoxIcon, LocateFixedIcon, MinusIcon, PlusIcon } from 'lucide-react'
import { Compass } from '@/components/devl/not-found'
import { cn } from '@/lib/utils'
import { APRIETA } from '@/lib/resortes'
import { avisoError } from '@/lib/avisos'

const PUNTOS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO']
const sinPresion = 'touch-none select-none [-webkit-touch-callout:none] [-webkit-user-select:none]'
// Al presionar se hunde poco y rápido, y al soltar vuelve sin rebotar (pedido: el rebote blando y el
// crecer al pasar el cursor «parecía que respiraba»). El color al pasar lo pone su clase.
// Al soltar rebota (subamortiguado): se hunde y regresa pasándose un poco.
const RESORTE = { type: 'spring', stiffness: 700, damping: 14, mass: 0.5 }
const PRENSA = { whileTap: APRIETA, transition: RESORTE } // squash: más ancho y más bajo al apretar, rebota al soltar

/** Un botón de la columna del mapa, con el prensado líquido. */
export function BotonMapa({ className, children, ...props }) {
  return <motion.button type="button" {...PRENSA} {...props} className={cn('[-webkit-tap-highlight-color:transparent]', className)}>{children}</motion.button>
}

/**
 * Un botón que con un toque da un paso y, si se deja presionado, sigue (`seguido()` empieza y
 * devuelve con qué pararlo). Con el teclado (Enter/Espacio) da el paso.
 */
export function BotonMantener({ paso, seguido, className, children, ...props }) {
  const r = useRef({})
  const soltar = (dio) => {
    clearTimeout(r.current.espera)
    if (r.current.parar) r.current.parar()
    else if (dio && r.current.vivo) paso()
    r.current = {}
  }
  return (
    <motion.button type="button" {...PRENSA} {...props} className={cn(sinPresion, className)}
      onPointerDown={(e) => {
        if (e.button) return
        e.currentTarget.setPointerCapture?.(e.pointerId)
        r.current = { vivo: true, espera: setTimeout(() => { r.current.parar = seguido() }, 220) }
      }}
      onPointerUp={() => soltar(true)} onPointerCancel={() => soltar(false)}
      onClick={(e) => { if (e.detail === 0) paso() }}
      onContextMenu={(e) => e.preventDefault()}>
      {children}
    </motion.button>
  )
}

/**
 * La cámara del mapa en 3D, con la brújula de devl (not-found): la rosa gira con el mapa (el norte
 * siempre al norte) y se inclina en perspectiva igual que él. Arrastrarla de lado gira el mapa;
 * arriba o abajo, lo inclina (y dice los dos ángulos). Un toque lo regresa al norte y plano.
 *
 *   rumbo, inclinacion: MotionValues en grados    orientar(rumbo, inclinacion)    alNorte()
 */
export function Brujula({ rumbo, inclinacion, orientar, alNorte, className, variants }) {
  const rosa = useTransform(rumbo, (b) => -b)
  const ladeo = useTransform(inclinacion, (x) => x * 0.85) // casi el mismo ángulo: se lee como el mapa
  const aguja = useMotionValue(0)
  const r = useTransform(rumbo, (b) => {
    const g = Math.round(((b % 360) + 360) % 360)
    return `${g}° ${PUNTOS[Math.round(g / 45) % 8]}`
  })
  const i = useTransform(inclinacion, (x) => (x < 1 ? 'plano' : `${Math.round(x)}° inclinado`))
  const arrastre = useRef(null)
  const [moviendo, setMoviendo] = useState(false)
  return (
    <motion.div variants={variants} className="relative">
      <AnimatePresence>
        {moviendo && (
          <motion.span aria-hidden="true" initial={{ opacity: 0, x: 6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 6 }}
            className="pointer-events-none absolute top-1/2 right-full me-2 flex -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border bg-card px-2.5 py-1 font-medium text-xs tabular-nums shadow-sm">
            <motion.span>{r}</motion.span><span className="text-muted-foreground">·</span><motion.span className="text-muted-foreground">{i}</motion.span>
          </motion.span>
        )}
      </AnimatePresence>
      <motion.button type="button" {...PRENSA} aria-label="Cámara del mapa: arrastra de lado para girar y arriba o abajo para inclinar; toca para volver al norte y plano"
        className={cn(sinPresion, 'grid size-10 cursor-grab place-items-center rounded-full border bg-card p-0 shadow-sm active:cursor-grabbing', className)}
        onPointerDown={(e) => {
          if (e.button) return
          e.currentTarget.setPointerCapture?.(e.pointerId)
          arrastre.current = { x: e.clientX, y: e.clientY, b: rumbo.get(), p: inclinacion.get(), movio: false }
        }}
        onPointerMove={(e) => {
          const a = arrastre.current
          if (!a) return
          const dx = e.clientX - a.x, dy = e.clientY - a.y
          if (!a.movio && Math.hypot(dx, dy) < 4) return
          if (!a.movio) { a.movio = true; setMoviendo(true) }
          orientar(a.b - dx * 0.75, a.p - dy * 0.5) // a la derecha gira con el dedo; hacia arriba se inclina
        }}
        onPointerUp={() => { if (arrastre.current && !arrastre.current.movio) alNorte(); arrastre.current = null; setMoviendo(false) }}
        onPointerCancel={() => { arrastre.current = null; setMoviendo(false) }}
        onKeyDown={(e) => {
          const paso = { ArrowLeft: [15, 0], ArrowRight: [-15, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key]
          if (paso) { e.preventDefault(); orientar(rumbo.get() + paso[0], inclinacion.get() + paso[1]) }
          else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); alNorte() }
        }}>
        {/* Dos capas: la de fuera se inclina, la de dentro gira en su plano (en ese orden). */}
        {/* Filo oscuro y canto (sombra dura abajo): sobre un fondo claro se distingue, y al
            inclinarse el canto se ve como el grosor de un disco, así se lee cuánto está ladeada. */}
        <motion.span className="block size-full rounded-full shadow-[0_0_0_1.5px_color-mix(in_srgb,var(--foreground)_45%,transparent),0_3px_0_0_color-mix(in_srgb,var(--foreground)_38%,transparent)]" style={{ rotateX: ladeo, transformPerspective: 120 }}>
          {/* Acercada (×1.45, recortada al círculo): en 40 px la aguja de devl casi no se veía. */}
          <span className="block size-full overflow-hidden rounded-full">
            <motion.span className="block size-full scale-[1.45]" style={{ rotate: rosa }}><Compass angle={aguja} /></motion.span>
          </span>
        </motion.span>
      </motion.button>
    </motion.div>
  )
}

/** Los redondos del mapa con la misma textura que los botones de la app (coss/button.jsx); el encendido, con el relieve del principal. */
export const botonMapa = (activo) => cn('grid size-10 place-items-center rounded-full border shadow-sm transition-colors', activo ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-accent')

/**
 * Los botones de la columna del mapa, en UN solo orden para el mapa grande y el asistente de la parcela:
 * acercar, alejar, brújula, 3D, ubicar, `extra` y, al final, `final` (la lente de capas). Sin WebGL (mapa básico)
 * no hay brújula ni 3D: no harían nada. Devuelve [id, nodo]; `clase(activo)` es el estilo de cada redondo.
 */
export function botonesMapa({ mapaRef, rumbo, inclinacion, en3d = false, webgl = true, clase = botonMapa, variants, etiquetaUbicar = 'Mi ubicación', extra = [], final = [] }) {
  const m = () => mapaRef.current
  return [
    ['acercar', <BotonMantener key="acercar" variants={variants} aria-label="Acercar (déjalo presionado para seguir)" paso={() => m()?.acercar()} seguido={() => m()?.zoomSeguido(1) ?? (() => {})} className={clase(false)}><PlusIcon className="size-4" /></BotonMantener>],
    ['alejar', <BotonMantener key="alejar" variants={variants} aria-label="Alejar (déjalo presionado para seguir)" paso={() => m()?.alejar()} seguido={() => m()?.zoomSeguido(-1) ?? (() => {})} className={clase(false)}><MinusIcon className="size-4" /></BotonMantener>],
    ...(webgl ? [
      ['brujula', <Brujula key="brujula" variants={variants} rumbo={rumbo} inclinacion={inclinacion} orientar={(r, i) => m()?.orientar(r, i)} alNorte={() => m()?.alNorte()} />],
      // Plano o en 3D: inclinado se levantan edificios y puentes (y gasta más batería).
      ['3d', <BotonMapa key="3d" variants={variants} aria-pressed={en3d} aria-label={en3d ? 'Ver plano' : 'Ver en 3D'} onClick={() => m()?.inclinar()} className={clase(en3d)}>
        {en3d ? <b className="font-semibold text-[11px]">2D</b> : <BoxIcon className="size-4" />}
      </BotonMapa>],
    ] : []),
    ['ubicar', <BotonMapa key="ubicar" variants={variants} aria-label={etiquetaUbicar} onClick={() => m()?.ubicar().catch((e) => avisoError(e?.message ?? e))} className={clase(false)}><LocateFixedIcon className="size-4" /></BotonMapa>],
    ...extra,
    ...final,
  ]
}

/** La columna: sus botones llegan uno tras otro con rebote (BROTE) y quedan CENTRADOS en un mismo eje aunque la lente (48 px) sea más ancha. */
export function ColumnaMapa({ children, className }) {
  return (
    <motion.div initial="oculto" animate="visible" variants={{ visible: { transition: { staggerChildren: 0.035, delayChildren: 0.05 } } }}
      className={cn('pointer-events-auto relative flex min-h-0 flex-col flex-wrap-reverse content-start items-center justify-end gap-1.5', className)}>
      {children}
    </motion.div>
  )
}
