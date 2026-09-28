// El tope de cuadros: salta refrescos demasiado seguidos, nunca un redraw forzado.
import assert from 'node:assert/strict';
import { saltarCuadro, toparCuadros } from '../topeCuadros.js';

assert.equal(saltarCuadro(1006.9, 1000), true, '144 Hz: el refresco siguiente se salta');
assert.equal(saltarCuadro(1013.9, 1000), false, '144 Hz: el de dos refrescos después se dibuja (72 fps)');
assert.equal(saltarCuadro(1016.7, 1000), false, '60 Hz: nunca se salta');
assert.equal(saltarCuadro(1011.1, 1000), false, '90 Hz: nunca se salta');
assert.equal(saltarCuadro(0, 1000), false, 'redraw() forzado (ts 0): nunca se salta');

// Simulación de 1 s a 144 Hz sobre un mapa falso.
let dibujados = 0; let pedidos = 0;
const mapa = { _render() { dibujados++; return this; }, triggerRepaint() { pedidos++; } };
toparCuadros(mapa);
for (let i = 1; i <= 144; i++) mapa._render(i * (1000 / 144));
assert(dibujados >= 70 && dibujados <= 73, `144 Hz → ~72 cuadros, salieron ${dibujados}`);
assert.equal(pedidos, 144 - dibujados, 'cada salto pide el refresco siguiente');
mapa._render(0);
assert.equal(dibujados >= 71, true, 'el redraw forzado se dibuja');
console.log(`tope_cuadros OK (144 Hz → ${dibujados - 1} cuadros)`);
