// node client/src/mapa/__pruebas__/gobernador.check.mjs
// El gobernador con un mapa de mentira y un reloj simulado: baja con carga, sube con holgura, no
// oscila, no toca la resolución si falta CPU y no pide cuadros por sí mismo.
import assert from 'node:assert/strict'

let reloj = 0
Object.defineProperty(globalThis, 'performance', { value: { now: () => reloj }, configurable: true })
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'iPhone', platform: 'iPhone', maxTouchPoints: 5 }, configurable: true })
globalThis.matchMedia = () => ({ matches: true })
globalThis.devicePixelRatio = 3
globalThis.location = { search: '' }
const { gobernarResolucion, enMovimiento, gobierno } = await import('../gobernador.js')

let dpr = 1.25, repintes = 0, costo = () => [16.7, 2]
const map = {
  _moving: true, painter: { context: { gl: null } },
  _render() { const [, cpu] = costo(); reloj += cpu; return this },
  getPixelRatio: () => dpr, setPixelRatio(d) { dpr = d }, on() {}, triggerRepaint() { repintes++ },
}
gobernarResolucion(map, () => 60)
const correr = (n) => { const vistos = []; for (let i = 0; i < n; i++) { const [int, cpu] = costo(); map._render(reloj); reloj += int - cpu; vistos.push(enMovimiento.escala + '/' + dpr) } return vistos }
const cambios = (v) => v.filter((x, i) => i && x !== v[i - 1]).length

// 1) GPU cargada: baja escalón por escalón hasta el piso de la gama (escala 0.45, luego dpr 1).
costo = () => [10 + 60 * enMovimiento.escala ** 2 + (dpr - 1) * 40, 4]
correr(24 * 12)
assert.equal(enMovimiento.escala, 0.45); assert.equal(dpr, 1)
assert.equal(gobierno.decision, 'En el piso de esta gama')

// 2) Holgura: sube hasta el tope de la gama (0.85 en iPhone) y la densidad vuelve a 1.25.
costo = () => [16.7, 2]
correr(24 * 60)
assert.equal(enMovimiento.escala, 0.85); assert.equal(dpr, 1.25); assert.equal(gobierno.decision, 'Al máximo')

// 3) Frontera: a 0.75 o más no llega a tiempo. Sube a probar y vuelve, cada vez más espaciado.
costo = () => (enMovimiento.escala >= 0.75 ? [26, 3] : [16.7, 3])
const v = correr(24 * 400)
assert.ok(cambios(v) <= 12, `oscila: ${cambios(v)} cambios en 400 ventanas`)
assert.ok(cambios(v.slice(-24 * 150)) <= 2, 'al final debe quedarse quieto')

// 4) Falta CPU (la GPU no es el problema): no toca la resolución.
const antes = enMovimiento.escala
costo = () => [34, 31]
correr(24 * 10)
assert.equal(enMovimiento.escala, antes); assert.match(gobierno.decision, /CPU/)

// 5) A mano: no decide nada. Y nunca pidió cuadros.
map.__gobierno.aMano(); costo = () => [80, 4]; correr(24 * 5)
assert.equal(enMovimiento.escala, antes)
assert.equal(repintes, 0)
console.log('gobernador: OK', { cambiosEnFrontera: cambios(v) })
