// Rejilla alineada a los lados de la parcela (el "ajuste automático"): ningún
// micromecate de borde por FUERA del contorno. Reportado: con el ajuste
// automático salía una escalera de cuadritos de 2.5 m pegada por fuera de
// cada lado — sus esquinas caían justo sobre el contorno y contaban como
// "tierra de la parcela".
import assert from 'node:assert/strict';
import { celdasMecate, microceldasBorde } from '../rejillaMecates.js';
import { anguloDominante, metrosPorGradoLat, metrosPorGradoLng } from '../mecates.js';
import { pointInRing } from '../geo.js';

// Rectángulo de 40 × 60 m girado 30°, en Yucatán.
const lat0 = 21.2;
const lng0 = -89.6;
const giro = (30 * Math.PI) / 180;
const enMundo = (x, y) => {
    const xr = x * Math.cos(giro) - y * Math.sin(giro);
    const yr = x * Math.sin(giro) + y * Math.cos(giro);
    return [lng0 + xr / metrosPorGradoLng(lat0), lat0 + yr / metrosPorGradoLat(lat0)];
};
const vertices = [enMundo(0, 0), enMundo(40, 0), enMundo(40, 60), enMundo(0, 60)];
const angulo = anguloDominante(vertices);

const completas = celdasMecate(vertices, vertices[0], angulo);
const claves = new Set(completas.map((c) => c.clave));
const micro = microceldasBorde(vertices, vertices[0], claves, angulo);
const fuera = micro.filter((m) => !pointInRing(m.centro[0], m.centro[1], vertices));
assert.equal(completas.length, 6, `40 × 60 m alineado son 6 mecates, salieron ${completas.length}`);
assert.equal(fuera.length, 0, `${fuera.length} micromecates por fuera del contorno (de ${micro.length})`);
assert.equal(micro.length, 0, `alineado exacto no deja borde que rellenar, salieron ${micro.length}`);

// Y una parcela que de verdad tiene borde (rejilla sin alinear) sigue
// recibiendo sus micromecates.
const sinAlinear = microceldasBorde(vertices, vertices[0], new Set(celdasMecate(vertices, vertices[0], 0).map((c) => c.clave)), 0);
assert.ok(sinAlinear.length > 0, 'sin alinear sí hay borde que rellenar');

console.log(`rejilla_borde_alineada: ok (${completas.length} mecates, 0 fuera; sin alinear ${sinAlinear.length} micromecates)`);
