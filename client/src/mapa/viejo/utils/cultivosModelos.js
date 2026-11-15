// Modelos 3D de planta, uno por porte, para la vista CERCANA de los cultivos
// (utils/cultivosCapa3d.js). Reportado: "no parece la mata de cultivo, parece
// un elemento 3D genérico". Los tramos con planos y atlas sirven de lejos; de
// cerca cada planta es geometría de verdad:
//
//   0 caña (maíz): tallo cónico, hojas largas arqueadas que se abren alternas,
//     espiga y mazorca con su hoja envolvente.
//   1 mata (frijol, chile, tomate): tallo corto y un domo de hojas ovaladas
//     inclinadas hacia fuera, con flores o frutos.
//   2 rastrera (calabaza): hojas anchas y lobuladas casi a ras de suelo, guía
//     y, a veces, el calabazo.
//
// Todas normalizadas: base en y = 0, alto 1, radio horizontal ~0.5. La
// instancia las escala al alto y ancho reales del cultivo. Low-poly a
// propósito (90-150 triángulos): una parcela son miles.
//
// Sin color propio: `aCanal` = (luz, máscara de punta). La luz varía por hoja y
// por altura (el haz de arriba más claro, lo de abajo en sombra); la máscara
// marca espiga, flor o fruto. El color real lo pone el shader con el del
// cultivo, igual que el atlas de los tramos.
import * as THREE from 'three';

function Constructor() {
    const pos = [];
    const canal = [];
    const tri = (a, b, c, luz, punta = 0) => {
        pos.push(...a, ...b, ...c);
        for (let i = 0; i < 3; i++) canal.push(luz, punta);
    };
    const quad = (a, b, c, d, luz, punta = 0) => { tri(a, b, c, luz, punta); tri(a, c, d, luz, punta); };
    const construir = () => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('aCanal', new THREE.Float32BufferAttribute(canal, 2));
        // Normales por cara: el low-poly se lee por sus facetas.
        geo.computeVertexNormals();
        return geo;
    };
    return { tri, quad, construir };
}

// Pseudoaleatorio fijo: el modelo sale igual siempre.
function azarFijo(semilla) {
    let s = semilla;
    return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

// Cono de `lados` caras laterales entre y0 (radio r0) e y1 (radio r1).
function tronco(k, lados, y0, r0, y1, r1, luz, punta = 0, cx = 0, cz = 0) {
    for (let i = 0; i < lados; i++) {
        const a0 = (i / lados) * Math.PI * 2, a1 = ((i + 1) / lados) * Math.PI * 2;
        const p = (a, r, y) => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
        k.quad(p(a0, r0, y0), p(a1, r0, y0), p(a1, r1, y1), p(a0, r1, y1), luz, punta);
    }
}

/**
 * Hoja-cinta de maíz: nace en el tallo a `y0`, sale en dirección `azimut`,
 * sube y cae en arco. `segs` tramos, más estrecha en la punta.
 */
function hojaCinta(k, y0, azimut, largo, ancho, caida, luz) {
    const segs = 4;
    const dx = Math.cos(azimut), dz = Math.sin(azimut);
    const px = -dz, pz = dx; // perpendicular horizontal
    const punto = (t) => {
        const r = largo * t;
        // Sube al principio y cae hacia la punta.
        // Nunca bajo el suelo: la hoja de abajo se apoya en él.
        const y = Math.max(0.02, y0 + largo * (0.55 * t - caida * t * t));
        return [dx * r, y, dz * r];
    };
    for (let s = 0; s < segs; s++) {
        const t0 = s / segs, t1 = (s + 1) / segs;
        const a = punto(t0), b = punto(t1);
        const w0 = ancho * (1 - t0 * 0.85) * (s === 0 ? 0.5 : 1), w1 = ancho * (1 - t1 * 0.85);
        // Un pliegue en V a lo largo del nervio: con volumen, no un papel.
        const n0 = [a[0], a[1] + w0 * 0.25, a[2]], n1 = [b[0], b[1] + w1 * 0.25, b[2]];
        const l = luz + 0.12 * t0;
        k.quad([a[0] + px * w0, a[1], a[2] + pz * w0], [b[0] + px * w1, b[1], b[2] + pz * w1], n1, n0, l);
        k.quad(n0, n1, [b[0] - px * w1, b[1], b[2] - pz * w1], [a[0] - px * w0, a[1], a[2] - pz * w0], l - 0.08);
    }
}

function modeloCana() {
    const k = Constructor();
    const azar = azarFijo(11);
    tronco(k, 5, 0, 0.045, 0.92, 0.018, 0.25);
    // Hojas alternas, a dos lados del tallo (el maíz las abre en un plano), con
    // un leve giro por nudo.
    const hojas = 7;
    for (let h = 0; h < hojas; h++) {
        const y = 0.16 + h * 0.105;
        const lado = h % 2 ? Math.PI : 0;
        const giro = (azar() - 0.5) * 0.5;
        const largo = 0.52 - Math.abs(h - 2.5) * 0.045;
        hojaCinta(k, y, lado + giro, largo, 0.045, 0.95 + azar() * 0.3, 0.45 + azar() * 0.25);
    }
    // Espiga: tres ramas finas.
    for (let e = 0; e < 3; e++) {
        const a = (e / 3) * Math.PI * 2;
        const base = [0, 0.9, 0];
        const punta = [Math.cos(a) * 0.08, 1.0, Math.sin(a) * 0.08];
        const lado = [Math.cos(a + 1.6) * 0.012, 0, Math.sin(a + 1.6) * 0.012];
        k.tri([base[0] + lado[0], base[1], base[2] + lado[2]], [base[0] - lado[0], base[1], base[2] - lado[2]], punta, 0.9, 1);
    }
    // Mazorca con su totomoxtle, pegada al tallo a media altura.
    tronco(k, 5, 0.42, 0.012, 0.5, 0.05, 0.55, 0.35, 0.05, 0);
    tronco(k, 5, 0.5, 0.05, 0.62, 0.008, 0.6, 0.35, 0.05, 0);
    return k.construir();
}

/** Hoja ovalada plana (rombo con punta), del tallo hacia fuera. */
function hojaOval(k, centro, azimut, inclinacion, largo, ancho, luz) {
    const dx = Math.cos(azimut), dz = Math.sin(azimut);
    const px = -dz, pz = dx;
    const sube = Math.sin(inclinacion), sale = Math.cos(inclinacion);
    const p = (t, w) => [
        centro[0] + dx * sale * largo * t + px * w,
        centro[1] + sube * largo * t,
        centro[2] + dz * sale * largo * t + pz * w,
    ];
    const nervio = (t) => { const q = p(t, 0); q[1] += ancho * 0.18; return q; };
    k.tri(p(0, 0), p(0.45, ancho), nervio(0.45), luz);
    k.tri(p(0, 0), nervio(0.45), p(0.45, -ancho), luz - 0.06);
    k.tri(p(0.45, ancho), p(1, 0), nervio(0.45), luz + 0.05);
    k.tri(nervio(0.45), p(1, 0), p(0.45, -ancho), luz - 0.02);
}

function modeloMata() {
    const k = Constructor();
    const azar = azarFijo(23);
    tronco(k, 4, 0, 0.03, 0.55, 0.015, 0.2);
    // Domo: tres pisos de hojas, más abiertas abajo y más erguidas arriba.
    const pisos = [[0.18, 6, 0.1, 0.36], [0.42, 6, 0.35, 0.32], [0.66, 5, 0.7, 0.26]];
    for (const [y, n, incl, largo] of pisos) {
        for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2 + y * 7 + (azar() - 0.5) * 0.4;
            hojaOval(k, [0, y, 0], a, incl + (azar() - 0.5) * 0.3, largo * (0.85 + azar() * 0.3), 0.09, 0.4 + y * 0.45 + azar() * 0.1);
        }
    }
    // Flores o frutos: pequeñas pirámides entre las hojas.
    for (let f = 0; f < 5; f++) {
        const a = azar() * Math.PI * 2, r = 0.18 + azar() * 0.2, y = 0.3 + azar() * 0.5;
        const c = [Math.cos(a) * r, y, Math.sin(a) * r];
        const t = 0.05;
        const v = [[c[0] - t, c[1], c[2] - t], [c[0] + t, c[1], c[2] - t], [c[0], c[1], c[2] + t]];
        const cima = [c[0], c[1] - t * 1.6, c[2]];
        k.tri(v[0], v[1], v[2], 1, 1);
        k.tri(v[0], cima, v[1], 0.8, 1);
        k.tri(v[1], cima, v[2], 0.8, 1);
        k.tri(v[2], cima, v[0], 0.8, 1);
    }
    return k.construir();
}

/** Hoja de calabaza: abanico de lóbulos casi horizontal, sobre un pecíolo. */
function hojaLobulada(k, centro, azimut, radio, alzado, luz) {
    const lobulos = 5;
    const c = [centro[0], centro[1] + alzado, centro[2]];
    for (let l = 0; l < lobulos; l++) {
        const a0 = azimut + ((l - 2.5) / lobulos) * 2.6;
        const a1 = azimut + ((l - 1.5) / lobulos) * 2.6;
        const am = (a0 + a1) / 2;
        const borde = (a, r, dy) => [c[0] + Math.cos(a) * r, c[1] + dy, c[2] + Math.sin(a) * r];
        // Cada lóbulo con su punta: el borde festoneado de la hoja.
        k.tri(c, borde(a0, radio * 0.8, -0.04), borde(am, radio, -0.02), luz + (l % 2) * 0.06);
        k.tri(c, borde(am, radio, -0.02), borde(a1, radio * 0.8, -0.04), luz - 0.04);
    }
    // Pecíolo: del suelo a la hoja.
    const s = [centro[0], 0.02, centro[2]];
    k.tri(s, [c[0] + 0.012, c[1] - 0.01, c[2]], [c[0] - 0.012, c[1] - 0.01, c[2]], 0.3);
}

function modeloRastrera() {
    const k = Constructor();
    const azar = azarFijo(37);
    // Guía rastrera: dos tramos serpenteando a ras de suelo.
    let prev = [-0.45, 0.03, (azar() - 0.5) * 0.2];
    for (let g = 1; g <= 4; g++) {
        const sig = [-0.45 + g * 0.225, 0.03, (azar() - 0.5) * 0.25];
        k.quad([prev[0], 0.0, prev[2] - 0.012], [sig[0], 0.0, sig[2] - 0.012], [sig[0], 0.05, sig[2]], [prev[0], 0.05, prev[2]], 0.3);
        prev = sig;
    }
    for (let h = 0; h < 7; h++) {
        const a = azar() * Math.PI * 2, r = Math.sqrt(azar()) * 0.32;
        hojaLobulada(k, [Math.cos(a) * r, 0, Math.sin(a) * r], azar() * Math.PI * 2, 0.16 + azar() * 0.08, 0.35 + azar() * 0.55, 0.45 + azar() * 0.35);
    }
    // Flor amarilla y el calabazo (octaedro achatado).
    const fr = [0.18, 0.1, -0.12], rx = 0.11, ry = 0.08;
    const ejes = [[rx, 0, 0], [-rx, 0, 0], [0, 0, rx], [0, 0, -rx]];
    const arriba = [fr[0], fr[1] + ry, fr[2]], abajo = [fr[0], fr[1] - ry, fr[2]];
    const e = ejes.map(([x, , z]) => [fr[0] + x, fr[1], fr[2] + z]);
    const orden = [0, 2, 1, 3];
    for (let i = 0; i < 4; i++) {
        const a = e[orden[i]], b = e[orden[(i + 1) % 4]];
        k.tri(a, b, arriba, 0.95, 1);
        k.tri(b, a, abajo, 0.7, 1);
    }
    return k.construir();
}

/** Las tres geometrías, por índice de `forma` (ver utils/cultivosSurcos.js). */
export function modelosDePlanta() {
    return [modeloCana(), modeloMata(), modeloRastrera()];
}

// ── Modelos SIMPLES para la vista media (6-12 triángulos) ───────────────────
// Misma silueta y mismo canal que los detallados, para que al cruzar el radio
// de LOD la planta no cambie de color ni de porte: solo pierde hojas.

function simpleCana() {
    const k = Constructor();
    // Tallo como pirámide fina y cuatro hojas en abanico, dos por lado.
    k.tri([-0.03, 0, 0], [0.03, 0, 0], [0, 1, 0], 0.3);
    k.tri([0, 0, -0.03], [0, 0, 0.03], [0, 1, 0], 0.25);
    for (const [y, lado, largo] of [[0.3, 1, 0.5], [0.45, -1, 0.48], [0.6, 1, 0.42], [0.75, -1, 0.34]]) {
        const base = [0, y, 0];
        const punta = [lado * largo, y + 0.08, 0];
        k.tri([0, y + 0.06, 0.035], base, punta, 0.55 + y * 0.3);
        k.tri(base, [0, y + 0.06, -0.035], punta, 0.5 + y * 0.3);
    }
    k.tri([-0.05, 0.92, 0], [0.05, 0.92, 0], [0, 1.0, 0], 0.9, 1); // espiga
    return k.construir();
}

function simpleMata() {
    const k = Constructor();
    // Domo octaédrico con la mitad de arriba más clara.
    const r = 0.42, y = 0.42, cima = [0, 0.85, 0], base = [0, 0.05, 0];
    const anillo = [0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i / 6) * Math.PI * 2;
        return [Math.cos(a) * r, y, Math.sin(a) * r];
    });
    for (let i = 0; i < 6; i++) {
        const a = anillo[i], b = anillo[(i + 1) % 6];
        k.tri(a, b, cima, 0.7 + (i % 2) * 0.08);
        k.tri(b, a, base, 0.35);
    }
    return k.construir();
}

function simpleRastrera() {
    const k = Constructor();
    // Mata rastrera como un montículo bajo de hojas: un abanico de 7 lados con
    // el borde festoneado a distinta altura y luz casi pareja. La estrella de
    // antes, repetida en rejilla, dibujaba molinillos sobre la parcela.
    const lados = 7;
    const c = [0, 0.34, 0];
    const borde = [];
    for (let i = 0; i < lados; i++) {
        const a = (i / lados) * Math.PI * 2 + 0.3;
        const r = i % 2 ? 0.5 : 0.4;
        borde.push([Math.cos(a) * r, 0.1 + (i % 3) * 0.04, Math.sin(a) * r]);
    }
    for (let i = 0; i < lados; i++) k.tri(c, borde[i], borde[(i + 1) % lados], 0.56 + ((i * 3) % 4) * 0.025);
    k.tri([0.1, 0.2, 0.1], [0.22, 0.2, 0.1], [0.16, 0.36, 0.16], 0.9, 1);
    return k.construir();
}

/** Versiones simples de los tres portes, mismo orden que `modelosDePlanta`. */
export function modelosSimplesDePlanta() {
    return [simpleCana(), simpleMata(), simpleRastrera()];
}
