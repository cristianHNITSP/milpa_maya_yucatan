// La lógica de la guía (recorridoEstado.js) sin navegador: anterior, siguiente, repetir, minimizar,
// retomar y dónde va el globo.   npx vitest run src/simdes/recorridoEstado.test.js
import { describe, expect, it } from 'vitest'
import { INICIO, alAvanzar, colocar, guia } from './recorridoEstado.js'

const correr = (...acciones) => acciones.reduce(guia, INICIO)

describe('pasos de la guía', () => {
  it('avanza, vuelve y no se sale de los pasos', () => {
    expect(correr({ tipo: 'siguiente', total: 3 }, { tipo: 'siguiente', total: 3 }).i).toBe(2)
    expect(correr({ tipo: 'siguiente', total: 2 }, { tipo: 'siguiente', total: 2 }, { tipo: 'siguiente', total: 2 }).i).toBe(1)
    expect(correr({ tipo: 'anterior' }).i).toBe(0)
    expect(correr({ tipo: 'siguiente', total: 3 }, { tipo: 'anterior' }).i).toBe(0)
  })

  it('repetir se queda en el paso pero cuenta como otra visita (vuelve a enseñarlo)', () => {
    const a = correr({ tipo: 'siguiente', total: 3 })
    const b = guia(a, { tipo: 'repetir' })
    expect(b.i).toBe(a.i)
    expect(b.visita).toBe(a.visita + 1)
  })

  it('cambiar de paso cierra la pregunta de salir', () => {
    const s = correr({ tipo: 'preguntarSalir' }, { tipo: 'siguiente', total: 3 })
    expect(s.saliendo).toBe(false)
    expect(correr({ tipo: 'preguntarSalir' }, { tipo: 'seguir' }).saliendo).toBe(false)
  })

  it('minimizada se retoma en el MISMO paso', () => {
    const s = correr({ tipo: 'siguiente', total: 5 }, { tipo: 'siguiente', total: 5 }, { tipo: 'minimizar' })
    expect(s.minimizada).toBe('mano')
    const r = guia(s, { tipo: 'retomar' })
    expect(r).toMatchObject({ i: 2, minimizada: false })
    expect(r.visita).toBe(s.visita + 1)
    expect(guia(r, { tipo: 'retomar' })).toBe(r) // abierta: retomar no hace nada
  })

  it('al cambiar de parte solo se reabre la que se minimizó sola', () => {
    const sola = correr({ tipo: 'siguiente', total: 2 }, { tipo: 'minimizar', motivo: 'fin' }, { tipo: 'reiniciar' })
    expect(sola).toMatchObject({ i: 0, minimizada: false })
    const aMano = correr({ tipo: 'siguiente', total: 2 }, { tipo: 'minimizar' }, { tipo: 'reiniciar' })
    expect(aMano).toMatchObject({ i: 0, minimizada: 'mano' })
  })

  it('abrir empieza de cero y sin minimizar', () => {
    expect(correr({ tipo: 'siguiente', total: 3 }, { tipo: 'minimizar' }, { tipo: 'abrir' })).toMatchObject({ i: 0, minimizada: false, saliendo: false })
  })

  it('el último paso termina, o espera minimizada en una guía por partes', () => {
    expect(alAvanzar(0, 3)).toBe('siguiente')
    expect(alAvanzar(2, 3)).toBe('terminar')
    expect(alAvanzar(2, 3, 'minimizar')).toBe('minimizar')
  })
})

describe('dónde va el globo', () => {
  const pantalla = { ancho: 390, alto: 800, W: 366, H: 220, movil: true }
  const choca = (p, h, W, H) => p.left < h.x + h.w && p.left + W > h.x && p.top < h.y + h.h && p.top + H > h.y
  const adentro = (p, { ancho, alto, W, H }) => p.top >= 12 && p.top + H <= alto - 12 && p.left >= 0 && p.left + W <= ancho

  it('teléfono: no tapa un botón de arriba ni uno del Dock', () => {
    for (const hueco of [{ x: 20, y: 10, w: 300, h: 50 }, { x: 150, y: 710, w: 60, h: 60 }, { x: 330, y: 420, w: 50, h: 50 }]) {
      const p = colocar({ hueco, ...pantalla })
      expect(choca(p, hueco, pantalla.W, pantalla.H)).toBe(false)
      expect(adentro(p, pantalla)).toBe(true)
    }
  })

  it('computadora: una pieza más abajo de la pantalla no saca el globo de la vista', () => {
    const c = { ancho: 1440, alto: 900, W: 360, H: 240, movil: false }
    const p = colocar({ hueco: { x: 400, y: 1500, w: 600, h: 300 }, ...c })
    expect(adentro(p, c)).toBe(true)
  })

  it('computadora: junto a una columna alta, al lado', () => {
    const c = { ancho: 1440, alto: 900, W: 360, H: 240, movil: false }
    const hueco = { x: 20, y: 20, w: 420, h: 860 }
    const p = colocar({ hueco, ...c })
    expect(choca(p, hueco, c.W, c.H)).toBe(false)
  })

  it('sin pieza, al centro', () => {
    expect(colocar({ hueco: null, ...pantalla })).toEqual({ left: 12, top: 290 })
  })
})
