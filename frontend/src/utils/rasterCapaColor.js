// Capa de datos GIS (irradiación/precipitación/ET0/evaporación/nivel
// freático/aptitud) como TINTE DE COLOR PLANO — 2D, no relieve.
//
// Historial (por si se retoma el relieve más adelante): esto empezó como
// celdas GeoJSON extruidas (`fill-extrusion`, un "cubo 3D por chunk"), pasó
// a fusionarse en el propio DEM del terreno (ladera continua, tipo
// montaña, el criterio DTM+dato=DSM que llegó a usar la vegetación) y ahora
// vuelve a 2D a pedido. Este archivo YA NO toca `terrain`/hillshade en
// absoluto: es una fuente `raster` normal, plana, independiente del relieve
// que el mapa muestre debajo.
//
// La mitad "pesada" de la versión anterior —pedir el DEM, decodificar su
// PNG, sumarle el bulto, re-codificarlo— desapareció entera: ya no hace
// falta ninguna de las dos, así que cambiar de variable o prenderla/apagarla
// nunca más dispara una recarga de terreno (antes sí, con esas laderas).
// Lo único que queda por tile es: máscara de Yucatán (cacheada, ver
// mascaraTile) + interpolación bilineal sobre la grilla + un color por
// píxel — la parte barata de siempre.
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
import { obtenerCapaRaster } from './gisRasterDatos';
import { RAMPAS, colorEnStops, rampaDeClave } from './rasterColorRampas';
import { perfEvento } from './perfLog';
import { pointInFeature } from './geo';

// ¿El punto cae donde la capa se pinta? La misma frontera que la máscara de
// abajo: el valor que se ENSEÑA (cursor, banderitas) no puede salir donde
// no hay nada pintado. Sin esto salían valores sobre el mar (reportado):
// `muestraGrilla` fuera de su recuadro repite el de la orilla.
export const dentroDeYucatan = (lng, lat) => pointInFeature(lng, lat, yucatanFrontera);

// MapLibre espera una imagen para una fuente `type: 'raster'`, no
// `{ data: null }` — con null el tile queda "pendiente" para siempre y
// `isSourceLoaded` nunca pasa a true (ver utils/dosel.js). Un bitmap
// transparente de 1 px es "sin dato" y cierra la tesela, sin codificar nada.
const transparente = () => createImageBitmap(new ImageData(1, 1));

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
export function mascaraTile(z, x, y) {
    const clave = `${z}/${x}/${y}`;
    if (cacheMascara.has(clave)) return cacheMascara.get(clave);

    const origenX = x * 256, origenY = y * 256;
    const lienzo = new OffscreenCanvas(256, 256);
    // CPU: se lee de vuelta con getImageData (ver utils/pixelesImagen.js).
    const ctx = lienzo.getContext('2d', { willReadFrequently: true });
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
    // A UMBRAL y no tal cual: en Safari de iOS 26 y en Brave la lectura del
    // lienzo trae ruido (±1), y un píxel de fuera con alfa 1 dejaba de ser 0
    // y se pintaba fuera de Yucatán. El borde suavizado se redondea.
    for (let p = 0; p < mascara.length; p++) mascara[p] = rgba[p * 4 + 3] > 127 ? 255 : 0;
    cacheMascara.set(clave, mascara);
    if (cacheMascara.size > 4000) cacheMascara.delete(cacheMascara.keys().next().value);
    return mascara;
}

export function pixelALngLat(z, x, y, px, py, ancho, alto) {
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
// fraccionario de columna/fila. Esto es lo que hace que el color se lea
// como un degradado continuo entre las ~800 celdas reales y no como un
// mosaico de cuadros: cada píxel se mezcla entre sus 4 celdas vecinas.
// Exportada: MapView.jsx la reutiliza para el valor bajo el cursor (la
// insignia que sigue al mouse) y MapPage.jsx para el valor del punto tocado
// (el chip nuevo en el panel de coordenadas) — MISMA interpolación que
// pinta el color, así que lo que se lee siempre coincide con lo que se ve.
export function muestraGrilla(grid, lon, lat) {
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

export function registrarProtocoloRasterColor() {
    if (registrado) return;
    registrado = true;

    maplibregl.addProtocol('raster-capa-color', async (params) => {
        const m = params.url.match(/raster-capa-color:\/\/([a-z0-9_]+)\/(\d+)\/(\d+)\/(\d+)/);
        // `?ind=<rampa>`: la rampa del tema industrial (rasterColorRampas.js).
        const ind = params.url.match(/[?&]ind=([0-9a-fA-F_]+)/)?.[1] ?? null;
        if (!m) throw new Error(`URL de raster-capa-color inválida: ${params.url}`);
        const [, dimId, zs, xs, ys] = m;
        const z = Number(zs), x = Number(xs), y = Number(ys);

        const t0 = performance.now();
        const traza = { [`${dimId} vacías`]: true };
        try {
            const capa = await obtenerCapaRaster(dimId);
            if (!capa?.grid) return { data: await transparente() };
            delete traza[`${dimId} vacías`];
            traza[dimId] = true;
            traza[`${dimId} bytes`] = 256 * 256 * 4;
            const mascara = mascaraTile(z, x, y);

            const stops = ind ? rampaDeClave(ind) : (RAMPAS[dimId] || RAMPAS.aptitud);
            const ancho = 256, alto = 256;
            const img = new ImageData(ancho, alto);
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
                    const [r, g, b] = colorEnStops(stops, t);
                    // Alpha PLENO dentro de Yucatán: la mezcla con el
                    // satélite/etiquetas de abajo la decide la propiedad
                    // `raster-opacity` de la capa (el slider de opacidad de
                    // Preferencias), no un cálculo por píxel aquí — así
                    // "ocupa toda la superficie" sin degradados sorpresa
                    // cerca del borde.
                    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
                }
            }
            // Directo a ImageBitmap: antes se codificaba un PNG aquí, en el
            // hilo principal, para que MapLibre lo decodificara otra vez.
            return { data: await createImageBitmap(img) };
        } finally {
            perfEvento('teselas', performance.now() - t0, traza);
        }
    });
}

/** `claveIndustrial`: la rampa del tema industrial (o nada). Va en la URL para que
 *  cambiar de tema pida teselas nuevas en vez de reusar las cacheadas. */
export const rasterColorTiles = (dimensionId, claveIndustrial = null) => [
    `raster-capa-color://${dimensionId}/{z}/{x}/{y}${claveIndustrial ? `?ind=${claveIndustrial}` : ''}`,
];
