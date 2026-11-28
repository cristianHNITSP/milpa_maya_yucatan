import { describe, expect, it } from 'vitest'
import { lecturaDeValor, sumaDias } from './CalendarioHallazgos'

describe('lecturaDeValor', () => {
  it('una hora', () => {
    expect(lecturaDeValor({ desde: '2026-11-28T14:00:00-06:00', hasta: '2026-11-28T15:00:00-06:00' }))
      .toMatchObject({ tipo: 'hora', dia: '2026-11-28', hora: 14, etiqueta: '28 nov, 14 h' })
  })
  it('la hora 23 termina a medianoche del día siguiente', () => {
    expect(lecturaDeValor({ desde: '2026-11-30T23:00:00-06:00', hasta: '2026-12-01T00:00:00-06:00' }).tipo).toBe('hora')
  })
  it('un día entero', () => {
    expect(lecturaDeValor({ desde: '2026-11-28T00:00:00-06:00', hasta: '2026-11-29T00:00:00-06:00' }))
      .toMatchObject({ tipo: 'dia', etiqueta: '28 nov' })
  })
  it('un rango muestra el último día incluido', () => {
    expect(lecturaDeValor({ desde: '2026-11-20T00:00:00-06:00', hasta: '2026-11-29T00:00:00-06:00' }).etiqueta).toBe('20 nov a 28 nov')
  })
  it('sin filtro', () => {
    expect(lecturaDeValor({ desde: '', hasta: '' })).toBeNull()
  })
})

describe('sumaDias', () => {
  it('cruza el fin de mes y de año', () => {
    expect(sumaDias('2026-11-30', 1)).toBe('2026-12-01')
    expect(sumaDias('2026-01-01', -1)).toBe('2025-12-31')
  })
})
