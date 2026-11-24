import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, animate, motion, useDragControls, useMotionValue, useMotionValueEvent } from 'motion/react'
import { ChevronDownIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * La hoja del mapa, como Apple Maps o Google Maps: TODO lo del mapa vive aquí y nada flota suelto.
 *
 *  Teléfono: sube desde abajo por tres escalones (asomada · media · completa). Se arrastra desde su
 *  manija y sus pestañas; al soltar va al escalón más cercano contando la velocidad del dedo (un
 *  golpe rápido salta al siguiente aunque el recorrido sea corto). Va justo encima del Dock.
 *  Computadora: panel flotante a la izquierda; «asomada» lo pliega a su cabecera.
 *
 *  escalon: 'asomada' | 'media' | 'completa'      cabecera: lo que se ve siempre (pestañas, buscador)
 */
const RESORTE = { type: 'spring', stiffness: 420, damping: 40, mass: 0.9 }

// `asomaExtra`: px de contenido que también se ven plegada (p. ej. la barra del buscador).
// `visibleMV`: un motion value donde la hoja publica cuánto se ve (px), para que lo que flota la siga.
export function HojaEscalones({ movil, escalon, setEscalon, cabecera, children, className, asomaExtra = 0, visibleMV }) {
  const caja = useRef(null)
  const tope = useRef(null)
  const [alto, setAlto] = useState(0)      // alto disponible (del contenedor del mapa)
  const [asoma, setAsoma] = useState(120)  // lo que se ve plegada: manija + cabecera
  // Nace ABAJO (casi oculta): antes nacía en 0 = completa y en el iPhone se quedaba así hasta medir.
  const y = useMotionValue(typeof window !== 'undefined' ? window.innerHeight : 800)
  const arrastre = useDragControls()
  // Mientras el cuerpo crece o se recoge no se puede desplazar: si no, el contenido es más alto que la caja a
  // medio camino y el navegador pinta la barra de scroll durante la animación (reportado al desplegar el panel).
  const [enAnimacion, setEnAnimacion] = useState(false)

  // Medir el espacio del mapa y la cabecera (cambian al girar el teléfono o con la letra grande).
  useLayoutEffect(() => {
    // En el teléfono la hoja va dentro de su caja recortada: el alto que importa es el del mapa.
    const padre = movil ? caja.current?.parentElement?.parentElement : caja.current?.parentElement
    if (!padre) return undefined
    const ro = new ResizeObserver(() => { setAlto(padre.clientHeight); setAsoma((tope.current?.offsetHeight ?? 104) + 12) })
    ro.observe(padre); if (tope.current) ro.observe(tope.current)
    return () => ro.disconnect()
  }, [])

  const dock = movil ? 'var(--alto-dock, 92px)' : '0px'
  const util = Math.max(alto - (movil ? 96 : 0), 240)          // la hoja nunca tapa el último pedazo de mapa
  const visible = { asomada: asoma + asomaExtra, media: Math.max(asoma + 120, util * 0.5), completa: util - 16 }
  const yDe = (e) => util - visible[e]
  useMotionValueEvent(y, 'change', (v) => visibleMV?.set(Math.max(0, util - v)))

  // Al cambiar de escalón (por gesto o por código), el resorte la lleva ahí.
  const primera = useRef(true)
  useEffect(() => {
    if (!movil || !alto) return
    // La primera vez se coloca sin animar (no «sube» sola al abrir el mapa).
    if (primera.current) { primera.current = false; y.set(yDe(escalon)); return }
    animate(y, yDe(escalon), RESORTE)
  }, [escalon, alto, asoma, asomaExtra, movil]) // eslint-disable-line react-hooks/exhaustive-deps
  // Gesto en TODA la hoja (como Apple Maps) mientras no está completa; completa, su contenido se desplaza
  // y se arrastra desde la cabecera. Nunca desde un campo de texto (para poder escribir).
  const desdeCuerpo = (e) => { if (escalon !== 'completa' && !e.target.closest('input, textarea, select')) arrastre.start(e) }

  const soltar = (_, info) => {
    const proyectada = y.get() + info.velocity.y * 0.18
    const cerca = ['asomada', 'media', 'completa'].reduce((m, e) => (Math.abs(yDe(e) - proyectada) < Math.abs(yDe(m) - proyectada) ? e : m), 'asomada')
    if (cerca === escalon) animate(y, yDe(cerca), RESORTE)
    setEscalon(cerca)
  }

  if (!movil) {
    return (
      // Sin `layout`: escalaba el contenido mientras cambiaba de tamaño (se veía estirado). El cuerpo
      // crece y se recoge en alto con un resorte; la cabecera nunca se mueve.
      <section ref={caja} data-tapa-mapa=""
        className={cn('pointer-events-auto absolute top-4 left-4 z-(--z-panel) flex max-h-[calc(100%-2rem)] w-[clamp(360px,30vw,440px)] flex-col overflow-hidden rounded-3xl border bg-popover shadow-lg/10', className)}>
        <div ref={tope} className="relative shrink-0">
          {cabecera}
          <button type="button" onClick={() => setEscalon(escalon === 'asomada' ? 'media' : 'asomada')} aria-label={escalon === 'asomada' ? 'Abrir el panel' : 'Plegar el panel'}
            className="absolute top-1/2 right-3 grid size-9 -translate-y-1/2 place-items-center rounded-full border bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
            <motion.span animate={{ rotate: escalon !== 'asomada' ? 180 : 0 }} transition={RESORTE} className="grid"><ChevronDownIcon className="size-4" /></motion.span>
          </button>
        </div>
        <AnimatePresence initial={false}>
          {escalon !== 'asomada' && (
            <motion.div key="cuerpo" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
              transition={{ height: RESORTE, opacity: { duration: 0.18 } }} className="flex min-h-0 flex-col overflow-hidden"
              onAnimationStart={() => setEnAnimacion(true)} onAnimationComplete={() => setEnAnimacion(false)}>
              <div className={cn('min-h-0 flex-1 overflow-x-hidden overscroll-contain', enAnimacion ? 'overflow-y-hidden' : 'overflow-y-auto')}>{children}</div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    )
  }

  // La hoja vive en una caja que termina en el borde del Dock: lo que baja de ahí se recorta
  // (si no, se transparentaba por debajo y a los lados del Dock, que es de vidrio).
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-(--z-panel) overflow-hidden" style={{ bottom: dock }}>
    <motion.section ref={caja} drag="y" dragControls={arrastre} dragListener={false} dragMomentum={false}
      dragConstraints={{ top: yDe('completa'), bottom: yDe('asomada') }} dragElastic={0.12} onDragEnd={soltar}
      style={{ y, height: util }}
      className={cn('pointer-events-auto absolute inset-x-0 bottom-0 flex flex-col rounded-t-[28px] border-t bg-popover shadow-[0_-8px_32px_-12px_color-mix(in_oklab,var(--foreground)_25%,transparent)]', className)}>
      {/* Las pestañas (liquid-segments) capturan su propio toque: el gesto se toma en captura para
          que arrastrar sobre ellas también mueva la hoja. Un toque corto sigue eligiendo pestaña. */}
      <div ref={tope} onPointerDownCapture={(e) => { if (!e.target.closest('input, textarea, select')) arrastre.start(e) }} className="shrink-0 touch-none">
        <button type="button" aria-label={escalon === 'completa' ? 'Bajar la hoja' : 'Subir la hoja'} onClick={() => setEscalon(escalon === 'asomada' ? 'media' : escalon === 'media' ? 'completa' : 'asomada')}
          className="block w-full py-3"><span className="mx-auto block h-1.5 w-10 rounded-full bg-foreground/20" /></button>
        {cabecera}
      </div>
      <div onPointerDownCapture={desdeCuerpo} className={cn('min-h-0 flex-1 overflow-x-hidden overscroll-contain', escalon === 'completa' ? 'overflow-y-auto' : 'touch-none overflow-hidden')}>{children}</div>
    </motion.section>
    </div>
  )
}
