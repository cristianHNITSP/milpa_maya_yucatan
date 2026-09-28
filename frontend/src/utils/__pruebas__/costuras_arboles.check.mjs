// Costuras entre chunks: árboles encimados de chunks vecinos se funden en uno.
import assert from 'node:assert/strict';
import { fundirCosturas } from '../costurasArboles.js';
import { INDICE_ESPECIE } from '../arbolesMuestreo.js';

// Dos teselas z17 vecinas (x y x+1): el borde común está en lng = borde.
const z = 17, x = 32847, y = 57662, n = 2 ** z;
const borde = ((x + 1) / n) * 360 - 180;
const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n))) * 180) / Math.PI;
const m = 1 / (111_320 * Math.cos((lat * Math.PI) / 180)); // grados de lng por metro
const arbol = (dx, rango, radio = 6, especie = INDICE_ESPECIE.chaká) => ({ lng: borde + dx * m, lat, radio, rango, especie, fundidos: 1 });

const a = arbol(-1, 0.10);          // chunk izquierdo, a 1 m del borde
const b = arbol(+1, 0.05);          // chunk derecho, a 1 m: chocan (2 m < 0.6 × 6)
const lejos = arbol(-40, 0.01);     // lejos de la costura: no se toca
const teselas = [{ z, x, y }, { z, x: x + 1, y }];

const r = fundirCosturas([[a, lejos], [b]], teselas);
const todos = r.flat();
assert.equal(todos.length, 2, 'los dos encimados quedan en UNO');
const g = todos.find((p) => Math.abs(p.lng - b.lng) < 1e-12);
assert(g, 'gana el de menor rango (b)');
assert.equal(g.fundidos, 2, 'el ganador suma los individuos del que se fundió');
assert(Math.abs(g.radio - Math.sqrt(36 + 36)) < 1e-9, 'la copa cubre el área de los dos');
assert.equal(b.radio, 6, 'el objeto original (caché) no se toca');
assert(todos.includes(lejos), 'lo que está lejos de la costura sigue igual');

// Mismo resultado aunque las listas lleguen en otro orden.
const r2 = fundirCosturas([[b], [a, lejos]], [teselas[1], teselas[0]]).flat();
assert.equal(r2.length, 2);
assert(r2.some((p) => p.fundidos === 2 && Math.abs(p.lng - b.lng) < 1e-12), 'determinista: gana b también al revés');

// Dentro de un mismo chunk no se toca nada (ahí ya manda el muestreo).
const mismo = fundirCosturas([[a, arbol(-1.5, 0.2)]], [teselas[0]]);
assert.equal(mismo[0].length, 2, 'en un mismo chunk no se funde');

// La vegetación baja bajo una copa no se funde.
const zacate = arbol(+1, 0.01, 0.7, INDICE_ESPECIE.zacate);
assert.equal(fundirCosturas([[a], [zacate]], teselas).flat().length, 2, 'el zacate no cuenta');

console.log('costuras_arboles OK');
