// La lógica de la guía (recorridoEstado.js) sin navegador: anterior, siguiente, repetir, minimizar,
// retomar y dónde va el globo.   npx vitest run src/simdes/recorridoEstado.test.js
import { describe, expect, it } from 'vitest'
import { INICIO, alAvanzar, colocar, guia, interseccion, pideHacer, plan } from './recorridoEstado.js'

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
    expect(colocar({ hueco: null, ...pantalla })).toMatchObject({ left: 12, top: 290 })
  })

  it('teléfono: un objetivo enorme (el lienzo) deja una TIRA, no un globo que tapa medio mapa', () => {
    const hueco = { x: 0, y: 0, w: 390, h: 800 }
    const p = colocar({ hueco, ...pantalla, Hc: 124 })
    expect(p.tira).toBe(true)
    const pie = { x: 0, y: 700, w: 390, h: 100 }
    const q = colocar({ hueco, ...pantalla, Hc: 124, respetar: [pie] })
    expect(q.tira).toBe(true)
    expect(q.top + 124).toBeLessThanOrEqual(pie.y) // la tira no pisa el pie
  })

  it('teléfono: con la pieza arriba, el globo va abajo (y con la pieza abajo, arriba)', () => {
    const arriba = { x: 20, y: 10, w: 300, h: 50 }
    expect(colocar({ hueco: arriba, ...pantalla }).lugar).toBe('abajo')
    const abajo = { x: 20, y: 700, w: 300, h: 60 }
    expect(colocar({ hueco: abajo, ...pantalla }).lugar).toBe('arriba')
  })

  it('respeta el pie: el globo no lo tapa aunque quepa ahí', () => {
    const hueco = { x: 20, y: 100, w: 300, h: 100 }
    const pie = { x: 0, y: 330, w: 390, h: 100 }
    const p = colocar({ hueco, ...pantalla, respetar: [pie] })
    expect(choca(p, pie, pantalla.W, p.tira ? 124 : pantalla.H)).toBe(false)
  })

  it('pasos libres del teléfono: siempre tira, y arriba si el pie está abajo', () => {
    const pie = { x: 0, y: 740, w: 390, h: 100 }
    const p = colocar({ hueco: { x: 0, y: 0, w: 390, h: 844 }, ...pantalla, alto: 844, tira: true, respetar: [pie] })
    expect(p.tira).toBe(true)
    expect(p.top + 124).toBeLessThanOrEqual(pie.y)
  })

  it('no salta por una diferencia mínima: conserva el lugar anterior', () => {
    const hueco = { x: 20, y: 380, w: 300, h: 60 }
    const a = colocar({ hueco, ...pantalla })
    const b = colocar({ hueco: { ...hueco, y: hueco.y + 2 }, ...pantalla, previo: a.lugar })
    expect(b.lugar).toBe(a.lugar)
  })
})

describe('qué se oscurece, qué se bloquea y qué lleva aro', () => {
  const hueco = { x: 100, y: 200, w: 300, h: 100 }

  it('un paso que pide hacer deja tocable SOLO lo señalado (cuatro franjas alrededor)', () => {
    for (const paso of [{ listo: false }, { alTocar: true }, { libre: true }, { tocable: true }]) {
      expect(pideHacer(paso)).toBe(true)
      const { bloqueo } = plan({ objetivo: 'x', ...paso }, hueco)
      expect(bloqueo).toHaveLength(4)
      // El hueco tocable es exactamente el del velo: ninguna franja lo pisa.
      const [arriba, abajo, izq, der] = bloqueo
      expect(arriba.height).toBe(200)
      expect(abajo.top).toBe(300)
      expect(izq).toMatchObject({ top: 200, width: 100, height: 100 })
      expect(der).toMatchObject({ left: 400, top: 200, height: 100 })
    }
  })

  it('un paso que solo explica bloquea todo, también lo señalado, pero lo marca con aro', () => {
    expect(pideHacer({ objetivo: 'x' })).toBe(false)
    expect(plan({ objetivo: 'x' }, hueco)).toMatchObject({ velo: true, bloqueo: [{ inset: 0 }], aro: true })
  })

  it('un paso libre también oscurece lo que no es la pieza (el mapa libre, la columna bajo el velo)', () => {
    expect(plan({ objetivo: 'lienzo', libre: true }, hueco).velo).toBe(true)
  })

  it('un paso sin pieza (la bienvenida) oscurece y bloquea todo; con `bloquear: false` no bloquea nada', () => {
    expect(plan({}, null)).toMatchObject({ velo: true, bloqueo: [{ inset: 0 }], aro: false })
    expect(plan({ objetivo: 'buscador', bloquear: false }, hueco).bloqueo).toEqual([])
  })

  it('si la pieza señalada no está en pantalla no deja a la persona atrapada bajo un velo', () => {
    expect(plan({ objetivo: 'no-esta', listo: false }, null)).toEqual({ velo: false, bloqueo: [], aro: false })
  })

  it('nunca lleva aro una pieza deshabilitada (un botón que no se puede pulsar)', () => {
    expect(plan({ objetivo: 'continuar', listo: false }, hueco, { deshabilitada: true }).aro).toBe(false)
  })

  it('la parte de una tapa que cae dentro del hueco (lo que se oscurece encima del mapa)', () => {
    expect(interseccion(hueco, { x: 350, y: 250, w: 200, h: 200 })).toEqual({ x: 350, y: 250, w: 50, h: 50 })
    expect(interseccion(hueco, { x: 0, y: 0, w: 50, h: 50 })).toBeNull()
    expect(interseccion(hueco, { x: 400, y: 200, w: 10, h: 10 })).toBeNull() // solo se tocan
  })
})
