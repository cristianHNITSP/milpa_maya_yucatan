import { strict as assert } from 'node:assert';
import { yHorizonte, delanteDeCamara, recortarAlHorizonte } from '../horizonte.js';

// Cámara inclinada 60°, centro a 700 px, lienzo de 800 de alto → horizonte a
// 400 − 700/tan60 = -4.1 px (justo por encima del borde). A 80° cae dentro.
const mapa = (pitch, d = 700) => ({ getPitch: () => pitch, transform: { cameraToCenterDistance: d }, getContainer: () => ({ clientHeight: 800 }) });
assert.equal(yHorizonte(mapa(0)), -Infinity, 'sin inclinación no hay horizonte');
assert(Math.abs(yHorizonte(mapa(60)) - (400 - 700 / Math.tan(Math.PI / 3))) < 1e-9);
const yh80 = yHorizonte(mapa(80));
assert(yh80 > 0 && yh80 < 400, `a 80° el horizonte está dentro del lienzo: ${yh80}`);

// Un punto reflejado por detrás de la cámara cae por encima del horizonte.
assert.equal(delanteDeCamara({ x: 100, y: yh80 - 50 }, yh80), false);
assert.equal(delanteDeCamara({ x: 100, y: yh80 + 50 }, yh80), true);
assert.equal(delanteDeCamara({ x: NaN, y: 10 }, yh80), false);

// Recorte: un tramo que sube y cruza el horizonte se corta EN él.
const tramos = recortarAlHorizonte([{ x: 0, y: 700 }, { x: 0, y: yh80 - 200 }], yh80, 0);
assert.equal(tramos.length, 1);
assert.deepEqual(tramos[0][0], { x: 0, y: 700 });
assert.equal(tramos[0][1].y, yh80, 'el corte está en el horizonte');
// Uno que vuelve a entrar da dos tramos.
const dos = recortarAlHorizonte([{ x: 0, y: 700 }, { x: 0, y: yh80 - 100 }, { x: 50, y: 600 }], yh80, 0);
assert.equal(dos.length, 2);
// Todo delante: intacto.
assert.deepEqual(recortarAlHorizonte([{ x: 0, y: 700 }, { x: 5, y: 650 }], yh80)[0].length, 2);
// Todo detrás: nada.
assert.deepEqual(recortarAlHorizonte([{ x: 0, y: 0 }, { x: 5, y: 1 }], yh80), []);
console.log('horizonte: OK — lo que queda detrás de la cámara no se dibuja');
