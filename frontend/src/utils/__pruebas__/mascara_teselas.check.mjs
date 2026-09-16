// Máscara de suelo construido leída en el worker desde los PMTiles
// (utils/mascaraTeselas.js), en vez de `querySourceFeatures` + rasterizado en
// el hilo principal (hasta 660 ms por remuestreo en Mérida). Con teselas
// REALES del centro de Mérida y del paso de Progreso.
import { readFileSync, existsSync } from 'node:fs';
import { PMTiles } from 'pmtiles';
import {
    rasterizarMascara, mascaraDesdeBytes, construidoEn, filtrarConstruido,
    LADO_MASCARA, ZOOM_MASCARA, metrosPorPixelMascara,
} from '../mascaraTeselas.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

// ── 1. Rasterizador puro ───────────────────────────────────────────────
{
    const L = 64;
    const m = rasterizarMascara({
        edificios: [[[{ x: 100, y: 100 }, { x: 400, y: 100 }, { x: 400, y: 400 }, { x: 100, y: 400 }]]],
        lineas: [{ anillos: [[{ x: 0, y: 3000 }, { x: 4096, y: 3000 }]], anchoM: 20 }],
    }, 4096, L, 5); // 5 m/px → calle de 20 m = 4 px de ancho
    const en = (px, py) => m[py * L + px];
    assert(en(3, 3) === 1 && en(6, 6) === 1, 'la caja del edificio está construida');
    assert(en(10, 10) === 0, 'fuera del edificio, libre');
    // Eje en la fila 46.875: 4 px de ancho cubren las filas 45..48.
    assert([45, 46, 47, 48].every((f) => en(30, f) === 1), 'la calle ocupa su ancho');
    assert(en(30, 43) === 0 && en(30, 50) === 0, 'y no más');
    // Edificio en el búfer izquierdo tocando la fila 0: no pinta nada.
    const b = rasterizarMascara({ edificios: [[[{ x: -80, y: -80 }, { x: -70, y: 30 }]]] }, 4096, L, 5);
    assert(b.every((v) => v === 0), 'un edificio del búfer no se derrama por la tesela');
}

// ── 2. Teselas reales ──────────────────────────────────────────────────
const D = new URL('../../../../backend/scripts/data/relieve/', import.meta.url).pathname;
if (!existsSync(`${D}31_edificios.pmtiles`)) {
    console.log('mascara_teselas: sin PMTiles locales, se omite la parte real');
} else {
    class Src { constructor(p) { this.b = readFileSync(p); this.k = p; } getKey() { return this.k; } async getBytes(o, l) { return { data: this.b.buffer.slice(this.b.byteOffset + o, this.b.byteOffset + o + l) }; } }
    const pm = Object.fromEntries(['edificios', 'calles', 'puentes3d'].map((c) => [c, new PMTiles(new Src(`${D}31_${c}.pmtiles`))]));
    const n = 2 ** ZOOM_MASCARA;
    const teselaDe = (lng, lat) => [Math.floor(((lng + 180) / 360) * n), Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * n)];
    const bytes = async (x, y) => Object.fromEntries(await Promise.all(Object.entries(pm).map(async ([c, p]) => [c, (await p.getZxy(ZOOM_MASCARA, x, y))?.data ?? null])));

    // Centro de Mérida: casi todo construido, y la máscara se hace en poco.
    {
        const [x, y] = teselaDe(-89.6237, 20.9674);
        const b = await bytes(x, y);
        const t0 = performance.now();
        const m = mascaraDesdeBytes(b, y);
        const ms = performance.now() - t0;
        const frac = m.reduce((a, v) => a + v, 0) / m.length;
        assert(m.length === LADO_MASCARA ** 2, 'lado de la máscara');
        // Medido con el dato: cajas de edificio 70 % del área, calles 18 %.
        assert(frac > 0.5 && frac < 0.95, `el centro de Mérida sale muy construido pero no entero (${(frac * 100).toFixed(0)} %)`);
        assert(ms < 400, `decodificar+rasterizar la tesela más densa en tiempo de worker (${ms.toFixed(0)} ms)`);
        assert(metrosPorPixelMascara(y) > 1.5 && metrosPorPixelMascara(y) < 3, 'resolución ~2 m/px');
    }
    // Paso superior de la salida a Progreso: el eje del puente cae construido,
    // y 200 m al lado, en monte, no.
    {
        const [lng, lat] = [-89.6602, 21.25835];
        const [x, y] = teselaDe(lng, lat);
        const m = mascaraDesdeBytes(await bytes(x, y), y);
        assert(construidoEn(m, x, y, lng, lat), 'sobre el puente = construido');
        assert(!construidoEn(m, x, y, lng + 0.002, lat + 0.002), 'en el monte de al lado = libre');
    }
}

// ── 3. Lejos (chunk < z15) no se filtra ni se lee nada ─────────────────
{
    const arboles = [{ lng: -89.62, lat: 20.96 }];
    const r = await filtrarConstruido(arboles, 14, 4000, 7000);
    assert(r.elegidos === arboles && !r.provisional, 'z14 pasa tal cual');
}
console.log('mascara_teselas OK');
