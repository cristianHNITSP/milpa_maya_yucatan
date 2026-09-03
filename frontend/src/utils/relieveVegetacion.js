// Relieve fusionado: terreno real + altura de dosel, sumados ANTES de
// codificar, para que MapLibre construya la malla 3D real ya con los bultos
// de vegetación integrados — no una capa aparte flotando encima (dos
// intentos previos con Three.js, descartados, ver historial de este
// archivo/MapView.jsx). Técnica GIS estándar: DTM (terreno desnudo) + CHM
// (altura de dosel) = DSM (superficie visible completa) — en Yucatán, donde
// casi toda la superficie es selva, la vegetación básicamente ES el
// terreno, así que fusionarla en el propio raster-dem es lo correcto.
//
// Sin generar ni servir ningún archivo nuevo: se fusiona AL VUELO en el
// navegador, tile por tile, a partir de los dos PMTiles que YA se sirven
// hoy (relieve real + dosel). No se exagera el promedio de la altura de
// dosel aquí — eso lo hace MapLibre por parejo con TERRAIN_EXAGGERATION
// (ver MapView.jsx) sobre el resultado completo: un solo número, un solo
// motor de exageración, sin riesgo de que la vegetación quede "enterrada"
// respecto al suelo.
//
// La FORMA de la copa (realce local, facetas, ruido) vive en
// utils/doselSuperficie.js, compartida con utils/dosel.js — que ilumina esa
// misma superficie para pintarla. Tienen que ser idénticas o la sombra no
// coincidiría con el relieve.
import maplibregl from 'maplibre-gl';
import { resolverTileElevacion } from './relieveHybrid';
import { superficieDoselCompartida } from './arbolesWorkerPool';
import { registrarSolicitud, registrarResuelto } from './progresoCarga';

// Misma fórmula que usa el terreno base (backend/scripts/inegi_cem.py,
// relieveHybrid.js) — el tile fusionado tiene que quedar codificado
// EXACTAMENTE igual que un tile de terreno normal, la fuente raster-dem no
// distingue de dónde salió cada uno.
const BASE = -10000;
const INTERVAL = 0.1;
function encodeMapbox(elevacion) {
    const valor = Math.round((elevacion - BASE) / INTERVAL);
    return [Math.floor(valor / 65536) % 256, Math.floor(valor / 256) % 256, valor % 256];
}
const decodeMapbox = (r, g, b) => BASE + (r * 65536 + g * 256 + b) * INTERVAL;

async function decodificarPng(buffer) {
    const bitmap = await createImageBitmap(new Blob([buffer]));
    const lienzo = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = lienzo.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
}

let registrado = false;

export function registrarProtocoloFusion() {
    if (registrado) return;
    registrado = true;
    maplibregl.addProtocol('relieve-veg', async (params) => {
        const m = params.url.match(/relieve-veg:\/\/(\d+)\/(\d+)\/(\d+)/);
        if (!m) throw new Error(`URL de relieve-veg inválida: ${params.url}`);
        const z = Number(m[1]), x = Number(m[2]), y = Number(m[3]);

        registrarSolicitud();
        let bytes = 0;
        try {
            // En paralelo: elevación real (mismo mecanismo online/offline que
            // ya usa el terreno híbrido) y superficie de copa — esta última
            // por la vía COMPARTIDA (utils/arbolesWorkerPool.js), la misma
            // que usan los árboles: si ambos piden la misma tesela, la
            // segunda pasada la sirve la caché del worker dueño de esa
            // tesela en vez de bajarla y procesarla otra vez.
            //
            // `.catch(() => null)` en el dosel, NO en el DEM: si falta la
            // copa, hay TERRENO DESNUDO que enseñar (el mismo bulto que ya
            // pinta el modo sin árboles) — pero si falta el DEM no hay nada
            // que fusionar, ahí sí tiene que fallar la tesela entera.
            //
            // Sin este `.catch`, un dosel caído (`31_dosel.pmtiles` con 404,
            // el caso real en producción) tumbaba el `Promise.all` COMPLETO
            // aunque el DEM sí hubiera llegado bien — y la excepción salía
            // sin atrapar del protocolo `relieve-veg://`. MapLibre no la
            // trataba como "sin tesela": el buffer de esa tesela quedaba en
            // el valor con el que arranca el decode (`BASE = -10000` en
            // decodeMapbox de 0,0,0), un abismo de -10000m pegado a teselas
            // vecinas con datos reales — el "pico" vertical reportado con
            // capturas. Reproducido en vivo: solo pasaba en modo Árboles 3D
            // (el único que pasa por esta fusión) y solo con el dosel caído.
            const [demBuf, sup] = await Promise.all([
                resolverTileElevacion(z, x, y),
                superficieDoselCompartida(z, x, y).catch(() => null),
            ]);
            if (!demBuf) return { data: null };

            const demImg = await decodificarPng(demBuf);
            const ancho = demImg.width, alto = demImg.height;
            const alturas = sup?.alturas;

            const out = new OffscreenCanvas(ancho, alto);
            const ctx = out.getContext('2d');
            const outImg = ctx.createImageData(ancho, alto);
            const dd = demImg.data, salida = outImg.data;
            for (let p = 0; p < ancho * alto; p++) {
                const i = p * 4;
                const elevacion = decodeMapbox(dd[i], dd[i + 1], dd[i + 2]);
                // Mismo z/x/y en ambos tiles = mismo punto geográfico exacto
                // (esquema de tiles XYZ compartido) — no hace falta alinear
                // píxeles, a diferencia de fusionar los GeoTIFF crudos.
                const [r, g, b] = encodeMapbox(elevacion + (alturas ? alturas[p] : 0));
                salida[i] = r; salida[i + 1] = g; salida[i + 2] = b; salida[i + 3] = 255;
            }
            ctx.putImageData(outImg, 0, 0);
            const data = await (await out.convertToBlob({ type: 'image/png' })).arrayBuffer();
            bytes = data.byteLength;
            return { data };
        } finally {
            registrarResuelto(bytes);
        }
    });
}

export const RELIEVE_VEG_TILES = ['relieve-veg://{z}/{x}/{y}'];
