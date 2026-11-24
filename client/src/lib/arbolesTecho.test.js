// El techo de árboles por preset y lo que el gobernador le quita según la carga.   npx vitest run src/lib/arbolesTecho.test.js
import { describe, expect, it } from 'vitest'
import { ARBOLES_DENSIDAD, PISO_ARBOLES, arbolesPermitidos, quedaEnRaleo } from './preferencias.js'

const ORDEN = ['baja', 'normal', 'maxima', 'tupida'] // el de Preferencias → Mapa
const FRACCIONES = [1, 0.8, 0.65, 0.5, 0.35] // los escalones del gobernador

describe('techo de árboles por preset', () => {
  it('crece de Baja a Tupida', () => {
    for (let i = 1; i < ORDEN.length; i++) expect(ARBOLES_DENSIDAD[ORDEN[i]]).toBeGreaterThan(ARBOLES_DENSIDAD[ORDEN[i - 1]])
  })

  it('sin carga se dibuja exactamente el techo, también en Máxima', () => {
    for (const n of ORDEN) expect(arbolesPermitidos(n, 1, null)).toBe(ARBOLES_DENSIDAD[n])
  })

  it('con carga baja desde SU techo, proporcional a cada escalón', () => {
    for (const n of ORDEN) for (const f of FRACCIONES) expect(arbolesPermitidos(n, f, null)).toBe(Math.round(ARBOLES_DENSIDAD[n] * f))
  })

  it('nunca pasa del techo y baja sin saltos hacia atrás', () => {
    for (const n of ORDEN) {
      let antes = Infinity
      for (const f of FRACCIONES) { const v = arbolesPermitidos(n, f, null); expect(v).toBeLessThanOrEqual(ARBOLES_DENSIDAD[n]); expect(v).toBeLessThan(antes); antes = v }
    }
  })

  it('con la misma carga, un preset mayor nunca dibuja menos que uno menor', () => {
    for (const f of FRACCIONES) for (let i = 1; i < ORDEN.length; i++) expect(arbolesPermitidos(ORDEN[i], f, null)).toBeGreaterThan(arbolesPermitidos(ORDEN[i - 1], f, null))
  })

  it('el piso es chico: ni la peor carga deja el mapa sin árboles', () => {
    expect(PISO_ARBOLES).toBeLessThanOrEqual(500)
    expect(arbolesPermitidos('baja', 0.01, null)).toBe(PISO_ARBOLES)
  })

  it('a mano manda el número del panel, sin carga ni preset', () => {
    expect(arbolesPermitidos('tupida', 0.35, 3000)).toBe(3000)
    expect(arbolesPermitidos('baja', 1, 100)).toBe(PISO_ARBOLES)
  })

  it('un preset desconocido cae en Normal', () => {
    expect(arbolesPermitidos('rara', 1, null)).toBe(ARBOLES_DENSIDAD.normal)
  })

  it('el raleo es fijo por posición: el mismo árbol siempre queda o siempre sale, y queda su fracción', () => {
    const arboles = Array.from({ length: 4000 }, (_, i) => ({ lng: -89 + (i % 80) * 0.0004, lat: 20.5 + Math.floor(i / 80) * 0.0004 }))
    for (const f of [0.55, 0.75]) {
      const quedan = arboles.filter((t) => quedaEnRaleo(t, f))
      expect(quedan.length / arboles.length).toBeGreaterThan(f - 0.05)
      expect(quedan.length / arboles.length).toBeLessThan(f + 0.05)
      expect(quedan.filter((t) => quedaEnRaleo(t, f)).length).toBe(quedan.length) // idempotente: raleo dos veces = una
    }
    expect(arboles.every((t) => quedaEnRaleo(t, 1))).toBe(true)
  })
})
