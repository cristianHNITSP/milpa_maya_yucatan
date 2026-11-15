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

import { PMTiles } from 'pmtiles';
import { FuenteLocalContada } from './fuenteLocalContada';
import { anotarBytes, medirCache, perfEvento } from './perfLog';
import { usoSueloUrl } from './relieveConfig';
import { pixelesDeImagen } from './pixelesImagen';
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
/** Cabecera del archivo de la red: sus límites dicen hasta dónde llega el
 *  dato propio (utils/coberturaGlobal.js pinta el resto). */
export const cabeceraUsoSueloRed = () => pmDeRed().getHeader();
const locales = new Map(); // clave -> { pm, cabecera }

/** Registra (o quita, con `archivo` nulo) un .pmtiles descargado. */
export function usarUsoSueloLocal(clave, archivo) {
    if (!archivo) { locales.delete(clave); return; }
    const pm = new PMTiles(new FuenteLocalContada(archivo));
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
const TOPE_ANCESTROS = 48;   // 48 × 256² bytes ≈ 3 MB por worker (×2: brutas y con playa)
const cache = new Map();

function recordar(mapa, clave, crear, tope) {
    const vivo = mapa.get(clave);
    if (vivo) {
        mapa.delete(clave);
        mapa.set(clave, vivo);
        return vivo;
    }
    const promesa = anotarBytes(crear().catch(() => null));
    mapa.set(clave, promesa);
    if (mapa.size > tope) mapa.delete(mapa.keys().next().value);
    return promesa;
}

const ancestro = (za, xa, ya) => recordar(ancestros, `${za}/${xa},${ya}`, () => conPlaya(za, xa, ya), TOPE_ANCESTROS);
// Las brutas son la tesela de cada ancestro MÁS sus cuatro vecinas (la playa
// mira el agua de al lado), así que con el mismo tope que los ancestros se
// expulsaban vecinas aún en uso y se volvían a bajar y decodificar: medido,
// `brutas 48/48` en los tres workers y `ms usosuelo` ≈ todo `ms datos` del
// chunk, con 107 teselas decodificadas en 5 s contra 23 de dosel.
const TOPE_BRUTAS = 2 * TOPE_ANCESTROS; // 96 × 256² bytes ≈ 6 MB por worker
const brutas = new Map();
const bruta = (za, xa, ya) => recordar(brutas, `${za}/${xa},${ya}`, () => decodificarTesela(za, xa, ya), TOPE_BRUTAS);
// Teselas sin agua (80) ni arena (60): como VECINAS no aportan nada a
// `marcarPlaya` (solo copia esas dos clases), así que se recuerdan —una clave,
// no sus píxeles— y no se vuelven a pedir aunque su bruta ya se haya ido.
const inertes = new Set();
const TOPE_INERTES = 8192;

// ── Playa ────────────────────────────────────────────────────────────────
//
// WorldCover no tiene clase "playa": la arena sale como suelo desnudo (60) o
// como pastizal (30), según la duna. Medido en el malecón de Progreso: 30 y 60
// mezclados. Con esas clases el muestreo sembraba zacate, tsiuché y henequén
// sobre la arena (reportado con captura). Se marca como PLAYA el pastizal o
// suelo desnudo a menos de DISTANCIA_PLAYA_M del agua (80); la ciénaga y el
// manglar (90/95) son sus propias clases y no se tocan.
export const CLASE_PLAYA = 61;
const DISTANCIA_PLAYA_M = 70;
// Playas anchas (el malecón de Progreso mide ~140 m de arena): lo que está
// DENTRO de la arena (a ≤ ARENA_CERCA_M de arena) cuenta como playa hasta
// ANCHO_PLAYA_M del agua.
const ANCHO_PLAYA_M = 150;
const ARENA_CERCA_M = 20;

async function conPlaya(za, xa, ya) {
    const base = await bruta(za, xa, ya);
    if (!base || !base.clases.some((c) => c === 30 || c === 60 || c === 90)) return base;
    const n = 2 ** za;
    const vecina = (dx, dy) => {
        const xv = (xa + dx + n) % n;
        if (ya + dy < 0 || ya + dy >= n || inertes.has(`${za}/${xv},${ya + dy}`)) return Promise.resolve(null);
        return bruta(za, xv, ya + dy);
    };
    const [norte, sur, oeste, este] = await Promise.all([vecina(0, -1), vecina(0, 1), vecina(-1, 0), vecina(1, 0)]);
    return marcarPlaya(base, { norte, sur, oeste, este }, za, ya);
}

/** Pura (la prueba la llama sin red): devuelve `base` con el pastizal y el
 *  suelo desnudo a ≤ DISTANCIA_PLAYA_M de agua marcados como CLASE_PLAYA,
 *  mirando también el agua de las cuatro teselas vecinas. */
export function marcarPlaya(base, vecinas, za, ya) {
    const { ancho, alto, clases } = base;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ya + 0.5)) / 2 ** za))) * 180) / Math.PI;
    const mPorPx = (40_075_016.686 * Math.cos((lat * Math.PI) / 180)) / 2 ** za / ancho;
    const R = Math.max(1, Math.round(ANCHO_PLAYA_M / mPorPx));
    const rCerca = Math.max(1, Math.round(DISTANCIA_PLAYA_M / mPorPx));
    const rArena = Math.max(1, Math.round(ARENA_CERCA_M / mPorPx));
    const W = ancho + 2 * R; const H = alto + 2 * R;
    const agua = new Uint8Array(W * H);
    const arena = new Uint8Array(W * H);
    let hayAgua = false;
    const copiar = (fuente, dx, dy) => {
        if (!fuente || fuente.ancho !== ancho || fuente.alto !== alto) return;
        for (let y = 0; y < alto; y++) {
            const gy = y + R + dy * alto;
            if (gy < 0 || gy >= H) continue;
            for (let x = 0; x < ancho; x++) {
                const gx = x + R + dx * ancho;
                if (gx < 0 || gx >= W) continue;
                const c = fuente.clases[y * ancho + x];
                if (c === 60) arena[gy * W + gx] = 1;
                if (c !== 80) continue;
                agua[gy * W + gx] = 1;
                hayAgua = true;
            }
        }
    };
    copiar(base, 0, 0);
    copiar(vecinas.norte, 0, -1);
    copiar(vecinas.sur, 0, 1);
    copiar(vecinas.oeste, -1, 0);
    copiar(vecinas.este, 1, 0);
    if (!hayAgua) return base;
    // Sumas acumuladas 2D: ¿hay agua (o arena) en la ventana (2R+1)² de cada
    // píxel?
    const acumular = (m) => {
        const suma = new Int32Array((W + 1) * (H + 1));
        for (let y = 0; y < H; y++) {
            let fila = 0;
            for (let x = 0; x < W; x++) {
                fila += m[y * W + x];
                suma[(y + 1) * (W + 1) + x + 1] = suma[y * (W + 1) + x + 1] + fila;
            }
        }
        return suma;
    };
    const sumaAgua = acumular(agua);
    const sumaArena = acumular(arena);
    // ¿Hay algo en la ventana de radio r alrededor del píxel (x, y) de la
    // tesela? (en la rejilla con margen, el píxel está en (x+R, y+R))
    const hay = (suma, x, y, r) => {
        const x0 = x + R - r; const y0 = y + R - r; const x1 = x + R + r + 1; const y1 = y + R + r + 1;
        return suma[y1 * (W + 1) + x1] - suma[y0 * (W + 1) + x1] - suma[y1 * (W + 1) + x0] + suma[y0 * (W + 1) + x0] > 0;
    };
    const salida = new Uint8Array(clases);
    for (let y = 0; y < alto; y++) {
        for (let x = 0; x < ancho; x++) {
            const c = clases[y * ancho + x];
            if (c !== 30 && c !== 60 && c !== 90) continue;
            // Pegado al agua: pastizal o suelo desnudo es playa. Más adentro,
            // hasta el ancho de una playa, solo lo que está metido en la arena.
            // El humedal herbáceo (90) siempre pide arena al lado: en el
            // malecón WorldCover mete parches de 90 dentro de la playa, pero la
            // ciénaga de verdad, detrás del manglar, bordea lagunas sin arena y
            // conserva su sibal.
            const junto = c !== 90 && hay(sumaAgua, x, y, rCerca);
            const enArena = hay(sumaArena, x, y, rArena) && hay(sumaAgua, x, y, R);
            if (!junto && !enArena) continue;
            salida[y * ancho + x] = CLASE_PLAYA;
        }
    }
    return { clases: salida, ancho, alto };
}

async function decodificarTesela(za, xa, ya) {
    perfEvento('usosuelo', null, { 'teselas decodificadas': true });
    const tesela = await teselaUsoSuelo(za, xa, ya);
    if (!tesela?.data) return null;
    const { data, width, height } = await pixelesDeImagen(tesela.data);
    const clases = new Uint8Array(width * height);
    for (let i = 0, k = 0; k < clases.length; i += 4, k++) {
        if (data[i + 3] === 0) continue;
        const v = Math.round(decodificar(data[i], data[i + 1], data[i + 2]));
        if (CLASES_VALIDAS.has(v)) clases[k] = v;
    }
    if (!clases.some((c) => c === 80 || c === 60)) {
        if (inertes.size >= TOPE_INERTES) inertes.clear();
        inertes.add(`${za}/${xa},${ya}`);
    }
    return { clases, ancho: width, alto: height };
}

/** Lo que retienen las cachés de uso de suelo de ESTE worker. */
export const memoriaUsoSuelo = () => (
    `usosuelo ancestros ${medirCache(ancestros, TOPE_ANCESTROS)}, brutas ${medirCache(brutas, TOPE_BRUTAS)}, recortes ${medirCache(cache, TOPE_CACHE_DOSEL)}, sin agua ni arena ${inertes.size}`
);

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
    const promesa = anotarBytes(calcular(z, x, y, tam).catch(() => null));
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
