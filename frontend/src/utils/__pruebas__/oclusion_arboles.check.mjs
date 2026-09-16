// Que un icono detrás de una copa se sepa tapado, y uno delante no.
//
// Es la parte que MapLibre no puede resolver sola: dibuja las capas `symbol`
// sin prueba de profundidad, así que un aspersor se pinta encima del árbol
// que tiene delante pase lo que pase (comprobado con capturas del arnés a
// cámara rasante). Aquí se comprueba la geometría que lo suple.
import { strict as assert } from 'node:assert';
import { tapadosPorCopas, copasDePuntos } from '../oclusionArboles.js';

// Un árbol de 10 m de alto y 4 m de radio en el origen. Su copa queda
// centrada a 7.2 m de altura.
const copas = copasDePuntos(
    [{ lng: 0, lat: 0, radio: 4, alto: 10 }],
    () => [0, 0],
);

// Cámara a 60 m al sur (Z+) y 30 m de altura, mirando al norte.
const ojo = { x: 0, y: 30, z: 60 };

// El punto simétrico del ojo respecto al centro de la copa está, por
// construcción, justo en el rayo y al doble de distancia: tapado.
const enLaLinea = { x: -ojo.x, y: 2 * 7.2 - ojo.y, z: -ojo.z };
assert.deepEqual(tapadosPorCopas(ojo, [enLaLinea], copas), [true],
    'un punto alineado con la copa y más lejos que ella queda tapado');

// El mismo punto, pero con el árbol DETRÁS de él (t > 1): no lo tapa nada.
const ojoCerca = { x: 0, y: 7.2, z: -1 };
assert.deepEqual(tapadosPorCopas(ojoCerca, [{ x: 0, y: 7.2, z: -60 }], copas), [false],
    'una copa que queda a espaldas del punto no lo tapa');

// A un lado, fuera del radio de la copa: se ve.
assert.deepEqual(tapadosPorCopas(ojo, [{ x: 40, y: 0, z: -60 }], copas), [false],
    'un punto fuera de la sombra de la copa se ve');

// Justo al borde: dentro del radio encogido, tapado; fuera, no.
const alBorde = (desvio) => ({ x: (0 - ojo.x) * 2 + desvio, y: 2 * 7.2 - ojo.y, z: -60 });
assert.deepEqual(tapadosPorCopas(ojo, [alBorde(1)], copas), [true], 'a 1 m del eje, dentro de la copa');
assert.deepEqual(tapadosPorCopas(ojo, [alBorde(30)], copas), [false], 'a 30 m del eje, fuera');

// Sin árboles no se tapa nada, y no revienta.
assert.deepEqual(tapadosPorCopas(ojo, [{ x: 0, y: 0, z: 0 }], { n: 0 }), [false]);
assert.deepEqual(tapadosPorCopas(ojo, [], copas), []);
assert.deepEqual(tapadosPorCopas(ojo, [{ x: 0, y: 0, z: 0 }], null), [false]);

// Un árbol sin copa (radio 0) no tapa: es lo que pasa con los que están
// aplastados dentro de la parcela (utils/arbolesCapa3d.js::aplastarDentroDe).
const sinCopa = copasDePuntos([{ radio: 0, alto: 10 }], () => [0, 0]);
assert.deepEqual(tapadosPorCopas(ojo, [{ x: 0, y: 0, z: -60 }], sinCopa), [false],
    'un árbol aplastado (radio 0) no tapa nada');

// El ojo justo encima del punto: no revienta ni se cuelga.
assert.deepEqual(tapadosPorCopas({ x: 5, y: 5, z: 5 }, [{ x: 5, y: 5, z: 5 }], copas), [false]);

console.log('oclusion_arboles: OK — lo que está detrás de una copa se sabe tapado');
