// El atlas de los impostores de árboles (arbolesImpostores.js) pintado con los dibujos del estilo
// «Ilustrado» (mapa/ilustrado/) en vez de fotografiar los modelos 3D.
//
// El impostor ya ES una tarjeta que gira hacia la cámara y elige entre cuatro fotos laterales (sur, este,
// norte, oeste) y una cenital, así que lo más barato es cambiar solo la textura: misma geometría, mismas
// bandas, mismo viento y mismo costo (2 triángulos por árbol), y con `NIVELES_GEOMETRIA` apagado en este
// estilo las tarjetas valen también de cerca. El atlas conserva la rejilla de `dimensionesAtlas` (una celda
// por especie × variante, 5 filas: 4 azimuts + cenital), pintado en canvas 2D y en pedazos (sin congelar el hilo).
import * as THREE from 'three';
import { Escena } from '../../ilustrado/escena2d.js';
import { leerPaleta } from '../../ilustrado/colores.js';
import { PIEZAS } from '../../ilustrado/dibujos.js';
import {
    AZIMUTS, FILAS_ATLAS, LADO_CELDA, ANCHO_ENCUADRE, BASE_ENCUADRE, TECHO_ENCUADRE, ELEVACION_LATERAL, dimensionesAtlas, columnaAtlas,
} from './arbolesImpostores';

const COS_E = Math.cos(ELEVACION_LATERAL), SEN_E = Math.sin(ELEVACION_LATERAL);

// Qué dibujo le toca a cada especie (orden de PERFILES en arbolesModelos.js) y para cada una de sus dos
// variantes: [familia, variante]. arbol: 0 ceiba, 1 ramón (copa redonda), 2 palma, 3 frutal.
const A = (v) => ['arbol', v], H = (v) => ['planta', v];
const DIBUJOS = [
    [A(3), A(1)], // chaká
    [A(1), A(3)], // chechén
    [A(3), A(1)], // jabín
    [A(1), A(1)], // ramón
    [A(0), A(0)], // ceiba
    [A(1), A(3)], // álamo
    [A(0), A(3)], // flamboyán
    [A(1), A(3)], [A(3), A(1)], [A(1), A(1)], // mangles
    [H(0), H(1)], [H(1), H(0)], // botoncillo, tsiuché
    [H(0), H(1)], [H(0), H(0)], [H(1), H(1)], // zacate, henequén, sibal
];
// Radio de copa y alto de cada dibujo (en metros del dibujo) y proporción radio/alto TÍPICA de lo que representa.
const MEDIDAS = {
    arbol: [[5.6, 9.5], [4.2, 9.2], [3.1, 8.0], [3.4, 7.5]],
    planta: [[0.75, 0.8], [0.75, 0.85]],
};
const PROPORCION = { arbol: 0.5, planta: 0.8 };

const lienzo = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

function* hornear(especies, variantes) {
    leerPaleta(); // llena la paleta COMPARTIDA (P) con el tema de ahora: los dibujos la leen (sin esto, árboles primero = TypeError, y al cambiar de tema salían con la vieja)
    const { columnas, ancho, alto } = dimensionesAtlas(especies * variantes);
    const atlas = lienzo(ancho, alto);
    const A2 = atlas.getContext('2d');
    const S = LADO_CELDA;
    const obj = lienzo(S, S), sue = lienzo(S, S);
    const O = obj.getContext('2d'), U = sue.getContext('2d');
    for (let e = 0; e < especies; e += 1) {
        for (let v = 0; v < variantes; v += 1) {
            const [fam, dv] = DIBUJOS[e % DIBUJOS.length][v % 2];
            const pz = PIEZAS[fam];
            const [Rd, Hd] = MEDIDAS[fam][dv];
            const rho = PROPORCION[fam];
            // El cuadro del impostor para un árbol de alto 1 y radio rho (VERTEX en arbolesImpostores.js).
            const vLat0 = BASE_ENCUADRE * COS_E - ANCHO_ENCUADRE * SEN_E * rho;
            const vLat1 = TECHO_ENCUADRE * COS_E + ANCHO_ENCUADRE * SEN_E * rho;
            const hq = vLat1 - vLat0, pie = -vLat0 / hq;
            const px = S / (2 * ANCHO_ENCUADRE * Rd);
            const ky = (S / hq / Hd) / px;
            const celda = columnaAtlas(e, v, variantes);
            const x = (celda % columnas) * S;
            const y0 = Math.floor(celda / columnas) * FILAS_ATLAS * S;
            for (let fila = 0; fila < FILAS_ATLAS; fila += 1) {
                O.clearRect(0, 0, S, S); U.clearRect(0, 0, S, S);
                // La última fila es la CENITAL (el impostor la usa al mirar desde arriba): se dibuja en planta, no otra vista de lado.
                const esc = new Escena(O, U, { az: fila < AZIMUTS ? fila * 2 : 0, elev: fila < AZIMUTS ? undefined : Math.PI / 2, px, cx: S / 2, cy: S * (1 - pie), lado: S, ky });
                pz.dibujar(esc, 0, dv);
                esc.flush();
                const y = alto - (y0 + fila * S) - S; // el atlas se lee con el origen ABAJO (fila 0 = la de más abajo)
                A2.save();
                A2.beginPath(); A2.rect(x, y, S, S); A2.clip();
                // Sin la sombra dibujada (el impostor trae la suya) y SIN halo claro: con alfa 0.54 pasaba el
                // umbral del impostor (0.5) y salía como borde blanco sólido que parpadeaba al cambiar de mip.
                A2.drawImage(obj, x, y);
                A2.restore();
                yield;
            }
        }
    }
    return atlas;
}

/** Hornea el atlas sin congelar el hilo (cede cada ~6 ms) y devuelve la textura (sRGB, con mips). */
export async function hornearAtlasIlustrado(especies, variantes) {
    const it = hornear(especies, variantes);
    let t0 = performance.now();
    let lienzoListo = null;
    for (let r = it.next(); ; r = it.next()) {
        if (r.done) { lienzoListo = r.value; break; }
        if (performance.now() - t0 > 6) { await new Promise((ok) => setTimeout(ok, 0)); t0 = performance.now(); }
    }
    const t = new THREE.CanvasTexture(lienzoListo);
    t.colorSpace = THREE.SRGBColorSpace; // el impostor lo pasa a la salida como el atlas lineal de los modelos
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 1;
    // Ya subido a la GPU, el lienzo de ~10 MB sobra (un teléfono lo paga en RAM).
    t.onUpdate = () => { lienzoListo.width = lienzoListo.height = 1; t.onUpdate = null; };
    return t;
}
