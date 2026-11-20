// Un mini renderizador de dibujo en canvas 2D con la perspectiva del PDF
// (backend/app/reportes/escenas.py, clase Vista): luz por caras, tintes
// opacos, filo de tinta, jerarquía de grosor. Las piezas se describen en
// METROS (x derecha, y arriba, z hacia la cámara en az=0) y se proyectan para
// cada AZIMUT y una ELEVACIÓN (32° si no se pide otra: la del mapa), así que al
// rodear la pieza el dibujo cambia de verdad (perspectiva), no es un solo dibujo
// girado. Con `elev` se ve de lado (0), en 3/4 o desde arriba en planta (π/2):
// ver vistas.js.
//
// Algoritmo del pintor: cada primitiva se encola con su profundidad y se dibuja
// de lo lejano a lo cercano al hacer flush().
import { P, claro, oscuro, css, mezcla } from './colores.js';

export const ELEVACION = (32 * Math.PI) / 180;
// Luz de arriba a la izquierda (fija en el MUNDO: al girar, las caras cambian de tono).
const LUZ = (() => { const v = [-0.55, 0.75, 0.35]; const n = Math.hypot(...v); return v.map((x) => x / n); })();
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Tono de una cara según su normal: arriba +0.35 claro, costado derecho -0.22 oscuro. */
export function sombreado(color, n) {
    const s = clamp((dot(n, LUZ) - 0.25) / 0.5, -1, 1);
    return s > 0 ? claro(color, s * 0.35) : oscuro(color, -s * 0.22);
}

/** Aleatorio determinista (semilla fija: el mismo dibujo en cada arranque). */
export function mulberry32(a) {
    return () => {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export class Escena {
    /**
     * ctx: objetos; ctxSuelo: sombras y charcos (debajo del halo). cx,cy: pie de la pieza en px.
     * elev: elevación de la cámara en RADIANES (como ELEVACION); 0 = de lado, π/2 = desde arriba.
     */
    constructor(ctx, ctxSuelo, { az, px, cx, cy, lado, ky = 1, elev = ELEVACION }) {
        this.ctx = ctx; this.suelo = ctxSuelo;
        this.fi = (az * Math.PI) / 4; // la cámara mira desde +z girada fi hacia +x
        this.sf = Math.sin(this.fi); this.cf = Math.cos(this.fi);
        this.px = px; this.cx = cx; this.cy = cy; this.lado = lado;
        this.ky = ky; // estiramiento vertical (solo los árboles de los impostores, que se ajustan a un cuadro de altura propia)
        this.elev = elev;
        this.senE = Math.sin(elev); this.cosE = Math.cos(elev);
        // Peso de la altura en el orden del pintor: de lado no cuenta (lo alto de un tallo no tapa a la
        // hoja de enfrente), desde arriba manda (la copa tapa al tronco). sen³ deja el 3/4 casi como de lado.
        this.kY = this.senE ** 3;
        this.V = [this.sf * this.cosE, this.senE, this.cf * this.cosE]; // hacia la cámara
        this.items = [];
        this.grosor = Math.max(1, lado / 84); // jerarquía: filo fino, contornos 1×, siluetas 1.6×
    }

    /** Metros del mundo → píxeles del lienzo + cercanía a la cámara (prof). */
    p(x, y, z) {
        const sx = x * this.cf - z * this.sf;
        const t = x * this.sf + z * this.cf;
        return [this.cx + sx * this.px, this.cy - (y * this.cosE - t * this.senE) * this.px * this.ky, t * this.cosE + y * this.kY];
    }
    /** Cercanía a la cámara de un punto (la clave del pintor): mayor = se dibuja después. */
    prof(x, y, z) { return (x * this.sf + z * this.cf) * this.cosE + y * this.kY; }
    ve(n) { return dot(n, this.V) > 0.0001; }
    cola(t, f) { this.items.push({ t, f }); }
    flush() {
        this.items.sort((a, b) => a.t - b.t);
        for (const it of this.items) it.f();
        this.items.length = 0;
    }
    filo(color, t = 0.62) { return css(oscuro(color, t)); }

    // ── suelo (va debajo del halo) ──
    elipseSuelo(x, z, r, color, alfa) {
        const [X, Y] = this.p(x, 0, z);
        const c = this.suelo;
        c.fillStyle = css(color, alfa);
        c.beginPath();
        c.ellipse(X, Y, r * this.px, Math.max(0.01, r * this.px * this.senE * this.ky), 0, 0, Math.PI * 2);
        c.fill();
    }
    sombra(x, z, r, alfa = 0.3) {
        // Sombra de contacto: la pieza queda «sembrada», no flotando (luz arriba-izquierda → sombra a la derecha).
        this.elipseSuelo(x + r * 0.28, z - r * 0.1, r, P.tinta, alfa);
    }
    anilloSuelo(x, z, r, color, alfa, lw) {
        const [X, Y] = this.p(x, 0, z);
        const c = this.suelo;
        c.strokeStyle = css(color, alfa); c.lineWidth = lw;
        c.beginPath(); c.ellipse(X, Y, r * this.px, Math.max(0.01, r * this.px * this.senE * this.ky), 0, 0, Math.PI * 2); c.stroke();
    }

    // ── primitivas con volumen ──
    poly(pts3, color, { n, filo = true, lw = 1, t, relleno } = {}) {
        const q = pts3.map((v) => this.p(v[0], v[1], v[2]));
        let nn = n;
        if (!nn) { // normal por producto vectorial, de dos caras (la que mira a la cámara)
            const a = pts3[0], b = pts3[1], c = pts3[Math.floor(pts3.length / 2)];
            const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
            nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
            const m = Math.hypot(...nn) || 1; nn = nn.map((x) => x / m);
            if (dot(nn, this.V) < 0) nn = nn.map((x) => -x);
        }
        const tt = t ?? q.reduce((s, v) => s + v[2], 0) / q.length;
        const col = relleno ?? sombreado(color, nn);
        this.cola(tt, () => {
            const c = this.ctx;
            c.beginPath(); c.moveTo(q[0][0], q[0][1]);
            for (let i = 1; i < q.length; i += 1) c.lineTo(q[i][0], q[i][1]);
            c.closePath();
            c.fillStyle = css(col); c.fill();
            if (filo) { c.strokeStyle = this.filo(color); c.lineWidth = lw * this.grosor; c.lineJoin = 'round'; c.stroke(); }
        });
    }

    caja(x0, y0, z0, x1, y1, z1, color, opts = {}) {
        const X = [x0, x1], Y = [y0, y1], Z = [z0, z1];
        const k = (i, j, l) => [X[i], Y[j], Z[l]];
        const caras = [
            [[0, 0, 1], [k(0, 0, 1), k(1, 0, 1), k(1, 1, 1), k(0, 1, 1)]],
            [[0, 0, -1], [k(1, 0, 0), k(0, 0, 0), k(0, 1, 0), k(1, 1, 0)]],
            [[1, 0, 0], [k(1, 0, 1), k(1, 0, 0), k(1, 1, 0), k(1, 1, 1)]],
            [[-1, 0, 0], [k(0, 0, 0), k(0, 0, 1), k(0, 1, 1), k(0, 1, 0)]],
            [[0, 1, 0], [k(0, 1, 1), k(1, 1, 1), k(1, 1, 0), k(0, 1, 0)]],
        ];
        const cen = this.prof((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
        for (const [n, pts] of caras) if (this.ve(n)) this.poly(pts, color, { n, t: cen + (opts.sesgo || 0), ...opts });
    }

    /** Cilindro/tronco de cono vertical. r0 abajo, r1 arriba. */
    cilindro(cx, y0, cz, r0, y1, color, { r1 = r0, lados = 14, tapa = true, lw = 1, sesgo = 0 } = {}) {
        const t0 = this.prof(cx, (y0 + y1) / 2, cz) + sesgo;
        const tiras = [];
        for (let i = 0; i < lados; i += 1) {
            const a0 = (i / lados) * Math.PI * 2, a1 = ((i + 1) / lados) * Math.PI * 2, am = (a0 + a1) / 2;
            const n = [Math.cos(am), 0, Math.sin(am)];
            if (!this.ve(n)) continue;
            tiras.push({
                n, a0, a1,
                q: [this.p(cx + Math.cos(a0) * r0, y0, cz + Math.sin(a0) * r0), this.p(cx + Math.cos(a1) * r0, y0, cz + Math.sin(a1) * r0),
                    this.p(cx + Math.cos(a1) * r1, y1, cz + Math.sin(a1) * r1), this.p(cx + Math.cos(a0) * r1, y1, cz + Math.sin(a0) * r1)],
            });
        }
        const anillo = tapa ? Array.from({ length: lados }, (_, i) => { const a = (i / lados) * Math.PI * 2; return this.p(cx + Math.cos(a) * r1, y1, cz + Math.sin(a) * r1); }) : null;
        this.cola(t0, () => {
            const c = this.ctx;
            c.lineJoin = 'round';
            for (const s of tiras) {
                c.beginPath(); c.moveTo(s.q[0][0], s.q[0][1]);
                for (let i = 1; i < 4; i += 1) c.lineTo(s.q[i][0], s.q[i][1]);
                c.closePath();
                const col = css(sombreado(color, s.n));
                c.fillStyle = col; c.strokeStyle = col; c.lineWidth = 0.7; c.fill(); c.stroke();
            }
            if (tiras.length) { // filo: los dos cantos de la silueta y el arco de abajo
                c.strokeStyle = this.filo(color); c.lineWidth = lw * this.grosor;
                const a = tiras[0], b = tiras[tiras.length - 1];
                c.beginPath(); c.moveTo(a.q[3][0], a.q[3][1]); c.lineTo(a.q[0][0], a.q[0][1]);
                for (const s of tiras) c.lineTo(s.q[1][0], s.q[1][1]);
                c.lineTo(b.q[2][0], b.q[2][1]); c.stroke();
            }
            if (anillo) {
                c.beginPath(); c.moveTo(anillo[0][0], anillo[0][1]);
                for (let i = 1; i < anillo.length; i += 1) c.lineTo(anillo[i][0], anillo[i][1]);
                c.closePath();
                c.fillStyle = css(sombreado(color, [0, 1, 0])); c.fill();
                c.strokeStyle = this.filo(color); c.lineWidth = lw * this.grosor; c.stroke();
            }
        });
    }

    /** Esfera de 3 tonos (sin degradados: tintes opacos) con filo. */
    esfera(x, y, z, r, color, { filo = 0.55, lw = 1, rayas = 0, rng } = {}) {
        const [X, Y, t] = this.p(x, y, z);
        const R = r * this.px;
        this.cola(t, () => {
            const c = this.ctx;
            c.save();
            c.beginPath(); c.arc(X, Y, R, 0, Math.PI * 2); c.clip();
            c.fillStyle = css(oscuro(color, 0.2)); c.fillRect(X - R, Y - R, 2 * R, 2 * R);
            c.fillStyle = css(color);
            c.beginPath(); c.arc(X - R * 0.14, Y - R * 0.16, R * 0.9, 0, Math.PI * 2); c.fill();
            c.fillStyle = css(claro(color, 0.3));
            c.beginPath(); c.arc(X - R * 0.32, Y - R * 0.36, R * 0.52, 0, Math.PI * 2); c.fill();
            if (rayas && rng) { // motas de follaje con semilla fija
                for (let i = 0; i < rayas; i += 1) {
                    const a = rng() * 6.283, d = Math.sqrt(rng()) * R * 0.9;
                    const tono = rng() < 0.5 ? claro(color, 0.38) : oscuro(color, 0.3);
                    c.fillStyle = css(tono, 0.75);
                    c.beginPath(); c.ellipse(X + Math.cos(a) * d, Y + Math.sin(a) * d, R * 0.1, R * 0.05, rng() * 3, 0, 6.283); c.fill();
                }
            }
            c.restore();
            if (filo) { c.strokeStyle = this.filo(color, filo); c.lineWidth = lw * this.grosor; c.beginPath(); c.arc(X, Y, R, 0, Math.PI * 2); c.stroke(); }
        });
    }

    /** Polilínea gruesa con filo + brillo (el `tubo` del PDF). r en metros. */
    tubo(pts3, r, color, { t, filo = true, punta = 'round', brillo = true } = {}) {
        const q = pts3.map((v) => this.p(v[0], v[1], v[2]));
        const tt = t ?? q.reduce((s, v) => s + v[2], 0) / q.length;
        const w = Math.max(1, 2 * r * this.px);
        this.cola(tt, () => {
            const c = this.ctx;
            c.lineCap = punta; c.lineJoin = 'round';
            const traza = (dx = 0, dy = 0) => { c.beginPath(); c.moveTo(q[0][0] + dx, q[0][1] + dy); for (let i = 1; i < q.length; i += 1) c.lineTo(q[i][0] + dx, q[i][1] + dy); c.stroke(); };
            if (filo) { c.strokeStyle = this.filo(color); c.lineWidth = w + 1.3 * this.grosor; traza(); }
            c.strokeStyle = css(color); c.lineWidth = w; traza();
            if (brillo && w > 2.4) { c.strokeStyle = css(claro(color, 0.55)); c.lineWidth = w * 0.28; traza(-w * 0.12, -w * 0.2); }
        });
    }

    gota(x, y, z, r, color, alfa = 1) {
        const [X, Y, t] = this.p(x, y, z);
        const R = Math.max(0.9, r * this.px);
        this.cola(t + 0.5, () => {
            const c = this.ctx;
            c.fillStyle = css(color, alfa); c.beginPath(); c.arc(X, Y, R, 0, 6.283); c.fill();
            c.strokeStyle = css(oscuro(color, 0.45), alfa); c.lineWidth = 0.6 * this.grosor; c.stroke();
            if (R > 1.7) { c.fillStyle = css(claro(color, 0.7), alfa); c.beginPath(); c.arc(X - R * 0.3, Y - R * 0.3, R * 0.32, 0, 6.283); c.fill(); }
        });
    }

    /** Puntos de energía (dorado punteado). */
    puntos(pts3, r, color, cada, t) {
        const out = [];
        for (let i = 0; i + 1 < pts3.length; i += 1) {
            const a = pts3[i], b = pts3[i + 1];
            const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
            const n = Math.max(1, Math.round(L / cada));
            for (let k = 0; k < n; k += 1) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, a[2] + (b[2] - a[2]) * k / n]);
        }
        for (const v of out) {
            const [X, Y, tt] = this.p(...v);
            this.cola(t ?? tt, () => {
                const c = this.ctx;
                c.fillStyle = css(color); c.beginPath(); c.arc(X, Y, Math.max(1, r * this.px), 0, 6.283); c.fill();
            });
        }
    }
}

/** Punto de una curva de Bézier cuadrática. */
export const bez = (a, b, c, u) => [0, 1, 2].map((i) => (1 - u) * (1 - u) * a[i] + 2 * (1 - u) * u * b[i] + u * u * c[i]);
export { mezcla };
