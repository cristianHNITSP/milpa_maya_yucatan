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
import { registrarSolicitud, registrarResuelto, registrarFallido } from './progresoCarga';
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

// ── Las clases de WorldCover v200 ───────────────────────────────────────
//
// `color` en null = NO se pinta, a propósito. Tres motivos distintos:
//
//   · Tree cover (10): ya lo pinta la capa de dosel, con su relieve y su
//     sombreado. Teñir encima solo lo oscurecería.
//   · Built-up (50): restricción explícita — las carreteras, banquetas y
//     techos NO se tocan. Es justo lo que el usuario pidió proteger al
//     estirar cualquier cosa sobre el suelo.
//   · Agua (80), humedal (90) y manglar (95): ya tienen sus propias capas
//     (31_agua.pmtiles / 31_humedal.pmtiles) con geometría vectorial real,
//     que es mejor dato que un ráster de 10 m. Duplicarlas aquí solo
//     produciría dos tonos peleándose en el mismo píxel.
//
// Los colores de los que SÍ se pintan son fríos y desaturados a propósito:
// el blanco cal y el pardo arcilla están ocupados por los edificios (--map-ciudad-edificio-*) y el fondo de
// ciudad (#ece6d8), y ya costó una ronda que la banda baja del dosel
// chocara justo contra ellos (ver la nota de `colorNatural` en dosel.js).
// Estos tonos caen del lado verde/oliva de la temperatura de color, así que
// se leen como vegetación baja y no como una manzana urbana.
export const CLASES_USO_SUELO = {
    10: { nombre: 'Selva / arbolado', color: null },
    20: { nombre: 'Matorral', color: [128, 140, 70] },
    30: { nombre: 'Pastizal', color: [222, 196, 92] },
    40: { nombre: 'Agrícola', color: [196, 142, 84] },
    50: { nombre: 'Construido', color: null },
    60: { nombre: 'Suelo desnudo', color: [206, 170, 120] },
    70: { nombre: 'Nieve/hielo', color: null },
    80: { nombre: 'Agua', color: null },
    90: { nombre: 'Humedal herbáceo', color: null },
    95: { nombre: 'Manglar', color: null },
    100: { nombre: 'Musgo/liquen', color: null },
};

// Opacidad del tinte. Bastante más bajo que el del dosel (120) a propósito:
// esto es un lavado sobre superficies GRANDES y continuas, no un acento
// sobre bultos sueltos. A 90 el tono cambia de forma clara sin tapar la
// textura del mapa base debajo.
// Subido de 90 a 145. A 90 (35 %) el lavado era tan tenue sobre el suelo
// claro del estilo que no se distinguía del fondo — reportado como "tampoco
// veo que pintaste una capa de pradera o lo hiciste visible", con la capa ya
// conectada, la ruta sirviendo 206 y las teselas decodificando bien. Un
// lavado que no se ve es lo mismo que no tenerlo.
// Reportado: "no veo las zonas de praderas en el mapa". La capa sí pintaba
// (17 % de píxeles teñidos en el pulso), pero con alfa 145 y tonos oliva
// claros el pastizal quedaba a ΔE 9-16 del fondo y del dosel bajo: por debajo
// de lo que el ojo separa como zona. Con alfa 205 y la paleta de arriba queda a
// ΔE ≥ 25 (medido en __pruebas__/uso_suelo.check.mjs).
export const ALPHA_USO_SUELO = 205;

/** El código de clase de un pixel ya decodificado, o 0 si es nodata. */
function claseDe(r, g, b) {
    // `decodeAltura` aplica base+interval del formato compartido; aquí el
    // número que sale ES el código de clase (ver la nota de cabecera).
    const v = Math.round(decodeAltura(r, g, b));
    return CLASES_USO_SUELO[v] ? v : 0;
}

async function pngTransparente() {
    // Mismo motivo que en dosel.js: para una fuente raster, MapLibre espera
    // bytes reales o un error lanzado. Con `null` el tile queda pendiente
    // para siempre y la fuente nunca llega a `isSourceLoaded`.
    const vacio = new OffscreenCanvas(256, 256);
    vacio.getContext('2d');
    return (await vacio.convertToBlob({ type: 'image/png' })).arrayBuffer();
}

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

    maplibregl.addProtocol('uso-suelo-color', async (params) => {
        const m = params.url.match(/uso-suelo-color:\/\/(\d+)\/(\d+)\/(\d+)/);
        if (!m) throw new Error(`URL de uso-suelo-color inválida: ${params.url}`);
        const [z, x, y] = [Number(m[1]), Number(m[2]), Number(m[3])];

        registrarSolicitud();
        cuenta.pedidas++;
        let bytes = 0;
        try {
            // Por encima del zoom del archivo no hay nada que pedir. Devolver
            // transparente (en vez de dejar que el PMTiles falle) evita
            // marcar la capa como caída por algo que es normal.
            if (z > ZOOM_MAX) {
                cuenta.fueraDeZoom++;
                const data = await pngTransparente();
                bytes = data.byteLength;
                return { data };
            }

            const tile = await teselaUsoSuelo(z, x, y).catch(() => {
                cuenta.falladas++;
                registrarFallido();
                avisarCapaCaida('31_usosuelo.pmtiles');
                return null;
            });
            if (!tile) {
                cuenta.sinTesela++;
                const data = await pngTransparente();
                bytes = data.byteLength;
                return { data };
            }

            const bitmap = await createImageBitmap(new Blob([tile.data]));
            const lienzo = new OffscreenCanvas(bitmap.width, bitmap.height);
            const ctx = lienzo.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(bitmap, 0, 0);
            bitmap.close();

            const img = ctx.getImageData(0, 0, lienzo.width, lienzo.height);
            const d = img.data;
            cuenta.pintadas++;
            cuenta.pxTotal += d.length / 4;
            for (let i = 0; i < d.length; i += 4) {
                const clase = claseDe(d[i], d[i + 1], d[i + 2]);
                const color = CLASES_USO_SUELO[clase]?.color;
                if (!color) {
                    // Sin color = esta clase la pinta otra capa (o no se
                    // pinta nunca). Transparente, no negro.
                    d[i + 3] = 0;
                    continue;
                }
                [d[i], d[i + 1], d[i + 2]] = color;
                d[i + 3] = ALPHA_USO_SUELO;
                cuenta.pxTenidos++;
            }
            ctx.putImageData(img, 0, 0);

            const data = await (await lienzo.convertToBlob({ type: 'image/png' })).arrayBuffer();
            bytes = data.byteLength;
            return { data };
        } catch (err) {
            registrarFallido();
            avisarCapaCaida('31_usosuelo.pmtiles');
            throw err;
        } finally {
            registrarResuelto(bytes);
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

    const bitmap = await createImageBitmap(new Blob([tile.data]));
    const lienzo = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = lienzo.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();

    // Pixel exacto dentro de la tesela: la fracción que le sobra a la
    // conversión de arriba, escalada al ancho real del tile.
    const fx = ((lng + 180) / 360) * n - x;
    const fy = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n - y;
    const px = Math.min(lienzo.width - 1, Math.max(0, Math.floor(fx * lienzo.width)));
    const py = Math.min(lienzo.height - 1, Math.max(0, Math.floor(fy * lienzo.height)));

    const [r, g, b] = ctx.getImageData(px, py, 1, 1).data;
    const clase = claseDe(r, g, b);
    if (!clase) return null;
    return { clase, nombre: CLASES_USO_SUELO[clase].nombre };
}
