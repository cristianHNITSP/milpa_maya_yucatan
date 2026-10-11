// Prueba de mesa de `trazadoVisible` (utils/trazadoVisible.js). Se ejecuta
// con `node` a secas:
//
//     node src/utils/__pruebas__/trazadoVisible.check.mjs
//
// Aquí SÍ se importa el módulo real (no una réplica como en
// `asignarZonas.check.mjs`): `trazadoVisible.js` no importa nada, así que
// el resolutor de Node lo carga sin ayuda.
import { trazadoVisible, trazadoPrevioDe } from '../trazadoVisible.js';

let fallas = 0;
const ok = (cond, msg) => {
    if (cond) { console.log('OK   ', msg); }
    else { console.log('FALLA', msg); fallas++; }
};

// Los cuatro candidatos, como etiquetas para poder decir cuál ganó.
const T = { crudo: 'CRUDO', porZonas: 'POR_ZONAS', guardado: 'GUARDADO', previo: 'PREVIO' };
const caso = (extra) => trazadoVisible({ ...T, ...extra });

// ── 1. Sin calcular: la PREVIA, siempre ────────────────────────────────
// El bug reportado: con dos zonas salían paneles y controlador antes de
// haber calculado nada, porque el desglose por zona ganaba la cadena.
ok(caso({ variasZonas: true, faltaCalcular: true }) === 'PREVIO',
    'dos zonas sin calcular: la previa, no el desglose por zona');
ok(caso({ variasZonas: false, faltaCalcular: true }) === 'PREVIO',
    'una zona sin calcular: la previa');
// Y si no hay ni previa (parcela sin pozo marcado), nada — no un trazado
// de otro momento.
ok(trazadoVisible({ ...T, variasZonas: true, faltaCalcular: true, previo: null }) === null,
    'sin calcular y sin pozo marcado: nada, no un trazado viejo');

// ── 2. Varias zonas: nunca un trazado de PARCELA ───────────────────────
// `crudo` y `guardado` son de un solo sistema; con dos pozos enseñarían el
// arreglo de la zona 1 como si fuera el de todas.
ok(caso({ variasZonas: true, faltaCalcular: false }) === 'POR_ZONAS',
    'dos zonas calculadas: el desglose por zona manda');
ok(trazadoVisible({ ...T, variasZonas: true, faltaCalcular: false, porZonas: null }) === 'PREVIO',
    'dos zonas y el desglose no llegó: la previa, NO el trazado de parcela');

// ── 3. Una zona: la cadena de siempre, sin cambios ─────────────────────
ok(caso({ variasZonas: false, faltaCalcular: false }) === 'CRUDO',
    'una zona con cálculo fresco: el fresco');
ok(trazadoVisible({ ...T, variasZonas: false, faltaCalcular: false, crudo: null }) === 'GUARDADO',
    'una zona sin cálculo fresco: el guardado');
ok(trazadoVisible({
    ...T, variasZonas: false, faltaCalcular: false, crudo: null, guardado: null,
}) === 'PREVIO', 'una zona con propuesta pero sin trazado guardado: la previa');

// ── 4. La previa separa tubería y manguera ──────────────────────────────
{
    const red = {
        tramos: [[[0, 0], [0, 1]], [[0, 1], [1, 1]], [[1, 1], [1, 2]]],
        ramales: [{ bloque: null, longitud_m: 10 }, { bloque: 1, longitud_m: 20, manguera: true },
                  { bloque: 2, longitud_m: 5 }],
        longitud_m: 35,
    };
    const rasgos = trazadoPrevioDe([0, 0], red, []).equipo.features;
    const de = (t) => rasgos.filter((f) => f.properties.tipo === t);
    ok(de('tuberia')[0].geometry.coordinates.length === 2 && de('tuberia')[0].properties.longitud_m === 15,
        'la tubería: lo que NO es manguera (15 m)');
    ok(de('manguera_red')[0].properties.longitud_m === 20, 'la manguera aparte (20 m)');
    ok(de('tuberia_ramal').map((f) => f.properties.etiqueta).join('|') === 'Tubería desde el pozo|Manguera|Tubería al bloque 2',
        'rótulos: qué ES cada tramo');
    const vieja = trazadoPrevioDe([0, 0], { ...red, ramales: red.ramales.map(({ manguera, ...r }) => r) }, []).equipo.features;
    ok(!vieja.some((f) => f.properties.tipo === 'manguera_red'), 'red sin marca (vieja): toda tubería');
}

console.log(fallas === 0 ? '\nTodo OK (0 fallas)' : `\n${fallas} falla(s)`);
process.exit(fallas === 0 ? 0 : 1);
