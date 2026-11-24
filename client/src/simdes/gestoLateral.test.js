import { describe, expect, it } from 'vitest'
import { ejeDelGesto } from './gestoLateral'

const por = (grados, largo = 40) => { const r = grados * Math.PI / 180; return [largo * Math.cos(r), -largo * Math.sin(r)] }

describe('ejeDelGesto', () => {
  it('espera a que haya recorrido', () => { expect(ejeDelGesto(3, -4)).toBeNull() })
  it('de lado hasta ~50°, vertical desde ahí', () => {
    for (const g of [0, 25, 40, 48]) expect(ejeDelGesto(...por(g))).toBe('x')
    for (const g of [55, 70, 90]) expect(ejeDelGesto(...por(g))).toBe('y')
  })
  it('da igual a qué lado y si baja o sube', () => {
    expect(ejeDelGesto(-30, 20)).toBe('x')
    expect(ejeDelGesto(10, 30)).toBe('y')
  })
  it('con un sentido fijo, el contrario no es nuestro', () => {
    expect(ejeDelGesto(30, 0, 1)).toBe('x')
    expect(ejeDelGesto(-30, 0, 1)).toBe('y')
  })
})
