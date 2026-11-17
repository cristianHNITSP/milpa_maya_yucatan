// Una parcela con DOS zonas en el mapa grande: un pozo por zona y el equipo de cada zona con el rumbo de
// su propio equipo (reportado: «en el mapa principal solo sale la infraestructura de una zona»).
import { beforeAll, describe, expect, it, vi } from 'vitest'

let geoParcelas, geoRiego
beforeAll(async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }))
  vi.stubGlobal('devicePixelRatio', 1)
  ;({ geoParcelas } = await import('./estilo.js'))
  ;({ geoRiego } = await import('./riego.js'))
})

const vertices = [[-88.2, 20.7], [-88.199, 20.7], [-88.199, 20.701], [-88.2, 20.701]]
const pieza = (tipo, zona, q) => ({ type: 'Feature', properties: { tipo, zona_numero: zona, dim_m: [2, 1, 0.5] }, geometry: { type: 'Point', coordinates: q } })
const parcela = {
  id: 7, vertices, punto_equipo: [-88.1998, 20.7002], orientacion_equipo_grados: 0,
  zonas: [{ numero: 1, punto_equipo: [-88.1998, 20.7002], orientacion_equipo_grados: 0 }, { numero: 2, punto_equipo: [-88.1992, 20.7008], orientacion_equipo_grados: 90 }],
  trazado: { equipo: { type: 'FeatureCollection', features: [pieza('panel', 1, [-88.1997, 20.7002]), pieza('panel', 2, [-88.1991, 20.7008])] } },
}

describe('varias zonas en el mapa grande', () => {
  it('un pozo por zona, con su número', () => {
    const { pozos } = geoParcelas([parcela])
    expect(pozos.features.map((f) => f.properties.numero)).toEqual([1, 2])
    expect(pozos.features.every((f) => f.properties.zonas === 2)).toBe(true)
  })

  it('el equipo de cada zona gira con el rumbo de SU equipo', () => {
    const { equipo } = geoRiego([parcela])
    const [z1, z2] = equipo.features
    expect([z1.properties.zona, z2.properties.zona]).toEqual([1, 2])
    // Un rectángulo de 2 × 1 m: sin girar es más ancho que alto (en metros); girado 90°, al revés.
    const lados = (f) => { const c = f.geometry.coordinates[0]; const xs = c.map((q) => q[0]), ys = c.map((q) => q[1]); return [(Math.max(...xs) - Math.min(...xs)) * 104000, (Math.max(...ys) - Math.min(...ys)) * 110540] }
    const [a1, h1] = lados(z1), [a2, h2] = lados(z2)
    expect(a1 > h1).toBe(true)
    expect(a2 < h2).toBe(true)
  })
})

describe('tocar una cinta de goteo en 3D', () => {
  // Un mapa falso que proyecta 1 grado = 100 000 px (basta para medir en pantalla).
  const map = { project: ([lng, lat]) => ({ x: lng * 100000, y: -lat * 100000 }) }
  const cinta = (parcela, y) => ({ type: 'Feature', properties: { parcela, separacion_goteros: 0.3 }, geometry: { type: 'LineString', coordinates: [[-88.2, y], [-88.199, y]] } })
  const cintas = [cinta(7, 20.7), cinta(7, 20.7001), cinta(9, 20.70005)]
  it('da la cinta más cercana de la parcela elegida, a pocos px', async () => {
    const { cintaCerca } = await import('./riego.js')
    const punto = map.project([-88.1995, 20.70002]) // 2 px de la primera cinta
    expect(cintaCerca(map, cintas, [7], punto, 8)).toBe(cintas[0])
  })
  it('ninguna si está lejos o es de otra parcela', async () => {
    const { cintaCerca } = await import('./riego.js')
    expect(cintaCerca(map, cintas, [7], map.project([-88.1995, 20.70005]), 3)).toBe(null) // 5 px de las dos de la 7
    expect(cintaCerca(map, cintas, [8], map.project([-88.1995, 20.7]), 8)).toBe(null)
  })
})
