// Selección de parcela (utils/seleccionMapa.js): hectáreas y esquinas en el
// SUELO (metros), que es lo que la hace moverse con el mapa sin recalcular.
import { hectareasDe, marcoDe, esquinasEn } from '../seleccionMapa.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const lat = 21; const kx = 111320 * Math.cos(lat * Math.PI / 180);
const cuadro = [[0, 0], [100, 0], [100, 50], [0, 50]].map(([x, y]) => [-89 + x / kx, lat + y / 111320]);
assert(Math.abs(hectareasDe(cuadro) - 0.5) < 0.005, `100×50 m = 0.5 ha (${hectareasDe(cuadro)})`);
const m = marcoDe(cuadro);
assert(Math.abs(m.caja[2] - m.caja[0] - 100) < 0.5, 'caja de 100 m de ancho');
const esq = esquinasEn(m, 5);
assert(esq.length === 4 && esq.every((l) => l.length === 3), 'cuatro escuadras de tres vértices');
console.log('seleccion_mapa OK');
