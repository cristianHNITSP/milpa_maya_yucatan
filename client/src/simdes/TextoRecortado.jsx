import { useEffect, useRef, useState } from 'react'
import { Popover, PopoverPopup } from '@/components/coss/popover'
import { cn } from '@/lib/utils'

// Un solo observador para todos los textos: avisa cuando cambia el ancho de uno.
const alMedir = new WeakMap()
const observador = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((es) => es.forEach((e) => alMedir.get(e.target)?.()))

// Clases literales para que Tailwind las vea (no se arman con el número).
const LINEAS = { 2: 'line-clamp-2', 3: 'line-clamp-3' }
const ESPERA_MOUSE = 300
const ESPERA_TOQUE = 450
const MOVER_TOQUE = 8

/**
 * Texto en una línea (o en `lineas` renglones) con «…» que, SOLO si de verdad está recortado, muestra el texto completo en un globo:
 * mouse (pasar, 300 ms), toque (mantener presionado 450 ms; un toque corto no lo abre ni le quita el
 * click al padre) y teclado (`foco`: Tab + Enter o espacio; sin `foco` el padre usa sus propias teclas).
 * Sin recorte no monta nada más que el span.
 */
export function TextoRecortado({ children, className, foco = false, lineas = 1 }) {
  const ref = useRef(null)
  const [cortado, setCortado] = useState(false)
  const [abierto, setAbierto] = useState(false)
  const tiempo = useRef(0)
  const toque = useRef(null)
  const largo = useRef(false) // el globo se abrió por mantener: el click que sigue no es del padre

  useEffect(() => {
    const el = ref.current
    if (!el || !observador) return undefined
    const medir = () => setCortado(el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight)
    alMedir.set(el, medir)
    observador.observe(el)
    medir()
    return () => { observador.unobserve(el); alMedir.delete(el) }
  }, [children, lineas])
  useEffect(() => () => clearTimeout(tiempo.current), [])

  const en = (ms, hacer) => { clearTimeout(tiempo.current); tiempo.current = setTimeout(hacer, ms) }
  const soltar = () => { clearTimeout(tiempo.current); toque.current = null }
  const evento = !cortado ? {} : {
    onPointerEnter: (e) => { if (e.pointerType === 'mouse') en(ESPERA_MOUSE, () => setAbierto(true)) },
    onPointerLeave: (e) => { if (e.pointerType === 'mouse') { soltar(); setAbierto(false) } },
    onPointerDown: (e) => {
      if (e.pointerType === 'mouse') return
      toque.current = { x: e.clientX, y: e.clientY }
      largo.current = false
      en(ESPERA_TOQUE, () => { largo.current = true; toque.current = null; window.getSelection?.()?.removeAllRanges(); setAbierto(true) })
    },
    onPointerMove: (e) => { if (toque.current && Math.hypot(e.clientX - toque.current.x, e.clientY - toque.current.y) > MOVER_TOQUE) soltar() },
    onPointerUp: soltar,
    onPointerCancel: soltar,
    onContextMenu: (e) => { if (largo.current) e.preventDefault() },
    // Mantener presionado abrió el globo: ese click no debe elegir la celda.
    onClick: (e) => { if (largo.current) { largo.current = false; e.preventDefault(); e.stopPropagation() } },
    ...(foco && {
      tabIndex: 0, role: 'button', 'aria-expanded': abierto,
      onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setAbierto((a) => !a) } },
      onBlur: () => setAbierto(false),
    }),
  }
  return (
    <>
      <span ref={ref} className={cn(lineas > 1 ? ['break-words', LINEAS[lineas]] : 'truncate', cortado && 'pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]', cortado && foco && 'cursor-help rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring', className)} {...evento}>{children}</span>
      {cortado && (
        <Popover open={abierto && cortado} onOpenChange={setAbierto}>
          <PopoverPopup anchor={ref} side="top" sideOffset={6} tooltipStyle initialFocus={false} finalFocus={false} className="pointer-events-none max-w-72 rounded-xl text-sm" role="tooltip">
            <span className="break-words">{children}</span>
          </PopoverPopup>
        </Popover>
      )}
    </>
  )
}
