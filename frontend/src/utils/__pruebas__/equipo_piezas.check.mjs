// Las piezas del riego, con la medida REAL que manda el backend.
import { strict as assert } from 'node:assert';
import { piezasDelTrazado, medidaDe, DIM_RESPALDO } from '../equipoPiezas.js';

const P = (tipo, xy, extra = {}) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: xy },
    properties: { tipo, ...extra },
});

const equipo = { features: [
    P('bomba', [-89.6, 21.0], { dim_m: [1.2, 1.2, 1.1] }),
    P('controlador', [-89.5999, 21.0001], { dim_m: [0.45, 0.25, 0.55] }),
    P('panel', [-89.5998, 21.0002], { dim_m: [2.278, 1.134, 0.04] }),
    P('panel', [-89.5997, 21.0002], { dim_m: [2.278, 1.134, 0.04] }),
    P('estructura', [-89.5998, 21.0002], { dim_m: [2.288, 2.278, 1.0], paneles_en_fila: 2 }),
    { type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { tipo: 'cable_cc' } },
    P('tuberia_ramal', [-89.6, 21.0]),
] };
const emisores = { features: [
    P('aspersor', [-89.601, 21.001], { radio_mojado_m: 9.164, marco_m: 12.96, sector: 1 }),
    P('aspersor', [-89.602, 21.001], { radio_mojado_m: 9.164, sector: 2 }),
    { type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { tipo: 'cinta' } },
] };

// ── 1. Solo lo que se dibuja en 3D ──────────────────────────────────────
const piezas = piezasDelTrazado(equipo, emisores);
const tipos = piezas.map((p) => p.tipo);
assert.deepEqual(tipos, ['bomba', 'controlador', 'estructura', 'aspersor', 'aspersor'],
    `los cables, la tubería, los rótulos y los PANELES sueltos no entran: ${tipos}`);

// El panel suelto no sale: cada fila se dibuja entera en su estructura, igual
// que hacen los sprites (doce módulos encima de sus rieles eran la maraña).
assert.equal(tipos.filter((t) => t === 'panel').length, 0);
assert.equal(piezas[2].n, 2, 'la estructura sabe cuántos módulos lleva');

// ── 2. La medida viene del backend ──────────────────────────────────────
assert.deepEqual(piezas[0].dim, [1.2, 1.2, 1.1]);
assert.deepEqual(piezas[2].dim, [2.288, 2.278, 1.0]);
assert.equal(piezas[3].radio, 9.164, 'el aspersor moja lo que dice el cálculo');

// ── 3. Y si un trazado viejo no la trae, hay respaldo ───────────────────
assert.deepEqual(medidaDe({ tipo: 'bomba' }), DIM_RESPALDO.bomba);
assert.deepEqual(medidaDe({ tipo: 'panel', dim_m: [0, 0, 0] }), DIM_RESPALDO.panel,
    'una medida absurda (ceros) no se usa: vale más el respaldo');
assert.deepEqual(medidaDe({ tipo: 'panel', dim_m: [2, 1] }), DIM_RESPALDO.panel, 'ni una incompleta');
assert.deepEqual(medidaDe({ tipo: 'loquesea' }), [1, 1, 1], 'un tipo desconocido no revienta');
const sinRadio = piezasDelTrazado({ features: [] }, { features: [P('aspersor', [0, 0])] });
assert.equal(sinRadio[0].radio, null, 'sin radio del backend, null — no un número inventado');

// ── 4. Nada de entrada, nada de salida ──────────────────────────────────
assert.deepEqual(piezasDelTrazado(null, null), []);

console.log('equipo_piezas: OK — cada pieza con su medida real, y respaldo para los trazados viejos');
