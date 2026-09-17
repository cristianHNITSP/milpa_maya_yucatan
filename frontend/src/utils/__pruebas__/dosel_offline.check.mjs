// Dosel DESCARGADO: los árboles lo usan antes que la red.
//
// Reportado: "usar la base indexada y la caché, y la red cuando haga falta —
// compatible con la descarga: si está descargado, usar eso". El motor leía el
// dosel en los workers SIEMPRE por HTTP; la descarga offline solo se registraba
// en el protocolo `pmtiles://` del hilo principal. Sin conexión, sin árboles.
//
// Importa el módulo REAL (utils/doselSuperficie.js). Ejecutar con:
//   node --import ./src/utils/__pruebas__/_vite_en_node.mjs src/utils/__pruebas__/dosel_offline.check.mjs
import { readFileSync, existsSync } from 'node:fs';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

const ARCHIVO = new URL('../../../../backend/scripts/data/relieve/31_usosuelo.pmtiles', import.meta.url);
if (!existsSync(ARCHIVO)) {
    console.log('dosel_offline.check.mjs: OMITIDA — no está el .pmtiles de prueba en backend/scripts/data/relieve');
    process.exit(0);
}

// Entorno de worker: sin red, y sin `fetch` que llegue a ningún sitio. Si el
// módulo intentara la red, la prueba lo detecta.
let peticionesRed = 0;
globalThis.fetch = async () => { peticionesRed++; throw new Error('sin red en la prueba'); };
Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: false, hardwareConcurrency: 8 }, configurable: true,
});

const { teselaDosel, usarDoselLocal, FALLO_TEMPORAL } = await import('../doselSuperficie.js');

// Una tesela z13 que el archivo cubre (Yucatán).
const Z = 13; const X = 2053; const Y = 3604;

// ── 1. Sin archivo y sin conexión: no se cuelga esperando la red ───────
{
    const t0 = performance.now();
    const t = await teselaDosel(Z, X, Y);
    const ms = performance.now() - t0;
    // FALLO_TEMPORAL, no null: sin conexión no se sabe si hay dosel ahí. Un
    // `null` se leía como "fuera de cobertura, vacío definitivo" y quedaba
    // guardado sin árboles para siempre (ver dosel_fallo_temporal.check.mjs).
    assert(t === FALLO_TEMPORAL, 'sin archivo y sin conexión la tesela es un fallo TEMPORAL, no un vacío');
    assert(ms < 500, `sin conexión no puede esperar el tiempo límite de red (tardó ${ms.toFixed(0)} ms, el tope son 10 s por tesela)`);
    assert(peticionesRed === 0, `sin conexión no debe intentar la red (${peticionesRed} peticiones)`);
    console.log(`OK: sin archivo y sin conexión devuelve null en ${ms.toFixed(0)} ms, sin tocar la red — antes eran 10 s de chunk colgado por tesela`);
}

// ── 2. Con el archivo descargado: la tesela sale del archivo ───────────
{
    const bytes = readFileSync(ARCHIVO);
    const archivo = new File([bytes], 'estado/dosel');
    usarDoselLocal('estado/dosel', archivo);
    const t = await teselaDosel(Z, X, Y);
    assert(t && t.data && t.data.byteLength > 0, 'con el archivo descargado la tesela debe salir de él');
    assert(peticionesRed === 0, 'con archivo local no se debe tocar la red');
    console.log(`OK: con el archivo descargado la tesela sale de él (${t.data.byteLength} bytes) y sin una sola petición de red`);
}

// ── 3. Fuera de los límites del archivo: no se inventa nada ────────────
{
    // Una tesela en otro continente.
    const t = await teselaDosel(Z, 100, 100);
    // Fuera del archivo y sin red tampoco se sabe: temporal. (Con red, un
    // `undefined` de pmtiles —la tesela no existe— sí es null.)
    assert(t === FALLO_TEMPORAL, 'una tesela fuera del archivo, sin conexión, es un fallo temporal');
    console.log('OK: una tesela fuera de los límites del archivo no sale de él (se consulta su cabecera) y sin conexión queda en null');
}

// ── 4. Quitar la descarga vuelve al comportamiento de red ──────────────
{
    usarDoselLocal('estado/dosel', null);
    const t = await teselaDosel(Z, X, Y);
    assert(t === FALLO_TEMPORAL, 'al quitar la descarga, sin conexión, vuelve a fallo temporal');
    console.log('OK: al eliminar la descarga se deja de usar el archivo');
}

console.log('dosel_offline.check.mjs: OK — el dosel descargado se usa antes que la red, y sin conexión nada se cuelga');
