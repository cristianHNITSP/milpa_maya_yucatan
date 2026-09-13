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
        fuste: 0.55, angulos: [46, 50], acorta: 0.62, foto: -0.32, grosor: 0.075, grumo: 0.92, caduca: true,
        contrafuertes: true,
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
        for (const [p, c] of [[a0, cA], [b0, cB], [a1, cA], [a1, cA], [b0, cB], [b1, cB]]) {
            pos.push(p.x, p.y, p.z);
            col.push(c[0], c[1], c[2]);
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
export function construirModelo(especie, nivel, semilla = 0) {
    const perfil = PERFILES[especie] ?? PERFILES[0];
    const cfg = DETALLE_POR_NIVEL[nivel];
    const posR = []; const colR = [];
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

    // ── Fuste ───────────────────────────────────────────────────────────
    const inclinacion = (azar(1, 1) - 0.5) * 0.12;
    const alturaFuste = perfil.fuste * H;
    const cimaFuste = new THREE.Vector3(inclinacion * alturaFuste, alturaFuste, (azar(2, 1) - 0.5) * 0.12 * alturaFuste);
    if (cfg.lados > 0) {
        // Enterrado un poco bajo el suelo: en pendiente, una base plana a ras
        // deja ver cielo.
        segmento(posR, colR, new THREE.Vector3(0, -0.04, 0), cimaFuste,
            dFuste / 2, (dFuste / 2) * 0.82, cfg.lados, perfil.corteza, 0.75);
        if (perfil.contrafuertes && (nivel === 'D' || nivel === 'C')) {
            // Contrafuertes de la ceiba: aletas delgadas que se abren desde la
            // base del fuste, "vectores de soporte sobre la roca caliza".
            const aletas = 5;
            for (let k = 0; k < aletas; k++) {
                const ang = (k / aletas) * Math.PI * 2 + azar(k, 9);
                const fuera = dFuste * 2.4;
                const base = new THREE.Vector3(Math.cos(ang) * fuera, 0, Math.sin(ang) * fuera);
                const alto = new THREE.Vector3(Math.cos(ang) * dFuste * 0.35, alturaFuste * 0.28, Math.sin(ang) * dFuste * 0.35);
                const centro = new THREE.Vector3(0, -0.02, 0);
                const lateral = new THREE.Vector3(-Math.sin(ang), 0, Math.cos(ang)).multiplyScalar(dFuste * 0.12);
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

    // ── Ramificación recursiva ──────────────────────────────────────────
    const longitudInicial = (H - alturaFuste) * 0.52;
    const puntas = [];
    const ramificar = (nivelActual, origen, dir, longitud, diametro, azimutBase) => {
        if (nivelActual >= cfg.profundidad) {
            puntas.push({ p: origen, longitud });
            return;
        }
        const n = cfg.hijos[nivelActual];
        const pesos = Array.from({ length: n }, (_, i) => 0.6 + 0.8 * azar(nivelActual * 11 + i, puntas.length + 3));
        const ds = diametrosHijos(diametro, pesos);
        const [u, v] = perpendiculares(dir);
        for (let i = 0; i < n; i++) {
            // Diámetro equivalente de las OTRAS hijas, para la fórmula de
            // Murray (que está escrita para dos ramas).
            const dResto = Math.max(1e-6, ds.reduce((acc, di, j) => (j === i ? acc : acc + di ** DIMENSION_FRACTAL), 0))
                ** (1 / DIMENSION_FRACTAL);
            const theta = anguloBifurcacion(diametro, ds[i], dResto, perfil.angulos);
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
            nuevaDir.y += nivelActual === 0 ? perfil.foto : 0.28;
            // Ninguna rama crece hacia abajo.
            if (nuevaDir.y < 0.05) nuevaDir.y = 0.05;
            nuevaDir.normalize();
            const largo = longitud * perfil.acorta * (0.86 + 0.28 * azar(nivelActual * 13 + i, 7));
            const fin = new THREE.Vector3().copy(origen).addScaledVector(nuevaDir, largo);
            if (cfg.lados > 0) {
                segmento(posR, colR, origen, fin, diametro / 2 * 0.9, ds[i] / 2 * 0.9,
                    Math.max(3, cfg.lados - nivelActual), perfil.corteza, 0.9);
            }
            ramificar(nivelActual + 1, fin, nuevaDir, largo, ds[i], azimutBase + 2.39996);
        }
    };
    const dirFuste = new THREE.Vector3().copy(cimaFuste).normalize();
    // Diámetro en la cima del fuste, que es donde empieza la ramificación.
    ramificar(0, cimaFuste, dirFuste, longitudInicial, dFuste * 0.82, azar(3, 3) * Math.PI * 2);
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
    for (let i = 0; i < puntas.length; i++) {
        const t = puntas[i];
        const r = Math.max(0.05, t.longitud * perfil.grumo * factorRacimo * 1.6 * (0.85 + 0.3 * azar(i, 41)));
        const achata = perfil.foto < 0 ? 0.62 : 0.8;
        // El racimo se ASIENTA sobre la punta de la rama, no se centra en ella:
        // el follaje crece hacia la luz. Centrado, la mitad colgaba por debajo
        // de la rama — en las especies de ramas horizontales (ceiba, chaká)
        // eso bajaba la copa entera y la ceiba perdía su fuste limpio, que es
        // lo que la hace reconocible. Lo cazó modelos_arboles.check.mjs.
        const centro = t.p.clone();
        centro.y += r * 0.5 * achata;
        racimo(posF, colF, centro, r, cfg.grumoDetalle, perfil.hoja, semilla * 101 + i, ejeCopa, achata);
    }

    return empaquetar(posR, colR, posF, colF);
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

function empaquetar(posR, colR, posF, colF) {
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
    const follaje = geo(posF, colF);
    const ramas = posR && posR.length ? geo(posR, colR) : null;
    const triangulos = follaje.attributes.position.count / 3 + (ramas ? ramas.attributes.position.count / 3 : 0);
    return { ramas, follaje, triangulos };
}
