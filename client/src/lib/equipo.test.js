// El reconocedor de equipos (lib/equipo.js) con pantallas y versiones reales: lo que NO se reconoce debe dar el peor
// caso (null) y la tabla nunca debe pasar de su tope.   npx vitest run src/lib/equipo.test.js
import { describe, expect, it } from 'vitest'
import { fichaApple, formaDe } from './equipo.js'
import FICHAS from './equiposConocidos.json'

const pant = (corto, largo, dpr) => ({ corto, largo, dpr })

describe('fichaApple', () => {
  it('iPhone X con iOS 16: grupo del X (A11) = nivel 0, el peor caso', () => {
    expect(fichaApple('iOS', 16, pant(375, 812, 3))).toMatchObject({ chip: 'A11', nivel: 0 })
  })
  it('misma pantalla con iOS 18: ya no puede ser un X (piso A12)', () => {
    expect(fichaApple('iOS', 18, pant(375, 812, 3))).toMatchObject({ chip: 'A12', nivel: 0.2 })
  })
  it('iPhone 13 (390×844 a 3×): A14 o mejor', () => {
    expect(fichaApple('iOS', 18, pant(390, 844, 3))).toMatchObject({ chip: 'A14', nivel: 0.4 })
  })
  it('SE de 2.ª gen. con iOS 26: la pantalla dice A9, iOS 26 sube el piso a A13', () => {
    expect(fichaApple('iOS', 26, pant(375, 667, 2))).toMatchObject({ chip: 'A13', nivel: 0.3 })
  })
  it('el más nuevo nunca pasa del tope', () => {
    const f = fichaApple('iOS', 26, pant(440, 956, 3))
    expect(f.nivel).toBeLessThanOrEqual(FICHAS.tope)
  })
  it('pantalla desconocida: manda solo la versión', () => {
    expect(fichaApple('iOS', 26, pant(420, 912, 3))).toMatchObject({ chip: 'A13', familia: 'iPhone' })
  })
  it('sin pantalla conocida ni versión que dé piso: no se reconoce (peor caso)', () => {
    expect(fichaApple('iOS', 15, pant(420, 912, 3))).toBeNull()
    expect(fichaApple('iOS', null, null)).toBeNull()
  })
  it('iPad: solo el piso por versión', () => {
    expect(fichaApple('iPadOS', 26, pant(820, 1180, 2))).toMatchObject({ chip: 'A12', familia: 'iPad' })
    expect(fichaApple('iPadOS', 17, pant(820, 1180, 2))).toBeNull()
  })
  it('Android y computadoras no van por la tabla', () => {
    expect(fichaApple('Android', 14, pant(412, 915, 2.6))).toBeNull()
    expect(fichaApple('Windows', null, pant(768, 1366, 1))).toBeNull()
  })
})

describe('formaDe', () => {
  it('por sistema y lado corto de la pantalla', () => {
    expect(formaDe('iOS', 375, true)).toBe('telefono')
    expect(formaDe('iPadOS', 820, true)).toBe('tableta')
    expect(formaDe('Android', 412, true, 'Android 12; Mobile')).toBe('telefono')
    expect(formaDe('Android', 800, true, 'Android 13; SM-X200')).toBe('tableta')
    expect(formaDe('Windows', 768, false)).toBe('computadora')
  })
})
