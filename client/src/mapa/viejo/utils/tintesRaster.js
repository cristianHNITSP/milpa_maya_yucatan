// Tintes de las capas ráster de vegetación, PUROS (sin MapLibre ni DOM), para
// que el worker de árboles los pinte fuera del hilo principal.
//
// Antes cada tesela de dosel y de uso de suelo se decodificaba, se recorría
// píxel a píxel (el dosel además dilata un vecindario y sombrea cada faceta) y
// se volvía a codificar como PNG DENTRO del protocolo de MapLibre, que corre en
// el hilo principal. Esas capas llegan a z13-14: acercarse no pide teselas
// nuevas (MapLibre reescala), pero al ALEJAR entran decenas de golpe. Reportado:
// "en z20 va mega bien, al alejar a 17, 16, 15 se pone mega lento y a tirones"
// (log: 6 fps, tirones de 702 ms). Ahora el worker devuelve un ImageBitmap ya
// pintado, sin PNG de por medio, y el hilo principal solo lo entrega.
import { decodeAltura, metrosPorPixel } from './doselSuperficie';

// ── Uso de suelo (ESA WorldCover) ──────────────────────────────────────────
// `color` en null = NO se pinta, a propósito: Tree cover (10) ya lo pinta el
// dosel; Built-up (50) es restricción explícita (carreteras, banquetas y techos
// no se tocan); agua, humedal y manglar (80/90/95) tienen capas vectoriales
// propias, mejor dato que un ráster de 10 m.
//
// Los colores de los que SÍ se pintan son fríos y desaturados a propósito:
// el blanco cal y el pardo arcilla estuvieron ocupados por los edificios
// (--map-ciudad-edificio-*) y el fondo de ciudad (#ece6d8), y ya costó una
// ronda que la banda baja del dosel chocara justo contra ellos (ver la nota de
// `colorNatural` en dosel.js). Estos tonos caen del lado verde/oliva de la
// temperatura de color, así que se leen como vegetación baja y no como una
// manzana urbana.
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

// Opacidad del tinte. Subido de 90 a 145 y luego a 205: a 145 y con tonos oliva
// claros el pastizal quedaba a ΔE 9-16 del fondo y del dosel bajo, por debajo de
// lo que el ojo separa como zona ("no veo las zonas de praderas en el mapa"). Con
// 205 y la paleta de arriba queda a ΔE ≥ 25 (medido en
// __pruebas__/uso_suelo.check.mjs).
export const ALPHA_USO_SUELO = 205;

/** Tiñe EN SU SITIO los píxeles RGBA de una tesela de clases. Devuelve cuántos
 *  quedaron teñidos. */
export function tintarUsoSuelo(d) {
    let tenidos = 0;
    for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const v = Math.round(decodeAltura(d[i], d[i + 1], d[i + 2]));
        const color = CLASES_USO_SUELO[v]?.color;
        if (!color) { d[i + 3] = 0; continue; }
        d[i] = color[0]; d[i + 1] = color[1]; d[i + 2] = color[2];
        d[i + 3] = ALPHA_USO_SUELO;
        tenidos++;
    }
    return tenidos;
}

// ── Dosel (altura de copa) ─────────────────────────────────────────────────
export function colorNatural(m) {
    if (m < 2) return [196, 178, 118];
    if (m < 8) return [138, 146, 84];
    if (m < 20) return [92, 110, 62];
    return [58, 78, 46];
}
export function colorClasico(m) {
    if (m < 2) return [255, 241, 118];
    if (m < 8) return [156, 204, 101];
    if (m < 20) return [67, 160, 71];
    return [27, 94, 32];
}
export const PALETAS_DOSEL = { natural: colorNatural, clasico: colorClasico };
export const ALPHA_TOPE = { natural: 120, clasico: 245 };

export function opacidadPorAltura(m, maxAlpha) {
    if (m <= 0.5) return 0;
    const t = Math.min(1, m / 14); // 14 m ≈ selva mediana alta: de ahí en adelante, opacidad tope
    return Math.round((0.35 + 0.65 * t) * maxAlpha);
}

// ── Cobertura GLOBAL (fuera de Yucatán) ──────────────────────────────────
// Clases de Impact Observatory (la fuente global, utils/coberturaGlobal.js)
// llevadas a las de WorldCover, que son las que ya tienen tinte: 2 árboles,
// 5 cultivo, 8 suelo desnudo, 11 pastizal y matorral. Agua (1), vegetación
// inundada (4), construido (7), nieve (9) y nubes (10) quedan sin tinte,
// igual que sus equivalentes dentro del estado.
const IO_A_WORLDCOVER = { 2: 10, 5: 40, 8: 60, 11: 30 };
// Sin altura de copa fuera del dato propio: los árboles van con un tono fijo
// de la paleta del dosel, el de la selva de copa alta (14 m: color de selva
// mediana, opacidad tope). MEDIDO en el borde sur del archivo propio
// (Calakmul, cenital, z8-10): el dosel propio promedia RGB 163,170,139 sobre
// el fondo, y ese color con esa opacidad da exactamente eso (α ≈ 0.465 ≈
// 120/255). Con 6 m salía 201,199,171 —casi el fondo— y de lejos solo se leía
// la pradera (reportado: "se ve entrecortado, solo color de pradera").
const ALTURA_SELVA_GLOBAL = 14;

/** Tiñe EN SU SITIO una tesela de clases de Impact Observatory (PNG en gris:
 *  la clase en el canal rojo) con los tintes de uso de suelo y dosel. */
export function tintarCoberturaGlobal(d, estilo) {
    const selva = (PALETAS_DOSEL[estilo] ?? colorNatural)(ALTURA_SELVA_GLOBAL);
    const alphaSelva = opacidadPorAltura(ALTURA_SELVA_GLOBAL, ALPHA_TOPE[estilo] ?? ALPHA_TOPE.natural);
    let tenidos = 0;
    for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const clase = IO_A_WORLDCOVER[d[i]];
        const color = clase === 10 ? selva : CLASES_USO_SUELO[clase]?.color;
        if (!color) { d[i + 3] = 0; continue; }
        d[i] = color[0]; d[i + 1] = color[1]; d[i + 2] = color[2];
        d[i + 3] = clase === 10 ? alphaSelva : ALPHA_USO_SUELO;
        tenidos++;
    }
    return tenidos;
}

// Altura DILATADA (máximo del vecindario) solo para opacidad y tono: el color
// llega hasta el borde de la copa sin engordar la geometría.
const DILATACION_ALPHA = 2;
const LUZ = (() => {
    const v = [-0.55, -0.55, 0.63];
    const n = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / n, v[1] / n, v[2] / n];
})();

/**
 * Pinta la superficie de dosel `{ alturas, ancho, alto }` de la tesela z/·/y
 * con la paleta `estilo`. Devuelve un Uint8ClampedArray RGBA.
 */
export function tintarDosel({ alturas, ancho, alto }, estilo, z, y) {
    const colorPorAltura = PALETAS_DOSEL[estilo] ?? colorNatural;
    const alphaTope = ALPHA_TOPE[estilo] ?? ALPHA_TOPE.natural;
    const mpp = metrosPorPixel(z, y, ancho);
    // Dilatación separable (máximo por filas y luego por columnas): mismo
    // resultado que la ventana cuadrada, en O(N·r) en vez de O(N·r²).
    const filas = new Float32Array(alturas.length);
    for (let py = 0; py < alto; py++) {
        for (let px = 0; px < ancho; px++) {
            let mx = 0;
            for (let dx = -DILATACION_ALPHA; dx <= DILATACION_ALPHA; dx++) {
                const xx = px + dx;
                if (xx < 0 || xx >= ancho) continue;
                const v = alturas[py * ancho + xx];
                if (v > mx) mx = v;
            }
            filas[py * ancho + px] = mx;
        }
    }
    const d = new Uint8ClampedArray(ancho * alto * 4);
    for (let py = 0; py < alto; py++) {
        for (let px = 0; px < ancho; px++) {
            let h = 0;
            for (let dy = -DILATACION_ALPHA; dy <= DILATACION_ALPHA; dy++) {
                const yy = py + dy;
                if (yy < 0 || yy >= alto) continue;
                const v = filas[yy * ancho + px];
                if (v > h) h = v;
            }
            const p = py * ancho + px;
            const a = opacidadPorAltura(h, alphaTope);
            if (a === 0) continue;
            // Normal de la COPA (no del terreno) con la pendiente local en
            // metros reales: de ahí la sombra de cada faceta, que es lo que
            // hace que un bulto de color se lea como volumen.
            const xI = px > 0 ? p - 1 : p;
            const xD = px < ancho - 1 ? p + 1 : p;
            const yA = py > 0 ? p - ancho : p;
            const yB = py < alto - 1 ? p + ancho : p;
            const dzdx = (alturas[xD] - alturas[xI]) / (2 * mpp);
            const dzdy = (alturas[yB] - alturas[yA]) / (2 * mpp);
            const nlen = Math.hypot(dzdx, dzdy, 1);
            const lambert = (-dzdx * LUZ[0] - dzdy * LUZ[1] + LUZ[2]) / nlen;
            // Piso generoso (0.5): las caras verticales son casi todo lo que se
            // ve en vista oblicua y con un piso bajo se iban a verde casi negro.
            const factor = Math.max(0.5, Math.min(1.45, 0.5 + 0.9 * lambert));
            const [r, g, b] = colorPorAltura(h);
            const i = p * 4;
            d[i] = r * factor; d[i + 1] = g * factor; d[i + 2] = b * factor; d[i + 3] = a;
        }
    }
    return d;
}

// ── Relieve Terrarium → codificación mapbox ────────────────────────────────
// La fuente de relieve declara `encoding: 'mapbox'` (el PMTiles de Yucatán),
// así que las teselas de respaldo de Terrarium se convierten EN SU SITIO.
// Misma fórmula que backend/scripts/inegi_cem.py (rio-rgbify -b -10000 -i 0.1).
export function terrariumAMapbox(d) {
    for (let i = 0; i < d.length; i += 4) {
        const elev = d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
        const valor = Math.round((elev + 10000) / 0.1);
        d[i] = Math.floor(valor / 65536) % 256;
        d[i + 1] = Math.floor(valor / 256) % 256;
        d[i + 2] = valor % 256;
        d[i + 3] = 255;
    }
    return d;
}
