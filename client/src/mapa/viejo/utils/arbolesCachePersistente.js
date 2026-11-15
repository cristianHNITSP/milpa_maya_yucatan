// Caché PERSISTENTE de chunks de árboles (IndexedDB).
//
// ── Qué problema resuelve ───────────────────────────────────────────────
//
// Toda la caché del motor vive en memoria y muere al recargar la página.
// Volver a una zona ya visitada tras un reload vuelve a pagar red + decode +
// bucle de candidatos: 200-1100 ms por chunk, medido en los logs del
// usuario. Pedido textual: "no estar sobrepidiendo lo que ya se renderizó".
//
// ── Qué NO se cachea aquí, y por qué ────────────────────────────────────
//
//   · La RED ya está resuelta: nginx manda `Cache-Control` y `ETag` para los
//     `.pmtiles` (nginx.conf.template), así que el navegador revalida en vez
//     de re-descargar los mismos rangos.
//   · Redis no aporta nada: los `.pmtiles` son archivos estáticos servidos
//     por nginx; meter Redis delante sería más lento que el page cache del
//     sistema operativo.
//
// Lo que sí falta es persistir el resultado CARO y DETERMINISTA: los puntos
// ya elegidos de cada chunk. Dado `(z, x, y, estado, terreno, máscara)` el
// resultado es siempre el mismo.
//
// ── Por qué columnas de typed arrays y no JSON ──────────────────────────
//
// IndexedDB mueve typed arrays por structured clone sin serializar. Miles de
// objetos `{lng, lat, radio, ...}` en JSON tardarían más en leerse que en
// recalcularse, y entonces la caché no serviría de nada.
//
// Reusa el molde que ya hay en el proyecto (`relieveOffline.js`,
// `miniaturasParcela.js`): `idb-keyval` con `createStore` y nombre propio.
import { get, delMany, keys, entries, setMany, createStore } from 'idb-keyval';
import { TOPE_CACHE_DISCO } from './capacidadDispositivo';
import { perfEvento } from './perfLog';

const almacen = createStore('simdes-arboles', 'chunks');
// Último uso y peso de cada entrada, en su PROPIA base (idb-keyval abre una
// base por almacén): son números, y leerlos para podar no obliga a traer del
// disco las columnas de miles de árboles.
const accesos = createStore('simdes-arboles-accesos', 'accesos');

// Lo precargado que nadie vuelve a mirar se va solo: un chunk sin usarse en
// tres semanas es de un sitio al que no se volvió, y su espacio le hace falta
// a las descargas (ver `asegurarEspacio` en utils/relieveOffline.js).
export const CADUCIDAD_MS = 21 * 24 * 3600 * 1000;

// ── La versión del ALGORITMO va en la clave ─────────────────────────────
//
// Sin esto, cambiar el muestreo deja entradas viejas envenenando el mapa
// para siempre — y en disco, así que ni recargar lo arregla. SUBIR ESTE
// NÚMERO al tocar cualquier cosa que cambie los puntos que produce el
// worker: el paso de muestreo, la fusión, los umbrales de altura o verdor,
// el filtro de máscara urbana.
// 7: se quitó el filtro de verdor sobre la foto de satélite (ver
// workers/arbolesChunkWorker.js). Ahora sobreviven candidatos que aquel
// filtro descartaba, así que las posiciones guardadas ya no valen.
// 8: el cupo dejó de salir de los píxeles de la tesela y sale de su
// SUPERFICIE REAL (árboles por hectárea, ver cupoDeChunk en
// utils/arbolesDatos.js), y el `paso` de muestreo se acotó a una rejilla
// mínima de 8x8 (PASO_MAXIMO_DIVISOR en workers/arbolesChunkWorker.js). Lo
// segundo cambia las POSICIONES de los chunks con cupo bajo, así que lo
// guardado con la versión anterior ya no coincide con lo que el algoritmo
// produce hoy — y un chunk mitad viejo mitad nuevo es exactamente el
// "muere y renace" que todo esto existe para evitar.
// 9: la máscara de calles y edificios salió del cálculo del chunk y se aplica
// al emitir (ver `sobreConstruido` en utils/arbolesDatos.js). Las entradas
// guardadas con máscara llevaban árboles ya descontados — y en las zonas que
// quedaban fuera del encuadre al calcular, sin descontar aunque la clave
// dijera lo contrario. Ese era el origen de los árboles sobre edificios que
// volvían de disco para siempre. Todo lo anterior a esta versión se tira.
// 10: el muestreo se reescribió (utils/arbolesMuestreo.js): celdas globales en
// vez de retícula por tesela, selección por rango global, especie y forma por
// individuo. Todas las posiciones cambian, y hay dos columnas nuevas.
// 11: las celdas del muestreo pasaron a ser de nivel FIJO (z21) en vez de
// depender del nivel del chunk, para que cambiar de nivel no mueva los árboles.
// Todas las posiciones cambian otra vez.
// 12: separación mínima entre troncos y copa acotada por el vecino más cercano
// (SEPARACION_MIN y FRACCION_VECINO en utils/arbolesMuestreo.js): cambia qué
// candidatos se eligen y el radio. Lo guardado con la 11 traía los árboles
// apilados.
// 13: especie según uso de suelo (manglar, ciénaga) y vegetación baja (zacate,
// henequén, arbustos, sibal) en chunks z16+. Los chunks guardados no traen
// nada de eso.
// 14: el dosel de los árboles es el CRUDO (sin realce ni ruido de facetas),
// umbral de árbol de 1.2 m en manglar, cupo propio de vegetación baja y 180
// árboles/ha: cambian alturas, especies y conteos.
// 15: sin vegetación baja en playa ni en suelo desnudo (usoSueloClases.js::
// marcarPlaya).
// 16: calles, edificios y puentes se descuentan DENTRO del chunk otra vez, pero
// leídos del PMTiles en el worker (utils/mascaraTeselas.js): ya no depende de
// qué teselas había cargado MapLibre, que era el motivo de la versión 9.
// 17: hasta la 16 un chunk cuyo dosel no llegó (red, tope) se guardaba como
// VACÍO definitivo. Las entradas viejas pueden ser de esas: se descartan.
// 18: cada árbol guarda su `rango` global, que decide quién gana al fundir los
// encimados en la costura entre chunks (utils/costurasArboles.js).
const VERSION = 19;

// Tope de entradas. Cada chunk son ~56 bytes por árbol (ver `aColumnas`), o
// sea ~22 KB con el cupo máximo de 400. 600 entradas ≈ 13 MB en disco, que
// es poco para lo que ahorra. El tope existe porque IndexedDB es PERSISTENTE:
// sin él crecería sin límite, a diferencia de las cachés en memoria que al
// menos mueren al cerrar la pestaña.
const TOPE_ENTRADAS = TOPE_CACHE_DISCO;

// La poda no corre en cada escritura: enumerar todas las claves cuesta, y
// pasarse del tope por unas pocas entradas no le hace daño a nadie.
const CADA_CUANTAS_ESCRITURAS_PODAR = 50;
let escriturasDesdePoda = 0;

// Accesos pendientes de escribir. La caducidad es de semanas, así que el
// registro no necesita precisión de segundos: se escribe al ocultar la página
// y como mucho cada dos minutos, nunca en medio de la navegación. Escribirlo
// cada 5 s metía transacciones de IndexedDB justo cuando llegan los chunks de
// un cambio de nivel, y eso movía cuál nivel alcanzaba a dibujarse primero:
// medido en el arnés, al alejar un nivel 88 árboles morían y renacían en < 4 s
// (con el registro apagado, 0). Ni se LEE nada al escribir: los pesos se
// recuerdan en memoria (al guardar un chunk y al podar).
const accesosPendientes = new Map(); // clave -> { t, b }
const pesosConocidos = new Map(); // clave -> bytes
const MS_ENTRE_ESCRITURAS_ACCESOS = 120_000;
let temporizadorAccesos = null;
function anotarAcceso(clave, bytes) {
    if (bytes) pesosConocidos.set(clave, bytes);
    accesosPendientes.set(clave, { t: Date.now(), b: pesosConocidos.get(clave) ?? 0 });
    if (temporizadorAccesos) return;
    temporizadorAccesos = setTimeout(escribirAccesos, MS_ENTRE_ESCRITURAS_ACCESOS);
}
if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') { escribirLote(); escribirAccesos(); }
    });
}

// ── Índice de lo que hay en disco, en memoria ───────────────────────────
//
// Cada chunk que no estaba en memoria preguntaba primero a IndexedDB, y casi
// siempre para oír "no está": medido con `[perf][resumen]`, `idb·leer
// ausentes` p50 237-780 ms y hasta 4.9 s navegando Mérida↔Progreso — espera
// pura ANTES de mandar el chunk al worker, porque las respuestas de IndexedDB
// hacen cola en el mismo hilo que está pintando el mapa. Las claves (≤ el tope
// de entradas) se leen UNA vez; un fallo se decide sin tocar el disco. Si otra
// pestaña escribió algo después, aquí cuenta como fallo: se recalcula, que es
// lo mismo que pasaba antes de tener caché.
let indice = null;
const indiceDisco = () => (indice ??= keys(almacen).then((k) => new Set(k)).catch(() => null));

// ── Escrituras en lote ──────────────────────────────────────────────────
//
// Una transacción por chunk: `idb·escribir` p50 525-854 ms con el mapa
// cargando, y cada una compite con las lecturas. Se juntan y van en un solo
// `setMany`. Mientras esperan, `leerChunk` las sirve desde aquí.
const escriturasPendientes = new Map(); // clave -> columnas
const MS_LOTE_ESCRITURA = 1500;
let temporizadorEscritura = null;

async function escribirLote() {
    clearTimeout(temporizadorEscritura);
    temporizadorEscritura = null;
    const lote = [...escriturasPendientes];
    escriturasPendientes.clear();
    if (!lote.length) return;
    const t0 = performance.now();
    try {
        await setMany(lote, almacen);
        const enDisco = await indiceDisco();
        let bytes = 0;
        for (const [clave, col] of lote) {
            enDisco?.add(clave);
            const b = pesoColumnas(col);
            bytes += b;
            anotarAcceso(clave, b);
        }
        perfEvento('idb·escribir', performance.now() - t0, { lotes: true, escritos: lote.length, 'escritos bytes': bytes });
        escriturasDesdePoda += lote.length;
        if (escriturasDesdePoda >= CADA_CUANTAS_ESCRITURAS_PODAR) {
            escriturasDesdePoda = 0;
            await podar();
        }
    } catch {
        perfEvento('idb·escribir', null, { errores: lote.length });
    }
}
async function escribirAccesos() {
    clearTimeout(temporizadorAccesos);
    temporizadorAccesos = null;
    const lote = [...accesosPendientes];
    accesosPendientes.clear();
    if (!lote.length) return;
    try {
        await setMany(lote, accesos);
    } catch { /* sin disco, sin registro de uso: la poda trata todo como recién usado */ }
}

// ── El CUPO va en la clave, y esto era un bug de verdad ─────────────────
//
// Estaba fuera. La clave de MEMORIA sí lo lleva (`...@${cupo}#...` en
// arbolesDatos.js::chunkCacheado) pero la de disco no, así que el disco
// PINCHABA cada tesela al primer cupo con el que le tocó calcularse:
//
//   · Primera visita con cupo 400 → se guardan 390 árboles.
//   · Segunda visita con cupo 90  → falla la memoria (`@90` ≠ `@400`) pero
//     ACIERTA el disco → devuelve los 390. Presupuesto reventado.
//   · Y al revés: una tesela vista por primera vez con cupo 45 se queda con
//     45 árboles para siempre, aunque después le toquen 400.
//
// Peor aún para lo que el usuario viene reportando: el conjunto de puntos
// que se dibuja para esa tesela salta entre "lo que hay en disco" y "lo que
// acaba de calcular el worker" según haya o no entrada en memoria. Posiciones
// distintas = identidades distintas (arbolesCapa3d.js::clavePunto) = todos
// los árboles del chunk mueren y renacen. Es la fuente que quedaba viva de
// los "chunks moribundos", y encaja con lo reportado al pie de la letra:
// "a pesar de ser el mismo chunk, el mínimo cambio lo desconoce".
//
// No se puede derivar un cupo chico recortando uno grande: el worker adapta
// el PASO de muestreo al cupo (`paso=4→8(adaptativo)` en los logs), así que
// con otro cupo la rejilla de candidatos es OTRA, no un subconjunto. La
// única respuesta correcta es una entrada por cupo — y como el cupo ya viene
// en cubetas (`CUPO_CUBETAS`, 6 valores), el coste está acotado a 6 entradas
// por tesela física, no a una por número.
// Sin `estado`: desde que el muestreo no depende de la banda
// (SEPARACION_MUESTREO_M en arbolesGeom.js), los tres estados producen
// exactamente los mismos puntos y no tiene sentido guardarlos por separado.
export function claveCache(z, x, y, hayTerreno, conMascara, cupo, cupoBaja = 0) {
    return `v${VERSION}|${z}/${x},${y}|${hayTerreno ? 't' : 'p'}|${conMascara ? 'm' : 's'}|c${cupo}|b${cupoBaja}`;
}

/**
 * Puntos → columnas. TODO en Float64, una sola regla.
 *
 * La primera versión mezclaba precisiones: `lng`/`lat` en Float64 (la
 * identidad de un árbol es `${lng.toFixed(6)},${lat.toFixed(6)}`, y en
 * Float32 se rompía el sexto decimal — medido, 373 de 400 árboles cambiaban
 * de identidad) y el resto en Float32, porque a metros y fracciones les
 * sobra.
 *
 * Se cambió a Float64 en todo por dos razones, en este orden:
 *
 *   1. El ahorro era irrelevante: 7.8 MB contra 12.8 MB con la caché LLENA
 *      (240 000 árboles). Cinco megas en disco, donde hay gigas.
 *   2. La mezcla era un campo minado. Quien añada un campo mañana va a
 *      copiar la línea de al lado, y la de al lado es Float32 — que es
 *      justo cómo `lng` habría acabado ahí. Un fallo de precisión guardado
 *      en disco es PERMANENTE: ni recargar lo arregla.
 *
 * `fundidos` se queda en Uint16 porque no es una medida, es un CONTEO de
 * árboles fundidos en una copa. Un entero en un array de enteros no tiene
 * pregunta de precisión que hacerse.
 */
function aColumnas(puntos) {
    const n = puntos.length;
    const col = {
        n,
        lng: new Float64Array(n),
        lat: new Float64Array(n),
        radio: new Float64Array(n),
        alto: new Float64Array(n),
        densidad: new Float64Array(n),
        suelo: new Float64Array(n),
        fundidos: new Uint16Array(n),
        // Índice de especie (ESPECIES en utils/arbolesMuestreo.js) y semilla
        // de forma por individuo. Sin estas dos columnas, un chunk servido de
        // disco perdía la especie y todos sus árboles caían en la misma.
        especie: new Uint8Array(n),
        forma: new Float32Array(n),
        // Prioridad global del muestreo (utils/costurasArboles.js). Sin ella,
        // un chunk servido de disco no podría decidir quién gana en la costura.
        rango: new Float32Array(n),
    };
    for (let i = 0; i < n; i++) {
        const p = puntos[i];
        col.lng[i] = p.lng;
        col.lat[i] = p.lat;
        col.radio[i] = p.radio;
        col.alto[i] = p.alto;
        col.densidad[i] = p.densidad ?? 0;
        col.suelo[i] = p.suelo ?? 0;
        col.fundidos[i] = p.fundidos ?? 1;
        col.especie[i] = p.especie ?? 0;
        col.forma[i] = p.forma ?? 0;
        col.rango[i] = p.rango ?? 2;
    }
    return col;
}

function aPuntos(col) {
    const salida = new Array(col.n);
    for (let i = 0; i < col.n; i++) {
        salida[i] = {
            lng: col.lng[i],
            lat: col.lat[i],
            radio: col.radio[i],
            alto: col.alto[i],
            densidad: col.densidad[i],
            suelo: col.suelo[i],
            fundidos: col.fundidos[i],
            especie: col.especie[i],
            forma: col.forma[i],
            rango: col.rango[i],
        };
    }
    return salida;
}

/** Los puntos de un chunk, o `null` si no está guardado. Nunca lanza: una
 *  caché que falla debe comportarse como una caché vacía, no tumbar el mapa
 *  (modo privado, cuota llena, IndexedDB bloqueado). */
// Traza (`idb·leer`): `leídos` con sus bytes, `ausentes` (no estaba), `inválidos`
// (estaba pero no pasó `validar`) y `errores` (IndexedDB falló).
export async function leerChunk(clave, limites) {
    const t0 = performance.now();
    const pendiente = escriturasPendientes.get(clave);
    if (pendiente) return aPuntos(pendiente);
    try {
        const enDisco = await indiceDisco();
        if (enDisco && !enDisco.has(clave)) {
            perfEvento('idb·leer', null, { 'ausentes (índice)': true });
            return null;
        }
        const col = await get(clave, almacen);
        if (!validar(col, limites)) {
            perfEvento('idb·leer', performance.now() - t0, col ? { inválidos: true } : { ausentes: true });
            return null;
        }
        anotarAcceso(clave);
        perfEvento('idb·leer', performance.now() - t0, { leídos: true, 'leídos bytes': pesoColumnas(col) });
        return aPuntos(col);
    } catch {
        perfEvento('idb·leer', performance.now() - t0, { errores: true });
        return null;
    }
}

// ── Validación de lo que sale del disco ─────────────────────────────────
//
// El disco es una FRONTERA DE CONFIANZA, no una variable local: lo que hay
// ahí lo escribió otra sesión, quizá otra versión del código, quizá una
// escritura que se quedó a medias al llenarse la cuota o al cerrarse la
// pestaña. Antes la única comprobación era `typeof col.n === 'number'`, y
// eso deja pasar lo peor:
//
//   · Si `n` no cuadra con el largo de las columnas, `col.lng[i]` es
//     `undefined` para los índices que sobran. Eso no revienta: produce
//     árboles con `lng: undefined`, cuya identidad
//     (arbolesCapa3d.js::clavePunto) es la cadena "undefined,undefined#M"
//     para TODOS — colisionan entre sí y la capa ve un solo árbol donde hay
//     cientos. Ahí empieza el "alucina" del que habla el reporte.
//   · Un NaN en `lng` da la identidad "NaN,NaN#M", con el mismo efecto.
//
// Y la comprobación fuerte, la que pidió el usuario: los puntos tienen que
// caer DENTRO de la tesela con la que están indexados. Si no caen, esa
// entrada no es de esta tesela —clave mal formada, colisión, resto de una
// versión anterior— y se descarta para recalcularla. Una entrada mala solo
// cuesta un recálculo; darla por buena contamina el mapa hasta que el
// usuario borre los datos del sitio.
const COLUMNAS = ['lng', 'lat', 'radio', 'alto', 'densidad', 'suelo', 'fundidos', 'especie', 'forma', 'rango'];

function validar(col, limites) {
    if (!col || !Number.isInteger(col.n) || col.n <= 0) return false;
    for (const c of COLUMNAS) {
        const v = col[c];
        // `ArrayBuffer.isView` cubre las dos precisiones sin atarse a una:
        // si mañana una columna cambia de tipo, esto sigue valiendo.
        if (!ArrayBuffer.isView(v) || v.length !== col.n) return false;
    }
    // Margen de una tesela: un árbol puede caer justo en el borde, y el
    // jitter del worker lo empuja un poco fuera. Lo que se descarta aquí es
    // una entrada que no tiene NADA que ver con esta tesela, no un pixel.
    const holguraLng = limites ? (limites.lngMax - limites.lngMin) : 0;
    const holguraLat = limites ? (limites.latMax - limites.latMin) : 0;
    for (let i = 0; i < col.n; i++) {
        const lng = col.lng[i];
        const lat = col.lat[i];
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return false;
        if (!Number.isFinite(col.radio[i]) || !Number.isFinite(col.alto[i])) return false;
        if (limites) {
            if (lng < limites.lngMin - holguraLng || lng > limites.lngMax + holguraLng) return false;
            if (lat < limites.latMin - holguraLat || lat > limites.latMax + holguraLat) return false;
        }
    }
    return true;
}

/** Guarda los puntos de un chunk. No se espera a que termine (quien llama
 *  no debe bloquearse por la caché): va al lote de `escribirLote`, y los
 *  fallos se tragan, mismo criterio que `leerChunk`. */
export function guardarChunk(clave, puntos) {
    if (!Array.isArray(puntos) || !puntos.length) return;
    escriturasPendientes.set(clave, aColumnas(puntos));
    temporizadorEscritura ??= setTimeout(escribirLote, MS_LOTE_ESCRITURA);
}

/** Bytes de las columnas de un chunk (lo que ocupa en disco, sin la clave). */
function pesoColumnas(col) {
    let b = 0;
    for (const c of COLUMNAS) b += col[c]?.byteLength ?? 0;
    return b;
}

/**
 * Qué borrar, dado lo que hay. Pura (la prueba la llama sin IndexedDB).
 *   · Toda clave de otra versión del algoritmo.
 *   · Lo vigente sin usarse en `CADUCIDAD_MS`.
 *   · Si aún sobra, lo MENOS usado recientemente hasta quedar en el tope.
 * Una entrada sin registro de uso (de antes de registrarlo) no se toca: se
 * le pone la fecha de hoy y empieza a contar su plazo.
 */
export function planDePoda(claves, usos, ahora, tope = TOPE_ENTRADAS) {
    const borrar = [];
    const vigentes = [];
    const nuevosUsos = [];
    for (const k of claves) {
        if (typeof k !== 'string' || !k.startsWith(`v${VERSION}|`)) { borrar.push(k); continue; }
        const uso = usos.get(k);
        if (!uso) { nuevosUsos.push([k, { t: ahora, b: 0 }]); vigentes.push([k, ahora]); continue; }
        if (ahora - uso.t > CADUCIDAD_MS) { borrar.push(k); continue; }
        vigentes.push([k, uso.t]);
    }
    if (vigentes.length > tope) {
        vigentes.sort((a, b) => a[1] - b[1]);
        for (const [k] of vigentes.slice(0, vigentes.length - tope)) borrar.push(k);
    }
    return { borrar, nuevosUsos };
}

/** Aplica `planDePoda`. Antes suponía que `keys()` devolvía orden de
 *  inserción, pero IndexedDB ordena las claves lexicográficamente: "la más
 *  vieja" era la de zoom más bajo, se usara o no. */
export async function podar(ahora = Date.now()) {
    try {
        await escribirAccesos();
        const [claves, usos] = await Promise.all([keys(almacen), entries(accesos)]);
        for (const [k, v] of usos) if (v?.b && !pesosConocidos.has(k)) pesosConocidos.set(k, v.b);
        const { borrar, nuevosUsos } = planDePoda(claves, new Map(usos), ahora);
        if (nuevosUsos.length) await setMany(nuevosUsos, accesos);
        if (borrar.length) {
            perfEvento('idb·escribir', null, { podados: borrar.length });
            const enDisco = await indiceDisco();
            for (const k of borrar) { pesosConocidos.delete(k); enDisco?.delete(k); }
            await Promise.all([delMany(borrar, almacen), delMany(borrar, accesos)]);
        }
    } catch {
        // Sin caché persistente se sigue igual que antes: todo en memoria.
    }
}

/** Bytes y chunks de lo precargado (según el registro de uso). */
export async function estadoCachePersistente() {
    try {
        let bytes = 0;
        const todas = await entries(accesos);
        for (const [, v] of todas) bytes += v?.b ?? 0;
        return { bytes, entradas: todas.length, tope: TOPE_ENTRADAS };
    } catch {
        return { bytes: 0, entradas: 0, tope: TOPE_ENTRADAS };
    }
}

/** Bytes que ocupa lo precargado (según el registro de uso). */
export const pesoCachePersistente = async () => (await estadoCachePersistente()).bytes;

/** Tira TODO lo precargado: se recalcula al volver a pasar por ahí. Lo usa
 *  `asegurarEspacio` cuando una descarga no cabe. */
export async function vaciarCachePersistente() {
    accesosPendientes.clear();
    pesosConocidos.clear();
    escriturasPendientes.clear();
    (await indiceDisco())?.clear();
    try {
        const claves = await keys(almacen);
        await Promise.all([delMany(claves, almacen), delMany(await keys(accesos), accesos)]);
    } catch { /* nada que liberar */ }
}
