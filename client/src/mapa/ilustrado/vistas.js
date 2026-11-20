// Las piezas del estilo «Ilustrado» vistas desde OTRAS elevaciones: de lado (0°, a ras del suelo),
// en 3/4 bajo (15°), la del mapa (32°), desde arriba en 3/4 (55°) y en planta (90°). Mismo dibujo
// (dibujos.js), misma Escena (escena2d.js, opción `elev`) y la misma rejilla que el atlas del mapa:
// 8 azimuts en columnas × (variantes × cuadros) en filas.
//
// TODAVÍA NO ESTÁ CONECTADO AL MAPA. Para conectarlo:
//
//   import { hornearVistas } from './vistas.js';
//   const vistas = hornearVistas('aspersor', { elevaciones: [0, 32, 90], gama: 'media' });
//   // vistas[i] = { elev, canvas, S, filas, cols, pie, ancho }
//   //   elev   grados de esa hoja
//   //   canvas el atlas (cols × S de ancho, filas × S de alto), igual que hornearCanvas()
//   //   pie    fracción de la celda bajo el punto de apoyo EN ESA ELEVACIÓN
//   //   ancho  metros que abarca la celda en esa hoja
//   // Cada hoja se ENCUADRA sola: desde arriba la pieza se reparte alrededor de su pie y un árbol
//   // de 55° no cabe en la celda de 32°, así que se mide lo que ocupa y se ajustan pie y ancho
//   // (nunca se agranda: ancho ≥ PIEZAS[tipo].ancho). El sombreador debe usar los de la hoja en
//   // uPie y uAncho, no los de PIEZAS. A 32° salen los mismos que en el atlas del mapa.
//
// En el sombreador (material.js) se elegiría la hoja por la elevación de la cámara sobre la pieza
// (la más cercana, o fundir dos), igual que hoy se elige la columna por el azimut. Una sola textura
// por elevación; si se quieren todas en una, apilar los lienzos en vertical y sumar filas.
// Costo: cada hoja pesa lo mismo que el atlas de hoy (ver memoriaAtlas); con 5 elevaciones, ×5. El
// encuadre mide cada pieza dibujándola una vez más en un lienzo de 3×S y leyendo su alfa: hornear las
// cinco hojas de un árbol tarda ~10× lo del atlas, así que se hace una vez (o fuera de línea), no por cuadro.
//
// Sin lienzo de suelo ni halo: las tarjetas descartan el alfa < 0.42 (material.js), y todo lo que
// dibuja dibujos.js ya es opaco.
import { leerPaleta } from './colores.js';
import { Escena, ELEVACION } from './escena2d.js';
import { PIEZAS } from './dibujos.js';
import { AZIMUTS } from './atlas.js';

export const ELEVACIONES = [0, 15, 32, 55, 90];
// ponytail: copia de la tabla de lados de atlas.js (no la exporta); si cambia allá, cambiarla aquí.
const LADO = { aspersor: 96, bomba: 160, controlador: 80, maiz: 96, frijol: 72, calabaza: 72, planta: 64, arbol: 128 };
const ESCALA_GAMA = { alta: 1, media: 0.75, baja: 0.5 };
const ladoDe = (tipo, gama) => Math.max(32, Math.round((LADO[tipo] * (ESCALA_GAMA[gama] ?? 1)) / 8) * 8);

const lienzo = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const radianes = (g) => (g * Math.PI) / 180;

/**
 * Cuánto ocupa la pieza en una elevación, en px de la celda S con su escala nominal: lo que sube y lo
 * que baja del pie y lo más lejos de él a los lados (unión de azimuts, cuadros y variantes, con el
 * mismo descarte de alfa que el sombreador).
 */
function medir(pz, elev, S) {
    const M = S * 3, cx = M / 2, cy = M * 0.6;
    const c = lienzo(M, M), g = c.getContext('2d', { willReadFrequently: true });
    const px = S / pz.ancho;
    let sube = 0, baja = 0, lado = 0;
    for (let v = 0; v < pz.variantes; v += 1) {
        for (let f = 0; f < pz.frames; f += 1) {
            for (let k = 0; k < AZIMUTS; k += 1) {
                g.clearRect(0, 0, M, M);
                const e = new Escena(g, g, { az: k, px, cx, cy, lado: S, elev: radianes(elev) });
                pz.dibujar(e, f, v);
                e.flush();
                const d = g.getImageData(0, 0, M, M).data;
                for (let y = 0; y < M; y += 1) {
                    for (let x = 0; x < M; x += 1) {
                        if (d[(y * M + x) * 4 + 3] < 107) continue;
                        if (cy - y > sube) sube = cy - y;
                        if (y - cy > baja) baja = y - cy;
                        if (Math.abs(x - cx) > lado) lado = Math.abs(x - cx);
                    }
                }
            }
        }
    }
    return { sube, baja, lado };
}

/** Pie y ancho de la hoja para una elevación: 32° (la del mapa) queda como el atlas; las demás se miden. */
function encuadre(tipo, elev, S) {
    const pz = PIEZAS[tipo];
    if (Math.abs(radianes(elev) - ELEVACION) < 1e-6) return { pie: pz.pie, ancho: pz.ancho };
    const { sube, baja, lado } = medir(pz, elev, S);
    const margen = S * 0.03;
    const k = Math.min(1, (S - 2 * margen) / Math.max(1, sube + baja), (S / 2 - margen) / Math.max(1, lado));
    return { pie: (baja * k + margen) / S, ancho: pz.ancho / k };
}

/**
 * Hornea las hojas de una pieza, una por elevación.
 * @param {string} tipo  una de PIEZAS (aspersor, bomba, controlador, maiz, frijol, calabaza, planta, arbol)
 * @param {{elevaciones?: number[], gama?: 'alta'|'media'|'baja', paleta?: object, lado?: number}} o
 *   `elevaciones` en grados (0 = de lado, 90 = en planta); `lado` fuerza el lado de celda en px (para revisar de cerca).
 * @returns {{elev:number, canvas:HTMLCanvasElement, S:number, filas:number, cols:number, pie:number}[]}
 */
export function hornearVistas(tipo, { elevaciones = ELEVACIONES, gama = 'alta', paleta, lado } = {}) {
    const pz = PIEZAS[tipo];
    if (!pz) throw new Error(`Pieza ilustrada desconocida: ${tipo}`);
    if (!paleta) leerPaleta(); // los colores salen de P, que leerPaleta() rellena con el tema vigente
    const S = lado ?? ladoDe(tipo, gama);
    const filas = pz.variantes * pz.frames;
    const obj = lienzo(S, S), sue = lienzo(S, S);
    const O = obj.getContext('2d'), U = sue.getContext('2d');
    return elevaciones.map((elev) => {
        const { pie, ancho } = encuadre(tipo, elev, S);
        const px = S / ancho;
        const atlas = lienzo(AZIMUTS * S, filas * S);
        const A = atlas.getContext('2d');
        for (let v = 0; v < pz.variantes; v += 1) {
            for (let f = 0; f < pz.frames; f += 1) {
                for (let k = 0; k < AZIMUTS; k += 1) {
                    O.clearRect(0, 0, S, S); U.clearRect(0, 0, S, S);
                    const e = new Escena(O, U, { az: k, px, cx: S / 2, cy: S * (1 - pie), lado: S, elev: radianes(elev) });
                    pz.dibujar(e, f, v);
                    e.flush();
                    A.drawImage(obj, k * S, (v * pz.frames + f) * S);
                }
            }
        }
        return { elev, canvas: atlas, S, filas, cols: AZIMUTS, pie, ancho };
    });
}
