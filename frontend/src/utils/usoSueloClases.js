// Uso de suelo (ESA WorldCover 10 m) como CLASE por píxel, para el motor de
// vegetación.
//
// El dosel dice dónde hay copa y a qué altura; no dice si esa copa es selva o
// manglar, ni qué crece donde no hay copa. WorldCover sí: 10 arbolado, 20
// matorral, 30 pastizal, 40 cultivo, 50 construido, 60 suelo desnudo, 80 agua,
// 90 humedal herbáceo (ciénaga), 95 manglar. Es el mismo archivo que ya pinta
// la capa de praderas (utils/usoSuelo.js), así que no hay descarga nueva: se lee
// la misma tesela en el worker, igual que el dosel.
//
// Sirve en los dos hilos: la capa de praderas pide aquí sus teselas crudas
// (`teselaUsoSuelo`) y el worker de árboles pide las clases (`clasesUsoSuelo`).
// Si el estado está descargado (paquete de vegetación, utils/relieveOffline.js)
// se lee del archivo local; sin conexión y sin archivo, no se toca la red.

import { PMTiles, FileSource } from 'pmtiles';
import { usoSueloUrl } from './relieveConfig';
import { TOPE_CACHE_DOSEL } from './capacidadDispositivo';

/** Zoom máximo real del archivo (uso_suelo.py genera z6..14). */
export const ZOOM_MAX_CLASES = 14;
export const CLASES_VALIDAS = new Set([10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 100]);

// Mismo codificado Terrarium-like que el dosel (ver doselSuperficie.js): la
// clase viaja como "altura" entera en RGB. Copiado y no importado para no
// arrastrar a este módulo todo el procesado de la superficie del dosel.
const decodificar = (r, g, b) => -65792 + (r * 65536 + g * 256 + b);

let pmRed = null;
const pmDeRed = () => (pmRed ??= new PMTiles(usoSueloUrl()));
const locales = new Map(); // clave -> { pm, cabecera }

/** Registra (o quita, con `archivo` nulo) un .pmtiles descargado. */
export function usarUsoSueloLocal(clave, archivo) {
    if (!archivo) { locales.delete(clave); return; }
    const pm = new PMTiles(new FileSource(archivo));
    locales.set(clave, { pm, cabecera: pm.getHeader().catch(() => null) });
}

export const esClaveUsoSuelo = (clave) => clave === 'estado/usosuelo' || clave.startsWith('usosuelo/');

function centroTesela(x, y, z) {
    const n = 2 ** z;
    const lng = ((x + 0.5) / n) * 360 - 180;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n))) * 180) / Math.PI;
    return [lng, lat];
}

/** Tesela cruda: archivo descargado si la cubre, red si hay conexión. */
export async function teselaUsoSuelo(z, x, y) {
    if (locales.size) {
        const [lng, lat] = centroTesela(x, y, z);
        for (const { pm, cabecera } of locales.values()) {
            const h = await cabecera;
            if (h && lng >= h.minLon && lng <= h.maxLon && lat >= h.minLat && lat <= h.maxLat) {
                const t = await pm.getZxy(z, x, y).catch(() => null);
                if (t) return t;
            }
        }
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    return pmDeRed().getZxy(z, x, y);
}

// Dos cachés, y la importante es la de ANCESTROS. Un chunk z16-z21 recorta su
// tesela z14, y cientos de chunks comparten la misma: decodificar el PNG entero
// por chunk costaba 46-57 ms de worker cada vez (medido, Σ 34 s en 5 s de
// navegación a zoom 20, diez veces el muestreo). Ahora el PNG se decodifica UNA
// vez por tesela z≤14 y cada chunk solo recorta su parte.
const ancestros = new Map(); // "z/x,y" -> Promise<{ clases: Uint8Array, ancho, alto } | null>
const TOPE_ANCESTROS = 48;   // 48 × 256² bytes ≈ 3 MB por worker
const cache = new Map();

function ancestro(za, xa, ya) {
    const clave = `${za}/${xa},${ya}`;
    const vivo = ancestros.get(clave);
    if (vivo) {
        ancestros.delete(clave);
        ancestros.set(clave, vivo);
        return vivo;
    }
    const promesa = decodificarTesela(za, xa, ya).catch(() => null);
    ancestros.set(clave, promesa);
    if (ancestros.size > TOPE_ANCESTROS) ancestros.delete(ancestros.keys().next().value);
    return promesa;
}

async function decodificarTesela(za, xa, ya) {
    const tesela = await teselaUsoSuelo(za, xa, ya);
    if (!tesela?.data) return null;
    const bitmap = await createImageBitmap(new Blob([tesela.data]));
    const lienzo = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = lienzo.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    const { data, width, height } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    bitmap.close?.();
    const clases = new Uint8Array(width * height);
    for (let i = 0, k = 0; k < clases.length; i += 4, k++) {
        if (data[i + 3] === 0) continue;
        const v = Math.round(decodificar(data[i], data[i + 1], data[i + 2]));
        if (CLASES_VALIDAS.has(v)) clases[k] = v;
    }
    return { clases, ancho: width, alto: height };
}

/**
 * Clase WorldCover por píxel de la tesela `z/x,y`, a `tam`×`tam` (fila 0 =
 * norte), o null fuera de cobertura. Por encima de z14 recorta el ancestro.
 */
export function clasesUsoSuelo(z, x, y, tam = 128) {
    const clave = `${z}/${x},${y}@${tam}`;
    const viva = cache.get(clave);
    if (viva) {
        cache.delete(clave);
        cache.set(clave, viva);
        return viva;
    }
    const promesa = calcular(z, x, y, tam).catch(() => null);
    cache.set(clave, promesa);
    if (cache.size > TOPE_CACHE_DOSEL) cache.delete(cache.keys().next().value);
    return promesa;
}

async function calcular(z, x, y, tam) {
    const factor = z > ZOOM_MAX_CLASES ? 2 ** (z - ZOOM_MAX_CLASES) : 1;
    const za = Math.min(z, ZOOM_MAX_CLASES);
    const base = await ancestro(za, Math.floor(x / factor), Math.floor(y / factor));
    if (!base) return null;
    const subX = x % factor;
    const subY = y % factor;
    const { ancho, alto } = base;
    const clases = new Uint8Array(tam * tam);
    let alguna = false;
    for (let py = 0; py < tam; py++) {
        const sy = Math.min(alto - 1, (((subY + (py + 0.5) / tam) / factor) * alto) | 0);
        for (let px = 0; px < tam; px++) {
            const sx = Math.min(ancho - 1, (((subX + (px + 0.5) / tam) / factor) * ancho) | 0);
            const v = base.clases[sy * ancho + sx];
            clases[py * tam + px] = v;
            if (v) alguna = true;
        }
    }
    return alguna ? { clases, ancho: tam, alto: tam } : null;
}
