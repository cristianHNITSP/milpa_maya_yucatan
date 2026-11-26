// «Esto es»: qué dice el globo de lo que se toca en el mapa (negocio, edificio, agua, pozo, municipio).
//   npx vitest run src/mapa/queEs.test.js
import { describe, expect, it } from 'vitest'
import { IDENTIFICABLES, elegirQueEs, queEs } from './queEs'

const f = (layer, properties = {}) => ({ layer: { id: layer }, properties })

describe('queEs', () => {
  it('un pozo, con su zona si hay varias', () => {
    expect(queEs(f('pozos', { zonas: 1, numero: 1 })).titulo).toBe('Pozo')
    expect(queEs(f('pozos', { zonas: 3, numero: 2 })).titulo).toBe('Pozo de la zona 2')
  })
  it('un negocio con su nombre y su giro', () => {
    expect(queEs(f('negocios-iconos', { nombre: 'Tortillería El Grano', giro: 'comida' }))).toEqual({ titulo: 'Negocio «Tortillería El Grano»', datos: [['Giro', 'comida']] })
    expect(queEs(f('negocios-iconos', {})).titulo).toBe('Negocio')
  })
  it('un edificio con su altura o, si no la trae, sus pisos', () => {
    expect(queEs(f('edificios-3d', { height: 12.4 }))).toEqual({ titulo: 'Edificio', datos: [['Altura', '12 m']] })
    expect(queEs(f('edificios-lejos', { num_floors: 3 })).datos).toEqual([['Pisos', '3']])
    expect(queEs(f('edificios-3d')).datos).toEqual([])
  })
  it('agua y humedal', () => {
    expect(queEs(f('c-agua', { name: 'Cenote Zací' })).titulo).toBe('Agua, Cenote Zací')
    expect(queEs(f('agua-relleno')).titulo).toBe('Agua')
    expect(queEs(f('c-humedal', { clase: 'manglar' })).titulo).toBe('Manglar')
    expect(queEs(f('agua-humedal')).titulo).toBe('Humedal')
  })
  it('un límite de municipio, con su nombre si lo trae', () => {
    expect(queEs(f('municipios-limite', { nombre: 'Izamal' })).titulo).toBe('Límite del municipio de Izamal')
    expect(queEs(f('municipios-limite')).titulo).toBe('Límite de municipio')
  })
  it('una capa que no se identifica da null', () => {
    expect(queEs(f('riego-rejilla'))).toBeNull()
  })
})

describe('elegirQueEs', () => {
  it('gana el de más prioridad aunque venga después (pozo antes que edificio antes que agua)', () => {
    expect(elegirQueEs([f('c-agua'), f('edificios-3d', { height: 5 }), f('pozos', { zonas: 1 })]).titulo).toBe('Pozo')
    expect(elegirQueEs([f('c-agua'), f('edificios-3d', { height: 5 })]).titulo).toBe('Edificio')
  })
  it('sin nada identificable, null', () => {
    expect(elegirQueEs([])).toBeNull()
    expect(elegirQueEs([f('riego-rejilla')])).toBeNull()
  })
  it('las capas que se consultan son las que se saben identificar', () => {
    for (const id of IDENTIFICABLES) expect(queEs(f(id))).not.toBeNull()
  })
})
