// utils/pngCrudo.js: decodificar PNG sin lienzo (Safari de iOS 26 y Brave
// devuelven ruido al leer un lienzo). Se codifica aquí una imagen con los
// cinco filtros de fila y los cuatro tipos de color que usan nuestras teselas,
// y se exige el mismo RGBA de vuelta.
//   node --import ./src/utils/__pruebas__/_vite_en_node.mjs src/utils/__pruebas__/png_crudo.check.mjs
import { deflateSync, crc32 } from 'node:zlib';
import { decodificarPng } from '../pngCrudo.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

const trozo = (nombre, datos) => {
    const n = Buffer.from(nombre, 'ascii');
    const largo = Buffer.alloc(4); largo.writeUInt32BE(datos.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([n, datos])) >>> 0);
    return Buffer.concat([largo, n, datos, crc]);
};
const paeth = (a, b, c) => { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };

function png(ancho, alto, tipo, bpp, px, extra = []) {
    const fila = ancho * bpp;
    const crudo = Buffer.alloc(alto * (fila + 1));
    for (let y = 0; y < alto; y++) {
        const f = y % 5;
        crudo[y * (fila + 1)] = f;
        for (let x = 0; x < fila; x++) {
            const v = px[y * fila + x];
            const a = x >= bpp ? px[y * fila + x - bpp] : 0;
            const u = y > 0 ? px[(y - 1) * fila + x] : 0;
            const c = x >= bpp && y > 0 ? px[(y - 1) * fila + x - bpp] : 0;
            const pred = [0, a, u, (a + u) >> 1, paeth(a, u, c)][f];
            crudo[y * (fila + 1) + 1 + x] = (v - pred) & 255;
        }
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(ancho, 0); ihdr.writeUInt32BE(alto, 4); ihdr[8] = 8; ihdr[9] = tipo;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), trozo('IHDR', ihdr), ...extra, trozo('IDAT', deflateSync(crudo)), trozo('IEND', Buffer.alloc(0))]);
}

let s = 7;
const azar = () => { s = (s * 16807) % 2147483647; return s % 256; };
const [W, H] = [9, 10];
for (const [tipo, bpp, nombre] of [[2, 3, 'RGB'], [6, 4, 'RGBA'], [0, 1, 'gris'], [3, 1, 'paleta']]) {
    const px = Array.from({ length: W * H * bpp }, () => (tipo === 3 ? azar() % 4 : azar()));
    const pal = Buffer.from([10, 20, 30, 40, 50, 60, 70, 80, 90, 200, 210, 220]);
    const extra = tipo === 3 ? [trozo('PLTE', pal), trozo('tRNS', Buffer.from([255, 128]))] : [];
    const img = await decodificarPng(png(W, H, tipo, bpp, px, extra));
    assert(img && img.width === W && img.height === H, `${nombre}: tamaño`);
    for (let i = 0; i < W * H; i++) {
        const esperado = tipo === 2 ? [px[i * 3], px[i * 3 + 1], px[i * 3 + 2], 255]
            : tipo === 6 ? px.slice(i * 4, i * 4 + 4)
            : tipo === 0 ? [px[i], px[i], px[i], 255]
            : [pal[px[i] * 3], pal[px[i] * 3 + 1], pal[px[i] * 3 + 2], [255, 128][px[i]] ?? 255];
        const real = Array.from(img.data.slice(i * 4, i * 4 + 4));
        assert(esperado.every((v, k) => v === real[k]), `${nombre}: píxel ${i} ${real} ≠ ${esperado}`);
    }
}
assert(await decodificarPng(new Uint8Array([1, 2, 3])) === null, 'lo que no es PNG devuelve null');
console.log('png_crudo.check.mjs: OK — RGB, RGBA, gris y paleta, con los cinco filtros');
