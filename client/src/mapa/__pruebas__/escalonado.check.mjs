// node client/src/mapa/__pruebas__/escalonado.check.mjs
// Las dos cuentas del gobernador: cuántos escalones bajar al moverse y a qué densidad pintar quieto.
import assert from 'node:assert/strict'
import { densidadEnReposo, escalonesAbajar } from '../escalonado.js'

const P = 1000 / 60 // presupuesto a 60 cuadros por segundo

// Al moverse: nada si va justo; proporcional cuanto más se pasa; con tope.
assert.equal(escalonesAbajar(P * 1.1, P), 0)
assert.equal(escalonesAbajar(P * 1.2, P), 0)
assert.equal(escalonesAbajar(P * 1.3, P), 1)
assert.equal(escalonesAbajar(P * 2, P), 2)
assert.equal(escalonesAbajar(P * 4, P), 5)
assert.equal(escalonesAbajar(P * 40, P), 6)
// monótona: pasarse más nunca baja menos
let previo = 0
for (let r = 1; r < 20; r += 0.1) { const n = escalonesAbajar(P * r, P); assert.ok(n >= previo, `no monótona en ${r}`); previo = n }

// Quieto: sin carga no toca; con carga baja en proporción (raíz, porque el costo va con el área); respeta piso y nominal.
assert.equal(densidadEnReposo(1.25, 1.25, 0.7, P * 0.5, P), 1.25)
assert.equal(densidadEnReposo(1.25, 1.25, 0.7, P * 0.7, P), 1.25)
const a = densidadEnReposo(1.25, 1.25, 0.5, P * 1.4, P) // 2 veces lo que cabe → raíz de 0.5 ≈ 0.71 de la densidad
assert.ok(a > 0.85 && a < 0.92, `esperaba ~0.88, dio ${a}`)
const b = densidadEnReposo(1.25, 1.25, 0.5, P * 2.8, P) // 4 veces → la mitad
assert.ok(b > 0.6 && b <= 0.65, `esperaba ~0.62, dio ${b}`)
assert.equal(densidadEnReposo(1.25, 1.25, 0.7, P * 100, P), 0.7) // piso
assert.equal(densidadEnReposo(1, 1, 0.6, P * 100, P), 0.6)
assert.ok(densidadEnReposo(1, 1, 0.6, P * 0.8, P) <= 1) // nunca por encima del nominal
// más carga, nunca más densidad
let d = 2
for (let c = 0.7; c < 30; c += 0.3) { const x = densidadEnReposo(2, 2, 0.4, P * c, P); assert.ok(x <= d + 1e-9, `no monótona en ${c}`); d = x }
console.log('escalonado: OK', { sinCarga: 1.25, dosVeces: a, cuatroVeces: b })
