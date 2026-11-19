import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { useGestoCerrar } from '@/lib/gestoCerrar'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ArrowLeftIcon, ArrowRightIcon, MinusIcon, RotateCcwIcon, SkipForwardIcon, Undo2Icon, XIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { DropletButton } from '@/components/devl/droplet-button'
import { Hojita } from '@/simdes/Hojita'
import { Marcado } from '@/simdes/Marcado'
import { INICIO, alAvanzar, colocar, guia } from '@/simdes/recorridoEstado'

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
const escribiendo = (e) => e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"]')

/**
 * Un recorrido guiado (sustituye a driver.js de la app anterior): oscurece todo menos la pieza
 * que se explica, Hojita lo dice en un globo y lo importante va con marcador (Highlighter).
 *
 * `pasos`: [{ objetivo, titulo, texto, animo, tono, listo, boton, libre, tocable, alEntrar }]
 *  - `listo` (booleano, se recalcula en cada render): el paso se cumple HACIENDO lo que pide
 *    (como en la app anterior: «avanza por estado real»); sin `listo`, avanza con «Siguiente».
 *  - `libre`: sin velo (la persona usa toda la pantalla; el globo solo acompaña).
 *  - `tocable`: la pieza señalada se puede usar en ese paso (el botón de «mi ubicación»), sin esperar a que se use.
 *  - `boton`: el texto del botón de avanzar (o `{ texto, onClick }` para hacer algo y terminar).
 *  - `alTocar`: tocar la pieza señalada termina la guía (la persona hace lo que se le propuso); con
 *    `'minimizar'`, la minimiza (el buscador: su lista sale donde iría el globo).
 *  - `bloquear: false`: no se bloquea nada (buscar: su lista de resultados sale fuera de lo señalado).
 *  - `alEntrar`: se corre cada vez que se enseña el paso (también al repetirlo o retomarlo).
 *  - `dibujo` (un nodo) va debajo del texto, a todo el ancho del globo; `ancho`: el del globo en la
 *    computadora (360 si no se dice), para que el dibujo se lea.
 * `onTerminar(completo)`: completo = llegó al final; false = «Salir de la guía».
 * `reiniciar`: al cambiar, vuelve al primer paso SIN reabrir si la persona la minimizó (el asistente, al
 *   cambiar de paso; antes se usaba `key` y perdía si estaba minimizada).
 * `alFinal="minimizar"`: guía por partes; pasado el último paso se minimiza y espera a la parte siguiente.
 * `llamada`: un número que, al cambiar, retoma la guía minimizada (el botón «Guíame» de la vista).
 */
export function Recorrido({ pasos, activo, onTerminar, etiqueta = 'Guía', reiniciar, alFinal, llamada }) {
  const [s, d] = useReducer(guia, INICIO)
  const total = pasos.length
  const i = Math.min(s.i, Math.max(0, total - 1))
  const paso = pasos[i]
  const abierta = Boolean(activo && paso && !s.minimizada)
  const reducir = useReducedMotion()
  const [caja, setCaja] = useState(null)
  const [ancho, setAncho] = useState(() => (typeof window === 'undefined' ? 1024 : window.innerWidth))
  const [altoGlobo, setAltoGlobo] = useState(0)
  const globo = useRef(null)
  const hojita = useRef(null)
  // «¿Salir de la guía?» se confirma en el mismo globo (como la app anterior: salir era rojo y preguntaba).
  const { gesto } = useGestoCerrar(() => d({ tipo: 'preguntarSalir' })) // deslizar la guía de lado = ✕ (pregunta si salir)

  useEffect(() => { if (activo) d({ tipo: 'abrir' }) }, [activo])
  const primera = useRef(true)
  useEffect(() => { if (primera.current) { primera.current = false; return } d({ tipo: 'reiniciar' }) }, [reiniciar])
  useEffect(() => { if (llamada) d({ tipo: 'retomar' }) }, [llamada])

  // La pieza (y el alto del globo) se siguen CADA cuadro mientras la guía está abierta (hojas que suben,
  // el mapa que se mueve), pero solo se vuelve a pintar si de verdad se movió.
  const ultima = useRef(null)
  useLayoutEffect(() => {
    if (!abierta) return undefined
    let raf = 0
    const mirar = () => {
      const r = buscar(paso?.objetivo)
      if (!igual(r, ultima.current)) { ultima.current = r; setCaja(r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null) }
      if (window.innerWidth !== ancho) setAncho(window.innerWidth)
      const h = globo.current?.offsetHeight ?? 0
      if (Math.abs(h - altoGlobo) > 1) setAltoGlobo(h)
      raf = requestAnimationFrame(mirar)
    }
    mirar()
    return () => cancelAnimationFrame(raf)
  }, [abierta, paso?.objetivo, ancho, altoGlobo])

  // Lo que ya venía hecho al llegar (un cultivo elegido de antemano) no se brinca: se explica y
  // espera «Siguiente». Solo avanza solo lo que se cumple DURANTE el paso. Se decide en cada VISITA
  // (no en cada número de paso): repetir o retomar vuelve a mirarlo.
  const venia = useRef({ visita: -1, hecho: false })
  if (venia.current.visita !== s.visita) venia.current = { visita: s.visita, hecho: Boolean(paso?.listo) }

  const ultimo = i >= total - 1
  const espera = Boolean(paso && 'listo' in paso && !paso.boton && !venia.current.hecho) // se cumple haciendo, no con un botón
  const avanzar = (conBoton = true) => {
    if (conBoton && typeof paso?.boton === 'object') { paso.boton.onClick?.(); onTerminar?.(true); return }
    const que = alAvanzar(i, total, alFinal)
    if (que === 'terminar') onTerminar?.(true)
    else if (que === 'minimizar') d({ tipo: 'minimizar', motivo: 'fin' })
    else d({ tipo: 'siguiente', total })
  }
  const ahora = useRef(null)
  ahora.current = { avanzar, saliendo: s.saliendo }

  // Cada vez que se enseña un paso: lo suyo (abrir un panel, plegar la hoja), Hojita brinca y, si la
  // pieza quedó fuera de la vista (el detalle sin desplazar), se trae a la vista.
  useEffect(() => {
    if (!abierta) return undefined
    paso?.alEntrar?.()
    hojita.current?.saltar()
    const t = setTimeout(() => {
      const el = pieza(paso?.objetivo), r = el?.getBoundingClientRect()
      if (r && (r.top < 0 || r.bottom > window.innerHeight)) el.scrollIntoView({ block: 'center', behavior: reducir ? 'auto' : 'smooth' })
    }, 300)
    return () => clearTimeout(t)
  }, [abierta, s.visita]) // eslint-disable-line react-hooks/exhaustive-deps
  // Hecho lo que pedía: al siguiente (un respiro para que se vea lo que pasó). Minimizada no avanza:
  // al retomarla sigue en el mismo paso, que ya cuenta como hecho y espera «Siguiente».
  useEffect(() => {
    if (!abierta || !paso?.listo || venia.current.hecho) return undefined
    const t = setTimeout(() => ahora.current.avanzar(false), 450)
    return () => clearTimeout(t)
  }, [abierta, paso?.listo, s.visita])
  useEffect(() => {
    if (!abierta || !paso?.alTocar) return undefined
    const toque = (e) => {
      if (!pieza(paso.objetivo)?.contains(e.target)) return
      if (paso.alTocar === 'minimizar') d({ tipo: 'minimizar' }); else onTerminar?.(true)
    }
    document.addEventListener('click', toque, true)
    return () => document.removeEventListener('click', toque, true)
  }, [abierta, s.visita]) // eslint-disable-line react-hooks/exhaustive-deps
  // Teclado: ← y → mueven entre pasos (no mientras se escribe en un campo); Escape pregunta si salir
  // (y, ya preguntando, se arrepiente). En captura y sin dejarla pasar: el asistente y el detalle
  // también se cierran con Escape y se cerraban junto con la guía.
  useEffect(() => {
    if (!abierta) return undefined
    const tecla = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); d({ tipo: ahora.current.saliendo ? 'seguir' : 'preguntarSalir' }); return }
      if (escribiendo(e) || ahora.current.saliendo) return
      if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); ahora.current.avanzar() }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); d({ tipo: 'anterior' }) }
    }
    window.addEventListener('keydown', tecla, true)
    return () => window.removeEventListener('keydown', tecla, true)
  }, [abierta])
  // Al abrirla o retomarla, el teclado entra al globo (sin mover la página). No si la persona está
  // escribiendo: el paso 5 del asistente enfoca el nombre y la guía se reabre sola al llegar ahí.
  const enfocar = useRef(false)
  useEffect(() => { if (abierta) enfocar.current = true }, [abierta])
  useEffect(() => {
    if (!enfocar.current || !globo.current) return
    enfocar.current = false
    if (!escribiendo({ target: document.activeElement })) globo.current.focus({ preventScroll: true })
  })

  if (typeof document === 'undefined') return null
  const hueco = caja && { x: caja.x - AIRE, y: caja.y - AIRE, w: caja.width + AIRE * 2, h: caja.height + AIRE * 2 }
  const movil = ancho < 640
  const alto = typeof window === 'undefined' ? 800 : window.innerHeight
  const W = Math.min(movil ? ancho - MARGEN * 2 : paso?.ancho ?? 360, ancho - MARGEN * 2)
  // El globo se pone con su alto MEDIDO, sin tapar la pieza (en el teléfono, sus botones tampoco).
  const pos = colocar({ hueco, ancho, alto, W, H: Math.min(altoGlobo || 220, alto - MARGEN * 2), movil, margen: MARGEN })
  const textoBoton = typeof paso?.boton === 'object' ? paso.boton.texto : paso?.boton ?? (ultimo && alFinal !== 'minimizar' ? 'Entendido' : <>Siguiente <ArrowRightIcon /></>)
  const icono = 'grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring outline-none'

  return createPortal(
    <AnimatePresence>
      {abierta && (
        <motion.div key="recorrido" className="pointer-events-none fixed inset-0 z-[1500]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          {/* El velo: un reflector (el hueco con una sombra enorme alrededor). La máscara SVG no se
              componía bien en algunos navegadores y el velo casi no se veía. */}
          {!paso.libre && (hueco
            ? <motion.div aria-hidden="true" className="absolute rounded-2xl" style={{ boxShadow: '0 0 0 200vmax rgb(0 0 0 / 0.5)' }} initial={false}
                animate={{ left: hueco.x, top: hueco.y, width: hueco.w, height: hueco.h }} transition={{ type: 'spring', stiffness: 300, damping: 32 }} />
            : <div aria-hidden="true" className="absolute inset-0" style={{ background: 'rgb(0 0 0 / 0.5)' }} />)}
          {/* La máscara no cuenta para los toques: cuatro franjas alrededor del hueco los paran. También
              en los pasos «libres» (sin oscurecer): mientras Hojita señala algo, lo demás no se toca. */}
          {/* Lo señalado se deja tocar SOLO si el paso pide hacer algo (listo, alTocar, libre, tocable); si
              solo explica («Las capas»), también se bloquea: se mira, no se toca (pedido). */}
          {paso.bloquear !== false && (hueco && ('listo' in paso || paso.alTocar || paso.libre || paso.tocable)
            ? [{ left: 0, top: 0, right: 0, height: Math.max(0, hueco.y) }, { left: 0, top: hueco.y + hueco.h, right: 0, bottom: 0 }, { left: 0, top: hueco.y, width: Math.max(0, hueco.x), height: hueco.h }, { left: hueco.x + hueco.w, top: hueco.y, right: 0, height: hueco.h }]
            : [{ inset: 0 }]).map((st, k) => <div key={k} className="pointer-events-auto absolute" style={st} />)}
          {/* El aro que late alrededor de lo que se explica. Entra de nuevo en cada visita (al repetir el
              paso se vuelve a ver cómo señala la pieza). */}
          {hueco && (
            <motion.div key={`aro-${s.visita}`} aria-hidden="true" className="absolute rounded-2xl ring-2 ring-primary ring-offset-2 ring-offset-transparent"
              style={{ left: hueco.x, top: hueco.y, width: hueco.w, height: hueco.h }}
              initial={reducir ? false : { scale: 1.3, opacity: 0 }} animate={{ scale: 1, opacity: [0.9, 0.35, 0.9] }}
              transition={{ scale: { type: 'spring', stiffness: 260, damping: 18 }, opacity: { duration: 1.8, repeat: Infinity } }} />
          )}
          <motion.div ref={globo} role="dialog" aria-label={`${etiqueta}, paso ${i + 1} de ${total}`} tabIndex={-1} layout initial={{ opacity: 0, y: 8, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
            {...gesto} transition={{ type: 'spring', stiffness: 380, damping: 32 }} style={{ ...pos, width: W }}
            // `data-confirmar`: los Escape de la vista de abajo (asistente, detalle) no la cierran con la guía encima.
            data-confirmar=""
            className="pointer-events-auto absolute max-h-[calc(100dvh-24px)] touch-pan-y overflow-y-auto overflow-x-hidden rounded-2xl border bg-popover p-3.5 text-sm shadow-xl/10 outline-none [scrollbar-width:none]">
            <div className="flex items-start gap-3">
              <Hojita ref={hojita} tam={40} animo={s.saliendo ? 'preocupado' : paso.animo ?? (espera ? 'pensativo' : 'contento')} sombra={false} className="shrink-0" />
              <div className="min-w-0 flex-1" aria-live="polite">
                <p className="pe-[4.5rem] text-muted-foreground text-xs tabular-nums">{etiqueta}, {i + 1} de {total}</p>
                <AnimatePresence mode="wait" initial={false}>
                  {s.saliendo ? (
                    <motion.div key="salir" initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: [8, -3, 2, 0] }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
                      <p className="mt-0.5 font-semibold text-[15px] leading-snug">¿Salir de la guía?</p>
                      <p className="mt-1 text-pretty">La retomas cuando quieras: tócame y elige <Marcado texto="**Guíame paso a paso**" tono="bien" retraso={0.1} />. Si solo quieres verla después, <b className="font-medium">minimízala</b>.</p>
                    </motion.div>
                  ) : (
                    // La clave es la VISITA: repetir el paso vuelve a montar el texto y su marcador se pinta otra vez.
                    <motion.div key={`v-${s.visita}`} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.16 }}>
                      {paso.titulo && <p className="mt-0.5 font-semibold text-[15px] leading-snug">{paso.titulo}</p>}
                      <p className="mt-1 text-pretty"><Marcado texto={paso.texto} tono={paso.tono ?? 'aviso'} /></p>
                      {espera && <p className="mt-2 text-muted-foreground text-xs">Cuando lo hagas, sigo yo.</p>}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
            {paso.dibujo && !s.saliendo && <div className="mt-3">{paso.dibujo}</div>}
            {/* Arriba: empezar de nuevo, minimizar y salir (salir pregunta antes). */}
            <div className="absolute top-1.5 right-1.5 flex gap-0.5">
              {i > 0 && !s.saliendo && <button type="button" onClick={() => d({ tipo: 'inicio' })} aria-label="Empezar la guía desde el principio" title="Empezar de nuevo" className={icono}><RotateCcwIcon className="size-3.5" /></button>}
              <button type="button" onClick={() => d({ tipo: 'minimizar' })} aria-label="Minimizar la guía para seguir después" title="Minimizar" className={icono}><MinusIcon className="size-4" /></button>
              <button type="button" onClick={() => d({ tipo: 'preguntarSalir' })} aria-label="Salir de la guía" title="Salir de la guía" className={icono}><XIcon className="size-3.5" /></button>
            </div>
            {s.saliendo ? (
              <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5">
                <Button size="sm" variant="ghost" onClick={() => d({ tipo: 'seguir' })}>Seguir con la guía</Button>
                <Button size="sm" variant="outline" onClick={() => d({ tipo: 'minimizar' })}><MinusIcon />Minimizar</Button>
                <DropletButton size="sm" tone="destructive" onClick={() => onTerminar?.(false)}>Salir</DropletButton>
              </div>
            ) : (
              <nav aria-label="Pasos de la guía" className="mt-3 flex flex-wrap items-center gap-1 border-t pt-2.5">
                {/* En el primero no hay «Anterior»: ahí va «Saltar la guía» a la vista (también es la ✕ de arriba). */}
                {i > 0
                  ? <Button size="sm" variant="ghost" onClick={() => d({ tipo: 'anterior' })} aria-label="Paso anterior"><ArrowLeftIcon />Anterior</Button>
                  : <Button size="sm" variant="ghost" onClick={() => d({ tipo: 'preguntarSalir' })}>Saltar la guía</Button>}
                <Button size="sm" variant="ghost" onClick={() => d({ tipo: 'repetir' })} aria-label="Repetir este paso" title="Vuelve a enseñarlo"><Undo2Icon />Repetir</Button>
                <span className="ms-auto" />
                {espera
                  ? <Button size="sm" variant="outline" onClick={() => avanzar()}><SkipForwardIcon />Saltar paso</Button>
                  : <DropletButton size="sm" onClick={() => avanzar()}>{textoBoton}</DropletButton>}
              </nav>
            )}
          </motion.div>
        </motion.div>
      )}
      {/* Minimizada: Hojita se queda a la vista con su globo corto; tocarla retoma el MISMO paso. Abajo
          al centro, encima del Dock del teléfono (lo que más se toca va a los lados y arriba). */}
      {activo && paso && s.minimizada && (
        <motion.button key="minimizada" type="button" onClick={() => d({ tipo: 'retomar' })}
          aria-label={`Continuar la guía: ${etiqueta}, paso ${i + 1} de ${total}`}
          initial={{ opacity: 0, y: 16, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.9 }} transition={{ type: 'spring', stiffness: 420, damping: 30 }}
          style={{ bottom: 'calc(var(--alto-dock, 0px) + 16px + env(safe-area-inset-bottom))' }}
          className="fixed left-1/2 z-[1500] flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-2 rounded-full border bg-popover py-1 ps-1 pe-4 text-left text-sm shadow-lg/10 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
          <Hojita tam={38} animo="contento" señala="derecha" sombra={false} />
          <span className="min-w-0 font-medium leading-tight">Aquí estoy para continuar la guía</span>
        </motion.button>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/** Visto o no, por guía (localStorage; si falla, cuenta como no vista y no truena). */
export const guiaVista = (clave) => { try { return localStorage.getItem(`simdes:guia-${clave}`) === '1' } catch { return false } }
export const marcarGuiaVista = (clave) => { try { localStorage.setItem(`simdes:guia-${clave}`, '1') } catch { /* sin almacenamiento */ } }
