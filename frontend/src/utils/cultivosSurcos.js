// Surcos de cultivo A ESCALA dentro de los mecates pintados. Puro: sin Three
// ni MapLibre (lo dibuja utils/cultivosCapa3d.js, lo prueba
// __pruebas__/cultivos_surcos.check.mjs).
//
// Pedido: "deja más presentable la zona de cultivo con los mecates, más
// realista y a escala". Un mecate pintado era un cuadro de color plano; aquí
// cada cultivo se siembra en surcos con su distancia entre hileras, su altura
// y su ancho de hilera reales, orientados con la rejilla, cortados al borde de
// cada mecate y con una cabecera libre en cada extremo.

import { metrosPorGradoLat, metrosPorGradoLng } from './mecates';

// ── Perfiles ────────────────────────────────────────────────────────────────
//
// Medidas de campo de milpa y hortaliza en Yucatán, fase media del ciclo (la
// misma que manda en el Kc, ver utils/cultivos.js):
//   · Maíz: surcos a 0.80 m, planta de 2.0-2.5 m en floración.
//   · Frijol de guía/arbustivo: 0.50-0.60 m entre hileras, 0.4-0.6 m de alto.
//   · Calabaza (rastrera): 1.5-2.5 m entre hileras, cobertura ancha y baja.
//   · Chile, tomate: 0.8-1.0 m entre hileras, 0.6-0.9 m de alto.
// Si el catálogo trae `separacion_cintas_sugerida_m` (una cinta por hilera),
// manda ésa: es la del diseño de riego de ESA parcela.
const PERFILES = [
// `forma` elige el porte en el atlas de utils/cultivosCapa3d.js: 0 caña alta
// con hojas y espiga (maíz), 1 mata arbustiva (frijol, chile), 2 rastrera de
// hoja ancha (calabaza). `punta`: color de espiga, flor o fruto. `planta`:
// distancia entre plantas a lo largo del surco (m), para los modelos de cerca.
    [/ma[ií]z|milpa|elote/i, { forma: 0, planta: 0.35, surco: 0.8, alto: 2.2, ancho: 0.45, tramo: 1.2, color: [0.35, 0.53, 0.19], punta: [0.78, 0.68, 0.38] }],
    [/frijol|ib|x-?pelón|habichuela/i, { forma: 1, planta: 0.25, surco: 0.6, alto: 0.5, ancho: 0.38, tramo: 0.9, color: [0.23, 0.44, 0.17], punta: [0.88, 0.86, 0.80] }],
    [/calabaza|sand[ií]a|mel[oó]n|pepino/i, { forma: 2, planta: 1.2, surco: 2.0, alto: 0.4, ancho: 1.3, tramo: 1.6, color: [0.33, 0.51, 0.19], punta: [0.93, 0.72, 0.12] }],
    [/chile|tomate|jitomate|berenjena/i, { forma: 1, planta: 0.45, surco: 0.9, alto: 0.8, ancho: 0.5, tramo: 1.0, color: [0.27, 0.47, 0.18], punta: [0.72, 0.16, 0.10] }],
    [/cacahuate|man[ií]|cebolla|cilantro|r[aá]bano/i, { forma: 1, planta: 0.2, surco: 0.7, alto: 0.35, ancho: 0.4, tramo: 0.9, color: [0.30, 0.50, 0.20], punta: [0.86, 0.78, 0.30] }],
];
const GENERICO = { forma: 1, planta: 0.4, surco: 0.8, alto: 0.7, ancho: 0.45, tramo: 1.0, color: [0.30, 0.49, 0.19], punta: [0.40, 0.58, 0.25] };

/** Medidas del cultivo por su nombre y la separación de cinta del catálogo. */
export function perfilDeCultivo(nombre, separacionCatalogo = null) {
    const base = PERFILES.find(([re]) => re.test(nombre ?? ''))?.[1] ?? GENERICO;
    const sep = Number(separacionCatalogo);
    return Number.isFinite(sep) && sep >= 0.3 && sep <= 4 ? { ...base, surco: sep } : base;
}

// Cabecera: el surco no llega al borde del mecate (pasillo de trabajo).
const CABECERA_M = 0.3;
// Tope de tramos en toda la parcela. A 0.8 m de surco y tramos de 1.2 m, un
// mecate de maíz son ~400; una parcela de 5 ha (125 mecates) pasaría de 50 000.
// Por encima se alargan los tramos (menos piezas, mismo surco).
export const TOPE_TRAMOS = 40000;

/** '#rrggbb' → [r, g, b] en 0..1, o null. */
export function hexARgb(hex) {
    const n = Number.parseInt(String(hex ?? '').replace('#', ''), 16);
    if (!Number.isFinite(n) || String(hex ?? '').length < 7) return null;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Pseudoaleatorio estable por posición: la misma planta sale igual siempre. */
const azar = (a, b) => {
    const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    return s - Math.floor(s);
};

/**
 * Recorre los tramos rectos de surco de cada mecate sembrado, en metros del
 * plano de la rejilla: `alSurco(celda, perfil, y, x0, x1, deRejilla)` con
 * `deRejilla(x, y) → [lng, lat]`. Compartido por tramos (vista media) y
 * plantas (vista cercana): los dos salen EXACTAMENTE de los mismos surcos.
 */
function recorrerSurcos(celdas, perfilDe, alSurco) {
    const lista = (celdas ?? []).filter((c) => Array.isArray(c?.esquinas) && c.esquinas.length >= 3);
    if (!lista.length) return;
    const origen = lista[0].origen ?? lista[0].esquinas[0];
    const [lngO, latO] = origen;
    const mLat = metrosPorGradoLat(latO);
    const mLng = metrosPorGradoLng(latO);
    for (const celda of lista) {
        const perfil = perfilDe(celda.cultivoId);
        if (!perfil) continue;
        const a = celda.angulo ?? 0;
        const cos = Math.cos(a), sin = Math.sin(a);
        // Al plano de la rejilla (sin girar), en metros desde el origen:
        // ahí los surcos son horizontales y paralelos a los lados.
        const loc = celda.esquinas.map(([lng, lat]) => {
            const x = (lng - lngO) * mLng, y = (lat - latO) * mLat;
            return [x * cos + y * sin, -x * sin + y * cos];
        });
        // De vuelta al mundo (rotación directa +angulo).
        const deRejilla = (xc, y) => [lngO + (xc * cos - y * sin) / mLng, latO + (xc * sin + y * cos) / mLat];
        let yMin = Infinity, yMax = -Infinity;
        for (const [, y] of loc) { yMin = Math.min(yMin, y); yMax = Math.max(yMax, y); }
        const { surco } = perfil;
        // Fase anclada al ORIGEN de la rejilla: dos mecates vecinos del
        // mismo cultivo continúan el mismo surco.
        for (let k = Math.ceil(yMin / surco - 0.5); (k + 0.5) * surco < yMax; k++) {
            const y = (k + 0.5) * surco;
            const xs = [];
            for (let i = 0, j = loc.length - 1; i < loc.length; j = i++) {
                const [xi, yi] = loc[i];
                const [xj, yj] = loc[j];
                if ((yi > y) !== (yj > y)) xs.push(xi + ((y - yi) * (xj - xi)) / (yj - yi));
            }
            xs.sort((p, q) => p - q);
            for (let s = 0; s + 1 < xs.length; s += 2) {
                const x0 = xs[s] + CABECERA_M;
                const x1 = xs[s + 1] - CABECERA_M;
                if (x1 - x0 < 0.2) continue;
                alSurco(celda, perfil, y, x0, x1, deRejilla);
            }
        }
    }
}

/**
 * Por cada mecate sembrado, su perfil y UN punto [lng, lat] sobre una de sus
 * hileras: con él, el suelo labrado (cultivosCapa3d.js) pone los camellones
 * justo bajo las matas y no a media fase.
 * @returns {Map<object, {perfil: object, punto: [number, number]}>}
 */
export function hilerasDeMecates(celdas, perfilDe) {
    const salida = new Map();
    recorrerSurcos(celdas, perfilDe, (celda, perfil, y, x0, x1, deRejilla) => {
        if (!salida.has(celda)) salida.set(celda, { perfil, punto: deRejilla((x0 + x1) / 2, y) });
    });
    return salida;
}

/**
 * Tramos de surco de todos los mecates pintados.
 *
 * @param {Array<{esquinas: Array<[number,number]>, cultivoId: any, angulo?: number, origen?: [number,number]}>} celdas
 *        las de `mecatesPintados` (utils/rejillaMecates.js)
 * @param {(cultivoId: any) => object|null} perfilDe  perfil o null (sin sembrar)
 * @returns {Array<{lng:number, lat:number, largo:number, alto:number, ancho:number, angulo:number, color:number[], punta:number[], semilla:number}>}
 */
export function tramosDeSurcos(celdas, perfilDe) {
    const planear = (factorTramo) => {
        const salida = [];
        recorrerSurcos(celdas, perfilDe, (celda, perfil, y, x0, x1, deRejilla) => {
            const tramo = perfil.tramo * factorTramo;
            const largoSpan = x1 - x0;
            const n = Math.max(1, Math.round(largoSpan / tramo));
            const largo = largoSpan / n;
            for (let t = 0; t < n; t++) {
                const xc = x0 + (t + 0.5) * largo;
                const r = azar(xc, y);
                const [lng, lat] = deRejilla(xc, y);
                salida.push({
                    lng,
                    lat,
                    // El tramo entero: las matas del atlas ya dejan su
                    // aire entre planta y planta.
                    largo,
                    alto: perfil.alto * (0.86 + 0.28 * r),
                    ancho: perfil.ancho * (0.85 + 0.3 * azar(y, xc)),
                    angulo: celda.angulo ?? 0,
                    color: perfil.color,
                    punta: perfil.punta,
                    forma: perfil.forma,
                    // El color del mecate (su cultivo, o gris si es de otra
                    // zona): la capa lo mezcla un poco en la hoja para que se
                    // siga leyendo qué es qué.
                    tinte: hexARgb(celda.color),
                    semilla: r,
                });
            }
        });
        return salida;
    };

    let factor = 1;
    let tramos = planear(factor);
    while (tramos.length > TOPE_TRAMOS && factor < 64) {
        factor *= Math.ceil(tramos.length / TOPE_TRAMOS) + 0.001;
        tramos = planear(factor);
    }
    return tramos;
}

// Tope de plantas individuales (modelos de cerca y media). Una parcela de 5 ha de maíz
// son ~180 000 matas; por encima se deja de dar modelo a cada una y la capa se
// queda con los tramos, que ya representan el surco entero.
export const TOPE_PLANTAS = 80000;

/**
 * Una entrada por PLANTA, con su separación real a lo largo del surco, un
 * pequeño desvío y giro propios (en el campo no hay dos iguales). Mismos
 * surcos que `tramosDeSurcos`. Devuelve [] si pasan de `tope`.
 * @returns {Array<{lng:number, lat:number, alto:number, ancho:number, giro:number, forma:number, color:number[], punta:number[], tinte:number[]|null, semilla:number}>}
 */
export function plantasDeSurcos(celdas, perfilDe, tope = TOPE_PLANTAS) {
    const salida = [];
    let desborde = false;
    recorrerSurcos(celdas, perfilDe, (celda, perfil, y, x0, x1, deRejilla) => {
        if (desborde) return;
        const paso = perfil.planta ?? 0.4;
        const n = Math.max(1, Math.floor((x1 - x0) / paso));
        const holgura = (x1 - x0 - (n - 1) * paso) / 2;
        const angulo = celda.angulo ?? 0;
        const tinte = hexARgb(celda.color);
        for (let t = 0; t < n; t++) {
            if (salida.length >= tope) { desborde = true; return; }
            const r = azar(x0 + t, y);
            const xc = x0 + holgura + t * paso + (azar(y, t) - 0.5) * paso * 0.3;
            const yc = y + (azar(t, y + 1) - 0.5) * Math.min(0.12, perfil.surco * 0.15);
            const [lng, lat] = deRejilla(xc, yc);
            salida.push({
                lng,
                lat,
                alto: perfil.alto * (0.82 + 0.36 * r),
                ancho: perfil.ancho * (0.8 + 0.4 * azar(y, xc)),
                // Maíz: las hojas se abren a lo largo del surco (±25°); matas
                // y rastreras, en cualquier dirección.
                giro: perfil.forma === 0 ? angulo + (r - 0.5) * 0.9 + (t % 2) * Math.PI : r * Math.PI * 2,
                forma: perfil.forma,
                color: perfil.color,
                punta: perfil.punta,
                tinte,
                semilla: r,
            });
        }
    });
    return desborde ? [] : salida;
}
