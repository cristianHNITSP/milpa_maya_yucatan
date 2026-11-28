import { describe, expect, it } from 'vitest'
import { frasePaso, resumenDe, textoCupo } from './catalogo'

describe('resumenDe', () => {
  it('dice solo los conteos mayores que 0', () => {
    expect(resumenDe({ nuevos: 2, actualizados: 6, fuentes: 0 })).toBe('2 nuevos, 6 actualizados')
    expect(resumenDe({ nuevos: 1, actualizados: null, fuentes: 2 })).toBe('1 nuevo, 2 tiendas sumadas')
  })
  it('sin nada, «sin novedades»', () => {
    expect(resumenDe({ nuevos: 0, actualizados: 0, fuentes: 0 })).toBe('sin novedades')
    expect(resumenDe({})).toBe('sin novedades')
  })
})

describe('frasePaso', () => {
  it('el listado cuenta como avance, en gerundio', () => {
    expect(frasePaso('Listado en tienda.mx: 12 productos por revisar')).toBe('Abriendo 12 productos del listado de tienda.mx')
    expect(frasePaso('Listado en tienda.mx: 1 producto por revisar')).toBe('Abriendo 1 producto del listado de tienda.mx')
  })
})

describe('textoCupo', () => {
  it('calla mientras sobran búsquedas o el servidor no contó', () => {
    expect(textoCupo(6)).toBeNull()
    expect(textoCupo(null)).toBeNull()
    expect(textoCupo(undefined)).toBeNull()
  })
  it('avisa antes del tope, en singular y plural', () => {
    expect(textoCupo(5)).toBe('Te quedan 5 búsquedas en esta hora.')
    expect(textoCupo(1)).toBe('Te queda 1 búsqueda en esta hora.')
    expect(textoCupo(0)).toMatch(/última búsqueda/)
  })
})
