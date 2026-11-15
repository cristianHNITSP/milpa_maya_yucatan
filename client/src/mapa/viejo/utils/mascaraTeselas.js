// Máscara de suelo CONSTRUIDO (calles, edificios y puentes) por tesela z15,
// calculada DENTRO del worker de árboles a partir de los propios PMTiles
// vectoriales. Sustituye a utils/mascaraUrbana.js.
//
// ── Por qué existe ──────────────────────────────────────────────────────────
// El dosel llega a 10 m por píxel y una calle mide 6-10 m: ese dato no ve
// calles ni manzanas. La geometría exacta sí existe (31_calles, 31_edificios,
// 31_puentes3d), y con ella se descartan los árboles plantados en el asfalto,
// sobre un techo o pegados a un tablero de puente.
//
// ── Por qué en el worker y desde el PMTiles ────────────────────────────────
// La versión anterior leía con `map.querySourceFeatures` y rasterizaba la
// vista entera en el HILO PRINCIPAL: en Mérida, hasta 660 ms por remuestreo
// (log del usuario), y dependía de qué teselas había cargado MapLibre en ese
// instante (de ahí la maquinaria de "máscara incompleta", los reintentos y dos
// capas-sonda invisibles que obligaban a bajar calles y edificios en cualquier
// mapa base). Leída del archivo, la máscara es DETERMINISTA: la misma tesela da
// siempre la misma máscara, así que vuelve a entrar en el chunk cacheado.
// Medido: la tesela z15 más densa del centro de Mérida (2585 edificios) se
// decodifica en ~40 ms de worker, una vez, y queda en caché.
import { PMTiles } from 'pmtiles';
import { FuenteLocalContada } from './fuenteLocalContada';
import { anotarBytes, medirCache } from './perfLog';
import { VectorTile } from '@mapbox/vector-tile';
import Protobuf from 'pbf';
import { callesUrl, edificiosUrl, puentes3dUrl } from './relieveConfig';

export const ZOOM_MASCARA = 15;          // maxzoom real de los tres archivos
export const LADO_MASCARA = 512;         // ~2.2 m por píxel a la latitud de Mérida
const TOPE_CACHE = 8;                    // 8 × 512² bytes ≈ 2 MB por worker (SIMDES: antes 16)
const cache = new Map();                 // "x,y" -> Promise<Uint8Array>, LRU

// Ancho físico de calzada (con acotamiento) por clase OSM, en metros: lo que
// decide si cabe un tronco, no el ancho de estilo en píxeles.
export const ANCHO_VIA_M = {
    motorway: 24, motorway_link: 14,
    trunk: 18, trunk_link: 12,
    primary: 14, primary_link: 10,
    secondary: 11, secondary_link: 9,
    tertiary: 9, tertiary_link: 8,
    residential: 7, unclassified: 7, living_street: 7,
    service: 5, track: 4,
    footway: 2.5, path: 2.5, cycleway: 2.5, pedestrian: 4,
};
const ANCHO_VIA_DEFECTO = 7;
// Una copa sí vuela algo sobre la banqueta: el margen evita el tronco en el
// asfalto, no la sombra en la acera.
const MARGEN_M = 1.5;
// Tablero, rampas y armaduras van levantados: se reserva además una copa a
// cada lado ("la vegetación se les pone encima", salida de Progreso).
const MARGEN_PUENTE_M = 7;

/** Metros por píxel de la máscara de la tesela z15 de fila `y`. */
export function metrosPorPixelMascara(y, lado = LADO_MASCARA) {
    const n = 2 ** ZOOM_MASCARA;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n)));
    return (40_075_016.686 * Math.cos(lat)) / n / lado;
}

/**
 * Rasteriza rasgos en coordenadas de tesela (0..extent, con búfer) a un
 * Uint8Array lado² con 1 donde el suelo está construido. Puro.
 *   edificios: [anillos] — se pinta su caja envolvente (a 2 m/px una casa y
 *              su caja cubren lo mismo; el error es sembrar de menos en la
 *              esquina de un edificio en L, nunca encima de uno).
 *   lineas:    [{ anillos, anchoM }] — cápsula de ancho `anchoM`.
 */
export function rasterizarMascara({ edificios = [], lineas = [] }, extent, lado, mpp) {
    const m = new Uint8Array(lado * lado);
    const k = lado / extent;
    for (const anillos of edificios) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const r of anillos) for (const p of r) {
            if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
            if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
        }
        const a = Math.max(0, Math.floor(x0 * k)), b = Math.min(lado - 1, Math.floor(x1 * k));
        const c = Math.max(0, Math.floor(y0 * k)), d = Math.min(lado - 1, Math.floor(y1 * k));
        // Un edificio del búfer (fuera de la tesela) da b < a: sin esta guarda,
        // en la fila 0 el fin negativo de `fill` cuenta desde el FINAL del
        // array y pintaba media tesela (el centro de Mérida salía 100 %).
        if (b < a || d < c) continue;
        for (let py = c; py <= d; py++) m.fill(1, py * lado + a, py * lado + b + 1);
    }
    for (const { anillos, anchoM } of lineas) {
        const r = Math.max(0.5, anchoM / 2 / mpp);
        const r2 = r * r;
        for (const anillo of anillos) {
            for (let i = 0; i + 1 < anillo.length; i++) {
                const ax = anillo[i].x * k, ay = anillo[i].y * k;
                const bx = anillo[i + 1].x * k, by = anillo[i + 1].y * k;
                const dx = bx - ax, dy = by - ay;
                const l2 = dx * dx + dy * dy || 1e-9;
                const pxA = Math.max(0, Math.floor(Math.min(ax, bx) - r));
                const pxB = Math.min(lado - 1, Math.ceil(Math.max(ax, bx) + r));
                const pyA = Math.max(0, Math.floor(Math.min(ay, by) - r));
                const pyB = Math.min(lado - 1, Math.ceil(Math.max(ay, by) + r));
                for (let py = pyA; py <= pyB; py++) {
                    const cy = py + 0.5 - ay;
                    for (let px = pxA; px <= pxB; px++) {
                        const cx = px + 0.5 - ax;
                        const t = Math.max(0, Math.min(1, (cx * dx + cy * dy) / l2));
                        const ex = cx - t * dx, ey = cy - t * dy;
                        if (ex * ex + ey * ey <= r2) m[py * lado + px] = 1;
                    }
                }
            }
        }
    }
    return m;
}

// ── Fuentes: archivo descargado si lo cubre, red si hay conexión ───────────
const CAPAS = {
    calles: { url: callesUrl, capa: 'calles' },
    edificios: { url: edificiosUrl, capa: 'edificios' },
    puentes3d: { url: puentes3dUrl, capa: 'puentes3d' },
};
const red = {};
const locales = new Map(); // clave 'estado/<capa>' -> { capa, pm, cabecera }

export const esClaveVectorMascara = (clave) => Object.keys(CAPAS).some((c) => clave === `estado/${c}`);

/** Registra (o quita, con `archivo` nulo) un .pmtiles vectorial descargado. */
export function usarVectorLocal(clave, archivo) {
    cache.clear(); // lo que se calculó sin el archivo pudo ser "sin dato"
    if (!archivo) { locales.delete(clave); return; }
    const pm = new PMTiles(new FuenteLocalContada(archivo));
    locales.set(clave, { capa: clave.slice('estado/'.length), pm, cabecera: pm.getHeader().catch(() => null) });
}

/** Bytes de la tesela, `null` si el archivo no la tiene (sin rasgos: dato
 *  definitivo). Lanza si no hay forma de saberlo (sin red y sin archivo). */
async function tesela(capa, x, y) {
    const n = 2 ** ZOOM_MASCARA;
    const lng = ((x + 0.5) / n) * 360 - 180;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n))) * 180) / Math.PI;
    for (const l of locales.values()) {
        if (l.capa !== capa) continue;
        const h = await l.cabecera;
        if (h && lng >= h.minLon && lng <= h.maxLon && lat >= h.minLat && lat <= h.maxLat) {
            return (await l.pm.getZxy(ZOOM_MASCARA, x, y))?.data ?? null;
        }
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('sin conexión');
    red[capa] ??= new PMTiles(CAPAS[capa].url());
    return (await red[capa].getZxy(ZOOM_MASCARA, x, y))?.data ?? null;
}

function rasgos(bytes, capa, fn) {
    if (!bytes) return 4096;
    const L = new VectorTile(new Protobuf(new Uint8Array(bytes))).layers[CAPAS[capa].capa];
    if (!L) return 4096;
    for (let i = 0; i < L.length; i++) fn(L.feature(i));
    return L.extent;
}

/** Máscara de la tesela z15 de fila `y` a partir de los bytes MVT de cada
 *  capa (`null` = la capa no tiene esa tesela). Pura. */
export function mascaraDesdeBytes({ edificios: bEd, calles: bCa, puentes3d: bPu }, y) {
    const edificios = [];
    const lineas = [];
    // Los tres archivos salen de tippecanoe con extent 4096.
    const extent = rasgos(bEd, 'edificios', (f) => { if (f.type === 3) edificios.push(f.loadGeometry()); });
    rasgos(bCa, 'calles', (f) => {
        if (f.type !== 2) return;
        const t = f.properties.tunnel;
        if (t && t !== 'no') return; // sobre un túnel el suelo es suelo
        lineas.push({ anillos: f.loadGeometry(), anchoM: (ANCHO_VIA_M[f.properties.highway] ?? ANCHO_VIA_DEFECTO) + 2 * MARGEN_M });
    });
    rasgos(bPu, 'puentes3d', (f) => {
        if (f.type !== 2) return;
        lineas.push({ anillos: f.loadGeometry(), anchoM: (Number(f.properties.ancho) || ANCHO_VIA_DEFECTO) + 2 * MARGEN_PUENTE_M });
    });
    return rasterizarMascara({ edificios, lineas }, extent, LADO_MASCARA, metrosPorPixelMascara(y));
}

/** Máscara (Uint8Array LADO_MASCARA²) de la tesela z15 x,y. Rechaza si faltó
 *  algún dato: quien la usa no debe dar por libre lo que no pudo leer. */
export function mascaraTesela(x, y) {
    const clave = `${x},${y}`;
    const viva = cache.get(clave);
    if (viva) { cache.delete(clave); cache.set(clave, viva); return viva; }
    const p = Promise.all([tesela('edificios', x, y), tesela('calles', x, y), tesela('puentes3d', x, y)])
        .then(([edificios, calles, puentes3d]) => mascaraDesdeBytes({ edificios, calles, puentes3d }, y));
    p.catch(() => cache.delete(clave)); // un fallo se reintenta, no se memoriza
    cache.set(clave, anotarBytes(p));
    while (cache.size > TOPE_CACHE) cache.delete(cache.keys().next().value);
    return p;
}

/** Lo que retiene la caché de máscaras de ESTE worker. */
export const memoriaMascara = () => `máscaras ${medirCache(cache, TOPE_CACHE)}`;

/** ¿Cae (lng, lat) sobre suelo construido en la máscara de la tesela z15 x,y? */
export function construidoEn(m, x, y, lng, lat) {
    const n = 2 ** ZOOM_MASCARA;
    const fx = ((lng + 180) / 360) * n - x;
    const s = Math.sin((lat * Math.PI) / 180);
    const fy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - y;
    if (fx < 0 || fx >= 1 || fy < 0 || fy >= 1) return false;
    return m[Math.floor(fy * LADO_MASCARA) * LADO_MASCARA + Math.floor(fx * LADO_MASCARA)] === 1;
}

/**
 * Quita de `elegidos` los árboles sobre suelo construido. Solo en chunks
 * z ≥ 15: más lejos un árbol mide pocos píxeles y el dosel ya viene casi a
 * cero sobre calles y techos. Devuelve `{ elegidos, quitados, provisional }`;
 * `provisional` = no se pudo leer la máscara (sin red ni archivo) y el
 * resultado no debe guardarse como definitivo.
 */
export async function filtrarConstruido(elegidos, z, x, y) {
    if (z < ZOOM_MASCARA || !elegidos.length) return { elegidos, quitados: 0, provisional: false };
    const d = 2 ** (z - ZOOM_MASCARA);
    const x15 = Math.floor(x / d), y15 = Math.floor(y / d);
    let m;
    try {
        m = await mascaraTesela(x15, y15);
    } catch {
        return { elegidos, quitados: 0, provisional: true };
    }
    const libres = elegidos.filter((t) => !construidoEn(m, x15, y15, t.lng, t.lat));
    return { elegidos: libres, quitados: elegidos.length - libres.length, provisional: false };
}
