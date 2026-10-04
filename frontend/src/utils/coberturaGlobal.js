// Cobertura terrestre FUERA de Yucatán: praderas, cultivo y selva más allá de
// la frontera del estado.
//
// El archivo propio de uso de suelo (ESA WorldCover, utils/usoSuelo.js) y el
// de altura de copa (utils/dosel.js) cubren un RECTÁNGULO alrededor de
// Yucatán (−91.4..−86.5, 18.7..22.6, en su cabecera): entran en Campeche y
// Quintana Roo y se cortan en recto. Más allá el mapa se quedaba en el fondo
// liso (reportado con captura, en las tres bases). Es lo mismo que el relieve resolvió con Terrarium
// (utils/relieveHybrid.js): lo propio dentro, un servicio mundial fuera.
//
// La fuente mundial es la cobertura de 10 m de Impact Observatory, Microsoft
// y Esri (Sentinel-2), pedida como CLASES crudas (`renderingRule: None`) con
// `exportImage` y teñida aquí con los mismos colores de dentro (ver
// `tintarCoberturaGlobal` en utils/tintesRaster.js). Va en una capa DEBAJO
// de las propias: donde el dato propio pinta, tapa a esta.
//
// Solo se pide lo necesario:
//   · `bounds` de la fuente: la península y sus alrededores, no el mundo.
//   · Una tesela ENTERA dentro del rectángulo propio no se pide: ahí manda
//     el archivo propio. Solo bajan las de fuera y las que cruzan su borde.
//   · En las del borde, la parte de dentro se borra (recorte en el worker):
//     sin eso, los árboles de esta capa asomarían bajo el dosel propio, que
//     solo pinta copas de más de 0.5 m.
//
// Antes se recortaba con el contorno del ESTADO, y era un error: entre la
// frontera y el borde del rectángulo pintaban las dos capas, y más allá solo
// esta, con un corte recto que se veía de lejos (medido con captura).
//   · Sin conexión, nada.
import maplibregl from 'maplibre-gl';
import { ENTORNO } from './entorno';
import { cabeceraUsoSueloRed } from './usoSueloClases';
import { tinteCoberturaEnWorker } from './arbolesWorkerPool';
import { transparente } from './dosel';
import { perfEvento } from './perfLog';

// Mismo rango que el uso de suelo propio (6..14): más hondo, MapLibre
// reescala la tesela de z14.
export const ZOOM_MIN_COBERTURA = 6;
export const ZOOM_MAX_COBERTURA = 14;
// La península con Tabasco, Chiapas, el norte de Guatemala y Belice: lo que
// se ve alrededor del estado con la cámara inclinada (con 16° de sur quedaba
// una franja lisa en el horizonte). De lejos son pocas teselas de zoom bajo.
const PENINSULA = [-95.0, 14.5, -86.0, 23.0];

// ── Hasta dónde llega el dato propio ────────────────────────────────────────
// De la cabecera del archivo de uso de suelo (el dosel tiene los mismos
// límites). Si no se puede leer, no se omite nada: mejor pedir de más que
// dejar un hueco.
let cajaPropia = null;
const cajaDatosPropios = () => (cajaPropia ??= cabeceraUsoSueloRed()
    .then((h) => [h.minLon, h.minLat, h.maxLon, h.maxLat])
    .catch(() => null));

const lngDeX = (x, n) => (x / n) * 360 - 180;
const latDeY = (y, n) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;

/** [oeste, sur, este, norte] de la tesela. */
function cajaTesela(z, x, y) {
    const n = 2 ** z;
    return [lngDeX(x, n), latDeY(y + 1, n), lngDeX(x + 1, n), latDeY(y, n)];
}

/** 'dentro' | 'fuera' | 'borde' del rectángulo `propia` [o, s, e, n]. */
export function lugarDeTesela(z, x, y, propia) {
    if (!propia) return 'fuera';
    const [o, s, e, n] = cajaTesela(z, x, y);
    if (o >= propia[0] && e <= propia[2] && s >= propia[1] && n <= propia[3]) return 'dentro';
    if (e <= propia[0] || o >= propia[2] || n <= propia[1] || s >= propia[3]) return 'fuera';
    return 'borde';
}

// El rectángulo propio en píxeles de la tesela (0..256), para recortarlo.
function recorteEnTesela(z, x, y, [o, s, e, n], lado = 256) {
    const t = 2 ** z;
    const px = (lng) => (((lng + 180) / 360) * t - x) * lado;
    const py = (lat) => {
        const φ = (lat * Math.PI) / 180;
        return (((1 - Math.log(Math.tan(φ) + 1 / Math.cos(φ)) / Math.PI) / 2) * t - y) * lado;
    };
    return [new Float32Array([px(o), py(n), px(e), py(n), px(e), py(s), px(o), py(s)])];
}

// La tesela z/x/y como CLASES en crudo (un byte por píxel), en Web Mercator,
// del tamaño exacto de la tesela del mapa.
function urlTesela(z, x, y, lado = 256) {
    const R = 6378137 * Math.PI;
    const t = (2 * R) / 2 ** z;
    const bbox = [-R + x * t, R - (y + 1) * t, -R + (x + 1) * t, R - y * t].map((v) => v.toFixed(2)).join(',');
    const q = new URLSearchParams({
        bbox, bboxSR: '3857', imageSR: '3857', size: `${lado},${lado}`,
        // En CRUDO (un byte por píxel), no PNG: decodificar un PNG lee un
        // lienzo, y en Safari de iOS 26 eso devuelve ruido (ver el worker).
        format: 'bsq', pixelType: 'U8', interpolation: 'RSP_NearestNeighbor',
        renderingRule: '{"rasterFunction":"None"}', f: 'image',
    });
    return `${ENTORNO.COBERTURA_GLOBAL}/exportImage?${q}`;
}

let registrado = false;
export function registrarProtocoloCoberturaGlobal() {
    if (registrado) return;
    registrado = true;
    maplibregl.addProtocol('cobertura-global', async (params, abortController) => {
        const m = params.url.match(/cobertura-global:\/\/(\w+)\/(\d+)\/(\d+)\/(\d+)/);
        if (!m) throw new Error(`URL de cobertura-global inválida: ${params.url}`);
        const [estilo, z, x, y] = [m[1], Number(m[2]), Number(m[3]), Number(m[4])];
        const t0 = performance.now();
        const traza = {};
        try {
            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                traza['cobertura sin red'] = true;
                return { data: await transparente() };
            }
            const propia = await cajaDatosPropios();
            const lugar = lugarDeTesela(z, x, y, propia);
            if (lugar === 'dentro') {
                traza['cobertura omitidas (hay dato propio)'] = true;
                return { data: await transparente() };
            }
            const r = await tinteCoberturaEnWorker(
                urlTesela(z, x, y), estilo, lugar === 'borde' ? recorteEnTesela(z, x, y, propia) : null, abortController?.signal,
            );
            traza[lugar === 'borde' ? 'cobertura frontera' : 'cobertura fuera'] = true;
            return { data: r.bitmap ?? await transparente() };
        } catch (err) {
            if (err?.name === 'AbortError') {
                traza['cobertura canceladas'] = true;
                throw err;
            }
            // Capa de complemento: si el servicio falla, fuera del estado se
            // queda el fondo de antes. No merece un aviso de "capa caída".
            traza['cobertura fallos'] = true;
            return { data: await transparente() };
        } finally {
            perfEvento('teselas', performance.now() - t0, traza);
        }
    });
}

export const fuenteCoberturaGlobal = (estilo) => ({
    type: 'raster',
    tiles: [`cobertura-global://${estilo}/{z}/{x}/{y}`],
    tileSize: 256,
    minzoom: ZOOM_MIN_COBERTURA,
    maxzoom: ZOOM_MAX_COBERTURA,
    bounds: PENINSULA,
    attribution: 'Cobertura fuera de Yucatán &copy; Impact Observatory, Microsoft, Esri',
});
