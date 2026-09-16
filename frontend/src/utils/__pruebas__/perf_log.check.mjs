// Formato y agregación de los logs de diagnóstico (utils/perfLog.js): bytes
// legibles y exactos, contadores `X bytes` fundidos con su hermano, el resumen
// de un worker fundido en el del hilo principal, y el peso de una caché de
// promesas.
import {
    formatoBytes, formatearContadores, perfEvento, exportarAcumulado, fundirAcumulado,
    anotarBytes, medirCache, configurarPerf,
} from '../perfLog.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

assert(formatoBytes(812) === '812 B', formatoBytes(812));
assert(formatoBytes(1536) === '1.5 KB', formatoBytes(1536));
assert(formatoBytes(12.5 * 1048576) === '12.50 MB', formatoBytes(12.5 * 1048576));
assert(formatoBytes(1.2 * 1073741824) === '1.20 GB', formatoBytes(1.2 * 1073741824));

const c = new Map([['red', 12], ['red bytes', 2048], ['leídos bytes', 1048576], ['caché HTTP', 3]]);
assert(formatearContadores(c) === 'red 12 · 2.0 KB, leídos 1.00 MB, caché HTTP 3', formatearContadores(c));

// Un "worker": acumula, exporta (y se vacía); el principal lo funde con prefijo.
configurarPerf(1);
perfEvento('red', 10, { 'a.pmtiles': true, 'a.pmtiles bytes': 1000 });
perfEvento('red', 30, { 'a.pmtiles': true, 'a.pmtiles bytes': 500 });
const datos = exportarAcumulado();
assert(exportarAcumulado() === null, 'exportar vacía el acumulado');
fundirAcumulado(datos);
fundirAcumulado(datos);
const [[cat, n, ms, maxMs, cont]] = exportarAcumulado();
assert(cat === 'w·red' && n === 4 && ms.length === 4 && maxMs === 30, `fundido ${cat} ${n} ${maxMs}`);
assert(new Map(cont).get('a.pmtiles bytes') === 3000, 'suma los bytes de las dos entregas');

// Caché de promesas: los bytes aparecen al resolverse.
const mapa = new Map([['x', anotarBytes(Promise.resolve({ alturas: new Float32Array(256), ancho: 16 }))]]);
await new Promise((r) => { setTimeout(r, 0); });
assert(medirCache(mapa, 24) === '1/24 · 1.0 KB', medirCache(mapa, 24));

console.log('perf_log OK');

// Tope de contadores: los más pesados primero, el resto en `otros`.
{
    const red = new Map([['a', 1], ['a bytes', 10], ['b', 2], ['b bytes', 500], ['c', 3], ['c bytes', 40], ['caché HTTP', 4]]);
    const t = formatearContadores(red, 2);
    assert(t === 'b 2 · 500 B, c 3 · 40 B, caché HTTP 4, otros 1 · 10 B', t);
    // Sin bytes (tiempos por capa): ordena por valor y `otros` no inventa bytes.
    const capas = new Map([['a', 1.25], ['b', 30], ['c', 7], ['d', 2]]);
    const tc = formatearContadores(capas, 2);
    assert(tc === 'b 30, c 7, otros 3.3', tc);
}
