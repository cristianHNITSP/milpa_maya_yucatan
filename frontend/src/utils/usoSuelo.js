// Uso de suelo / cobertura terrestre — ESA WorldCover v200 (2021), 10 m.
// Ver backend/scripts/uso_suelo.py para de dónde sale el archivo.
//
// ── Qué problema resuelve, y por qué el dosel no podía ──────────────────
//
// El raster de dosel (utils/dosel.js) dice CUÁNTO mide la vegetación. No
// dice QUÉ es. Un pastizal, una carretera, un techo y un estacionamiento
// miden todos 0 m — indistinguibles para él. Por eso
// `opacidadPorAltura` no pinta nada por debajo de 0.5 m: no podía, habría
// teñido de verde las carreteras.
//
// El resultado era que los potreros y praderas —que en Yucatán son una
// parte real del paisaje— salían como suelo vacío, leyéndose igual que
// "aquí faltan datos". Medido sobre el dato real en una ventana de Sierra
// Papacal: 67.9% Tree cover, **19.8% Grassland**, 9.2% Built-up. Una quinta
// parte de esa zona es pastizal genuino, no un hueco.
//
// ── Por qué el valor decodificado NO son metros ─────────────────────────
//
// El archivo usa el MISMO formato Terrain-RGB que el dosel (base=-65792,
// interval=1) porque así se reusa `decodeAltura` y toda la tubería de
// PMTiles ya probada. Pero lo que sale de ahí es el CÓDIGO DE CLASE de
// WorldCover: decodificar 30 significa "Grassland", no "30 metros".
import maplibregl from 'maplibre-gl';
import { decodeAltura } from './doselSuperficie';
import { onPmtilesLocal } from './relieveProtocol';
import { teselaUsoSuelo, usarUsoSueloLocal, esClaveUsoSuelo } from './usoSueloClases';
import { perfEvento } from './perfLog';
import { avisarCapaCaida } from './avisoCapaCaida';

// Las teselas crudas salen de utils/usoSueloClases.js, que también las lee el
// motor de árboles: archivo descargado si existe, red si hay conexión.
onPmtilesLocal((clave, archivo) => {
    if (esClaveUsoSuelo(clave)) usarUsoSueloLocal(clave, archivo);
});

// Zoom máximo real del archivo — ver `--zoom 6..14` en uso_suelo.py: z14 son
// 8.9 m/píxel a la latitud de Yucatán, que es donde la pirámide alcanza al
// dato nativo de 10 m. Pedir más profundo solo gasta ancho de banda.
export const ZOOM_MAX_USO_SUELO = 14;
const ZOOM_MAX = ZOOM_MAX_USO_SUELO;

// Zoom mínimo real del archivo (`--zoom 6..14` en uso_suelo.py).
export const ZOOM_MIN_USO_SUELO = 6;

// La tabla de clases, su opacidad y el tinte viven en utils/tintesRaster.js
// (puro, lo usa el worker que pinta las teselas). Se reexportan aquí porque es
// donde los busca la leyenda.
import { CLASES_USO_SUELO } from './tintesRaster';
import { tinteUsoSueloEnWorker } from './arbolesWorkerPool';
import { transparente } from './dosel';
import { pixelEn } from './pixelesImagen';

export { CLASES_USO_SUELO, ALPHA_USO_SUELO } from './tintesRaster';


let registrado = false;

// Contadores de diagnóstico. Existen porque este módulo falla EN SILENCIO por
// diseño: si el PMTiles no responde o una clase no se reconoce, se devuelve un
// PNG transparente para no marcar la capa como caída por algo normal. Eso está
// bien para el usuario y es un infierno para depurar — "no veo la capa" puede
// ser cualquiera de cinco cosas. Se exponen en `[perf][pulso]`.
const cuenta = {
    pedidas: 0, sinTesela: 0, fueraDeZoom: 0, falladas: 0, pintadas: 0, pxTenidos: 0, pxTotal: 0,
};
export const resumenUsoSuelo = () => (
    `usosuelo ${cuenta.pintadas}/${cuenta.pedidas} teselas`
    + `${cuenta.sinTesela ? `, ${cuenta.sinTesela} sin dato` : ''}`
    + `${cuenta.fueraDeZoom ? `, ${cuenta.fueraDeZoom} fuera de zoom` : ''}`
    + `${cuenta.falladas ? `, ${cuenta.falladas} FALLADAS` : ''}`
    + `${cuenta.pxTotal ? `, ${((cuenta.pxTenidos / cuenta.pxTotal) * 100).toFixed(0)} % de píxel teñido` : ''}`
);

/** Registra el protocolo `uso-suelo-color://{z}/{x}/{y}`. Idempotente.
 *
 * `maplibregl` se importa, no se recibe por parámetro. Lo recibía, y era el
 * único de los seis protocolos del proyecto que lo hacía (ver dosel.js,
 * agua.js, calles.js…): llamarlo como se llama a los demás —sin argumento—
 * habría reventado con un TypeError al arrancar el mapa. */
export function registrarProtocoloUsoSuelo() {
    if (registrado) return;
    registrado = true;

    maplibregl.addProtocol('uso-suelo-color', async (params, abortController) => {
        const m = params.url.match(/uso-suelo-color:\/\/(\d+)\/(\d+)\/(\d+)/);
        if (!m) throw new Error(`URL de uso-suelo-color inválida: ${params.url}`);
        const [z, x, y] = [Number(m[1]), Number(m[2]), Number(m[3])];

        const t0 = performance.now();
        const traza = {};
        cuenta.pedidas++;
        try {
            // Por encima del zoom del archivo no hay nada que pedir. Devolver
            // transparente (en vez de dejar que el PMTiles falle) evita
            // marcar la capa como caída por algo que es normal.
            if (z > ZOOM_MAX) {
                cuenta.fueraDeZoom++;
                traza['usosuelo fuera de zoom'] = true;
                return { data: await transparente() };
            }

            const tile = await teselaUsoSuelo(z, x, y).catch((err) => {
                cuenta.falladas++;
                traza['usosuelo fallos'] = true;
                avisarCapaCaida('31_usosuelo.pmtiles', err);
                return null;
            });
            if (!tile) {
                cuenta.sinTesela++;
                if (!traza['usosuelo fallos']) traza['usosuelo vacías'] = true;
                return { data: await transparente() };
            }

            // El pintado (decodificar, teñir 65 536 píxeles) va en un worker
            // y vuelve como ImageBitmap: en el hilo principal, con decenas de
            // teselas nuevas al alejar, eran tirones seguros. La tesela ya
            // bajada se transfiere, no se copia.
            // Bytes de la tesela leída (red o disco) y del bitmap para la GPU.
            traza['usosuelo leída bytes'] = tile.data.byteLength;
            const r = await tinteUsoSueloEnWorker(tile.data.slice(0), abortController?.signal);
            traza.usosuelo = true;
            traza['usosuelo bytes'] = r.bitmap.width * r.bitmap.height * 4;
            cuenta.pintadas++;
            cuenta.pxTotal += r.pxTotal;
            cuenta.pxTenidos += r.tenidos;
            return { data: r.bitmap };
        } catch (err) {
            // Una tesela que MapLibre cancela (la cámara ya se fue) no es un
            // fallo de la capa.
            if (err?.name !== 'AbortError') {
                traza['usosuelo fallos'] = true;
                avisarCapaCaida('31_usosuelo.pmtiles', err);
            } else traza['usosuelo canceladas'] = true;
            throw err;
        } finally {
            perfEvento('teselas', performance.now() - t0, traza);
        }
    });
}

export const usoSueloTiles = () => ['uso-suelo-color://{z}/{x}/{y}'];

/**
 * Qué hay en el suelo en un punto — para el chip de lectura al tocar el
 * mapa y, más adelante, para cruzarlo con la nomenclatura del INEGI.
 * Devuelve `{ clase, nombre }` o null si no hay dato.
 */
export async function usoSueloEn(lng, lat) {
    const n = 2 ** ZOOM_MAX;
    const x = Math.floor(((lng + 180) / 360) * n);
    const latRad = (lat * Math.PI) / 180;
    const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);

    const tile = await teselaUsoSuelo(ZOOM_MAX, x, y).catch(() => null);
    if (!tile) return null;

    // Pixel exacto dentro de la tesela: la fracción que le sobra a la
    // conversión de arriba.
    const fx = ((lng + 180) / 360) * n - x;
    const fy = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n - y;
    const [r, g, b] = await pixelEn(tile.data, fx, fy);
    const v = Math.round(decodeAltura(r, g, b));
    const clase = CLASES_USO_SUELO[v] ? v : 0;
    if (!clase) return null;
    return { clase, nombre: CLASES_USO_SUELO[clase].nombre };
}
