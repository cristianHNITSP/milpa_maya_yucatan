// Prueba de mesa de `goterosAlineados` (utils/goterosAlineados.js).
//
//   node --import ./src/utils/__pruebas__/_vite_en_node.mjs \
//        src/utils/__pruebas__/goteros_alineados.check.mjs
//
// Lo que fija es EL BUG: que las marcas de cintas vecinas caigan en la
// misma fila perpendicular, en vez de escalonadas (que es lo que se veía
// como "los goteros en diagonal").
import assert from 'node:assert/strict';
import { goterosAlineados, SEPARACION_GOTEROS_M, PASO_MIN_M } from '../goterosAlineados';

const M_LAT = 111320;
const LAT = 20.97;
const M_LNG = M_LAT * Math.cos((LAT * Math.PI) / 180);
const dLng = (m) => m / M_LNG;
const dLat = (m) => m / M_LAT;

/** Una cinta horizontal (este–oeste) de `largoM` metros, que arranca a
 *  `x0M` metros del origen y va en la fila `yM`. */
const cinta = (x0M, yM, largoM, sector = 0) => ({
    type: 'Feature',
    properties: { tipo: 'cinta', sector, cultivo_id: 7, cultivo: 'Maíz' },
    geometry: {
        type: 'LineString',
        coordinates: [
            [-89.6 + dLng(x0M), LAT + dLat(yM)],
            [-89.6 + dLng(x0M + largoM), LAT + dLat(yM)],
        ],
    },
});
const fc = (...features) => ({ type: 'FeatureCollection', features });

// ── Sin cintas, nada ────────────────────────────────────────────────────
assert.deepEqual(goterosAlineados(null).features, []);
assert.deepEqual(goterosAlineados(fc()).features, []);
// Un aspersor no es una cinta.
assert.deepEqual(goterosAlineados(fc({
    type: 'Feature', properties: { tipo: 'aspersor' },
    geometry: { type: 'Point', coordinates: [-89.6, LAT] },
})).features, []);

// ── EL BUG: cintas paralelas con arranques ESCALONADOS ──────────────────
//
// Es el caso real: el borde de la parcela por donde arrancan las cintas es
// oblicuo, así que cada una empieza un poco más adelante que la anterior.
// Con la fase por cinta, el gotero k de cada una quedaba corrido y la vista
// los unía en diagonal.
{
    const cintas = [];
    for (let i = 0; i < 10; i++) {
        // Cada cinta arranca 0.7 m más adelante (borde oblicuo) y 0.8 m más
        // al norte. 0.7 no es múltiplo del paso a propósito.
        cintas.push(cinta(i * 0.7, i * 0.8, 40));
    }
    const { features, paso } = goterosAlineados(fc(...cintas));
    assert.ok(features.length > 100, `pocos goteros: ${features.length}`);

    // El avance de cada marca sobre la dirección de las cintas (aquí, la X
    // en metros) módulo el paso tiene que dar UN SOLO valor: eso es tener
    // una fase común. Cuál sea ese valor da igual —depende de dónde caiga
    // el origen de la rejilla—; lo que importa es que TODAS lo compartan,
    // porque es justo lo que no pasaba y lo que se veía como diagonales.
    const o = cintas[0].geometry.coordinates[0];
    const restos = new Set();
    for (const f of features) {
        const x = (f.geometry.coordinates[0] - o[0]) * M_LNG;
        const r = ((x % paso.metros) + paso.metros) % paso.metros;
        // Plegado: un residuo de 2.0999 m con paso 2.1 es un CERO que cayó
        // por el otro lado en coma flotante, no un desfase.
        restos.add(Math.round(Math.min(r, paso.metros - r) * 1000)); // a milímetros
    }
    assert.equal(restos.size, 1,
        `las marcas no comparten fase (${restos.size} desfases distintos): `
        + 'vuelven las diagonales');
    // Y el origen es la primera cinta, así que aquí ese desfase es 0. Lo
    // fija aparte porque un origen que salta entre trazados casi iguales
    // movería la rejilla entera (ver el desempate en goterosAlineados.js).
    assert.deepEqual([...restos], [0], 'el origen de la rejilla se movió');

    // Y dicho de la forma en que se ve: las columnas de X distintas que hay
    // son POCAS (una por fila de la rejilla), no una por cinta·gotero.
    const columnas = new Set(features.map(
        (f) => Math.round((f.geometry.coordinates[0] - o[0]) * M_LNG / paso.metros)));
    assert.ok(columnas.size < features.length / 5,
        `cada marca en su propia columna (${columnas.size} columnas para `
        + `${features.length} marcas): están escalonadas`);
}

// ── El paso es múltiplo entero de la separación real ────────────────────
{
    const { paso } = goterosAlineados(fc(cinta(0, 0, 40)));
    assert.ok(paso.goteros >= 1 && Number.isInteger(paso.goteros));
    assert.ok(Math.abs(paso.metros - paso.goteros * SEPARACION_GOTEROS_M) < 1e-9,
        'el paso tiene que caer sobre goteros que existen de verdad');
    assert.ok(paso.metros >= PASO_MIN_M, 'un paso por debajo del mínimo se ve como un borrón');
    // Y cada marca dice cuántos goteros representa: es lo que permite que
    // la cuenta siga cuadrando con el material.
    const { features } = goterosAlineados(fc(cinta(0, 0, 40)));
    assert.equal(features[0].properties.goteros, paso.goteros);
}

// ── Una separación distinta (la manguera que eligió el agricultor) ──────
{
    const { paso } = goterosAlineados(fc(cinta(0, 0, 40)), { separacionM: 0.5 });
    assert.ok(Math.abs(paso.metros - paso.goteros * 0.5) < 1e-9);
    assert.ok(paso.metros >= PASO_MIN_M);
}

// ── El techo de puntos se respeta, y sin romper la alineación ───────────
{
    // 200 cintas de 100 m = 20 km de cinta. A 2 m serían 10 000 marcas.
    const muchas = [];
    for (let i = 0; i < 200; i++) muchas.push(cinta(0, i * 0.8, 100));
    const { features, paso } = goterosAlineados(fc(...muchas), { maxPuntos: 1500 });
    assert.ok(features.length <= 1500 + 200,
        `se pasó del techo: ${features.length}`);
    assert.ok(paso.metros > PASO_MIN_M, 'el paso tenía que crecer para caber');
    assert.ok(Number.isInteger(paso.goteros),
        'al crecer el paso dejó de ser múltiplo de la separación real');
}

// ── Las propiedades del sector viajan: el color por turno se conserva ───
{
    const { features } = goterosAlineados(fc(cinta(0, 0, 20, 3)));
    assert.equal(features[0].properties.sector, 3);
    assert.equal(features[0].properties.cultivo, 'Maíz');
    assert.equal(features[0].properties.tipo, 'gotero');
}

// ── Una cinta con varios vértices (con vuelta) se recorre entera ────────
{
    const quebrada = {
        type: 'Feature', properties: { tipo: 'cinta', sector: 0 },
        geometry: {
            type: 'LineString',
            coordinates: [
                [-89.6, LAT],
                [-89.6 + dLng(20), LAT],
                [-89.6 + dLng(20), LAT + dLat(20)],
            ],
        },
    };
    const { features, paso } = goterosAlineados(fc(quebrada));
    // 40 m de recorrido / paso, con holgura de uno por los extremos.
    const esperados = Math.floor(40 / paso.metros);
    assert.ok(features.length >= esperados - 1 && features.length <= esperados + 1,
        `${features.length} marcas para 40 m a paso ${paso.metros}`);
}

// ── Geometría degenerada no revienta ────────────────────────────────────
{
    const punto = {
        type: 'Feature', properties: { tipo: 'cinta' },
        geometry: { type: 'LineString', coordinates: [[-89.6, LAT], [-89.6, LAT]] },
    };
    const r = goterosAlineados(fc(punto));
    assert.ok(Array.isArray(r.features), 'una cinta de largo cero no puede lanzar');
    // Y una cinta de un solo vértice no entra (no es una línea).
    assert.deepEqual(goterosAlineados(fc({
        type: 'Feature', properties: { tipo: 'cinta' },
        geometry: { type: 'LineString', coordinates: [[-89.6, LAT]] },
    })).features, []);
}

console.log('goteros_alineados: OK');
