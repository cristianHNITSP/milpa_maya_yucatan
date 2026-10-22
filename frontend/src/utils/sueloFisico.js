// El suelo de Yucatán PINTADO en el propio mapa (Ciudad 3D y topográfico) como
// TEXTURA: rayas donde domina la arcilla (tierra roja) y puntos donde domina la
// arena (tierra clara). Mismo dato que «Tu terreno» (backend gis/suelo.py,
// ~500 m aquí): aproximado, orienta. Las teselas se piden hasta z19 (ZOOM_MAX_SUELO)
// aunque el dato sea de ~500 m: así las marcas siguen nítidas de cerca (en vez de
// agrandarse y desvanecerse) y se van afinando con el zoom.
//
// ── Cómo convive con la vegetación ──────────────────────────────────────────
// Va ENCIMA del dosel y del uso de suelo, pero como marcas finas y no como
// relleno: no les cambia el color (un relleno por debajo les teñía el dosel y
// chocaba con su leyenda) y se ven las dos a la vez. Debajo de las calles y de
// los rótulos. El pH y otras capas no se pintan así: son solo capas de datos.
//
// Los bytes del backend se leen DIRECTO (sin pasar por un lienzo): en Safari 26
// y Brave el lienzo devuelve los píxeles con ruido.
import maplibregl from 'maplibre-gl';
import { GIS_BASE } from './gisRasterDatos';
import { mascaraTile, pixelALngLat } from './rasterCapaColor';

export {
    PALETA_NATURAL, ETIQUETAS_SUELO, claveDePaleta, paletaSueloIndustrial, marcaDeSuelo,
} from './sueloColores';
import { PALETA_NATURAL, marcaDeSuelo, paletaDeClave, escalaDeSuelo } from './sueloColores';

// ── Los datos, una vez ──────────────────────────────────────────────────────
let promesa = null;
export function cargarSueloFisico() {
    if (!promesa) {
        promesa = fetch(`${GIS_BASE}/suelo/mapa`)
            .then((r) => (r.ok ? r.arrayBuffer() : null))
            .then((buf) => {
                if (!buf) return null;
                const v = new DataView(buf);
                const ancho = v.getUint16(32, true);
                const alto = v.getUint16(34, true);
                return {
                    lon0: v.getFloat64(0, true), dlon: v.getFloat64(8, true),
                    lat0: v.getFloat64(16, true), dlat: v.getFloat64(24, true),
                    ancho, alto,
                    arcilla: new Uint8Array(buf, 36, ancho * alto),
                    arena: new Uint8Array(buf, 36 + ancho * alto, ancho * alto),
                };
            })
            .catch(() => null);
        // Sin red o sin el archivo: se reintenta la próxima vez que se pida.
        promesa.then((d) => { if (!d) promesa = null; });
    }
    return promesa;
}

// Bilineal entre los cuatro píxeles vecinos; null si alguno no tiene dato.
function muestra(d, lon, lat) {
    const fx = (lon - d.lon0) / d.dlon - 0.5;
    const fy = (lat - d.lat0) / d.dlat - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    if (x0 < 0 || y0 < 0 || x0 + 1 >= d.ancho || y0 + 1 >= d.alto) return null;
    const tx = fx - x0, ty = fy - y0;
    const i = y0 * d.ancho + x0;
    const leer = (capa) => {
        const a = capa[i], b = capa[i + 1], c = capa[i + d.ancho], e = capa[i + d.ancho + 1];
        if (a === 255 || b === 255 || c === 255 || e === 255) return null;
        return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + e * tx * ty;
    };
    const arcilla = leer(d.arcilla), arena = leer(d.arena);
    return arcilla == null || arena == null ? null : [arcilla, arena];
}

/** Hasta qué zoom se piden teselas: el del mapa. */
export const ZOOM_MAX_SUELO = 19;

let registrado = false;
export function registrarProtocoloSueloFisico() {
    if (registrado) return;
    registrado = true;
    maplibregl.addProtocol('suelo-fisico', async (params) => {
        const m = params.url.match(/suelo-fisico:\/\/(\d+)\/(\d+)\/(\d+)/);
        if (!m) throw new Error(`URL de suelo-fisico inválida: ${params.url}`);
        const [z, x, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
        const clave = params.url.match(/[?&]p=([0-9a-fA-F_]+)/)?.[1];
        const paleta = clave ? paletaDeClave(clave) : PALETA_NATURAL;
        const datos = await cargarSueloFisico();
        if (!datos) return { data: await createImageBitmap(new ImageData(1, 1)) };
        const mascara = mascaraTile(z, x, y);
        // Tesela de 512 px (la máscara y los datos son de 256): las marcas salen
        // finas y nítidas también con pantalla densa.
        const L = 512;
        const gx0 = x * L, gy0 = y * L;
        // De cerca el patrón se afina (sueloColores.js::escalaDeSuelo).
        const escala = escalaDeSuelo(z);
        const img = new ImageData(L, L);
        const px = img.data;
        for (let cy = 0; cy < 256; cy++) {
            for (let cx = 0; cx < 256; cx++) {
                if (mascara[cy * 256 + cx] === 0) continue; // fuera de Yucatán
                // Un dato por celda de 256 (el suelo, a ~500 m, no varía más
                // fino) y sus cuatro píxeles de 512 con su marca.
                const [lon, lat] = pixelALngLat(z, x, y, cx, cy, 256, 256);
                const v = muestra(datos, lon, lat);
                if (!v) continue;
                for (let dy = 0; dy < 2; dy++) {
                    for (let dx = 0; dx < 2; dx++) {
                        const qx = cx * 2 + dx, py = cy * 2 + dy;
                        // Coordenadas GLOBALES de píxel: así las rayas siguen de una
                        // tesela a la siguiente sin cortarse.
                        const m = marcaDeSuelo(v[0], v[1], gx0 + qx, gy0 + py, paleta, escala);
                        if (!m) continue;
                        const i = (py * L + qx) * 4;
                        px[i] = m[0]; px[i + 1] = m[1]; px[i + 2] = m[2]; px[i + 3] = m[3];
                    }
                }
            }
        }
        return { data: await createImageBitmap(img) };
    });
}

/** `clave`: la paleta industrial (o nada). Va en la URL para pedir teselas nuevas. */
export const sueloFisicoTiles = (clave = null) => [`suelo-fisico://{z}/{x}/{y}${clave ? `?p=${clave}` : ''}`];
