/**
 * Geometría del conjunto líquido (sin DOM, para probarla): de las cajas de las piezas a UN trazo `d` de SVG.
 * Cada pieza es una cápsula (o un círculo si es cuadrada); entre vecinas se abre un cuello de metaball con el
 * algoritmo clásico de dos círculos (Hiroyuki Sato; el ejemplo de paper.js) aplicado a sus extremos redondos.
 * El cuello nace solo si están a menos de (r1+r2)·1.6 y se vuelve delgado al irse (no «salta»).
 */
const f = (n) => Math.round(n * 10) / 10
const XY = (p) => `${f(p.x)} ${f(p.y)}`
const MIN_R = 0.5
/** Tensión superficial con histéresis: el cuello se FORMA por debajo de Q_FORMA veces (r1+r2) entre centros y solo se
 *  ROMPE por encima de Q_ROMPE; entre medias conserva lo que ya tenía. Hacia Q_ROMPE adelgaza hasta un hilo. */
export const Q_FORMA = 1.45
export const Q_ROMPE = 1.75

const acota = (v, a, b) => Math.min(b, Math.max(a, v))
const radioDe = ({ w, h, rmax = Infinity }) => Math.min(Math.min(w, h) / 2, rmax)

/**
 * Los dos extremos redondos de una caja: círculos {x, y, r}. El radio se topa en `rmax` (una pastilla de varios renglones
 * es un rectángulo redondeado, no una píldora gigante); el círculo se pone a la altura del centro del vecino (`ref`) pero
 * sin salirse del lado recto (entre las dos esquinas).
 */
export function extremos(b, ref) {
  const { x, y, w, h } = b, r = radioDe(b)
  if (r < MIN_R) return null
  if (w >= h) { const cy = acota(ref?.y ?? y + h / 2, y + r, y + h - r); return [{ x: x + r, y: cy, r }, { x: x + w - r, y: cy, r }] }
  const cx = acota(ref?.x ?? x + w / 2, x + r, x + w - r)
  return [{ x: cx, y: y + r, r }, { x: cx, y: y + h - r, r }]
}

/** El rectángulo redondeado de la pieza (cápsula si su radio es la mitad del alto), siempre en el mismo sentido de giro. */
const cap = (b) => {
  const { x, y, w, h } = b, r = radioDe(b)
  return `M${f(x + r)} ${f(y)}H${f(x + w - r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + w)} ${f(y + r)}V${f(y + h - r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + w - r)} ${f(y + h)}H${f(x + r)}A${f(r)} ${f(r)} 0 0 1 ${f(x)} ${f(y + h - r)}V${f(y + r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + r)} ${f(y)}Z`
}

/** El cuello entre dos círculos (null si no se tocan): sus cuatro puntos y manijas, ya con la orientación de los círculos. */
export function cuello(a, b, v = 0.5, tam = 2.4, alcance = Q_ROMPE) {
  const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy), tot = a.r + b.r
  const tope = tot * alcance
  if (a.r < MIN_R || b.r < MIN_R || dist >= tope || dist <= Math.abs(a.r - b.r)) return null
  // Cerca de su alcance el cuello adelgaza hasta cerrarse (v → 0), así crece y se retrae de forma continua.
  v *= Math.min(1, Math.max(0, (tope - dist) / (0.45 * tot)))
  if (v <= 0) return null
  let u1 = 0, u2 = 0
  if (dist < tot) {
    u1 = Math.acos(Math.min(1, Math.max(-1, (a.r * a.r + dist * dist - b.r * b.r) / (2 * a.r * dist))))
    u2 = Math.acos(Math.min(1, Math.max(-1, (b.r * b.r + dist * dist - a.r * a.r) / (2 * b.r * dist))))
  }
  const ang = Math.atan2(dy, dx), spread = Math.acos(Math.min(1, Math.max(-1, (a.r - b.r) / dist)))
  // Los puntos de unión no pasan del borde del extremo redondo (±90° del eje): más allá estarían dentro de la cápsula y
  // la tangente dejaría de coincidir con el contorno visible (se rompería la continuidad G1).
  const tope1 = Math.max(0, Math.PI / 2 - u1 - 0.02), tope2 = Math.max(0, Math.PI / 2 - u2 - 0.02)
  const o1 = Math.min((spread - u1) * v, tope1), o2 = Math.min((Math.PI - u2 - spread) * v, tope2)
  const a1 = ang + u1 + o1, a2 = ang - u1 - o1
  const a3 = ang + Math.PI - u2 - o2, a4 = ang - Math.PI + u2 + o2
  const en = (c, t, r = c.r) => ({ x: c.x + r * Math.cos(t), y: c.y + r * Math.sin(t) })
  const p1a = en(a, a1), p1b = en(a, a2), p2a = en(b, a3), p2b = en(b, a4)
  let d2 = Math.min(v * tam, Math.hypot(p1a.x - p2a.x, p1a.y - p2a.y) / tot)
  d2 *= Math.min(1, (dist * 2) / tot)
  const r1 = a.r * d2, r2 = b.r * d2, H = Math.PI / 2
  const sumar = (p, t, r) => ({ x: p.x + r * Math.cos(t), y: p.y + r * Math.sin(t) })
  const c = { p1a, p2a, p2b, p1b, h1: sumar(p1a, a1 - H, r1), h2: sumar(p2a, a3 + H, r2), h3: sumar(p2b, a4 - H, r2), h4: sumar(p1b, a2 + H, r1) }
  // Orientación (área con signo, y hacia abajo): los círculos van a la derecha (positiva); si no, el cuello se recorre al revés.
  const area = [p1a, p2a, p2b, p1b].reduce((s, p, i, q) => s + p.x * q[(i + 1) % 4].y - q[(i + 1) % 4].x * p.y, 0)
  c.inversa = area < 0
  return c
}

const trazoCuello = (c) => (c.inversa
  ? `M${XY(c.p1a)}L${XY(c.p1b)}C${XY(c.h4)} ${XY(c.h3)} ${XY(c.p2b)}L${XY(c.p2a)}C${XY(c.h2)} ${XY(c.h1)} ${XY(c.p1a)}Z`
  : `M${XY(c.p1a)}C${XY(c.h1)} ${XY(c.h2)} ${XY(c.p2a)}L${XY(c.p2b)}C${XY(c.h3)} ${XY(c.h4)} ${XY(c.p1b)}Z`)

const clave = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`)

/** Las cajas escaladas desde su centro (el rebote de gelatina de una gota). */
const escalada = (b, esc) => {
  const e = esc?.[b.id]
  if (!e) return b
  const w = b.w * e.sx, h = b.h * e.sy
  return { ...b, x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h }
}

/** Una pieza diminuta que aún está DENTRO de otra no se emite (sería un óvalo suelto dentro de la pastilla): se ignora. */
const escondida = (p, todas) => todas.some((q) => q !== p && p.b.x >= q.b.x - 0.5 && p.b.y >= q.b.y - 0.5 && p.b.x + p.b.w <= q.b.x + q.b.w + 0.5 && p.b.y + p.b.h <= q.b.y + q.b.h + 0.5
  && Math.min(p.b.w, p.b.h) < 0.2 * Math.min(q.b.w, q.b.h))

/** Piezas ordenadas (con sus extremos) y, entre cada pareja, el par de círculos más cercano y su q = distancia / (r1+r2). */
export function vecinos(cajas, esc) {
  const todas = cajas.map((b) => escalada(b, esc)).filter((b) => radioDe(b) >= MIN_R).map((b) => ({ b })).sort((p, q) => p.b.x - q.b.x || p.b.y - q.b.y)
  const piezas = todas.filter((p) => !escondida(p, todas))
  const centro = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
  // TODAS las parejas, no solo las vecinas: así, cuando una pieza nace o muere ENTRE otras dos, el cuello que ya había
  // entre estas se estira y se corta (o se forma) por su distancia en vez de desaparecer de golpe.
  const pares = []
  for (let i = 0; i < piezas.length; i++) for (let k = i + 1; k < piezas.length; k++) {
    const A = extremos(piezas[i].b, centro(piezas[k].b)), B = extremos(piezas[k].b, centro(piezas[i].b))
    let mejor = null
    for (const a of A) for (const b of B) {
      const dd = Math.hypot(a.x - b.x, a.y - b.y)
      if (!mejor || dd < mejor.dd) mejor = { a, b, dd }
    }
    pares.push({ clave: clave(piezas[i].b.id, piezas[k].b.id), ids: [piezas[i].b.id, piezas[k].b.id], a: mejor.a, b: mejor.b, q: mejor.dd / (mejor.a.r + mejor.b.r) })
  }
  return { piezas, pares }
}

/**
 * De las cajas de las piezas ({id, x, y, w, h}, en cualquier orden) al trazo `d`: sus cápsulas y los cuellos entre vecinas.
 * `opciones.fuerzas` ({ 'idA|idB': 0..1.3 }, de `pasoLiquido`) es cuánto cuello hay entre cada par; sin él, el cuello
 * sale por geometría pura (sin histéresis). `opciones.escalas` ({ id: {sx, sy} }) es el rebote de cada pieza.
 */
export function trazadoLiquido(cajas, opciones = {}) {
  const { v, tam, alcance, fuerzas, escalas } = opciones
  const { piezas, pares } = vecinos(cajas.map((b, i) => ({ id: i, ...b })), escalas)
  const partes = piezas.map((p) => cap(p.b))
  for (const p of pares) {
    const fz = fuerzas ? (fuerzas[p.clave] ?? 0) : 1
    if (fz <= 0.001) continue
    const c = cuello(p.a, p.b, (v ?? 0.5) * fz, tam, alcance)
    if (c) partes.push(trazoCuello(c))
  }
  return partes.join('')
}

const K_FORMA = 520, C_FORMA = 24, K_ROMPE = 700, C_ROMPE = 53, K_GOTA = 600, C_GOTA = 14

/** El estado de un conjunto: un resorte de fuerza por cada par y uno de rebote por cada pieza. */
export const nuevoEstado = () => ({ pares: {}, gotas: {} })

/**
 * Un paso de la física del conjunto (dt en segundos). Cada par tiene `on` (histéresis: se forma bajo Q_FORMA, se rompe
 * sobre Q_ROMPE) y una fuerza `s` que sigue a `on` con un resorte: al formarse el cuello salta y engorda con un rebote
 * corto; al romperse se corta rápido (ya venía adelgazado a hilo por la distancia) y las dos gotas rebotan (squash and
 * stretch). `quieto` (reducir movimiento): todo salta a su forma final. Devuelve { fuerzas, escalas, activo }: con
 * activo falso todo está quieto y no hace falta volver a llamar hasta que cambie una caja.
 */
export function pasoLiquido(estado, cajas, dt, quieto = false) {
  const { pares } = vecinos(cajas)
  const vistos = new Set(), fuerzas = {}, escalas = {}
  let activo = false
  const paso = Math.min(dt, 0.05), n = Math.max(1, Math.ceil(paso * 240)), h = paso / n
  const gota = (id) => (estado.gotas[id] ??= { w: 0, v: 0 })
  for (const p of pares) {
    vistos.add(p.clave)
    let st = estado.pares[p.clave]
    if (!st) { const on = p.q < Q_FORMA; st = estado.pares[p.clave] = { on, s: on ? 1 : 0, v: 0 } }
    if (!st.on && p.q < Q_FORMA) { st.on = true; if (!quieto) p.ids.forEach((id) => { gota(id).v -= 2 }) }
    else if (st.on && p.q > Q_ROMPE) { st.on = false; if (!quieto) p.ids.forEach((id) => { gota(id).v -= 3.5 }) }
    const meta = st.on ? 1 : 0, k = st.on ? K_FORMA : K_ROMPE, c = st.on ? C_FORMA : C_ROMPE
    if (quieto) { st.s = meta; st.v = 0 }
    else {
      for (let i = 0; i < n; i++) { st.v += (-k * (st.s - meta) - c * st.v) * h; st.s += st.v * h }
      if (Math.abs(st.s - meta) < 0.003 && Math.abs(st.v) < 0.02) { st.s = meta; st.v = 0 } else activo = true
    }
    fuerzas[p.clave] = Math.max(0, st.s)
  }
  for (const k of Object.keys(estado.pares)) if (!vistos.has(k)) delete estado.pares[k]
  for (const id of Object.keys(estado.gotas)) {
    const g = estado.gotas[id]
    if (quieto) { g.w = 0; g.v = 0 }
    else {
      for (let i = 0; i < n; i++) { g.v += (-K_GOTA * g.w - C_GOTA * g.v) * h; g.w += g.v * h }
      if (Math.abs(g.w) < 0.003 && Math.abs(g.v) < 0.05) { g.w = 0; g.v = 0 } else activo = true
    }
    if (g.w) escalas[id] = { sx: 1 + g.w, sy: 1 - 0.8 * g.w }
  }
  return { fuerzas, escalas, activo }
}
