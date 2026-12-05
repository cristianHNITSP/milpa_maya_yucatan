import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { useGestoCerrar } from '@/lib/gestoCerrar'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useIsPresent, useReducedMotion, useSpring, useTransform, useVelocity } from 'motion/react'
import { ArrowLeftIcon, ArrowRightIcon, ChevronDownIcon, ChevronUpIcon, MinusIcon, RotateCcwIcon, SkipForwardIcon, Undo2Icon, XIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { cn } from '@/lib/utils'
import { useModoEntrada } from '@/lib/modoEntrada'
import { SIN_GPU } from '@/lib/sinGpu'
import { BROTE, resortes, useGelatina } from '@/lib/resortes'
import { DropletButton } from '@/components/devl/droplet-button'
import { Hojita } from '@/simdes/Hojita'
import { Marcado } from '@/simdes/Marcado'
import { INICIO, alAvanzar, colocar, guia, interseccion, pideHacer, plan } from '@/simdes/recorridoEstado'

const MARGEN = 12 // de la burbuja a la orilla de la pantalla
const AIRE = 8 // del hueco a la pieza que se explica

/** ¿Se ve de verdad? (con tamaño y sin `visibility: hidden`; lo oculto bajo un `Activity` o un `display: none` mide 0). */
const visible = (el) => {
  const r = el?.getBoundingClientRect()
  return Boolean(r && r.width > 0 && r.height > 0 && (el.checkVisibility?.({ visibilityProperty: true }) ?? true))
}
const selector = (o) => (o.includes('[') || o.startsWith('.') || o.startsWith('#') ? o : `[data-guia="${o}"]`)
/** Todas las piezas que se ven de un objetivo (un selector puede repetirse: la primera oculta no cuenta). */
function piezas(objetivo) {
  if (!objetivo) return []
  if (Array.isArray(objetivo)) return objetivo.flatMap(piezas)
  if (typeof objetivo === 'function') { const e = objetivo(); return e && visible(e) ? [e] : [] }
  return [...document.querySelectorAll(selector(objetivo))].filter(visible)
}
/** La pieza de un paso: `[data-guia="x"]`, un selector, una función o varios (el primero que se vea). */
const pieza = (objetivo) => piezas(objetivo)[0] ?? null
// Un botón que no se puede pulsar no lleva aro: no se le pide a nadie que lo toque.
const deshabilitada = (el) => Boolean(el && (el.matches?.(':disabled, [aria-disabled="true"]') || el.closest?.('[inert]')))
const caja = (r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })
// Los contenedores con desplazamiento que recortan a la pieza (la hoja del asistente en el teléfono), del más cercano al más lejano.
const recortadores = (el) => {
  const out = []
  for (let n = el?.parentElement; n && n !== document.body; n = n.parentElement) {
    const st = getComputedStyle(n)
    if (/(auto|scroll|hidden|clip)/.test(st.overflowY + st.overflowX)) out.push(n)
  }
  return out
}
// La parte de la pieza que de verdad se ve: recortada por esos contenedores. Antes el aro y el hueco rodeaban la pieza ENTERA
// aunque la hoja la tuviera desplazada fuera de la vista: el foco «no se movía bien» (reportado en el teléfono).
const cajaVisible = (el) => {
  let r = el.getBoundingClientRect()
  let x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom
  for (const n of recortadores(el)) {
    const c = n.getBoundingClientRect()
    x0 = Math.max(x0, c.left); y0 = Math.max(y0, c.top); x1 = Math.min(x1, c.right); y1 = Math.min(y1, c.bottom)
  }
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null
}

const igual = (a, b) => a === b || (a && b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5)
const escribiendo = (e) => e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"]')

// ---- Lo líquido: todo se mueve con resortes que conservan la velocidad (nada de desenfoque ni de bucles de cuadros) ----
const spr = (r) => ({ stiffness: r.stiffness, damping: r.damping }) // sin `mass` explícita: un undefined rompe la física
const topar = (v, m) => Math.max(-m, Math.min(m, v))
const RADIO = 16 // el de rounded-2xl: el del hueco y del globo en reposo
const sinMovimiento = () => document.documentElement.classList.contains('sin-movimiento')

/**
 * El hueco del velo como una GOTA: x, y, ancho y alto son resortes. Al viajar se estira hacia donde va (el borde de
 * adelante se adelanta, el de atrás se queda) y se afina de lado según la velocidad, el radio crece en vuelo y al
 * llegar rebota y se asienta. Cambiar el destino a media animación sigue desde donde va, con su velocidad.
 * `aro`: los mismos valores un pelo atrasados (otro resorte encima) para que el aro se sienta elástico.
 */
function useHuecoLiquido() {
  const x = useSpring(0, spr(resortes.gota)), y = useSpring(0, spr(resortes.gota))
  const w = useSpring(0, spr(resortes.gota)), h = useSpring(0, spr(resortes.gota))
  const vx = useVelocity(x), vy = useVelocity(y)
  const K = 0.018, M = 34 // px de estirón por px/s, y su tope
  const ex = ([a]) => topar(a * K, M)
  const left = useTransform([vx, vy, x], ([a, b, p]) => p + Math.min(0, ex([a])) + 0.15 * Math.abs(ex([b])))
  const top = useTransform([vy, vx, y], ([b, a, p]) => p + Math.min(0, ex([b])) + 0.15 * Math.abs(ex([a])))
  const width = useTransform([vx, vy, w], ([a, b, p]) => Math.max(8, p + Math.abs(ex([a])) - 0.3 * Math.abs(ex([b]))))
  const height = useTransform([vy, vx, h], ([b, a, p]) => Math.max(8, p + Math.abs(ex([b])) - 0.3 * Math.abs(ex([a]))))
  const radio = useTransform([vx, vy], ([a, b]) => RADIO + Math.min(14, Math.hypot(a, b) * 0.007))
  const est = spr(resortes.estela)
  const aro = { left: useSpring(left, est), top: useSpring(top, est), width: useSpring(width, est), height: useSpring(height, est), radio: useSpring(radio, est) }
  const ultimo = useRef('')
  const poner = (b, saltar) => {
    if (saltar) { x.jump(b.x); y.jump(b.y); w.jump(b.w); h.jump(b.h) }
    const clave = [b.x, b.y, b.w, b.h].map((n) => Math.round(n * 10)).join()
    if (clave === ultimo.current) return
    ultimo.current = clave
    x.set(b.x); y.set(b.y); w.set(b.w); h.set(b.h)
  }
  return { mv: { left, top, width, height, radio }, aro, poner }
}

/**
 * El globo (y la pastilla de «Aquí estoy…», que es EL MISMO globo encogido): posición con resorte y estirón por velocidad
 * (la gelatina de resortes.js), tamaño con resorte y radio que crece hasta ser píldora. `poner` fija el destino;
 * con `saltar` aparece ya ahí (o en `desde`, de donde brota).
 */
function useGloboLiquido() {
  const x = useSpring(0, spr(resortes.gota)), y = useSpring(0, spr(resortes.gota))
  const w = useSpring(0, spr(resortes.forma)), h = useSpring(0, spr(resortes.forma)), r = useSpring(RADIO, spr(resortes.forma))
  const gel = useGelatina(x, y, 0.1)
  const ultimo = useRef('')
  const poner = (b, saltar, desde) => {
    if (saltar) { w.jump(b.w); h.jump(b.h); r.jump(b.r); x.jump(desde?.x ?? b.x); y.jump(desde?.y ?? b.y); ultimo.current = '' }
    const clave = [b.x, b.y, b.w, b.h, b.r].map((n) => Math.round(n * 10)).join()
    if (clave === ultimo.current) return
    ultimo.current = clave
    x.set(b.x); y.set(b.y); w.set(b.w); h.set(b.h); r.set(b.r)
  }
  // Lo DIBUJADO nunca sale de la ventana (el rebote y el estirón se quedan adentro); el resorte sigue su curso sin acotar.
  const dentro = (a, tam, esc, ventana) => { const e = Math.max(0, (esc - 1) * tam / 2) + 2; return Math.max(e, Math.min(a, ventana - tam - e)) } // deja sitio al estirón
  const dx = useTransform([x, w, gel.scaleX], ([a, b, c]) => dentro(a, b, c, window.innerWidth))
  const dy = useTransform([y, h, gel.scaleY], ([a, b, c]) => dentro(a, b, c, window.innerHeight))
  return { x, y, dx, dy, w, h, r, gel, poner }
}

/**
 * El aro de lo que se explica: UNO solo, que sigue al hueco. Late en reposo con una animación de opacidad del navegador
 * (corre en el compositor: cero cuadros de JavaScript) y, al llegar a cada paso, da un latido: una onda que crece y se
 * desvanece una vez. Quieto si es enorme (el mapa) o si se pidió menos movimiento.
 */
function Aro({ mv, enorme, quieto, visita }) {
  const latido = useRef(null), onda = useRef(null)
  const fijo = quieto || enorme
  useEffect(() => {
    const el = latido.current
    if (!el || fijo || !el.animate) return undefined
    const a = el.animate([{ opacity: 0.9 }, { opacity: 0.35 }, { opacity: 0.9 }], { duration: 1800, iterations: Infinity })
    return () => a.cancel()
  }, [fijo])
  useEffect(() => {
    if (fijo || !onda.current?.animate) return undefined
    const t = setTimeout(() => onda.current?.animate([{ transform: 'scale(1)', opacity: 0.55 }, { transform: 'scale(1.3)', opacity: 0 }], { duration: 700, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' }), 420)
    return () => clearTimeout(t)
  }, [visita, fijo])
  return (
    <motion.div aria-hidden="true" className="absolute top-0 left-0" style={{ x: mv.left, y: mv.top, width: mv.width, height: mv.height, borderRadius: mv.radio }}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.15 }}>
      <div ref={latido} className="size-full rounded-[inherit] ring-2 ring-primary ring-offset-2 ring-offset-transparent" style={{ opacity: fijo ? 0.8 : undefined }} />
      <div ref={onda} className="absolute inset-0 rounded-[inherit] opacity-0 ring-2 ring-primary" />
    </motion.div>
  )
}

/** Una capa del contenido del globo: la vigente se mide (con un ResizeObserver propio) y entra con fundido cuando la caja ya va llegando; la que se va no se toca ni se mide. */
function Capa({ alMedir, ancho, quieto, className, children }) {
  const ref = useRef(null), presente = useIsPresent(), vigente = useRef(true)
  vigente.current = presente
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const leer = () => { if (vigente.current && el.offsetWidth && el.offsetHeight) alMedir(el.offsetWidth, el.offsetHeight) }
    leer()
    const ro = new ResizeObserver(leer); ro.observe(el)
    return () => ro.disconnect()
  }, [alMedir])
  return (
    <motion.div ref={ref} inert={!presente} style={ancho ? { width: ancho } : undefined} className={cn('col-start-1 row-start-1 justify-self-start', className)}
      initial={{ opacity: 0 }} animate={{ opacity: 1, transition: quieto ? { duration: 0.1 } : { delay: 0.08, duration: 0.14 } }} exit={{ opacity: 0, transition: quieto ? { duration: 0.1 } : { delay: 0.12, duration: 0.12 } }}>
      {children}
    </motion.div>
  )
}

/**
 * Un recorrido guiado (sustituye a driver.js de la app anterior): oscurece todo menos la pieza
 * que se explica, Hojita lo dice en un globo y lo importante va con marcador (Highlighter).
 *
 * `pasos`: [{ objetivo, titulo, texto, animo, tono, listo, boton, libre, tocable, alEntrar }]
 *  - `listo` (booleano, se recalcula en cada render): el paso se cumple HACIENDO lo que pide
 *    (como en la app anterior: «avanza por estado real»); sin `listo`, avanza con «Siguiente».
 *  - `libre`: la persona usa la pieza entera (el mapa); lo que no es la pieza queda bajo el velo y sin tocar.
 *  - `tapar`: selector(s) de lo que está ENCIMA de la pieza (la hoja con «Continuar» sobre el mapa) y se
 *    oscurece y se bloquea también: lo que la guía no pide usar no debe parecer «el siguiente paso».
 *  - `aviso`: lo que falta para seguir (lo dice Hojita aquí; en el pie del asistente ya no hay mensajes).
 *  - `tocable`: la pieza señalada se puede usar en ese paso (el botón de «mi ubicación»), sin esperar a que se use.
 *  - `boton`: el texto del botón de avanzar (o `{ texto, onClick }` para hacer algo y terminar).
 *  - `alTocar`: tocar la pieza señalada termina la guía (la persona hace lo que se le propuso); con
 *    `'minimizar'`, la minimiza (el buscador: su lista sale donde iría el globo).
 *  - `bloquear: false`: no se bloquea nada (buscar: su lista de resultados sale fuera de lo señalado).
 *  - `alEntrar`: se corre cada vez que se enseña el paso (también al repetirlo o retomarlo).
 *  - `dibujo` (un nodo) va debajo del texto, a todo el ancho del globo; `ancho`: el del globo en la
 *    computadora (360 si no se dice), para que el dibujo se lea. `texto`, `dibujo` y `mini` pueden ser una
 *    función `(modo) => ...` con el modo de entrada ({ tactil, raton, teclado }): el gesto se enseña como lo hace
 *    la persona (dedo, rueda, teclas), no según el ancho de la pantalla.
 *  - `mini`: el dibujo en miniatura (≈3.5rem) de la tira compacta.
 *  - `cumple(base)` y `base()`: el paso se cumple HACIENDO algo que la guía no ve en el estado de React (acercar o mover el
 *    mapa): `base()` toma una foto al entrar y `cumple(base)` se mira mientras el paso está abierto. Si al llegar ya se
 *    cumplía, el paso se salta solo (yendo hacia adelante).
 *  - `acciones`: `[{ texto, onClick, despues: 'minimizar' | 'siguiente' }]`, botones propios del paso (los caminos de «Encuentra tu terreno»).
 *  - `respetar`: selectores de piezas que el globo no debe tapar (por defecto, el pie del asistente y «Continuar» si el paso pide actuar).
 *  - `velo: false`: un paso sin pieza que no oscurece (y, con `bloquear: false`, deja usar todo).
 *
 * En el teléfono, un paso `libre` (se actúa sobre el mapa) va en una TIRA compacta (título, gesto en miniatura y
 * controles; el texto se despliega al tocarla) y `colocar` la pone donde tape menos.
 * `onMinimizada(mano)`: avisa a la vista si la persona minimizó la guía (para volver a mostrar lo que la guía tapaba).
 * `onTerminar(completo)`: completo = llegó al final; false = «Salir de la guía».
 * `reiniciar`: al cambiar, vuelve al primer paso SIN reabrir si la persona la minimizó (el asistente, al
 *   cambiar de paso; antes se usaba `key` y perdía si estaba minimizada).
 * `alFinal="minimizar"`: guía por partes; pasado el último paso se minimiza y espera a la parte siguiente.
 * `llamada`: un número que, al cambiar, retoma la guía minimizada (el botón «Guíame» de la vista).
 */
export function Recorrido({ pasos, activo, onTerminar, etiqueta = 'Guía', reiniciar, alFinal, llamada, onMinimizada }) {
  const [s, d] = useReducer(guia, INICIO)
  const total = pasos.length
  const i = Math.min(s.i, Math.max(0, total - 1))
  const [cumplido, setCumplido] = useState({ visita: -1, ok: false }) // lo que mira `cumple`, por visita
  const bruto = pasos[i]
  const paso = bruto?.cumple ? { ...bruto, listo: cumplido.visita === s.visita && cumplido.ok } : bruto
  const abierta = Boolean(activo && paso && !s.minimizada)
  const reducir = useReducedMotion()
  const [cajaPieza, setCaja] = useState(null)
  const [tapas, setTapas] = useState([])
  const [sinUso, setSinUso] = useState(false) // la pieza señalada es un botón deshabilitado
  const [cedida, setCedida] = useState(false) // hay una confirmación abierta: va POR ENCIMA de la guía y se contesta
  const [ancho, setAncho] = useState(() => (typeof window === 'undefined' ? 1024 : window.innerWidth))
  const [medida, setMedida] = useState(null) // lo que MIDE el contenido del globo (o de la pastilla), sin su animación
  const modo = useModoEntrada()
  const res = (v) => (typeof v === 'function' ? v(modo) : v)
  const [cajasRespetar, setCajasRespetar] = useState([])
  const [desplegada, setDesplegada] = useState(false) // la tira compacta con su texto abierto
  const base = useRef(null), atras = useRef(false), mirarYa = useRef(null)
  const altos = useRef({ globo: 220, tira: 124 }), lugar = useRef(null), enTiraAhora = useRef(false)
  const globo = useRef(null), sonda = useRef(null), natural = useRef(null), globoListo = useRef(false), huecoListo = useRef(false)
  const hojita = useRef(null)
  const refHojita = useCallback((h) => { if (h) hojita.current = h }, []) // la capa que se va no borra la de la que llega
  const hl = useHuecoLiquido(), gl = useGloboLiquido()
  // «¿Salir de la guía?» se confirma en el mismo globo (como la app anterior: salir era rojo y preguntaba).
  const { gesto, estilo } = useGestoCerrar(() => d({ tipo: 'preguntarSalir' })) // deslizar la guía de lado = ✕ (pregunta si salir)

  useEffect(() => { if (activo) d({ tipo: 'abrir' }) }, [activo])
  const primera = useRef(true)
  useEffect(() => { if (primera.current) { primera.current = false; return } d({ tipo: 'reiniciar' }) }, [reiniciar])
  useEffect(() => { if (llamada) d({ tipo: 'retomar' }) }, [llamada])
  useEffect(() => { onMinimizada?.(Boolean(activo) && s.minimizada === 'mano') }, [activo, s.minimizada]) // eslint-disable-line react-hooks/exhaustive-deps

  // La pieza (y el alto del globo) se siguen CADA cuadro mientras la guía está abierta (hojas que suben,
  // el mapa que se mueve), pero solo se vuelve a pintar si de verdad se movió.
  const ultima = useRef(null), ultimasTapas = useRef('[]'), ultimasCajas = useRef('[]')
  useLayoutEffect(() => {
    if (!abierta) return undefined
    let raf = 0
    const mirar = () => {
      const el = pieza(paso?.objetivo), r = el ? cajaVisible(el) : null
      if (!igual(r, ultima.current)) { ultima.current = r; setCaja(r ? caja(r) : null) }
      setSinUso(deshabilitada(el))
      // Lo que está encima de la pieza (la hoja con «Continuar» sobre el mapa), recortado a ella: ahí se oscurece y se bloquea.
      const rr = r && { x: r.x - AIRE, y: r.y - AIRE, w: r.width + AIRE * 2, h: r.height + AIRE * 2 }
      const cubiertas = rr && paso?.tapar ? piezas(paso.tapar).map((t) => { const b = t.getBoundingClientRect(), c = interseccion(rr, { x: b.x, y: b.y, w: b.width, h: b.height }); return c && { ...c, r: parseFloat(getComputedStyle(t).borderTopLeftRadius) || 12 } }).filter(Boolean) : []
      const clave = JSON.stringify(cubiertas.map((c) => [c.x, c.y, c.w, c.h].map(Math.round)))
      if (clave !== ultimasTapas.current) { ultimasTapas.current = clave; setTapas(cubiertas) }
      // Una confirmación de la app (¿Salir sin guardar?) queda por debajo de la guía y sus botones, bloqueados: la guía se hace a un lado.
      setCedida(Boolean(document.querySelector('[data-confirmar]:not([data-recorrido])')))
      if (window.innerWidth !== ancho) setAncho(window.innerWidth)
      // Lo que el globo no debe tapar: lo que pide el paso y, si se actúa, el pie con «Continuar». Se salta lo que ES (o contiene) la pieza señalada.
      const { bruto: b, visita: v } = ahora.current
      const quiere = [...(b?.respetar ?? []), ...(pideHacer(b) ? ['pie-asistente', 'continuar'] : [])]
      const cajas = quiere.flatMap(piezas).filter((e) => !el || !(e === el || e.contains(el) || el.contains(e))).map((e) => { const q = e.getBoundingClientRect(); return { x: Math.round(q.x), y: Math.round(q.y), w: Math.round(q.width), h: Math.round(q.height) } })
      const claveR = JSON.stringify(cajas)
      if (claveR !== ultimasCajas.current) { ultimasCajas.current = claveR; setCajasRespetar(cajas) }
      // Un paso que se cumple haciendo algo en el mapa (moverlo, acercarlo): se mira aquí, que corre mientras algo se mueve.
      if (b?.cumple) {
        const ok = Boolean(b.cumple(base.current))
        // Yendo hacia atrás a uno que ya se cumplía no se vuelve a saltar: se explica y espera «Siguiente».
        if (ok && atras.current && venia.current.visita === v) venia.current.hecho = true
        setCumplido((c) => (c.visita === v && c.ok === ok ? c : { visita: v, ok }))
      }
    }
    mirarYa.current = mirar
    // Se mira cada cuadro SOLO mientras algo se mueve: un cambio en el DOM (que no sea de la propia guía, cuyo velo y aro
    // cambian de estilo a cada cuadro, ni de un dibujo SVG: el parpadeo de Hojita), un desplazamiento o un cambio de tamaño despiertan el bucle ~1.2 s; en
    // reposo duerme (antes corría 60 veces por segundo, siempre, con lecturas de layout). Un pulso cada 400 ms mira una vez y,
    // si la pieza se movió sin tocar el DOM (el mapa, animaciones del navegador), despierta el bucle.
    let hasta = 0
    const bucle = () => { mirar(); raf = performance.now() < hasta ? requestAnimationFrame(bucle) : 0 }
    const despertar = () => { hasta = performance.now() + 1200; if (!raf) raf = requestAnimationFrame(bucle) }
    const mo = new MutationObserver((ms) => { if (ms.some((m) => !m.target.ownerSVGElement && !m.target.closest?.('[data-recorrido-raiz]'))) despertar() })
    mo.observe(document.body, { attributes: true, childList: true, subtree: true })
    window.addEventListener('scroll', despertar, true); window.addEventListener('resize', despertar)
    // En el iPhone la barra de direcciones y el teclado mueven la vista sin un `resize` de la ventana.
    window.visualViewport?.addEventListener('resize', despertar); window.visualViewport?.addEventListener('scroll', despertar)
    const pulso = setInterval(() => { const antes = ultima.current; mirar(); if (!igual(ultima.current, antes)) despertar() }, 400)
    mirar(); despertar()
    return () => {
      cancelAnimationFrame(raf); mo.disconnect(); clearInterval(pulso); window.removeEventListener('scroll', despertar, true); window.removeEventListener('resize', despertar)
      window.visualViewport?.removeEventListener('resize', despertar); window.visualViewport?.removeEventListener('scroll', despertar)
    }
  }, [abierta, paso?.objetivo, paso?.tapar, ancho])

  // Lo que ya venía hecho al llegar (un cultivo elegido de antemano) no se brinca: se explica y
  // espera «Siguiente». Solo avanza solo lo que se cumple DURANTE el paso. Se decide en cada VISITA
  // (no en cada número de paso): repetir o retomar vuelve a mirarlo.
  const venia = useRef({ visita: -1, hecho: false })
  if (venia.current.visita !== s.visita) venia.current = { visita: s.visita, hecho: Boolean(paso?.listo) }

  const ultimo = i >= total - 1
  const espera = Boolean(paso && 'listo' in paso && !paso.boton && !venia.current.hecho) // se cumple haciendo, no con un botón
  const retroceder = () => { atras.current = true; d({ tipo: 'anterior' }) }
  const avanzar = (conBoton = true) => {
    atras.current = false
    if (conBoton && typeof paso?.boton === 'object') { paso.boton.onClick?.(); onTerminar?.(true); return }
    const que = alAvanzar(i, total, alFinal)
    if (que === 'terminar') onTerminar?.(true)
    else if (que === 'minimizar') d({ tipo: 'minimizar', motivo: 'fin' })
    else d({ tipo: 'siguiente', total })
  }
  const ahora = useRef(null)
  ahora.current = { avanzar, retroceder, saliendo: s.saliendo, bruto, visita: s.visita }

  // Cada vez que se enseña un paso: lo suyo (abrir un panel, plegar la hoja), Hojita brinca y, si la
  // pieza quedó fuera de la vista (el detalle sin desplazar), se trae a la vista.
  useEffect(() => {
    if (!abierta) return undefined
    base.current = bruto?.base?.() ?? null
    setDesplegada(false)
    paso?.alEntrar?.()
    mirarYa.current?.()
    hojita.current?.saltar()
    const t = setTimeout(() => {
      const el = pieza(paso?.objetivo), r = el?.getBoundingClientRect()
      if (!r) return
      // Se trae a la vista también DENTRO de la hoja que la recorta (antes solo si se salía de la ventana). Si es más alta que
      // lo que cabe, se alinea por arriba: ahí empieza lo que se explica («Así quedó» explicaba una medida que había quedado
      // arriba, fuera de la vista, mientras se veía otra parte del panel).
      const v = cajaVisible(el), cabe = Math.min(...recortadores(el).map((n) => n.clientHeight), window.innerHeight)
      const completa = v && v.height >= Math.min(r.height, cabe) - 2
      if (!completa) el.scrollIntoView({ block: r.height > cabe ? 'start' : 'center', behavior: reducir ? 'auto' : 'smooth' })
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
      if (document.querySelector('[data-confirmar]:not([data-recorrido])')) return // la confirmación de la app se contesta primero
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); d({ tipo: ahora.current.saliendo ? 'seguir' : 'preguntarSalir' }); return }
      if (escribiendo(e) || ahora.current.saliendo) return
      // En un paso libre las flechas son del MAPA (moverse con el teclado es justo lo que se enseña): no cambian de paso.
      if (ahora.current.bruto?.libre) return
      if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); ahora.current.avanzar() }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); ahora.current.retroceder() }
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
    // En un paso libre el foco se queda donde está: el teclado es del mapa (flechas, + y −).
    if (!ahora.current.bruto?.libre && !escribiendo({ target: document.activeElement })) globo.current.focus({ preventScroll: true })
  })

  // La pieza puede ser más grande que la pantalla (el panel del paso en el teléfono): el hueco, el aro y lo
  // tocable son solo la parte que SE VE.
  const visibleDe = (c) => { if (!c) return null; const x = Math.max(0, c.x), y = Math.max(0, c.y), w = Math.min(c.x + c.width, window.innerWidth) - x, h = Math.min(c.y + c.height, window.innerHeight) - y; return w > 0 && h > 0 ? { x, y, width: w, height: h } : null }
  const vista = visibleDe(cajaPieza)
  const hueco = vista && { x: vista.x - AIRE, y: vista.y - AIRE, w: vista.width + AIRE * 2, h: vista.height + AIRE * 2 }
  const movil = ancho < 640 // el ANCHO del globo; dedo o ratón sale del modo de entrada
  const { tactil } = modo
  const alto = typeof window === 'undefined' ? 800 : window.innerHeight
  const W = Math.min(movil ? ancho - MARGEN * 2 : paso?.ancho ?? 360, ancho - MARGEN * 2)
  // En el teléfono, lo que se hace SOBRE el mapa va en una tira compacta que no se come la pantalla.
  const compacto = movil && Boolean(paso?.libre) && !s.saliendo
  // El globo se pone con su alto MEDIDO, donde tape menos (la pieza, el pie, la fila de arriba); si ningún globo
  // cabe sin tapar, `colocar` lo vuelve tira. `previo` evita que salte por un par de pixeles.
  const pos = colocar({ hueco, ancho, alto, W, H: Math.min(altos.current.globo, alto - MARGEN * 2), Hc: altos.current.tira, movil, margen: MARGEN, respetar: cajasRespetar, tira: compacto, sinTira: Boolean(paso?.acciones), previo: lugar.current })
  lugar.current = pos.lugar
  const enTira = movil && !s.saliendo && (compacto || pos.tira)
  enTiraAhora.current = enTira
  const { velo, bloqueo, aro } = paso ? plan(paso, hueco && { x: hueco.x, y: hueco.y, w: hueco.w, h: hueco.h }, { deshabilitada: sinUso }) : { velo: false, bloqueo: [], aro: false }
  const enorme = Boolean(hueco && hueco.w * hueco.h > ancho * alto * 0.45)
  const textoBoton = typeof paso?.boton === 'object' ? paso.boton.texto : paso?.boton ?? (ultimo && alFinal !== 'minimizar' ? 'Entendido' : <>Siguiente <ArrowRightIcon /></>)
  // Botones de icono: 2.75rem para el dedo, 2rem para el ratón (en rem: crecen con la letra).
  const icono = cn('grid place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring outline-none', tactil ? 'size-11' : 'size-8')
  const texto = res(paso?.texto), dibujo = res(paso?.dibujo), mini = res(paso?.mini)
  const plano = (t) => (typeof t === 'string' ? t.replace(/\*\*/g, '') : '')
  const hacer = (a) => { a.onClick?.(); if (a.despues === 'minimizar') d({ tipo: 'minimizar' }); else if (a.despues === 'siguiente') avanzar(false) }

  // La cabecera: UNA fila con el texto (que se parte por palabras) y, en su propia columna, ↺ — ×. Si no caben juntos
  // (letra grande, 320 px) los botones bajan a su renglón: nunca se encima.
  const controles = (
    <div className="-my-1.5 -me-1.5 ms-auto flex shrink-0 items-center">
      {i > 0 && !s.saliendo && <button type="button" onClick={() => d({ tipo: 'inicio' })} aria-label="Empezar la guía desde el principio" title="Empezar de nuevo" className={cn(icono, '@max-[16rem]:hidden')}><RotateCcwIcon className="size-3.5" /></button>}
      <button type="button" onClick={() => d({ tipo: 'minimizar' })} aria-label="Minimizar la guía para seguir después" title="Minimizar" className={icono}><MinusIcon className="size-4" /></button>
      <button type="button" onClick={() => d({ tipo: 'preguntarSalir' })} aria-label="Salir de la guía" title="Salir de la guía" className={icono}><XIcon className="size-3.5" /></button>
    </div>
  )
  const botonPrincipal = espera
    ? <Button size="sm" variant="outline" onClick={() => avanzar()}><SkipForwardIcon />Saltar paso</Button>
    : <DropletButton size="sm" onClick={() => avanzar()}>{textoBoton}</DropletButton>
  const cuerpoTexto = (
    <>
      <p className="mt-1 text-pretty wrap-break-word"><Marcado texto={texto} tono={paso?.tono ?? 'aviso'} /></p>
      {(paso?.aviso || espera) && <p className="mt-2 text-muted-foreground text-xs">{paso.aviso ?? 'Cuando lo hagas, sigo yo.'}</p>}
      {paso?.acciones && (
        <div className="mt-2.5 flex flex-col gap-1.5 @min-[22rem]:flex-row">
          {paso.acciones.map((a) => <DropletButton key={a.texto} size="sm" tone={a.tono ?? 'primary'} className="w-full @min-[22rem]:w-auto" onClick={() => hacer(a)}>{a.texto}</DropletButton>)}
        </div>
      )}
    </>
  )

  const pastilla = Boolean(s.minimizada)
  const quieto = Boolean(reducir) || SIN_GPU || (typeof document !== 'undefined' && sinMovimiento())
  const pastillaAhora = useRef(false)
  pastillaAhora.current = pastilla
  // Lo que mide el contenido de la capa vigente (la que se va no cuenta), SIN su animación: el contenedor crece con un resorte hasta ahí.
  const medir = useCallback((w, h) => {
    natural.current = { w, h }
    if (!pastillaAhora.current) altos.current[enTiraAhora.current ? 'tira' : 'globo'] = h + 2
    setMedida((m) => (m && Math.abs(m.w - w) < 1 && Math.abs(m.h - h) < 1 ? m : { w, h }))
  }, [])
  // Los destinos de los resortes. El hueco: solo mientras la guía está abierta (al reabrirla aparece ya en su sitio). El globo:
  // al empezar brota desde Hojita si está a la vista; minimizada, su destino es la pastilla, abajo al centro sobre el Dock.
  useLayoutEffect(() => {
    if (!abierta || !hueco) { huecoListo.current = false } else { hl.poner(hueco, !huecoListo.current || quieto); huecoListo.current = true }
    if (!(activo && paso)) { globoListo.current = false; return }
    if (!medida) return
    const w = pastilla ? medida.w + 2 : W, h = medida.h + 2
    let x = pos.left, y = pos.top
    if (pastilla) { x = (ancho - w) / 2; y = (sonda.current?.getBoundingClientRect().top ?? alto - 16) - h }
    const primera = !globoListo.current
    let desde = null
    if (primera && !pastilla && !quieto) { const r = pieza('hojita')?.getBoundingClientRect(); if (r) desde = { x: r.x + r.width / 2 - w / 2, y: r.y + r.height / 2 - h / 2 } }
    gl.poner({ x, y, w, h, r: pastilla ? h / 2 : RADIO }, primera || quieto, desde)
    globoListo.current = true
  })

  if (typeof document === 'undefined') return null

  return createPortal(
    <>
      <AnimatePresence>
        {abierta && (
          <motion.div key="recorrido" data-recorrido-raiz="" className="pointer-events-none fixed inset-0 z-(--z-guia)" style={{ visibility: cedida ? 'hidden' : 'visible' }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
            {/* El velo: un reflector (el hueco con una sombra enorme alrededor). La máscara SVG no se
                componía bien en algunos navegadores y el velo casi no se veía. Lo decide `plan`: velo, franjas y aro
                salen de lo MISMO, así que el hueco del velo es justo lo tocable. El hueco es una gota: se estira al viajar y rebota al llegar. */}
            {velo && (hueco
              ? <motion.div aria-hidden="true" className="absolute top-0 left-0" style={{ x: hl.mv.left, y: hl.mv.top, width: hl.mv.width, height: hl.mv.height, borderRadius: hl.mv.radio, boxShadow: '0 0 0 200vmax rgb(0 0 0 / 0.5)' }} />
              : <div aria-hidden="true" className="absolute inset-0" style={{ background: 'rgb(0 0 0 / 0.5)' }} />)}
            {/* La máscara no cuenta para los toques: las franjas alrededor del hueco los paran. Lo señalado solo se
                deja tocar si el paso pide hacer algo (listo, alTocar, libre, tocable); si solo explica, también se
                bloquea: se mira, no se toca. */}
            {bloqueo.map((st, k) => <div key={k} className="pointer-events-auto absolute" style={st} />)}
            {/* Lo que va encima de la pieza y la guía no pide usar: oscuro y sin tocar, como el resto. */}
            {paso.bloquear !== false && tapas.map((t, k) => <div key={`t${k}`} aria-hidden="true" className="pointer-events-auto absolute" style={{ left: t.x, top: t.y, width: t.w, height: t.h, borderRadius: t.r, background: 'rgb(0 0 0 / 0.5)' }} />)}
            {/* El aro: UNO solo que sigue al hueco un pelo atrasado. Nunca en un botón deshabilitado. */}
            {hueco && aro && <Aro mv={hl.aro} enorme={enorme} quieto={quieto} visita={s.visita} />}
          </motion.div>
        )}
      </AnimatePresence>
      {/* El globo y la pastilla «Aquí estoy…» son UN solo objeto: minimizar lo encoge y lo lleva abajo al centro, retomar lo
          infla de vuelta. Brota al empezar y se recoge al terminar. */}
      <AnimatePresence>
        {activo && paso && (
          <div key="globo-raiz" data-recorrido-raiz="" className="pointer-events-none fixed inset-0 z-(--z-guia)" style={{ visibility: abierta && cedida ? 'hidden' : 'visible' }}>
            <div ref={sonda} aria-hidden="true" className="absolute left-0 h-0 w-0" style={{ bottom: 'calc(var(--alto-dock, 0px) + 16px + env(safe-area-inset-bottom))' }} />
            <motion.div className="pointer-events-none absolute top-0 left-0" style={{ x: gl.dx, y: gl.dy, width: gl.w, ...gl.gel }}
              variants={quieto ? { oculto: { opacity: 0 }, visible: { opacity: 1, transition: { duration: 0.15 } } } : BROTE} initial="oculto" animate="visible"
              exit={quieto ? { opacity: 0, transition: { duration: 0.15 } } : { ...BROTE.oculto, transition: resortes.gota }}>
              <motion.div ref={globo} role={pastilla ? undefined : 'dialog'} aria-label={pastilla ? undefined : `${etiqueta}, paso ${i + 1} de ${total}`} tabIndex={pastilla ? undefined : -1}
                {...gesto} drag={gesto.drag && !pastilla} style={{ ...estilo, height: medida ? gl.h : undefined, borderRadius: gl.r }}
                // `data-confirmar`: los Escape de la vista de abajo (asistente, detalle) no la cierran con la guía encima.
                data-confirmar={pastilla ? undefined : ''} data-recorrido=""
                className={cn('pointer-events-auto relative w-full touch-pan-y overflow-x-hidden overflow-y-auto border bg-popover text-sm shadow-xl/10 outline-none [scrollbar-width:none]', pastilla ? 'shadow-lg/10' : enTira ? (desplegada ? 'max-h-[70dvh]' : 'max-h-[35dvh]') : 'max-h-[calc(100dvh-24px)]')}>
                {/* Las capas se apilan en la MISMA celda: la vieja se queda a la vista mientras el globo viaja y cambia de alto, y la nueva
                    entra encima con un fundido cruzado cuando la caja ya va llegando. Nunca hay un cuadro sin contenido. */}
                <div className="grid">
                <AnimatePresence initial={false}>
                  {pastilla ? (
                    // Minimizada: Hojita se queda a la vista con su globo corto; tocarla retoma el MISMO paso.
                    <Capa key="pastilla" alMedir={medir} quieto={quieto} className="w-max max-w-[calc(100vw-26px)]">
                      <button type="button" onClick={() => d({ tipo: 'retomar' })} aria-label={`Continuar la guía: ${etiqueta}, paso ${i + 1} de ${total}`}
                        className="flex w-full items-center gap-2 rounded-full py-1 ps-1 pe-4 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
                        <Hojita tam={38} animo="contento" señala="derecha" sombra={false} />
                        <span className="min-w-0 font-medium leading-tight">Aquí estoy para continuar la guía</span>
                      </button>
                    </Capa>
                  ) : (
                    <Capa key={s.saliendo ? 'salir' : `v${s.visita}`} alMedir={medir} quieto={quieto} ancho={W - 2} className="@container p-3.5">
          {/* Dos cabeceras. Globo: Hojita a la izquierda; a su derecha, la línea chica («Bienvenida, 3 de 10») con ↺ — × en el MISMO
                renglón, y debajo el título a todo ese ancho. Con poco ancho la línea chica queda en «3 de 10». Tira: miniatura, título y controles en una fila. */}
            {enTira ? (
              <div className="flex flex-wrap items-start gap-x-2 gap-y-1">
                <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl @max-[16rem]:hidden bg-[color-mix(in_srgb,var(--success)_8%,var(--background))]">
                  {mini ?? <Hojita ref={refHojita} tam={32} animo={paso.animo ?? (espera ? 'pensativo' : 'contento')} sombra={false} />}
                </div>
                <div className="min-w-[5rem] flex-1">
                  <p className="sr-only">{etiqueta}, {i + 1} de {total}</p>
                  <div>
                      {s.saliendo
                        ? <p className="mt-0.5 font-semibold text-[15px] leading-snug">¿Salir de la guía?</p>
                        : paso.titulo && (enTira
                          ? <button type="button" onClick={() => setDesplegada((v) => !v)} aria-expanded={desplegada} className="mt-0.5 block w-full text-left font-semibold text-[15px] leading-snug wrap-break-word outline-none focus-visible:underline">{paso.titulo}</button>
                          : <p className="mt-0.5 font-semibold text-[15px] leading-snug wrap-break-word">{paso.titulo}</p>)}
                    </div>
                </div>
                {controles}
              </div>
            ) : (
              <div className="flex items-start gap-x-2">
                <Hojita ref={refHojita} tam={movil ? 32 : 40} animo={s.saliendo ? 'preocupado' : paso.animo ?? (espera ? 'pensativo' : 'contento')} sombra={false} className="shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-x-2">
                    <p className="min-w-0 flex-1 text-muted-foreground text-xs tabular-nums"><span className="@max-[16rem]:hidden">{etiqueta}, </span>{i + 1} de {total}</p>
                    {controles}
                  </div>
                  <div>
                      {s.saliendo
                        ? <p className="mt-0.5 font-semibold text-[15px] leading-snug">¿Salir de la guía?</p>
                        : paso.titulo && (enTira
                          ? <button type="button" onClick={() => setDesplegada((v) => !v)} aria-expanded={desplegada} className="mt-0.5 block w-full text-left font-semibold text-[15px] leading-snug wrap-break-word outline-none focus-visible:underline">{paso.titulo}</button>
                          : <p className="mt-0.5 font-semibold text-[15px] leading-snug wrap-break-word">{paso.titulo}</p>)}
                    </div>
                </div>
              </div>
            )}
            <div aria-live="polite">
              {s.saliendo ? (
                <p className="mt-1.5 text-pretty wrap-break-word">La retomas cuando quieras: tócame y elige <Marcado texto="**Guíame paso a paso**" tono="bien" retraso={0.1} />. Si solo quieres verla después, <b className="font-medium">minimízala</b>.</p>
              ) : (
                // La capa se llama por la VISITA: repetir el paso vuelve a montar el texto y su marcador se pinta otra vez.
                <div>
                  {enTira
                    ? (!desplegada && <p className="mt-1 line-clamp-2 text-muted-foreground text-xs">{plano(texto)}</p>)
                    : cuerpoTexto}
                </div>
              )}
            </div>
            {enTira && desplegada && !s.saliendo && <div className="mt-1">{cuerpoTexto}</div>}
            {(dibujo ?? (enTira ? mini : null)) && !s.saliendo && (!enTira || desplegada) && <div className="mt-3">{dibujo ?? mini}</div>}
            {s.saliendo ? (
              // Poco ancho (consulta de contenedor en rem): apilados a todo el ancho, «Seguir» primero; con ancho, en fila a la derecha.
              <div className="mt-3 flex flex-col gap-1.5 @min-[22rem]:flex-row @min-[22rem]:items-center @min-[22rem]:justify-end">
                <DropletButton size="sm" className="w-full @min-[22rem]:w-auto" onClick={() => d({ tipo: 'seguir' })}>Seguir con la guía</DropletButton>
                <DropletButton size="sm" tone="neutral" className="w-full @min-[22rem]:w-auto" onClick={() => d({ tipo: 'minimizar' })}><MinusIcon />Minimizar</DropletButton>
                <DropletButton size="sm" tone="destructive" className="w-full @min-[22rem]:w-auto" onClick={() => onTerminar?.(false)}>Salir</DropletButton>
              </div>
            ) : (
              // El pie: con poco ancho, el botón principal arriba a todo el ancho y «Anterior»/«Repetir» en dos columnas; con ancho, una fila.
              <nav aria-label="Pasos de la guía" className={cn('mt-3 border-t pt-2.5', enTira && !desplegada ? 'flex flex-wrap items-center justify-between gap-1.5' : 'flex flex-col gap-1.5 @min-[19rem]:flex-row @min-[19rem]:flex-wrap @min-[19rem]:items-center @min-[19rem]:gap-1')}>
                {/* Angosto: dos renglones fijos, el principal a todo el ancho y debajo los secundarios en UNA fila
                    (antes, en rejilla de dos columnas, tres secundarios quedaban descuadrados en renglones sueltos). */}
                <div className={enTira && !desplegada ? 'order-last ms-auto' : '[&>*]:w-full @min-[19rem]:order-last @min-[19rem]:ms-auto @min-[19rem]:[&>*]:w-auto'}>{botonPrincipal}</div>
                {enTira && !desplegada
                  ? <Button size="sm" variant="ghost" onClick={() => setDesplegada(true)} aria-label="Ver más: el gesto y el texto completo de este paso" aria-expanded="false" title="Ver más"><ChevronDownIcon /><span className="hidden @min-[16rem]:inline">Ver más</span></Button>
                  : <div className="flex items-center justify-between gap-1 @min-[19rem]:contents [&_button]:min-w-0 [&_.etiqueta]:hidden @min-[15rem]:[&_.etiqueta]:inline">
                      {enTira && <Button size="sm" variant="ghost" onClick={() => setDesplegada(false)} aria-label="Ver menos: volver a la tira corta" aria-expanded="true" title="Ver menos"><ChevronUpIcon /></Button>}
                      {/* En el primero no hay «Anterior»: ahí va «Saltar la guía» a la vista (también es la ✕ de arriba). */}
                      {i > 0
                        ? <Button size="sm" variant="ghost" onClick={retroceder} aria-label="Paso anterior"><ArrowLeftIcon /><span className="etiqueta">Anterior</span></Button>
                        : <Button size="sm" variant="ghost" onClick={() => d({ tipo: 'preguntarSalir' })}>Saltar la guía</Button>}
                      <Button size="sm" variant="ghost" onClick={() => d({ tipo: 'repetir' })} aria-label="Repetir este paso" title="Vuelve a enseñarlo"><Undo2Icon /><span className="etiqueta">Repetir</span></Button>
                    </div>}
              </nav>
            )}
                    </Capa>
                  )}
                </AnimatePresence>
                </div>
              </motion.div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>,
    document.body,
  )
}

/** Visto o no, por guía (localStorage; si falla, cuenta como no vista y no truena). */
export const guiaVista = (clave) => { try { return localStorage.getItem(`simdes:guia-${clave}`) === '1' } catch { return false } }
export const marcarGuiaVista = (clave) => { try { localStorage.setItem(`simdes:guia-${clave}`, '1') } catch { /* sin almacenamiento */ } }
