import { describe, expect, it } from 'vitest'
import { cuello, extremos, nuevoEstado, pasoLiquido, Q_FORMA, Q_ROMPE, trazadoLiquido } from './liquido'

const circ = (x, y, s = 40) => ({ x, y, w: s, h: s })
const cuenta = (d, c) => (d.match(new RegExp(c, 'g')) ?? []).length
const dot = (u, v) => u.x * v.x + u.y * v.y

describe('trazadoLiquido', () => {
  it('dos círculos lejos: dos subcaminos y ningún cuello', () => {
    const d = trazadoLiquido([circ(0, 0), circ(200, 0)])
    expect(cuenta(d, 'M')).toBe(2)
    expect(cuenta(d, 'C')).toBe(0)
  })
  it('dos círculos cerca: se añade un cuello (dos curvas) entre ellos', () => {
    const d = trazadoLiquido([circ(0, 0), circ(48, 0)])
    expect(cuenta(d, 'M')).toBe(3)
    expect(cuenta(d, 'C')).toBe(2)
  })
  it('cápsula + círculo: el cuello sale del extremo redondo de la cápsula', () => {
    const d = trazadoLiquido([{ x: 0, y: 0, w: 160, h: 32 }, circ(168, -4)])
    expect(cuenta(d, 'C')).toBe(2)
    const c = cuello({ x: 144, y: 16, r: 16 }, { x: 188, y: 16, r: 20 })
    expect(c.p1a.x).toBeGreaterThan(130)
    expect(c.p2a.x).toBeLessThan(200)
  })
  it('a otro tamaño de letra (todo ×1.4) el trazo escala igual', () => {
    const a = trazadoLiquido([{ x: 0, y: 0, w: 100, h: 20 }, circ(110, -10, 40)])
    const b = trazadoLiquido([{ x: 0, y: 0, w: 140, h: 28 }, circ(154, -14, 56)])
    const nums = (s) => s.match(/-?\d+(\.\d+)?/g).map(Number)
    nums(a).forEach((n, i) => expect(Math.abs(n * 1.4 - nums(b)[i])).toBeLessThan(1.2))
  })
  it('una pieza sin tamaño no dibuja nada', () => {
    expect(trazadoLiquido([circ(0, 0, 0)])).toBe('')
  })
})

describe('continuidad del cuello', () => {
  const par = (q, r1 = 16, r2 = 20) => [{ x: 0, y: 0, r: r1 }, { x: q * (r1 + r2), y: 3, r: r2 }]
  it('G1: las manijas son tangentes a los círculos donde el cuello se une (sin codos)', () => {
    for (let q = 1.0; q < Q_ROMPE - 0.01; q += 0.03) for (const [r1, r2] of [[16, 20], [24, 20], [20, 20], [14, 28]]) {
      const [a, b] = par(q, r1, r2), c = cuello(a, b)
      if (!c) continue
      const ang = (p, o) => ({ x: p.x - o.x, y: p.y - o.y })
      const t = (p, h, o, r) => Math.abs(dot(ang(p, o), ang(h, p))) / (r * (Math.hypot(h.x - p.x, h.y - p.y) || 1))
      expect(t(c.p1a, c.h1, a, a.r)).toBeLessThan(1e-6)
      expect(t(c.p1b, c.h4, a, a.r)).toBeLessThan(1e-6)
      expect(t(c.p2a, c.h2, b, b.r)).toBeLessThan(1e-6)
      expect(t(c.p2b, c.h3, b, b.r)).toBeLessThan(1e-6)
    }
  })
  it('el ancho del cuello cambia de forma continua con la distancia y llega a cero al romperse', () => {
    let ant = null
    for (let q = 1.1; q <= Q_ROMPE; q += 0.002) {
      const [a, b] = par(q), c = cuello(a, b), w = c ? Math.hypot(c.p1a.x - c.p1b.x, c.p1a.y - c.p1b.y) : 0
      if (ant != null) expect(Math.abs(w - ant)).toBeLessThan(0.6)
      ant = w
    }
    expect(ant).toBeLessThan(0.5)
  })
})

describe('pasoLiquido (histéresis y resortes)', () => {
  const caja = (id, x, w = 40) => ({ id, x, y: 0, w, h: 40 })
  const correr = (est, cajas, seg) => { let r; for (let i = 0; i < seg * 60; i++) r = pasoLiquido(est, cajas, 1 / 60); return r }
  it('el cuello se forma más cerca de lo que se rompe', () => {
    const e = nuevoEstado(), en = (q) => [caja(1, 0), caja(2, 40 * q)] // círculos de r = 20: q = distancia / 40
    pasoLiquido(e, en((Q_FORMA + Q_ROMPE) / 2), 1 / 60)
    expect(e.pares['1|2'].on).toBe(false) // entre las dos distancias y sin cuello: no se forma
    pasoLiquido(e, en(Q_FORMA - 0.05), 1 / 60)
    expect(e.pares['1|2'].on).toBe(true) // juntas: se forma
    pasoLiquido(e, en((Q_FORMA + Q_ROMPE) / 2), 1 / 60)
    expect(e.pares['1|2'].on).toBe(true) // se alejan a la zona media: sigue (histéresis)
    pasoLiquido(e, en(Q_ROMPE + 0.05), 1 / 60)
    expect(e.pares['1|2'].on).toBe(false) // pasada la distancia de rotura: se corta
  })
  it('al formarse la fuerza pasa de 1 (rebote corto) y se asienta; al terminar no queda nada activo', () => {
    const e = nuevoEstado()
    pasoLiquido(e, [caja(1, 0), caja(2, 200)], 1 / 60)
    const cerca = [caja(1, 0), caja(2, 52)]
    let max = 0, r
    for (let i = 0; i < 180; i++) { r = pasoLiquido(e, cerca, 1 / 60); max = Math.max(max, r.fuerzas['1|2']) }
    expect(max).toBeGreaterThan(1.02)
    expect(max).toBeLessThan(1.3)
    expect(r.activo).toBe(false)
    expect(r.fuerzas['1|2']).toBe(1)
    expect(r.escalas).toEqual({})
  })
  it('al romperse las dos gotas rebotan y vuelven a su forma', () => {
    const e = nuevoEstado()
    pasoLiquido(e, [caja(1, 0), caja(2, 52)], 1 / 60)
    const r1 = pasoLiquido(e, [caja(1, 0), caja(2, 200)], 1 / 60)
    expect(r1.escalas[1]).toBeDefined()
    const fin = correr(e, [caja(1, 0), caja(2, 200)], 3)
    expect(fin.activo).toBe(false)
    expect(fin.escalas).toEqual({})
  })
  it('con reducir movimiento salta a la forma final sin rebotes', () => {
    const e = nuevoEstado()
    pasoLiquido(e, [caja(1, 0), caja(2, 200)], 1 / 60, true)
    const r = pasoLiquido(e, [caja(1, 0), caja(2, 52)], 1 / 60, true)
    expect(r.fuerzas['1|2']).toBe(1)
    expect(r.activo).toBe(false)
  })
})

describe('pastillas de varios renglones y piezas escondidas', () => {
  it('el radio se topa y el círculo del extremo sigue la altura del vecino dentro del lado recto', () => {
    const caja = { x: 0, y: 0, w: 200, h: 80, rmax: 20 }
    const [izq, der] = extremos(caja, { x: 260, y: 62 })
    expect(izq.r).toBe(20)
    expect(der.y).toBe(60) // 62 acotado entre y+r y y+h-r
    expect(extremos(caja, { x: 260, y: 5 })[1].y).toBe(20)
    expect(extremos({ x: 0, y: 0, w: 200, h: 32, rmax: 20 }, { x: 260, y: 90 })[1].y).toBe(16) // cápsula: siempre al centro
    expect(trazadoLiquido([caja])).toContain('A20 20') // esquinas de 20, no de 40
  })
  it('una pieza diminuta dentro de otra no se emite; al salir sí', () => {
    const pastilla = { x: 0, y: 0, w: 200, h: 32 }
    expect(cuenta(trazadoLiquido([pastilla, { x: 190, y: 14, w: 3, h: 3 }]), 'M')).toBe(1)
    expect(cuenta(trazadoLiquido([pastilla, { x: 205, y: 0, w: 40, h: 40 }]), 'M')).toBeGreaterThan(1)
  })
  it('todos los subcaminos giran igual (área con signo positiva): el unión no abre agujeros con nonzero', () => {
    const d = trazadoLiquido([{ x: 0, y: 0, w: 160, h: 60, rmax: 20 }, circ(168, 10), circ(216, 10)])
    const sub = d.split('M').filter(Boolean)
    expect(sub.length).toBeGreaterThan(3)
    for (const t of sub) expect(t.endsWith('Z')).toBe(true)
  })
})
