import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, animate, motion } from 'motion/react'
import { ArrowUpIcon, XIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { colorEn } from './clima'
import { resortes } from '@/lib/resortes'

/**
 * El valor del clima en un punto, como en la app de antes (ValorCapaCursor), pulido:
 *
 *                      ┌──────────────────┐
 *                      │ ● 98 mm/mes      │      la línea sale del punto hasta la tarjeta, que se
 *                     /│ ▬▬▬▬▬●▬▬▬  89–105 │      pone donde cabe: en diagonal o a un LADO
 *                    / └──────────────────┘
 *                  ●  ← el cursor, o donde se tocó
 *
 *  - FLOTANTE (ratón): sigue al cursor, sin ×; se va al salir del mapa o quedarse sin dato. Nunca
 *    empuja a las fijas: va al final y se esconde si el cursor se acerca a una (para llegar a su ×).
 *  - FIJAS, «banderitas» (tocar o clic; hasta 5): ancladas a su punto, el mapa se mueve y lo
 *    siguen. Si su punto sale de la vista, en la orilla queda una flechita que lo señala
 *    (tocarla vuela ahí). Se quitan con su × (también en modo ícono).
 *
 * Acomodo: seis sitios alrededor del punto (cuatro diagonales y dos de lado). Cada uno se califica:
 * cuánto hay que recorrerlo para no salirse (orillas, panel, columna de botones), si pisa algo del
 * HUD (Hojita, buscador, botones), la tarjeta del punto tocado, otra banderita o el punto de otra.
 * El sitio que ya tenía lleva ventaja (histéresis): no brinca al mover el mapa. Si una no cabe junto
 * a su punto, TODAS pasan a pastilla (cifra y ×), pegadas a su punto con hilo corto. Al cambiar de sitio la tarjeta y su línea viajan con un resorte.
 * La posición se escribe directo al DOM en cada movimiento del mapa (transform); las cajas del HUD
 * se miden aparte (al pedirlo o cada 1.5 s), nunca por cuadro.
 */
const GUIA = 20, MARGEN = 8, MAX_FIJAS = 5, FLECHA = 22, BORDE = 12
// Rigidez y amortiguación del resorte que mueve una tarjeta a su sitio nuevo (rebasa apenas y se asienta).
const RIGIDEZ = 320, AMORTIGUA = 27
// pref: menos es mejor. Primero diagonales (se ven el punto y la tarjeta); de lado cuando arriba y abajo no caben o tapan.
const SITIOS = {
  ne: { pref: 0, en: (p, w, h) => [p.x + GUIA, p.y - GUIA * 0.5 - h] },
  se: { pref: 6, en: (p) => [p.x + GUIA, p.y + GUIA * 0.5] },
  no: { pref: 8, en: (p, w, h) => [p.x - GUIA - w, p.y - GUIA * 0.5 - h] },
  so: { pref: 12, en: (p, w) => [p.x - GUIA - w, p.y + GUIA * 0.5] },
  e: { pref: 16, en: (p, w, h) => [p.x + GUIA, p.y - h / 2] },
  o: { pref: 18, en: (p, w, h) => [p.x - GUIA - w, p.y - h / 2] },
}
const RESORTE_ENTRA = { type: 'spring', stiffness: 380, damping: 24, mass: 0.8 }
const reducir = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

// `valores`: uno por dato elegido (dims), null donde no hay dato. Sirve si al menos uno tiene.
const conDato = (vs) => Array.isArray(vs) && vs.some((v) => v != null)

export const Banderitas = forwardRef(function Banderitas({ mapa, listo, dims, tapado, popup }, ref) {
  const [flotante, setFlotante] = useState(null) // { lngLat, valor }
  const [fijas, setFijas] = useState([])          // [{ id, lngLat, valor }]
  const nodos = useRef(new Map())                 // id → { el, mover, pulso, tarjeta, linea, flecha, lado, full, chica, cur, vel, meta }
  const siguiente = useRef(1)
  const registros = useRef(new Map()) // id → su callback de ref (estable)
  const datosDe = useRef(new Map())
  const recienFijada = useRef(null) // {x,y}: la flotante no vuelve encima de la que acabas de fijar
  const capa = useRef(null)
  // Lo que no se mueve con el mapa (HUD) y el tamaño del mapa: se miden aparte, no por cuadro.
  const estorbos = useRef([]), lienzo = useRef({ W: 0, H: 0 }), tarjetaPunto = useRef(null)
  const sucio = useRef(true), medido = useRef(0)
  const compactas = useRef(false) // todas las fijas en pastilla (una regla para todas)
  // Tras quitar una, el tamaño de las demás no cambia hasta que se mueva el mapa o se ponga otra: si
  // crecieran al liberarse sitio, la × de la siguiente se movería justo cuando vas por ella.
  const congelada = useRef(false)
  if (import.meta.env.DEV) window.__banderitas = nodos.current // solo en desarrollo: para medirlas desde el arnés

  useImperativeHandle(ref, () => ({
    flotar: (lngLat, valores) => {
      const r = recienFijada.current, m = mapa.current
      if (r && m) { const p = m.project(lngLat); if (Math.hypot(p.x - r.x, p.y - r.y) < 24) return; recienFijada.current = null }
      setFlotante(conDato(valores) ? { lngLat, valores } : null)
    },
    soltar: () => setFlotante(null),
    fijar: (lngLat, valores) => {
      if (!conDato(valores)) return
      const id = siguiente.current++ // fuera del actualizador: StrictMode lo corre dos veces
      congelada.current = false
      setFijas((fs) => [...fs.slice(-(MAX_FIJAS - 1)), { id, lngLat, valores }])
      setFlotante(null)
      if (mapa.current) recienFijada.current = mapa.current.project(lngLat)
    },
    limpiar: () => { setFijas([]); setFlotante(null) },
    // Otra pieza flotante se abrió, se cerró o cambió de lado: volver a medir y acomodar.
    recolocar: () => { sucio.current = true; requestAnimationFrame(() => colocarRef.current()) },
    // Otra capa elegida: las banderitas se quedan en su punto y cambian su valor.
    recalcular: (fn) => setFijas((fs) => fs.map((f) => ({ ...f, valores: fn(f.lngLat) })).filter((f) => conDato(f.valores))),
  }), [])

  // Las cajas de lo que no se mueve con el mapa: los botones y tarjetas del HUD de la vista (todo lo
  // que se puede tocar encima del mapa) y la tarjeta del punto tocado, guardada RELATIVA a su punto.
  const medir = () => {
    const m = mapa.current
    const cont = m.getContainer(), c = cont.getBoundingClientRect()
    lienzo.current = { W: cont.clientWidth, H: cont.clientHeight }
    const raiz = cont.parentElement?.parentElement ?? document.body, area = c.width * c.height
    estorbos.current = [...raiz.querySelectorAll('[data-tarjeta-hud], .pointer-events-auto')]
      .filter((e) => !capa.current?.contains(e) && !cont.contains(e))
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width > 4 && r.height > 4 && r.width * r.height < area * 0.25 && r.right > c.left && r.left < c.right && r.bottom > c.top && r.top < c.bottom)
      .map((r) => ({ x: r.left - c.left, y: r.top - c.top, w: r.width, h: r.height }))
    const pp = popup?.current, el = pp?.isOpen() ? pp.getElement() : null
    if (el && !el.classList.contains('popup-tapada')) {
      const r = el.getBoundingClientRect(), q = m.project(pp.getLngLat())
      tarjetaPunto.current = { dx: r.left - c.left - q.x, dy: r.top - c.top - q.y, w: r.width, h: r.height }
    } else tarjetaPunto.current = null
    sucio.current = false; medido.current = performance.now()
  }

  // Colocar todas (con el mapa ya movido): punto, sitio, línea y flecha de la orilla.
  const colocar = () => {
    const m = mapa.current
    if (!m || !nodos.current.size) return
    if (sucio.current || performance.now() - medido.current > 1500) medir()
    const { W, H } = lienzo.current, t = tapado?.current ?? {}
    // El rectángulo libre: sin el panel (izquierda), la columna de botones (derecha) ni el Dock (abajo).
    const L = t.left ?? 0, R = W - (t.right ?? 0), T = 0, B = H - (t.bottom ?? 0)
    const base = [...estorbos.current]
    const tp = tarjetaPunto.current, pp = popup?.current
    let tarjeta = null
    if (tp && pp?.isOpen()) { const q = m.project(pp.getLngLat()); tarjeta = { x: q.x + tp.dx, y: q.y + tp.dy, w: tp.w, h: tp.h }; base.push(tarjeta) }
    // Las fijas primero (las más viejas eligen antes); la flotante al final: se acomoda a ellas, nunca al revés.
    const todos = [...nodos.current.values()].filter((n) => n.el && n.lngLat).sort((a, b) => (a.fija === b.fija ? a.orden - b.orden : a.fija ? -1 : 1))
    for (const n of todos) {
      const p = (n.p = m.project(n.lngLat))
      n.dentro = p.x >= L && p.x <= R && p.y >= T && p.y <= B
      if (n.el.dataset.fuera !== (n.dentro ? '' : 'si')) n.el.dataset.fuera = n.dentro ? '' : 'si'
      if (!n.dentro && n.flecha) {
        // La flechita en la orilla, en la recta del centro al punto.
        const cx = (L + R) / 2, cy = (T + B) / 2, dx = p.x - cx, dy = p.y - cy
        const k = Math.min(dx ? (dx > 0 ? R - FLECHA - cx : L + FLECHA - cx) / dx : Infinity, dy ? (dy > 0 ? B - FLECHA - cy : T + FLECHA - cy) / dy : Infinity)
        n.flecha.style.transform = `translate3d(${Math.round(cx + dx * k - 16)}px, ${Math.round(cy + dy * k - 16)}px, 0)`
        n.flecha.firstChild.style.transform = `rotate(${(Math.atan2(dy, dx) * 180) / Math.PI + 90}deg)`
      }
    }
    // Una fija cuyo punto quedó bajo la tarjeta del punto tocado se desvanece (no hay sitio que la
    // deje ver su punto) y vuelve sola cuando la tarjeta se va o el mapa la destapa.
    for (const n of todos) {
      if (!n.fija) continue
      const bajo = Boolean(tarjeta && n.dentro && n.p.x > tarjeta.x && n.p.x < tarjeta.x + tarjeta.w && n.p.y > tarjeta.y && n.p.y < tarjeta.y + tarjeta.h)
      if ((n.el.dataset.oculta === 'si') !== bajo) n.el.dataset.oculta = bajo ? 'si' : ''
      n.bajoTarjeta = bajo
    }
    const fijos = todos.filter((n) => n.fija && n.dentro && !n.bajoTarjeta), flot = todos.find((n) => !n.fija && n.dentro)
    const tamDe = (n, chica) => (chica ? n.chica ?? { w: 112, h: 34 } : n.full ?? { w: 200, h: 80 })
    // Califica un sitio: lo que hay que correrlo para no salirse, si pisa algo o el punto de otra.
    const evaluar = (n, clave, { w, h }, holgura, ocupado) => {
      const p = n.p, [x0, y0] = SITIOS[clave].en(p, w, h)
      const x = Math.min(Math.max(x0, L + MARGEN), R - MARGEN - w), y = Math.min(Math.max(y0, T + MARGEN), B - MARGEN - h)
      let s = SITIOS[clave].pref + (Math.abs(x - x0) + Math.abs(y - y0)) * 3
      if (p.x > x - 6 && p.x < x + w + 6 && p.y > y - 6 && p.y < y + h + 6) s += 2000 // se taparía su propio punto
      for (const r of ocupado) {
        const ix = Math.min(x + w, r.x + r.w) - Math.max(x, r.x) + holgura, iy = Math.min(y + h, r.y + r.h) - Math.max(y, r.y) + holgura
        if (ix > 0 && iy > 0) s += 1000 + (ix * iy) / 20
      }
      for (const q of fijos) if (q !== n && q.p.x > x - 8 && q.p.x < x + w + 8 && q.p.y > y - 8 && q.p.y < y + h + 8) s += 600
      if (clave === n.lado) s -= 30 // histéresis: el sitio que ya tenía gana los empates cercanos
      return { clave, x, y, w, h, s }
    }
    const mejor = (n, tam, holgura, ocupado) => Object.keys(SITIOS).map((k) => evaluar(n, k, tam, holgura, ocupado)).reduce((a, b) => (b.s < a.s ? b : a))
    // Un acomodo de TODAS las fijas en un tamaño. Una fija se QUEDA en su sitio mientras le sirva
    // (no pisa nada ni tapa su punto), aunque se libere uno mejor; bajo el puntero no se mueve nunca.
    const plan = (chica, holgura) => {
      const ocupado = [...base], sitios = new Map()
      let choca = false
      for (const n of fijos) {
        const tam = tamDe(n, chica), aqui = n.lado ? evaluar(n, n.lado, tam, holgura, ocupado) : null
        const el = aqui && (aqui.s < 1000 || n.bajoPuntero) ? aqui : mejor(n, tam, holgura, ocupado)
        choca ||= el.s >= 1000
        sitios.set(n, el); ocupado.push(el)
      }
      return { sitios, ocupado, choca }
    }
    // Una regla para todas: completas mientras TODAS quepan junto a su punto; si una no cabe, todas
    // pasan a pastilla (punto, cifra y ×). Volver a completas pide más aire (no parpadea en el límite)
    // y no pasa con el puntero encima de una.
    const eranChicas = compactas.current, quieta = congelada.current || fijos.some((n) => n.bajoPuntero)
    let chicas = eranChicas, acomodo = plan(eranChicas, 6)
    if (!quieta && !eranChicas && acomodo.choca) { chicas = true; acomodo = plan(true, 6) }
    else if (!quieta && eranChicas) { const g = plan(false, 20); if (!g.choca) { chicas = false; acomodo = g } }
    compactas.current = chicas
    const ponerEn = (n, el) => {
      const p = n.p
      if ((n.el.dataset.compacta === 'si') !== chicas) { n.el.dataset.compacta = chicas ? 'si' : ''; latido(n) }
      n.lado = el.clave
      n.el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`
      // La línea llega al lado de la tarjeta más cercano a su punto (un poco adentro: se mete bajo ella).
      const bx = Math.min(BORDE, el.w / 2), by = Math.min(BORDE, el.h / 2)
      const lx = Math.min(Math.max(p.x, el.x + bx), el.x + el.w - bx), ly = Math.min(Math.max(p.y, el.y + by), el.y + el.h - by)
      n.meta = [el.x - p.x, el.y - p.y, lx - p.x, ly - p.y]
      // La tarjeta crece y se recoge desde el lado de su punto.
      const origen = `${Math.round(lx - el.x)}px ${Math.round(ly - el.y)}px`
      if (n.origen !== origen) { n.origen = origen; n.tarjeta.style.transformOrigin = origen; n.pulso.style.transformOrigin = origen }
      if (!n.cur || reducir()) { n.cur = [...n.meta]; n.vel = [0, 0, 0, 0] }
      pintarNodo(n)
      if (n.meta.some((v, k) => Math.abs(v - n.cur[k]) > 0.3)) fluir()
    }
    for (const [n, el] of acomodo.sitios) ponerEn(n, el)
    if (flot) {
      // La flotante es el cursor: si va hacia una fija (a su ×), se aparta ELLA (se esconde); la fija ni se entera.
      const p = flot.p, sobre = fijos.some((n) => { const r = acomodo.sitios.get(n); return p.x > r.x - 16 && p.x < r.x + r.w + 16 && p.y > r.y - 16 && p.y < r.y + r.h + 16 })
      if ((flot.el.dataset.oculta === 'si') !== sobre) flot.el.dataset.oculta = sobre ? 'si' : ''
      if (!sobre) ponerEn(flot, mejor(flot, tamDe(flot, chicas), 6, acomodo.ocupado))
    }
  }
  // Pasó de tarjeta a ícono o al revés: un latido con resorte en vez de un cambio seco.
  const latido = (n) => { if (n.pulso && !reducir()) animate(n.pulso, { scale: [0.82, 1], opacity: [0.35, 1] }, { ...RESORTE_ENTRA, opacity: { duration: 0.18 } }) }
  const pintarNodo = (n) => {
    n.mover.style.transform = `translate3d(${n.cur[0].toFixed(1)}px, ${n.cur[1].toFixed(1)}px, 0)`
    n.linea?.setAttribute('x2', n.cur[2].toFixed(1))
    n.linea?.setAttribute('y2', n.cur[3].toFixed(1))
  }
  // Un solo bucle (resorte con inercia) para todas las tarjetas que cambian de sitio; duerme cuando llegan.
  const bucle = useRef(0)
  const fluir = () => {
    if (bucle.current) return
    let previo = performance.now()
    const paso = (t) => {
      const dt = Math.min(0.05, (t - previo) / 1000); previo = t
      let falta = false
      for (const n of nodos.current.values()) {
        if (!n.cur || !n.meta) continue
        let mueve = false
        for (let i = 0; i < 4; i++) {
          if (Math.abs(n.meta[i] - n.cur[i]) < 0.3 && Math.abs(n.vel[i]) < 2) { n.cur[i] = n.meta[i]; n.vel[i] = 0; continue }
          for (let r = dt; r > 0; r -= 1 / 120) { const s = Math.min(r, 1 / 120); n.vel[i] += (RIGIDEZ * (n.meta[i] - n.cur[i]) - AMORTIGUA * n.vel[i]) * s; n.cur[i] += n.vel[i] * s }
          mueve = true
        }
        pintarNodo(n)
        falta ||= mueve
      }
      bucle.current = falta ? requestAnimationFrame(paso) : 0
    }
    bucle.current = requestAnimationFrame(paso)
  }
  useEffect(() => () => cancelAnimationFrame(bucle.current), [])
  const colocarRef = useRef(colocar)
  colocarRef.current = colocar
  useEffect(() => {
    const m = mapa.current
    if (!m) return undefined
    const f = () => colocarRef.current()
    const otraVez = () => { sucio.current = true; f() }
    const suelta = () => { congelada.current = false }
    m.on('move', f); m.on('resize', otraVez); m.on('movestart', suelta)
    return () => { m.off('move', f); m.off('resize', otraVez); m.off('movestart', suelta) }
  }, [mapa, listo]) // `listo`: el mapa existe recién DESPUÉS de este efecto (los hijos corren primero)
  // El tamaño real de cada tarjeta (completa o ícono) llega por aquí, sin medir en cada cuadro.
  const vigia = useRef(null)
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined
    let cuadro = 0
    vigia.current = new ResizeObserver((es) => {
      for (const e of es) {
        const n = e.target.__banderita, b = e.borderBoxSize?.[0]
        if (!n) continue
        const tam = { w: b?.inlineSize ?? e.target.offsetWidth, h: b?.blockSize ?? e.target.offsetHeight }
        if (n.el?.dataset.compacta === 'si') n.chica = tam; else n.full = tam
      }
      if (!cuadro) cuadro = requestAnimationFrame(() => { cuadro = 0; colocarRef.current() })
    })
    for (const n of nodos.current.values()) if (n.tarjeta) vigia.current.observe(n.tarjeta)
    return () => { cancelAnimationFrame(cuadro); vigia.current.disconnect(); vigia.current = null }
  }, [])
  useLayoutEffect(() => { colocar() })

  if (!dims?.length) return null
  const registrar = (id, datos) => {
    const n = nodos.current.get(id)
    if (n) Object.assign(n, datos) // su punto y si es fija, al día (sin perder su lado ni su tamaño)
    if (!registros.current.has(id)) registros.current.set(id, (el) => {
      const previo = nodos.current.get(id)
      // El callback NO se borra al soltar (si se borrara, el render siguiente daría uno nuevo, React
      // soltaría y volvería a montar el nodo en CADA render y la banderita olvidaría su sitio: por eso
      // «esquivaba»). Se borra solo si de verdad se fue (después del montaje doble de StrictMode).
      if (!el) { if (previo?.tarjeta) vigia.current?.unobserve(previo.tarjeta); nodos.current.delete(id); queueMicrotask(() => { if (!nodos.current.has(id)) registros.current.delete(id) }); return }
      const tarjeta = el.querySelector('[data-tarjeta]')
      const nuevo = Object.assign(previo ?? {}, datosDe.current.get(id), { el, tarjeta, mover: el.querySelector('[data-mover]'), pulso: el.querySelector('[data-pulso]'), linea: el.querySelector('line'), flecha: el.querySelector('[data-flecha]') })
      // Su tamaño desde el primer cuadro (el vigía llega después): elige sitio con su caja real.
      if (tarjeta && !nuevo.full) nuevo.full = { w: tarjeta.offsetWidth, h: tarjeta.offsetHeight }
      if (tarjeta) { tarjeta.__banderita = nuevo; vigia.current?.observe(tarjeta) }
      nodos.current.set(id, nuevo)
    })
    datosDe.current.set(id, datos)
    return registros.current.get(id)
  }
  const lista = [...fijas.map((f) => ({ ...f, fija: true })), ...(flotante ? [{ id: 'flotante', ...flotante, fija: false }] : [])]

  return (
    <div ref={capa} className="pointer-events-none absolute inset-0 z-[4] overflow-hidden">
      <AnimatePresence>
        {lista.map((b) => (
          <Banderita key={b.id} b={b} dims={dims} registrar={registrar(b.id, { lngLat: b.lngLat, fija: b.fija, orden: typeof b.id === 'number' ? b.id : Infinity })}
            quitar={() => { congelada.current = true; setFijas((fs) => fs.filter((f) => f.id !== b.id)) }}
            ir={() => mapa.current?.flyTo({ center: b.lngLat, duration: 800 })} />
        ))}
      </AnimatePresence>
    </div>
  )
})

function Banderita({ b, dims, registrar, quitar, ir }) {
  // La principal (la que se pinta en el mapa) manda el color del punto.
  const filas = dims.map((dim, k) => {
    const v = b.valores?.[k]
    const pos = v == null ? null : dim.max > dim.min ? (v - dim.min) / (dim.max - dim.min) : 0.5
    return { dim, v, pos, color: pos == null ? 'var(--muted-foreground)' : colorEn(dim.stops, pos) }
  })
  const primera = filas.find((f) => f.v != null) ?? filas[0]
  const color = primera.color
  const varias = filas.length > 1
  const fmt = (f) => f.v.toLocaleString('es-MX', { maximumFractionDigits: f.dim.d })
  const cerrar = (
    <button type="button" onClick={quitar} aria-label="Quitar el valor"
      className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground transition-[background-color,color,scale] duration-150 hover:bg-accent hover:text-foreground active:scale-90">
      <XIcon className="size-3.5" />
    </button>
  )
  return (
    <div ref={registrar} className="banderita absolute top-0 left-0 data-[fuera=si]:[&>[data-cuerpo]]:hidden data-[fuera=si]:[&>[data-flecha]]:flex">
      <div data-cuerpo="">
        <svg className="absolute top-0 left-0 overflow-visible" width="1" height="1" aria-hidden>
          <motion.line x1="0" y1="0" x2="0" y2="0" stroke="var(--foreground)" strokeOpacity="0.55" strokeWidth="1.5" strokeLinecap="round"
            initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} exit={{ pathLength: 0, transition: { duration: 0.14 } }} transition={resortes.suave} />
          <motion.circle cx="0" cy="0" r="5" fill={color} stroke="white" strokeWidth="2"
            initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0, transition: { duration: 0.16 } }} transition={{ type: 'spring', stiffness: 520, damping: 18 }} />
        </svg>
        <div data-mover="" className="absolute top-0 left-0">
          <div data-pulso="">
            {/* La tarjeta brota de su punto con un resorte (rebasa y se asienta) y se recoge hacia él al irse. */}
            <motion.div data-tarjeta="" onPointerEnter={b.fija ? (e) => { const n = e.currentTarget.__banderita; if (n) n.bajoPuntero = true } : undefined}
              onPointerLeave={b.fija ? (e) => { const n = e.currentTarget.__banderita; if (n) n.bajoPuntero = false } : undefined} initial={{ opacity: 0, scale: 0.45, filter: 'blur(6px)' }} animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
              exit={{ opacity: 0, scale: 0.5, filter: 'blur(4px)', transition: { duration: 0.18, ease: [0.4, 0, 1, 1] } }}
              transition={{ ...RESORTE_ENTRA, opacity: { duration: 0.16 }, filter: { duration: 0.22 } }}
              className={cn('banderita__tarjeta pointer-events-auto grid w-max min-w-44 max-w-64 gap-1.5 rounded-2xl border bg-popover px-3 py-2.5 text-popover-foreground shadow-lg/10 in-data-[compacta=si]:min-w-0 in-data-[compacta=si]:rounded-full in-data-[compacta=si]:py-1 in-data-[compacta=si]:ps-2.5 in-data-[compacta=si]:pe-1', !b.fija && 'pointer-events-none')}>
              {filas.map((f, k) => (
                <div key={f.dim.id} className={cn('grid gap-1', k > 0 && 'border-t pt-1.5 in-data-[compacta=si]:hidden')}>
                  <div className={cn('flex items-center gap-2 text-[11px] text-muted-foreground in-data-[compacta=si]:hidden', k === 0 && '-my-1')}>
                    <span className="size-2.5 shrink-0 rounded-full ring-2 ring-card" style={{ background: f.color }} />
                    <span className="min-w-0 flex-1 truncate">{f.dim.label}</span>
                    {k === 0 && (b.fija ? <span className="-me-2">{cerrar}</span> : <span className="h-7" />)}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="hidden size-2.5 shrink-0 rounded-full ring-2 ring-card in-data-[compacta=si]:block" style={{ background: f.color }} />
                    {f.v == null
                      ? <span className="text-muted-foreground text-xs">Sin dato aquí</span>
                      : <span className="flex items-baseline gap-1.5"><b className={cn('font-semibold leading-none tracking-tight tabular-nums in-data-[compacta=si]:text-[15px]', varias ? 'text-[17px]' : 'text-[22px]')}>{fmt(f)}</b><span className="text-muted-foreground text-xs">{f.dim.unidad}</span></span>}
                    {/* En modo ícono la × sigue a mano: se quita igual que la tarjeta completa. */}
                    {k === 0 && b.fija && <span className="hidden in-data-[compacta=si]:block">{cerrar}</span>}
                  </div>
                  {f.v != null && (
                    <div className="relative h-1.5 rounded-full in-data-[compacta=si]:hidden" style={{ background: `linear-gradient(to right, ${f.dim.stops.join(', ')})` }}>
                      <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card shadow-sm transition-[left] duration-300" style={{ left: `${f.pos * 100}%`, background: f.color }} />
                    </div>
                  )}
                </div>
              ))}
            </motion.div>
          </div>
        </div>
      </div>
      {b.fija && (
        <button type="button" data-flecha="" onClick={ir} aria-label={`Ir al punto${primera.v != null ? `: ${fmt(primera)} ${primera.dim.unidad}` : ''}`}
          className="pointer-events-auto absolute top-0 left-0 hidden size-8 place-items-center items-center justify-center rounded-full border bg-popover shadow-md" style={{ borderColor: color }}>
          <ArrowUpIcon className="size-4 transition-transform" />
        </button>
      )}
    </div>
  )
}
