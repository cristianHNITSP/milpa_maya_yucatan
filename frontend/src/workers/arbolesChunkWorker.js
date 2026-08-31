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
import { superficieDosel } from '../utils/doselSuperficie';
import { esquinaTile, azar, verdor, ALTURA_MINIMA, separacionPara, factorEscalaPorZoom } from '../utils/arbolesGeom';

// ── La instrumentación, apagada salvo que se pida ───────────────────────────
// Un worker no ve `localStorage`, así que no puede leer la bandera por su
// cuenta como hace utils/perfLog.js en el hilo principal: se la manda el pool
// en un mensaje al crearlo (utils/arbolesWorkerPool.js).
let PERF_ACTIVO = false;
const perf = (...partes) => {
    if (PERF_ACTIVO) console.log(...partes);
};


// La URL llega por mensaje desde el hilo principal (ver arbolesWorkerPool):
// un worker no puede importar `utils/entorno.js`, que depende de
// `import.meta.env`, sin arrastrar la validación entera a cada hilo.
let ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile';

// Mismo tope y misma técnica (AbortController real) que tenía
// arbolesDatos.js — ver el comentario grande que había ahí para el porqué
// (una tesela de dosel colgada 30-45s en vivo, sin tope).
const TIEMPO_LIMITE_FOTO_MS = 10_000;
const cacheImagen = new Map();

async function imagenTile(z, x, y) {
    const clave = `${z}/${x}/${y}`;
    if (cacheImagen.has(clave)) return cacheImagen.get(clave);
    const promesa = (async () => {
        const controlador = new AbortController();
        const corte = setTimeout(() => controlador.abort(), TIEMPO_LIMITE_FOTO_MS);
        try {
            const res = await fetch(`${ESRI}/${z}/${y}/${x}`, { signal: controlador.signal });
            if (!res.ok) return null;
            const bmp = await createImageBitmap(await res.blob());
            const c = new OffscreenCanvas(bmp.width, bmp.height);
            const ctx = c.getContext('2d');
            ctx.drawImage(bmp, 0, 0);
            return ctx.getImageData(0, 0, bmp.width, bmp.height);
        } catch {
            return null; // sin red, CORS caído, o se agotó el tiempo: se coloca solo por altura de dosel
        } finally {
            clearTimeout(corte);
        }
    })().then((r) => {
        if (r === null) cacheImagen.delete(clave);
        return r;
    });
    cacheImagen.set(clave, promesa);
    if (cacheImagen.size > 120) cacheImagen.delete(cacheImagen.keys().next().value);
    return promesa;
}

/**
 * Candidatos de árbol para un chunk (sin `suelo`: eso lo añade el hilo
 * principal, que sí tiene `map.queryTerrainElevation`). Devuelve siempre un
 * array — [] si el chunk está fuera de la cobertura del dosel (`sup` nulo),
 * que es definitivo igual que antes.
 *
 * `sup` YA viene resuelto (ver el comentario grande al principio del
 * archivo) — esta función ya no hace ningún fetch de dosel, solo de la foto
 * (`imagenTile`, que no se comparte con nadie más, así que no tiene el mismo
 * problema de duplicado).
 */
async function construirCandidatos(z, x, y, cupo, sup) {
    // Traza (perfLog): mismo desglose por etapa que tenía construirChunk en
    // arbolesDatos.js ANTES de mover este trabajo aquí — se perdía si no se
    // reponía (el log que quedó en el hilo principal ahora solo mide "todo
    // el worker" como un bloque). Prefijo '[worker]' para distinguirlo a
    // simple vista de los logs '[perf][vista]'/'[perf][remuestrear]' del
    // hilo principal cuando aparecen intercalados en la consola — en Chrome
    // DevTools estos logs SÍ aparecen en el mismo panel de Console (no hay
    // que abrir nada especial), aunque el selector de contexto arriba del
    // panel deja filtrar solo por este worker si hace falta aislarlo.
    const clave = `${z}/${x},${y}`;
    const t0 = performance.now();

    if (!sup) return [];

    const [lngA, latA] = esquinaTile(x, y, z);
    const [lngB, latB] = esquinaTile(x + 1, y + 1, z);

    const img = await imagenTile(z, x, y);
    const tFetch = performance.now();

    const { alturas, ancho, alto } = sup;
    const mpp = (() => {
        // Copia mínima de metrosPorPixel (doselSuperficie.js) para no
        // arrastrar una dependencia extra por una sola línea — misma
        // fórmula exacta, con `alto` en vez de `tam` porque aquí ancho===alto.
        const n = 2 ** z;
        const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n)));
        return (40075016.686 * Math.cos(latRad)) / (n * ancho);
    })();
    const pasoBase = Math.max(1, Math.round(separacionPara(z) / mpp));

    // Paso ADAPTATIVO al cupo, no solo al zoom. Medido en vivo con logs
    // reales: chunks con poco cupo (típicamente los de más lejos, por el
    // reparto armónico de arbolesDatos.js) generaban hasta 680x más
    // candidatos de los que el recorte final (`elegidos`, más abajo) iba a
    // conservar — ej. candidatosCrudos=22433 para cupo=33. Ese trabajo de
    // más (el recorrido de cada celda, sus azar(), el push al arreglo, y
    // después densidad+recorte sobre TODOS ellos) se calculaba entero para
    // tirarse casi por completo.
    //
    // Estimación cruda (rejilla completa del tile a `pasoBase`, sin filtrar
    // altura/color todavía — eso solo se sabe recorriendo) contra un
    // múltiplo tolerado del cupo. Por DEBAJO del umbral no se toca nada: un
    // chunk cercano con cupo generoso (poca o ninguna sobra) sigue exacto a
    // como estaba.
    const candidatosEstimados = (ancho / pasoBase) * (alto / pasoBase);
    const SOBRA_TOLERADA = 15;
    let paso = pasoBase;
    if (candidatosEstimados > cupo * SOBRA_TOLERADA) {
        // El paso agranda en las DOS dimensiones a la vez, así que el
        // conteo baja con el CUADRADO del factor — de ahí la raíz, para
        // apuntar justo al objetivo (SOBRA_TOLERADA veces el cupo) en vez
        // de pasarse de largo y muestrear de más grueso de lo necesario.
        const factor = Math.sqrt(candidatosEstimados / (cupo * SOBRA_TOLERADA));
        paso = Math.round(pasoBase * factor);
    }
    const escalaZoom = factorEscalaPorZoom(z);

    // Umbral de brillo ADAPTATIVO, calculado sobre la foto de ESTE chunk —
    // ver el comentario original en arbolesDatos.js para el porqué.
    let umbral = Infinity;
    if (img) {
        let suma = 0, n2 = 0;
        const d = img.data;
        for (let i = 0; i < d.length; i += 4 * 7) {
            const r = d[i], g = d[i + 1], b = d[i + 2];
            if (verdor(r, g, b) > 0.05) { suma += (r + g + b) / 3; n2++; }
        }
        umbral = n2 ? (suma / n2) * 0.92 : -1;
    }
    const tUmbral = performance.now();

    const candidatos = [];
    for (let py = 0; py < alto; py += paso) {
        for (let px = 0; px < ancho; px += paso) {
            let h = 0;
            for (let dy = -1; dy <= 1; dy++) {
                const yy = py + dy;
                if (yy < 0 || yy >= alto) continue;
                for (let dx = -1; dx <= 1; dx++) {
                    const xx = px + dx;
                    if (xx < 0 || xx >= ancho) continue;
                    const v = alturas[yy * ancho + xx];
                    if (v > h) h = v;
                }
            }
            if (h < ALTURA_MINIMA) continue;

            const jx = (azar(x * 1e4 + px, y * 1e4 + py) - 0.5) * paso * 1.4;
            const jy = (azar(y * 1e4 + py, x * 1e4 + px + 99) - 0.5) * paso * 1.4;
            const qx = Math.min(ancho - 1, Math.max(0, Math.round(px + jx)));
            const qy = Math.min(alto - 1, Math.max(0, Math.round(py + jy)));

            if (img) {
                const i = (qy * img.width + qx) * 4;
                const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
                if (!(verdor(r, g, b) > 0.05 && (r + g + b) / 3 < umbral)) continue;
            }

            const u = qx / ancho, v = qy / alto;
            const alturaArbol = Math.min(28, h * (0.8 + azar(px + 7, py + 13) * 0.45));
            candidatos.push({
                lng: lngA + (lngB - lngA) * u,
                lat: latA + (latB - latA) * v,
                radio: escalaZoom * Math.min(
                    alturaArbol * 0.5,
                    Math.max(1.8, alturaArbol * (0.38 + azar(px + 3, py + 5) * 0.12)),
                ),
                alto: alturaArbol,
                px, py, // solo para el recorte determinístico y la densidad de abajo
            });
        }
    }
    const tCandidatos = performance.now();

    // ── Densidad local (idéntico a antes) ────────────────────────────────
    const REJ = 8;
    const conteo = new Uint16Array(REJ * REJ);
    for (const t of candidatos) {
        const cx2 = Math.min(REJ - 1, (t.px / ancho * REJ) | 0);
        const cy2 = Math.min(REJ - 1, (t.py / alto * REJ) | 0);
        conteo[cy2 * REJ + cx2]++;
    }
    let maxCelda = 1;
    for (const c of conteo) if (c > maxCelda) maxCelda = c;
    for (const t of candidatos) {
        const cx2 = Math.min(REJ - 1, (t.px / ancho * REJ) | 0);
        const cy2 = Math.min(REJ - 1, (t.py / alto * REJ) | 0);
        t.densidad = conteo[cy2 * REJ + cx2] / maxCelda;
    }
    const tDensidad = performance.now();

    // Recorte por POSICIÓN, no por índice (idéntico a antes).
    let elegidos = candidatos;
    if (candidatos.length > cupo) {
        const fraccion = cupo / candidatos.length;
        elegidos = candidatos.filter((t) => azar(t.px + 31, t.py + 17) < fraccion).slice(0, cupo);
    }
    const tRecorte = performance.now();

    // Traza (perfLog). `paso` distinto de `pasoBase` es la señal de que el
    // adaptativo entró a tallar en este chunk — confirmarlo en los logs sin
    // tener que inferirlo del conteo de candidatos.
    perf(
        `[perf][chunk][worker] ${clave} candidatosCrudos=${candidatos.length} elegidos=${elegidos.length} cupo=${cupo}` +
        (paso !== pasoBase ? ` paso=${pasoBase}→${paso}(adaptativo)` : '') +
        ` | fetch(dosel+img)=${(tFetch - t0).toFixed(1)}ms umbralBrillo=${(tUmbral - tFetch).toFixed(1)}ms` +
        ` bucleCandidatos=${(tCandidatos - tUmbral).toFixed(1)}ms densidad=${(tDensidad - tCandidatos).toFixed(1)}ms` +
        ` recorte=${(tRecorte - tDensidad).toFixed(1)}ms total=${(tRecorte - t0).toFixed(1)}ms`,
    );

    // `px`/`py` ya cumplieron su función (densidad + recorte determinístico)
    // — no hace falta mandarlos de vuelta al hilo principal. `densidad` SÍ
    // viaja: arbolesCapa3d.js la usa para ensanchar copa, oscurecer y
    // decidir "masa de selva" (ver UMBRAL_MASA ahí) — perderla aquí la haría
    // caer siempre al valor por defecto (0) y se perdería ese efecto entero.
    return elegidos.map((t) => ({ lng: t.lng, lat: t.lat, radio: t.radio, alto: t.alto, densidad: t.densidad }));
}

self.onmessage = async (e) => {
    const { id, tipo, z, x, y } = e.data;
    // Sin `id`: no es una petición de trabajo, es la configuración que manda
    // el pool al crear el worker. No se responde nada.
    if (tipo === 'perf') { PERF_ACTIVO = Boolean(e.data.activo); return; }
    try {
        if (tipo === 'dosel') {
            // Este worker ES el dueño estable de esta tesela (ver
            // utils/arbolesWorkerPool.js::indiceWorkerParaTile) — puede venir
            // del hilo principal (relieveVegetacion.js/dosel.js) o de
            // arbolesDatos.js pidiendo para árboles; da igual, la caché de
            // `superficieDosel` de ESTE worker sirve a los tres por igual.
            const sup = await superficieDosel(z, x, y, e.data.tamSalida);
            self.postMessage({ id, ok: true, sup });
        } else {
            const elegidos = await construirCandidatos(z, x, y, e.data.cupo, e.data.sup);
            self.postMessage({ id, ok: true, elegidos });
        }
    } catch (err) {
        self.postMessage({ id, ok: false, error: err?.message ?? String(err) });
    }
};
