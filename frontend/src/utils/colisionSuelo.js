// Colisión de la cámara al ras (utils/camaraSuelo.js). Puro: sin mapa ni DOM.
//
// Nada de motor de física. Lo que hacen los juegos para que la cámara no
// atraviese el escenario, y nada más:
//
//   · El mundo son formas en PLANTA con un tramo de altura: círculos (troncos,
//     el núcleo de las copas) y polígonos (edificios, equipo). No hay cuerpos
//     que se muevan: solo la cámara contra lo que está quieto.
//   · Solo cuenta lo que está a la ALTURA de la cámara: por encima de un
//     edificio o de una copa se pasa; a su altura, no.
//   · Una rejilla espacial (celdas de CELDA_M) reparte las formas: cada
//     consulta mira las 1-4 celdas que toca, no el mundo entero.
//   · La cámara es un círculo que se mueve en SUBPASOS de como mucho
//     PASO_MAX_M: ni un gesto rápido ni un cuadro lento la hacen saltarse un
//     tronco ("atravesar" = túnel). Tras cada subpaso se la saca de lo que pise
//     por la normal más corta, y eso da el DESLIZAMIENTO a lo largo de la
//     pared sin más código.
//
// Coste: ~0.1 ms por movimiento con miles de formas; en reposo, cero.

export const CELDA_M = 8;
export const PASO_MAX_M = 0.2;
export const RADIO_CAMARA_M = 0.6;

export function crearMundo() {
    return { celdas: new Map(), n: 0 };
}

function registrar(mundo, o, x0, y0, x1, y1) {
    const cx0 = Math.floor(x0 / CELDA_M); const cx1 = Math.floor(x1 / CELDA_M);
    const cy0 = Math.floor(y0 / CELDA_M); const cy1 = Math.floor(y1 / CELDA_M);
    for (let cy = cy0; cy <= cy1; cy++) {
        for (let cx = cx0; cx <= cx1; cx++) {
            const k = cx * 73856093 ^ cy * 19349663;
            const l = mundo.celdas.get(k);
            if (l) l.push(o); else mundo.celdas.set(k, [o]);
        }
    }
    mundo.n++;
}

/** Círculo de radio `r` que ocupa de `h0` a `h1` m de altura. */
export function agregarCirculo(mundo, x, y, r, h0, h1) {
    registrar(mundo, { t: 0, x, y, r, h0, h1, id: mundo.n }, x - r, y - r, x + r, y + r);
}

/** Polígono en planta (anillo [[x,y],…], abierto o cerrado) de `base` a
 *  `alto` m. Con `base` > 0 es una losa (el tablero de un puente): por
 *  debajo se pasa. */
export function agregarPoligono(mundo, anillo, alto, base = 0) {
    const n = anillo.length - (anillo[0][0] === anillo.at(-1)[0] && anillo[0][1] === anillo.at(-1)[1] ? 1 : 0);
    if (n < 3) return;
    const pts = new Float64Array(n * 2);
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (let i = 0; i < n; i++) {
        const [x, y] = anillo[i];
        pts[i * 2] = x; pts[i * 2 + 1] = y;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    registrar(mundo, { t: 1, pts, h0: base, h1: alto, x0, y0, x1, y1, id: mundo.n }, x0, y0, x1, y1);
}

// Formas que pueden tocar el disco (x, y, r), sin repetidas.
const vistos = new Set();
function cercanos(mundo, x, y, r, fn) {
    vistos.clear();
    const cx0 = Math.floor((x - r) / CELDA_M); const cx1 = Math.floor((x + r) / CELDA_M);
    const cy0 = Math.floor((y - r) / CELDA_M); const cy1 = Math.floor((y + r) / CELDA_M);
    for (let cy = cy0; cy <= cy1; cy++) {
        for (let cx = cx0; cx <= cx1; cx++) {
            const l = mundo.celdas.get(cx * 73856093 ^ cy * 19349663);
            if (!l) continue;
            for (const o of l) {
                if (vistos.has(o.id)) continue;
                vistos.add(o.id);
                fn(o);
            }
        }
    }
}

function dentro(pts, x, y) {
    let d = false;
    const n = pts.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = pts[i * 2]; const yi = pts[i * 2 + 1];
        const xj = pts[j * 2]; const yj = pts[j * 2 + 1];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
    }
    return d;
}

// Punto del borde más cercano a (x, y) → [qx, qy, distancia].
function bordeMasCercano(pts, x, y) {
    let mejor = Infinity; let qx = 0; let qy = 0;
    const n = pts.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
        const ax = pts[j * 2]; const ay = pts[j * 2 + 1];
        const bx = pts[i * 2]; const by = pts[i * 2 + 1];
        const ex = bx - ax; const ey = by - ay;
        const l2 = ex * ex + ey * ey || 1e-12;
        const t = Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / l2));
        const px = ax + t * ex; const py = ay + t * ey;
        const d = (x - px) ** 2 + (y - py) ** 2;
        if (d < mejor) { mejor = d; qx = px; qy = py; }
    }
    return [qx, qy, Math.sqrt(mejor)];
}

/** Lo sólido alrededor de (cx, cy) visto DESDE ARRIBA: `n`×`n` celdas de
 *  `lado`/`n` m, fila 0 al NORTE. Por celda (RGBA): R = base y G = tope de lo
 *  que la ocupa, en medios metros (G = 0: nada). Es el "mapa de oclusión de
 *  lluvia" de los juegos: la lluvia (utils/cieloCapa.js) no cae bajo un techo
 *  ni una copa, y lo que hay entre ella y la cámara la tapa. Un tronco más
 *  fino que la celda la marca igual: si no, se colaba entre muestras. */
export function hornearColumnas(mundo, cx, cy, lado, n) {
    const out = new Uint8Array(n * n * 4);
    const cel = lado / n;
    const x0 = cx - lado / 2; const yN = cy + lado / 2;
    const holgura = cel * 0.35;
    const marcar = (i, j, h0, h1) => {
        const k = (j * n + i) * 4;
        const b = Math.min(255, Math.max(0, Math.round(h0 * 2)));
        const t = Math.min(255, Math.max(1, Math.round(h1 * 2)));
        if (out[k + 1] === 0) { out[k] = b; out[k + 1] = t; return; }
        if (b < out[k]) out[k] = b;
        if (t > out[k + 1]) out[k + 1] = t;
    };
    const rango = (a, b, n0) => [Math.max(0, Math.floor(a)), Math.min(n0 - 1, Math.floor(b))];
    cercanos(mundo, cx, cy, lado / 2, (o) => {
        if (o.t === 0) {
            const r = o.r + holgura;
            const [i0, i1] = rango((o.x - r - x0) / cel, (o.x + r - x0) / cel, n);
            const [j0, j1] = rango((yN - o.y - r) / cel, (yN - o.y + r) / cel, n);
            for (let j = j0; j <= j1; j++) {
                const y = yN - (j + 0.5) * cel;
                for (let i = i0; i <= i1; i++) {
                    const x = x0 + (i + 0.5) * cel;
                    if ((x - o.x) ** 2 + (y - o.y) ** 2 <= r * r) marcar(i, j, o.h0, o.h1);
                }
            }
            return;
        }
        const [i0, i1] = rango((o.x0 - x0) / cel, (o.x1 - x0) / cel, n);
        const [j0, j1] = rango((yN - o.y1) / cel, (yN - o.y0) / cel, n);
        for (let j = j0; j <= j1; j++) {
            const y = yN - (j + 0.5) * cel;
            for (let i = i0; i <= i1; i++) {
                if (dentro(o.pts, x0 + (i + 0.5) * cel, y)) marcar(i, j, o.h0, o.h1);
            }
        }
    });
    return out;
}

/** Saca el disco (p, radio), a `h` m de altura, de todo lo que pise.
 *  Devuelve si tocó algo. */
export function resolver(mundo, p, h, radio = RADIO_CAMARA_M) {
    let toco = false;
    // Tres pasadas: en una esquina, salir de una pared puede meter en la otra.
    for (let it = 0; it < 3; it++) {
        let movio = false;
        cercanos(mundo, p.x, p.y, radio, (o) => {
            if (h < o.h0 - radio || h > o.h1 + radio) return;
            if (o.t === 0) {
                const dx = p.x - o.x; const dy = p.y - o.y;
                const min = o.r + radio;
                const d2 = dx * dx + dy * dy;
                if (d2 >= min * min) return;
                const d = Math.sqrt(d2);
                const nx = d > 1e-6 ? dx / d : 1; const ny = d > 1e-6 ? dy / d : 0;
                p.x = o.x + nx * min; p.y = o.y + ny * min;
                movio = true;
                return;
            }
            if (p.x < o.x0 - radio || p.x > o.x1 + radio || p.y < o.y0 - radio || p.y > o.y1 + radio) return;
            const [qx, qy, d] = bordeMasCercano(o.pts, p.x, p.y);
            const adentro = dentro(o.pts, p.x, p.y);
            if (!adentro && d >= radio) return;
            // Normal hacia FUERA: desde el borde hacia el punto si está fuera,
            // al revés si ya está dentro.
            let nx = (p.x - qx) / (d || 1); let ny = (p.y - qy) / (d || 1);
            if (adentro) { nx = -nx; ny = -ny; }
            p.x = qx + nx * radio; p.y = qy + ny * radio;
            movio = true;
        });
        if (!movio) break;
        toco = true;
    }
    return toco;
}

/** Mueve `p` en (dx, dy) metros a `h` m de altura, en subpasos, chocando y
 *  deslizando. */
export function mover(mundo, p, dx, dy, h, radio = RADIO_CAMARA_M) {
    const largo = Math.hypot(dx, dy);
    const pasos = Math.max(1, Math.ceil(largo / PASO_MAX_M));
    let choco = false;
    for (let i = 0; i < pasos; i++) {
        p.x += dx / pasos; p.y += dy / pasos;
        if (resolver(mundo, p, h, radio)) choco = true;
    }
    return choco;
}

// ¿El punto (x, y) a `h` m de altura toca algo, con `holgura`?
function choca(mundo, x, y, h, holgura) {
    let toca = false;
    cercanos(mundo, x, y, holgura, (o) => {
        if (toca || h < o.h0 || h > o.h1) return;
        if (o.t === 0) { if (Math.hypot(x - o.x, y - o.y) < o.r + holgura) toca = true; return; }
        if (x < o.x0 - holgura || x > o.x1 + holgura || y < o.y0 - holgura || y > o.y1 + holgura) return;
        if (dentro(o.pts, x, y) || bordeMasCercano(o.pts, x, y)[2] < holgura) toca = true;
    });
    return toca;
}

/**
 * Largo libre de un brazo de cámara (el del modo a pie, utils/modoSuelo.js).
 * Pivote en (px, py) a `hPivote` m; la cámara queda `largo` m atrás de
 * (dirX, dirY) (hacia donde se mira, unitario) con la inclinación de MapLibre
 * (`pitchRad`: 0 cenital, π/2 horizontal; por encima baja del pivote). Devuelve
 * el largo hasta antes del primer obstáculo, o `largo`.
 */
export function brazoLibre(mundo, px, py, hPivote, dirX, dirY, pitchRad, largo, { minimo = 1.2, holgura = 0.35 } = {}) {
    const sp = Math.sin(pitchRad); const cp = Math.cos(pitchRad);
    const PASO = 0.25;
    for (let t = PASO; t <= largo + 1e-9; t += PASO) {
        const h = hPivote + t * cp;
        if (h < 0.25 || choca(mundo, px - dirX * t * sp, py - dirY * t * sp, h, holgura)) return Math.max(minimo, t - PASO);
    }
    return largo;
}
