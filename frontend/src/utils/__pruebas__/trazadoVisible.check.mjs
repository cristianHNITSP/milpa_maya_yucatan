// Prueba de mesa de `trazadoVisible` (utils/trazadoVisible.js). Se ejecuta
// con `node` a secas:
//
//     node src/utils/__pruebas__/trazadoVisible.check.mjs
//
// Aquí SÍ se importa el módulo real (no una réplica como en
// `asignarZonas.check.mjs`): `trazadoVisible.js` no importa nada, así que
// el resolutor de Node lo carga sin ayuda.
import { trazadoVisible } from '../trazadoVisible.js';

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

console.log(fallas === 0 ? '\nTodo OK (0 fallas)' : `\n${fallas} falla(s)`);
process.exit(fallas === 0 ? 0 : 1);
