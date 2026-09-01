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
// de dónde salió cada tile. La conversión de píxeles usa OffscreenCanvas
// (decodificación/codificación de PNG nativa del navegador — funciona igual
// en Capacitor, que es solo un WebView).
import maplibregl from 'maplibre-gl';
import { PMTiles } from 'pmtiles';
import { relieveEstadoUrl } from './relieveConfig';
import { registrarSolicitud, registrarResuelto, registrarFallido } from './progresoCarga';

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

const decodeTerrarium = (r, g, b) => r * 256 + g + b / 256 - 32768;

// Misma fórmula que backend/scripts/inegi_cem.py (rio-rgbify -b -10000 -i 0.1).
const BASE = -10000;
const INTERVAL = 0.1;
function encodeMapbox(elevation) {
    const valor = Math.round((elevation - BASE) / INTERVAL);
    return [Math.floor(valor / 65536) % 256, Math.floor(valor / 256) % 256, valor % 256];
}

// Un reintento, y solo uno.
//
// El proveedor devuelve 502 de vez en cuando —comprobado: dieciséis teselas
// simultáneas dan 200, y aun así en el registro del navegador aparecían
// varias con 502— y una tesela de relieve perdida deja un escalón en el
// terreno que no se recupera hasta que se vuelve a pasar por ahí.
//
// Con espera: repetir en el mismo instante contra un servidor que acaba de
// cortar la conexión es pedirle el mismo corte. Y uno solo: si falla dos
// veces seguidas, insistir más solo alarga la carga del mapa, y el respaldo
// es seguir sin esa tesela.
const REINTENTO_MS = 400;

async function pedirTesela(url) {
    const res = await fetch(url);
    if (res.ok) return res;
    // 5xx es del servidor y puede ser pasajero; un 404 es que esa tesela no
    // existe y volver a pedirla da exactamente lo mismo.
    if (res.status < 500) return null;
    await new Promise((r) => { setTimeout(r, REINTENTO_MS); });
    const otra = await fetch(url);
    return otra.ok ? otra : null;
}

async function terrariumComoMapbox(z, x, y) {
    const res = await pedirTesela(TERRARIUM_URL(z, x, y));
    if (!res) return null;
    const bitmap = await createImageBitmap(await res.blob());
    const lienzo = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = lienzo.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
        const elev = decodeTerrarium(d[i], d[i + 1], d[i + 2]);
        const [r, g, b] = encodeMapbox(elev);
        d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return (await lienzo.convertToBlob({ type: 'image/png' })).arrayBuffer();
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

// Resuelve el PNG terrain-rgb (ya en formato mapbox) para un tile de elevación
// real, sea de nuestro PMTiles de Yucatán o del respaldo Terrarium re-codificado
// — la MISMA decisión que usa el protocolo 'hybrid-dem' de abajo. Se exporta
// aparte (utils/relieveVegetacion.js la reutiliza para fusionar altura de dosel
// sobre elevación real) para no duplicar el fallback online/offline ni el
// chequeo de las 4 esquinas del tile contra los bounds reales — es la única
// pieza de este archivo que otro módulo necesita, el resto queda privado.
export async function resolverTileElevacion(z, x, y) {
    registrarSolicitud();
    let bytes = 0;
    try {
        await asegurarPMTiles();
        if (boundsListos && tileDentroDeBounds(z, x, y, boundsListos)) {
            const tile = await yucatanPM.getZxy(z, x, y);
            if (tile) {
                bytes = tile.data.byteLength;
                return tile.data;
            }
        }
        const data = await terrariumComoMapbox(z, x, y);
        bytes = data?.byteLength || 0;
        return data;
    } catch (err) {
        registrarFallido();
        throw err;
    } finally {
        registrarResuelto(bytes);
    }
}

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
        const data = await resolverTileElevacion(Number(m[1]), Number(m[2]), Number(m[3]));
        return { data };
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
 * Estaba escrito a mano dentro de MapView.jsx, y MapPage.jsx —que es quien
 * BLOQUEA la pantalla esperando a que el DEM responda— no tenía forma de
 * saberlo. El resultado fue el fallo que esto viene a cerrar: el mapa abre en
 * zoom 8 y permite bajar hasta 7, o sea POR DEBAJO de su propio relieve, así
 * que `queryTerrainElevation` no resolvía nunca, la pantalla se quedaba
 * bloqueada medio minuto y cada toque se leía como agua.
 *
 * Quien pregunte "¿puedo esperar elevación aquí?" tiene que mirar este dato,
 * no adivinarlo. `hayRelieveEn(zoom)` es justo esa pregunta.
 */
export const ZOOM_DEM = { min: 10, max: 13 };

/** ¿A este zoom existe relieve que consultar? Ver `ZOOM_DEM`. */
export const hayRelieveEn = (zoom) => zoom >= ZOOM_DEM.min;
