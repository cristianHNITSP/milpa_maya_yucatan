import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useGestoCerrar } from '@/lib/gestoCerrar'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeftIcon, ArrowRightIcon, RotateCcwIcon, SkipForwardIcon, Undo2Icon, XIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { DropletButton } from '@/components/devl/droplet-button'
import { Hojita } from '@/simdes/Hojita'
import { Marcado } from '@/simdes/Marcado'
import { cn } from '@/lib/utils'

const MARGEN = 12 // de la burbuja a la orilla de la pantalla
const AIRE = 8 // del hueco a la pieza que se explica

/** La pieza de un paso: `[data-guia="x"]`, un selector, una función o varios (el primero que se vea). */
function pieza(objetivo) {
  if (!objetivo) return null
  if (Array.isArray(objetivo)) { for (const o of objetivo) { const e = pieza(o); if (e) return e } return null }
  const el = typeof objetivo === 'function' ? objetivo() : document.querySelector(objetivo.includes('[') || objetivo.startsWith('.') || objetivo.startsWith('#') ? objetivo : `[data-guia="${objetivo}"]`)
  const r = el?.getBoundingClientRect()
  return r && r.width > 0 && r.height > 0 ? el : null
}
const buscar = (objetivo) => pieza(objetivo)?.getBoundingClientRect() ?? null

const igual = (a, b) => a === b || (a && b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5)

/**
 * Un recorrido guiado (sustituye a driver.js de la app anterior): oscurece todo menos la pieza
 * que se explica, Hojita lo dice en un globo y lo importante va con marcador (Highlighter).
 *
 * `pasos`: [{ objetivo, titulo, texto, animo, tono, listo, boton, libre, alEntrar }]
 *  - `listo` (booleano, se recalcula en cada render): el paso se cumple HACIENDO lo que pide
 *    (como en la app anterior: «avanza por estado real»); sin `listo`, avanza con «Siguiente».
 *  - `libre`: sin velo (la persona usa toda la pantalla; el globo solo acompaña).
 *  - `boton`: el texto del botón de avanzar (o `{ texto, onClick }` para hacer algo y terminar).
 *  - `alTocar`: tocar la pieza señalada termina la guía (la persona hace lo que se le propuso).
 *  - `bloquear: false`: no se bloquea nada (buscar: su lista de resultados sale fuera de lo señalado).
 * `onTerminar(completo)`: completo = llegó al final; false = «Salir de la guía» o ×.
 */
export function Recorrido({ pasos, activo, onTerminar, etiqueta = 'Guía' }) {
  const [i, setI] = useState(0)
  const [caja, setCaja] = useState(null)
  const [ancho, setAncho] = useState(() => (typeof window === 'undefined' ? 1024 : window.innerWidth))
  const paso = pasos[Math.min(i, pasos.length - 1)]
  // «¿Salir de la guía?» se confirma en el mismo globo (como la app anterior: salir era rojo y preguntaba).
  const [saliendo, setSaliendo] = useState(false)
  const { gesto } = useGestoCerrar(() => setSaliendo(true)) // deslizar la guía de lado = ✕ (pregunta si salir)
  const [vuelta, setVuelta] = useState(0) // «Repetir este paso»: vuelve a explicarlo (y a marcar lo importante)
  useEffect(() => { if (activo) { setI(0); setSaliendo(false) } }, [activo])
  useEffect(() => { setSaliendo(false) }, [i])

  // La pieza se sigue CADA cuadro mientras la guía está abierta (hojas que suben, el mapa que se
  // mueve), pero solo se vuelve a pintar si de verdad se movió.
  const ultima = useRef(null)
  useLayoutEffect(() => {
    if (!activo) return
    let raf = 0
    const mirar = () => {
      const r = buscar(paso?.objetivo)
      if (!igual(r, ultima.current)) { ultima.current = r; setCaja(r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null) }
      if (window.innerWidth !== ancho) setAncho(window.innerWidth)
      raf = requestAnimationFrame(mirar)
    }
    mirar()
    return () => cancelAnimationFrame(raf)
  }, [activo, paso?.objetivo, ancho])

  useEffect(() => { if (activo) paso?.alEntrar?.() }, [activo, i]) // eslint-disable-line react-hooks/exhaustive-deps
  // Lo que ya venía hecho al llegar (un cultivo elegido de antemano) no se brinca: se explica y
  // espera «Siguiente». Solo avanza solo lo que se cumple DURANTE el paso.
  const venia = useRef({ i: -1, hecho: false })
  if (!activo) venia.current = { i: -1, hecho: false }
  else if (venia.current.i !== i) venia.current = { i, hecho: Boolean(paso?.listo) }
  // Hecho lo que pedía: al siguiente (un respiro para que se vea lo que pasó).
  useEffect(() => {
    if (!activo || !paso?.listo || venia.current.hecho) return
    const t = setTimeout(() => (i >= pasos.length - 1 ? onTerminar?.(true) : setI(i + 1)), 450)
    return () => clearTimeout(t)
  }, [activo, paso?.listo, i]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!activo || !paso?.alTocar) return
    const toque = (e) => { if (pieza(paso.objetivo)?.contains(e.target)) onTerminar?.(true) }
    document.addEventListener('click', toque, true)
    return () => document.removeEventListener('click', toque, true)
  }, [activo, i]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!activo) return
    const tecla = (e) => { if (e.key === 'Escape') setSaliendo(true) }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [activo, onTerminar])

  if (typeof document === 'undefined') return null
  const ultimo = i >= pasos.length - 1
  const avanzar = () => {
    if (typeof paso.boton === 'object') { paso.boton.onClick?.(); onTerminar?.(true); return }
    if (ultimo) onTerminar?.(true); else setI(i + 1)
  }
  const repetir = () => { venia.current = { i: -1, hecho: false }; setVuelta((v) => v + 1); paso.alEntrar?.() }
  const espera = paso && 'listo' in paso && !paso.boton && !venia.current.hecho // se cumple haciendo, no con un botón
  const hueco = caja && { x: caja.x - AIRE, y: caja.y - AIRE, w: caja.width + AIRE * 2, h: caja.height + AIRE * 2 }
  const movil = ancho < 640

  // El globo: debajo de la pieza si cabe, si no arriba; en el teléfono pegado a la orilla contraria.
  const alto = typeof window === 'undefined' ? 800 : window.innerHeight
  const W = Math.min(movil ? ancho - MARGEN * 2 : 360, ancho - MARGEN * 2)
  let pos
  const enorme = hueco && hueco.w * hueco.h > ancho * alto * 0.45
  if (!hueco) pos = { left: (ancho - W) / 2, top: Math.max(MARGEN, alto / 2 - 110) }
  else if (enorme) pos = { left: movil ? MARGEN : Math.max(MARGEN, hueco.x + (hueco.w - W) / 2), bottom: Math.max(MARGEN, alto - (hueco.y + hueco.h)) + (movil ? 96 : 72) }
  else if (movil) pos = hueco.y + hueco.h / 2 > alto / 2 ? { left: MARGEN, top: MARGEN + 8 } : { left: MARGEN, bottom: MARGEN + 8 }
  else {
    const left = Math.min(Math.max(MARGEN, hueco.x + hueco.w / 2 - W / 2), ancho - W - MARGEN)
    pos = alto - (hueco.y + hueco.h) > 240 ? { left, top: hueco.y + hueco.h + 12 } : hueco.y > 240 ? { left, bottom: alto - hueco.y + 12 }
      : { left: hueco.x + hueco.w + W + 24 < ancho ? hueco.x + hueco.w + 12 : Math.max(MARGEN, hueco.x - W - 12), top: Math.max(MARGEN, Math.min(hueco.y, alto - 260)) }
  }

  return createPortal(
    <AnimatePresence>
      {activo && paso && (
        <motion.div key="recorrido" className="pointer-events-none fixed inset-0 z-[1500]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          {/* El velo con su hueco: fuera del hueco no se toca nada; dentro, la pieza funciona normal. */}
          {/* El velo: un reflector (el hueco con una sombra enorme alrededor). La máscara SVG no se
              componía bien en algunos navegadores y el velo casi no se veía. */}
          {!paso.libre && (hueco
            ? <motion.div aria-hidden="true" className="absolute rounded-2xl" style={{ boxShadow: '0 0 0 200vmax rgb(0 0 0 / 0.5)' }} initial={false}
                animate={{ left: hueco.x, top: hueco.y, width: hueco.w, height: hueco.h }} transition={{ type: 'spring', stiffness: 300, damping: 32 }} />
            : <div aria-hidden="true" className="absolute inset-0" style={{ background: 'rgb(0 0 0 / 0.5)' }} />)}
          {/* La máscara no cuenta para los toques: cuatro franjas alrededor del hueco los paran. También
              en los pasos «libres» (sin oscurecer): mientras Hojita señala algo, lo demás no se toca. */}
          {/* Lo señalado se deja tocar SOLO si el paso pide hacer algo (listo, alTocar, libre); si solo
              explica («Las capas»), también se bloquea: se mira, no se toca (pedido). */}
          {paso.bloquear !== false && (hueco && ('listo' in paso || paso.alTocar || paso.libre)
            ? [{ left: 0, top: 0, right: 0, height: Math.max(0, hueco.y) }, { left: 0, top: hueco.y + hueco.h, right: 0, bottom: 0 }, { left: 0, top: hueco.y, width: Math.max(0, hueco.x), height: hueco.h }, { left: hueco.x + hueco.w, top: hueco.y, right: 0, height: hueco.h }]
            : [{ inset: 0 }]).map((s, k) => <div key={k} className="pointer-events-auto absolute" style={s} />)}
          {/* El aro que late alrededor de lo que se explica. */}
          {hueco && (
            <motion.div aria-hidden="true" className="absolute rounded-2xl ring-2 ring-primary ring-offset-2 ring-offset-transparent" initial={false}
              animate={{ left: hueco.x, top: hueco.y, width: hueco.w, height: hueco.h, opacity: [0.9, 0.35, 0.9] }}
              transition={{ left: { type: 'spring', stiffness: 300, damping: 32 }, top: { type: 'spring', stiffness: 300, damping: 32 }, width: { type: 'spring', stiffness: 300, damping: 32 }, height: { type: 'spring', stiffness: 300, damping: 32 }, opacity: { duration: 1.8, repeat: Infinity } }} />
          )}
          <motion.div role="dialog" aria-label={etiqueta} aria-live="polite" layout initial={{ opacity: 0, y: 8, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
            {...gesto} transition={{ type: 'spring', stiffness: 380, damping: 32 }} style={{ ...pos, width: W }}
            className="pointer-events-auto absolute max-h-[calc(100dvh-24px)] touch-pan-y overflow-y-auto overflow-x-hidden rounded-2xl border bg-popover p-3.5 text-sm shadow-xl/10 [scrollbar-width:none]">
            <div className="flex items-start gap-3">
              <Hojita tam={40} animo={saliendo ? 'preocupado' : paso.animo ?? (espera ? 'pensativo' : 'contento')} sombra={false} className="shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="pe-14 text-muted-foreground text-xs tabular-nums">{etiqueta}, {i + 1} de {pasos.length}</p>
                <AnimatePresence mode="wait" initial={false}>
                  {saliendo ? (
                    <motion.div key="salir" initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: [8, -3, 2, 0] }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
                      <p className="mt-0.5 font-semibold text-[15px] leading-snug">¿Salir de la guía?</p>
                      <p className="mt-1 text-pretty">La retomas cuando quieras: tócame y elige <Marcado texto="**Guíame paso a paso**" tono="bien" retraso={0.1} />.</p>
                    </motion.div>
                  ) : (
                    <motion.div key={`${i}-${vuelta}`} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.16 }}>
                      {paso.titulo && <p className="mt-0.5 font-semibold text-[15px] leading-snug">{paso.titulo}</p>}
                      <p className="mt-1 text-pretty"><Marcado texto={paso.texto} tono={paso.tono ?? 'aviso'} /></p>
                      {espera && <p className="mt-2 text-muted-foreground text-xs">Cuando lo hagas, sigo yo.</p>}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
            {/* Arriba: empezar de nuevo y cerrar (cerrar pregunta antes). */}
            <div className="absolute top-2 right-2 flex gap-0.5">
              {i > 0 && !saliendo && <button type="button" onClick={() => setI(0)} aria-label="Empezar la guía de nuevo" title="Empezar de nuevo" className="grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-accent"><RotateCcwIcon className="size-3.5" /></button>}
              <button type="button" onClick={() => setSaliendo(true)} aria-label="Cerrar la guía" className="grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-accent"><XIcon className="size-3.5" /></button>
            </div>
            {saliendo ? (
              <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5">
                <Button size="sm" variant="ghost" onClick={() => setSaliendo(false)}>Seguir con la guía</Button>
                <DropletButton size="sm" tone="destructive" onClick={() => onTerminar?.(false)}>Salir</DropletButton>
              </div>
            ) : (
              <nav aria-label="Pasos de la guía" className="mt-3 flex flex-wrap items-center gap-1 border-t pt-2.5">
                {i > 0 && <Button size="sm" variant="ghost" onClick={() => setI(i - 1)}><ArrowLeftIcon />Anterior</Button>}
                <Button size="sm" variant="ghost" onClick={repetir} title="Repetir este paso"><Undo2Icon />Repetir</Button>
                <span className="ms-auto" />
                {espera
                  ? <Button size="sm" variant="outline" onClick={avanzar}><SkipForwardIcon />Saltar paso</Button>
                  : <DropletButton size="sm" onClick={avanzar}>{typeof paso.boton === 'object' ? paso.boton.texto : paso.boton ?? (ultimo ? 'Entendido' : <>Siguiente <ArrowRightIcon /></>)}</DropletButton>}
              </nav>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/** Visto o no, por guía (localStorage; si falla, cuenta como no vista y no truena). */
export const guiaVista = (clave) => { try { return localStorage.getItem(`simdes:guia-${clave}`) === '1' } catch { return false } }
export const marcarGuiaVista = (clave) => { try { localStorage.setItem(`simdes:guia-${clave}`, '1') } catch { /* sin almacenamiento */ } }
