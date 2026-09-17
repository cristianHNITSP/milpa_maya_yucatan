// Superficie de copa: UNA sola fuente de verdad para la forma de la
// vegetación. La usan, dentro de los workers de árboles, el muestreo de
// árboles 3D y el tinte de la capa de dosel (utils/tintesRaster.js), que
// ilumina cada faceta para que la copa se lea como volumen.
import { PMTiles } from 'pmtiles';
import { FuenteLocalContada } from './fuenteLocalContada';
import { pixelesDeImagen } from './pixelesImagen';
import { doselUrl } from './relieveConfig';
import { perf, perfEvento, anotarBytes, medirCache } from './perfLog';
import { TOPE_CACHE_DOSEL } from './capacidadDispositivo';

// ── Tope de tiempo por tesela ────────────────────────────────────────────
// Encontrado en vivo con un volcado de logs real: una sola tesela de dosel
// tardó entre 30 y 45 SEGUNDOS en resolver (misma clave de tile, seis
// remuestreos superpuestos todos esperándola desde que arrancó cada uno —
// de ahí que el mismo chunk apareciera con "total" de 45067ms, 42357ms,
// 38925ms... todos resolviendo casi al mismo instante real). No es un cálculo
// de terreno lento ni un ciclo — es UNA descarga de red genuinamente
// colgada (`doselPM.getZxy`, PMTiles vía HTTP range requests contra nuestro
// propio backend), y sin ningún tope, cualquier remuestreo que dependiera de
// esa tesela se quedaba esperando indefinidamente.
//
// `Promise.race` contra un timeout es la técnica estándar para esto —no
// cancela la descarga de verdad en curso (pmtiles-js no expone un
// AbortSignal en `getZxy`), pero SÍ deja de esperarla desde este lado: si la
// descarga real termina después, su resultado simplemente se descarta. Es
// el mismo criterio de "abandonar y reintentar" que ya usan los clientes
// HTTP de cualquier app móvil seria.
const TIEMPO_LIMITE_TESELA_MS = 10_000;
const TIEMPO_AGOTADO = Symbol('tiempo-agotado');
function conTope(promesa) {
    return Promise.race([
        promesa,
        new Promise((resolve) => setTimeout(() => resolve(TIEMPO_AGOTADO), TIEMPO_LIMITE_TESELA_MS)),
    ]);
}

// -65792, no 0: ver el comentario largo en backend/scripts/dosel_canopy.py
// (a_terrain_rgb) — con base 0, R y G quedaban fijos en 0 para todo el
// archivo real, y GDAL los "protegía" a 1 al tilear (evita colisión con
// nodata), sumando +65792 a CADA altura sin que nadie lo pidiera. Este
// offset debe coincidir exacto con el que usó rio-rgbify al generar
// 31_dosel.pmtiles, o decodifica basura.
const BASE = -65792;
const INTERVAL = 1;
export const decodeAltura = (r, g, b) => BASE + (r * 65536 + g * 256 + b) * INTERVAL;

// SIN_DATO (255) es el valor de relleno del dataset original (ver
// backend/scripts/dosel_canopy.py, -dstnodata 255) — mar, y cualquier zona
// que el modelo GEDI/Sentinel de origen no clasificó (pasa seguido en
// núcleos urbanos densos). Debe tratarse aparte de una altura real de 0m
// (que SÍ es dato válido: "aquí no hay copa de árbol").
export const SIN_DATO = 255;

export const doselPM = new PMTiles(doselUrl());

// ── Dosel DESCARGADO: usarlo antes que la red ───────────────────────────
//
// Reportado: "usar la base indexada y la caché, y la red cuando haga falta —
// compatible con la descarga: si está descargado, usar eso". El motor de
// árboles lee el dosel en los workers con `doselPM`, que es SIEMPRE HTTP. La
// descarga offline (utils/relieveOffline.js) registraba el archivo solo en el
// protocolo `pmtiles://` del hilo principal: la capa de color lo usaba, los
// árboles no — y sin conexión se quedaban sin salir.
//
// Cada archivo descargado llega aquí como `File` (a los workers, por mensaje:
// el clon estructurado de un Blob comparte los bytes, no los copia). Se lee con
// `FileSource`, que pide rangos con `slice` — un dosel estatal de 216 MB no se
// carga entero. Se elige el archivo cuyos límites (cabecera PMTiles) contienen
// la tesela; un municipio descargado sirve para sus teselas y la red para el
// resto.
const fuentesLocales = new Map(); // clave -> { pm, cabecera: Promise }

export function usarDoselLocal(clave, archivo) {
    if (!archivo) { fuentesLocales.delete(clave); return; }
    const pm = new PMTiles(new FuenteLocalContada(archivo));
    fuentesLocales.set(clave, { pm, cabecera: pm.getHeader().catch(() => null) });
}

/** Tesela cruda de dosel: archivo descargado si lo cubre, red si no. La usan
 *  la superficie (aquí) y la consulta puntual del hilo principal (dosel.js). */
// ── "No hay tesela" y "no se pudo traer" NO son lo mismo ────────────────
//
// Hasta aquí las dos caían en `null`, y el worker leía `null` como "fuera de
// cobertura: chunk vacío, y es definitivo". Así que un corte de red, un
// tiempo agotado o un fetch que reventó dejaban ese chunk SIN ÁRBOLES
// guardado en IndexedDB —definitivo, para siempre— hasta que la caché lo
// expulsara. Reportado: "queda vacío por alguna circunstancia y no se
// rellena". Ahora lo temporal se devuelve como `FALLO_TEMPORAL`: quien lo
// recibe lo marca provisional, no lo persiste y lo vuelve a pedir.
export const FALLO_TEMPORAL = Symbol('dosel: fallo temporal');

export async function teselaDosel(z, x, y) {
    if (fuentesLocales.size) {
        const [lngO, latN] = esquinaTileDosel(x + 0.5, y + 0.5, z);
        for (const { pm, cabecera } of fuentesLocales.values()) {
            const h = await cabecera;
            if (h && lngO >= h.minLon && lngO <= h.maxLon && latN >= h.minLat && latN <= h.maxLat) {
                const t = await pm.getZxy(z, x, y).catch(() => FALLO_TEMPORAL);
                if (t) return t;   // tesela, o FALLO_TEMPORAL (un archivo local ilegible)
            }
        }
    }
    // Sin archivo que la cubra: la red — salvo que no la haya. Esperar el
    // tiempo límite para cada tesela sin conexión eran diez segundos de
    // chunk colgado por tesela.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return FALLO_TEMPORAL;
    try {
        const t = await conTope(doselPM.getZxy(z, x, y));
        // `undefined` de pmtiles = la tesela no existe en el archivo: eso sí
        // es "sin cobertura". El tope agotado es temporal.
        return t === TIEMPO_AGOTADO ? FALLO_TEMPORAL : (t ?? null);
    } catch {
        return FALLO_TEMPORAL;
    }
}

// Esquina geográfica de un punto de tesela (x e y fraccionarios permitidos).
function esquinaTileDosel(x, y, z) {
    const n = 2 ** z;
    const lng = (x / n) * 360 - 180;
    const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
    return [lng, (latRad * 180) / Math.PI];
}

// El dosel real solo llega a este zoom (backend/scripts/dosel_canopy.py) —
// más cerca reutilizamos EL MISMO tile ancestro (a esa resolución no hay
// más detalle real que dar) pero evaluamos el RUIDO con la coordenada de
// píxel del tile FINO que sí pidió MapLibre: la forma general de dónde hay
// copa sigue siendo el dato real, y la textura gana resolución al acercarse.
const ZOOM_DOSEL_MAX = 13;

// ── Forma de la copa ────────────────────────────────────────────────────
// Realce del CONTRASTE LOCAL: un pixel más alto que sus vecinos se separa
// más de ellos. OJO: un valor alto (se probó 2.6) convierte un pixel
// aislado — un árbol suelto entre casas — en un pico muy por encima de su
// entorno, y la malla interpola LINEAL hasta sus vecinos bajos: eso se ve
// exactamente como un pino/cono puntiagudo (bug real, reportado). De ahí el
// valor bajo + el tope duro de abajo.
const REALCE_CONTRASTE = 1.35;
const LIMITE_SOBRE_ALTURA_REAL = 1.5; // fracción extra permitida sobre la altura real
const MARGEN_LIMITE = 1.5; // metros, para que copas bajas (1-2m) no queden sin margen
const MEZCLA_SUAVIZADO = 0.35; // redondea el pico aislado a domo, ANTES de facetar

// Ruido en dos capas con propósitos DISTINTOS (esta separación es la que
// hace que se lea como árbol y no como duna):
//
//   · GRUESA, interpolada suave — la forma del racimo/copa: bultos
//     redondeados del tamaño de un grupo de árboles.
//   · FACETAS, valor plano por celda SIN interpolar — mesetas planas con
//     arista dura entre celdas vecinas. Esto es literalmente lo que hace
//     que una malla low-poly se vea facetada, y es lo que separa nuestro
//     resultado de una loma lisa: las capturas de referencia (Google Earth)
//     son caras planas con aristas visibles, no superficie continua.
//
// IMPORTANTE (medido): MapLibre tesela el terreno en 128x128 vértices por
// tile — constante interna del motor, no configurable. Un ruido que varíe
// PIXEL A PIXEL va más rápido que esa malla y se promedia hasta
// desaparecer; por eso ambas capas trabajan en CELDAS de varios píxeles.
const RUIDO_AMPLITUD_GRUESA = 4.5; // metros
const RUIDO_CELDA_GRUESA = 9; // pixeles por celda
const FACETA_AMPLITUD = 5; // metros de salto entre caras vecinas
// 6 píxeles por cara, NO menos: la malla de MapLibre toma un vértice cada 2
// píxeles del raster (128 vértices para 256 px), así que una cara de 3 px
// solo abarcaba ~1.5 vértices — no llegaba a formar una meseta plana y la
// malla la interpolaba a rampa, o sea justo la loma lisa que queríamos
// evitar. Con 6 px caben 3 vértices a la misma altura: cara plana real, con
// arista dura contra la vecina.
const FACETA_CELDA = 6; // pixeles por cara

// PROBADO Y DESCARTADO: un hash entero (multiplicar-XOR-shift) en vez de
// `Math.sin(...)*43758.5453` — la suposición era que evitar la función
// trigonométrica sería más rápido. Medido con benchmark real (mediana de 60
// corridas, con calentamiento de JIT, mismo patrón de acceso que este
// bucle): el hash entero salió IGUAL o LIGERAMENTE MÁS LENTO que `Math.sin`
// en V8 (Node/Chrome) — el motor ya lo tiene optimizado a nivel nativo, así
// que sustituirlo no compraba nada y sí sumaba riesgo (patrón de ruido
// distinto al ya afinado a ojo). Se deja constancia para que nadie lo
// vuelva a intentar sin medir primero — la ganancia real de esta sección
// es el caché de abajo (`hashCeldaCacheada`), no el hash en sí.
function hashCelda(cx, cy) {
    const s = Math.sin(cx * 12.9898 + cy * 78.233) * 43758.5453;
    return s - Math.floor(s); // 0..1, determinístico por coordenada de celda ENTERA
}

// Memoiza `hashCelda` por coordenada de celda ENTERA dentro de UNA tesela
// (el caché se crea de nuevo en cada llamada a `_superficieDoselSinCache`,
// más abajo — nunca sobrevive entre teselas, ni falta que hace: es
// determinístico, así que recalcular en la siguiente tesela da lo mismo).
//
// Por qué ayuda tanto: `ruidoSuave` llama a `hashCelda` en las 4 ESQUINAS de
// su celda — y celdas vecinas en x/y COMPARTEN dos de esas cuatro esquinas
// (o las cuatro, si dos píxeles caen en la misma celda). Sin memo, un tile
// de 256×256 con RUIDO_CELDA_GRUESA=9 recalcula la esquina compartida entre
// dos celdas vecinas dos veces; con FACETA_CELDA=6 (más celdas, más
// vecinas) el ahorro es mayor todavía. Una sola clave numérica (no string)
// para no pagar el costo de construir template strings en el hot path.
function hashCeldaCacheada(cache, cx, cy) {
    // `cx`/`cy` de este código nunca superan unos pocos miles (tamaño de
    // tile ÷ tamaño de celda) — packing en una sola clave entera cabe
    // sobrado en un Number sin perder precisión ni colisionar.
    const clave = cx * 1000003 + cy;
    let v = cache.get(clave);
    if (v === undefined) {
        v = hashCelda(cx, cy);
        cache.set(clave, v);
    }
    return v;
}

// Interpolado suave (smoothstep) entre las 4 esquinas de la celda: lomas
// orgánicas, sin el patrón de rombos que deja la interpolación lineal.
function ruidoSuave(cache, gx, gy, tamCelda) {
    const fx = gx / tamCelda, fy = gy / tamCelda;
    const cx = Math.floor(fx), cy = Math.floor(fy);
    const tx = fx - cx, ty = fy - cy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const v00 = hashCeldaCacheada(cache, cx, cy), v10 = hashCeldaCacheada(cache, cx + 1, cy);
    const v01 = hashCeldaCacheada(cache, cx, cy + 1), v11 = hashCeldaCacheada(cache, cx + 1, cy + 1);
    const a = v00 + (v10 - v00) * sx;
    const b = v01 + (v11 - v01) * sx;
    return a + (b - a) * sy;
}

// SIN interpolar: todos los píxeles de una celda comparten valor → meseta
// plana, y el salto al vecino es una arista dura. Las facetas salen de aquí.
//
// Antes de buscar la celda se DEFORMA la coordenada con un ruido suave de
// baja frecuencia ("domain warping"). Sin esa deformación las celdas son
// cuadros perfectamente alineados a los ejes, y a la vista el conjunto se
// leía como un tejido de pana / escalera regular — un artefacto evidente,
// no vegetación. Deformando, las mismas celdas se vuelven polígonos
// irregulares de bordes torcidos, que es como se ven las caras de una malla
// fotogramétrica real.
const WARP_AMPLITUD = 6; // pixeles de desplazamiento máximo
const WARP_CELDA = 13; // escala del ruido que deforma (mucho mayor que la faceta)
function ruidoFaceta(cache, gx, gy, tamCelda) {
    const wx = gx + (ruidoSuave(cache, gx, gy, WARP_CELDA) - 0.5) * WARP_AMPLITUD;
    // Desplazamiento del muestreo (+137/-71) para que la deformación en Y sea
    // independiente de la de X; con las mismas coordenadas ambas darían el
    // mismo valor y la deformación sería puramente diagonal.
    const wy = gy + (ruidoSuave(cache, gx + 137, gy - 71, WARP_CELDA) - 0.5) * WARP_AMPLITUD;
    return hashCeldaCacheada(cache, Math.floor(wx / tamCelda), Math.floor(wy / tamCelda));
}

// Convolución 3x3 reutilizada por el realce y el suavizado (misma caja, lo
// único que cambia es qué se hace con el promedio local).
function porVecindad(alturas, ancho, alto, fn) {
    const salida = new Float32Array(alturas.length);
    for (let y = 0; y < alto; y++) {
        for (let x = 0; x < ancho; x++) {
            let suma = 0, cuenta = 0;
            for (let dy = -1; dy <= 1; dy++) {
                const yy = y + dy;
                if (yy < 0 || yy >= alto) continue;
                for (let dx = -1; dx <= 1; dx++) {
                    const xx = x + dx;
                    if (xx < 0 || xx >= ancho) continue;
                    suma += alturas[yy * ancho + xx];
                    cuenta++;
                }
            }
            const i = y * ancho + x;
            salida[i] = fn(alturas[i], suma / cuenta);
        }
    }
    return salida;
}

function tileAncestro(z, x, y, zAncestro) {
    const factor = 2 ** (z - zAncestro);
    return {
        z: zAncestro,
        x: Math.floor(x / factor),
        y: Math.floor(y / factor),
        factor,
        subX: x % factor,
        subY: y % factor,
    };
}


// Metros que mide un pixel del tile en el suelo — hace falta para calcular
// pendientes reales (una diferencia de 3m de altura entre píxeles significa
// una cara casi vertical a zoom 15, y casi plana a zoom 8).
export function metrosPorPixel(z, y, tam) {
    const n = 2 ** z;
    const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n)));
    return (40075016.686 * Math.cos(latRad)) / (n * tam);
}

// Caché por TESELA (z/x/y), no por llamador. utils/arbolesDatos.js recalcula
// el `cupo` de cada chunk según cuántas teselas hay en pantalla (ver
// chunkCacheado), y ese `cupo` cambia con cada remuestreo — pero la
// superficie de dosel de una tesela dada es SIEMPRE la misma, no depende del
// cupo. Sin esta caché, volver a pasar por una zona ya vista (o solo
// cambiar de zoom lo justo para que cambie el número de chunks visibles)
// repetía TODO el trabajo desde cero: bajar el pmtiles, decodificar el PNG y
// el paso de ruido (~100ms, medido) — para exactamente la misma tesela.
// Se cachea la PROMESA, no el resultado ya resuelto: dos llamadas
// simultáneas a la misma tesela (dos chunks vecinos que comparten un
// ancestro, ver tileAncestro) comparten el mismo fetch en vuelo en vez de
// disparar dos.
const cacheSuperficie = new Map();

export function superficieDosel(z, x, y, tamSalida = 256) {
    const claveCache = `${z}/${x}/${y}/${tamSalida}`;
    // LRU de verdad: el acierto PROMUEVE la entrada. Sin esto era FIFO, y con
    // el tope nuevo por bytes (ver TOPE_CACHE_DOSEL en capacidadDispositivo.js,
    // de 300 a ~50 por worker) se expulsaba justo la tesela que se está
    // mirando si se había pedido la primera.
    if (cacheSuperficie.has(claveCache)) {
        const viva = cacheSuperficie.get(claveCache);
        cacheSuperficie.delete(claveCache);
        cacheSuperficie.set(claveCache, viva);
        return viva;
    }
    const promesa = _superficieDoselSinCache(z, x, y, tamSalida).then((r) => {
        // `null` cubre DOS casos: "no hay dato de dosel ahí" (definitivo) y
        // "se agotó el tiempo esperando la tesela" (ver TIEMPO_LIMITE_TESELA_MS
        // arriba — nada definitivo, puede llegar bien la próxima vez). No se
        // distinguen aquí porque a quien llama le da igual el motivo — lo que
        // importa es que NO quede cacheado para siempre un resultado que
        // todavía podría resolverse bien.
        if (r === null || r === FALLO_TEMPORAL) cacheSuperficie.delete(claveCache);
        return r;
    });
    cacheSuperficie.set(claveCache, anotarBytes(promesa));
    // Cada entrada son 256×256 floats (262 KB), y esta caché existe UNA VEZ
    // POR WORKER: el tope sale del presupuesto de RAM repartido entre workers
    // (capacidadDispositivo.js). Con el tope viejo de 300 por worker eran
    // ~550 MB entre todos.
    if (cacheSuperficie.size > TOPE_CACHE_DOSEL) cacheSuperficie.delete(cacheSuperficie.keys().next().value);
    return promesa;
}

/**
 * Alturas de copa (metros sobre el suelo, ya con relieve y facetas) para el
 * tile z/x/y pedido. Devuelve null si no hay dato de dosel ahí.
 *
 * @returns {{alturas: Float32Array, ancho: number, alto: number} | null}
 */
async function _superficieDoselSinCache(z, x, y, tamSalida) {
    // Instrumentación de rendimiento, apagada salvo que se pida
    // (`localStorage.simdes_perf = '1'`). Ver utils/perfLog.js.
    const clave = `${z}/${x},${y}`;
    const t0 = performance.now();
    const anc = z > ZOOM_DOSEL_MAX
        ? tileAncestro(z, x, y, ZOOM_DOSEL_MAX)
        : { z, x, y, factor: 1, subX: 0, subY: 0 };

    const tile = await teselaDosel(anc.z, anc.x, anc.y);
    if (tile === FALLO_TEMPORAL) return FALLO_TEMPORAL;
    if (!tile) return null;
    const tPM = performance.now();
    const img = await pixelesDeImagen(tile.data);
    const tDecode = performance.now();

    const ancho = tamSalida, alto = tamSalida;
    let alturas = new Float32Array(ancho * alto);

    // Si el tile pedido es más fino que el ancestro, cada pixel muestrea el
    // que le toca DENTRO del sub-recuadro correspondiente (recorte + escala,
    // vecino más cercano: no hay más detalle real que interpolar ahí).
    const od = img.data;
    const anchoAnc = img.width, altoAnc = img.height;
    for (let py = 0; py < alto; py++) {
        const apy = Math.min(altoAnc - 1, ((anc.subY * alto + py) / anc.factor) | 0);
        for (let px = 0; px < ancho; px++) {
            const apx = Math.min(anchoAnc - 1, ((anc.subX * ancho + px) / anc.factor) | 0);
            const i = (apy * anchoAnc + apx) * 4;
            const alt = decodeAltura(od[i], od[i + 1], od[i + 2]);
            alturas[py * ancho + px] = alt >= SIN_DATO ? 0 : alt;
        }
    }

    // Realce local, con tope duro para que ningún pixel aislado se dispare.
    const reales = alturas.slice();
    alturas = porVecindad(alturas, ancho, alto, (v, prom) => {
        const realzado = prom + (v - prom) * REALCE_CONTRASTE;
        return Math.max(0, realzado);
    });
    for (let p = 0; p < alturas.length; p++) {
        alturas[p] = Math.min(alturas[p], reales[p] * LIMITE_SOBRE_ALTURA_REAL + MARGEN_LIMITE);
    }
    const tRealce = performance.now();
    // Redondea el pico aislado a domo ANTES de facetar — si se aplicara
    // después, aplanaría justo las facetas que buscamos.
    alturas = porVecindad(alturas, ancho, alto, (v, prom) => v * (1 - MEZCLA_SUAVIZADO) + prom * MEZCLA_SUAVIZADO);
    const tSuavizado = performance.now();

    // Ruido solo donde hay copa real (>0.5m): el suelo desnudo queda liso,
    // así el relieve extra se lee como vegetación y no como terreno sucio.
    // Un solo caché de esquinas de celda para TODO el tile — ver
    // `hashCeldaCacheada` arriba para por qué esto elimina la mayoría del
    // trabajo repetido (celdas vecinas comparten esquinas).
    const cacheHash = new Map();
    for (let p = 0; p < alturas.length; p++) {
        if (alturas[p] <= 0.5) continue;
        const px = p % ancho, py = (p / ancho) | 0;
        // Coordenada GLOBAL de pixel: la misma en tiles vecinos, así no hay
        // costura visible en el borde entre tiles.
        const gx = x * ancho + px, gy = y * alto + py;
        const racimo = (ruidoSuave(cacheHash, gx, gy, RUIDO_CELDA_GRUESA) - 0.5) * RUIDO_AMPLITUD_GRUESA;
        const faceta = (ruidoFaceta(cacheHash, gx, gy, FACETA_CELDA) - 0.5) * FACETA_AMPLITUD;
        alturas[p] = Math.max(0, alturas[p] + racimo + faceta);
    }
    const tRuido = performance.now();

    // Traza (perfLog). Este módulo corre en DOS sitios a la vez desde que
    // workers/arbolesChunkWorker.js empezó a importarlo (ver el comentario
    // grande al principio de ese archivo): el hilo principal (la consulta
    // puntual de dosel.js) Y cada
    // worker del pool de árboles — cada uno con su PROPIA caché, así que la
    // MISMA tesela puede procesarse dos veces, una en cada sitio. Sin
    // etiquetar de qué hilo viene, este log por sí solo no lo deja ver — y
    // es justo la pista que hace falta para diagnosticar por qué el hilo
    // principal puede seguir ocupado (rendering, MapLibre, este mismo
    // trabajo) mientras el worker ya terminó el suyo. `typeof document ===
    // 'undefined'` es la forma estándar de distinguir: un Worker nunca tiene
    // `document`, el hilo principal siempre lo tiene.
    const origen = typeof document === 'undefined' ? '[worker]' : '[main]';
    perf(
        `[perf][dosel]${origen} tile ${clave} total=${(tRuido - t0).toFixed(1)}ms` +
        ` | pmtiles=${(tPM - t0).toFixed(1)}ms decodePng=${(tDecode - tPM).toFixed(1)}ms` +
        ` realce=${(tRealce - tDecode).toFixed(1)}ms suavizado=${(tSuavizado - tRealce).toFixed(1)}ms` +
        ` ruido=${(tRuido - tSuavizado).toFixed(1)}ms`,
    );

    return { alturas, ancho, alto };
}

// ── Alturas CRUDAS para el motor de árboles ──────────────────────────────
//
// `superficieDosel` (arriba) es la superficie ESTILIZADA del relieve de
// vegetación: realce de contraste, suavizado y ruido de facetas, pensada para
// pintarse. Los árboles solo necesitan la altura REAL de copa en cada punto —
// el ruido de facetas incluso les metía ±5 m de altura inventada.
//
// Y era el cuello de botella medido: cada chunk pedía su superficie a OTRA cola
// del pool (enrutada por tesela), el worker decodificaba el PNG del ancestro
// z13, pasaba dos filtros de vecindad y el ruido sobre 256², y el Float32Array
// viajaba al hilo principal y de vuelta a otro worker. En la cadena completa:
// 4.5-8.5 s de espera por chunk (p50), con el muestreo en 2-19 ms.
//
// Aquí: el PNG de cada tesela z≤13 se decodifica UNA vez por worker (caché de
// ancestros) y cada chunk recorta su parte al tamaño que pide el muestreo, en el
// mismo worker que va a muestrear.
const ancestrosCrudos = new Map(); // "z/x,y" -> Promise<{ alturas: Float32Array, ancho, alto } | null>
const TOPE_ANCESTROS_CRUDOS = 24; // 24 × 256² × 4 B ≈ 6 MB por worker

function ancestroCrudo(za, xa, ya) {
    const clave = `${za}/${xa},${ya}`;
    const vivo = ancestrosCrudos.get(clave);
    if (vivo) {
        ancestrosCrudos.delete(clave);
        ancestrosCrudos.set(clave, vivo);
        return vivo;
    }
    const promesa = (async () => {
        perfEvento('dosel', null, { 'teselas decodificadas': true });
        const tile = await teselaDosel(za, xa, ya);
        if (tile === FALLO_TEMPORAL) {
            // No se guarda: la siguiente petición vuelve a intentarlo.
            ancestrosCrudos.delete(clave);
            return FALLO_TEMPORAL;
        }
        if (!tile) return null;
        const img = await pixelesDeImagen(tile.data);
        const alturas = new Float32Array(img.width * img.height);
        const d = img.data;
        for (let i = 0, k = 0; k < alturas.length; i += 4, k++) {
            const alt = decodeAltura(d[i], d[i + 1], d[i + 2]);
            alturas[k] = alt >= SIN_DATO ? 0 : alt;
        }
        return { alturas, ancho: img.width, alto: img.height };
    })().catch(() => { ancestrosCrudos.delete(clave); return FALLO_TEMPORAL; });
    ancestrosCrudos.set(clave, anotarBytes(promesa));
    if (ancestrosCrudos.size > TOPE_ANCESTROS_CRUDOS) ancestrosCrudos.delete(ancestrosCrudos.keys().next().value);
    return promesa;
}

/** Lo que retienen las cachés de dosel de ESTE worker, para `[perf][almacén]`. */
export const memoriaDosel = () => (
    `dosel superficies ${medirCache(cacheSuperficie, TOPE_CACHE_DOSEL)}, dosel crudo ${medirCache(ancestrosCrudos, TOPE_ANCESTROS_CRUDOS)}`
);

/** Alturas reales de copa (m) de la tesela `z/x,y` a `tam`×`tam`, fila 0 =
 *  norte, o null fuera de cobertura. Sin realce ni ruido. */
export async function alturasDoselCrudas(z, x, y, tam = 128) {
    const anc = z > ZOOM_DOSEL_MAX
        ? tileAncestro(z, x, y, ZOOM_DOSEL_MAX)
        : { z, x, y, factor: 1, subX: 0, subY: 0 };
    const base = await ancestroCrudo(anc.z, anc.x, anc.y);
    if (base === FALLO_TEMPORAL) return FALLO_TEMPORAL;
    if (!base) return null;
    const alturas = new Float32Array(tam * tam);
    for (let py = 0; py < tam; py++) {
        const sy = Math.min(base.alto - 1, (((anc.subY + (py + 0.5) / tam) / anc.factor) * base.alto) | 0);
        for (let px = 0; px < tam; px++) {
            const sx = Math.min(base.ancho - 1, (((anc.subX + (px + 0.5) / tam) / anc.factor) * base.ancho) | 0);
            alturas[py * tam + px] = base.alturas[sy * base.ancho + sx];
        }
    }
    return { alturas, ancho: tam, alto: tam };
}
