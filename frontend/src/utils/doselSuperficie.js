// Superficie de copa: UNA sola fuente de verdad para la forma de la
// vegetación, compartida por los dos consumidores que necesitan la MISMA
// superficie píxel a píxel:
//
//   · utils/relieveVegetacion.js — la suma al DEM para que MapLibre la
//     convierta en geometría 3D real (el bulto que se ve).
//   · utils/dosel.js — la ilumina para pintar el color de cada cara (la
//     sombra propia que hace que ese bulto se lea como copa y no como
//     manchón gris).
//
// Tienen que salir de la MISMA función o la sombra pintada no coincidiría
// con las facetas de la geometría, y el efecto se rompe: verías luces y
// sombras "pegadas" en lugares que no corresponden al relieve real.
import { PMTiles } from 'pmtiles';
import { doselUrl } from './relieveConfig';

// -65792, no 0: ver el comentario largo en backend/scripts/dosel_canopy.py
// (a_terrain_rgb) — con base 0, R y G quedaban fijos en 0 para todo el
// archivo real, y GDAL los "protegía" a 1 al tilear (evita colisión con
// nodata), sumando +65792 a CADA altura sin que nadie lo pidiera. Este
// offset debe coincidir exacto con el que usó rio-rgbify al generar
// 31_dosel.pmtiles, o decodifica basura.
const BASE = -65792;
const INTERVAL = 1;
export const decodeAltura = (r, g, b) => BASE + (r * 65536 + g * 256 + b) * INTERVAL;

// SIN_DATO (255) es el valor de relleno del dataset original (ver
// backend/scripts/dosel_canopy.py, -dstnodata 255) — mar, y cualquier zona
// que el modelo GEDI/Sentinel de origen no clasificó (pasa seguido en
// núcleos urbanos densos). Debe tratarse aparte de una altura real de 0m
// (que SÍ es dato válido: "aquí no hay copa de árbol").
export const SIN_DATO = 255;

export const doselPM = new PMTiles(doselUrl());

// El dosel real solo llega a este zoom (backend/scripts/dosel_canopy.py) —
// más cerca reutilizamos EL MISMO tile ancestro (a esa resolución no hay
// más detalle real que dar) pero evaluamos el RUIDO con la coordenada de
// píxel del tile FINO que sí pidió MapLibre: la forma general de dónde hay
// copa sigue siendo el dato real, y la textura gana resolución al acercarse.
const ZOOM_DOSEL_MAX = 13;

// ── Forma de la copa ────────────────────────────────────────────────────
// Realce del CONTRASTE LOCAL: un pixel más alto que sus vecinos se separa
// más de ellos. OJO: un valor alto (se probó 2.6) convierte un pixel
// aislado — un árbol suelto entre casas — en un pico muy por encima de su
// entorno, y la malla interpola LINEAL hasta sus vecinos bajos: eso se ve
// exactamente como un pino/cono puntiagudo (bug real, reportado). De ahí el
// valor bajo + el tope duro de abajo.
const REALCE_CONTRASTE = 1.35;
const LIMITE_SOBRE_ALTURA_REAL = 1.5; // fracción extra permitida sobre la altura real
const MARGEN_LIMITE = 1.5; // metros, para que copas bajas (1-2m) no queden sin margen
const MEZCLA_SUAVIZADO = 0.35; // redondea el pico aislado a domo, ANTES de facetar

// Ruido en dos capas con propósitos DISTINTOS (esta separación es la que
// hace que se lea como árbol y no como duna):
//
//   · GRUESA, interpolada suave — la forma del racimo/copa: bultos
//     redondeados del tamaño de un grupo de árboles.
//   · FACETAS, valor plano por celda SIN interpolar — mesetas planas con
//     arista dura entre celdas vecinas. Esto es literalmente lo que hace
//     que una malla low-poly se vea facetada, y es lo que separa nuestro
//     resultado de una loma lisa: las capturas de referencia (Google Earth)
//     son caras planas con aristas visibles, no superficie continua.
//
// IMPORTANTE (medido): MapLibre tesela el terreno en 128x128 vértices por
// tile — constante interna del motor, no configurable. Un ruido que varíe
// PIXEL A PIXEL va más rápido que esa malla y se promedia hasta
// desaparecer; por eso ambas capas trabajan en CELDAS de varios píxeles.
const RUIDO_AMPLITUD_GRUESA = 4.5; // metros
const RUIDO_CELDA_GRUESA = 9; // pixeles por celda
const FACETA_AMPLITUD = 5; // metros de salto entre caras vecinas
// 6 píxeles por cara, NO menos: la malla de MapLibre toma un vértice cada 2
// píxeles del raster (128 vértices para 256 px), así que una cara de 3 px
// solo abarcaba ~1.5 vértices — no llegaba a formar una meseta plana y la
// malla la interpolaba a rampa, o sea justo la loma lisa que queríamos
// evitar. Con 6 px caben 3 vértices a la misma altura: cara plana real, con
// arista dura contra la vecina.
const FACETA_CELDA = 6; // pixeles por cara

function hashCelda(cx, cy) {
    const s = Math.sin(cx * 12.9898 + cy * 78.233) * 43758.5453;
    return s - Math.floor(s); // 0..1, determinístico por coordenada de celda ENTERA
}

// Interpolado suave (smoothstep) entre las 4 esquinas de la celda: lomas
// orgánicas, sin el patrón de rombos que deja la interpolación lineal.
function ruidoSuave(gx, gy, tamCelda) {
    const fx = gx / tamCelda, fy = gy / tamCelda;
    const cx = Math.floor(fx), cy = Math.floor(fy);
    const tx = fx - cx, ty = fy - cy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const v00 = hashCelda(cx, cy), v10 = hashCelda(cx + 1, cy);
    const v01 = hashCelda(cx, cy + 1), v11 = hashCelda(cx + 1, cy + 1);
    const a = v00 + (v10 - v00) * sx;
    const b = v01 + (v11 - v01) * sx;
    return a + (b - a) * sy;
}

// SIN interpolar: todos los píxeles de una celda comparten valor → meseta
// plana, y el salto al vecino es una arista dura. Las facetas salen de aquí.
//
// Antes de buscar la celda se DEFORMA la coordenada con un ruido suave de
// baja frecuencia ("domain warping"). Sin esa deformación las celdas son
// cuadros perfectamente alineados a los ejes, y a la vista el conjunto se
// leía como un tejido de pana / escalera regular — un artefacto evidente,
// no vegetación. Deformando, las mismas celdas se vuelven polígonos
// irregulares de bordes torcidos, que es como se ven las caras de una malla
// fotogramétrica real.
const WARP_AMPLITUD = 6; // pixeles de desplazamiento máximo
const WARP_CELDA = 13; // escala del ruido que deforma (mucho mayor que la faceta)
function ruidoFaceta(gx, gy, tamCelda) {
    const wx = gx + (ruidoSuave(gx, gy, WARP_CELDA) - 0.5) * WARP_AMPLITUD;
    // Desplazamiento del muestreo (+137/-71) para que la deformación en Y sea
    // independiente de la de X; con las mismas coordenadas ambas darían el
    // mismo valor y la deformación sería puramente diagonal.
    const wy = gy + (ruidoSuave(gx + 137, gy - 71, WARP_CELDA) - 0.5) * WARP_AMPLITUD;
    return hashCelda(Math.floor(wx / tamCelda), Math.floor(wy / tamCelda));
}

// Convolución 3x3 reutilizada por el realce y el suavizado (misma caja, lo
// único que cambia es qué se hace con el promedio local).
function porVecindad(alturas, ancho, alto, fn) {
    const salida = new Float32Array(alturas.length);
    for (let y = 0; y < alto; y++) {
        for (let x = 0; x < ancho; x++) {
            let suma = 0, cuenta = 0;
            for (let dy = -1; dy <= 1; dy++) {
                const yy = y + dy;
                if (yy < 0 || yy >= alto) continue;
                for (let dx = -1; dx <= 1; dx++) {
                    const xx = x + dx;
                    if (xx < 0 || xx >= ancho) continue;
                    suma += alturas[yy * ancho + xx];
                    cuenta++;
                }
            }
            const i = y * ancho + x;
            salida[i] = fn(alturas[i], suma / cuenta);
        }
    }
    return salida;
}

function tileAncestro(z, x, y, zAncestro) {
    const factor = 2 ** (z - zAncestro);
    return {
        z: zAncestro,
        x: Math.floor(x / factor),
        y: Math.floor(y / factor),
        factor,
        subX: x % factor,
        subY: y % factor,
    };
}

async function decodificarPng(buffer) {
    const bitmap = await createImageBitmap(new Blob([buffer]));
    const lienzo = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = lienzo.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
}

// Metros que mide un pixel del tile en el suelo — hace falta para calcular
// pendientes reales (una diferencia de 3m de altura entre píxeles significa
// una cara casi vertical a zoom 15, y casi plana a zoom 8).
export function metrosPorPixel(z, y, tam) {
    const n = 2 ** z;
    const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n)));
    return (40075016.686 * Math.cos(latRad)) / (n * tam);
}

/**
 * Alturas de copa (metros sobre el suelo, ya con relieve y facetas) para el
 * tile z/x/y pedido. Devuelve null si no hay dato de dosel ahí.
 *
 * @returns {{alturas: Float32Array, ancho: number, alto: number} | null}
 */
export async function superficieDosel(z, x, y, tamSalida = 256) {
    const anc = z > ZOOM_DOSEL_MAX
        ? tileAncestro(z, x, y, ZOOM_DOSEL_MAX)
        : { z, x, y, factor: 1, subX: 0, subY: 0 };

    const tile = await doselPM.getZxy(anc.z, anc.x, anc.y);
    if (!tile) return null;
    const img = await decodificarPng(tile.data);

    const ancho = tamSalida, alto = tamSalida;
    let alturas = new Float32Array(ancho * alto);

    // Si el tile pedido es más fino que el ancestro, cada pixel muestrea el
    // que le toca DENTRO del sub-recuadro correspondiente (recorte + escala,
    // vecino más cercano: no hay más detalle real que interpolar ahí).
    const od = img.data;
    const anchoAnc = img.width, altoAnc = img.height;
    for (let py = 0; py < alto; py++) {
        const apy = Math.min(altoAnc - 1, ((anc.subY * alto + py) / anc.factor) | 0);
        for (let px = 0; px < ancho; px++) {
            const apx = Math.min(anchoAnc - 1, ((anc.subX * ancho + px) / anc.factor) | 0);
            const i = (apy * anchoAnc + apx) * 4;
            const alt = decodeAltura(od[i], od[i + 1], od[i + 2]);
            alturas[py * ancho + px] = alt >= SIN_DATO ? 0 : alt;
        }
    }

    // Realce local, con tope duro para que ningún pixel aislado se dispare.
    const reales = alturas.slice();
    alturas = porVecindad(alturas, ancho, alto, (v, prom) => {
        const realzado = prom + (v - prom) * REALCE_CONTRASTE;
        return Math.max(0, realzado);
    });
    for (let p = 0; p < alturas.length; p++) {
        alturas[p] = Math.min(alturas[p], reales[p] * LIMITE_SOBRE_ALTURA_REAL + MARGEN_LIMITE);
    }
    // Redondea el pico aislado a domo ANTES de facetar — si se aplicara
    // después, aplanaría justo las facetas que buscamos.
    alturas = porVecindad(alturas, ancho, alto, (v, prom) => v * (1 - MEZCLA_SUAVIZADO) + prom * MEZCLA_SUAVIZADO);

    // Ruido solo donde hay copa real (>0.5m): el suelo desnudo queda liso,
    // así el relieve extra se lee como vegetación y no como terreno sucio.
    for (let p = 0; p < alturas.length; p++) {
        if (alturas[p] <= 0.5) continue;
        const px = p % ancho, py = (p / ancho) | 0;
        // Coordenada GLOBAL de pixel: la misma en tiles vecinos, así no hay
        // costura visible en el borde entre tiles.
        const gx = x * ancho + px, gy = y * alto + py;
        const racimo = (ruidoSuave(gx, gy, RUIDO_CELDA_GRUESA) - 0.5) * RUIDO_AMPLITUD_GRUESA;
        const faceta = (ruidoFaceta(gx, gy, FACETA_CELDA) - 0.5) * FACETA_AMPLITUD;
        alturas[p] = Math.max(0, alturas[p] + racimo + faceta);
    }

    return { alturas, ancho, alto };
}
