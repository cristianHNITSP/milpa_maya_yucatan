import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { animate, motion, useMotionValue, useSpring, useTransform, useVelocity } from 'motion/react'
import { cn } from '@/lib/utils'
import { resortes } from '@/lib/resortes'

/**
 * Teléfono: lo que se toca en el mapa (aspersor, gotero, cinta, bomba, panel, cultivo, parcela) se
 * abre en una HOJA pegada abajo, de orilla a orilla y ENCIMA del Dock (va por portal al body).
 *
 * Alturas en SEXTOS del área útil (de bajo la barra de arriba, o de la zona segura, al fondo):
 *  - Al abrir, la justa para su contenido: 1/6 a 5/6 si cabe; lo largo (aspersor, gotero) abre a 6/6.
 *    Mientras nadie la arrastre, sigue al contenido (el riego llega después y la agranda).
 *  - Arrastrando la manija solo existen 3/6, 4/6, 5/6 y 6/6; bajo 3/6 se cierra.
 * Se mueve el ALTO (anclada abajo), nunca `transform`: WebKit no repintaba el scroll de dentro.
 */
const RESORTE = resortes.asienta
const UMBRAL_VEL = 500
const MIN_ARRASTRE = 3 // sextos

// La zona segura de arriba (la muesca del iPhone), en px: una sonda con env().
let sonda = null
const seguroArriba = () => {
  if (typeof document === 'undefined') return 0
  if (!sonda) { sonda = document.createElement('div'); sonda.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;height:env(safe-area-inset-top,0px)'; document.body.appendChild(sonda) }
  return sonda.offsetHeight
}

export function HojaMapa({ abierta, clave, onCerrar, children }) {
  const medirArea = () => {
    const capa = document.getElementById('capa-hoja')
    const alto = window.visualViewport?.height ?? window.innerHeight
    const techo = Math.max(Math.round(capa?.getBoundingClientRect().top ?? 0), seguroArriba()) + 8
    return Math.max(120, alto - techo) // el área útil
  }
  const [util, setUtil] = useState(() => (typeof window === 'undefined' ? 600 : medirArea()))
  const sexto = (n) => Math.round((util * n) / 6)
  const h = useMotionValue(0)
  const visibilidad = useTransform(h, (v) => (v < 1 ? 'hidden' : 'visible'))
  // La manija es gelatina: se estira y se adelgaza con la velocidad de la hoja y tiembla al asentarse. Es lo ÚNICO que se
  // deforma (escalar la hoja entera repintaría el desplazable en WebKit, ver arriba) y solo transform.
  const vh = useVelocity(h)
  const manijaAncha = useSpring(useTransform(vh, (v) => 1 + 0.5 * Math.min(1, Math.abs(v) / 2200)), { stiffness: 520, damping: 13 })
  const manijaFina = useSpring(useTransform(vh, (v) => 1 - 0.45 * Math.min(1, Math.abs(v) / 2200)), { stiffness: 520, damping: 13 })
  const [nivel, setNivel] = useState(MIN_ARRASTRE)
  const cabeza = useRef(null), scroller = useRef(null), contenido = useRef(null)
  const manual = useRef(false) // la persona ya la acomodó: el contenido deja de mandar
  const arrastre = useRef({ desde: 0, fin: 0 })

  const ir = (n) => { setNivel(n); animate(h, sexto(n), RESORTE) }
  // Cuántos sextos pide el contenido (lo justo para que quepa entero).
  const justo = () => {
    const s = scroller.current, c = contenido.current
    if (!s || !c) return MIN_ARRASTRE
    const cs = getComputedStyle(s)
    const pide = (cabeza.current?.offsetHeight ?? 0) + c.offsetHeight + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom)
    return Math.min(6, Math.max(1, Math.ceil((pide - 2) / (util / 6))))
  }

  useLayoutEffect(() => {
    const medir = () => setUtil(medirArea())
    medir()
    window.addEventListener('resize', medir); window.visualViewport?.addEventListener('resize', medir)
    return () => { window.removeEventListener('resize', medir); window.visualViewport?.removeEventListener('resize', medir) }
  }, [abierta]) // eslint-disable-line react-hooks/exhaustive-deps
  // Cada toque nuevo abre a lo justo; cerrada, baja a 0.
  useLayoutEffect(() => {
    if (!abierta) { animate(h, 0, { type: 'spring', stiffness: 420, damping: 42 }); return }
    manual.current = false
    ir(justo())
  }, [abierta, clave]) // eslint-disable-line react-hooks/exhaustive-deps
  // Cambió el alto de la pantalla (giro, teclado, barras del navegador): se queda en su sexto.
  useEffect(() => { if (abierta) animate(h, sexto(nivel), RESORTE) }, [util]) // eslint-disable-line react-hooks/exhaustive-deps
  // El contenido creció o se encogió (llegó el riego de la parcela): si nadie la movió, lo sigue.
  const seguirContenido = useRef(null)
  seguirContenido.current = () => { if (abierta && !manual.current) { const n = justo(); if (n !== nivel) ir(n) } }
  useEffect(() => {
    const ro = new ResizeObserver(() => seguirContenido.current())
    ro.observe(contenido.current)
    return () => ro.disconnect()
  }, [])

  const soltar = (_, i) => {
    arrastre.current.fin = performance.now()
    manual.current = true
    const v = h.get()
    // A dónde iría con el impulso del dedo (hacia arriba = más alta).
    const destino = v - i.velocity.y * 0.18
    const baja = i.offset.y > 0
    if (baja && (destino < sexto(MIN_ARRASTRE) - util / 12 || (i.velocity.y > UMBRAL_VEL && v <= sexto(MIN_ARRASTRE) + 4))) { onCerrar(); return }
    let n = Math.round(destino / (util / 6))
    if (Math.abs(i.velocity.y) > UMBRAL_VEL) n = Math.round(v / (util / 6)) + (i.velocity.y < 0 ? 1 : -1) // un sexto por impulso
    ir(Math.min(6, Math.max(MIN_ARRASTRE, n)))
  }
  const alternar = () => {
    if (performance.now() - arrastre.current.fin < 350) return // el clic que deja el arrastre
    manual.current = true
    ir(nivel >= 6 ? Math.max(MIN_ARRASTRE, Math.min(5, justo())) : 6)
  }

  return createPortal(
    <motion.section role="dialog" aria-label="Detalle del punto tocado" aria-hidden={!abierta} inert={!abierta}
      style={{ height: h, visibility: visibilidad }}
      className={cn('fixed inset-x-0 bottom-0 z-(--z-panel) flex flex-col overflow-hidden rounded-t-[26px] border-t bg-background shadow-[0_-12px_40px_-20px_rgb(0_0_0/0.35)]', abierta ? 'pointer-events-auto' : 'pointer-events-none')}>
      {/* La manija: arrastrar sube o baja por sextos; tocar alterna completa y lo justo. */}
      <motion.div ref={cabeza} className="shrink-0 cursor-grab touch-none select-none pt-2 pb-1.5 active:cursor-grabbing"
        onPanStart={() => { arrastre.current.desde = h.get() }}
        onPan={(_, i) => { const t = arrastre.current.desde - i.offset.y; h.set(t > sexto(6) ? sexto(6) + (t - sexto(6)) * 0.15 : Math.max(0, t)) }}
        onPanEnd={soltar}>
        <button type="button" aria-label={nivel >= 6 ? 'Mostrar menos' : 'Mostrar todo'} onClick={alternar} className="mx-auto block h-6 w-20">
          <motion.span className="mx-auto block h-1.5 w-10 rounded-full bg-foreground/20" style={{ scaleX: manijaAncha, scaleY: manijaFina }} />
        </button>
      </motion.div>
      {/* El scroll, en un hijo sin transformaciones arriba (WebKit no repinta el de uno transformado). */}
      <div ref={scroller} className="min-h-0 min-w-0 flex-1 touch-pan-y overflow-y-auto overflow-x-hidden overscroll-contain px-4 pb-[max(16px,env(safe-area-inset-bottom))]">
        {/* La tarjeta va de orilla a orilla (la de la parcela trae el ancho del globo de escritorio). */}
        <div ref={contenido} className="min-w-0 [&>*]:w-full!">{children}</div>
      </div>
    </motion.section>,
    document.body,
  )
}
