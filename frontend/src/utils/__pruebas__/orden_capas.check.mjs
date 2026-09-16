// Orden de capas de la app sobre el estilo (utils/ordenCapas.js): los árboles
// no pueden quedar encima del equipo de riego ni de los rótulos, y lo del
// suelo no puede quedar encima de los árboles.
import { ordenDeseado, rangoCapa } from '../ordenCapas.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

// El orden medido en el detalle de una parcela antes del arreglo.
const medido = ['fondo', 'ciudad3d-edificios', 'celdas-relleno', 'celdas-borde', 'riego-emisores',
    'riego-tuberia', 'riego-equipo', 'arboles-3d', 'ciudad3d-puentes-3d', 'ciudad3d-poi-iconos', 'trazado-3d'];
const d = ordenDeseado(medido);
assert(d, 'el orden medido está mal y hay que acomodarlo');
const pos = (id) => d.indexOf(id);
assert(pos('celdas-relleno') < pos('arboles-3d'), 'mecates debajo de los árboles');
assert(pos('riego-tuberia') < pos('arboles-3d'), 'tubería en el suelo debajo de los árboles');
assert(pos('arboles-3d') < pos('trazado-3d'), 'malla encima de los árboles');
assert(pos('trazado-3d') < pos('riego-equipo') && pos('trazado-3d') < pos('riego-emisores'), 'equipo y emisores encima de la malla');
assert(pos('celdas-relleno') < pos('celdas-borde'), 'estable dentro del mismo rango');
assert(!d.includes('fondo') && rangoCapa('ciudad3d-edificios') === 0, 'el estilo base no se mueve');

// Ya acomodado: no hay nada que mover.
assert(ordenDeseado(['fondo', ...d]) === null, 'orden correcto → null');
console.log('orden_capas OK');
