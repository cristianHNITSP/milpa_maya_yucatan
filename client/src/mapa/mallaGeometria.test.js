import { describe, expect, it } from 'vitest'
import { PASOS, RADIO_EN_PASOS, conAlfa, estiloMalla, lineasDeMalla, pasoDeVista, zonaVigente } from './mallaGeometria'
import { metrosPorGradoLat, metrosPorGradoLng } from './mecates'

const C = { lng: -89.62, lat: 20.97 }
const mx = metrosPorGradoLng(C.lat), my = metrosPorGradoLat(C.lat)
// Dos puntos a `px` píxeles uno del otro, con `mpp` metros por píxel (lo que da cada mapa con su unproject).
const par = (mpp, px = 100) => [{ lng: C.lng - (px / 2) * mpp / mx, lat: C.lat }, { lng: C.lng + (px / 2) * mpp / mx, lat: C.lat }]

describe('pasoDeVista: el paso redondo que da ~90 px por cuadro', () => {
  it.each([[0.22, 20], [0.0055, 0.5], [1.1, 100], [55, 5000], [1e-6, 0.5], [1e3, 5000]])('%f m/px -> %f m', (mpp, esperado) => {
    expect(pasoDeVista(C, ...par(mpp))).toBe(esperado)
  })
  it('sin escala medible no hay paso', () => {
    expect(pasoDeVista(C, C, C)).toBeNull()
    expect(pasoDeVista(C, { lng: NaN, lat: 0 }, C)).toBeNull()
  })
  it('solo da pasos de la lista', () => {
    for (let mpp = 0.001; mpp < 100; mpp *= 1.3) expect(PASOS).toContain(pasoDeVista(C, ...par(mpp)))
  })
})

describe('lineasDeMalla', () => {
  const paso = 20
  const lineas = lineasDeMalla({ lng: C.lng, lat: C.lat, paso })
  const vert = lineas.filter((l) => l.a[0] === l.b[0]), horiz = lineas.filter((l) => l.a[1] === l.b[1])

  it('hay verticales y horizontales, y nada inclinado', () => {
    expect(vert.length).toBeGreaterThan(50)
    expect(horiz.length).toBeGreaterThan(50)
    expect(vert.length + horiz.length).toBe(lineas.length)
    expect(lineas.length).toBeLessThan(2 * (2 * RADIO_EN_PASOS + 2))
  })
  it('van alineadas a la malla global (no se mueven al panear)', () => {
    for (const l of vert) { const k = (l.a[0] + 180) * mx / paso; expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-6) }
    for (const l of horiz) { const k = (l.a[1] + 90) * my / paso; expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-6) }
  })
  it('es una cuerda de un círculo de 34 cuadros: la del centro mide 2 radios', () => {
    const central = vert.reduce((m, l) => (Math.abs(l.a[0] - C.lng) < Math.abs(m.a[0] - C.lng) ? l : m))
    const largo = (central.b[1] - central.a[1]) * my
    expect(largo).toBeGreaterThan(2 * paso * RADIO_EN_PASOS * 0.99)
    expect(largo).toBeLessThanOrEqual(2 * paso * RADIO_EN_PASOS + 1e-6)
  })
  it('una de cada 5 es la mayor', () => {
    for (const l of vert) expect(l.mayor).toBe(Math.round((l.a[0] + 180) * mx / paso) % 5 === 0)
    expect(vert.filter((l) => l.mayor).length).toBeGreaterThan(5)
  })
  it('es la misma para el mismo centro y el paso (determinista)', () => {
    expect(lineasDeMalla({ lng: C.lng, lat: C.lat, paso })).toEqual(lineas)
  })

  describe('el hueco: sin cuadrícula dentro de la parcela', () => {
    const d = 100 // m
    const hueco = [[C.lng - d / mx, C.lat - d / my], [C.lng + d / mx, C.lat - d / my], [C.lng + d / mx, C.lat + d / my], [C.lng - d / mx, C.lat + d / my]]
    const con = lineasDeMalla({ lng: C.lng, lat: C.lat, paso, hueco })
    const dentro = (p) => p[0] > hueco[0][0] && p[0] < hueco[1][0] && p[1] > hueco[0][1] && p[1] < hueco[2][1]
    it('ningún tramo entra al hueco', () => {
      for (const l of con) {
        for (const t of [0.01, 0.25, 0.5, 0.75, 0.99]) expect(dentro([l.a[0] + (l.b[0] - l.a[0]) * t, l.a[1] + (l.b[1] - l.a[1]) * t])).toBe(false)
      }
    })
    it('las líneas que lo cruzan se parten en dos tramos y las demás quedan igual', () => {
      expect(con.length).toBeGreaterThan(lineas.length)
      const lejos = lineas.filter((l) => l.a[0] < hueco[0][0] - 1e-9 && l.a[0] === l.b[0])
      for (const l of lejos) expect(con).toContainEqual(l)
    })
    it('sin hueco (o con menos de 3 puntos) no se corta nada', () => {
      expect(lineasDeMalla({ lng: C.lng, lat: C.lat, paso, hueco: null })).toEqual(lineas)
    })
  })

  it('un cuadro enorme no revienta: con paso 5 km hay pocas líneas', () => {
    expect(lineasDeMalla({ lng: C.lng, lat: C.lat, paso: 5000 }).length).toBeLessThan(160)
  })
})

describe('zonaVigente: cuándo NO hay que recalcular', () => {
  const zona = { paso: 20, lng: C.lng, lat: C.lat }
  it('el mismo paso y el centro cerca: vigente', () => { expect(zonaVigente(zona, 20, { lng: C.lng + 100 / mx, lat: C.lat })).toBe(true) })
  it('el centro sale del 30 % del radio: hay que recalcular', () => { expect(zonaVigente(zona, 20, { lng: C.lng + 0.35 * 20 * RADIO_EN_PASOS / mx, lat: C.lat })).toBe(false) })
  it('otro paso o sin zona: hay que recalcular', () => {
    expect(zonaVigente(zona, 50, C)).toBe(false)
    expect(zonaVigente(null, 20, C)).toBe(false)
  })
})

describe('estilo y color', () => {
  it('conAlfa pasa de rgb a rgba', () => { expect(conAlfa('rgb(10, 20, 30)', 0.5)).toBe('rgba(10, 20, 30, 0.5)') })
  it('sobre base clara las líneas son más marcadas', () => {
    expect(estiloMalla(true).alfaMenor).toBeGreaterThan(estiloMalla(false).alfaMenor)
    expect(estiloMalla(true).anchoMayor).toBeGreaterThan(estiloMalla(true).anchoMenor)
  })
})
