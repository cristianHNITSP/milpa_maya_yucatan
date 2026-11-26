import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, animate, motion, useReducedMotion } from 'motion/react'
import { cn } from '@/lib/utils'

const DURA_MS = 2200

/**
 * Un botón que no se puede tocar dice POR QUÉ. Un `disabled` no recibe toques, así que va dentro de un
 * `span` que sí los recibe (con el motivo ya activo, el botón de dentro deja pasar el toque). Al tocarlo
 * sacude el botón de lado (solo transform) y enseña el motivo un momento, arriba de él, con el estilo de
 * los avisos pequeños (el tooltip de coss). El motivo también va en `title` y en `aria-describedby`.
 *
 *   const m = useMotivo(guardando ? 'Guardando…' : null)            // texto o falsy (= se puede tocar)
 *   <span {...m.envoltura}><Button {...m.boton} disabled={Boolean(m.motivo)}>Guardar</Button></span>{m.aviso}
 *
 * Sin motivo, el `span` es `display: contents`: no cambia nada del diseño. `clase`: el lugar que ocupa
 * el botón (p. ej. `w-full`, `justify-self-start`) mientras está deshabilitado.
 */
export function useMotivo(motivo, clase) {
  const id = useId()
  const ref = useRef(null)
  const quieto = useReducedMotion()
  const [pos, setPos] = useState(null) // dónde sale el aviso; null = escondido
  useEffect(() => {
    if (!pos) return undefined
    const t = setTimeout(() => setPos(null), DURA_MS)
    return () => clearTimeout(t)
  }, [pos])
  const tocar = () => {
    const el = ref.current
    if (!el || !motivo) return
    const r = el.getBoundingClientRect()
    // El aviso va en un portal al body (ningún recorte del contenedor lo corta) y no pasa de los bordes de la pantalla.
    const medio = Math.min(128, (innerWidth - 16) / 2)
    setPos({ x: Math.min(Math.max(r.left + r.width / 2, medio + 8), innerWidth - medio - 8), y: r.top, ancho: medio * 2 })
    if (!quieto) animate(el, { x: [0, -7, 6, -3, 0] }, { duration: 0.34, ease: 'easeOut' })
  }
  return {
    motivo,
    envoltura: motivo
      ? { ref, title: motivo, onClick: tocar, className: cn('grid cursor-not-allowed [&>*]:pointer-events-none', clase) }
      : { ref, className: 'contents' },
    boton: motivo ? { 'aria-describedby': id } : {},
    aviso: (
      <>
        {motivo && <span id={id} className="sr-only">{motivo}</span>}
        {createPortal(
          <AnimatePresence>
            {pos && motivo && (
              <div key="motivo" className="pointer-events-none fixed z-(--z-aviso) -translate-x-1/2 -translate-y-full pb-2" style={{ left: pos.x, top: pos.y, maxWidth: pos.ancho }}>
                <motion.p role="status" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }} transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                  className="w-max max-w-full text-balance rounded-md border bg-popover px-2.5 py-1 text-center text-popover-foreground text-xs shadow-md/5">{motivo}</motion.p>
              </div>
            )}
          </AnimatePresence>,
          document.body,
        )}
      </>
    ),
  }
}
