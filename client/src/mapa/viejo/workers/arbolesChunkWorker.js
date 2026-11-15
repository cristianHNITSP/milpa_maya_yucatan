// Construcción de un chunk de árboles, EN UN WORKER — la mitad cara de
// utils/arbolesDatos.js:construirChunk (fetch+decode de la foto satelital,
// procesado de la superficie de dosel — ver doselSuperficie.js — y el bucle
// de candidatos, que recorre cada pixel del tile).
//
// Todo esto es CPU pura sin ningún vínculo con `map`/DOM real, aparte de
// `createImageBitmap`/`OffscreenCanvas`, que EXISTEN igual dentro de un
// Worker (no son "APIs del navegador visible", son APIs del hilo). Antes
// corría entero en el hilo principal, y con varios chunks compitiendo a la
// vez (hasta maxChunksPara(), 32 en escritorio) bloqueaba la interacción —
// medido hasta 1s+ de bucle de candidatos por chunk, multiplicado por varios
// chunks en una ráfaga de zoom — reportado como "tarda en cargar o cambiar
// de estado". Aquí corre en paralelo al hilo principal sin robarle un solo
// frame de render/interacción.
//
// Lo que se QUEDA en el hilo principal (arbolesDatos.js) y NO se movió aquí:
// la sonda de terreno y la consulta de elevación por árbol — las dos
// necesitan `map.queryTerrainElevation`, atado a la instancia de MapLibre,
// que no se puede mandar a un worker.
//
// Tipos de mensaje (ver `self.onmessage` al final):
//
//   · `tipo: 'candidatos'` — los árboles de un chunk: dosel crudo, uso de
//     suelo, muestreo y máscara de suelo construido, todo leído aquí.
//   · `tipo: 'tinteDosel'` / `'tinteUsoSuelo'` — las teselas ya PINTADAS de
//     las capas ráster de vegetación (utils/dosel.js, utils/usoSuelo.js), como
//     ImageBitmap transferido. El pool manda el dosel de una tesela SIEMPRE al
//     mismo worker, así su caché de `superficieDosel` se reusa entre tintes.
//     `tipo: 'cancelar'` descarta un tinte que MapLibre ya no quiere.
//   · `tipo: 'tinteCobertura'` — la cobertura global de fuera del estado,
//     bajada, teñida y recortada contra el dato propio (utils/coberturaGlobal.js).
//   · `tipo: 'terrarium'` — tesela de relieve de respaldo convertida a la
//     codificación mapbox, como píxeles (utils/relieveHybrid.js).
import { superficieDosel, usarDoselLocal, alturasDoselCrudas, memoriaDosel, FALLO_TEMPORAL } from '../utils/doselSuperficie';
import { muestrearChunk } from '../utils/arbolesMuestreo';
import { clasesUsoSuelo, usarUsoSueloLocal, esClaveUsoSuelo, memoriaUsoSuelo } from '../utils/usoSueloClases';
import { tintarDosel, tintarUsoSuelo, tintarCoberturaGlobal, terrariumAMapbox } from '../utils/tintesRaster';
import { pixelesDeImagen, bitmapDePixeles } from '../utils/pixelesImagen';
import { filtrarConstruido, usarVectorLocal, esClaveVectorMascara, memoriaMascara } from '../utils/mascaraTeselas';
import { configurarPerf, observarRed, perfEvento, exportarAcumulado } from '../utils/perfLog';

// ── La instrumentación, apagada salvo que se pida ───────────────────────────
// Un worker no ve `localStorage`, así que no puede leer la bandera por su
// cuenta como hace utils/perfLog.js en el hilo principal: se la manda el pool
// en un mensaje al crearlo (utils/arbolesWorkerPool.js).
//   · nivel 2: además, una traza por chunk en la consola del worker.
//   · nivel ≥ 1: lo que este worker lee (red, disco), cuánto tarda cada
//     trabajo y cuánto retienen sus cachés viaja al hilo principal cada 5 s
//     (`perfResumen`), que lo imprime en su resumen como `w·…`.
let PERF_DETALLE = false;
const perf = (...partes) => {
    if (PERF_DETALLE) console.log(...partes);
};
let latidoPerf = 0;
function activarPerf(nivel) {
    configurarPerf(nivel);
    PERF_DETALLE = nivel >= 2;
    clearInterval(latidoPerf);
    if (nivel < 1) return;
    observarRed();
    latidoPerf = setInterval(() => {
        self.postMessage({
            tipo: 'perfResumen',
            datos: exportarAcumulado(),
            memoria: `${memoriaDosel()}, ${memoriaUsoSuelo()}, ${memoriaMascara()}`,
        });
    }, 5000);
}


// ── La foto de satélite ya no se descarga ───────────────────────────────
//
// Aquí vivía `imagenTile`: una tesela PNG de Esri por chunk, con su fetch, su
// `createImageBitmap`, su canvas y su `getImageData`. Servía para dos filtros:
// "¿este píxel es verde?" (`verdor`, un pseudo-NDVI sobre RGB sin infrarrojo)
// y "¿es verde OSCURO y no pastizal?" (umbral de brillo adaptativo).
//
// Las dos preguntas las contesta mejor el DOSEL, que es lo que ya se descarga:
// el Global Canopy Height Map de ETH Zurich (Lang et al. 2022, 10 m, derivado
// de Sentinel-2 + GEDI). Un pastizal mide 0 m, un camino mide 0 m, un cultivo
// mide 0 m — y `ALTURA_MINIMA` ya los descarta. `verdor` sobre RGB, en cambio,
// lo engañan las sombras, los techos verdosos y el asfalto mojado.
//
// Y lo construido lo cubre la máscara de calles, edificios y puentes
// (utils/mascaraTeselas.js), que es vectorial y exacta, no una corazonada
// sobre el color de un píxel.
//
// El coste que se quita es la mitad de la red por chunk: esas teselas de Esri
// solo se ven cuando el usuario elige vista satélite, así que en cualquier
// otra base se estaba bajando una pirámide de imágenes ENTERA que nunca
// aparece en pantalla. Medido en el log del usuario, `ms trabajo 16680` para
// 16 chunks, dominado por `fetch(dosel+img)`.
//
// Si algún día hiciera falta distinguir tipos de cubierta (pastizal contra
// selva, por ejemplo), el reemplazo correcto NO es volver a la foto: es
// `31_usosuelo.pmtiles` (ESA WorldCover 10 m), que ya está generado en el
// backend y es una clasificación de verdad, no un color.

/**
 * Candidatos de árbol para un chunk (sin `suelo`: eso lo añade el hilo
 * principal, que sí tiene `map.queryTerrainElevation`). Devuelve siempre un
 * array — [] si el chunk está fuera de la cobertura del dosel (`sup` nulo),
 * que es definitivo igual que antes.
 *
 * `sup` YA viene resuelto (ver el comentario grande al principio del
 * archivo), así que esta función NO hace ninguna petición de red: solo el
 * bucle de candidatos sobre el raster que le llega.
 */
async function construirCandidatos(z, x, y, cupo, cupoBaja, supDado) {
    // Todo el muestreo vive en utils/arbolesMuestreo.js, puro y probado
    // directamente (__pruebas__/muestreo_selva.check.mjs). Aquí solo se mide.
    //
    // La máscara de calles, edificios y puentes sale de los PMTiles (no de lo
    // que MapLibre tenga cargado), así que es determinista y entra en el
    // resultado cacheado. Ver utils/mascaraTeselas.js.
    const t0 = performance.now();
    // Clase de uso de suelo por píxel (manglar, ciénaga, matorral, pastizal,
    // cultivo…): decide la especie y dónde hay vegetación baja. Si falla o no
    // hay cobertura, el chunk sale como selva, igual que antes.
    // Dosel crudo leído AQUÍ, en el worker que muestrea (ver
    // `alturasDoselCrudas`); `supDado` queda para las pruebas que inyectan uno.
    // Cada lectura con su propio reloj: van en paralelo, y `ms datos` solo no
    // decía cuál de las dos esperaba.
    let msDosel = 0;
    let msUsoSuelo = 0;
    const [sup, clases] = await Promise.all([
        (supDado ? Promise.resolve(supDado) : alturasDoselCrudas(z, x, y, 128))
            .finally(() => { msDosel = performance.now() - t0; }),
        clasesUsoSuelo(z, x, y).catch(() => null)
            .finally(() => { msUsoSuelo = performance.now() - t0; }),
    ]);
    const tClases = performance.now();
    // No se pudo traer el dosel (red, tope, fallo): chunk vacío PROVISIONAL —
    // se pinta vacío ahora, no se guarda y se vuelve a pedir. Antes caía en
    // el `null` de abajo y quedaba "sin árboles" para siempre.
    if (sup === FALLO_TEMPORAL) return { elegidos: [], quitados: 0, provisional: true, fallo: true };
    // Sin dosel = fuera de cobertura: chunk vacío, y es definitivo.
    if (!sup) return { elegidos: [], quitados: 0, provisional: false };
    const muestra = muestrearChunk({ z, x, y, cupo, cupoBaja, sup, clases });
    const tMuestreo = performance.now();
    const r = await filtrarConstruido(muestra, z, x, y);
    const tFin = performance.now();
    perfEvento('candidatos', tFin - t0, {
        'ms datos': Math.round(tClases - t0),
        'ms dosel': Math.round(msDosel),
        'ms usosuelo': Math.round(msUsoSuelo),
        'ms muestreo': Math.round(tMuestreo - tClases),
        'ms máscara': Math.round(tFin - tMuestreo),
        'quitados por construido': r.quitados,
        provisionales: r.provisional,
    });
    perf(`[perf][chunk][worker] ${z}/${x},${y} elegidos=${r.elegidos.length} cupo=${cupo} construido=${r.quitados}`
        + ` dosel+usoSuelo=${(tClases - t0).toFixed(1)}ms muestreo=${(tMuestreo - tClases).toFixed(1)}ms`
        + ` máscara=${(performance.now() - tMuestreo).toFixed(1)}ms${r.provisional ? ' (sin máscara: provisional)' : ''}`);
    return r;
}

// Peticiones que MapLibre ya canceló (teselas que la cámara dejó atrás). Se
// comprueba tras cada espera: pintar algo que nadie va a usar es justo el
// trabajo que ahogaba al alejar.
// Solo se anotan las que siguen en curso: una cancelación que llega tarde no
// deja basura en el Set.
const cancelados = new Set();
const enCurso = new Set();

async function tinteDosel(id, z, x, y, estilo) {
    const sup = await superficieDosel(z, x, y);
    // Un fallo temporal se LANZA: en el hilo principal (dosel.js) eso es
    // "avisar y devolver transparente", y MapLibre vuelve a pedir la tesela
    // luego. Devolver `{}` la daría por vacía y se cachearía transparente.
    if (sup === FALLO_TEMPORAL) throw new Error('dosel: la tesela no llegó (temporal)');
    if (!sup || cancelados.has(id)) return {};
    return { bitmap: await bitmapDePixeles(tintarDosel(sup, estilo, z, y), sup.ancho, sup.alto) };
}

async function tinteUsoSuelo(id, png) {
    const img = await pixelesDeImagen(png);
    if (cancelados.has(id)) return {};
    const tenidos = tintarUsoSuelo(img.data);
    return { bitmap: await bitmapDePixeles(img.data, img.width, img.height), tenidos, pxTotal: img.width * img.height };
}

// Cobertura GLOBAL fuera de Yucatán (utils/coberturaGlobal.js): se baja, se
// tiñe y se recorta aquí. Llega en CRUDO (`format=bsq`: un byte de clase por
// píxel, fila a fila; detrás viene una máscara de validez que no se usa): ni
// PNG ni lienzo. Leer píxeles de un lienzo en Safari de iOS 26 y en Brave
// devuelve RUIDO (protección contra huellas), y las clases ±1 salían como un
// moteado amarillo pasado el borde (reportado desde un iPhone). El recorte del
// dato propio (`anillos`: su rectángulo en píxeles) se hace poniendo el alfa a
// cero, sin `transferToImageBitmap`: WebKit sube ese bitmap mal premultiplicado
// (ver pixelesImagen.js::bitmapDePixeles).
async function tinteCobertura(id, url, estilo, anillos) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`cobertura global ${res.status}`);
    const crudo = new Uint8Array(await res.arrayBuffer());
    const lado = 256;
    if (crudo.length < lado * lado || cancelados.has(id)) return {};
    const rgba = new Uint8ClampedArray(lado * lado * 4);
    for (let i = 0, k = 0; i < lado * lado; i++, k += 4) {
        rgba[k] = crudo[i]; rgba[k + 1] = crudo[i]; rgba[k + 2] = crudo[i]; rgba[k + 3] = 255;
    }
    if (!tintarCoberturaGlobal(rgba, estilo)) return {};
    for (const a of anillos ?? []) {
        let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
        for (let k = 0; k < a.length; k += 2) {
            x0 = Math.min(x0, a[k]); x1 = Math.max(x1, a[k]);
            y0 = Math.min(y0, a[k + 1]); y1 = Math.max(y1, a[k + 1]);
        }
        const xa = Math.max(0, Math.round(x0)); const xb = Math.min(lado, Math.round(x1));
        const ya = Math.max(0, Math.round(y0)); const yb = Math.min(lado, Math.round(y1));
        for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) rgba[(y * lado + x) * 4 + 3] = 0;
    }
    return { bitmap: await bitmapDePixeles(rgba, lado, lado) };
}

// Terrarium → píxeles mapbox. Un reintento ante 5xx (el proveedor da 502 de
// vez en cuando); un 404 es que la tesela no existe: `{}`.
async function terrarium(url) {
    let res = await fetch(url);
    if (!res.ok && res.status >= 500) {
        await new Promise((r) => { setTimeout(r, 400); });
        res = await fetch(url);
    }
    if (!res.ok) {
        if (res.status >= 500) throw new Error(`Terrarium ${res.status}`);
        return {};
    }
    const img = await pixelesDeImagen(await res.arrayBuffer());
    terrariumAMapbox(img.data);
    return { pixeles: img.data.buffer, ancho: img.width, alto: img.height };
}

self.onmessage = async (e) => {
    const { id, tipo, z, x, y } = e.data;
    // Sin `id`: no es una petición de trabajo, es la configuración que manda
    // el pool al crear el worker. No se responde nada.
    if (tipo === 'perf') { activarPerf(e.data.nivel); return; }
    if (tipo === 'cancelar') {
        if (enCurso.has(e.data.idCancelado)) cancelados.add(e.data.idCancelado);
        return;
    }
    // Un dosel descargado para offline (ver `usarDoselLocal`).
    if (tipo === 'doselLocal') {
        if (esClaveUsoSuelo(e.data.clave)) usarUsoSueloLocal(e.data.clave, e.data.archivo);
        else if (esClaveVectorMascara(e.data.clave)) usarVectorLocal(e.data.clave, e.data.archivo);
        else usarDoselLocal(e.data.clave, e.data.archivo);
        return;
    }
    // Cuánto tarda ESTE worker, desde que coge el mensaje hasta que responde.
    // Sin este dato el hilo principal solo puede medir "desde que lo pedí
    // hasta que llegó", que mezcla el trabajo con la ESPERA EN COLA — y con
    // el pool saturado la espera es casi todo. Separarlos es lo único que
    // distingue "el worker es lento" de "hay demasiada cola".
    const tW0 = performance.now();
    enCurso.add(id);
    let cancelada = false;
    try {
        if (tipo === 'terrarium') {
            const r = await terrarium(e.data.url);
            self.postMessage({ id, ok: true, ...r }, r.pixeles ? [r.pixeles] : []);
        } else if (tipo === 'tinteDosel' || tipo === 'tinteUsoSuelo' || tipo === 'tinteCobertura') {
            const r = tipo === 'tinteDosel'
                ? await tinteDosel(id, z, x, y, e.data.estilo)
                : tipo === 'tinteCobertura'
                    ? await tinteCobertura(id, e.data.url, e.data.estilo, e.data.anillos)
                    : await tinteUsoSuelo(id, e.data.png);
            if (cancelados.delete(id)) { r.bitmap?.close(); cancelada = true; return; }
            self.postMessage({ id, ok: true, ...r }, r.bitmap ? [r.bitmap] : []);
        } else {
            const r = await construirCandidatos(z, x, y, e.data.cupo, e.data.cupoBaja, e.data.sup);
            self.postMessage({ id, ok: true, ...r, msWorker: performance.now() - tW0 });
        }
    } catch (err) {
        if (cancelados.delete(id)) { cancelada = true; return; }
        perfEvento('fallos', null, { [tipo ?? 'candidatos']: true });
        self.postMessage({ id, ok: false, error: err?.message ?? String(err) });
    } finally {
        // Trabajo de ESTE worker por tipo (sin la espera en cola, que el
        // hilo principal mide en `pool·…`). `candidatos` ya va con sus fases.
        if (tipo && tipo !== 'candidatos') {
            perfEvento(tipo, performance.now() - tW0, cancelada ? { canceladas: true } : null);
        }
        enCurso.delete(id);
        cancelados.delete(id);
    }
};
