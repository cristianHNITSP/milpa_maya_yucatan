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
//   · La RED ya está resuelta: nginx manda `Cache-Control: public,
//     max-age=604800` para los `.pmtiles` (nginx.conf.template), así que el
//     navegador no re-descarga los mismos rangos.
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
import { get, set, del, keys, createStore } from 'idb-keyval';
import { TOPE_CACHE_DISCO } from './capacidadDispositivo';

const almacen = createStore('simdes-arboles', 'chunks');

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
const VERSION = 14;

// Tope de entradas. Cada chunk son ~56 bytes por árbol (ver `aColumnas`), o
// sea ~22 KB con el cupo máximo de 400. 600 entradas ≈ 13 MB en disco, que
// es poco para lo que ahorra. El tope existe porque IndexedDB es PERSISTENTE:
// sin él crecería sin límite, a diferencia de las cachés en memoria que al
// menos mueren al cerrar la pestaña.
const TOPE_ENTRADAS = TOPE_CACHE_DISCO;

// La poda no corre en cada escritura: enumerar todas las claves cuesta, y
// pasarse del tope por unas pocas entradas no le hace daño a nadie.
// ponytail: poda cada N escrituras, no LRU exacto. Si el disco llegara a
// importar, el siguiente paso es guardar el tamaño acumulado en una entrada
// de metadatos en vez de contar claves.
const CADA_CUANTAS_ESCRITURAS_PODAR = 50;
let escriturasDesdePoda = 0;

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
        };
    }
    return salida;
}

/** Los puntos de un chunk, o `null` si no está guardado. Nunca lanza: una
 *  caché que falla debe comportarse como una caché vacía, no tumbar el mapa
 *  (modo privado, cuota llena, IndexedDB bloqueado). */
export async function leerChunk(clave, limites) {
    try {
        const col = await get(clave, almacen);
        if (!validar(col, limites)) return null;
        return aPuntos(col);
    } catch {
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
const COLUMNAS = ['lng', 'lat', 'radio', 'alto', 'densidad', 'suelo', 'fundidos', 'especie', 'forma'];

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
 *  no debe bloquearse por la caché) y los fallos se tragan, mismo criterio
 *  que `leerChunk`. */
export function guardarChunk(clave, puntos) {
    if (!Array.isArray(puntos) || !puntos.length) return;
    set(clave, aColumnas(puntos), almacen)
        .then(() => {
            escriturasDesdePoda++;
            if (escriturasDesdePoda >= CADA_CUANTAS_ESCRITURAS_PODAR) {
                escriturasDesdePoda = 0;
                return podar();
            }
            return undefined;
        })
        .catch(() => {});
}

/** Tira las entradas más viejas si se pasó del tope, y TODAS las de
 *  versiones anteriores del algoritmo (que ya no valen). */
async function podar() {
    try {
        const todas = await keys(almacen);
        const viejas = todas.filter((k) => typeof k === 'string' && !k.startsWith(`v${VERSION}|`));
        const vigentes = todas.filter((k) => typeof k === 'string' && k.startsWith(`v${VERSION}|`));
        const sobran = Math.max(0, vigentes.length - TOPE_ENTRADAS);
        // `keys()` devuelve en orden de inserción, así que los primeros son
        // los más antiguos. No es LRU exacto (una entrada muy usada pero
        // vieja puede caer), pero para una caché de disco cuyo fallo solo
        // cuesta un recálculo, el orden de inserción es suficiente.
        const aBorrar = [...viejas, ...vigentes.slice(0, sobran)];
        await Promise.all(aBorrar.map((k) => del(k, almacen).catch(() => {})));
    } catch {
        // Sin caché persistente se sigue igual que antes: todo en memoria.
    }
}
