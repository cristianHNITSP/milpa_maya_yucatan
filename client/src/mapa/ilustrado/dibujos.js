// Las piezas del estilo «Ilustrado», una función de dibujo por pieza. Cada una
// recibe la Escena (ya girada al azimut y a la elevación), el cuadro de la
// animación y la variante, y dibuja en METROS. Son deterministas: nada de
// Math.random (las texturas salen de mulberry32 con semilla fija).
//
// `ancho`: metros que abarca la celda (cuadrada). `pie`: fracción de la celda
// bajo el punto de apoyo. `frames`: cuadros del ciclo.
//
// Cómo se dibujan (docs/metodologia-ilustraciones-pdf.md): cada pieza es el
// objeto real que el agricultor reconoce en su milpa, con luz por caras, tintes
// OPACOS y filo de tinta. Nada semitransparente: la tarjeta del mapa descarta el
// alfa menor a 0.42 y pinta opaco lo demás (material.js), así que una sombra o un
// halo a medias sale como borde sólido que parpadea con los mips. Lo delgado se
// pierde en los mips de lejos: las siluetas van gruesas y lo fino es detalle.
import { P, claro, oscuro, mezcla, css, leerPaleta } from './colores.js';
import { mulberry32, sombreado } from './escena2d.js';

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const suma = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const resta = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const por = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const pp = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const m = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / m, a[1] / m, a[2] / m]; };
/** Dirección horizontal (en planta) del ángulo a. */
const hor = (a) => [Math.cos(a), 0, Math.sin(a)];
/** Dirección con ángulo a en planta y `sube` radianes sobre el horizonte. */
const rumbo = (a, sube) => [Math.cos(a) * Math.cos(sube), Math.sin(sube), Math.sin(a) * Math.cos(sube)];
const ARRIBA = [0, 1, 0];
const LUZ = unit([-0.55, 0.75, 0.35]); // la de escena2d: arriba a la izquierda, fija en el mundo

/** Hacia dónde cae la luz EN EL LIENZO (y hacia abajo) para esta cámara: lo claro de una masa redonda. */
function luzLienzo(e) {
    const der = [e.cf, 0, -e.sf];
    const arr = [-e.sf * e.senE, e.cosE, -e.cf * e.senE];
    let x = pp(LUZ, der), y = -pp(LUZ, arr);
    const m = Math.hypot(x, y);
    if (m < 0.2) { x = -0.6; y = -0.8; } else { x /= m; y /= m; }
    return [x, y];
}

// ───────────────────────── Primitivas propias ─────────────────────────

/**
 * Cinta: hoja, folíolo, vaina de palma. `eje` son los puntos del nervio, `medios` el medio ancho en
 * cada uno y `lados` hacia dónde se abre la lámina. Cada tramo toma su tono por su normal (el haz más
 * oscuro donde la hoja se dobla hacia abajo, el envés más pálido), y UN solo filo rodea la hoja entera:
 * así se lee como una lámina que se arquea y no como tiras sueltas.
 */
function cinta(e, eje, medios, lados, color, { reves, lw = 0.75, nervio = true, sesgo = 0 } = {}) {
    const n = eje.length;
    const L = [], R = [], C = [];
    for (let i = 0; i < n; i += 1) {
        const s = lados[i] ?? lados[0], w = medios[i];
        L.push(e.p(eje[i][0] + s[0] * w, eje[i][1] + s[1] * w, eje[i][2] + s[2] * w));
        R.push(e.p(eje[i][0] - s[0] * w, eje[i][1] - s[1] * w, eje[i][2] - s[2] * w));
        C.push(e.p(eje[i][0], eje[i][1], eje[i][2]));
    }
    const dorso = reves ?? mezcla(color, P.hojaClara, 0.4);
    const tonos = [];
    for (let i = 0; i + 1 < n; i += 1) {
        let nn = unit(cruz(resta(eje[i + 1], eje[i]), lados[i] ?? lados[0]));
        const atras = pp(nn, e.V) < 0;
        if (atras) nn = por(nn, -1);
        tonos.push(css(sombreado(atras ? dorso : color, nn)));
    }
    const t = C.reduce((s, q) => s + q[2], 0) / n + sesgo;
    const anchoPx = Math.max(...medios) * 2 * e.px;
    e.cola(t, () => {
        const c = e.ctx;
        c.lineJoin = 'round';
        for (let i = 0; i + 1 < n; i += 1) {
            c.beginPath(); c.moveTo(L[i][0], L[i][1]); c.lineTo(L[i + 1][0], L[i + 1][1]);
            c.lineTo(R[i + 1][0], R[i + 1][1]); c.lineTo(R[i][0], R[i][1]); c.closePath();
            c.fillStyle = tonos[i]; c.strokeStyle = tonos[i]; c.lineWidth = 0.6; c.fill(); c.stroke();
        }
        c.beginPath(); c.moveTo(L[0][0], L[0][1]);
        for (let i = 1; i < n; i += 1) c.lineTo(L[i][0], L[i][1]);
        for (let i = n - 1; i >= 0; i -= 1) c.lineTo(R[i][0], R[i][1]);
        c.closePath();
        c.strokeStyle = e.filo(color); c.lineWidth = lw * e.grosor; c.stroke();
        if (nervio && anchoPx > 3.2) { // el nervio claro, solo si la hoja tiene ancho para él
            c.beginPath(); c.moveTo(C[0][0], C[0][1]);
            for (let i = 1; i < n - 1; i += 1) c.lineTo(C[i][0], C[i][1]);
            c.strokeStyle = css(claro(color, 0.38)); c.lineWidth = Math.max(0.8, 0.5 * e.grosor); c.stroke();
        }
    });
}

/** Folíolo ovado y puntiagudo (frijol, chile): sale de B hacia D, con la cara hacia U, y se vence un poco. */
function foliolo(e, B, D, U, largo, ancho, color, { cae = 0.25, lw = 0.7, reves = mezcla(color, P.hojaClara, 0.22) } = {}) {
    const S = unit(cruz(D, U));
    const eje = [], medios = [];
    for (let i = 0; i <= 6; i += 1) {
        const t = i / 6;
        eje.push(suma(suma(B, por(D, largo * t)), por(U, -cae * largo * t * t)));
        medios.push(0.5 * ancho * Math.sin(Math.PI * t ** 0.72) ** 0.85);
    }
    cinta(e, eje, medios, [S], color, { lw, nervio: true, reves });
}

/**
 * Cuerpo de revolución (tronco, rama, elote, chile) de `a` a `b` con radio `rad(s)`: la silueta
 * en el lienzo y TRES bandas de tono a lo largo (sombra, medio, luz), como el cilindro sombreado
 * del PDF pero sin facetas. Visto de punta (desde arriba un tronco) queda un círculo.
 */
function huso(e, a, b, rad, color, { lw = 1, sesgo = 0, filo = true } = {}) {
    const A = e.p(a[0], a[1], a[2]), B = e.p(b[0], b[1], b[2]);
    const dx = B[0] - A[0], dy = B[1] - A[1];
    const m = Math.hypot(dx, dy);
    const ax = unit(resta(b, a));
    const t = (A[2] + B[2]) / 2 + sesgo;
    if (m < 0.6) { // de punta: un disco del radio de la punta que mira a la cámara
        const r = Math.max(rad(0), rad(1)) * e.px;
        const tono = css(sombreado(color, pp(ax, e.V) > 0 ? ax : por(ax, -1)));
        e.cola(Math.max(A[2], B[2]) + sesgo, () => {
            const c = e.ctx;
            c.fillStyle = tono; c.beginPath(); c.arc(B[0], B[1], Math.max(0.8, r), 0, TAU); c.fill();
            if (filo) { c.strokeStyle = e.filo(color); c.lineWidth = lw * e.grosor; c.stroke(); }
        });
        return;
    }
    const nx = -dy / m, ny = dx / m;
    let N1 = cruz(ax, e.V);
    N1 = Math.hypot(N1[0], N1[1], N1[2]) < 1e-4 ? [e.cf, 0, -e.sf] : unit(N1);
    const Vp = unit(resta(e.V, por(ax, pp(e.V, ax))));
    const Q = e.p(a[0] + N1[0], a[1] + N1[1], a[2] + N1[2]);
    const sg = (Q[0] - A[0]) * nx + (Q[1] - A[1]) * ny >= 0 ? 1 : -1;
    const tono = (o) => { const th = Math.asin(o); return css(sombreado(color, suma(por(Vp, Math.cos(th)), por(N1, Math.sin(th) * sg)))); };
    const N = 7;
    const punto = (s, o) => { const r = rad(s) * e.px; return [A[0] + dx * s + nx * o * r, A[1] + dy * s + ny * o * r]; };
    const banda = (c, o0, o1) => {
        c.beginPath();
        for (let i = 0; i <= N; i += 1) { const q = punto(i / N, o0); if (i) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); }
        for (let i = N; i >= 0; i -= 1) { const q = punto(i / N, o1); c.lineTo(q[0], q[1]); }
        c.closePath();
    };
    const bandas = [[-1, -0.4, tono(-0.75)], [-0.4, 0.35, tono(0)], [0.35, 1, tono(0.72)]];
    e.cola(t, () => {
        const c = e.ctx;
        c.lineJoin = 'round';
        for (const [o0, o1, col] of bandas) { banda(c, o0, o1); c.fillStyle = col; c.strokeStyle = col; c.lineWidth = 0.6; c.fill(); c.stroke(); }
        if (filo) { banda(c, -1, 1); c.strokeStyle = e.filo(color); c.lineWidth = lw * e.grosor; c.stroke(); }
    });
}

/**
 * Chorro o rocío: una mancha que sigue la curva `pts` con radio `rads` (metros) medido en el lienzo,
 * así tiene cuerpo desde cualquier ángulo. Opaca, con un borde del mismo color más hondo.
 */
function penacho(e, pts, rads, color, { lw = 0.7, sesgo = 0, borde } = {}) {
    const q = pts.map((v) => e.p(v[0], v[1], v[2]));
    const n = q.length;
    const L = [], R = [];
    for (let i = 0; i < n; i += 1) {
        const a = q[Math.max(0, i - 1)], b = q[Math.min(n - 1, i + 1)];
        let dx = b[0] - a[0], dy = b[1] - a[1];
        const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m;
        const r = Math.max(0.7, rads[i] * e.px);
        L.push([q[i][0] - dy * r, q[i][1] + dx * r]); R.push([q[i][0] + dy * r, q[i][1] - dx * r]);
    }
    const t = q.reduce((s, v) => s + v[2], 0) / n + sesgo;
    e.cola(t, () => {
        const c = e.ctx;
        c.beginPath(); c.moveTo(L[0][0], L[0][1]);
        for (let i = 1; i < n; i += 1) c.lineTo(L[i][0], L[i][1]);
        for (let i = n - 1; i >= 0; i -= 1) c.lineTo(R[i][0], R[i][1]);
        c.closePath();
        c.lineJoin = 'round';
        c.fillStyle = css(color); c.fill();
        c.strokeStyle = borde ? css(borde) : e.filo(color, 0.45); c.lineWidth = lw * e.grosor; c.stroke();
    });
}

/** Disco plano de centro c y normal n (brida, carátula, volante): una elipse en perspectiva. */
function disco(e, c, n, r, color, opts = {}) {
    const nn = unit(n);
    const u = unit(cruz(nn, Math.abs(nn[1]) < 0.9 ? ARRIBA : [1, 0, 0]));
    const w = cruz(nn, u);
    const lados = opts.lados ?? 16;
    const pts = Array.from({ length: lados }, (_, i) => { const a = (i / lados) * TAU; return suma(c, suma(por(u, Math.cos(a) * r), por(w, Math.sin(a) * r))); });
    e.poly(pts, color, opts);
}

/** El montículo de tierra donde la pieza entra al suelo (el aporque de la milpa). */
function monticulo(e, x, z, r, color = calidosDelTema().tierra) {
    const pts = Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * TAU; return [x + Math.cos(a) * r, 0.004, z + Math.sin(a) * r * 0.92]; });
    e.poly(pts, color, { n: ARRIBA, lw: 0.7, t: e.prof(x, 0, z) - 50 });
}

/**
 * Masa de follaje: silueta de nube (un cuerpo y lóbulos alrededor), tres tintes opacos según la luz
 * del lienzo y marcas de hojas con semilla fija. Es la manera del PDF de dibujar copa sin
 * degradados: el volumen sale de los tintes escalonados y del filo de tinta.
 */
function masa(e, c, r, color, rng, { ay = 1, lobulos = 9, marcas = 1, sesgo = 0 } = {}) {
    const [X, Y, t] = e.p(c[0], c[1], c[2]);
    const R = r * e.px;
    const [lx, ly] = luzLienzo(e);
    const fase = rng() * TAU;
    const bultos = [];
    for (let i = 0; i < lobulos; i += 1) {
        const a = fase + (i / lobulos) * TAU + (rng() - 0.5) * 0.3;
        const rr = R * (0.66 + rng() * 0.08);
        bultos.push([Math.cos(a) * rr, Math.sin(a) * rr * ay, R * (0.3 + rng() * 0.1)]);
    }
    const forma = (g, dx, dy, k, extra = 0) => {
        g.beginPath();
        g.ellipse(X + dx, Y + dy, R * 0.72 * k + extra, R * 0.72 * k * ay + extra, 0, 0, TAU);
        for (const [bx, by, br] of bultos) {
            const rr = br * k + extra;
            g.moveTo(X + dx + bx * k + rr, Y + dy + by * k);
            g.arc(X + dx + bx * k, Y + dy + by * k, rr, 0, TAU);
        }
    };
    // Marcas de hojas: arquitos cortos; claros del lado de la luz, hondos del otro.
    const nM = Math.round(Math.min(16, R * 0.75) * marcas);
    const hojas = [];
    for (let i = 0; i < nM; i += 1) {
        const a = rng() * TAU, d = Math.sqrt(rng()) * R * 0.85;
        const mx = Math.cos(a) * d, my = Math.sin(a) * d * ay;
        const lado = (mx * lx + my * ly) / (R || 1);
        hojas.push([mx, my, rng() * TAU, lado > 0.05 ? 1 : lado < -0.25 ? -1 : 0]);
    }
    const tOsc = css(oscuro(color, 0.22)), tMed = css(color), tClaro = css(claro(color, 0.3));
    const mClaro = css(claro(color, 0.5)), mOsc = css(oscuro(color, 0.4));
    e.cola(t + sesgo, () => {
        const g = e.ctx;
        g.fillStyle = e.filo(color, 0.55); forma(g, 0, 0, 1, Math.max(1, e.grosor)); g.fill();
        g.save(); forma(g, 0, 0, 1); g.clip();
        g.fillStyle = tOsc; g.fillRect(X - R * 2, Y - R * 2, R * 4, R * 4);
        g.fillStyle = tMed; forma(g, lx * R * 0.17, ly * R * 0.17, 0.95); g.fill();
        g.fillStyle = tClaro; forma(g, lx * R * 0.42, ly * R * 0.42, 0.58); g.fill();
        g.lineWidth = Math.max(1, e.grosor * 0.85); g.lineCap = 'round';
        const rm = Math.max(1.2, R * 0.1);
        for (const [mx, my, a, lado] of hojas) {
            if (!lado) continue;
            g.strokeStyle = lado > 0 ? mClaro : mOsc;
            g.beginPath(); g.arc(X + mx, Y + my, rm, a, a + 1.7); g.stroke();
        }
        g.restore();
    });
}

/** Fruto redondo y achatado con gajos (calabaza, naranja grande): elipse con tres tintes y meridianos. */
function fruto(e, c, r, aplan, color, { gajos = 10, rayas = null, tallo = true } = {}) {
    const [X, Y, t] = e.p(c[0], c[1], c[2]);
    const rx = r * e.px, ry = r * e.px * Math.hypot(aplan * e.cosE, e.senE) * e.ky;
    const [lx, ly] = luzLienzo(e);
    // Meridianos visibles (la mitad que mira a la cámara), proyectados.
    const meridianos = [];
    for (let k = 0; k < gajos; k += 1) {
        const fi = (k / gajos) * TAU;
        const tramo = [];
        for (let i = 1; i < 12; i += 1) {
            const th = (i / 12) * Math.PI;
            const pt = [Math.cos(fi) * Math.sin(th) * r, aplan * r * Math.cos(th), Math.sin(fi) * Math.sin(th) * r];
            const nrm = [pt[0] / (r * r), pt[1] / (aplan * aplan * r * r), pt[2] / (r * r)];
            if (pp(nrm, e.V) > 0.02) tramo.push(e.p(c[0] + pt[0], c[1] + pt[1], c[2] + pt[2]));
            else if (tramo.length) break;
        }
        if (tramo.length > 1) meridianos.push([k, tramo]);
    }
    const tOsc = css(oscuro(color, 0.24)), tMed = css(color), tClaro = css(claro(color, 0.32));
    const surco = css(oscuro(color, 0.38)), raya = rayas ? css(rayas) : null;
    e.cola(t, () => {
        const g = e.ctx;
        g.save(); g.beginPath(); g.ellipse(X, Y, rx, ry, 0, 0, TAU); g.clip();
        g.fillStyle = tOsc; g.fillRect(X - rx * 2, Y - ry * 2, rx * 4, ry * 4);
        g.fillStyle = tMed; g.beginPath(); g.ellipse(X + lx * rx * 0.16, Y + ly * ry * 0.16, rx * 0.92, ry * 0.92, 0, 0, TAU); g.fill();
        g.fillStyle = tClaro; g.beginPath(); g.ellipse(X + lx * rx * 0.42, Y + ly * ry * 0.42, rx * 0.46, ry * 0.42, 0, 0, TAU); g.fill();
        g.lineCap = 'round'; g.lineJoin = 'round';
        if (raya) { // rayas claras anchas entre gajos (la calabaza criolla)
            g.strokeStyle = raya; g.lineWidth = Math.max(1.2, rx * 0.16);
            for (const [k, tr] of meridianos) { if (k % 2) continue; g.beginPath(); g.moveTo(tr[0][0], tr[0][1]); for (const q of tr) g.lineTo(q[0], q[1]); g.stroke(); }
        }
        g.strokeStyle = surco; g.lineWidth = Math.max(0.8, e.grosor * 0.8);
        for (const [, tr] of meridianos) { g.beginPath(); g.moveTo(tr[0][0], tr[0][1]); for (const q of tr) g.lineTo(q[0], q[1]); g.stroke(); }
        g.restore();
        g.strokeStyle = e.filo(color, 0.6); g.lineWidth = e.grosor * 1.1;
        g.beginPath(); g.ellipse(X, Y, rx, ry, 0, 0, TAU); g.stroke();
    });
    if (tallo) e.tubo([[c[0], c[1] + aplan * r * 0.9, c[2]], [c[0] + r * 0.12, c[1] + aplan * r + r * 0.28, c[2] - r * 0.05]], r * 0.11, mezcla(P.hojaOsc, P.madera, 0.4), { brillo: false, t: t + 0.01 });
}

/**
 * Abanico de palma (chit, huano): pliegues alternos que la luz separa en claro y oscuro, con las
 * puntas partidas, y un solo filo. Sale de la hástula O hacia D, abierto en el plano de normal N.
 */
function abanico(e, O, D, N, R, color, { abre = 2.3, pliegues = 9 } = {}) {
    const n0 = unit(N);
    const d0 = unit(resta(D, por(n0, pp(D, n0))));
    const s0 = cruz(n0, d0);
    const dirDe = (a) => suma(por(d0, Math.cos(a)), por(s0, Math.sin(a)));
    const puntas = [], medios = [];
    for (let i = 0; i <= pliegues; i += 1) {
        const a = -abre / 2 + (i / pliegues) * abre;
        puntas.push(suma(O, suma(por(dirDe(a), R), por(n0, -R * 0.12))));
        if (i < pliegues) { const am = a + abre / pliegues / 2; medios.push(suma(O, suma(por(dirDe(am), R * 0.84), por(n0, R * 0.07)))); }
    }
    const tris = [];
    for (let i = 0; i < pliegues; i += 1) {
        for (const tri of [[O, puntas[i], medios[i]], [O, medios[i], puntas[i + 1]]]) {
            let nn = unit(cruz(resta(tri[1], tri[0]), resta(tri[2], tri[0])));
            if (pp(nn, e.V) < 0) nn = por(nn, -1);
            tris.push([tri.map((v) => e.p(v[0], v[1], v[2])), css(sombreado(color, nn))]);
        }
    }
    const borde = [O, ...puntas.flatMap((pt, i) => (i < pliegues ? [pt, medios[i]] : [pt]))].map((v) => e.p(v[0], v[1], v[2]));
    const t = e.prof(...suma(O, por(d0, R * 0.5)));
    e.cola(t, () => {
        const c = e.ctx;
        c.lineJoin = 'round';
        for (const [q, col] of tris) {
            c.beginPath(); c.moveTo(q[0][0], q[0][1]); c.lineTo(q[1][0], q[1][1]); c.lineTo(q[2][0], q[2][1]); c.closePath();
            c.fillStyle = col; c.strokeStyle = col; c.lineWidth = 0.6; c.fill(); c.stroke();
        }
        c.beginPath(); c.moveTo(borde[0][0], borde[0][1]);
        for (const q of borde) c.lineTo(q[0], q[1]);
        c.closePath();
        c.strokeStyle = e.filo(color); c.lineWidth = 0.8 * e.grosor; c.stroke();
    });
}

/** Punto de una polilínea a la distancia s desde su inicio. */
function sobreRuta(r, s) {
    for (let i = 0; i + 1 < r.length; i += 1) {
        const L = Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1], r[i + 1][2] - r[i][2]);
        if (s <= L || i === r.length - 2) { const u = Math.min(1, s / L); return [r[i].map((v, k) => v + (r[i + 1][k] - v) * u), resta(r[i + 1], r[i])]; }
        s -= L;
    }
    return [r[0], [1, 0, 0]];
}
const largoRuta = (r) => r.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - r[i][0], q[1] - r[i][1], q[2] - r[i][2]), 0);

// Tonos cálidos que P (colores.js) no trae: con la paleta «selva» P.naranja y P.fruto salen
// VERDES (vienen de --chart-1) y P.oro es el mostaza oscuro de --warning. Un volante rojo, una naranja
// o la flor de la calabaza tienen que ser de su color para reconocerse, así que se leen los tokens del
// tema que sí lo son (--destructive, --oro, --tierra), igual que colores.js, una vez por paleta leída.
let calidos = null, clavePaleta = null, sonda = null;
function tokenRgb(css0) {
    try {
        const el = document.createElement('span');
        el.style.cssText = `position:fixed;left:-9px;top:-9px;color:${css0}`;
        document.body.appendChild(el);
        const c = getComputedStyle(el).color;
        el.remove();
        sonda ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        sonda.canvas.width = sonda.canvas.height = 1;
        sonda.clearRect(0, 0, 1, 1); sonda.fillStyle = c; sonda.fillRect(0, 0, 1, 1);
        const d = sonda.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2]];
    } catch { return null; }
}
function calidosDelTema() {
    if (calidos && clavePaleta === P.papel) return calidos;
    const sube = (c) => (P.oscuroTema ? claro(c, 0.1) : c);
    // El respaldo dentro de var(): si una paleta no define el token, el color sigue siendo el suyo.
    const rojo = sube(tokenRgb('var(--destructive, rgb(176 71 58))') ?? [176, 71, 58]);
    const oroVivo = sube(tokenRgb('var(--oro, rgb(201 162 39))') ?? [201, 162, 39]);
    const kancab = sube(tokenRgb('var(--tierra, rgb(156 107 60))') ?? [156, 107, 60]);
    calidos = { rojo, oroVivo, kancab, naranja: mezcla(rojo, oroVivo, 0.45), tierra: mezcla(kancab, P.tierra, 0.3) };
    clavePaleta = P.papel;
    return calidos;
}

// Materiales que se repiten (todos derivados de la paleta viva).
const laton = () => mezcla(calidosDelTema().oroVivo, P.madera, 0.4); // bronce del aspersor y de la válvula check
const concreto = () => claro(P.piedra, 0.3);
const pvc = () => claro(P.metal, 0.55);

/** Gota que cae: una rayita en la dirección del movimiento (se lee como agua, no como burbuja). */
function raya(e, p, dir, largo, { color = P.aguaClara, borde = P.agua, sesgo = 0.4 } = {}) {
    const d = unit(dir);
    const a = e.p(p[0] - d[0] * largo * 0.5, p[1] - d[1] * largo * 0.5, p[2] - d[2] * largo * 0.5);
    const b = e.p(p[0] + d[0] * largo * 0.5, p[1] + d[1] * largo * 0.5, p[2] + d[2] * largo * 0.5);
    const w = Math.max(1.3, 0.034 * e.px);
    const c1 = css(color), c2 = css(borde);
    e.cola(e.prof(p[0], p[1], p[2]) + sesgo, () => {
        const c = e.ctx;
        c.lineCap = 'round';
        c.strokeStyle = c2; c.lineWidth = w + Math.max(0.9, e.grosor * 0.6);
        c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
        c.strokeStyle = c1; c.lineWidth = w;
        c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
    });
}

// ───────────────────────── Aspersor de impacto ─────────────────────────
// El de la milpa: un elevador de tubo galvanizado clavado en la tierra y la cabeza de bronce con su
// boquilla inclinada, el brazo de impacto con su resorte (golpea el chorro y por eso el aspersor
// avanza a saltitos) y UN chorro que sale entero, se abre en rocío y cae en gotas a 1.6 m del pie
// (estiloIlustrado.js mide con ese radio). El ciclo es una vuelta completa; lo que dejó el paso
// anterior todavía va cayendo detrás, como en el campo. La cabeza va exagerada (×1.8) para leerse.
const aspersor = {
    halo: 1, ancho: 3.8, pie: 0.26, frames: 8, variantes: 1, fps: 5, sway: 0, // pie 0.26: el chorro que viene hacia la cámara cae debajo del pie
    dibujar(e, f) {
        const NF = 8, H0 = 1.45, R = 1.6;
        const bronce = laton();
        monticulo(e, 0, 0, 0.14);
        e.cilindro(0, 0, 0, 0.036, H0 - 0.16, oscuro(P.metal, 0.08), { lados: 8 });
        e.cilindro(0, H0 - 0.2, 0, 0.06, H0 - 0.08, oscuro(bronce, 0.15), { lados: 10 }); // el cople
        e.cilindro(0, H0 - 0.08, 0, 0.05, H0 + 0.03, bronce, { lados: 10 }); // el rodamiento que gira
        const a = (f / NF) * TAU;
        const d = hor(a);
        // Cuerpo de bronce con la boquilla inclinada hacia arriba.
        const boca = [d[0] * 0.3, H0 + 0.2, d[2] * 0.3];
        e.tubo([[-d[0] * 0.04, H0 + 0.04, -d[2] * 0.04], [d[0] * 0.08, H0 + 0.1, d[2] * 0.08], boca], 0.05, bronce);
        e.tubo([[d[0] * 0.25, H0 + 0.175, d[2] * 0.25], [d[0] * 0.33, H0 + 0.215, d[2] * 0.33]], 0.034, oscuro(bronce, 0.25), { brillo: false });
        // Yugo que sube del cuerpo y sostiene el brazo, con el resorte arriba.
        const yugo = [-d[0] * 0.08, 0, -d[2] * 0.08];
        e.tubo([[yugo[0], H0 + 0.05, yugo[2]], [yugo[0], H0 + 0.36, yugo[2]]], 0.024, bronce, { brillo: false });
        e.cilindro(yugo[0], H0 + 0.36, yugo[2], 0.042, H0 + 0.45, oscuro(P.metal, 0.3), { lados: 8 });
        // Brazo de impacto: en los cuadros pares su cuchara entra al chorro, en los nones rebotó.
        const b = hor(a + (f % 2 ? 0.6 : 0.06));
        e.tubo([[yugo[0] - b[0] * 0.14, H0 + 0.4, yugo[2] - b[2] * 0.14], [yugo[0] + b[0] * 0.3, H0 + 0.4, yugo[2] + b[2] * 0.3], [yugo[0] + b[0] * 0.38, H0 + 0.27, yugo[2] + b[2] * 0.38]], 0.024, P.metalOsc, { brillo: false });
        // El chorro: sube, alcanza su punto alto a un tercio y cae más empinado (el aire lo frena).
        const y0 = boca[1], r0 = 0.33, A = R - r0;
        const yEn = (u) => y0 + 0.9 * A * u - (y0 + 0.9 * A) * u ** 2.8;
        const vel = (u) => unit([A, 0.9 * A - 2.8 * (y0 + 0.9 * A) * u ** 1.8, 0]);
        const en = (ang, u, lat = 0, dy = 0) => { const dd = hor(ang), ss = hor(ang + Math.PI / 2), rr = r0 + u * A; return [dd[0] * rr + ss[0] * lat, yEn(u) + dy, dd[2] * rr + ss[2] * lat]; };
        const dirEn = (ang, u) => { const v = vel(u), dd = hor(ang); return [dd[0] * v[0], v[1], dd[2] * v[0]]; };
        const rocio = mezcla(P.aguaClara, P.blanco, 0.32), borde = P.agua;
        const rg = mulberry32(7);
        // Lo que dejó el paso anterior: gotas que ya bajan casi derecho, detrás del chorro.
        for (const [atras, cuantas, baja] of [[1, 4, 0.3], [2, 3, 0.55]]) {
            const aa = a - (atras * TAU) / NF;
            for (let i = 0; i < cuantas; i += 1) {
                const u = 0.45 + 0.55 * ((i + rg()) / cuantas);
                const q = en(aa, u, (rg() - 0.5) * 0.3 * u, -baja * u);
                if (q[1] > 0.1) raya(e, q, [hor(aa)[0] * 0.3, -1, hor(aa)[2] * 0.3], 0.13);
            }
        }
        // Rociador corto de abajo (la segunda boquilla): un abanico que moja cerca del pie.
        const corto = [0, 0.12, 0.24, 0.36].map((s) => { const dd = hor(a); return [dd[0] * (0.26 + s), H0 + 0.1 - s * s * 2.2, dd[2] * (0.26 + s)]; });
        penacho(e, corto, [0.015, 0.035, 0.055, 0.045], rocio, { borde, lw: 0.6 });
        for (let i = 0; i < 2; i += 1) { const dd = hor(a + (rg() - 0.5) * 0.6); raya(e, [dd[0] * (0.66 + i * 0.07), H0 - 0.45 - i * 0.2, dd[2] * (0.66 + i * 0.07)], [dd[0] * 0.4, -1, dd[2] * 0.4], 0.12); }
        // El rocío del chorro principal: se abre y se rompe en bocanadas hacia la punta.
        const ondula = (i) => 1 + 0.18 * Math.sin(i * 2.7 + 1.3);
        const tramo = [0.18, 0.28, 0.38, 0.48, 0.58, 0.66];
        penacho(e, tramo.map((u) => en(a, u)), tramo.map((u, i) => (0.035 + (u - 0.18) * 0.17) * ondula(i)), rocio, { borde, lw: 0.6 });
        for (const [u0, lat, dy, rr] of [[0.72, 0.03, 0.02, 0.07], [0.82, -0.05, -0.04, 0.06], [0.91, 0.05, -0.02, 0.045]]) {
            const pts = [u0 - 0.04, u0, u0 + 0.04].map((u) => en(a, u, lat, dy));
            penacho(e, pts, [rr * 0.6, rr, rr * 0.55], rocio, { borde, lw: 0.6 });
        }
        // Chorro entero cerca de la boquilla (el que empuja al brazo).
        e.tubo([0, 0.08, 0.16, 0.24].map((u) => en(a, u)), 0.032, P.aguaClara);
        // Gotas que se desprenden del rocío y las que ya van cayendo al suelo.
        for (let i = 0; i < 7; i += 1) {
            const u = 0.55 + 0.45 * ((i + rg()) / 7);
            const abre = u - 0.3;
            const q = en(a, u, (rg() - 0.5) * abre * 0.5, (rg() - 0.7) * abre * 0.5);
            if (q[1] > 0.06) raya(e, q, dirEn(a, Math.min(1, u + 0.1)), 0.12 + rg() * 0.05);
        }
        // Donde cae: la gota que pega y dos que saltan.
        const caida = en(a, 1), lat = hor(a + Math.PI / 2);
        for (const s of [-1, 1]) raya(e, [caida[0] + lat[0] * s * 0.09, 0.08, caida[2] + lat[2] * s * 0.09], [lat[0] * s, 1.6, lat[2] * s], 0.1);
    },
};

// ───────────────────────── Cabezal del pozo ─────────────────────────
// Lo que se ve de un pozo con bomba sumergible: la losa de concreto, el ademe de PVC con su tapa
// sanitaria, el cable de la bomba que sale a un lado, y la descarga: sube, hace codo y corre con su
// válvula check, el manómetro y la válvula de compuerta con su volante, hasta que baja y se entierra
// hacia la milpa. El agua (azul) avanza por la descarga y la aguja del manómetro tiembla.
const bomba = {
    halo: 1, ancho: 4.4, pie: 0.2, frames: 6, variantes: 1, fps: 8, sway: 0,
    dibujar(e, f) {
        // Exagerado ×1.35 (como la cabeza del aspersor): a tamaño real el cabezal se perdía en la tarjeta.
        // La Escena se tira después de dibujar la celda, así que basta con agrandar su escala.
        e.px *= 1.35;
        const NF = 6, x0 = -0.5, yH = 1.06, rT = 0.058;
        const agua = P.agua, metal = P.metal, metalO = P.metalOsc;
        // Losa y ademe.
        e.caja(x0 - 0.62, 0, -0.62, x0 + 0.62, 0.14, 0.62, concreto(), { lw: 1 });
        e.caja(x0 - 0.66, 0, -0.66, x0 + 0.66, 0.035, 0.66, oscuro(concreto(), 0.12), { lw: 0.8, sesgo: -0.5 }); // el chaflán de la losa
        e.cilindro(x0, 0.14, 0, 0.15, 0.62, pvc(), { lados: 16 });
        e.cilindro(x0, 0.62, 0, 0.185, 0.75, metalO, { lados: 16 }); // tapa sanitaria
        for (const ang of [0.6, 2.2, 3.8, 5.4]) { const q = hor(ang); e.cilindro(x0 + q[0] * 0.15, 0.75, q[2] * 0.15, 0.022, 0.79, oscuro(metalO, 0.2), { lados: 6 }); } // tornillos
        // Cable de la bomba: sale de la tapa y baja hacia el controlador.
        e.tubo([[x0 - 0.12, 0.72, 0.1], [x0 - 0.34, 0.76, 0.16], [x0 - 0.46, 0.45, 0.22], [x0 - 0.5, 0.15, 0.24]], 0.024, oscuro(P.oro, 0.3), { brillo: false });
        // La descarga, por tramos (cada pieza ordena su profundidad).
        const ruta = [[x0, 0.75, 0], [x0, yH - 0.07, 0], [x0 + 0.08, yH, 0], [x0 + 1.38, yH, 0], [x0 + 1.5, yH - 0.1, 0], [x0 + 1.5, 0.02, 0]];
        e.cilindro(x0, 0.75, 0, rT, yH - 0.08, agua, { lados: 10, tapa: false });
        e.tubo([[x0, yH - 0.1, 0], [x0, yH - 0.05, 0], [x0 + 0.06, yH, 0], [x0 + 0.3, yH, 0]], rT, agua);
        // Válvula check (cuerpo de bronce entre dos bridas).
        e.tubo([[x0 + 0.3, yH, 0], [x0 + 0.5, yH, 0]], rT * 1.55, laton());
        e.cilindro(x0 + 0.4, yH + 0.06, 0, 0.04, yH + 0.13, oscuro(laton(), 0.15), { lados: 8 });
        for (const x of [x0 + 0.3, x0 + 0.5]) disco(e, [x, yH, 0], [1, 0, 0], rT * 1.85, metal, { lw: 0.8, t: e.prof(x, yH, 0) + 0.01 });
        e.tubo([[x0 + 0.5, yH, 0], [x0 + 0.95, yH, 0]], rT, agua);
        // Manómetro sobre su niple, con la carátula al frente.
        const xm = x0 + 0.72, ym = yH + 0.3;
        e.cilindro(xm, yH, 0, 0.022, ym - 0.08, metal, { lados: 6, tapa: false });
        disco(e, [xm, ym, 0], [0, 0, 1], 0.115, metalO, { lw: 1, t: e.prof(xm, ym, 0) });
        if (e.ve([0, 0, 1])) {
            const zc = 0.02;
            disco(e, [xm, ym, zc], [0, 0, 1], 0.092, claro(P.metal, 0.82), { lw: 0.6, t: e.prof(xm, ym, zc) + 0.01, relleno: claro(P.metal, 0.82), filo: false });
            const ang = 2.4 + Math.sin((f / NF) * TAU) * 0.12; // en el lienzo: aguja hacia arriba a la derecha
            const c0 = e.p(xm, ym, zc + 0.005), R0 = 0.075;
            const punta = e.p(xm + Math.cos(ang) * R0 * -1, ym + Math.sin(ang) * R0, zc + 0.005);
            e.cola(c0[2] + 0.03, () => {
                const c = e.ctx;
                c.strokeStyle = css(calidosDelTema().rojo); c.lineWidth = Math.max(1, e.grosor * 0.9); c.lineCap = 'round';
                c.beginPath(); c.moveTo(c0[0], c0[1]); c.lineTo(punta[0], punta[1]); c.stroke();
                c.fillStyle = css(P.tinta); c.beginPath(); c.arc(c0[0], c0[1], Math.max(0.9, e.grosor * 0.7), 0, TAU); c.fill();
            });
        }
        // Válvula de compuerta con su volante.
        const xv = x0 + 1.07;
        e.tubo([[x0 + 0.95, yH, 0], [x0 + 1.19, yH, 0]], rT * 1.45, metalO);
        for (const x of [x0 + 0.95, x0 + 1.19]) disco(e, [x, yH, 0], [1, 0, 0], rT * 1.85, metal, { lw: 0.8, t: e.prof(x, yH, 0) + 0.01 });
        e.cilindro(xv, yH + 0.05, 0, 0.05, yH + 0.2, metalO, { lados: 8 }); // bonete
        e.cilindro(xv, yH + 0.2, 0, 0.016, yH + 0.3, metal, { lados: 6, tapa: false }); // vástago
        const volante = Array.from({ length: 15 }, (_, i) => { const q = hor((i / 14) * TAU); return [xv + q[0] * 0.13, yH + 0.3, q[2] * 0.13]; });
        e.tubo(volante, 0.022, calidosDelTema().rojo, { brillo: false });
        for (const ang of [0.4, 0.4 + Math.PI]) { const q = hor(ang); e.tubo([[xv - q[0] * 0.13, yH + 0.3, -q[2] * 0.13], [xv + q[0] * 0.13, yH + 0.3, q[2] * 0.13]], 0.012, oscuro(calidosDelTema().rojo, 0.15), { brillo: false, filo: false }); }
        // Último tramo: codo y baja a la tierra.
        e.tubo([[x0 + 1.19, yH, 0], [x0 + 1.4, yH, 0], [x0 + 1.5, yH - 0.1, 0], [x0 + 1.5, 0.02, 0]], rT, agua);
        monticulo(e, x0 + 1.5, 0, 0.17);
        // El agua avanza: marcas claras que corren sobre la cara de la descarga.
        const L = largoRuta(ruta);
        const brillo = css(claro(P.aguaClara, 0.35));
        for (let k = 0; k < 7; k += 1) {
            const s = (((k + f / NF) / 7) % 1) * L;
            if (s < 0.1 || s > L - 0.08) continue;
            const [q, tan] = sobreRuta(ruta, s);
            const enX = q[0] - x0;
            if ((enX > 0.28 && enX < 0.52) || (enX > 0.93 && enX < 1.21)) continue; // dentro de las válvulas no se ve
            const sale = suma(q, por(e.V, rT * 1.05));
            const tt = unit(tan);
            const a0 = e.p(...suma(sale, por(tt, -0.05))), a1 = e.p(...suma(sale, por(tt, 0.05)));
            e.cola(e.prof(...q) + 0.06, () => {
                const c = e.ctx;
                c.strokeStyle = brillo; c.lineWidth = Math.max(1.2, rT * e.px * 0.55); c.lineCap = 'round';
                c.beginPath(); c.moveTo(a0[0], a0[1]); c.lineTo(a1[0], a1[1]); c.stroke();
            });
        }
    },
};

// ───────────────────────── Controlador solar ─────────────────────────
// El gabinete metálico atornillado a su poste, con su techito contra la lluvia, la puerta con
// bisagras y chapa, la pantallita que muestra la marcha y el foco verde que late. Por abajo salen
// los tubos de los cables: uno baja por el poste (de los paneles) y otro se va a la bomba.
const controlador = {
    halo: 1, ancho: 2.9, pie: 0.12, frames: 4, variantes: 1, fps: 2.4, sway: 0,
    dibujar(e, f) {
        const gab = claro(P.controlador, 0.42);
        monticulo(e, 0, 0, 0.24);
        e.cilindro(0, 0, 0, 0.15, 0.12, concreto(), { lados: 12 });
        e.cilindro(0, 0.12, 0, 0.045, 1.98, P.metal, { lados: 8 });
        e.cilindro(0, 1.98, 0, 0.055, 2.02, P.metalOsc, { lados: 8 });
        const x0 = -0.32, x1 = 0.32, y0 = 0.92, y1 = 1.7, z0 = 0.055, z1 = 0.3;
        for (const y of [y0 + 0.1, y1 - 0.1]) e.caja(-0.07, y - 0.03, -0.06, 0.07, y + 0.03, z0, P.metalOsc, { lw: 0.7 }); // abrazaderas
        e.caja(x0, y0, z0, x1, y1, z1, gab);
        e.caja(x0 - 0.04, y1, z0 - 0.02, x1 + 0.04, y1 + 0.045, z1 + 0.07, claro(gab, 0.12), { sesgo: 0.01 }); // techito
        // Tubos de los cables, por abajo.
        e.tubo([[-0.16, y0, 0.17], [-0.16, 0.7, 0.17], [-0.08, 0.4, 0.1], [-0.06, 0.13, 0.07]], 0.026, P.metalOsc, { brillo: false });
        e.tubo([[0.16, y0, 0.17], [0.17, 0.62, 0.2], [0.34, 0.25, 0.32], [0.5, 0.02, 0.42]], 0.026, oscuro(P.oro, 0.3), { brillo: false });
        if (!e.ve([0, 0, 1])) return;
        // La puerta (cara de enfrente): tablero rehundido, bisagras, chapa, pantalla y focos.
        const z = z1 + 0.004, tp = e.prof(0, (y0 + y1) / 2, z1) + 0.05;
        const rect = (a, b, c, d, zz) => [[a, b, zz], [c, b, zz], [c, d, zz], [a, d, zz]];
        e.poly(rect(x0 + 0.035, y0 + 0.035, x1 - 0.035, y1 - 0.035, z), gab, { n: [0, 0, 1], lw: 0.8, t: tp, relleno: sombreado(oscuro(gab, 0.05), [0, 0, 1]) });
        for (const y of [y0 + 0.14, y1 - 0.14]) e.poly(rect(x0 + 0.005, y - 0.04, x0 + 0.03, y + 0.04, z + 0.002), P.metalOsc, { n: [0, 0, 1], lw: 0.5, t: tp + 0.01 });
        e.poly(rect(x1 - 0.085, y0 + 0.3, x1 - 0.055, y0 + 0.44, z + 0.002), P.metalOsc, { n: [0, 0, 1], lw: 0.5, t: tp + 0.01 }); // chapa
        const pant = oscuro(P.verdeAzul, 0.62);
        e.poly(rect(-0.21, 1.36, 0.17, 1.58, z + 0.002), pant, { n: [0, 0, 1], relleno: pant, lw: 0.9, t: tp + 0.01 });
        // Dos renglones en la pantalla; el de arriba avanza (la bomba está trabajando).
        const lin = [0.12, 0.2, 0.28, 0.2][f];
        const brillo = claro(P.verdeAzul, 0.35);
        e.tubo([[-0.16, 1.51, z + 0.004], [-0.16 + lin, 1.51, z + 0.004]], 0.016, brillo, { filo: false, brillo: false, t: tp + 0.02 });
        e.tubo([[-0.16, 1.43, z + 0.004], [0.06, 1.43, z + 0.004]], 0.016, mezcla(brillo, pant, 0.4), { filo: false, brillo: false, t: tp + 0.02 });
        // Focos: verde que late (marcha) y uno ámbar quieto. Sin resplandor: tinte opaco.
        const vivo = f % 2 === 0;
        const foco = vivo ? claro(P.exito, 0.2) : oscuro(P.exito, 0.55);
        disco(e, [-0.13, 1.18, z + 0.006], [0, 0, 1], 0.045, foco, { relleno: foco, lw: 0.8, t: tp + 0.02 });
        disco(e, [0.0, 1.18, z + 0.006], [0, 0, 1], 0.045, calidosDelTema().naranja, { relleno: calidosDelTema().naranja, lw: 0.8, t: tp + 0.02 });
        // Calcomanía de riesgo eléctrico: triángulo amarillo con su rayo.
        e.poly([[0.06, 1.08, z + 0.003], [0.2, 1.08, z + 0.003], [0.13, 1.21, z + 0.003]], calidosDelTema().oroVivo, { n: [0, 0, 1], lw: 0.6, t: tp + 0.015, relleno: calidosDelTema().oroVivo });
    },
};

// ───────────────────────── Cultivos (se mecen en el sombreador) ─────────────────────────

/**
 * Hoja de maíz: larga, lanceolada, con el nervio claro. Sale del tallo casi parada y se arquea
 * hasta que la punta se vence; la lámina gira un poco a lo largo (se ve el haz y el envés).
 */
function hojaMaiz(e, base, dir, largo, ancho, color, { sube = 0.9, vence = 1.0, gira = 0.6 } = {}) {
    const d = hor(dir), s0 = hor(dir + Math.PI / 2);
    const eje = [], medios = [], lados = [];
    const n = 9;
    for (let i = 0; i <= n; i += 1) {
        const t = i / n;
        eje.push([base[0] + d[0] * largo * 0.86 * t, base[1] + largo * (sube * t - vence * t * t) * 0.62, base[2] + d[2] * largo * 0.86 * t]);
        const w = t < 0.1 ? lerp(0.55, 1, t / 0.1) : 1 - ((t - 0.1) / 0.9) ** 1.7;
        medios.push(0.5 * ancho * w);
        const g = gira * t;
        lados.push(unit(suma(por(s0, Math.cos(g)), por(ARRIBA, Math.sin(g)))));
    }
    cinta(e, eje, medios, lados, color, { lw: 0.7 });
}

// La milpa: caña con nudos, nueve hojas en dos filas opuestas (dísticas, como el maíz de verdad), la
// espiga dorada arriba y el elote envuelto en su totomoxtle con los pelos rojizos.
// v0 en jilote, v1 con dos elotes, v2 jechando: hojas de abajo ya secas.
const maiz = {
    halo: 0.35, ancho: 2.5, pie: 0.15, frames: 1, variantes: 3, fps: 0, sway: 0.055, // pie 0.15: las hojas de abajo que vienen hacia la cámara bajan del pie
    dibujar(e, f, v) {
        const r = mulberry32(31 + v * 17);
        const H = [1.72, 1.8, 1.66][v];
        const fi0 = 0.5 + v * 1.15;
        const tallo = mezcla(P.hojaClara, P.hoja, 0.35);
        monticulo(e, 0, 0, 0.14);
        for (let k = 0; k < 4; k += 1) { // raíces de sostén
            const q = hor(fi0 + k * 1.6 + 0.4);
            e.tubo([[q[0] * 0.02, 0.13, q[2] * 0.02], [q[0] * 0.09, 0.05, q[2] * 0.09], [q[0] * 0.12, 0, q[2] * 0.12]], 0.011, mezcla(tallo, P.madera, 0.35), { brillo: false, filo: false });
        }
        huso(e, [0, 0, 0], [0, H, 0], (s) => lerp(0.034, 0.017, s), tallo, { lw: 0.9 });
        const NH = 9;
        for (let k = 0; k < NH; k += 1) {
            const s = k / (NH - 1);
            const y = 0.2 + s * (H - 0.42);
            disco(e, [0, y, 0], ARRIBA, lerp(0.04, 0.024, s), oscuro(tallo, 0.15), { lw: 0.6 }); // nudo
            const dir = fi0 + (k % 2) * Math.PI + (r() - 0.5) * 0.5 + k * 0.07;
            let col = mezcla(P.hoja, P.hojaClara, r() * 0.35);
            if (v === 2 && k < 2) col = mezcla(P.hoja, P.hojaSeca, 0.7 - k * 0.2);
            hojaMaiz(e, [0, y, 0], dir, lerp(0.88, 0.5, s) * (0.92 + r() * 0.16), lerp(0.18, 0.11, s), col, {
                sube: lerp(1.3, 1.65, s), vence: lerp(1.5, 1.0, s), gira: (k % 2 ? 1 : -1) * (0.4 + r() * 0.5),
            });
        }
        // Espiga: el eje y sus ramitas que se abren y se vencen.
        const espiga = mezcla(P.hojaSeca, P.flor, 0.3); // paja clara: en la milpa se ve, pero no manda
        e.tubo([[0, H - 0.02, 0], [0.01, H + 0.38, 0]], 0.01, espiga, { brillo: false });
        for (let k = 0; k < 7; k += 1) {
            const q = hor(fi0 + k * 2.4 + r() * 0.3), y = H + 0.03 + k * 0.03, l = 0.24 - k * 0.02;
            e.tubo([[0, y, 0], [q[0] * l * 0.45, y + 0.1, q[2] * l * 0.45], [q[0] * l * 0.85, y + 0.06, q[2] * l * 0.85], [q[0] * l, y - 0.02, q[2] * l]], 0.008, espiga, { brillo: false, filo: k % 3 === 0 });
        }
        // Elote(s) en la axila: totomoxtle verde, la punta con su hojita y los pelos.
        const elotes = v === 1 ? [[0.86, 0], [0.62, 2.6]] : [[v === 0 ? 0.82 : 0.78, 0]];
        for (const [yy, giro] of elotes) {
            const y = H * yy * 0.62 + 0.15;
            const q = hor(fi0 + Math.PI / 2 + giro + (r() - 0.5) * 0.4);
            const a = [q[0] * 0.03, y, q[2] * 0.03], b = [q[0] * 0.2, y + 0.3, q[2] * 0.2];
            const toto = v === 2 ? mezcla(P.hoja, P.hojaSeca, 0.45) : mezcla(P.hoja, P.hojaClara, 0.3);
            huso(e, a, b, (s) => 0.072 * Math.sin(Math.PI * (0.12 + 0.88 * s)) ** 0.55, toto, { lw: 0.9, sesgo: 0.02 });
            hojaMaiz(e, por(suma(a, b), 0.5).map((x, i) => (i === 1 ? x + 0.08 : x)), fi0 + Math.PI / 2 + giro, 0.22, 0.05, toto, { sube: 2.2, vence: 1.6, gira: 0.3 }); // la hojita de la punta
            const pelo = mezcla(P.madera, calidosDelTema().rojo, 0.25); // los pelos del elote: café con un dejo rojizo
            for (let j = 0; j < 4; j += 1) {
                const w = hor(fi0 + j * 1.6);
                e.tubo([b, [b[0] + q[0] * 0.04 + w[0] * 0.03, b[1] + 0.05, b[2] + q[2] * 0.04 + w[2] * 0.03], [b[0] + q[0] * 0.08 + w[0] * 0.05, b[1] + 0.01, b[2] + q[2] * 0.08 + w[2] * 0.05]],
                    0.01, pelo, { brillo: false, filo: false, t: e.prof(...b) + 0.03 });
            }
        }
    },
};

/** Hoja de tres folíolos (frijol): el del centro adelante, los dos de los lados abiertos. */
function trifoliada(e, nodo, dir, sube, largo, color, rng) {
    const d = rumbo(dir, sube);
    const pe = suma(nodo, por(d, largo * 0.55));
    e.tubo([nodo, pe], 0.008, P.hojaOsc, { filo: false, brillo: false });
    for (const [da, k] of [[0, 1], [1.3, 0.82], [-1.3, 0.82]]) {
        const dd = unit([Math.cos(dir + da), -0.15 - rng() * 0.3, Math.sin(dir + da)]);
        const lado = unit(cruz(dd, ARRIBA));
        let U = unit(cruz(lado, dd));
        const giro = (rng() - 0.5) * 0.9;
        U = unit(suma(por(U, Math.cos(giro)), por(lado, Math.sin(giro))));
        foliolo(e, pe, dd, U, largo * k, largo * 0.72 * k, color, { cae: 0.2 });
    }
}

// Frijol de la milpa: v0 mata en flor, v1 mata cargada de vainas (unas ya secas), v2 de guía,
// enredado en su vara como cuando trepa por el maíz.
const frijol = {
    halo: 0.35, ancho: 1.6, pie: 0.1, frames: 1, variantes: 3, fps: 0, sway: 0.045,
    dibujar(e, f, v) {
        const r = mulberry32(53 + v * 29);
        const verde = (k) => (k % 3 === 0 ? P.hojaClara : k % 3 === 1 ? P.hoja : mezcla(P.hoja, P.hojaOsc, 0.4));
        const vaina = mezcla(P.hojaClara, P.hoja, 0.35), seca = mezcla(P.hojaSeca, P.madera, 0.25);
        monticulo(e, 0, 0, 0.12);
        const nodos = [];
        if (v < 2) {
            for (let k = 0; k < 4; k += 1) { // tallos que se abren desde el pie
                const a = k * 1.65 + v + r() * 0.4, sube = 1.05 - (k % 2) * 0.25, L = 0.36 + r() * 0.1;
                const d = rumbo(a, sube);
                const p1 = por(d, L * 0.5), p2 = suma(por(d, L), [0, 0.04, 0]);
                e.tubo([[0, 0.02, 0], p1, p2], 0.011, mezcla(P.hojaOsc, P.madera, 0.2), { brillo: false, filo: false });
                nodos.push([p1, a + 0.6], [p2, a - 0.3]);
            }
            nodos.push([[0, 0.4, 0], v * 2]);
        } else {
            e.cilindro(0.02, 0, 0, 0.018, 0.98, P.madera, { lados: 6 });
            const guia = Array.from({ length: 22 }, (_, i) => { const u = i / 21, ang = u * 15; return [0.02 + Math.cos(ang) * 0.042, 0.04 + u * 0.88, Math.sin(ang) * 0.042]; });
            e.tubo(guia, 0.01, P.hojaOsc, { brillo: false });
            for (let i = 3; i < 22; i += 3) nodos.push([guia[i], (i / 21) * 15]);
        }
        nodos.forEach(([nodo, dir], k) => trifoliada(e, nodo, dir, 0.3 + r() * 0.3, 0.15 + r() * 0.03, verde(k), r));
        // Vainas que cuelgan de los nudos y las flores blancas.
        const nV = v === 1 ? 7 : v === 2 ? 4 : 3;
        for (let k = 0; k < nV; k += 1) {
            const [nodo] = nodos[(k * 3 + 1) % nodos.length];
            const q = hor(k * 2.3 + v);
            const largo = 0.15 + r() * 0.04;
            const col = v === 1 && k % 3 === 2 ? seca : vaina;
            e.tubo([nodo, [nodo[0] + q[0] * 0.04, nodo[1] - 0.05, nodo[2] + q[2] * 0.04], [nodo[0] + q[0] * 0.07, nodo[1] - largo * 0.75, nodo[2] + q[2] * 0.07], [nodo[0] + q[0] * 0.05, nodo[1] - largo, nodo[2] + q[2] * 0.05]], 0.014, col, { brillo: false });
        }
        if (v !== 1) for (let k = 0; k < 2; k += 1) { const [nodo] = nodos[(k * 2 + 2) % nodos.length]; const q = hor(k * 2 + 1); e.esfera(nodo[0] + q[0] * 0.05, nodo[1] + 0.04, nodo[2] + q[2] * 0.05, 0.02, mezcla(P.flor, calidosDelTema().rojo, 0.12), { filo: 0.4, lw: 0.6 }); }
    },
};

/** Hoja de calabaza: palmeada de cinco lóbulos con la escotadura del peciolo y nervios claros. */
function hojaCalabaza(e, A, D, N, R, color) {
    const n0 = unit(N);
    const d0 = unit(resta(D, por(n0, pp(D, n0))));
    const s0 = cruz(n0, d0);
    const O = suma(A, por(d0, R * 0.12));
    const radio = (fi) => {
        const lob = 0.6 + 0.4 * Math.abs(Math.cos(2.5 * fi)) ** 0.7;
        const muesca = 1 - 0.75 * Math.exp(-((Math.PI - Math.abs(fi)) ** 2) / 0.07);
        return R * lob * muesca;
    };
    const pts = [];
    for (let i = 0; i < 30; i += 1) {
        const fi = -Math.PI + (i / 30) * TAU;
        const r = radio(fi);
        pts.push(suma(O, suma(por(d0, Math.cos(fi) * r), por(s0, Math.sin(fi) * r))));
    }
    const t = e.prof(...O);
    e.poly(pts, color, { lw: 0.85, t });
    const nervios = [0, 1.257, -1.257, 2.513, -2.513].map((fi) => { const r = radio(fi) * 0.86; return [e.p(...O), e.p(...suma(O, suma(por(d0, Math.cos(fi) * r), por(s0, Math.sin(fi) * r))))]; });
    const tono = css(claro(color, 0.42));
    e.cola(t + 0.001, () => {
        const c = e.ctx;
        c.strokeStyle = tono; c.lineWidth = Math.max(0.8, e.grosor * 0.7); c.lineCap = 'round';
        for (const [a, b] of nervios) { c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); }
    });
}

// Calabaza: guías por el suelo con sus zarcillos, hojas grandes paradas sobre peciolos, la flor de
// trompeta amarilla y la calabaza. v0 criolla verde rayada, v1 madura naranja, v2 en flor con una tierna.
const calabaza = {
    halo: 0.35, ancho: 2.2, pie: 0.3, frames: 1, variantes: 3, fps: 0, sway: 0.02, // pie 0.3: es rastrera, lo de enfrente baja del pie
    dibujar(e, f, v) {
        const r = mulberry32(77 + v * 13);
        const guiaCol = mezcla(P.hojaOsc, P.hoja, 0.3);
        const anclas = [[0, 0.03, 0]];
        for (let k = 0; k < 3; k += 1) {
            const a0 = k * 2.1 + v * 0.8;
            const pts = Array.from({ length: 7 }, (_, i) => { const ang = a0 + 0.45 * Math.sin(i * 0.7 + k), rr = i * 0.13; return [Math.cos(ang) * rr, 0.03, Math.sin(ang) * rr]; });
            e.tubo(pts, 0.017, guiaCol, { brillo: false });
            const fin = pts[6], q = hor(a0 + 1);
            e.tubo([fin, [fin[0] + q[0] * 0.05, 0.08, fin[2] + q[2] * 0.05], [fin[0] + q[0] * 0.08, 0.05, fin[2] + q[2] * 0.08], [fin[0] + q[0] * 0.06, 0.03, fin[2] + q[2] * 0.06]], 0.007, P.hojaClara, { brillo: false, filo: false }); // zarcillo
            anclas.push(pts[2], pts[4]);
        }
        anclas.forEach((an, k) => {
            const sale = k === 0 ? k * 1.3 + v : Math.atan2(an[2], an[0]) + (r() - 0.5) * 0.8;
            const h = 0.24 + r() * 0.18;
            const d = hor(sale);
            const tope = [an[0] + d[0] * 0.08, h, an[2] + d[2] * 0.08];
            e.tubo([an, [an[0] + d[0] * 0.02, h * 0.6, an[2] + d[2] * 0.02], tope], 0.012, P.hojaClara, { brillo: false, filo: false });
            // La lámina mira arriba y se ladea hacia cualquier lado (como en la mata): de lado se le ven caras, no solo cantos.
            const ladeo = hor(r() * TAU), cuanto = 0.3 + r() * 0.35;
            const N = unit([d[0] * 0.18 + ladeo[0] * cuanto, 1, d[2] * 0.18 + ladeo[2] * cuanto]);
            hojaCalabaza(e, tope, d, N, 0.27 + r() * 0.06, k % 3 === 1 ? oscuro(P.hoja, 0.12) : k % 3 === 2 ? mezcla(P.hoja, P.hojaClara, 0.3) : P.hoja);
        });
        // La flor de trompeta: cáliz verde y la corola amarilla abierta.
        const fl = v === 2 ? [0.2, 0, 0.32] : [0.42, 0, -0.18];
        e.tubo([[fl[0] - 0.08, 0.03, fl[2]], [fl[0], 0.1, fl[2]]], 0.012, P.hojaClara, { brillo: false, filo: false });
        e.cilindro(fl[0], 0.1, fl[2], 0.03, 0.27, calidosDelTema().oroVivo, { r1: 0.13, lados: 10 });
        for (let k = 0; k < 5; k += 1) { const q = hor(k * 1.2566 + 0.3); e.tubo([[fl[0] + q[0] * 0.1, 0.27, fl[2] + q[2] * 0.1], [fl[0] + q[0] * 0.16, 0.25, fl[2] + q[2] * 0.16]], 0.02, claro(calidosDelTema().oroVivo, 0.15), { brillo: false, t: e.prof(fl[0], 0.3, fl[2]) + 0.01 }); } // los pétalos que se abren
        const frutos = v === 0 ? [[-0.36, 0.38, 0.19, P.hoja, claro(P.hojaClara, 0.25)]]
            : v === 1 ? [[-0.34, 0.36, 0.22, calidosDelTema().naranja, null]]
                : [[-0.3, 0.42, 0.1, mezcla(P.hoja, P.hojaClara, 0.4), claro(P.hojaClara, 0.35)]];
        for (const [x, z, rr, col, rayas] of frutos) fruto(e, [x, rr * 0.8, z], rr, 0.8, col, { rayas, gajos: 10 });
    },
};

// Planta genérica (chile, tomate, hierbas; también el monte bajo de los árboles): v0 mata de chile
// con hojas ovadas, flores blancas y chiles colgando; v1 macollo de hojas angostas que se arquean.
const planta = {
    halo: 0.35, ancho: 1.5, pie: 0.2, frames: 1, variantes: 2, fps: 0, sway: 0.05, // pie 0.2: las hojas que vienen hacia la cámara
    dibujar(e, f, v) {
        const r = mulberry32(91 + v * 7);
        monticulo(e, 0, 0, 0.09);
        if (v === 0) {
            const tallo = mezcla(P.hojaOsc, P.madera, 0.15);
            e.tubo([[0, 0, 0], [0.01, 0.18, 0]], 0.012, tallo, { brillo: false });
            const puntas = [];
            for (let k = 0; k < 5; k += 1) { // ramas que se abren en copa
                const a = k * 1.2566 + 0.3 + (r() - 0.5) * 0.3;
                const p1 = suma([0.01, 0.18, 0], por(rumbo(a, 0.95), 0.16)), p2 = suma(p1, por(rumbo(a + 0.3, 0.7), 0.17));
                e.tubo([[0.01, 0.18, 0], p1, p2], 0.008, tallo, { brillo: false, filo: false });
                puntas.push([p1, a], [p2, a + 0.3]);
            }
            puntas.push([[0.01, 0.34, 0], 1.0], [[0.01, 0.42, 0.01], 4.0]);
            puntas.forEach(([p, a], k) => {
                for (let j = 0; j < 2; j += 1) {
                    const dir = a + (j ? 0.8 : -0.8) + (r() - 0.5) * 0.5;
                    const dd = unit([Math.cos(dir), 0.25 - r() * 0.55, Math.sin(dir)]);
                    const lado = unit(cruz(dd, ARRIBA));
                    foliolo(e, p, dd, unit(cruz(lado, dd)), 0.17 + r() * 0.05, 0.095, (k + j) % 3 ? P.hoja : P.hojaClara, { cae: 0.35 });
                }
            });
            for (let j = 0; j < 6; j += 1) { // chiles colgando: rojos los maduros, verdes los tiernos
                const [p] = puntas[(j * 3) % puntas.length];
                const q = hor(j * 2.1);
                const a = [p[0] - q[0] * 0.03, p[1] - 0.02, p[2] - q[2] * 0.03];
                huso(e, a, [a[0] + q[0] * 0.035, a[1] - 0.13, a[2] + q[2] * 0.035], (s) => 0.026 * (1 - s * 0.85), j % 3 ? calidosDelTema().rojo : mezcla(P.hoja, P.hojaClara, 0.3), { lw: 0.7, sesgo: 0.04 });
            }
            for (let j = 0; j < 2; j += 1) { const [p] = puntas[j * 5 + 1]; e.esfera(p[0], p[1] + 0.04, p[2], 0.022, P.flor, { filo: 0.4, lw: 0.6 }); }
        } else {
            for (let k = 0; k < 13; k += 1) {
                const dir = k * 2.4 + r() * 0.5, s = (k % 4) / 4;
                hojaMaiz(e, [0, 0.03, 0], dir, 0.55 + r() * 0.22, 0.08, k % 3 ? P.hoja : P.hojaClara, { sube: 1.9 - s * 0.6, vence: 1.6, gira: (r() - 0.5) * 1.2 });
            }
            const semilla = mezcla(P.hojaSeca, calidosDelTema().oroVivo, 0.2);
            for (let k = 0; k < 4; k += 1) { // varas con su espiguilla, como el zacate espigado
                const q = hor(k * 1.7 + 0.5), top = [q[0] * 0.14, 0.6 + (k % 2) * 0.1, q[2] * 0.14];
                e.tubo([[0, 0.03, 0], [q[0] * 0.05, 0.35, q[2] * 0.05], top], 0.008, P.hojaOsc, { brillo: false, filo: false });
                huso(e, top, [top[0] + q[0] * 0.05, top[1] + 0.13, top[2] + q[2] * 0.05], (s) => 0.024 * Math.sin(Math.PI * (0.1 + 0.9 * s)) ** 0.6, semilla, { lw: 0.7, sesgo: 0.02 });
            }
        }
    },
};

// ───────────────────────── Árboles de Yucatán ─────────────────────────
// arbolesIlustrados.js encuadra cada variante con su radio de copa y su alto (MEDIDAS):
// 0 ceiba [5.6, 9.5], 1 ramón [4.2, 9.2], 2 palma chit [3.1, 8.0], 3 naranjo [3.4, 7.5]. No cambiarlos.

/** Puntos repartidos parejo en una esfera (Fibonacci), solo los de y ≥ ymin. */
const fibonacci = (n, ymin = -1) => Array.from({ length: n }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
}).filter((q) => q[1] >= ymin);

const arbol = {
    halo: 0.6, ancho: 12, pie: 0.07, frames: 1, variantes: 4, fps: 0, sway: 0.016,
    dibujar(e, f, v) {
        const r = mulberry32(5 + v * 101);
        if (v === 0) { // ceiba (yaxché): fuste recto con contrafuertes, ramas en pisos y copa ancha y plana
            const cort = mezcla(P.corteza, P.hoja, 0.22);
            for (let k = 0; k < 5; k += 1) {
                const q = hor(k * 1.2566 + 0.3);
                e.poly([[q[0] * 0.3, 1.9, q[2] * 0.3], [q[0] * 1.2, 0, q[2] * 1.2], [q[0] * 0.25, 0, q[2] * 0.25]], cort, { lw: 0.9 });
            }
            huso(e, [0, 0, 0], [0, 6.6, 0], (s) => lerp(0.62, 0.4, s), cort);
            const copa = mezcla(P.hojaOsc, P.hoja, 0.5);
            for (let k = 0; k < 5; k += 1) {
                const q = hor(k * 1.2566 + 0.9), y = 5.7 + k * 0.18;
                huso(e, [0, y, 0], [q[0] * 3.3, y + 1.0 + (k % 2) * 0.4, q[2] * 3.3], (s) => lerp(0.24, 0.1, s), cort, { sesgo: -0.3 });
            }
            for (let k = 0; k < 9; k += 1) { const q = hor(k * 0.698 + r() * 0.3), rr = 4.1 + r() * 0.4; masa(e, [q[0] * rr, 7.2 + r() * 0.3, q[2] * rr], 1.35, copa, r, { ay: 0.5 }); }
            for (let k = 0; k < 6; k += 1) { const q = hor(k * 1.047 + 0.5), rr = 2.2 + r() * 0.4; masa(e, [q[0] * rr, 7.8 + r() * 0.2, q[2] * rr], 1.45, mezcla(copa, P.hoja, 0.3), r, { ay: 0.5 }); }
            masa(e, [0, 8.25, 0], 1.6, mezcla(copa, P.hojaClara, 0.25), r, { ay: 0.48 });
        } else if (v === 1) { // ramón (ox): tronco corto que se abre en tres y copa densa y redonda, verde oscuro
            const cort = P.corteza;
            huso(e, [0, 0, 0], [0, 3.1, 0], (s) => lerp(0.5, 0.36, s), cort);
            for (let k = 0; k < 3; k += 1) { const q = hor(k * 2.094 + 0.4); huso(e, [0, 2.8, 0], [q[0] * 1.5, 4.7, q[2] * 1.5], (s) => lerp(0.3, 0.14, s), cort, { sesgo: -0.5 }); }
            const copa = mezcla(P.hojaOsc, P.hoja, 0.3);
            masa(e, [0, 5.7, 0], 2.9, copa, r, { ay: 0.88, lobulos: 11, marcas: 1.2 });
            for (const q of fibonacci(16, -0.45)) masa(e, [q[0] * 2.9, 5.7 + q[1] * 2.3, q[2] * 2.9], 1.2 + r() * 0.15, mezcla(copa, P.hoja, 0.25 + q[1] * 0.25), r);
        } else if (v === 2) { // palma chit: fuste delgado y abanicos plegados (la del huano de los techos)
            const fuste = mezcla(P.corteza, P.madera, 0.3);
            const top = [0.32, 5.9, 0.1];
            huso(e, [0, 0, 0], top, (s) => lerp(0.17, 0.13, s), fuste);
            huso(e, [0.29, 5.55, 0.09], [0.33, 6.05, 0.1], (s) => lerp(0.15, 0.2, s), mezcla(P.madera, P.hojaSeca, 0.35), { sesgo: 0.05 }); // las bases de las hojas bajo la corona
            const hojas = [];
            for (let k = 0; k < 11; k += 1) {
                const piso = k < 3 ? 0 : k < 8 ? 1 : 2;
                const a = k * 2.399 + r() * 0.3;
                const sube = [1.05, 0.35, -0.45][piso] + (r() - 0.5) * 0.25;
                const largo = [1.1, 1.3, 1.0][piso];
                hojas.push([a, sube, largo, piso]);
            }
            for (const [a, sube, largo, piso] of hojas) {
                const d = rumbo(a, sube);
                const O = suma(top, por(d, largo));
                e.tubo([top, O], 0.035, mezcla(P.hojaOsc, P.madera, 0.3), { brillo: false });
                // El abanico mira hacia afuera y un poco arriba: desde fuera de la palma se le ve la cara.
                const N = unit(suma(por(hor(a), 0.75), [0, 0.65, 0]));
                const col = piso === 2 && a % 2 > 1.3 ? mezcla(P.hojaSeca, P.hoja, 0.3) : piso === 0 ? P.hojaClara : P.hoja;
                abanico(e, O, rumbo(a, sube - 0.35), N, 1.55, col, { abre: 2.5, pliegues: 7 });
            }
        } else { // naranjo: tronco corto, copa baja y redonda, y sus naranjas
            const cort = P.corteza;
            huso(e, [0, 0, 0], [0, 1.7, 0], (s) => lerp(0.27, 0.2, s), cort);
            for (let k = 0; k < 3; k += 1) { const q = hor(k * 2.094 + 1); huso(e, [0, 1.5, 0], [q[0] * 1.0, 3.1, q[2] * 1.0], (s) => lerp(0.17, 0.08, s), cort, { sesgo: -0.5 }); }
            const copa = mezcla(P.hojaOsc, P.hoja, 0.55);
            masa(e, [0, 4.3, 0], 2.4, copa, r, { ay: 0.9, lobulos: 10 });
            for (const q of fibonacci(13, -0.5)) masa(e, [q[0] * 2.3, 4.3 + q[1] * 2.1, q[2] * 2.3], 1.05 + r() * 0.12, mezcla(copa, P.hojaClara, 0.15 + q[1] * 0.2), r);
            for (const q of fibonacci(18, -0.6)) e.esfera(q[0] * 3.15, 4.3 + q[1] * 2.75, q[2] * 3.15, 0.21, calidosDelTema().naranja, { filo: 0.55, lw: 0.9 });
        }
    },
};

// Quien dibuja sin haber leído la paleta (arbolesIlustrados.js hornea los árboles sin pasar por
// pedirAtlas) encontraba P vacía y tronaba en mezcla(): se lee aquí, una vez, si hace falta.
const conPaleta = (pz) => ({ ...pz, dibujar(e, f, v) { if (!P.hoja) leerPaleta(); pz.dibujar(e, f, v); } });
export const PIEZAS = Object.fromEntries(Object.entries({ aspersor, bomba, controlador, maiz, frijol, calabaza, planta, arbol }).map(([k, pz]) => [k, conPaleta(pz)]));
export const TIPOS = Object.keys(PIEZAS);
