import { createContext, useCallback, useContext, useEffect, useId, useRef } from 'react'
import { cn } from '@/lib/utils'
import { GAMA } from './gama'

/**
 * Lo que flota sobre el mapa, como en las piezas líquidas de devl (liquid-segments, drip-tabs):
 * cada pieza es independiente y tiene su lugar, pero DETRÁS de ellas vive una sombra líquida de
 * cada una (una forma lisa del color de la tarjeta, bajo un filtro «goo»: desenfoque + corte de
 * alfa). Cuando dos piezas quedan a menos de ~10 px, sus sombras se funden en un puente; al
 * alejarse, el puente se estira y se rompe. Así se leen como un todo sin pisarse.
 *
 * Costo: solo mide mientras algo se mueve (un cambio en el DOM o de tamaño lo despierta y se
 * duerme tras ~20 cuadros quietos). En gama baja no hay filtro: el iPhone X no paga el desenfoque.
 *
 *   <HudLiquido className="…">  …  <div ref={useLiquido()}>pieza</div>  …  </HudLiquido>
 */
const Registro = createContext(null)

/**
 * Las formas visibles de una pieza: si la pieza es solo un envoltorio (sin curva propia: una
 * columna, una pila), se baja a sus hijos, cada uno con su radio. `data-sin-liquido` la excluye.
 */
function formasDe(el, nivel = 0) {
  // `data-gota`: una fuente de líquido escondida bajo el elemento (Hojita): no se ve, pero lo que
  // brota sale DE ahí y su cuello la une con ella (como la cola de un globo de diálogo).
  if (el.dataset?.gota != null) return [[el, 'gota']]
  if (el.dataset?.sinLiquido != null) return []
  const cs = getComputedStyle(el)
  if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return []
  const radio = parseFloat(cs.borderTopLeftRadius) || 0
  if (radio === 0 && nivel < 3 && el.children.length) return [...el.children].flatMap((h) => formasDe(h, nivel + 1))
  return [[el, radio]]
}

export function useLiquido() {
  const r = useContext(Registro)
  const previo = useRef(null)
  return useCallback((nodo) => {
    if (!r) return
    if (previo.current && previo.current !== nodo) r.quitar(previo.current)
    if (nodo) r.poner(nodo)
    previo.current = nodo
  }, [r])
}

export function HudLiquido({ className, children }) {
  const activo = true // el goo va solo en piezas chicas: cuesta poco
  const raiz = useRef(null)
  const nodos = useRef(new Set())
  const despertar = useRef(() => {})
  const capa = useRef(null) // las formas se escriben aquí directo (sin React: nada de un render por cuadro)
  const filtro = useRef(null)
  const id = `goo-${useId().replace(/:/g, '')}`
  const registro = useRef({
    poner: (n) => { nodos.current.add(n); despertar.current() },
    quitar: (n) => { nodos.current.delete(n); despertar.current() },
  }).current

  useEffect(() => {
    const el = raiz.current
    if (!activo || !el) return undefined
    // ── Como el liquid-cursor de devl: formas con resorte y gotas que las unen ─────────────────
    // Cada forma SIGUE a su pieza con un resorte exponencial (no salta): al moverse o crecer, la
    // sombra se estira detrás y el goo la deja como agua. Una pieza nueva (un consejo que se abre)
    // brota de la pieza más cercana y fluye a su lugar. Entre piezas a menos de CUELLO px se ponen
    // gotas en el hueco: el filtro las funde en un cuello de agua que se adelgaza y se rompe al
    // separarse. Duerme cuando todo llegó.
    const CUELLO = 26, RAPIDEZ = 16
    let cuadro = 0, quietos = 0, previo = 0
    const vivas = new Map() // nodo → forma mostrada [x, y, w, h, r]
    const medir = (ahora = performance.now()) => {
      const dt = Math.min((ahora - (previo || ahora)) / 1000, 1 / 30) || 1 / 60
      previo = ahora
      const base = el.getBoundingClientRect()
      const metas = []
      // Una pieza de VARIOS botones (la columna de controles) no entra al líquido: sus botones se
      // fundían entre sí (pedido: no a todos). Entran las piezas de una sola forma (el botón del
      // panel, el consejo de Hojita), que son las que se unen entre ellas.
      for (const [grupo, n, radioCss] of [...nodos.current].filter((x) => x.isConnected).flatMap((x) => formasDe(x).map(([e, r]) => [x, e, r]))) {
        // El elemento MISMO es el líquido: su fondo y su borde se apagan (CSS, abajo) y su cuerpo
        // pasa a ser esta forma con goo; así es él el que se estira y se funde, no una capa debajo.
        if (radioCss !== 'gota' && n.dataset.cuerpoLiquido == null) n.dataset.cuerpoLiquido = ''
        // Sin su transformación (tamaño de maquetación alrededor de su centro): un botón que se
        // hunde al presionarlo no arrastra la sombra.
        const q = n.getBoundingClientRect()
        const w = n.offsetWidth || q.width, h = n.offsetHeight || q.height
        if (w < 2 || h < 2) continue
        const cx = q.left + q.width / 2 - base.left, cy = q.top + q.height / 2 - base.top
        if (radioCss === 'gota') { const d = Math.min(w, h) * 0.5; metas.push([n, [cx - d / 2, cy - d / 2 + h * 0.08, d, d, d / 2], grupo, true]); continue }
        metas.push([n, [cx - w / 2, cy - h / 2, w, h, Math.min(radioCss || 12, h / 2, w / 2)], grupo])
      }
      const k = 1 - Math.exp(-RAPIDEZ * dt)
      let moviendo = false
      for (const [n, m, grupo, gota] of metas) {
        let f = vivas.get(n)
        if (!f) {
          // Brota de la forma ya viva más cercana (o de su propio centro, chiquita).
          const cx = m[0] + m[2] / 2, cy = m[1] + m[3] / 2
          let fuente = null, mejor = Infinity
          // Primero su fuente (la gota de su misma pieza: el consejo brota de Hojita).
          const propia = [...vivas.values()].find((g) => g.gota && g.grupo === grupo)
          if (propia) mejor = 0, fuente = propia
          else for (const g of vivas.values()) { const d = Math.hypot(g[0] + g[2] / 2 - cx, g[1] + g[3] / 2 - cy); if (d < mejor) { mejor = d; fuente = g } }
          const r0 = 10
          f = fuente && mejor < 260 ? [fuente[0] + fuente[2] / 2 - r0, fuente[1] + fuente[3] / 2 - r0, r0 * 2, r0 * 2, r0] : [cx - r0, cy - r0, r0 * 2, r0 * 2, r0]
          vivas.set(n, f)
        }
        f.grupo = grupo; f.gota = gota
        if (gota) { for (let a = 0; a < 5; a++) f[a] = m[a]; continue } // la fuente va donde está Hojita, sin resorte
        for (let a = 0; a < 5; a++) { const d = m[a] - f[a]; if (Math.abs(d) > 0.3) { f[a] += d * k; moviendo = true } else f[a] = m[a] }
      }
      for (const n of [...vivas.keys()]) if (!metas.some(([x]) => x === n)) vivas.delete(n)
      pintar([...vivas.values()])
      if (moviendo) quietos = 0; else quietos += 1
      cuadro = quietos < 20 ? requestAnimationFrame(medir) : 0
    }
    // El cuello entre dos formas: gotas en el hueco más corto, más gruesas cuanto más cerca.
    const cuellos = (fs) => {
      const gotas = []
      for (let a = 0; a < fs.length; a++) for (let b = a + 1; b < fs.length; b++) {
        const A = fs[a], B = fs[b]
        // Solo entre piezas DISTINTAS (el consejo y el botón del panel); los botones de una misma
        // columna no se unen entre sí (pedido).
        if (A.grupo === B.grupo ? !(A.gota || B.gota) : (A.gota || B.gota)) continue // la gota solo se une a lo suyo
        const dx = Math.max(0, Math.max(A[0], B[0]) - Math.min(A[0] + A[2], B[0] + B[2]))
        const dy = Math.max(0, Math.max(A[1], B[1]) - Math.min(A[1] + A[3], B[1] + B[3]))
        const hueco = Math.hypot(dx, dy)
        if (hueco > CUELLO) continue
        // El punto medio del hueco, sobre la franja que comparten.
        const x = dx > 0 ? (A[0] + A[2] < B[0] ? A[0] + A[2] + dx / 2 : B[0] + B[2] + dx / 2) : (Math.max(A[0], B[0]) + Math.min(A[0] + A[2], B[0] + B[2])) / 2
        const y = dy > 0 ? (A[1] + A[3] < B[1] ? A[1] + A[3] + dy / 2 : B[1] + B[3] + dy / 2) : (Math.max(A[1], B[1]) + Math.min(A[1] + A[3], B[1] + B[3])) / 2
        const r = 4 + (CUELLO - hueco) * 0.45
        gotas.push([x - r, y - r, r * 2, r * 2, r])
      }
      return gotas
    }
    const pintar = (todas) => {
      const c = capa.current
      if (!c) return
      // La gota escondida (Hojita) SOLO se pinta mientras algo brota de ella (su consejo abierto). Sola
      // no va: se veía como un círculo blanco suelto junto a Hojita al abrir el mapa (su posición se
      // quedaba vieja: lo que pasa dentro de Hojita, que respira y entra animada, no despierta al
      // líquido) y desaparecía al abrir y cerrar el consejo. Sigue viva para que el consejo brote de ahí.
      const fs = todas.filter((f) => !f.gota || todas.some((g) => !g.gota && g.grupo === f.grupo))
      const rs = [...fs, ...cuellos(fs)]
      // La región del goo: la caja de todas las formas, con margen para el desenfoque (y su sombra).
      const fl = filtro.current
      if (fl && rs.length) {
        const M = 24
        const x0 = Math.min(...rs.map((f) => f[0])) - M, y0 = Math.min(...rs.map((f) => f[1])) - M
        const x1 = Math.max(...rs.map((f) => f[0] + f[2])) + M, y1 = Math.max(...rs.map((f) => f[1] + f[3])) + M
        const caja = `${x0.toFixed(0)} ${y0.toFixed(0)} ${(x1 - x0).toFixed(0)} ${(y1 - y0).toFixed(0)}`
        if (fl.__caja !== caja) { fl.__caja = caja; const [x, y, w, h] = caja.split(' '); fl.setAttribute('x', x); fl.setAttribute('y', y); fl.setAttribute('width', w); fl.setAttribute('height', h) }
      }
      let propias = [...c.children].filter((x) => x.dataset.forma != null)
      while (propias.length < rs.length) { const sp = document.createElement('span'); sp.dataset.forma = ''; c.prepend(sp); propias = [...c.children].filter((x) => x.dataset.forma != null) }
      propias.forEach((sp, k) => {
        const f = rs[k]
        const css = f
          ? `position:absolute;left:0;top:0;background:var(--card);width:${f[2].toFixed(1)}px;height:${f[3].toFixed(1)}px;border-radius:${f[4].toFixed(1)}px;transform:translate(${f[0].toFixed(1)}px,${f[1].toFixed(1)}px)`
          : 'display:none'
        if (sp.__css !== css) { sp.__css = css; sp.style.cssText = css } // lo que no cambió no se reescribe
      })
    }
    despertar.current = () => { quietos = 0; if (!cuadro) cuadro = requestAnimationFrame(medir) }
    // ── Al presionar, el líquido responde (como el droplet-button de devl) ──
    // Una gota del mismo líquido sale del botón hacia el mapa y vuelve a fundirse con él: el filtro
    // goo la une a su forma mientras está cerca. Solo al presionar; quieto no cuesta nada.
    const salpicar = (e) => {
      const b = e.target.closest?.('button, [role=button]')
      const c = capa.current
      if (!b || !c || !el.contains(b) || b.closest('[data-sin-liquido]') || b.dataset.cuerpoLiquido == null || matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const base = el.getBoundingClientRect(), q = b.getBoundingClientRect()
      const r = Math.max(5, Math.min(9, q.height * 0.22))
      const hacia = q.left - base.left > base.width / 2 ? -1 : 1 // hacia el lado con más mapa
      const x0 = (hacia < 0 ? q.left : q.right) - base.left - hacia * r * 1.4, y0 = q.top + q.height / 2 - base.top
      const gota = document.createElement('span')
      gota.style.cssText = `position:absolute;left:0;top:0;width:${r * 2}px;height:${r * 2}px;border-radius:999px;background:var(--card)`
      c.append(gota)
      gota.animate([
        { transform: `translate(${x0 - r}px, ${y0 - r}px) scale(0.6)` },
        { transform: `translate(${x0 - r + hacia * r * 2.4}px, ${y0 - r}px) scale(1, 0.85)`, offset: 0.45 },
        { transform: `translate(${x0 - r}px, ${y0 - r}px) scale(0.4)` },
      ], { duration: 420, easing: 'cubic-bezier(0.2, 0.75, 0.4, 1)' }).finished.finally(() => gota.remove())
    }
    el.addEventListener('pointerdown', salpicar)
    // Cualquier cambio (un panel que se abre, una animación de motion que mueve estilos) lo despierta;
    // lo que está fuera del líquido (data-sin-liquido, p. ej. Hojita que respira) no.
    // Sin contar SUS PROPIAS formas: pintar escribe su style, y eso lo volvía a despertar en un bucle
    // sin fin (medido en Brave: ~180 cambios por segundo con todo quieto; era lo que más CPU gastaba).
    // Tampoco lo de DENTRO de un dibujo SVG (un círculo o un grupo que anima: un ícono vivo, la carita):
    // no cambia la caja de la pieza y, animando sin parar (~85 cambios por segundo, medido en el
    // asistente quieto), lo tenía midiendo el layout en cada cuadro.
    const cuenta = (c) => !capa.current?.contains(c.target) && !c.target.closest?.('[data-sin-liquido]') && !(c.target instanceof SVGElement && c.target.tagName.toLowerCase() !== 'svg')
    const mo = new MutationObserver((cambios) => { if (cambios.some(cuenta)) despertar.current() })
    mo.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class'] })
    const ro = new ResizeObserver(() => despertar.current())
    ro.observe(el)
    addEventListener('resize', despertar.current)
    despertar.current()
    return () => { el.removeEventListener('pointerdown', salpicar); cancelAnimationFrame(cuadro); mo.disconnect(); ro.disconnect(); removeEventListener('resize', despertar.current); despertar.current = () => {} }
  }, [activo])

  return (
    <div ref={raiz} className={cn('isolate', activo && 'hud-liquido', className)}>
      {activo && (
        <>
          <svg aria-hidden className="absolute size-0">
            {/* La región del filtro va en px y la ajusta `pintar` a la caja de las formas. Era -10 %…120 % de ESTA
                capa, que mide lo que su pieza (Hojita): el consejo, mucho más ancho, salía recortado (el fondo
                no cubría la tarjeta, la ✕ quedaba fuera; reportado como «doble contenedor»). */}
            <filter ref={filtro} filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB" id={id} x="0" y="0" width="0" height="0">
              <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="desenfoque" />
              <feColorMatrix in="desenfoque" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9" />
            </filter>
          </svg>
          {/* El goo, y encima su filo y su sombra (lo que antes ponía cada elemento). */}
          <div aria-hidden className="pointer-events-none absolute inset-0 -z-10" style={{ filter: 'drop-shadow(0 0 0.7px color-mix(in oklab, var(--foreground) 35%, transparent)) drop-shadow(0 6px 10px color-mix(in oklab, var(--foreground) 14%, transparent))' }}>
            <div ref={capa} className="absolute inset-0" style={{ filter: `url(#${id})` }} />
          </div>
        </>
      )}
      <Registro.Provider value={registro}>{children}</Registro.Provider>
    </div>
  )
}

/** Una pieza que entra al líquido (cualquier etiqueta o componente de motion, con sus props). */
export function Pieza({ as: C = 'div', ...props }) {
  return <C ref={useLiquido()} {...props} />
}
