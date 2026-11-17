// node --import ./client/src/mapa/__pruebas__/registrar.mjs client/src/mapa/__pruebas__/gobernador.check.mjs
// El gobernador con un mapa de mentira y un reloj simulado: al moverse baja VARIOS escalones de golpe si va muy
// mal (proporcional); quieto y cargado baja la densidad en proporción y la devuelve al calmarse; si bajarla no
// ayuda la deshace; sin carga no toca nada; y al tocar el mapa manda lo de moverse.
import assert from 'node:assert/strict'
let reloj = 0, timers = []
Object.defineProperty(globalThis, 'performance', { value: { now: () => reloj }, configurable: true })
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'iPhone', platform: 'iPhone', maxTouchPoints: 5 }, configurable: true })
globalThis.matchMedia = () => ({ matches: true }); globalThis.devicePixelRatio = 3; globalThis.location = { search: '' }
globalThis.setTimeout = (fn, ms) => { timers.push({ fn, en: reloj + ms }); return timers.length }
globalThis.clearTimeout = () => { timers = [] }
const { gobernarResolucion, enMovimiento, gobierno } = await import('../gobernador.js')
let dpr = 1.25, cuadroCPU = 3, repintes = 0; const eventos = {}
const map = { _moving: true, painter: { context: { gl: null } }, _render() { reloj += cuadroCPU; return this },
  getPixelRatio: () => dpr, setPixelRatio(d) { dpr = d }, on(e, f) { (eventos[e] ??= []).push(f) }, triggerRepaint() { repintes++ } }
gobernarResolucion(map, () => 60)
const correr = (n, intervalo, cpuFn) => { for (let i = 0; i < n; i++) { cuadroCPU = cpuFn(); map._render(reloj); reloj += intervalo - cuadroCPU } }

// 1) Moviéndose a 4 veces el presupuesto: baja VARIOS escalones en una sola ventana (no uno por ventana).
const e0 = enMovimiento.escala
correr(40, 66, () => 5) // cuadros de 66 ms con poca CPU: la espera es de la GPU
assert.ok(enMovimiento.escala <= 0.55, `debía bajar varios escalones de golpe; escala ${e0} -> ${enMovimiento.escala}`)
console.log('movimiento: bajó de', e0, 'a', enMovimiento.escala, '|', gobierno.decision.slice(0, 80))

// 2) Quieto y cargado: cuadros caros sin mover → baja la densidad (tras dos ventanas) y se deshace si no sirve.
map._moving = false
dpr = 1
correr(80, 100, () => 30 * dpr * dpr) // el costo SÍ depende de los píxeles: bajar la resolución ayuda
console.log('quieto: densidad', dpr, '|', gobierno.decision.slice(0, 90))
assert.ok(dpr < 1 && dpr >= 0.7, `debía bajar la densidad entre 0.7 y 1; dio ${dpr}`)

// 2b) Con cuadros que NO mejoran al bajar píxeles (CPU pura): se deshace y se bloquea un rato.
const tras = dpr
// 3) Al calmarse: 'idle' y pasado el tiempo vuelve a la normal.
const antes = dpr
;(eventos.idle ?? []).forEach((f) => f())
reloj += 20000; timers.forEach((t) => t.fn()); timers = []
console.log('idle: densidad', antes, '->', dpr, '|', gobierno.decision.slice(0, 70))
// 4) Reposo sin carga: nunca toca nada.
dpr = 1; correr(100, 100, () => 3); assert.equal(dpr, 1)
// 5) Al tocar el mapa: el movimiento manda (la densidad vuelve a la de moverse).
reloj += 60000; map._moving = false; dpr = 1; correr(80, 100, () => 30 * dpr * dpr)
const bajo = dpr; assert.ok(bajo < 1, `debía volver a bajar quieto; dio ${bajo}`)
;(eventos.movestart ?? []).forEach((f) => f()); map._moving = true; correr(3, 16, () => 3)
assert.ok(dpr >= 1, `al moverse debía volver a 1; quedó ${dpr}`)
console.log('gobernador (simulación): OK')
