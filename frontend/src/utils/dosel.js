// Altura de dosel (vegetación) — Global Canopy Height Map, ETH Zurich 2020,
// 10m. NO es terreno: 0 = sin copa de árbol (milpa, potrero, urbano, agua),
// >0 = metros de altura de vegetación. Ver backend/scripts/dosel_canopy.py.
//
// Dos usos, un mismo archivo fuente (31_dosel.pmtiles):
//   1. Capa de color: protocolo `dosel-color://` que pinta la SUPERFICIE de
//      copa ya iluminada (ver abajo) — no un tinte plano.
//   2. Consulta puntual: alturaDoselEn(lng, lat) para el chip de lectura al
//      tocar el mapa — MapLibre no deja consultar un raster-dem que no sea
//      el `terrain` activo, así que se lee el pixel directo del PMTiles.
//
// La forma de la copa (relieve + facetas) vive en utils/doselSuperficie.js;
// el pintado, en utils/tintesRaster.js, y corre en el worker de árboles.
import maplibregl from 'maplibre-gl';
import { perfEvento } from './perfLog';
import { avisarCapaCaida } from './avisoCapaCaida';
import {
    doselPM, decodeAltura, SIN_DATO, teselaDosel, usarDoselLocal,
} from './doselSuperficie';
import { onPmtilesLocal } from './relieveProtocol';
// La tesela pintada sale del worker dueño de la tesela (arbolesWorkerPool.js,
// enrutado estable), que comparte la caché de superficie con los árboles. `doselPM` de
// arriba es aparte: una consulta puntual pixel-a-pixel (alturaDoselEn, más
// abajo), no la superficie procesada completa, y no tiene el mismo problema
// de duplicado porque nadie más la pide.
import { tinteDoselEnWorker } from './arbolesWorkerPool';
import { pixelEn } from './pixelesImagen';
import { PALETAS_DOSEL, ALPHA_TOPE, opacidadPorAltura, colorNatural } from './tintesRaster';

// El hilo principal también tiene su copia de doselSuperficie.js (la consulta
// puntual de abajo): se entera de los archivos descargados igual que los
// workers, para que el chip de altura funcione sin conexión.
onPmtilesLocal((clave, archivo) => {
    if (clave === 'estado/dosel' || clave.startsWith('dosel/')) usarDoselLocal(clave, archivo);
});

// Re-exportados por comodidad: este es el módulo "público" del dosel, quien
// lo consume no tiene por qué saber que la superficie vive en otro archivo.
export { doselPM, decodeAltura, SIN_DATO };

// ── Capa de color ────────────────────────────────────────────────────────
// Los cortes (2m, 8m, 20m) separan milpa/acahual bajo de selva mediana y
// selva alta — categorías reales de la vegetación yucateca, no una escala
// arbitraria. La paleta que se USA es 'natural' (tonos oliva/tierra, como se
// ve la selva baja caducifolia en foto aérea): es la que acompaña a los
// árboles 3D, que desde 2026-09 son la única presentación (ver
// utils/doselEstilo.js). 'clasico' (verdes saturados) sigue en
// utils/tintesRaster.js porque el módulo es puro y su prueba la cubre, pero
// ya no hay forma de elegirla desde la app.
//
// El ALPHA ya no es fijo por categoría: se calcula aparte, según cuánto
// levanta el terreno ese pixel (ver opacidadPorAltura).
// Paleta, opacidad y sombreado: utils/tintesRaster.js (puro, lo usa el worker).
export const CATEGORIAS_DOSEL = [
    { alturaEjemplo: 1, label: 'Acahual / milpa en descanso' },
    { alturaEjemplo: 5, label: 'Vegetación baja/mediana' },
    { alturaEjemplo: 14, label: 'Selva mediana' },
    { alturaEjemplo: 25, label: 'Selva alta' },
];

// Verde representativo de la foto satelital de Yucatán. La muestra de la
// leyenda se compone SOBRE este color, no sobre el fondo de la tarjeta.
const VERDE_FOTO = [78, 92, 58];

/**
 * Color de la muestra de la leyenda (components/LeyendaVegetacion.jsx), ya
 * compuesto y OPACO.
 *
 * Antes devolvía el `rgba()` crudo con el alfa del mapa, y la muestra se
 * pintaba sobre el blanco de la tarjeta. Mientras el tinte era casi opaco
 * (alfa 230) daba igual; al bajarlo a 120 para que se viera la foto, las
 * muestras se volvieron casi blancas e ilegibles — la leyenda dejó de
 * distinguir "selva alta" de "acahual".
 *
 * Componiendo sobre el verde de la foto se arreglan las dos cosas a la vez:
 * la muestra vuelve a ser legible Y muestra el color TAL COMO SE VE en el
 * mapa, que es lo que una leyenda debe decir. Un swatch a plena saturación
 * habría sido legible pero mentiroso.
 */
export function colorDoselCss(estilo, alturaEjemplo) {
    const [r, g, b] = (PALETAS_DOSEL[estilo] ?? colorNatural)(alturaEjemplo);
    const a = opacidadPorAltura(alturaEjemplo, ALPHA_TOPE[estilo] ?? ALPHA_TOPE.natural) / 255;
    const mezcla = (c, fondo) => Math.round(c * a + fondo * (1 - a));
    return `rgb(${mezcla(r, VERDE_FOTO[0])}, ${mezcla(g, VERDE_FOTO[1])}, ${mezcla(b, VERDE_FOTO[2])})`;
}


// Tesela vacía para MapLibre, sin codificar nada: para una fuente ráster
// espera una imagen o un error lanzado; con `null` la tesela queda pendiente.
export const transparente = () => createImageBitmap(new ImageData(1, 1));

let registradoColor = false;
export function registrarProtocoloDoselColor() {
    if (registradoColor) return;
    registradoColor = true;
    maplibregl.addProtocol('dosel-color', async (params, abortController) => {
        // El estilo va EN LA URL (no se lee de una preferencia global aparte
        // dentro del protocolo) para que cambiarlo cuente como una fuente
        // distinta a ojos de MapLibre — así vuelve a pedir tiles en vez de
        // quedarse con los ya cacheados de la paleta anterior. Ver
        // utils/doselEstilo.js y el efecto de swap en MapView.jsx.
        const m = params.url.match(/dosel-color:\/\/(natural|clasico)\/(\d+)\/(\d+)\/(\d+)/);
        if (!m) throw new Error(`URL de dosel-color inválida: ${params.url}`);
        const estilo = m[1];
        const [z, x, y] = [Number(m[2]), Number(m[3]), Number(m[4])];

        const t0 = performance.now();
        const cuenta = {};
        try {
            // Todo el pintado va en el worker dueño de la tesela (el que ya
            // tiene su superficie de dosel en caché): dilatar, sombrear cada
            // faceta y codificar un PNG por tesela en el hilo principal era lo
            // que hacía que alejar la cámara diera tirones. Vuelve un
            // ImageBitmap listo para subir a la GPU (MapLibre lo acepta tal
            // cual desde un protocolo).
            //
            // Un dosel roto (404) es "no hay dato aquí": transparente, con su
            // aviso, en vez de tumbar la tesela.
            const r = await tinteDoselEnWorker(z, x, y, estilo, abortController?.signal).catch((err) => {
                if (err?.name === 'AbortError') { cuenta['dosel canceladas'] = true; throw err; }
                cuenta['dosel fallos'] = true;
                avisarCapaCaida('31_dosel.pmtiles', err);
                return null;
            });
            // Bytes del bitmap que se sube a la GPU (el dato crudo lo lee y
            // lo cuenta el worker: `w·red`/`w·disco`).
            if (r?.bitmap) {
                cuenta.dosel = true;
                cuenta['dosel bytes'] = r.bitmap.width * r.bitmap.height * 4;
            } else if (!cuenta['dosel fallos']) cuenta['dosel vacías'] = true;
            return { data: r?.bitmap ?? await transparente() };
        } finally {
            perfEvento('teselas', performance.now() - t0, cuenta);
        }
    });
}

export const doselColorTiles = (estilo) => [`dosel-color://${estilo}/{z}/{x}/{y}`];

// ── Consulta puntual ─────────────────────────────────────────────────────
// Mismo zoom que el maxzoom real del archivo (ver dosel_canopy.py, --zoom
// 6..13): más detalle no existe, pedirlo solo desperdicia ancho de banda.
// Lee el dato CRUDO a propósito (no la superficie con relieve/facetas): el
// chip debe informar la altura real medida, no la versión estilizada.
const ZOOM_CONSULTA = 13;

function lngLatATile(lng, lat, z) {
    const n = 2 ** z;
    const x = Math.floor(((lng + 180) / 360) * n);
    const latRad = (lat * Math.PI) / 180;
    const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
    return [x, y];
}

export async function alturaDoselEn(lng, lat) {
    const [x, y] = lngLatATile(lng, lat, ZOOM_CONSULTA);
    const tile = await teselaDosel(ZOOM_CONSULTA, x, y);
    if (!tile || typeof tile === 'symbol') return null;

    const n = 2 ** ZOOM_CONSULTA;
    const fx = ((lng + 180) / 360) * n - x;
    const latRad = (lat * Math.PI) / 180;
    const fy = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n - y;
    const [r, g, b] = await pixelEn(tile.data, fx, fy);
    const altura = decodeAltura(r, g, b);
    // SIN_DATO (255) no es una altura real, es el relleno del dataset (mar,
    // o zonas que el modelo de origen no clasificó). null → CoordinateChips
    // muestra "Sin dato", no "255.0 m dosel".
    return altura >= SIN_DATO ? null : altura;
}
