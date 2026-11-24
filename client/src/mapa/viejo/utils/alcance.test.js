import { describe, expect, it } from 'vitest'
import { alcanceDe } from './aclareo.js'

describe('alcanceDe (hasta dónde llega el bosque, para la bruma)', () => {
  it('con pocos árboles no hay dato: 0, no limita la bruma', () => {
    expect(alcanceDe(Float32Array.from({ length: 299 }, (_, i) => i), 299)).toBe(0)
  })
  it('es la distancia bajo la que queda el 90 % de lo conservado, y solo cuenta lo válido (m)', () => {
    const d = Float32Array.from({ length: 1000 }, (_, i) => 1000 - i) // desordenado a propósito
    expect(alcanceDe(d, 500)).toBe(Float32Array.from({ length: 500 }, (_, i) => 1000 - i).sort()[450])
    const e = Float32Array.from({ length: 1000 }, (_, i) => (i * 37) % 1000)
    expect(alcanceDe(e, 1000)).toBe(900)
  })
})
