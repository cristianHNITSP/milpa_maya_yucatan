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
// Este worker atiende DOS tipos de mensaje (ver `self.onmessage` al final):
//
//   · `tipo: 'dosel'` — fetch+decode+procesado de UNA tesela de dosel
//     (`superficieDosel`, doselSuperficie.js), para quien sea que la pida:
//     árboles, pero TAMBIÉN utils/relieveVegetacion.js y utils/dosel.js
//     desde el hilo principal (vía superficieDoselCompartida, ver
//     utils/arbolesWorkerPool.js). El pool enruta SIEMPRE la misma tesela al
//     MISMO worker del pool — así su caché local de verdad sirve de caché
//     COMPARTIDA entre los tres consumidores, en vez de que cada uno pida su
//     propia copia por red.
//   · `tipo: 'candidatos'` — el bucle de candidatos de árboles en sí, que ya
//     NO pide la tesela de dosel por su cuenta: la recibe en el mensaje
//     (`sup`), porque quien orquesta (arbolesDatos.js, hilo principal) ya la
//     pidió por la vía de arriba antes de repartir el trabajo de CPU.
//
// Caché de dosel COMPARTIDA de verdad, no solo "distribuida": ver
// utils/arbolesWorkerPool.js::superficieDoselCompartida. Ese costo extra
// ("misma tesela procesada dos veces, una por hilo") que este comentario
// documentaba ANTES quedó confirmado en vivo con logs reales — etiquetando
// el log de doselSuperficie.js por hilo (`[main]`/`[worker]`) se vio la
// MISMA clave de tesela (ej. "14/4127,7252") procesada una vez en el hilo
// principal (utils/relieveVegetacion.js/dosel.js, terreno+color) y OTRA VEZ
// aquí, con el pmtiles de la segunda pasada 3-5x más lento — contención real
// contra el mismo backend, no coincidencia. Por eso `superficieDosel` ya NO
// se llama desde este worker: el hilo principal la pide una sola vez, con
// enrutado ESTABLE por tesela (mismo z/x/y siempre al mismo worker del
// pool), y aquí solo se RECIBE el resultado ya resuelto — ver
// `construirCandidatos(z, x, y, cupo, sup)` más abajo.
import { superficieDosel, usarDoselLocal, alturasDoselCrudas } from '../utils/doselSuperficie';
import { muestrearChunk } from '../utils/arbolesMuestreo';
import { clasesUsoSuelo, usarUsoSueloLocal, esClaveUsoSuelo } from '../utils/usoSueloClases';

// ── La instrumentación, apagada salvo que se pida ───────────────────────────
// Un worker no ve `localStorage`, así que no puede leer la bandera por su
// cuenta como hace utils/perfLog.js en el hilo principal: se la manda el pool
// en un mensaje al crearlo (utils/arbolesWorkerPool.js).
let PERF_ACTIVO = false;
const perf = (...partes) => {
    if (PERF_ACTIVO) console.log(...partes);
};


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
// Y lo construido lo cubre la máscara urbana (utils/mascaraUrbana.js), que es
// vectorial y exacta, no una corazonada sobre el color de un píxel.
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
    // La máscara de calles y edificios ya no entra: se aplica al EMITIR en el
    // hilo principal (ver `sobreConstruido` en utils/arbolesDatos.js), para
    // que el resultado cacheado no dependa de qué teselas vectoriales habían
    // llegado.
    const t0 = performance.now();
    // Clase de uso de suelo por píxel (manglar, ciénaga, matorral, pastizal,
    // cultivo…): decide la especie y dónde hay vegetación baja. Si falla o no
    // hay cobertura, el chunk sale como selva, igual que antes.
    // Dosel crudo leído AQUÍ, en el worker que muestrea (ver
    // `alturasDoselCrudas`); `supDado` queda para las pruebas que inyectan uno.
    const [sup, clases] = await Promise.all([
        supDado ? Promise.resolve(supDado) : alturasDoselCrudas(z, x, y, 128),
        clasesUsoSuelo(z, x, y).catch(() => null),
    ]);
    const tClases = performance.now();
    // Sin dosel = fuera de cobertura: chunk vacío, y es definitivo.
    if (!sup) return [];
    const elegidos = muestrearChunk({ z, x, y, cupo, cupoBaja, sup, clases });
    perf(`[perf][chunk][worker] ${z}/${x},${y} elegidos=${elegidos.length} cupo=${cupo}`
        + ` dosel+usoSuelo=${(tClases - t0).toFixed(1)}ms muestreo=${(performance.now() - tClases).toFixed(1)}ms`);
    return elegidos;
}

self.onmessage = async (e) => {
    const { id, tipo, z, x, y } = e.data;
    // Sin `id`: no es una petición de trabajo, es la configuración que manda
    // el pool al crear el worker. No se responde nada.
    if (tipo === 'perf') { PERF_ACTIVO = Boolean(e.data.activo); return; }
    // Un dosel descargado para offline (ver `usarDoselLocal`).
    if (tipo === 'doselLocal') {
        if (esClaveUsoSuelo(e.data.clave)) usarUsoSueloLocal(e.data.clave, e.data.archivo);
        else usarDoselLocal(e.data.clave, e.data.archivo);
        return;
    }
    // Cuánto tarda ESTE worker, desde que coge el mensaje hasta que responde.
    // Sin este dato el hilo principal solo puede medir "desde que lo pedí
    // hasta que llegó", que mezcla el trabajo con la ESPERA EN COLA — y con
    // el pool saturado la espera es casi todo. Separarlos es lo único que
    // distingue "el worker es lento" de "hay demasiada cola".
    const tW0 = performance.now();
    try {
        if (tipo === 'dosel') {
            // Este worker ES el dueño estable de esta tesela (ver
            // utils/arbolesWorkerPool.js::indiceWorkerParaTile) — puede venir
            // del hilo principal (relieveVegetacion.js/dosel.js) o de
            // arbolesDatos.js pidiendo para árboles; da igual, la caché de
            // `superficieDosel` de ESTE worker sirve a los tres por igual.
            const sup = await superficieDosel(z, x, y, e.data.tamSalida);
            self.postMessage({ id, ok: true, sup, msWorker: performance.now() - tW0 });
        } else {
            const elegidos = await construirCandidatos(z, x, y, e.data.cupo, e.data.cupoBaja, e.data.sup);
            self.postMessage({ id, ok: true, elegidos, msWorker: performance.now() - tW0 });
        }
    } catch (err) {
        self.postMessage({ id, ok: false, error: err?.message ?? String(err) });
    }
};
