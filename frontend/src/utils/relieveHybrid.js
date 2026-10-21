import { ENTORNO } from './entorno';
// Terreno híbrido: nuestro DEM real de 15m para Yucatán (utils/relieveProtocol.js)
// + Terrarium de AWS (keyless, cobertura mundial, 30m) para todo lo de
// alrededor — así el terreno 3D nunca tiene un borde duro ("pared"/skirt de
// MapLibre) sin importar cuánto paneé o incline la cámara el usuario, sin
// depender de cuántos estados vecinos se descarguen y procesen.
//
// MapLibre solo permite UN encoding por fuente raster-dem — no se puede
// mezclar "estos tiles son mapbox, esos son terrarium" en una sola fuente.
// Por eso los tiles de Terrarium se RE-CODIFICAN a mapbox al vuelo (decodificar
// con la fórmula de Terrarium, re-encodear con la de Mapbox) antes de
// devolverlos — así toda la fuente declara `encoding: 'mapbox'` sin importar
// de dónde salió cada tile. La conversión corre en el pool de workers
// (utils/arbolesWorkerPool.js::terrariumEnWorker) y vuelve como píxeles: a
// MapLibre se le entrega un ImageBitmap, sin codificar ningún PNG.
import maplibregl from 'maplibre-gl';
import { PMTiles } from 'pmtiles';
import { relieveEstadoUrl } from './relieveConfig';
import { perfEvento, formatoBytes } from './perfLog';
import { terrariumEnWorker } from './arbolesWorkerPool';
import { pixelEn } from './pixelesImagen';

// Estilo "virtual-hosted" (bucket.s3.amazonaws.com/...), NO "path-style"
// (s3.amazonaws.com/bucket/...) — el path-style de este bucket NO manda
// Access-Control-Allow-Origin, así que un fetch() cross-origin desde el
// navegador fallaba en silencio (rechazado por CORS, nunca llegaba a AWS) y
// el tile de respaldo quedaba sin datos: exactamente la misma "pared" que
// se estaba intentando arreglar con el híbrido. Confirmado con curl -D -
// contra las dos variantes de URL antes de aplicar esto.
// Del entorno (utils/entorno.js): el proveedor de teselas de relieve es lo
// primero que se cambia si el proyecto se auto-hospeda.
const TERRARIUM_URL = (z, x, y) => `${ENTORNO.TESELAS_RELIEVE}/${z}/${x}/${y}.png`;

// ── Memoria de teselas Terrarium ya convertidas ─────────────────────────────
//
// Convertir una tesela no es gratis (descarga de AWS, decodificar, 65 536
// píxeles) y la misma tesela la piden el sombreado y la consulta de elevación
// del punto tocado. Se memoriza la PROMESA, no solo el resultado: las
// peticiones simultáneas se cuelgan de la misma. LRU por uso; un fallo no se
// queda guardado. 48 × 256² × 4 bytes ≈ 12 MB.
//
// Se guardan PÍXELES (Uint8ClampedArray, codificación mapbox), no bytes: el
// ImageBitmap que se entrega a MapLibre se TRANSFIERE a su worker y queda
// inservible, así que cada consumidor saca el suyo de estos píxeles.
const TOPE_CACHE_TERRARIUM = 48;
const cacheTerrarium = new Map();

function terrariumComoMapbox(z, x, y) {
    const clave = `${z}/${x}/${y}`;
    let promesa = cacheTerrarium.get(clave);
    if (promesa) {
        cacheTerrarium.delete(clave);
        cacheTerrarium.set(clave, promesa);
        promesa.enMemoria = true;
        return promesa;
    }
    // URL absoluta: el worker resuelve las relativas contra SU dirección.
    const url = new URL(TERRARIUM_URL(z, x, y), globalThis.location?.href).href;
    promesa = terrariumEnWorker(url).catch((err) => {
        cacheTerrarium.delete(clave);
        throw err;
    });
    cacheTerrarium.set(clave, promesa);
    if (cacheTerrarium.size > TOPE_CACHE_TERRARIUM) cacheTerrarium.delete(cacheTerrarium.keys().next().value);
    return promesa;
}

// Header del PMTiles de Yucatán: sus bounds reales (no un bbox inventado)
// deciden, por geografía, si un tile lo sirve el DEM propio o Terrarium.
//
// PEREZOSO a propósito: antes `new PMTiles(...)` y `.getHeader()` corrían en
// el momento en que este MÓDULO se cargaba, no cuando el mapa de verdad hacía
// falta. Y este módulo se importa desde MapView.jsx/MapPage.jsx, que a su vez
// cuelgan de una cadena de imports estáticos hasta App.jsx — así que el
// archivo se evaluaba (y la petición al PMTiles salía) con solo CARGAR la
// app, aunque la ruta activa fuera el login y el componente de mapa nunca
// llegara a montarse. Reportado tal cual: la consola marcando este aviso
// desde la pantalla de login. `asegurarPMTiles()` deja la instancia y la
// petición del header pendientes hasta la primera tesela de verdad pedida
// (`resolverTileElevacion`, que solo se llama desde dentro del protocolo de
// MapLibre, o sea con el mapa ya montado).
let yucatanPM = null;
let boundsListos = null;
let headerListo = null;

function asegurarPMTiles() {
    if (headerListo) return headerListo;
    yucatanPM = new PMTiles(relieveEstadoUrl());
    // Con `.catch()`, y no es adorno: sin él, un fallo al leer el header —el
    // archivo no está, la red se cayó, el rango devuelve otra cosa— deja esta
    // promesa RECHAZADA para siempre, y el `await headerListo` de abajo lanza en
    // cada tesela. O sea que un problema con el PMTiles del estado tumbaba también
    // el respaldo de Terrarium, que existe justamente para cubrir ese caso.
    //
    // Sin header no hay bounds, y sin bounds `tileDentroDeBounds` no se cumple: se
    // va al respaldo, que es lo correcto.
    headerListo = yucatanPM.getHeader()
        .then((h) => { boundsListos = h; })
        .catch((e) => {
            console.warn('[relieve] sin header del PMTiles del estado, se usa el '
                + 'respaldo online:', e?.message ?? e);
        });
    return headerListo;
}

function tileLatLon(z, x, y) {
    const n = 2 ** z;
    const lon = (x / n) * 360 - 180;
    const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
    return [lon, (latRad * 180) / Math.PI];
}

// Bbox completo del tile, no solo su centro: a zoom bajo (z6-z7) un tile
// cubre varios grados — su centro puede caer dentro de Yucatán mientras el
// tile mismo se extiende bien fuera de la cobertura real. Ahí nuestro propio
// PMTiles solo tiene el relleno en 0 (mismo bug original, por otra puerta),
// así que hace falta que las 4 esquinas estén dentro, no solo el centro.
function tileDentroDeBounds(z, x, y, b) {
    const [lonA, latA] = tileLatLon(z, x, y);
    const [lonB, latB] = tileLatLon(z, x + 1, y + 1);
    const [xmin, xmax] = [Math.min(lonA, lonB), Math.max(lonA, lonB)];
    const [ymin, ymax] = [Math.min(latA, latB), Math.max(latA, latB)];
    return xmin >= b.minLon && xmax <= b.maxLon && ymin >= b.minLat && ymax <= b.maxLat;
}

// Tesela de elevación (codificación mapbox) de z/x/y, sea del PMTiles de
// Yucatán o del respaldo Terrarium convertido — la MISMA decisión para el
// protocolo 'hybrid-dem' y para la consulta de un punto. Devuelve
// `{ bytes }` (imagen del PMTiles, tal cual), `{ pixeles }` (Terrarium ya
// convertido: { data, width, height }) o null.
// Traza (`teselas`): de dónde salió cada tesela — `relieve propio` (PMTiles
// del estado, con los bytes de la tesela), `relieve terrarium` (convertida en
// un worker) o `relieve terrarium memoria` (ya estaba en `cacheTerrarium`).
export async function teselaElevacion(z, x, y) {
    const t0 = performance.now();
    let origen = 'relieve sin tesela';
    let bytes = 0;
    try {
        await asegurarPMTiles();
        if (boundsListos && tileDentroDeBounds(z, x, y, boundsListos)) {
            const tile = await yucatanPM.getZxy(z, x, y);
            if (tile) {
                origen = 'relieve propio';
                bytes = tile.data.byteLength;
                return { bytes: tile.data };
            }
        }
        const promesa = terrariumComoMapbox(z, x, y);
        const pixeles = await promesa;
        if (pixeles) {
            origen = promesa.enMemoria ? 'relieve terrarium memoria' : 'relieve terrarium';
            bytes = pixeles.data.byteLength;
        }
        return pixeles ? { pixeles } : null;
    } catch (err) {
        origen = 'relieve fallos';
        throw err;
    } finally {
        perfEvento('teselas', performance.now() - t0, { [origen]: true, ...(bytes && { [`${origen} bytes`]: bytes }) });
    }
}

/** Memoria de Terrarium ya convertida, para `[perf][almacén]`. */
export const resumenMemoriaRelieve = () => (
    `terrarium ${cacheTerrarium.size}/${TOPE_CACHE_TERRARIUM} teselas (≤ ${formatoBytes(cacheTerrarium.size * 256 * 256 * 4)})`
);

const PLANO_NIVEL_MAR = (() => {
    // Elevación 0 en codificación mapbox: (0 + 10000) / 0.1 = 100000 = (1, 134, 160).
    const data = new Uint8ClampedArray(256 * 256 * 4);
    for (let i = 0; i < data.length; i += 4) { data[i] = 1; data[i + 1] = 134; data[i + 2] = 160; data[i + 3] = 255; }
    return { data, width: 256, height: 256 };
})();

let registrado = false;

export function registrarProtocoloHibrido() {
    if (registrado) return;
    registrado = true;
    // Sin abortController: pmtiles-js comparte caché entre llamadas
    // concurrentes (SharedPromiseCache) y pasarle la señal de cancelación de
    // MapLibre rompía ese caché cuando un tile se cancelaba a media carga —
    // el resto de los tiles en vuelo se quedaban colgados para siempre
    // (nunca resolvían ni fallaban), y el mapa jamás llegaba a 'idle'.
    maplibregl.addProtocol('hybrid-dem', async (params) => {
        const m = params.url.match(/hybrid-dem:\/\/(\d+)\/(\d+)\/(\d+)/);
        if (!m) throw new Error(`URL de hybrid-dem inválida: ${params.url}`);
        const r = await teselaElevacion(Number(m[1]), Number(m[2]), Number(m[3]));
        if (r?.bytes) return { data: r.bytes };
        // Sin tesela en ningún lado (404 de Terrarium): nivel del mar, en vez
        // de `data: null`, que deja la tesela pendiente para siempre.
        const { data, width, height } = r?.pixeles ?? PLANO_NIVEL_MAR;
        // createImageBitmap COPIA: los píxeles del caché siguen intactos
        // aunque MapLibre transfiera el bitmap a su worker.
        return { data: await createImageBitmap(new ImageData(data, width, height)) };
    });
}

export const HYBRID_DEM_TILES = ['hybrid-dem://{z}/{x}/{y}'];

/**
 * Hasta dónde HAY relieve, como dato y no como número suelto.
 *
 * Vive aquí, junto al protocolo que sirve esos tiles, porque es una propiedad
 * DE LOS DATOS: los PMTiles del estado van de z6 a z13 (cabecera comprobada) y
 * la fuente en línea no pide por debajo de z10 porque Yucatán es plano y entre
 * z6 y z9 se descargaban decenas de teselas para no enseñar ningún desnivel.
 *
 * ── Por qué se exporta ──────────────────────────────────────────────────────
 * Estaba escrito a mano dentro de MapView.jsx, y quien consulta la elevación
 * del punto tocado no tenía forma de saberlo: el mapa abre en zoom 8 y permite
 * bajar hasta 7, o sea POR DEBAJO de su propio relieve, y cada toque ahí se
 * leía como agua.
 *
 * Quien pregunte "¿puedo esperar elevación aquí?" tiene que mirar este dato,
 * no adivinarlo. `hayRelieveEn(zoom)` es justo esa pregunta.
 */
export const ZOOM_DEM = { min: 10, max: 13 };

/** ¿A este zoom existe relieve que consultar? Ver `ZOOM_DEM`. */
export const hayRelieveEn = (zoom) => zoom >= ZOOM_DEM.min;

// ── Elevación de un punto, SIN el mesh 3D ───────────────────────────────
//
// `map.queryTerrainElevation()` (lo que se usaba antes) exige que
// `map.setTerrain()` esté activo — pregunta a la malla 3D ya construida.
// El relieve 3D real está desactivado en todas partes ahora (pedido
// explícito: el hillshade da la impresión de relieve sin inclinar el
// terreno de verdad), así que esa consulta siempre devolvería null.
//
// Esto resuelve la MISMA elevación por otro camino: pide el tile DEM del
// punto (`teselaElevacion`, el híbrido Yucatán/Terrarium de arriba —
// ni siquiera hace falta que MapLibre lo tenga cargado, es una petición
// aparte) y decodifica el píxel exacto a mano — mismo formato Terrain-RGB
// (mapbox) que ya decodifica doselSuperficie.js bajo
// el mismo nombre de función, duplicado aquí por el mismo motivo que el
// resto de este archivo: nadie importa nada de nadie entre estos módulos.
//
// Es ASÍNCRONA (una descarga + decodificación de imagen, no una consulta a
// una malla ya en memoria) — a diferencia de `queryTerrainElevation`, que
// era síncrona. Pensada para UN punto a la vez (el readout de coordenadas),
// no para un bucle de validación en caliente durante un arrastre — ahí la
// latencia de red sí importaría.
const BASE_MAPBOX = -10000;
const INTERVAL_MAPBOX = 0.1;
const decodeMapbox = (r, g, b) => BASE_MAPBOX + (r * 65536 + g * 256 + b) * INTERVAL_MAPBOX;

export async function elevacionEnPunto(lng, lat, z = ZOOM_DEM.max) {
    const n = 2 ** z;
    const x = ((lng + 180) / 360) * n;
    const latRad = (lat * Math.PI) / 180;
    const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
    const tileX = Math.floor(x);
    const tileY = Math.floor(y);

    let tesela;
    try {
        tesela = await teselaElevacion(z, tileX, tileY);
    } catch {
        return null;
    }
    if (!tesela) return null;
    if (tesela.bytes) {
        const [r, g, b] = await pixelEn(tesela.bytes, x - tileX, y - tileY);
        return decodeMapbox(r, g, b);
    }
    const { data, width, height } = tesela.pixeles;
    const px = Math.min(width - 1, Math.floor((x - tileX) * width));
    const py = Math.min(height - 1, Math.floor((y - tileY) * height));
    const i = (py * width + px) * 4;
    return decodeMapbox(data[i], data[i + 1], data[i + 2]);
}
