// Riego en 3D (utils/riegoLineas.js, utils/riegoCapa3d.js): qué línea va con qué estilo, y que el
// orden de capas deja el riego 3D DESPUÉS de árboles y cultivos (necesita su
// profundidad) y debajo de la malla y los iconos.
import { lineasDeRiego, ESTILOS_RIEGO } from '../riegoLineas.js';
import { ordenDeseado } from '../ordenCapas.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const L = (coords, props = {}) => ({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: coords } });
const emisores = { type: 'FeatureCollection', features: [
    L([[0, 0], [1, 0]]), L([[0, 1], [1, 1]]),
    { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [0.5, 0.5] } },
] };
const equipo = { type: 'FeatureCollection', features: [
    L([[0, 0], [0, 2], [1, 2]], { tipo: 'tuberia' }),
    L([[2, 0], [2, 1]], { tipo: 'tuberia', origen_punto: 'supuesto' }),
    L([[3, 0], [3, 1]], { tipo: 'cable_cc' }), L([[4, 0], [4, 1]], { tipo: 'cable_bomba' }),
    { type: 'Feature', properties: { tipo: 'zona' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
    L([[5, 0]], { tipo: 'tuberia' }),
    { type: 'Feature', properties: { tipo: 'manguera_red' }, geometry: { type: 'MultiLineString', coordinates: [[[6, 0], [6, 1]], [[7, 0], [7, 1]]] } },
] };
const r = lineasDeRiego(emisores, equipo);
assert(r.cinta.length === 2, `2 cintas (${r.cinta.length})`);
assert(r.tuberia.length === 1 && r.tuberia[0].length === 3, 'tubería definida con su codo');
assert(r.tuberiaSupuesta.length === 1, 'tubería supuesta aparte (discontinua)');
assert(r.cable.length === 2, 'dos cables');
assert(r.manguera.length === 2 && ESTILOS_RIEGO.manguera.ancho < ESTILOS_RIEGO.tuberia.ancho, 'la manguera entre mecates, aparte y más delgada que la tubería');
assert(ESTILOS_RIEGO.tuberiaSupuesta.guion[1] > 0 && ESTILOS_RIEGO.cable.guion[1] > 0 && ESTILOS_RIEGO.tuberia.guion[1] === 0, 'discontinuo solo en supuesta y cables');
assert(JSON.stringify(lineasDeRiego(null, undefined)) === JSON.stringify({ cinta: [], tuberia: [], tuberiaSupuesta: [], manguera: [], cable: [] }), 'sin datos');

const d = ordenDeseado(['fondo', 'riego-3d', 'riego-equipo', 'arboles-3d', 'trazado-3d', 'cultivos-3d', 'celdas-relleno']);
const pos = (id) => d.indexOf(id);
assert(pos('arboles-3d') < pos('riego-3d') && pos('cultivos-3d') < pos('riego-3d'), 'riego 3D después de árboles y cultivos');
assert(pos('riego-3d') < pos('trazado-3d') && pos('riego-3d') < pos('riego-equipo'), 'riego 3D debajo de malla e iconos');
console.log('riego_capa OK');
