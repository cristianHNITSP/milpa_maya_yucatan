// node client/src/mapa/__pruebas__/reacomodo.check.mjs
// El buscador del reacomodo del equipo (planPozo.rumbosLibres): con el rumbo automático chocando con
// otra parcela, propone primero el rumbo de los 8 más cercano que no choca; sin salida, nada.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Los módulos de mapa/ importan sin extensión (Vite): se la pone Node aquí.
registerHooks({ resolve: (s, c, n) => { try { return n(s, c) } catch (e) { if (s.startsWith('.') && !s.endsWith('.js')) return n(s + '.js', c); throw e } } })
const { equipoGeo, rumbosLibres } = await import('../planPozo.js')
const { areaPoligonoM2, metrosPorGradoLat, metrosPorGradoLng } = await import('../mecates.js')
const { recortePoligono } = await import('../geo.js')

const lat0 = 20.9, lng0 = -89.6, mLat = metrosPorGradoLat(lat0), mLng = metrosPorGradoLng(lat0)
const p = (x, y) => [lng0 + x / mLng, lat0 + y / mLat] // metros → lng/lat
const caja = (x0, y0, x1, y1) => [p(x0, y0), p(x1, y0), p(x1, y1), p(x0, y1)]
const recinto = (g) => equipoGeo(parcela, pozo, g).geo.features[0].geometry.coordinates[0].slice(0, -1)
const choca = (g, estorbo) => areaPoligonoM2(recortePoligono(estorbo, recinto(g))) > 1

// La parcela de 100 × 100 m; el pozo dentro, a 5 m de la orilla norte: el equipo sale al norte (0°).
const parcela = caja(0, 0, 100, 100), pozo = p(50, 95)
const auto = equipoGeo(parcela, pozo, null).rumbo
assert.equal(auto, 0)
// Otra parcela tuya justo al norte: el rumbo automático choca.
const vecina = caja(-50, 100, 150, 200)
assert.ok(choca(auto, vecina))

const libres = rumbosLibres(parcela, pozo, auto, [vecina])
assert.ok(libres.length > 0)
// Ninguno propuesto choca, y el primero es de los 8 rumbos de siempre (el giro más chico que sirve).
assert.ok(libres.every((g) => !choca(g, vecina)))
assert.equal(libres[0] % 45, 0)
// A 45°, 90°, 270° y 315° el costado del recinto (9 m) todavía pisa la vecina: el Sur (hacia tu
// propia parcela, que sí puede) es el primero que cabe.
const dif = (g) => Math.min(g, 360 - g)
const esperado = [0, 45, 90, 135, 180, 225, 270, 315].filter((g) => g !== auto && !choca(g, vecina)).sort((a, b) => dif(a) - dif(b))[0]
assert.equal(libres[0], esperado)
assert.ok(choca(90, vecina) && choca(270, vecina))
// Los ya probados no se repiten.
assert.ok(!rumbosLibres(parcela, pozo, auto, [vecina], new Set([libres[0]])).includes(libres[0]))

// Rodeado por todos lados (una parcela que lo envuelve entero): sin salida.
assert.deepEqual(rumbosLibres(parcela, pozo, auto, [caja(-500, -500, 500, 500)]), [])

console.log('reacomodo: bien', libres.slice(0, 4))
