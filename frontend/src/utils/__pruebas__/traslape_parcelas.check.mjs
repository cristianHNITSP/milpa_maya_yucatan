// El traslape en vivo del trazo: encimarse sí se detecta, compartir orilla no.
import assert from 'node:assert/strict';
import { parcelaEncimada } from '../traslapeParcelas.js';

const D = 0.0002;
const LNG = -89.6, LAT = 20.97;
const cuadro = (x0, y0 = 0, n = 2) => [[LNG + x0 * D, LAT + y0 * D], [LNG + (x0 + n) * D, LAT + y0 * D],
    [LNG + (x0 + n) * D, LAT + (y0 + 1) * D], [LNG + x0 * D, LAT + (y0 + 1) * D]];
const guardadas = [{ id: 'PRC-7', nombre: 'la de antes', vertices: cuadro(0) }];

assert.equal(parcelaEncimada(cuadro(1), guardadas)?.nombre, 'la de antes', 'FALLÓ: encimada a medias');
assert.equal(parcelaEncimada(cuadro(0), guardadas)?.nombre, 'la de antes', 'FALLÓ: idéntica');
assert.equal(parcelaEncimada(cuadro(0.5, 0.1, 0.5), guardadas)?.nombre, 'la de antes', 'FALLÓ: una dentro de otra');
assert.equal(parcelaEncimada(cuadro(2), guardadas), null, 'FALLÓ: vecina por la orilla no se encima');
assert.equal(parcelaEncimada(cuadro(5), guardadas), null, 'FALLÓ: lejos no se encima');
assert.equal(parcelaEncimada(cuadro(1), guardadas, 7), null, 'FALLÓ: la que se edita no cuenta');
console.log('traslape_parcelas OK');
