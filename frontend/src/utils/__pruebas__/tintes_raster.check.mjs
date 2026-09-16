// El pintado de dosel y uso de suelo se movió del protocolo (hilo principal) al
// worker (utils/tintesRaster.js). Tiene que salir IGUAL que antes, byte a byte:
// la referencia de abajo es el bucle original (dilatación con ventana cuadrada)
// copiado tal cual.
import { tintarDosel, tintarUsoSuelo, terrariumAMapbox, PALETAS_DOSEL, ALPHA_TOPE, opacidadPorAltura, CLASES_USO_SUELO, ALPHA_USO_SUELO } from '../tintesRaster.js';
import { metrosPorPixel } from '../doselSuperficie.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

const LUZ = (() => { const v = [-0.55, -0.55, 0.63]; const n = Math.hypot(...v); return v.map((c) => c / n); })();
function referencia({ alturas, ancho, alto }, estilo, z, y) {
    const R = 2; const mpp = metrosPorPixel(z, y, ancho);
    const d = new Uint8ClampedArray(ancho * alto * 4);
    for (let py = 0; py < alto; py++) for (let px = 0; px < ancho; px++) {
        let h = 0;
        for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
            const yy = py + dy; const xx = px + dx;
            if (yy < 0 || yy >= alto || xx < 0 || xx >= ancho) continue;
            h = Math.max(h, alturas[yy * ancho + xx]);
        }
        const p = py * ancho + px; const a = opacidadPorAltura(h, ALPHA_TOPE[estilo]);
        if (a === 0) continue;
        const xI = px > 0 ? p - 1 : p; const xD = px < ancho - 1 ? p + 1 : p;
        const yA = py > 0 ? p - ancho : p; const yB = py < alto - 1 ? p + ancho : p;
        const dzdx = (alturas[xD] - alturas[xI]) / (2 * mpp); const dzdy = (alturas[yB] - alturas[yA]) / (2 * mpp);
        const lambert = (-dzdx * LUZ[0] - dzdy * LUZ[1] + LUZ[2]) / Math.hypot(dzdx, dzdy, 1);
        const f = Math.max(0.5, Math.min(1.45, 0.5 + 0.9 * lambert));
        const [r, g, b] = PALETAS_DOSEL[estilo](h); const i = p * 4;
        d[i] = Math.min(255, r * f); d[i + 1] = Math.min(255, g * f); d[i + 2] = Math.min(255, b * f); d[i + 3] = a;
    }
    return d;
}

let s = 7; const azar = () => ((s = (s * 16807) % 2147483647) / 2147483647);
const ancho = 64; const alto = 48;
const alturas = new Float32Array(ancho * alto).map(() => (azar() < 0.3 ? 0 : azar() * 30));
for (const estilo of ['natural', 'clasico']) {
    const a = tintarDosel({ alturas, ancho, alto }, estilo, 13, 3527);
    const b = referencia({ alturas, ancho, alto }, estilo, 13, 3527);
    assert(a.length === b.length && a.every((v, i) => v === b[i]), `tinte de dosel ${estilo} idéntico al bucle original`);
}

// Uso de suelo: el código de clase en la codificación de doselSuperficie (base −65792, paso 1).
const rgba = (v) => { const n = v + 65792; return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255]; };
const px = new Uint8ClampedArray([...rgba(30), ...rgba(10), ...rgba(50), 0, 0, 0, 0]);
const tenidos = tintarUsoSuelo(px);
assert(tenidos === 1, 'solo el pastizal se tiñe');
assert(px[3] === ALPHA_USO_SUELO && px[0] === CLASES_USO_SUELO[30].color[0], 'pastizal con su color y alfa');
assert(px[7] === 0 && px[11] === 0 && px[15] === 0, 'arbolado, construido y sin dato quedan transparentes');
// Terrarium → mapbox: la misma elevación leída con cada fórmula.
{
    const terr = (h) => { const v = h + 32768; return [Math.floor(v / 256), Math.floor(v) % 256, Math.round((v - Math.floor(v)) * 256)]; };
    const mapbox = (r, g, b) => -10000 + (r * 65536 + g * 256 + b) * 0.1;
    for (const h of [0, 12.5, -3.25, 210.75]) {
        const d = new Uint8ClampedArray([...terr(h), 7]);
        terrariumAMapbox(d);
        assert(Math.abs(mapbox(d[0], d[1], d[2]) - h) < 0.051, `Terrarium ${h} m → mapbox ${mapbox(d[0], d[1], d[2]).toFixed(2)} m`);
        assert(d[3] === 255, 'alfa opaco');
    }
    // Y el nivel del mar plano que usa relieveHybrid.js cuando no hay tesela.
    assert(mapbox(1, 134, 160) === 0, 'PLANO_NIVEL_MAR = 0 m');
}
console.log('tintes_raster OK');
