// Modelos procedurales de los árboles de la selva yucateca, por especie y por
// nivel de detalle.
//
// Sustituye a "cinco semillas de la misma copa + un cilindro de tronco común".
// Reportado: "hacer varios modelos geométricos de los árboles, más
// ramificados — hay fórmulas matemáticas que permiten hacer árboles
// ramificados — y varias muestras tanto para z como para distancia media y
// lejos; y versiones aplastadas 3D tipo sprite".
//
// Puro (solo three.js, que corre en Node): lo prueba
// __pruebas__/modelos_arboles.check.mjs sin navegador.
//
// ── La geometría de la ramificación ─────────────────────────────────────
//
// Con la descripción dada por el usuario:
//
//   · Ley de Leonardo / red de Murray: al bifurcarse, d^D = Σ dᵢ^D con la
//     dimensión fractal D ≈ 2.5 (entre 2.5 y 2.7 para estos árboles).
//   · Ángulo óptimo de bifurcación (mínima energía de bombeo):
//         cos θ₁ = (d₀⁴ + d₁⁴ − d₂⁴) / (2·d₀²·d₁²)
//     acotado a 35-50°, que es lo que la mecánica contra los vientos alisios
//     deja en la práctica.
//   · Altura acotada por el criterio de Greenhill — eso lo aplica el
//     muestreo (utils/arbolesMuestreo.js), que conoce la región; aquí el
//     modelo sale normalizado y la instancia lo escala a su altura real.
//
// ── Normalización ───────────────────────────────────────────────────────
//
// Cada modelo sale con el suelo en y = 0, altura total 1 y una huella de copa
// en planta con el ÁREA del disco unidad (ver `huellaEnPlanta`). La capa lo escala por instancia a (radio, alto, radio) en metros, así
// que la misma geometría sirve para un chaká de 7 m y uno de 12.

import * as THREE from 'three';
import { hash01 } from './arbolesMuestreo.js';

export const DIMENSION_FRACTAL = 2.5;
export const ANGULO_MIN_GRADOS = 35;
export const ANGULO_MAX_GRADOS = 50;

// Niveles de detalle. Las claves coinciden con ESTADOS (arbolesGeom.js), más
// `P`: el plano, la versión aplastada "tipo sprite" para el horizonte.
export const NIVELES = ['D', 'C', 'M', 'L', 'P'];

// Variantes de forma por especie en cada nivel: "varias muestras de las
// mismas". Dos en los niveles donde la forma se distingue; una donde el árbol
// mide unos pocos píxeles y dos formas no se diferenciarían.
export const VARIANTES_POR_NIVEL = { D: 2, C: 2, M: 2, L: 1, P: 1 };

// Las fórmulas, sueltas para poder probarlas (__pruebas__/modelos_arboles.check.mjs).

/** Radio del tronco cónico del mangle: R(z) = R₀·(1 − z/H)^α. */
export const radioConico = (z, R0, H = 1, alfa = 0.5) => R0 * Math.max(0.05, 1 - z / H) ** alfa;

/** Altura de una raíz zancuda a distancia x del tronco: h·(1 − (x/d)²). */
export const alturaZanco = (x, h, d) => h * (1 - (x / d) ** 2);

/** Flecha de una brizna en voladizo con carga repartida (Euler-Bernoulli),
 *  normalizada a flecha `delta` en la punta: δ·s²(6L² − 4Ls + s²)/(3L⁴). */
export const deflexionVoladizo = (s, L, delta) => (delta * s * s * (6 * L * L - 4 * L * s + s * s)) / (3 * L ** 4);

/** Ángulo áureo de la filotaxis, en radianes (137.5°). */
export const ANGULO_AUREO = (137.5 * Math.PI) / 180;

/** Distancia del origen a la envolvente de paraboloide y = 1 − (x²+z²)/a² a lo
 *  largo de una rama con ángulo θ desde la vertical. */
export function alcanceParaboloide(theta, a) {
    const A = Math.sin(theta) ** 2 / (a * a);
    if (A < 1e-12) return 1;
    return (-Math.cos(theta) + Math.sqrt(Math.cos(theta) ** 2 + 4 * A)) / (2 * A);
}

// Cuánto se ramifica cada nivel. `hijos[k]` = ramas por bifurcación en la
// profundidad k. El presupuesto de triángulos manda: la banda M lleva miles de
// instancias, la D unas decenas.
//
// Medido (triángulos por modelo): la primera versión de D daba 3 512 y la de C
// 400 — con miles de instancias en C eso es cuatro veces lo que dibujaba la
// copa anterior, en una GPU (Radeon R9 200 en el log) que ya pierde el
// contexto WebGL. Ajustado a ~1 300 en D y ~280 en C.
const DETALLE_POR_NIVEL = {
    D: { profundidad: 4, hijos: [3, 3, 2, 2], lados: 6, grumoDetalle: 0 },
    C: { profundidad: 3, hijos: [2, 2, 2], lados: 4, grumoDetalle: 0 },
    M: { profundidad: 1, hijos: [3], lados: 4, grumoDetalle: 0 },
    L: { profundidad: 1, hijos: [2], lados: 0, grumoDetalle: 0 },
    P: { profundidad: 0, hijos: [], lados: 0, grumoDetalle: 0 },
};

// ── Especies ────────────────────────────────────────────────────────────
//
// Mismo orden que ESPECIES en utils/arbolesMuestreo.js.
//
//   fuste       fracción de la altura que es tronco limpio antes de ramificar
//   angulos     rango de bifurcación dentro de 35-50°
//   acorta      longitud de rama hija / madre
//   foto        sesgo vertical de las ramas (+ sube, − se abre en parasol)
//   grosor      diámetro de fuste relativo a la altura
//   grumo       tamaño de los racimos de hoja
//   caduca      pierde hojas en secas (LAI 4.5 → 1.2)
//   forma       arbol | mangle | arbusto | zacate | agave | mata (ver construirModelo)
//   achata      aplastamiento vertical de los racimos (1 hemisferio, 0.3 disco)
//   angulosPrimario, pisos   ceiba: ramas principales a ~90° en pisos
//   conico, zancos, elipsoide   mangle: tronco cónico, raíces zancudas, copa elipsoide
//   pasto       se vuelve paja en secas (zacate, sibal)
//   flor        color de floración (flamboyán, mayo-julio)
export const PERFILES = [
    {
        nombre: 'chaká', corteza: [0.58, 0.30, 0.22], hoja: [0.36, 0.55, 0.20],
        fuste: 0.36, angulos: [42, 50], acorta: 0.70, foto: -0.10, grosor: 0.060, grumo: 0.95, caduca: true,
    },
    {
        nombre: 'chechén', corteza: [0.34, 0.28, 0.23], hoja: [0.20, 0.36, 0.14],
        fuste: 0.32, angulos: [36, 46], acorta: 0.72, foto: 0.05, grosor: 0.056, grumo: 1.12, caduca: true,
    },
    {
        nombre: 'jabín', corteza: [0.46, 0.44, 0.41], hoja: [0.50, 0.62, 0.28],
        fuste: 0.30, angulos: [35, 44], acorta: 0.76, foto: 0.22, grosor: 0.045, grumo: 0.72, caduca: true,
    },
    {
        nombre: 'ramón', corteza: [0.54, 0.52, 0.47], hoja: [0.15, 0.32, 0.12],
        fuste: 0.30, angulos: [35, 42], acorta: 0.70, foto: 0.16, grosor: 0.064, grumo: 1.28, caduca: false,
    },
    {
        nombre: 'ceiba', corteza: [0.50, 0.54, 0.46], hoja: [0.30, 0.48, 0.20],
        fuste: 0.55, angulos: [46, 50], acorta: 0.62, foto: -0.32, grosor: 0.058, grumo: 0.92, caduca: true,
        // Ramas principales en pisos horizontales (~90° del eje): el árbol
        // joven de la ceiba es un cilindro con pisos bien definidos.
        contrafuertes: true, angulosPrimario: [84, 90], pisos: 3,
    },
    {
        // Ficus cotinifolia: copa en hemisferio casi perfecto, perennifolio.
        nombre: 'álamo', corteza: [0.55, 0.52, 0.48], hoja: [0.16, 0.36, 0.14],
        fuste: 0.28, angulos: [38, 48], acorta: 0.72, foto: 0.30, grosor: 0.085, grumo: 1.4, caduca: false, achata: 1.0,
    },
    {
        // Delonix regia: copa en paraguas, un disco plano z = H.
        nombre: 'flamboyán', corteza: [0.52, 0.48, 0.42], hoja: [0.30, 0.55, 0.18],
        fuste: 0.34, angulos: [48, 50], acorta: 0.78, foto: -0.55, grosor: 0.06, grumo: 0.95, caduca: true,
        achata: 0.32, flor: [0.88, 0.22, 0.08],
    },
    {
        nombre: 'mangle rojo', forma: 'mangle', corteza: [0.47, 0.30, 0.22], hoja: [0.10, 0.30, 0.12],
        fuste: 0.40, angulos: [38, 48], acorta: 0.68, foto: 0.05, grosor: 0.07, grumo: 1.1, caduca: false,
        conico: true, zancos: true, elipsoide: true, achata: 0.6,
    },
    {
        nombre: 'mangle negro', forma: 'mangle', corteza: [0.30, 0.27, 0.24], hoja: [0.26, 0.36, 0.26],
        fuste: 0.35, angulos: [38, 46], acorta: 0.70, foto: 0.10, grosor: 0.065, grumo: 1.0, caduca: false,
        conico: true, elipsoide: true, achata: 0.62, neumatoforos: true,
    },
    {
        nombre: 'mangle blanco', forma: 'mangle', corteza: [0.50, 0.46, 0.40], hoja: [0.36, 0.52, 0.26],
        fuste: 0.30, angulos: [36, 46], acorta: 0.72, foto: 0.12, grosor: 0.055, grumo: 0.95, caduca: false,
        conico: true, elipsoide: true, achata: 0.66,
    },
    {
        nombre: 'botoncillo', forma: 'arbusto', corteza: [0.40, 0.35, 0.30], hoja: [0.25, 0.40, 0.22], grumo: 1.0, caduca: false,
    },
    {
        nombre: 'tsiuché', forma: 'arbusto', corteza: [0.45, 0.38, 0.30], hoja: [0.28, 0.46, 0.20], grumo: 0.9, caduca: true,
    },
    {
        nombre: 'zacate', forma: 'zacate', corteza: [0.45, 0.42, 0.30], hoja: [0.42, 0.62, 0.22], caduca: false, pasto: true,
    },
    {
        nombre: 'henequén', forma: 'agave', corteza: [0.40, 0.44, 0.38], hoja: [0.36, 0.50, 0.44], caduca: false,
    },
    {
        nombre: 'sibal', forma: 'mata', corteza: [0.40, 0.40, 0.30], hoja: [0.34, 0.50, 0.24], caduca: false, pasto: true,
    },
];

/**
 * Ángulo de bifurcación (radianes) para la rama de diámetro `d1`, con `d0` el
 * de la madre y `d2` el equivalente del resto de hijas. Fórmula de mínima
 * energía de bombeo, acotada al rango de la especie.
 */
export function anguloBifurcacion(d0, d1, d2, [minG, maxG]) {
    const c = (d0 ** 4 + d1 ** 4 - d2 ** 4) / (2 * d0 * d0 * d1 * d1);
    const theta = Math.acos(Math.max(-1, Math.min(1, c)));
    const min = (minG * Math.PI) / 180;
    const max = (maxG * Math.PI) / 180;
    return Math.max(min, Math.min(max, theta));
}

/** Diámetros hijos por la ley de Leonardo/Murray: Σ dᵢ^D = d^D. */
export function diametrosHijos(d, pesos, D = DIMENSION_FRACTAL) {
    const total = pesos.reduce((a, b) => a + b, 0);
    return pesos.map((w) => d * (w / total) ** (1 / D));
}

// ── Construcción de piezas ──────────────────────────────────────────────

const Y = new THREE.Vector3(0, 1, 0);

/** Base ortonormal perpendicular a `dir`. */
function perpendiculares(dir) {
    const a = Math.abs(dir.y) < 0.9 ? Y : new THREE.Vector3(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(dir, a).normalize();
    const v = new THREE.Vector3().crossVectors(dir, u).normalize();
    return [u, v];
}

// Centro del anillo de cada vértice de madera (índice de vértice, x, y, z), lo llena `segmento` y
// `nudo` mientras `construirModelo` arma un árbol. Sirve para dos cosas (reportado: «los troncos están
// huecos, no son circulares»): normales REDONDAS (del centro hacia afuera, no una por cara) y el eje
// de cada rama para que el estirón de la instancia con la copa no la aplaste como tabla.
let CENTROS = null;
const anotar = (pos, c) => { if (CENTROS) CENTROS.push(pos.length / 3 - 1, c.x, c.y, c.z); };

/** Tronco cónico de `lados` caras entre p0 (radio r0) y p1 (radio r1). */
function segmento(pos, col, p0, p1, r0, r1, lados, color, oscuroBase) {
    const dir = new THREE.Vector3().subVectors(p1, p0).normalize();
    const [u, v] = perpendiculares(dir);
    const anillo = (c, r, k) => {
        const ang = (k / lados) * Math.PI * 2;
        return new THREE.Vector3().copy(c)
            .addScaledVector(u, Math.cos(ang) * r)
            .addScaledVector(v, Math.sin(ang) * r);
    };
    for (let k = 0; k < lados; k++) {
        const a0 = anillo(p0, r0, k); const a1 = anillo(p0, r0, k + 1);
        const b0 = anillo(p1, r1, k); const b1 = anillo(p1, r1, k + 1);
        // Luz de corteza: más clara en la cara iluminada (hacia +x+z).
        const luz = 0.82 + 0.18 * (0.5 + 0.5 * Math.cos(((k + 0.5) / lados) * Math.PI * 2 - 0.8));
        const cA = color.map((c) => c * luz * oscuroBase);
        const cB = color.map((c) => c * luz);
        // Antihorario visto desde FUERA (cara frontal hacia afuera). Antes iba al revés: el material
        // descarta las caras de atrás, así que se veía la mitad lejana del tubo POR DENTRO, como un
        // medio cilindro hundido (reportado con dibujo: «huecos, como si les faltara la otra mitad»).
        for (const [p, c, o] of [[a0, cA, p0], [a1, cA, p0], [b0, cB, p1], [a1, cA, p0], [b1, cB, p1], [b0, cB, p1]]) {
            pos.push(p.x, p.y, p.z);
            col.push(c[0], c[1], c[2]);
            anotar(pos, o);
        }
    }
}

/**
 * Nudo: un bicono de `lados` caras en una unión (horqueta, cima del fuste). Tapa la boca abierta
 * de los tubos y la rendija en cuña entre la madre y sus hijas: sin él se veía el tronco HUECO.
 */
function nudo(pos, col, c, r, lados, color, dir) {
    const [u, v] = perpendiculares(dir);
    const arriba = new THREE.Vector3().copy(c).addScaledVector(dir, r * 0.9);
    const abajo = new THREE.Vector3().copy(c).addScaledVector(dir, -r * 0.6);
    const anillo = (k) => {
        const ang = (k / lados) * Math.PI * 2;
        return new THREE.Vector3().copy(c).addScaledVector(u, Math.cos(ang) * r).addScaledVector(v, Math.sin(ang) * r);
    };
    for (let k = 0; k < lados; k++) {
        const a = anillo(k), b = anillo(k + 1);
        for (const p of [arriba, a, b, abajo, b, a]) {
            pos.push(p.x, p.y, p.z);
            col.push(color[0], color[1], color[2]);
            anotar(pos, c);
        }
    }
}

/** Racimo de hojas: icosaedro deformado, sombreado de dentro a fuera. */
function racimo(pos, col, centro, radio, detalle, color, semilla, ejeCopa, achata) {
    const ico = new THREE.IcosahedronGeometry(1, detalle);
    const p = ico.attributes.position;
    // Deformación determinista por VÉRTICE (por su posición, no por índice):
    // los vértices compartidos entre caras se mueven igual y no se abren
    // grietas en la malla.
    for (let i = 0; i < p.count; i++) {
        const x = p.getX(i); const y = p.getY(i); const z = p.getZ(i);
        const k = hash01(Math.round(x * 1000) + semilla * 7919, Math.round(z * 1000) + Math.round(y * 1000) * 31, 17);
        const s = radio * (0.78 + 0.44 * k);
        const px = centro.x + x * s;
        const py = centro.y + y * s * achata;
        const pz = centro.z + z * s;
        pos.push(px, py, pz);
        // Sombreado: arriba y hacia fuera claro, abajo y hacia el eje oscuro.
        // Es la oclusión que da el volumen de la copa sin luz de sombra real.
        const arriba = 0.5 + 0.5 * y;
        const fuera = Math.min(1, Math.hypot(px - ejeCopa.x, pz - ejeCopa.z) / (radio * 3));
        const f = (0.62 + 0.30 * arriba + 0.14 * fuera) * (0.92 + 0.16 * k);
        col.push(color[0] * f, color[1] * f, color[2] * f);
    }
    ico.dispose();
}

/**
 * Construye el modelo de una especie a un nivel de detalle.
 *
 * @param {number} especie  índice en PERFILES
 * @param {'D'|'C'|'M'|'L'|'P'} nivel
 * @param {number} semilla  variante de forma (entero)
 * @returns {{ramas: THREE.BufferGeometry|null, follaje: THREE.BufferGeometry, triangulos: number}}
 */
// ── Estilo de la selva (pedido con capturas de referencia, 2026-11-13) ──
//
// «Me gustaría que los árboles se vean así»: fustes ALTOS y DELGADOS, copa de racimos REDONDOS
// agrupados arriba y verdes más claros; antes eran parasoles oscuros de tronco corto. Mismo motor
// (ramificación de Leonardo/Murray y racimos de icosaedro) y mismo presupuesto de triángulos: solo
// cambian proporciones y color. Se respeta lo que define a una especie por su forma (el paraguas del
// flamboyán, los mangles, arbustos y pastos).
// Segunda vuelta («los troncos no parecen troncos»): un fuste limpio hasta la mitad se leía como
// POSTE metido en la copa. Ahora el fuste parte a un tercio en 2-3 brazos gruesos y empinados
// (horqueta en V, como los árboles de la selva baja) que suben hasta la copa: se ve madera alta y
// delgada, pero ramificada. Un poco más grueso (×0.75) para que la horqueta tenga cuerpo.
export const ESTILO_SELVA = { fusteMin: 0.34, grosor: 0.75, achataMin: 0.88, aclara: [1.2, 1.13, 1.02], horqueta: [28, 38] };
function estilizar(perfil) {
    const forma = perfil.forma ?? 'arbol';
    if (forma !== 'arbol' || perfil.conico || (perfil.achata != null && perfil.achata < 0.5)) return perfil;
    return {
        ...perfil,
        fuste: Math.max(perfil.fuste, ESTILO_SELVA.fusteMin),
        grosor: perfil.grosor * ESTILO_SELVA.grosor,
        foto: Math.max(perfil.foto, 0.04),
        angulosPrimario: perfil.angulosPrimario ?? ESTILO_SELVA.horqueta,
        achata: Math.max(perfil.achata ?? 0.8, ESTILO_SELVA.achataMin),
        hoja: perfil.hoja.map((c, i) => Math.min(1, c * ESTILO_SELVA.aclara[i])),
    };
}

export function construirModelo(especie, nivel, semilla = 0) {
    const perfil = estilizar(PERFILES[especie] ?? PERFILES[0]);
    const cfg = DETALLE_POR_NIVEL[nivel];
    const posR = []; const colR = [];
    CENTROS = [];
    const posF = []; const colF = [];

    const azar = (a, b) => hash01(especie * 131 + semilla * 977 + a, b, 23);
    const H = 1;
    const dFuste = perfil.grosor * H;
    const ejeCopa = new THREE.Vector3(0, 0, 0);

    if (nivel === 'P') {
        // ── El plano: aplastado "tipo sprite", pero geometría real ─────
        //
        // Un octaedro achatado de 8 caras con el color de la especie. Mismo
        // material, misma luz y misma ruta de color que el resto de bandas:
        // no puede salir negro ni blanco como el sprite de textura (dos bugs
        // de shader seguidos cuando existía). Se usa por debajo de unos
        // píxeles de árbol, donde solo importa la mancha y su tono.
        const oct = new THREE.OctahedronGeometry(1, 0);
        const p = oct.attributes.position;
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i); const y = p.getY(i); const z = p.getZ(i);
            posF.push(x, 0.62 + y * 0.30, z);
            const f = 0.72 + 0.28 * (0.5 + 0.5 * y);
            colF.push(perfil.hoja[0] * f, perfil.hoja[1] * f, perfil.hoja[2] * f);
        }
        oct.dispose();
        return empaquetar(null, null, posF, colF);
    }
    const forma = perfil.forma ?? 'arbol';
    if (forma === 'zacate' || forma === 'mata') return construirFilamentos(perfil, nivel, azar, forma === 'mata');
    if (forma === 'agave') return construirAgave(perfil, nivel, azar);
    if (forma === 'arbusto') return construirArbusto(perfil, nivel, azar);

    // ── Fuste ───────────────────────────────────────────────────────────
    const inclinacion = (azar(1, 1) - 0.5) * 0.12;
    const alturaFuste = perfil.fuste * H;
    const cimaFuste = new THREE.Vector3(inclinacion * alturaFuste, alturaFuste, (azar(2, 1) - 0.5) * 0.12 * alturaFuste);
    if (cfg.lados > 0) {
        // Enterrado un poco bajo el suelo: en pendiente, una base plana a ras
        // deja ver cielo.
        if (perfil.conico) {
            // Tronco cónico del mangle: R(z) = R₀·(1 − z/H)^α, α = 0.5. Cuatro
            // tramos, cada uno con el radio de la fórmula en sus extremos.
            const TRAMOS = nivel === 'D' || nivel === 'C' ? 4 : 2;
            const R0 = dFuste / 2;
            const radioEn = (zz) => radioConico(zz, R0, H, 0.5);
            let anterior = new THREE.Vector3(0, -0.04, 0);
            for (let k = 1; k <= TRAMOS; k++) {
                const siguiente = new THREE.Vector3().copy(cimaFuste).multiplyScalar(k / TRAMOS);
                segmento(posR, colR, anterior, siguiente, radioEn(anterior.y), radioEn(siguiente.y),
                    cfg.lados, perfil.corteza, 0.75);
                anterior = siguiente;
            }
        } else {
            // De cerca (D, C), el fuste en TRAMOS que se adelgazan, con ensanche al pie y el tono
            // oscureciendo parejo hacia el suelo: con el fuste largo y delgado del estilo de selva, un
            // solo prisma recto se leía como un poste facetado (reportado: «los troncos no están bien
            // logrados»). Lejos, un tramo como antes.
            const TRAMOS = nivel === 'D' ? 3 : nivel === 'C' ? 2 : 1;
            const R0 = dFuste / 2;
            const radioEn = (t) => R0 * (1 - 0.32 * t) * (t < 0.12 ? 1 + 0.45 * (1 - t / 0.12) ** 2 : 1);
            const tonoEn = (t) => 0.72 + 0.28 * t;
            let anterior = new THREE.Vector3(0, -0.04, 0), tAnt = 0;
            const cortes = TRAMOS === 1 ? [1] : TRAMOS === 2 ? [0.12, 1] : [0.12, 0.5, 1];
            for (const t of cortes) {
                const siguiente = new THREE.Vector3().copy(cimaFuste).multiplyScalar(t);
                const tono = tonoEn(tAnt) / tonoEn(t);
                segmento(posR, colR, anterior, siguiente, radioEn(tAnt), radioEn(t),
                    nivel === 'D' ? Math.max(cfg.lados, 8) : cfg.lados, perfil.corteza.map((c) => c * tonoEn(t)), tono);
                anterior = siguiente; tAnt = t;
            }
        }
        if (perfil.zancos && (nivel === 'D' || nivel === 'C')) {
            // Raíces zancudas del mangle rojo: arcos parabólicos
            // z(x) = h·(1 − (x/d)²) que nacen del tronco a altura h y se anclan
            // en el fango a distancia d, formando el polígono de sustentación.
            // FINAS y CORTAS, solo de cerca (reportado con capturas: «triángulos
            // salientes que parecen raíz»). Antes eran gruesas (radio ~½ del
            // fuste, prisma de 3 caras) y largas (d = 0.22–0.34 de la altura):
            // ya normalizadas llegaban al 84–92 % del radio de copa y en M, con
            // un solo tramo recto, al 145 % (salían de la copa como patas). Así
            // quedan dentro del pie, a un tercio del radio de copa, sin picos.
            const raices = nivel === 'D' ? 10 : 6;
            const TRAMOS = nivel === 'D' ? 3 : 2;
            for (let k = 0; k < raices; k++) {
                const ang = (k / raices) * Math.PI * 2 + azar(k, 51) * 0.5;
                const h = alturaFuste * (0.25 + 0.2 * azar(k, 52));
                const d = H * (0.08 + 0.05 * azar(k, 53));
                const punto = (x) => new THREE.Vector3(Math.cos(ang) * x, alturaZanco(x, h, d), Math.sin(ang) * x);
                for (let t = 0; t < TRAMOS; t++) {
                    segmento(posR, colR, punto((t / TRAMOS) * d), punto(((t + 1) / TRAMOS) * d),
                        dFuste * 0.1, dFuste * 0.07, 3, perfil.corteza, 0.8);
                }
            }
        }
        if (perfil.neumatoforos && (nivel === 'D' || nivel === 'C')) {
            // Neumatóforos del mangle negro: raíces respiratorias verticales que
            // asoman del fango en un anillo alrededor del tronco.
            const n = nivel === 'D' ? 28 : 10;
            for (let k = 0; k < n; k++) {
                const ang = k * 2.39996 + azar(k, 55);
                const r = H * (0.08 + 0.22 * Math.sqrt(azar(k, 56)));
                const base = new THREE.Vector3(Math.cos(ang) * r, 0, Math.sin(ang) * r);
                const cima = base.clone().setY(H * (0.03 + 0.03 * azar(k, 57)));
                segmento(posR, colR, base, cima, dFuste * 0.09, dFuste * 0.05, 3, perfil.corteza, 0.85);
            }
        }
        if (perfil.contrafuertes && (nivel === 'D' || nivel === 'C')) {
            // Contrafuertes de la ceiba: aletas delgadas que se abren desde la
            // base del fuste, "vectores de soporte sobre la roca caliza".
            //
            // Medidas de una ceiba real: la aleta sale ~1 diámetro del fuste y
            // sube un sexto de él. Con 2.4 diámetros y un 28 % de altura la
            // base ocupaba el 70 % del radio de la copa (los demás árboles,
            // 9–17 %) y se veía como una pirámide gris al pie (reportado: "el
            // árbol gris").
            const aletas = 5;
            for (let k = 0; k < aletas; k++) {
                const ang = (k / aletas) * Math.PI * 2 + azar(k, 9);
                const fuera = dFuste * 1.25;
                const base = new THREE.Vector3(Math.cos(ang) * fuera, 0, Math.sin(ang) * fuera);
                const alto = new THREE.Vector3(Math.cos(ang) * dFuste * 0.45, alturaFuste * 0.16, Math.sin(ang) * dFuste * 0.45);
                const centro = new THREE.Vector3(0, -0.02, 0);
                const lateral = new THREE.Vector3(-Math.sin(ang), 0, Math.cos(ang)).multiplyScalar(dFuste * 0.08);
                const c = perfil.corteza.map((v) => v * 0.8);
                // Dos caras espalda con espalda, separadas un poco a cada lado:
                // la aleta tiene grosor y se ve desde los dos lados.
                const caras = [[centro, base, alto], [alto, base, centro]];
                for (let c2 = 0; c2 < caras.length; c2++) {
                    const tri = caras[c2];
                    for (let t = 0; t < 3; t++) {
                        const q = tri[t].clone().addScaledVector(lateral, c2 === 0 ? 1 : -1);
                        posR.push(q.x, q.y, q.z);
                        colR.push(c[0], c[1], c[2]);
                    }
                }
            }
        }
    }

    // Todo lo de arriba (fuste, zancos, neumatóforos, contrafuertes) es el
    // TRONCO; lo que sigue, ramas. Ver `aTronco` en `empaquetar`.
    const tronco = { n: posR.length / 3, cimaX: cimaFuste.x, cimaZ: cimaFuste.z, alto: alturaFuste };

    // ── Ramificación recursiva ──────────────────────────────────────────
    const longitudInicial = (H - alturaFuste) * 0.52;
    const puntas = [];
    // Ramas más redondas de cerca (antes `lados − nivel`: de 3 caras, tablas triangulares).
    const ladosRama = (k) => Math.max(nivel === 'D' ? 5 : 3, cfg.lados - k);
    const ramificar = (nivelActual, origen, dir, longitud, diametro, azimutBase) => {
        if (nivelActual >= cfg.profundidad) {
            puntas.push({ p: origen, longitud });
            return;
        }
        const n = cfg.hijos[nivelActual];
        // Solo en las uniones gruesas (cima del fuste y primeras horquetas): las finas van dentro de la copa.
        if (cfg.lados > 0 && (nivel === 'D' || nivel === 'C') && nivelActual <= (nivel === 'D' ? 1 : 0)) nudo(posR, colR, origen, (diametro / 2) * 1.08, ladosRama(nivelActual), perfil.corteza.map((c) => c * 0.92), dir);
        const pesos = Array.from({ length: n }, (_, i) => 0.6 + 0.8 * azar(nivelActual * 11 + i, puntas.length + 3));
        const ds = diametrosHijos(diametro, pesos);
        const [u, v] = perpendiculares(dir);
        for (let i = 0; i < n; i++) {
            // Diámetro equivalente de las OTRAS hijas, para la fórmula de
            // Murray (que está escrita para dos ramas).
            const dResto = Math.max(1e-6, ds.reduce((acc, di, j) => (j === i ? acc : acc + di ** DIMENSION_FRACTAL), 0))
                ** (1 / DIMENSION_FRACTAL);
            const rango = nivelActual === 0 && perfil.angulosPrimario ? perfil.angulosPrimario : perfil.angulos;
            const theta = anguloBifurcacion(diametro, ds[i], dResto, rango);
            // Azimut repartido alrededor de la madre, girado por el ángulo
            // áureo en cada nivel: evita que las ramas de niveles sucesivos
            // se alineen en planos (lo que se leería como un árbol "de rejilla").
            const azimut = azimutBase + (i / n) * Math.PI * 2 + (azar(nivelActual * 7 + i, 5) - 0.5) * 0.7;
            const lateral = new THREE.Vector3().addScaledVector(u, Math.cos(azimut)).addScaledVector(v, Math.sin(azimut));
            const nuevaDir = new THREE.Vector3().copy(dir).multiplyScalar(Math.cos(theta))
                .addScaledVector(lateral, Math.sin(theta));
            // ── Fototropismo ────────────────────────────────────────────
            //
            // El sesgo de la ESPECIE (parasol en chaká y ceiba, vaso en jabín
            // y ramón) es del primer nivel: es la arquitectura del tronco. De
            // ahí en adelante toda rama busca la luz. Aplicar el sesgo de
            // apertura en todos los niveles hacía que los ángulos se sumaran
            // —50° × 4 niveles pasa de la horizontal— y las ramas de la ceiba
            // acababan apuntando al suelo, con la copa colgando por debajo del
            // fuste. Lo cazó modelos_arboles.check.mjs.
            nuevaDir.y += nivelActual === 0 ? (perfil.angulosPrimario ? 0 : perfil.foto) : 0.28;
            // Ninguna rama crece hacia abajo.
            if (nuevaDir.y < 0.05) nuevaDir.y = 0.05;
            nuevaDir.normalize();
            const largo = longitud * perfil.acorta * (0.86 + 0.28 * azar(nivelActual * 13 + i, 7));
            const fin = new THREE.Vector3().copy(origen).addScaledVector(nuevaDir, largo);
            if (cfg.lados > 0) {
                segmento(posR, colR, origen, fin, diametro / 2 * 0.9, ds[i] / 2 * 0.9,
                    ladosRama(nivelActual), perfil.corteza, 0.9);
            }
            ramificar(nivelActual + 1, fin, nuevaDir, largo, ds[i], azimutBase + 2.39996);
        }
    };
    const dirFuste = new THREE.Vector3().copy(cimaFuste).normalize();
    // Diámetro en la cima del fuste, que es donde empieza la ramificación.
    if (perfil.pisos && cfg.profundidad > 1) {
        // Pisos: la ramificación principal sale a varias alturas del fuste, cada
        // piso más corto que el de abajo (la silueta escalonada de la ceiba).
        for (let pz = 0; pz < perfil.pisos; pz++) {
            const f = 0.8 + (0.2 * pz) / (perfil.pisos - 1);
            const origen = new THREE.Vector3().copy(cimaFuste).multiplyScalar(f);
            // Los pisos de arriba entran un nivel más abajo en la recursión: mismo
            // presupuesto de triángulos que un árbol de un solo piso.
            ramificar(pz === 0 ? 1 : 2, origen, dirFuste, longitudInicial * (1 - 0.22 * pz), dFuste * 0.82 * (1 - 0.15 * pz),
                azar(3, 3 + pz) * Math.PI * 2 + pz * 2.39996);
        }
    } else {
        ramificar(0, cimaFuste, dirFuste, longitudInicial, dFuste * 0.82, azar(3, 3) * Math.PI * 2);
    }
    if (puntas.length === 0) puntas.push({ p: cimaFuste, longitud: longitudInicial });

    // ── Follaje: un racimo por punta ────────────────────────────────────
    let cx = 0; let cz = 0;
    for (const t of puntas) { cx += t.p.x; cz += t.p.z; }
    ejeCopa.set(cx / puntas.length, 0, cz / puntas.length);
    // Los niveles bajos tienen pocas puntas y sus racimos deben tapar la copa
    // entera: se agrandan en proporción a cuántos se ahorraron.
    const puntasReferencia = 36;
    // 0.66 y no 0.34. Con 0.34, 36 racimos cubrían el 38 % del disco de la
    // copa: pompones sueltos con cielo entre ellos, como bonsáis — visto en
    // la prueba en navegador real. Una copa de selva en lluvias (LAI 4.5) es
    // una masa cerrada; a 0.66 los racimos cubren el disco entero con solape,
    // y las ramas se siguen viendo por debajo y por los huecos del borde.
    const factorRacimo = Math.sqrt(puntasReferencia / puntas.length) * 0.66;
    // El mangle NO pone racimos en las puntas: su follaje es el esferoide de
    // abajo. Con los dos, el D pasaba de 1 800 triángulos.
    for (let i = 0; i < (perfil.elipsoide ? 0 : puntas.length); i++) {
        const t = puntas[i];
        const r = Math.max(0.05, t.longitud * perfil.grumo * factorRacimo * 1.6 * (0.85 + 0.3 * azar(i, 41)));
        const achata = perfil.achata ?? (perfil.foto < 0 ? 0.62 : 0.8);
        // El racimo se ASIENTA sobre la punta de la rama, no se centra en ella:
        // el follaje crece hacia la luz. Centrado, la mitad colgaba por debajo
        // de la rama — en las especies de ramas horizontales (ceiba, chaká)
        // eso bajaba la copa entera y la ceiba perdía su fuste limpio, que es
        // lo que la hace reconocible. Lo cazó modelos_arboles.check.mjs.
        const centro = t.p.clone();
        centro.y += r * 0.5 * achata;
        racimo(posF, colF, centro, r, cfg.grumoDetalle, perfil.hoja, semilla * 101 + i, ejeCopa, achata);
    }
    if (perfil.elipsoide) {
        // Copa del mangle como esferoide oblato x²/a² + (y−yc)²/c² + z²/b² = 1:
        // racimos repartidos sobre su mitad de arriba con la espiral de
        // Fibonacci (reparto casi uniforme en superficie), c = 0.55·a.
        let yc = 0; let a = 0;
        for (const t of puntas) { yc += t.p.y; a = Math.max(a, Math.hypot(t.p.x - ejeCopa.x, t.p.z - ejeCopa.z)); }
        yc /= puntas.length;
        a = Math.max(a, 0.2);
        const c = 0.55 * a;
        const n = { D: 14, C: 6, M: 2, L: 2 }[nivel] ?? 2;
        for (let k = 0; k < n; k++) {
            const yN = 1 - (k + 0.5) / n; // de 1 a 0: solo el hemisferio de arriba
            const rN = Math.sqrt(1 - yN * yN);
            const ang = k * 2.39996;
            const centro = new THREE.Vector3(ejeCopa.x + Math.cos(ang) * rN * a, yc + yN * c, ejeCopa.z + Math.sin(ang) * rN * a);
            racimo(posF, colF, centro, a * 0.42 * Math.sqrt(12 / n), cfg.grumoDetalle, perfil.hoja, semilla * 211 + k, ejeCopa, perfil.achata ?? 0.6);
        }
    }

    const centros = CENTROS; CENTROS = null;
    return empaquetar(posR, colR, posF, colF, tronco, centros);
}

// ── Vegetación baja ─────────────────────────────────────────────────────

const ARRIBA = new THREE.Vector3(0, 1, 0);


/** Normal gaussiana (Box-Muller) a partir de dos uniformes. */
function gauss(u1, u2) {
    return Math.sqrt(-2 * Math.log(Math.max(1e-9, u1))) * Math.cos(2 * Math.PI * u2);
}

/**
 * Tira de hoja siguiendo `puntos`, con ancho que se afila hacia la punta y las
 * dos caras (una hoja se ve por los dos lados; el material es de una cara).
 */
function tiraHoja(pos, col, puntos, lateral, anchoEn, color, luzBase) {
    const n = puntos.length - 1;
    for (let i = 0; i < n; i++) {
        const t0 = i / n; const t1 = (i + 1) / n;
        const a = puntos[i]; const b = puntos[i + 1];
        const w0 = anchoEn(t0) / 2; const w1 = anchoEn(t1) / 2;
        const a0 = a.clone().addScaledVector(lateral, -w0); const a1 = a.clone().addScaledVector(lateral, w0);
        const b0 = b.clone().addScaledVector(lateral, -w1); const b1 = b.clone().addScaledVector(lateral, w1);
        const f0 = luzBase + (1.05 - luzBase) * t0; const f1 = luzBase + (1.05 - luzBase) * t1;
        const cA = color.map((c) => c * f0); const cB = color.map((c) => c * f1);
        const caras = [
            [a0, cA], [b0, cB], [a1, cA], [a1, cA], [b0, cB], [b1, cB],
            [a0, cA], [a1, cA], [b0, cB], [a1, cA], [b1, cB], [b0, cB],
        ];
        for (const [p, c] of caras) {
            pos.push(p.x, p.y, p.z);
            col.push(c[0], c[1], c[2]);
        }
    }
}

/**
 * Macollo de ZACATE o mata de SIBAL: filamentos con base gaussiana.
 *
 *   · Zacate: cada brizna es una viga en voladizo con carga repartida (su
 *     peso y el viento). Euler-Bernoulli, EI·w'''' = q, da la deflexión
 *     w(s) = q·s²(6L² − 4Ls + s²) / (24EI), con flecha en la punta
 *     δ = qL⁴/8EI. Se fija δ por brizna y se usa w(s) = δ·s²(6L²−4Ls+s²)/(3L⁴).
 *   · Sibal / junco: más vertical y rígido, como Bézier cuadrática
 *     B(t) = (1−t)²P₀ + 2(1−t)t·P₁ + t²P₂.
 *
 * Las bases se reparten con densidad gaussiana f = A·exp(−r²/2σ²).
 */
function construirFilamentos(perfil, nivel, azar, esMata) {
    const posF = []; const colF = [];
    // Pocas hojas ANCHAS, no muchos hilos. Con 36-44 filamentos de 1-2 cm el
    // macollo se leía como rayas oscuras sueltas sobre una sombra grande
    // (reportado con captura: "no pega mucho con la UI"). Hoja lanceolada de
    // 5-7 cm y un cojín de follaje en la base: el mismo lenguaje facetado de
    // los racimos de los árboles.
    const n = (esMata ? { D: 22, C: 12, M: 6, L: 4 } : { D: 20, C: 11, M: 6, L: 3 })[nivel];
    const tramos = { D: 4, C: 3, M: 2, L: 1 }[nivel];
    const sigma = esMata ? 0.12 : 0.1;
    for (let b = 0; b < n; b++) {
        const r = sigma * Math.abs(gauss(azar(b, 61), azar(b, 62)));
        const angBase = azar(b, 63) * Math.PI * 2;
        const base = new THREE.Vector3(Math.cos(angBase) * r, 0, Math.sin(angBase) * r);
        const phi = angBase + (azar(b, 64) - 0.5) * 0.8;
        const fuera = new THREE.Vector3(Math.cos(phi), 0, Math.sin(phi));
        const lateral = new THREE.Vector3(-Math.sin(phi), 0, Math.cos(phi));
        const elev = ((esMata ? 3 + 12 * azar(b, 65) : 10 + 28 * azar(b, 65)) * Math.PI) / 180;
        const L = esMata ? 0.85 + 0.15 * azar(b, 66) : 0.6 + 0.4 * azar(b, 66);
        const dir = new THREE.Vector3().copy(fuera).multiplyScalar(Math.sin(elev)).addScaledVector(ARRIBA, Math.cos(elev));
        const puntos = [];
        if (esMata) {
            const p1 = base.clone().addScaledVector(ARRIBA, 0.55 * L).addScaledVector(fuera, 0.05 * L);
            const p2 = base.clone().addScaledVector(dir, L).addScaledVector(fuera, (0.05 + 0.15 * azar(b, 67)) * L);
            for (let i = 0; i <= tramos; i++) {
                const t = i / tramos;
                puntos.push(new THREE.Vector3()
                    .addScaledVector(base, (1 - t) ** 2)
                    .addScaledVector(p1, 2 * (1 - t) * t)
                    .addScaledVector(p2, t * t));
            }
        } else {
            const delta = (0.25 + 0.3 * azar(b, 67)) * L;
            const flexion = new THREE.Vector3().addScaledVector(fuera, 0.55).addScaledVector(ARRIBA, -0.85);
            for (let i = 0; i <= tramos; i++) {
                const sL = (i / tramos) * L;
                const w = deflexionVoladizo(sL, L, delta);
                puntos.push(base.clone().addScaledVector(dir, sL).addScaledVector(flexion, w));
            }
        }
        const ancho = esMata ? 0.05 : 0.065;
        tiraHoja(posF, colF, puntos, lateral,
            (t) => ancho * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, 0.25 + t))) * (1 - t) ** 0.6,
            perfil.hoja, 0.86 + 0.1 * azar(b, 68));
    }
    if (nivel !== 'L') {
        // Cojín de follaje en la base del macollo, achatado.
        // Bajo y ancho (achatado a un tercio): con más altura se leía como una
        // piedra al pie de las hojas.
        racimo(posF, colF, new THREE.Vector3(0, 0.05, 0), esMata ? 0.17 : 0.19, 0,
            perfil.hoja.map((c) => c * 0.95), 7, new THREE.Vector3(0, 0, 0), 0.32);
    }
    return empaquetar(null, null, posF, colF);
}

/**
 * HENEQUÉN (Agave fourcroydes): roseta con filotaxis de ángulo áureo. La hoja k
 * sale a un azimut k·137.5° y desde la espiral de Fermat r = c·√k, de modo que
 * ninguna tapa la luz a la de abajo. Las de fuera (viejas) se abren casi
 * horizontales; las del centro (jóvenes) suben verticales. Hojas rígidas,
 * lanceoladas, con una leve caída en la punta.
 */
function construirAgave(perfil, nivel, azar) {
    const posF = []; const colF = [];
    const n = { D: 28, C: 16, M: 9, L: 5 }[nivel];
    const tramos = { D: 4, C: 3, M: 2, L: 1 }[nivel];
    const giro0 = azar(1, 71) * Math.PI * 2;
    for (let i = 0; i < n; i++) {
        const k = n - i; // la de fuera es la k más alta
        const phi = giro0 + i * ANGULO_AUREO;
        const rBase = 0.02 * Math.sqrt(k);
        const fuera = new THREE.Vector3(Math.cos(phi), 0, Math.sin(phi));
        const lateral = new THREE.Vector3(-Math.sin(phi), 0, Math.cos(phi));
        const elev = ((70 - 58 * (i / Math.max(1, n - 1))) * Math.PI) / 180;
        const L = 0.8 + 0.2 * (1 - i / n) + 0.05 * azar(i, 72);
        const base = fuera.clone().multiplyScalar(rBase).setY(0.02);
        const dir = new THREE.Vector3().copy(fuera).multiplyScalar(Math.sin(elev)).addScaledVector(ARRIBA, Math.cos(elev));
        const caida = 0.08 * Math.sin(elev);
        const puntos = [];
        for (let s = 0; s <= tramos; s++) {
            const t = s / tramos;
            puntos.push(base.clone().addScaledVector(dir, L * t).addScaledVector(ARRIBA, -caida * t * t));
        }
        tiraHoja(posF, colF, puntos, lateral,
            // Hoja ancha y carnosa (≈ 10-12 cm en una roseta de 1.5 m), no brizna.
            (t) => 0.17 * (0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, t * 1.1))) * (1 - t) ** 0.45,
            perfil.hoja, 0.72);
    }
    return empaquetar(null, null, posF, colF);
}

/**
 * ARBUSTO (tsiuché, botoncillo): sin tronco dominante; ramas que divergen desde
 * el origen como vectores V = (r·sinθ·cosφ, r·cosθ, r·sinθ·sinφ), con φ por
 * ángulo áureo y θ entre 25 y 60°. Cada rama termina sobre la envolvente de
 * paraboloide elíptico y = H − (x² + z²)/a² (H = 1, a = 0.9): r sale de
 * r·cosθ = 1 − r²·sin²θ/a².
 */
function construirArbusto(perfil, nivel, azar) {
    const posR = []; const colR = []; const posF = []; const colF = [];
    const n = { D: 9, C: 6, M: 4, L: 2 }[nivel];
    const lados = { D: 4, C: 3, M: 3, L: 0 }[nivel];
    const a = 0.9;
    const grumo = perfil.grumo ?? 1;
    for (let i = 0; i < n; i++) {
        const phi = i * 2.39996 + azar(i, 81) * 0.6;
        const theta = ((25 + 35 * ((i + azar(i, 82)) / n)) * Math.PI) / 180;
        const r = alcanceParaboloide(theta, a);
        const dir = new THREE.Vector3(Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi));
        const medio = dir.clone().multiplyScalar(r * 0.55).add(new THREE.Vector3(0, 0.04, 0));
        const fin = dir.clone().multiplyScalar(r * 0.92);
        if (lados > 0) {
            if (nivel === 'M') {
                segmento(posR, colR, new THREE.Vector3(0, -0.02, 0), fin, 0.018, 0.006, lados, perfil.corteza, 0.8);
            } else {
                segmento(posR, colR, new THREE.Vector3(0, -0.02, 0), medio, 0.018, 0.012, lados, perfil.corteza, 0.8);
                segmento(posR, colR, medio, fin, 0.012, 0.006, lados, perfil.corteza, 0.9);
            }
        }
        const rr = 0.2 * grumo * Math.sqrt(9 / n);
        const eje = new THREE.Vector3(0, 0, 0);
        racimo(posF, colF, fin, rr * (0.9 + 0.2 * azar(i, 83)), 0, perfil.hoja, i * 17 + 3, eje, 0.8);
        if (nivel === 'D' || nivel === 'C') {
            racimo(posF, colF, medio.clone().multiplyScalar(1.15), rr * 0.7, 0, perfil.hoja, i * 23 + 5, eje, 0.8);
        }
    }
    return empaquetar(posR.length ? posR : null, colR, posF, colF);
}

/**
 * Fracción del disco de radio `r` (centrado en cx,cz) que tapa el follaje
 * visto desde arriba. Rasteriza los triángulos en planta sobre una rejilla de
 * 160×160: exacto a menos de un 1 %, y se hace una vez por modelo.
 */
export function huellaEnPlanta(pos, cx, cz, r) {
    const N = 160;
    const celda = new Uint8Array(N * N);
    const aRej = (v) => Math.floor(((v + 1) / 2) * N);
    for (let i = 0; i + 8 < pos.length; i += 9) {
        const ax = (pos[i] - cx) / r; const az = (pos[i + 2] - cz) / r;
        const bx = (pos[i + 3] - cx) / r; const bz = (pos[i + 5] - cz) / r;
        const qx = (pos[i + 6] - cx) / r; const qz = (pos[i + 8] - cz) / r;
        const area = (bx - ax) * (qz - az) - (qx - ax) * (bz - az);
        if (Math.abs(area) < 1e-12) continue;
        const x0 = Math.max(0, aRej(Math.min(ax, bx, qx))); const x1 = Math.min(N - 1, aRej(Math.max(ax, bx, qx)));
        const z0 = Math.max(0, aRej(Math.min(az, bz, qz))); const z1 = Math.min(N - 1, aRej(Math.max(az, bz, qz)));
        for (let gz = z0; gz <= z1; gz++) {
            const z = ((gz + 0.5) / N) * 2 - 1;
            for (let gx = x0; gx <= x1; gx++) {
                const x = ((gx + 0.5) / N) * 2 - 1;
                const w0 = ((bx - x) * (qz - z) - (qx - x) * (bz - z)) / area;
                const w1 = ((qx - x) * (az - z) - (ax - x) * (qz - z)) / area;
                if (w0 >= 0 && w1 >= 0 && 1 - w0 - w1 >= 0) celda[gz * N + gx] = 1;
            }
        }
    }
    let n = 0;
    for (let k = 0; k < celda.length; k++) n += celda[k];
    return (n * (2 / N) ** 2) / Math.PI;
}

function empaquetar(posR, colR, posF, colF, tronco = null, centros = null) {
    // Normalizar: suelo en 0, altura total 1, radio de copa 1 en XZ, con el
    // eje de la copa en el origen (si no, al girar la instancia la copa
    // orbitaría alrededor del tronco).
    let maxY = 0;
    let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
    for (let i = 0; i < posF.length; i += 3) {
        if (posF[i + 1] > maxY) maxY = posF[i + 1];
        minX = Math.min(minX, posF[i]); maxX = Math.max(maxX, posF[i]);
        minZ = Math.min(minZ, posF[i + 2]); maxZ = Math.max(maxZ, posF[i + 2]);
    }
    if (posR) for (let i = 1; i < posR.length; i += 3) maxY = Math.max(maxY, posR[i]);
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    let radioCopa = 0;
    for (let i = 0; i < posF.length; i += 3) {
        radioCopa = Math.max(radioCopa, Math.hypot(posF[i] - cx, posF[i + 2] - cz));
    }
    const sy = 1 / maxY;
    // ── Radio por ÁREA DE HUELLA, no por el vértice más lejano ──────────
    //
    // El muestreo (utils/arbolesMuestreo.js) calcula el radio de cada copa
    // para que su DISCO cubra el dosel que le toca. Si el modelo se normaliza
    // por su vértice más lejano, su huella real en planta es mucho menor que
    // ese disco: medido, del 25 % (jabín, copa rala) al 74 %. Resultado visto
    // en la cadena completa con dosel real: el muestreo cubría el 85 % y la
    // pantalla mostraba poco más de la mitad, con suelo entre copas.
    //
    // Se escala para que la huella tenga el área del disco unidad. Acotado a
    // ×1.35: una especie rala tiene que seguir viéndose rala de cerca, no
    // hincharse al doble. Y de paso los cinco niveles de una misma especie
    // quedan con la misma área en planta, así que un árbol no cambia de
    // tamaño aparente al pasar de banda.
    const huella = huellaEnPlanta(posF, cx, cz, radioCopa);
    const sxz = (1 / radioCopa) * Math.min(1.35, 1 / Math.sqrt(Math.max(0.05, huella)));
    const normalizar = (arr) => {
        for (let i = 0; i < arr.length; i += 3) {
            arr[i] = (arr[i] - cx) * sxz;
            arr[i + 1] *= sy;
            arr[i + 2] = (arr[i + 2] - cz) * sxz;
        }
        return arr;
    };
    const geo = (pos, col) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(normalizar(pos), 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        // Sin índices: una normal por cara, el facetado low-poly del estilo.
        g.computeVertexNormals();
        return g;
    };
    // ── Eje del tronco por vértice ──────────────────────────────────────
    //
    // La instancia escala el modelo en XZ con el radio de COPA. Para las
    // ramas es lo correcto (tienen que llegar al borde de la copa), pero el
    // tronco engordaba igual: una copa inflada por masa o fundida en una
    // costura (hasta 24 m, ver costurasArboles.js) salía con un fuste de
    // varios metros (reportado: "el árbol gris"). `aTronco` = (peso, eje x,
    // eje z): el shader (inyectarVida, arbolesCapa3d.js) encoge los vértices
    // del tronco hacia su eje cuando la copa pasa de su proporción natural.
    // El eje a la altura de cada vértice es el del fuste inclinado, así la
    // cima del tronco sigue pegada a donde nacen las ramas.
    // Centro del anillo de cada vértice de madera, ya normalizado (NaN = sin centro conocido).
    const cen = centros && posR ? new Float32Array(posR.length).fill(NaN) : null;
    if (cen) {
        for (let k = 0; k < centros.length; k += 4) {
            const i = centros[k];
            cen[i * 3] = (centros[k + 1] - cx) * sxz; cen[i * 3 + 1] = centros[k + 2] * sy; cen[i * 3 + 2] = (centros[k + 3] - cz) * sxz;
        }
    }
    const ejes = (n, deTronco) => {
        const a = new Float32Array(n * 3);
        for (let i = 0; i < deTronco; i++) {
            const t = Math.min(1, Math.max(0, posR[i * 3 + 1] / tronco.alto));
            a[i * 3] = 1;
            a[i * 3 + 1] = (tronco.cimaX * t - cx) * sxz;
            a[i * 3 + 2] = (tronco.cimaZ * t - cz) * sxz;
        }
        // Las RAMAS también, cada una hacia su propio eje: la instancia las estiraba en XZ con la
        // copa y se aplastaban como tablas (reportado). Así se encogen igual que el tronco.
        if (cen) {
            for (let i = deTronco; i < n; i++) {
                if (Number.isNaN(cen[i * 3])) continue;
                a[i * 3] = 1; a[i * 3 + 1] = cen[i * 3]; a[i * 3 + 2] = cen[i * 3 + 2];
            }
        }
        return new THREE.Float32BufferAttribute(a, 3);
    };
    // Antes de `geo`, que normaliza `posR` en su sitio.
    const ejeRamas = posR && posR.length ? ejes(posR.length / 3, tronco ? tronco.n : 0) : null;
    const follaje = geo(posF, colF);
    // El follaje lleva el atributo en cero: comparte material con las ramas y
    // un atributo ausente lee lo que otro programa dejó en esa ranura.
    follaje.setAttribute('aTronco', new THREE.Float32BufferAttribute(new Float32Array(follaje.attributes.position.count * 3), 3));
    const ramas = posR && posR.length ? geo(posR, colR) : null;
    if (ramas) ramas.setAttribute('aTronco', ejeRamas);
    // Madera REDONDA: la normal va del centro del anillo hacia afuera (no una por cara), así el tubo
    // de pocas caras se sombrea como cilindro. Las caras sin centro conocido quedan como estaban.
    if (ramas && cen) {
        const pos = ramas.attributes.position.array, nor = ramas.attributes.normal.array;
        for (let i = 0; i < pos.length; i += 3) {
            if (Number.isNaN(cen[i])) continue;
            const x = pos[i] - cen[i], z = pos[i + 2] - cen[i + 2];
            const l = Math.hypot(x, pos[i + 1] - cen[i + 1], z);
            if (l <= 1e-6) continue;
            // Radial, con un SESGO HACIA EL CIELO: a contraluz la cara que se ve quedaba casi negra
            // (solo la luz ambiente). Así la madera recibe luz de arriba como la copa y conserva
            // el degradado redondo de un lado al otro.
            const ny = (pos[i + 1] - cen[i + 1]) / l + 0.75;
            const m = Math.hypot(x / l, ny, z / l);
            nor[i] = x / l / m; nor[i + 1] = ny / m; nor[i + 2] = z / l / m;
        }
    }
    const triangulos = follaje.attributes.position.count / 3 + (ramas ? ramas.attributes.position.count / 3 : 0);
    return { ramas, follaje, triangulos };
}

// ── Medidas del pie, para chocar con él (utils/modoSuelo.js) ─────────────
//
// Radio del pie (tronco con contrafuertes o zancos, lo que abra más a ras de
// suelo) en unidades de COPA — las del modelo normalizado, que la instancia
// escala por el radio de copa — y la fracción de la altura donde empieza la
// copa. Así el círculo con el que se choca mide lo mismo que el tronco que se
// dibuja. Solo para especies con fuste (árbol, mangle); lo bajo se atraviesa.
const cacheMedidas = new Map();
export function medidasTronco(especie) {
    if (cacheMedidas.has(especie)) return cacheMedidas.get(especie);
    const perfil = PERFILES[especie] && estilizar(PERFILES[especie]); // con el fuste del estilo (choques de la cámara)
    const forma = perfil?.forma ?? 'arbol';
    let medidas = null;
    if (forma === 'arbol' || forma === 'mangle') {
        const { ramas } = construirModelo(especie, 'C', 0);
        const pos = ramas?.attributes.position.array;
        let pie = 0;
        if (pos) for (let i = 0; i < pos.length; i += 3) if (pos[i + 1] < 0.03) pie = Math.max(pie, Math.hypot(pos[i], pos[i + 2]));
        medidas = { pie, fuste: perfil.fuste };
    }
    cacheMedidas.set(especie, medidas);
    return medidas;
}
