// Capa de datos GIS (irradiación/precipitación/ET0/evaporación/nivel
// freático/aptitud) como RELIEVE REAL, no como cubos discretos.
//
// Primer intento (descartado): una celda GeoJSON por cuadro de la grilla,
// extruida con `fill-extrusion` — un "cubo 3D por chunk". Se veía bien de
// cerca pero era, literalmente, eso: prismas planos de paredes verticales,
// nunca una ladera. Pedido explícito: relieve tipo MONTAÑA, continuo.
//
// La técnica correcta para eso ya existe en este mismo proyecto:
// utils/relieveVegetacion.js fusiona la altura de dosel al DEM real para
// que MapLibre construya la malla 3D con los bultos ya integrados — DTM +
// CHM = DSM. Aquí es la misma idea con una tercera fuente: DTM + "bulto de
// dato climático" = una superficie que MapLibre ilumina y sombrea con su
// PROPIO hillshade — relieve de verdad, con laderas, no escalones.
//
// Dos tiles por z/x/y, como dosel/terreno hoy:
//   · raster-relieve-dem://   — terrain-rgb: elevación real + bulto (geometría)
//   · raster-relieve-color:// — RGBA: tinte de color por valor (lo que se ve)
//
// El bulto es continuo porque se muestrea con INTERPOLACIÓN BILINEAL sobre
// la grilla cruda de ~800 celdas que ya manda el backend (metadata.grid,
// ver utils/gisRasterDatos.js) — cada píxel del DEM (hasta 256×256 por
// tile) cae entre cuatro centros de celda reales y se mezcla suave entre
// ellos, en vez de heredar el valor plano de "su" celda.
//
// El recorte a Yucatán (no la península) se hace AQUÍ, píxel por píxel,
// contra el mismo polígono real que ya usa pages/MapPage.jsx para validar
// los toques del usuario — un solo lugar de verdad para esa frontera. Por
// rendimiento no se hace un point-in-polygon por píxel (65536 por tile,
// carísimo con un contorno de ~7000 vértices): se RASTERIZA el polígono una
// vez por tile con Canvas (fillStyle + fill(), acelerado por hardware) y el
// resultado se cachea — ver mascaraTile().
import maplibregl from 'maplibre-gl';
import yucatanFrontera from '../pages/data/yucatan-frontera.json';
import { resolverTileElevacion } from './relieveHybrid';
import { obtenerCapaRaster } from './gisRasterDatos';
import { colorEnRampa, ALTURA_BUMP_MAX_M } from './rasterColorRampas';
import { registrarSolicitud, registrarResuelto } from './progresoCarga';

// Misma fórmula que el resto del terreno (backend/scripts/inegi_cem.py,
// relieveHybrid.js, relieveVegetacion.js) — el tile fusionado tiene que
// quedar codificado EXACTO igual que uno de terreno normal.
const BASE = -10000;
const INTERVAL = 0.1;
function encodeMapbox(elevacion) {
    const valor = Math.round((elevacion - BASE) / INTERVAL);
    return [Math.floor(valor / 65536) % 256, Math.floor(valor / 256) % 256, valor % 256];
}
const decodeMapbox = (r, g, b) => BASE + (r * 65536 + g * 256 + b) * INTERVAL;

async function decodificarPng(buffer) {
    const bitmap = await createImageBitmap(new Blob([buffer]));
    const lienzo = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = lienzo.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
}

// Para una fuente `type: 'raster'` (el tinte de color, no el DEM) MapLibre
// espera bytes de imagen reales, no `{ data: null }` — con null el tile
// queda "pendiente" para siempre en el tracking interno de la fuente y
// `isSourceLoaded` nunca pasa a true (mismo bug ya documentado y corregido
// en utils/dosel.js). Un PNG transparente es equivalente a "sin dato" pero
// sí es una respuesta que MapLibre da por cerrada.
async function pngTransparente() {
    const vacio = new OffscreenCanvas(256, 256);
    vacio.getContext('2d');
    return (await vacio.convertToBlob({ type: 'image/png' })).arrayBuffer();
}

// ── Máscara "¿este píxel cae en Yucatán?" ───────────────────────────────
// Se cachea por tile (z/x/y): la frontera nunca cambia, así que solo se
// rasteriza una vez sin importar cuántas veces se remonte la capa o cambie
// la dimensión activa.
function lngLatAPixelGlobal(lon, lat, z) {
    const n = 2 ** z;
    const mundoPx = n * 256;
    const x = ((lon + 180) / 360) * mundoPx;
    const latRad = (lat * Math.PI) / 180;
    const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * mundoPx;
    return [x, y];
}

const ANILLOS = (() => {
    const geom = yucatanFrontera.geometry;
    const polys = geom.type === 'MultiPolygon' ? geom.coordinates : [geom.coordinates];
    return polys.flat(); // lista plana de anillos [ [lng,lat], ... ]
})();

const cacheMascara = new Map();
function mascaraTile(z, x, y) {
    const clave = `${z}/${x}/${y}`;
    if (cacheMascara.has(clave)) return cacheMascara.get(clave);

    const origenX = x * 256, origenY = y * 256;
    const lienzo = new OffscreenCanvas(256, 256);
    const ctx = lienzo.getContext('2d');
    ctx.beginPath();
    for (const anillo of ANILLOS) {
        const [px0, py0] = lngLatAPixelGlobal(anillo[0][0], anillo[0][1], z);
        ctx.moveTo(px0 - origenX, py0 - origenY);
        for (let i = 1; i < anillo.length; i++) {
            const [px, py] = lngLatAPixelGlobal(anillo[i][0], anillo[i][1], z);
            ctx.lineTo(px - origenX, py - origenY);
        }
        ctx.closePath();
    }
    ctx.fillStyle = '#fff';
    // 'evenodd': no depende del sentido de giro de cada anillo (islas y
    // huecos mezclados en el mismo GeoJSON) — cuenta cruces, no orientación.
    ctx.fill('evenodd');

    const rgba = ctx.getImageData(0, 0, 256, 256).data;
    const mascara = new Uint8Array(256 * 256);
    for (let p = 0; p < mascara.length; p++) mascara[p] = rgba[p * 4 + 3]; // canal alpha
    cacheMascara.set(clave, mascara);
    if (cacheMascara.size > 4000) cacheMascara.delete(cacheMascara.keys().next().value);
    return mascara;
}

function pixelALngLat(z, x, y, px, py, ancho, alto) {
    const n = 2 ** z;
    const fx = x + (px + 0.5) / ancho;
    const fy = y + (py + 0.5) / alto;
    const lon = (fx / n) * 360 - 180;
    const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * fy) / n)));
    return [lon, (latRad * 180) / Math.PI];
}

// ── Muestreo bilineal de la grilla cruda ────────────────────────────────
// Centros de celda en `lonMin + res/2 + i*res` (idéntico a make_grid() del
// backend, ver _helpers.py) — de ahí el -0.5 al convertir lon/lat a índice
// fraccionario de columna/fila.
function muestraGrilla(grid, lon, lat) {
    if (!grid) return null;
    const { ancho, alto, valores, lonMin, latMin, res } = grid;
    const fx = (lon - lonMin) / res - 0.5;
    const fy = (lat - latMin) / res - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const en = (xx, yy) => {
        const cx = Math.min(ancho - 1, Math.max(0, xx));
        const cy = Math.min(alto - 1, Math.max(0, yy));
        const v = valores[cy * ancho + cx];
        return v == null ? null : v;
    };
    const a = en(x0, y0), b = en(x0 + 1, y0), c = en(x0, y0 + 1), d = en(x0 + 1, y0 + 1);
    if (a == null || b == null || c == null || d == null) return null;
    return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
}

let registrado = false;

export function registrarProtocoloRasterRelieve() {
    if (registrado) return;
    registrado = true;

    maplibregl.addProtocol('raster-relieve-dem', async (params) => {
        const m = params.url.match(/raster-relieve-dem:\/\/([a-z0-9_]+)\/(\d+)\/(\d+)\/(\d+)/);
        if (!m) throw new Error(`URL de raster-relieve-dem inválida: ${params.url}`);
        const [, dimId, zs, xs, ys] = m;
        const z = Number(zs), x = Number(xs), y = Number(ys);

        registrarSolicitud();
        let bytes = 0;
        try {
            const [demBuf, capa] = await Promise.all([
                resolverTileElevacion(z, x, y),
                obtenerCapaRaster(dimId),
            ]);
            if (!demBuf || !capa?.grid) return { data: null };
            const mascara = mascaraTile(z, x, y);

            const demImg = await decodificarPng(demBuf);
            const ancho = demImg.width, alto = demImg.height;
            const out = new OffscreenCanvas(ancho, alto);
            const ctx = out.getContext('2d');
            const outImg = ctx.createImageData(ancho, alto);
            const dd = demImg.data, salida = outImg.data;

            for (let py = 0; py < alto; py++) {
                for (let px = 0; px < ancho; px++) {
                    const p = py * ancho + px;
                    const i = p * 4;
                    const elevacion = decodeMapbox(dd[i], dd[i + 1], dd[i + 2]);
                    let bulto = 0;
                    if (mascara[p] > 0) {
                        const [lon, lat] = pixelALngLat(z, x, y, px, py, ancho, alto);
                        const valor = muestraGrilla(capa.grid, lon, lat);
                        if (valor != null) {
                            const t = capa.max > capa.min ? (valor - capa.min) / (capa.max - capa.min) : 0.5;
                            bulto = t * ALTURA_BUMP_MAX_M;
                        }
                    }
                    const [r, g, b] = encodeMapbox(elevacion + bulto);
                    salida[i] = r; salida[i + 1] = g; salida[i + 2] = b; salida[i + 3] = 255;
                }
            }
            ctx.putImageData(outImg, 0, 0);
            const data = await (await out.convertToBlob({ type: 'image/png' })).arrayBuffer();
            bytes = data.byteLength;
            return { data };
        } finally {
            registrarResuelto(bytes);
        }
    });

    maplibregl.addProtocol('raster-relieve-color', async (params) => {
        const m = params.url.match(/raster-relieve-color:\/\/([a-z0-9_]+)\/(\d+)\/(\d+)\/(\d+)/);
        if (!m) throw new Error(`URL de raster-relieve-color inválida: ${params.url}`);
        const [, dimId, zs, xs, ys] = m;
        const z = Number(zs), x = Number(xs), y = Number(ys);

        registrarSolicitud();
        let bytes = 0;
        try {
            const capa = await obtenerCapaRaster(dimId);
            if (!capa?.grid) {
                const data = await pngTransparente();
                bytes = data.byteLength;
                return { data };
            }
            const mascara = mascaraTile(z, x, y);

            const ancho = 256, alto = 256;
            const out = new OffscreenCanvas(ancho, alto);
            const ctx = out.getContext('2d');
            const img = ctx.createImageData(ancho, alto);
            const d = img.data;

            for (let py = 0; py < alto; py++) {
                for (let px = 0; px < ancho; px++) {
                    const p = py * ancho + px;
                    const i = p * 4;
                    if (mascara[p] === 0) { d[i + 3] = 0; continue; } // fuera de Yucatán: transparente
                    const [lon, lat] = pixelALngLat(z, x, y, px, py, ancho, alto);
                    const valor = muestraGrilla(capa.grid, lon, lat);
                    if (valor == null) { d[i + 3] = 0; continue; }
                    const t = capa.max > capa.min ? (valor - capa.min) / (capa.max - capa.min) : 0.5;
                    const [r, g, b] = colorEnRampa(dimId, t);
                    // Alpha PLENO dentro de Yucatán: la mezcla con el
                    // satélite/etiquetas de abajo la decide la propiedad
                    // `raster-opacity` de la capa (el slider de opacidad de
                    // Preferencias), no un cálculo por píxel aquí — así
                    // "ocupa toda la superficie" sin degradados sorpresa
                    // cerca del borde.
                    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
                }
            }
            ctx.putImageData(img, 0, 0);
            const data = await (await out.convertToBlob({ type: 'image/png' })).arrayBuffer();
            bytes = data.byteLength;
            return { data };
        } finally {
            registrarResuelto(bytes);
        }
    });
}

export const rasterRelieveDemTiles = (dimensionId) => [`raster-relieve-dem://${dimensionId}/{z}/{x}/{y}`];
export const rasterRelieveColorTiles = (dimensionId) => [`raster-relieve-color://${dimensionId}/{z}/{x}/{y}`];
