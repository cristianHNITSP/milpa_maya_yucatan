import { createContext, useCallback, useContext, useEffect, useId, useRef } from 'react'
import { cn } from '@/lib/utils'
import { SIN_GPU } from '@/lib/sinGpu'

/**
 * Lo que flota sobre el mapa, como en las piezas líquidas de devl (liquid-segments, drip-tabs): el
 * cuerpo de cada pieza ES una forma lisa bajo un filtro «goo» (desenfoque + corte de alfa), y la pieza
 * misma va sin fondo ni borde encima. Cuando dos piezas quedan cerca, entre ellas crece un cuello de
 * agua que las funde; al alejarse se adelgaza y se rompe. Si una pieza que cede (`data-cede`, el consejo
 * de Hojita) cae ENCIMA de otra, se aparta hacia abajo lo justo y queda unida a ella por su cuello.
 *
 * La forma va EXACTA sobre su pieza en cada cuadro (su caja real, con la escala de su entrada): nada de
 * seguirla con resorte. Con resorte iba retrasada y a medio crecer y se veían dos contenedores y una
 * estela (reportado con el consejo). Lo que se mueve con resorte son los cuellos.
 *
 * Costo: solo mide mientras algo cambia (un cambio en el DOM o de tamaño lo despierta y se duerme tras
 * unos cuadros quietos: en reposo, 0 cuadros). Sin GPU (html.sin-gpu) no hay filtro: las formas siguen
 * siendo el cuerpo, pero sin cuellos ni salpicaduras (sueltos se verían como círculos).
 *
 *   <HudLiquido className="…">  …  <div ref={useLiquido()}>pieza</div>  …  </HudLiquido>
 */
const Registro = createContext(null)

/**
 * Las formas visibles de una pieza: si la pieza es solo un envoltorio (sin curva propia: una
 * columna, una pila, un hueco), se baja a sus hijos, cada uno con su radio. `data-sin-liquido` la excluye.
 * Devuelve [elemento, radio | 'gota', opacidad].
 */
function formasDe(el, nivel = 0) {
  // `data-gota`: una fuente de líquido escondida bajo el elemento (Hojita): no se ve, pero lo que
  // brota sale DE ahí y su cuello la une con ella (como la cola de un globo de diálogo).
  if (el.dataset?.gota != null) return [[el, 'gota', 1]]
  if (el.dataset?.sinLiquido != null) return []
  const cs = getComputedStyle(el)
  const opacidad = Number(cs.opacity)
  if (cs.display === 'none' || cs.visibility === 'hidden' || opacidad < 0.05) return []
  const radio = parseFloat(cs.borderTopLeftRadius) || 0
  if (radio === 0 && nivel < 3 && el.children.length) return [...el.children].flatMap((h) => formasDe(h, nivel + 1))
  return [[el, radio, opacidad]]
}

// La caja de MAQUETACIÓN (sin transformaciones ni `translate`): dónde va la pieza por sí sola, para
// decidir si se encima sin que su propia animación (o lo que ya se apartó) cambie la respuesta.
function cajaMaqueta(el) {
  const p = el.offsetParent?.getBoundingClientRect()
  if (!p) return null
  return { l: p.left + el.offsetLeft, t: p.top + el.offsetTop, r: p.left + el.offsetLeft + el.offsetWidth, b: p.top + el.offsetTop + el.offsetHeight }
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
  const raiz = useRef(null)
  const nodos = useRef(new Set())
  const despertar = useRef(() => {})
  const observar = useRef(() => {})
  const capa = useRef(null) // las formas se escriben aquí directo (sin React: nada de un render por cuadro)
  const id = `goo-${useId().replace(/:/g, '')}`
  const registro = useRef({
    poner: (n) => { nodos.current.add(n); observar.current(n); despertar.current() },
    quitar: (n) => { nodos.current.delete(n); despertar.current() },
  }).current

  useEffect(() => {
    const el = raiz.current
    if (!el) return undefined
    // HUECO: lo que cede queda a esta distancia de la otra pieza, y el cuello (no un borde pegado) las une.
    // Con 4 px el desenfoque las fundía a todo lo largo y se leían como dos bloques pegados (reportado).
    const CUELLO = 28, RAPIDEZ = 14, HUECO = 14
    let cuadro = 0, quietos = 0, previo = 0, pintado = ''
    const cuellosVivos = new Map() // «a|b#i» → [x, y, r] (el radio va con resorte)
    const claves = new WeakMap()
    let siguiente = 0
    const clave = (n) => { if (!claves.has(n)) claves.set(n, ++siguiente); return claves.get(n) }
    const medir = (ahora = performance.now()) => {
      const dt = Math.min((ahora - (previo || ahora)) / 1000, 1 / 30) || 1 / 60
      previo = ahora
      const base = el.getBoundingClientRect()
      const fs = []
      for (const grupo of nodos.current) {
        if (!grupo.isConnected) continue
        for (const [n, radioCss] of formasDe(grupo)) {
          observar.current(n)
          // El elemento MISMO es el líquido: su fondo y su borde se apagan (CSS `.hud-liquido`) y su
          // cuerpo pasa a ser esta forma; así es él el que se estira y se funde, no una capa debajo.
          if (radioCss !== 'gota' && n.dataset.cuerpoLiquido == null) n.dataset.cuerpoLiquido = ''
          const q = n.getBoundingClientRect()
          if (q.width < 2 || q.height < 2) continue
          const cx = q.left + q.width / 2 - base.left, cy = q.top + q.height / 2 - base.top
          if (radioCss === 'gota') { const d = Math.min(q.width, q.height) * 0.5; fs.push(Object.assign([cx - d / 2, cy - d / 2 + q.height * 0.08, d, d, d / 2], { n, grupo, gota: true, caja: [q.left - base.left, q.top - base.top, q.right - base.left, q.bottom - base.top] })); continue }
          // El cuerpo es SIEMPRE la caja real de la pieza (con su escala): lo que entra o se va se encoge con
          // su propia transformación (el consejo vuelve a Hojita, Mapa.jsx) y su texto nunca queda fuera de la
          // forma. Antes el cuerpo además se encogía con la opacidad hacia su centro y, al cerrar el consejo,
          // el texto que aún se veía quedaba afuera, sobre el mapa (reportado: «no se siente bien ese efecto»).
          const w = q.width, h = q.height
          const escala = n.offsetWidth ? q.width / n.offsetWidth : 1
          fs.push(Object.assign([cx - w / 2, cy - h / 2, w, h, Math.min((radioCss || 12) * escala, h / 2, w / 2)], { n, grupo, cede: n.dataset.cede != null }))
        }
      }
      apartar(fs, base)
      // La gota va DENTRO de Hojita, en el punto más cercano a lo que brota de ella: así el cuello es corto
      // y se lee como la cola de un globo de diálogo, esté el consejo a un lado o (apartado) debajo. En
      // el centro quedaba lejos y se veía como un punto blanco suelto.
      for (const g of fs) {
        const t = g.gota && fs.find((f) => !f.gota && f.grupo === g.grupo)
        if (!t) continue
        const [l, a, r, b] = g.caja, d = g[2], m = d / 2
        const cerca = (lo, hi, t0, t1) => (t1 < lo ? lo : t0 > hi ? hi : (Math.max(lo, t0) + Math.min(hi, t1)) / 2)
        g[0] = cerca(l + m, r - m, t[0], t[0] + t[2]) - m
        g[1] = cerca(a + m, b - m, t[1], t[1] + t[3]) - m
      }
      // La gota escondida (Hojita) SOLO se pinta mientras algo brota de ella (su consejo abierto). Sola
      // no va: se veía como un círculo blanco suelto junto a Hojita al abrir el mapa.
      // Sin filtro (sin GPU) tampoco: sin cuello que la funda sería un círculo suelto bajo Hojita.
      const visibles = fs.filter((f) => !f.gota || (!SIN_GPU && fs.some((g) => !g.gota && g.grupo === f.grupo)))
      const k = 1 - Math.exp(-RAPIDEZ * dt)
      const metas = SIN_GPU ? new Map() : cuellos(visibles)
      for (const c of metas.keys()) if (!cuellosVivos.has(c)) cuellosVivos.set(c, [...metas.get(c).slice(0, 2), 0])
      const gotas = []
      for (const [c, v] of cuellosVivos) {
        const m = metas.get(c)
        if (m) { v[0] = m[0]; v[1] = m[1] }
        const meta = m ? m[2] : 0
        v[2] = Math.abs(meta - v[2]) < 0.3 ? meta : v[2] + (meta - v[2]) * k
        if (!m && v[2] < 0.5) { cuellosVivos.delete(c); continue }
        gotas.push([v[0] - v[2], v[1] - v[2], v[2] * 2, v[2] * 2, v[2]])
      }
      const css = pintar([...visibles, ...gotas])
      if (css !== pintado) { pintado = css; quietos = 0 } else quietos += 1
    }
    const ciclo = (ahora) => { cuadro = 0; medir(ahora); mo.takeRecords(); if (quietos < 8) cuadro = requestAnimationFrame(ciclo) }
    // Lo que cede (`data-cede`) no se pone encima de otra pieza: si su lugar propio la encima, baja
    // hasta quedar bajo ella, a HUECO px (ahí su cuello la une). Con `translate` (aparte del `transform`
    // que anima motion) y una transición con el resorte de la app; lo que se mide es su caja de
    // maquetación, así que no rebota entre ir y volver.
    const apartados = new WeakMap() // nodo → el `translate` que le pusimos
    const apartar = (fs, base) => {
      for (const f of fs) {
        if (!f.cede) continue
        const m = cajaMaqueta(f.n)
        if (!m) continue
        let dy = 0
        for (const g of fs) {
          if (g === f || g.gota || g.grupo === f.grupo) continue
          const l = g[0] + base.left, t = g[1] + base.top, r = l + g[2], b = t + g[3]
          if (l < m.r && r > m.l && t < m.b + dy && b > m.t + dy) dy = Math.max(dy, b - m.t + HUECO)
        }
        // Se compara con lo que ESCRIBIMOS, no con lo que devuelve `style`: el navegador lo devuelve
        // normalizado («0px 23px» por «0 23px») y nunca era igual, así que se reescribía en cada medida.
        // En WebKit reescribir `transition` con un var() aunque sea idéntico SÍ cuenta como cambio de
        // estilo: el MutationObserver volvía a medir, y medir volvía a escribir, en un bucle de
        // microtareas que nunca soltaba el hilo (la página se congelaba y el iPhone la mataba al abrir el
        // consejo de Hojita con la pastilla de rendimiento al lado; reproducido en el WebKit de Playwright).
        const nuevo = dy ? `0 ${Math.round(dy)}px` : ''
        const antes = apartados.get(f.n)
        if (antes === nuevo) continue
        // La primera vez nace ya en su sitio (sin deslizarse desde encima de la otra).
        const transicion = antes != null && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'translate 0.5s var(--resorte, ease-out)' : ''
        if (f.n.style.transition !== transicion) f.n.style.transition = transicion
        f.n.style.translate = nuevo
        apartados.set(f.n, nuevo)
      }
    }
    // Los cuellos que deberían existir, como metaballs: una hilera de gotas que cruza el hueco más corto
    // entre dos formas, de orilla a orilla (las de las puntas, medio metidas en cada pieza). Cerca son
    // gruesas y el goo las vuelve un cuello con curva; al alejarse adelgazan y, pasado CUELLO, se rompen.
    // Antes era UNA gota en medio del hueco: de lejos quedaba como un hilo suelto o un punto.
    // La de Hojita (su gota escondida) con su consejo es la cola del globo: angosta en Hojita y ancha en
    // la tarjeta, y no se rompe mientras el consejo esté abierto.
    const cuellos = (fs) => {
      const metas = new Map()
      const franja = (a0, a1, b0, b1) => (a1 < b0 ? [a1, b0] : b1 < a0 ? [a0, b1] : [(Math.max(a0, b0) + Math.min(a1, b1)) / 2, (Math.max(a0, b0) + Math.min(a1, b1)) / 2])
      for (let a = 0; a < fs.length; a++) for (let b = a + 1; b < fs.length; b++) {
        let A = fs[a], B = fs[b]
        // Solo entre piezas DISTINTAS (los botones de una misma pieza no se unen entre sí, pedido); la
        // gota de Hojita, solo con lo suyo (su consejo).
        if (A.grupo === B.grupo ? !(A.gota || B.gota) : (A.gota || B.gota)) continue
        if (B.gota) [A, B] = [B, A] // la cola se cuenta desde Hojita
        const [x0, x1] = franja(A[0], A[0] + A[2], B[0], B[0] + B[2])
        const [y0, y1] = franja(A[1], A[1] + A[3], B[1], B[1] + B[3])
        const largo = Math.hypot(x1 - x0, y1 - y0)
        if (A.gota ? largo > 90 : largo > CUELLO) continue
        // Esquina con esquina (sin franja en común) no: las orillas son curvas y la hilera quedaba como
        // una coma suelta entre dos puntas. La cola de Hojita sí, venga de donde venga.
        if (!A.gota && x0 !== x1 && y0 !== y1) continue
        if (A.gota) {
          // La cola del globo (Hojita → su consejo) como un cono de agua, no un palito: nace delgada en
          // Hojita y se ensancha rápido (t²) hasta hundirse 12 px DENTRO de la tarjeta, donde el goo la
          // funde con el cuerpo en una curva ancha. Antes era una hilera pareja de 5.5 a 9 px que, en
          // diagonal, se leía como una raya suelta (reportado: «la unión liquid de aquí no»).
          const ux = largo ? (x1 - x0) / largo : 0, uy = largo ? (y1 - y0) / largo : 0
          const ex = x1 + ux * 12, ey = y1 + uy * 12, total = largo + 12
          const n = Math.min(18, Math.max(3, Math.ceil(total / 4) + 1))
          for (let i = 0; i < n; i++) {
            const t = i / (n - 1)
            metas.set(`${clave(A.n)}|${clave(B.n)}#${i}`, [x0 + (ex - x0) * t, y0 + (ey - y0) * t, 4 + 15 * t * t])
          }
          continue
        }
        const grueso = 4 + (CUELLO - largo) * 0.3
        const n = Math.min(10, Math.max(1, Math.ceil(largo / 5) + 1))
        for (let i = 0; i < n; i++) {
          const t = n === 1 ? 0.5 : i / (n - 1)
          metas.set(`${clave(A.n)}|${clave(B.n)}#${i}`, [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, grueso])
        }
      }
      return metas
    }
    const pintar = (todas) => {
      const c = capa.current
      if (!c) return ''
      const rs = todas.filter((f) => f.every(Number.isFinite)) // nada de NaN que deje una capa sin medida
      // La capa del goo (y su caja de sombra) mide lo que la caja de todas sus formas, con margen para el desenfoque (y su
      // sombra), y el filtro cubre la capa (objectBoundingBox). Antes la capa era todo el HUD y la región
      // del filtro iba en px de «userSpaceOnUse»: WebKit los cuenta desde otro origen y el consejo salía
      // recortado por abajo (medido en el WebKit de Playwright). Así el área filtrada queda acotada a lo
      // que se ve, en todos los navegadores.
      if (rs.length) {
        const M = 32
        const x0 = Math.floor(Math.min(...rs.map((f) => f[0])) - M), y0 = Math.floor(Math.min(...rs.map((f) => f[1])) - M)
        const x1 = Math.ceil(Math.max(...rs.map((f) => f[0] + f[2])) + M), y1 = Math.ceil(Math.max(...rs.map((f) => f[1] + f[3])) + M)
        const caja = `left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px`
        if (c.__caja !== caja) { c.__caja = caja; c.__x = x0; c.__y = y0; Object.assign(c.parentElement.style, { left: `${x0}px`, top: `${y0}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` }) }
      }
      const ox = c.__x ?? 0, oy = c.__y ?? 0
      let propias = [...c.children].filter((x) => x.dataset.forma != null)
      while (propias.length < rs.length) { const sp = document.createElement('span'); sp.dataset.forma = ''; c.prepend(sp); propias = [...c.children].filter((x) => x.dataset.forma != null) }
      let todo = ''
      propias.forEach((sp, k) => {
        const f = rs[k]
        const css = f
          ? `position:absolute;left:0;top:0;background:var(--card);width:${f[2].toFixed(1)}px;height:${f[3].toFixed(1)}px;border-radius:${f[4].toFixed(1)}px;transform:translate(${(f[0] - ox).toFixed(1)}px,${(f[1] - oy).toFixed(1)}px)`
          : 'display:none'
        todo += css
        if (sp.__css !== css) { sp.__css = css; sp.style.cssText = css } // lo que no cambió no se reescribe
      })
      return todo
    }
    despertar.current = () => { quietos = 0; if (!cuadro) cuadro = requestAnimationFrame(ciclo) }
    // ── Al presionar, el líquido responde (como el droplet-button de devl) ──
    // Una gota del mismo líquido sale del botón hacia el mapa y vuelve a fundirse con él: el filtro
    // goo la une a su forma mientras está cerca. Solo al presionar; quieto no cuesta nada.
    const salpicar = (e) => {
      const b = e.target.closest?.('button, [role=button]')
      const c = capa.current
      if (SIN_GPU || !b || !c || !el.contains(b) || b.closest('[data-sin-liquido]') || b.dataset.cuerpoLiquido == null || matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const base = el.getBoundingClientRect(), q = b.getBoundingClientRect()
      const r = Math.max(5, Math.min(9, q.height * 0.22))
      const hacia = q.left - base.left > base.width / 2 ? -1 : 1 // hacia el lado con más mapa
      const x0 = (hacia < 0 ? q.left : q.right) - base.left - hacia * r * 1.4 - (c.__x ?? 0), y0 = q.top + q.height / 2 - base.top - (c.__y ?? 0)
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
    // Tampoco lo de DENTRO de un dibujo SVG (un ícono vivo, la carita): no cambia la caja de la pieza.
    // Ni un texto que cambia (los cuadros por segundo del panel de rendimiento, cada medio segundo):
    // si eso cambia el tamaño de la pieza, lo avisa el ResizeObserver de cada forma.
    const soloTexto = (c) => c.type === 'childList' && [...c.addedNodes, ...c.removedNodes].every((n) => n.nodeType === 3)
    const cuenta = (c) => !capa.current?.contains(c.target) && !c.target.closest?.('[data-sin-liquido]') && !(c.target instanceof SVGElement && c.target.tagName.toLowerCase() !== 'svg') && !soloTexto(c)
    // Lo que motion escribe en un cuadro se mide AHÍ MISMO (el observador corre tras su escritura y antes
    // de pintar): esperar al siguiente rAF dejaba el cuerpo un cuadro atrás al empezar a entrar o a irse
    // (medido: 20 a 44 px en ese cuadro). El ciclo sigue para lo que mueve CSS (transiciones, cuellos).
    // Defensa contra cualquier otro bucle de retroalimentación (algo que escriba estilo al medir): a lo
    // más SINCRONAS medidas en el acto por cuadro; las demás esperan al cuadro, que suelta el hilo.
    // Y lo que cambió MIENTRAS medíamos (nuestras propias escrituras: data-cuerpo-liquido, el `translate`
    // del que cede) se descarta al terminar: ya está medido y no debe volver a despertarnos.
    const SINCRONAS = 4
    let sincronas = 0, limpiar = 0
    const mo = new MutationObserver((cambios) => {
      if (!cambios.some(cuenta)) return
      if (sincronas < SINCRONAS) {
        sincronas += 1
        if (!limpiar) limpiar = requestAnimationFrame(() => { limpiar = 0; sincronas = 0 })
        medir()
        mo.takeRecords()
      }
      despertar.current()
    })
    mo.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class'] })
    const ro = new ResizeObserver(() => despertar.current())
    const vistos = new WeakSet()
    observar.current = (n) => { if (!vistos.has(n)) { vistos.add(n); ro.observe(n) } }
    ro.observe(el)
    nodos.current.forEach(observar.current)
    addEventListener('resize', despertar.current)
    despertar.current()
    return () => { el.removeEventListener('pointerdown', salpicar); cancelAnimationFrame(cuadro); cancelAnimationFrame(limpiar); mo.disconnect(); ro.disconnect(); removeEventListener('resize', despertar.current); despertar.current = () => {}; observar.current = () => {} }
  }, [])

  return (
    <div ref={raiz} className={cn('isolate hud-liquido', className)}>
      <svg aria-hidden className="absolute size-0">
            {/* El goo de devl tal cual (drip-tabs.tsx:118-122, liquid-segments.tsx:216-220): desenfoque, corte de
                alfa 20/-8 y la forma original ENCIMA (feComposite atop), así las piezas conservan su orilla
                nítida y sus esquinas, y solo lo que las une es «agua». Sin el atop el corte redondeaba y
                encogía cada pieza. El filtro cubre su capa entera (objectBoundingBox); `pintar` le da a la
                capa la caja de las formas. */}
            <filter colorInterpolationFilters="sRGB" id={id} x="0" y="0" width="1" height="1">
              <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="desenfoque" />
              <feColorMatrix in="desenfoque" result="goo" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -8" />
              <feComposite in="SourceGraphic" in2="goo" operator="atop" />
            </filter>
          </svg>
          {/* El goo, y encima su filo y su sombra (lo que antes ponía cada elemento), FUERA del filtro y en una
              caja del tamaño de las formas, como liquid-fab de devl (liquid-fab.tsx:240-260). */}
          <div aria-hidden className="pointer-events-none absolute -z-10" style={{ filter: 'drop-shadow(0 0 0.7px color-mix(in oklab, var(--foreground) 35%, transparent)) drop-shadow(0 6px 10px color-mix(in oklab, var(--foreground) 14%, transparent))' }}>
            <div ref={capa} className="absolute inset-0" style={{ filter: `url(#${id})` }} />
          </div>
      <Registro.Provider value={registro}>{children}</Registro.Provider>
    </div>
  )
}

/** Una pieza que entra al líquido (cualquier etiqueta o componente de motion, con sus props). */
export function Pieza({ as: C = 'div', ...props }) {
  return <C ref={useLiquido()} {...props} />
}
