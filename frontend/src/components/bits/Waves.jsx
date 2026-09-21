/**
 * Líneas que ondulan de fondo, y que se apartan al pasar el dedo o el
 * cursor. Adaptado de React Bits (Waves), para los estados vacíos
 * (ListaVacia): un hueco que se mueve un poco se lee como "aquí todavía no
 * hay nada", no como "esto se rompió".
 *
 * Frente al original:
 *   · Escucha el puntero SOLO sobre su recuadro y en pasivo: el original
 *     colgaba `touchmove` con `passive: false` de `window`, lo que frena el
 *     desplazamiento de TODA la app en el teléfono.
 *   · Se para cuando no se ve (IntersectionObserver): una pestaña oculta de
 *     Ionic sigue montada y no tiene por qué seguir dibujando.
 *   · Con reducir movimiento o en gama baja, un solo dibujo quieto.
 *   · Color del token `--border-light` (sigue al tema), nítido en alta
 *     densidad, sin el `console.log` ni el punto negro del cursor.
 */
import { useEffect, useRef } from 'react';
import { animacionesActivas, colorDeToken } from '../../utils/movimiento';
import './bits.css';

// Ruido de Perlin 2D (el del original, compactado).
const P = [151,160,137,91,90,15,131,13,201,95,96,53,194,233,7,225,140,36,103,30,69,142,8,99,37,240,21,10,23,190,6,148,247,120,234,75,0,26,197,62,94,252,219,203,117,35,11,32,57,177,33,88,237,149,56,87,174,20,125,136,171,168,68,175,74,165,71,134,139,48,27,166,77,146,158,231,83,111,229,122,60,211,133,230,220,105,92,41,55,46,245,40,244,102,143,54,65,25,63,161,1,216,80,73,209,76,132,187,208,89,18,169,200,196,135,130,116,188,159,86,164,100,109,198,173,186,3,64,52,217,226,250,124,123,5,202,38,147,118,126,255,82,85,212,207,206,59,227,47,16,58,17,182,189,28,42,223,183,170,213,119,248,152,2,44,154,163,70,221,153,101,155,167,43,172,9,129,22,39,253,19,98,108,110,79,113,224,232,178,185,112,104,218,246,97,228,251,34,242,193,238,210,144,12,191,179,162,241,81,51,145,235,249,14,239,107,49,192,214,31,181,199,106,157,184,84,204,176,115,121,50,45,127,4,150,254,138,236,205,93,222,114,67,29,24,72,243,141,128,195,78,66,215,61,156,180];
const G = [[1,1],[-1,1],[1,-1],[-1,-1],[1,0],[-1,0],[1,0],[-1,0],[0,1],[0,-1],[0,1],[0,-1]];
const PERM = new Array(512);
const GRAD = new Array(512);
for (let i = 0; i < 256; i++) {
    PERM[i] = PERM[i + 256] = P[i];
    GRAD[i] = GRAD[i + 256] = G[P[i] % 12];
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => (1 - t) * a + t * b;
function perlin2(x, y) {
    let X = Math.floor(x), Y = Math.floor(y);
    x -= X; y -= Y; X &= 255; Y &= 255;
    const d = (g, a, b) => g[0] * a + g[1] * b;
    const n00 = d(GRAD[X + PERM[Y]], x, y);
    const n01 = d(GRAD[X + PERM[Y + 1]], x, y - 1);
    const n10 = d(GRAD[X + 1 + PERM[Y]], x - 1, y);
    const n11 = d(GRAD[X + 1 + PERM[Y + 1]], x - 1, y - 1);
    const u = fade(x);
    return lerp(lerp(n00, n10, u), lerp(n01, n11, u), fade(y));
}

const CFG = { vx: 0.0125, vy: 0.005, ax: 20, ay: 10, xGap: 12, yGap: 24, friccion: 0.925, tension: 0.005, maxCursor: 60 };

export default function Waves({ className = '' }) {
    const cajaRef = useRef(null);
    const lienzoRef = useRef(null);

    useEffect(() => {
        const caja = cajaRef.current;
        const lienzo = lienzoRef.current;
        const ctx = lienzo.getContext('2d');
        const animar = animacionesActivas();
        const desfase = Math.random() * 1000;
        const raton = { x: -1e4, y: 0, lx: 0, ly: 0, sx: -1e4, sy: 0, vs: 0, a: 0, puesto: false };
        let caja2 = { width: 0, height: 0, left: 0, top: 0 };
        let lineas = [];
        let raf = 0;
        let visible = false;
        let color = colorDeToken(caja, '--border-light', 'currentColor');

        const medir = () => {
            caja2 = caja.getBoundingClientRect();
            const dpr = window.devicePixelRatio || 1;
            lienzo.width = caja2.width * dpr;
            lienzo.height = caja2.height * dpr;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const { width, height } = caja2;
            const nx = Math.ceil((width + 200) / CFG.xGap);
            const ny = Math.ceil((height + 30) / CFG.yGap);
            const x0 = (width - CFG.xGap * nx) / 2;
            const y0 = (height - CFG.yGap * ny) / 2;
            lineas = [];
            for (let i = 0; i <= nx; i++) {
                const pts = [];
                for (let j = 0; j <= ny; j++) {
                    pts.push({ x: x0 + CFG.xGap * i, y: y0 + CFG.yGap * j, wx: 0, wy: 0, cx: 0, cy: 0, vx: 0, vy: 0 });
                }
                lineas.push(pts);
            }
        };

        const mover = (t) => {
            for (const pts of lineas) {
                for (const p of pts) {
                    const m = perlin2((p.x + (t + desfase) * CFG.vx) * 0.002, (p.y + (t + desfase) * CFG.vy) * 0.0015) * 12;
                    p.wx = Math.cos(m) * CFG.ax;
                    p.wy = Math.sin(m) * CFG.ay;
                    const dist = Math.hypot(p.x - raton.sx, p.y - raton.sy);
                    const l = Math.max(175, raton.vs);
                    if (dist < l) {
                        const f = Math.cos(dist * 0.001) * (1 - dist / l);
                        p.vx += Math.cos(raton.a) * f * l * raton.vs * 0.00065;
                        p.vy += Math.sin(raton.a) * f * l * raton.vs * 0.00065;
                    }
                    p.vx = (p.vx - p.cx * CFG.tension) * CFG.friccion;
                    p.vy = (p.vy - p.cy * CFG.tension) * CFG.friccion;
                    p.cx = Math.max(-CFG.maxCursor, Math.min(CFG.maxCursor, p.cx + p.vx * 2));
                    p.cy = Math.max(-CFG.maxCursor, Math.min(CFG.maxCursor, p.cy + p.vy * 2));
                }
            }
        };

        const dibujar = () => {
            ctx.clearRect(0, 0, caja2.width, caja2.height);
            ctx.beginPath();
            ctx.strokeStyle = color;
            ctx.lineWidth = 1;
            for (const pts of lineas) {
                pts.forEach((p, i) => {
                    const ultimo = i === pts.length - 1;
                    const x = p.x + p.wx + (ultimo || i === 0 ? 0 : p.cx);
                    const y = p.y + p.wy + (ultimo || i === 0 ? 0 : p.cy);
                    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
                });
            }
            ctx.stroke();
        };

        const tic = (t) => {
            raton.sx += (raton.x - raton.sx) * 0.1;
            raton.sy += (raton.y - raton.sy) * 0.1;
            const dx = raton.x - raton.lx, dy = raton.y - raton.ly;
            raton.vs = Math.min(100, raton.vs + (Math.hypot(dx, dy) - raton.vs) * 0.1);
            raton.lx = raton.x; raton.ly = raton.y;
            raton.a = Math.atan2(dy, dx);
            mover(t);
            dibujar();
            raf = visible ? requestAnimationFrame(tic) : 0;
        };

        const alMover = (e) => {
            raton.x = e.clientX - caja2.left;
            raton.y = e.clientY - caja2.top;
            if (!raton.puesto) {
                Object.assign(raton, { sx: raton.x, sy: raton.y, lx: raton.x, ly: raton.y, puesto: true });
            }
        };

        medir();
        mover(0);
        dibujar();
        if (!animar) {
            const ro = new ResizeObserver(() => { medir(); mover(0); dibujar(); });
            ro.observe(caja);
            return () => ro.disconnect();
        }

        const io = new IntersectionObserver(([e]) => {
            visible = e.isIntersecting;
            if (visible) {
                // Al volver a verse, el tema pudo cambiar y la caja moverse.
                color = colorDeToken(caja, '--border-light', 'currentColor');
                medir();
                if (!raf) raf = requestAnimationFrame(tic);
            }
        });
        io.observe(caja);
        const ro = new ResizeObserver(medir);
        ro.observe(caja);
        // El puntero sobre el PADRE (la fila del vacío), porque la capa de
        // ondas va debajo y no recibe eventos. Pasivo: nunca frena el scroll.
        const padre = caja.parentElement;
        padre.addEventListener('pointermove', alMover, { passive: true });
        return () => {
            cancelAnimationFrame(raf);
            io.disconnect();
            ro.disconnect();
            padre.removeEventListener('pointermove', alMover);
        };
    }, []);

    return (
        <div ref={cajaRef} className={`bits-ondas ${className}`} aria-hidden="true">
            <canvas ref={lienzoRef} />
        </div>
    );
}
