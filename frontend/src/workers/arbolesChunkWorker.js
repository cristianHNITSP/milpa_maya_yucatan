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
import { esquinaTile, azar, verdor, ALTURA_MINIMA, estadoDe } from '../utils/arbolesGeom';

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
async function construirCandidatos(z, x, y, cupo, sup, claveEstado) {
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
    // El muestreo lo manda el ESTADO (cerca/medio/lejos), no el zoom: ver
    // `ESTADOS` en utils/arbolesGeom.js. Antes era una rampa continua de 10 m
    // a 4 m que se movía con cada gesto de cámara.
    const estado = estadoDe(claveEstado);
    const pasoBase = Math.max(1, Math.round(estado.separacionM / mpp));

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
    // Sin `escalaZoom`. Era la segunda de las tres rampas que agrandaban la
    // copa al alejarse para disimular que faltaban árboles; ahora eso lo hace
    // la fusión, que en vez de inflar UNO dibuja una copa que representa a
    // varios de verdad.
    const escalaZoom = 1;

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

    let candidatos = [];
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

    // ── Densidad local, en ÁRBOLES POR HECTÁREA ──────────────────────────
    //
    // Antes era `conteo / maxCelda`, o sea relativo a la celda más poblada DE
    // ESTA TESELA. Ese número no significa lo mismo en dos teselas distintas:
    //
    //     selva cerrada, celdas 48 52 50 49 51  ->  densidad 0.92 … 1.00
    //     milpa con un manchón,   2  3  1  2 12  ->  densidad 0.17 … 1.00
    //
    // Un matorral de doce árboles marcaba 1.00 igual que una selva de
    // cincuenta. Y de ahí salían dos defectos que se veían: el ensanchado de
    // copa (`anchoDensidadPrevio`) y el umbral de masa (`UMBRAL_MASA`, el que
    // decide quitar el tronco) se disparaban en un matorral igual que en
    // selva cerrada; y dos teselas vecinas del MISMO monte se normalizaban
    // cada una por su cuenta, así que el mismo bosque cambiaba de aspecto al
    // cruzar el borde.
    //
    // ── Y por qué NO es "árboles por hectárea" ──────────────────────────
    //
    // Sería la unidad natural, pero saldría mal: los candidatos no son los
    // árboles que hay, son un MUESTREO del dosel a un paso que cambia con el
    // estado (4, 6 o 9 m) y que además se afloja solo cuando el cupo
    // aprieta. Contarlos por hectárea daría una densidad que sube y baja con
    // la distancia sin que el monte haya cambiado.
    //
    // Lo que sí es estable es la FRACCIÓN DE DOSEL: cuántas de las posiciones
    // que se miraron tenían copa, sobre el total de las que se podían mirar
    // con ese mismo paso. De 0 a 1, sin unidades que arrastren el muestreo,
    // igual a z13 que a z17, y comparable entre teselas vecinas.
    //
    // Se mide sobre los CANDIDATOS —lo que el dosel dice que hay— y no sobre
    // los que se acaban dibujando, que son los que caben en el cupo: la
    // densidad describe el TERRENO, no el presupuesto de la pantalla.
    const REJ = 8;
    const conteo = new Uint16Array(REJ * REJ);
    for (const t of candidatos) {
        const cx2 = Math.min(REJ - 1, (t.px / ancho * REJ) | 0);
        const cy2 = Math.min(REJ - 1, (t.py / alto * REJ) | 0);
        conteo[cy2 * REJ + cx2]++;
    }
    // Cuántas posiciones se MIRARON dentro de una celda: el paso de muestreo
    // es `paso` píxeles, así que caben (ladoCelda/paso)² posiciones. Ese es
    // el 100 % de dosel para esta corrida.
    const ladoCeldaPx = ancho / REJ;
    const posiblesPorCelda = Math.max(1, (ladoCeldaPx / paso) ** 2);
    for (const t of candidatos) {
        const cx2 = Math.min(REJ - 1, (t.px / ancho * REJ) | 0);
        const cy2 = Math.min(REJ - 1, (t.py / alto * REJ) | 0);
        t.densidad = Math.min(1, conteo[cy2 * REJ + cx2] / posiblesPorCelda);
    }
    const tDensidad = performance.now();

    // ── FUSIÓN: bajo dosel cerrado, una copa grande en vez de varias ─────
    //
    // El problema medido: una tesela de 300 x 300 m son 9 ha, y una selva
    // yucateca lleva 600-1200 árboles por hectárea. Con el tope de 400 puntos
    // por tesela se dibuja el 4-8 % de los que hay, y con copas de ~3 m de
    // radio eso cubre el 13 % del suelo. De ahí el aspecto pelón: no es que
    // falten árboles, es que 400 copas chicas no tapan 9 hectáreas.
    //
    // Meter más puntos no es la salida —el presupuesto existe por algo— así
    // que se cambia el TAMAÑO, no la cantidad: donde el dosel está cerrado,
    // F x F candidatos vecinos se funden en UNA copa que cubre lo que
    // cubrían todos. Mismo cupo, mucho más suelo tapado:
    //
    //     F   puntos   radio    dosel cubierto
    //     1     400     3.2 m       13 %      (lo de antes)
    //     2     400     5.4 m       34 %
    //     3     400     8.2 m       61 %
    //
    // Que es además cómo se ve una selva de verdad desde arriba: no árboles
    // contables, sino una mata continua con bultos.
    //
    // SÓLO donde el dosel está cerrado. En ciudad y en milpa los árboles se
    // ven de uno en uno —es lo que hay— y fundirlos daría manchas verdes
    // donde hay patios y calles. El umbral es el mismo que usa la capa para
    // quitar el tronco (`UMBRAL_MASA` en arbolesCapa3d.js): los dos hablan de
    // lo mismo, "aquí ya no hay individuos que mirar".
    const UMBRAL_FUSION = 0.6;
    const fundidos = [];
    const sueltos = [];
    const grupos = new Map();
    for (const t of candidatos) {
        if (t.densidad <= UMBRAL_FUSION) { sueltos.push(t); continue; }
        // Cuánto se funde, según lo cerrado que esté: de 2x2 justo al pasar
        // el umbral hasta 3x3 con el dosel al 100 %. Gradual y no un salto,
        // para que el borde de una mancha de selva no cambie de golpe.
        // El grado de fusión: 2x2 justo al pasar el umbral, 3x3 con el dosel
        // al 100 %, y multiplicado por el ESTADO — de lejos se funde más
        // porque a esa distancia nadie cuenta árboles. Es lo que sustituye a
        // las rampas de tamaño que había antes.
        //
        // Con TOPE. Sin él, `lejos` con el dosel al 100 % fundía 9x9 y salía
        // una copa de 24 m de radio: eso ya no es una mata de monte, es un
        // cerro verde. A 5 la copa se queda en ~13.6 m —grande pero creíble—
        // y aun así tapa el 92 % del suelo, que es lo que hace una selva
        // cerrada. Medido:
        //
        //     f   radio    dosel cubierto
        //     3    8.2 m       61 %
        //     5   13.6 m       92 %
        //     6   16.3 m       98 %   <- ya no parece un árbol
        const MAX_FUSION = 5;
        const f = Math.min(MAX_FUSION,
            (2 + Math.round((t.densidad - UMBRAL_FUSION) / (1 - UMBRAL_FUSION)))
            * estado.fusionExtra);
        const lado = paso * f;
        // La clave lleva `f`: dos candidatos con distinto grado de fusión no
        // pueden caer en el mismo grupo, o el radio del grupo no
        // correspondería con ninguno de los dos.
        const clave = `${f}:${Math.floor(t.px / lado)}:${Math.floor(t.py / lado)}`;
        const g = grupos.get(clave);
        if (g) g.push(t);
        else grupos.set(clave, [t]);
    }
    for (const g of grupos.values()) {
        if (g.length === 1) { fundidos.push(g[0]); continue; }
        let sx = 0;
        let sy = 0;
        let sLng = 0;
        let sLat = 0;
        let altoMax = 0;
        let densMedia = 0;
        for (const t of g) {
            sx += t.px; sy += t.py; sLng += t.lng; sLat += t.lat;
            altoMax = Math.max(altoMax, t.alto);
            densMedia += t.densidad;
        }
        const n = g.length;
        const cLng = sLng / n;
        const cLat = sLat / n;
        // Radio: el del círculo que ENVUELVE las copas del grupo, medido en
        // grados y pasado a metros por el mismo `mpp` del muestreo. Así la
        // copa fundida tapa exactamente lo que tapaban las de dentro, sin
        // desbordarse sobre el claro de al lado.
        let r = 0;
        for (const t of g) {
            const dx = (t.px - sx / n) * mpp;
            const dy = (t.py - sy / n) * mpp;
            r = Math.max(r, Math.hypot(dx, dy) + t.radio);
        }
        fundidos.push({
            lng: cLng,
            lat: cLat,
            radio: r,
            // El más alto manda: en un techo continuo lo que se ve es la
            // copa que asoma, no la media de las que quedan debajo.
            alto: altoMax,
            densidad: densMedia / n,
            px: sx / n,
            py: sy / n,
            // Cuántos árboles representa. La capa lo usa para saber que esto
            // es una MASA y no un ejemplar, y dibujarla como tal.
            fundidos: n,
        });
    }
    candidatos = [...sueltos, ...fundidos];
    const tFusion = performance.now();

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
        // Cuántas copas son MASA (varios árboles fundidos) y cuánto costó
        // fundirlas. Si `masas` es cero en una selva, el umbral no está
        // entrando; si `elegidos` no baja, la fusión no está sirviendo de
        // nada. Ver la fusión más arriba.
        ` fusion=${(tFusion - tDensidad).toFixed(1)}ms masas=${fundidos.filter((t) => t.fundidos > 1).length}` +
        ` recorte=${(tRecorte - tDensidad).toFixed(1)}ms total=${(tRecorte - t0).toFixed(1)}ms`,
    );

    // `px`/`py` ya cumplieron su función (densidad + recorte determinístico)
    // — no hace falta mandarlos de vuelta al hilo principal. `densidad` SÍ
    // viaja: arbolesCapa3d.js la usa para ensanchar copa, oscurecer y
    // decidir "masa de selva" (ver UMBRAL_MASA ahí) — perderla aquí la haría
    // caer siempre al valor por defecto (0) y se perdería ese efecto entero.
    return elegidos.map((t) => ({
        lng: t.lng, lat: t.lat, radio: t.radio, alto: t.alto, densidad: t.densidad,
        // Cuántos árboles representa esta copa (1 = un ejemplar). Ver la
        // fusión de arriba y su uso en arbolesCapa3d.js.
        fundidos: t.fundidos ?? 1,
    }));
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
            const elegidos = await construirCandidatos(
                z, x, y, e.data.cupo, e.data.sup, e.data.estado);
            self.postMessage({ id, ok: true, elegidos });
        }
    } catch (err) {
        self.postMessage({ id, ok: false, error: err?.message ?? String(err) });
    }
};
