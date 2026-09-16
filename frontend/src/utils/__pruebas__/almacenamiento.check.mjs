// Almacenamiento sin conexión: lo precargado caduca y se poda por USO real, y
// lo descargado sabe cuándo el servidor tiene una versión nueva.
import { planDePoda, CADUCIDAD_MS, claveCache } from '../arbolesCachePersistente.js';
import { versionCambio, etagDistinto } from '../versionDescarga.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const DIA = 24 * 3600 * 1000;
const ahora = Date.parse('2026-09-13T12:00:00Z');

assert(planDePoda(['x'], new Map(), ahora).borrar.includes('x'), 'una clave sin versión se borra');
const k = (x) => claveCache(16, x, 1, false, false, 512, 0);

{
    const claves = [k(1), k(2), k(3), 'v1|13/0,0|p|s|c64|b0'];
    const usos = new Map([
        [k(1), { t: ahora - 30 * DIA, b: 10 }], // caducada
        [k(2), { t: ahora - 2 * DIA, b: 10 }],
    ]);
    const { borrar, nuevosUsos } = planDePoda(claves, usos, ahora, 10);
    assert(borrar.includes('v1|13/0,0|p|s|c64|b0'), 'otra versión del algoritmo se tira');
    assert(borrar.includes(k(1)), `sin usarse en ${CADUCIDAD_MS / DIA} días se tira`);
    assert(!borrar.includes(k(2)), 'usada hace dos días se queda');
    assert(!borrar.includes(k(3)) && nuevosUsos.some(([c]) => c === k(3)), 'sin registro de uso: se le pone hoy, no se borra');
}
{
    // Sobre el tope se va lo MENOS usado, no la clave de orden más bajo: antes
    // `keys()` (orden lexicográfico de IndexedDB) tiraba siempre las primeras.
    const claves = [k(1), k(2), k(3), k(4)];
    const usos = new Map([[k(1), { t: ahora - 1 * DIA }], [k(2), { t: ahora - 9 * DIA }], [k(3), { t: ahora - 5 * DIA }], [k(4), { t: ahora }]]);
    const { borrar } = planDePoda(claves, usos, ahora, 2);
    assert(borrar.length === 2 && borrar.includes(k(2)) && borrar.includes(k(3)), `sobre el tope se tiran las menos usadas (${borrar})`);
}

// ── Versión nueva en el servidor ──────────────────────────────────────────
assert(versionCambio({ etag: '"a"' }, { etag: '"b"' }), 'ETag distinto → versión nueva');
assert(!versionCambio({ etag: '"a"' }, { etag: '"a"', modificado: 'Sun, 13 Sep 2026 12:00:00 GMT' }), 'mismo ETag → al día aunque cambie la fecha');
assert(versionCambio({ descargadoEn: '2026-09-01T00:00:00Z' }, { modificado: 'Sun, 13 Sep 2026 03:15:00 GMT' }),
    'descarga vieja sin ETag: archivo modificado después de descargarse → versión nueva');
assert(!versionCambio({ descargadoEn: '2026-09-13T10:00:00Z' }, { modificado: 'Sun, 13 Sep 2026 03:15:00 GMT' }),
    'modificado antes de descargarse → al día');
assert(!versionCambio({}, {}), 'sin validadores no se inventa una actualización');
assert(!versionCambio({ etag: '"6aa74c97-929842f"' }, { etag: 'W/"6aa74c97-929842f"' }), 'ETag débil de gzip del mismo archivo → al día');
assert(etagDistinto('W/"a"', '"b"') && !etagDistinto(null, '"b"'), 'débil distinto sí cambia; sin ETag no se decide');
console.log('almacenamiento: OK');
