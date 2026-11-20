// Pool de workers para workers/arbolesChunkWorker.js.
//
// Una vista típica pide hasta maxChunksPara() chunks a la vez (12 en móvil,
// 32 en escritorio — ver arbolesDatos.js). Un solo worker los serializaría
// uno detrás de otro: mejor que bloquear el hilo principal, pero se pierde
// el paralelismo que sí tenía el `Promise.all` original (todos calculando
// "a la vez", solo que en ese entonces sobre el mismo hilo que la UI). Con
// un pool pequeño se reparten entre núcleos reales, cada worker en el suyo.
//
// Tamaño acotado 2..4: de sobra para tapar la latencia de red de cada chunk
// (que sigue siendo el grueso del tiempo en la primera visita a una zona) y
// no vale la pena más — el techo real de trabajo simultáneo lo sigue
// marcando la red, no la CPU, y cada worker adicional es memoria (import de
// pmtiles-js + su propia caché de teselas, hasta ~38 MB cada una — ver el
// tope de `cacheSuperficie` en doselSuperficie.js) que no compensa.
//
// `hardwareConcurrency` SOLO no alcanza para decidir esto — verificado, no
// supuesto: el celular más vendido en México por debajo de 5,000 pesos
// (Redmi 9A/10A, que junto con modelos equivalentes forman más del 60% de
// las ventas anuales — Xataka México, ver enlace abajo) trae un MediaTek
// Helio G25: 8 núcleos, pero Cortex-A53 sin clúster de rendimiento (LENTOS),
// casi siempre con 2-3 GB de RAM total. `hardwareConcurrency` en ese equipo
// reporta 8 — LO MISMO que reportaría una laptop de gama alta — así que sin
// mirar memoria, ese teléfono se llevaba el mismo pool de 4 workers que un
// escritorio, y con 2-3 GB totales, 4 instancias de pmtiles-js + sus cachés
// es una fracción real de lo poco que hay.
//
// `deviceMemory` (Device Memory API) sí distingue esto — pero SOLO en
// Chromium (Android, donde vive justo el celular de arriba): Safari/iOS NO
// la implementa nunca, por privacidad, así que ahí `memoria` da
// `undefined` — se trata como "sin dato" (no como "poca"), y manda
// `hardwareConcurrency` solo, que en iOS ya viene topado por WebKit a un
// valor bajo de por sí (no hace falta protegerlo dos veces).
//
// Fuentes (verificadas en vivo, no de memoria):
//   · https://www.xataka.com.mx/seleccion/mejores-celulares-gama-baja-baratos-septiembre-2025-caracteristicas-precio-mexico-11-modelos-recomendados
//     — "el segmento de smartphones por debajo de 5,000 pesos representa
//     más del 60% de las ventas anuales" en México.
//   · https://www.smart-gsm.com/moviles/xiaomi-redmi-9a y
//     https://www.smart-gsm.com/moviles/xiaomi-redmi-10a — Helio G25,
//     8 núcleos, 2-6 GB de RAM según configuración.
//   · https://github.com/mdn/browser-compat-data/issues/30063 — Safari/iOS
//     no expone `deviceMemory`; `hardwareConcurrency` viene topado por
//     WebKit independientemente del chip real.
//
// Se descuenta un núcleo del total en el caso normal: el hilo principal
// (React, MapLibre, las tres capas custom de Three.js) también necesita el
// suyo.
import { PERF_NIVEL, PERF_ACTIVO, perfEvento, fundirAcumulado } from './perfLog';
import { onPmtilesLocal } from './relieveProtocol';
import { esClaveVectorMascara } from './mascaraTeselas';
import { WORKERS, WORKERS_TOPE, NUCLEOS } from './capacidadDispositivo';

// El tamaño sale de `utils/capacidadDispositivo.js`, que es donde vive TODO
// lo que se dimensiona por aparato — ver el porqué de tenerlo en un solo sitio
// en la cabecera de ese archivo.
// ARRANQUE, no techo. El pool crece bajo ráfaga sostenida hasta
// `WORKERS_TOPE` y se retira solo en reposo — ver `quizaCrecer`/`quizaRetirar`.
const TAMANO_POOL = WORKERS;

// Saturación: peticiones en vuelo por worker a partir de las cuales el pool se
// considera desbordado. Dos por worker es exactamente la contrapresión que ya
// permite EN_VUELO_MAX en gama baja, así que por debajo de eso no hay
// desborde, hay diseño.
const SATURACION_POR_WORKER = 2;

// Y tiene que estar saturado ESTE tiempo seguido antes de crecer. Sin la
// espera, la primera vista de una sesión —que llega con todo por calcular y
// nada en caché— dispararía el pool al techo por un pico que se resuelve
// solo, y luego habría que retirarlos.
const SATURACION_SOSTENIDA_MS = 1200;

// Reposo tras el que se retira un worker de los que sobran. 30 s es
// suficiente para que una pausa de lectura del mapa no cueste recrearlos, y
// poco para no dejar memoria retenida en un móvil.
const REPOSO_PARA_RETIRAR_MS = 30_000;

// Cada cuánto se mira si toca retirar. En reposo no hay peticiones, así que
// no hay ningún otro momento en que mirarlo.
const REVISION_REPOSO_MS = 5000;

// Instante en que el pool empezó a estar saturado sin parar, o 0.
let tSaturadoDesde = 0;
// Instante del último trabajo despachado.
let tUltimoTrabajo = 0;
// Temporizador de retirada, vivo solo mientras el pool está por encima del
// arranque.
let temporizadorReposo = 0;

let workers = null;
let idContador = 0;
const pendientes = new Map(); // id -> { resolve, reject }

// Cuántos mensajes 'candidatos' tiene EN VUELO cada worker ahora mismo —
// ver `construirCandidatosEnWorker`. Por turno fijo (round-robin, lo que
// había antes) un worker que le tocó un chunk lento (una tesela nueva
// esperando red) seguía recibiendo trabajo nuevo en su turno aunque otro
// worker del pool ya estuviera libre — pedido explícito: "que el que tenga
// menos carga ayude". Con esto se manda SIEMPRE al que tenga menos
// pendientes en este instante, no al que le toque por turno.
let cargaPorWorker = null;
// Lo último que cada worker dijo de sus cachés (ver `perfResumen`).
const memoriaPorWorker = new Map();

function crearWorker() {
    const w = new Worker(new URL('../workers/arbolesChunkWorker.js', import.meta.url), { type: 'module' });
    // Un worker no ve `localStorage`, así que la bandera de instrumentación se
    // le dice. Va sin `id` a propósito: no espera respuesta y el despachador
    // de abajo no tiene nada que resolver. Ver utils/perfLog.js.
    // Con el nivel: en 1 el worker acumula (red, disco, fases, cachés) y lo
    // manda cada 5 s para el resumen del hilo principal (`perfResumen`); solo
    // en 2 imprime además una traza por chunk en su propia consola.
    if (PERF_ACTIVO) w.postMessage({ tipo: 'perf', nivel: PERF_NIVEL });
    w.onmessage = (e) => {
        if (e.data.tipo === 'perfResumen') {
            fundirAcumulado(e.data.datos);
            memoriaPorWorker.set(w, e.data.memoria);
            return;
        }
        const { id, ok, error } = e.data;
        const p = pendientes.get(id);
        if (!p) {
            // Ya se resolvió/rechazó por otra vía (una tesela cancelada), o es
            // de un montaje anterior. Una imagen que nadie espera se suelta ya.
            e.data.bitmap?.close?.();
            return;
        }
        pendientes.delete(id);
        // Se resuelve con el mensaje COMPLETO (no solo `elegidos` o `sup`
        // sueltos): las dos funciones públicas de abajo extraen el campo que
        // les toca — así este despachador no necesita saber qué tipo de
        // petición era cada `id`, solo enrutar la respuesta a quien esperaba.
        if (ok) p.resolve(e.data);
        else p.reject(new Error(error));
    };
    w.onerror = (e) => {
        // Un error a este nivel (p. ej. el propio archivo del worker no
        // pudo cargar) no trae el `id` del mensaje que lo disparó, así que
        // no se puede resolver/rechazar una promesa concreta. No es peor
        // que antes: antes un throw síncrono en `construirChunk` tumbaba
        // igual ese chunk sin más contexto. Se deja constancia en consola
        // para que no pase desapercibido si un chunk se queda "colgado"
        // (la promesa correspondiente queda pendiente para siempre, mismo
        // caso ya cubierto por MAX_REINTENTOS_ELEVACION en MapView.jsx: la
        // vista no se queda sin árboles del todo, solo con menos de los que
        // debería en ese chunk).
        console.error('[arbolesWorkerPool] error en worker', e.message ?? e);
    };
    return w;
}

// Archivos de dosel descargados (clave -> File), para reenviarlos a cada
// worker, también a los que se creen después al crecer el pool.
const doselLocal = new Map();
// Dosel y uso de suelo: los dos los lee el worker de árboles por chunk (ver
// utils/usoSueloClases.js), así que los dos viajan al pool cuando están
// descargados.
// Y calles, edificios y puentes: la máscara de suelo construido
// (utils/mascaraTeselas.js) también se lee en el worker.
const esClaveDosel = (clave) => clave === 'estado/dosel' || clave.startsWith('dosel/')
    || clave === 'estado/usosuelo' || clave.startsWith('usosuelo/') || esClaveVectorMascara(clave);

function enviarDoselLocal(w, clave, archivo) {
    // Sin `id`: es configuración, no una petición con respuesta.
    w.postMessage({ tipo: 'doselLocal', clave, archivo });
}

function asegurarPool() {
    if (!workers) {
        workers = Array.from({ length: TAMANO_POOL }, crearWorker);
        cargaPorWorker = new Array(TAMANO_POOL).fill(0);
        // La descarga offline registra sus archivos en el hilo principal
        // (relieveProtocol.js). Sin reenviarlos, los árboles seguían yendo a
        // la red aunque el dosel estuviera descargado, y sin conexión no
        // salían. Pasa el `File`, no sus bytes: se comparte, no se copia.
        onPmtilesLocal((clave, archivo) => {
            if (!esClaveDosel(clave)) return;
            if (archivo) doselLocal.set(clave, archivo); else doselLocal.delete(clave);
            for (const w of workers ?? []) enviarDoselLocal(w, clave, archivo);
        });
    }
    return workers;
}

/**
 * Añade un worker si el pool lleva saturado el tiempo suficiente.
 *
 * Se llama al despachar candidatos, que es el único trabajo que puede
 * desbordar: el dosel va enrutado por tesela y su coste es red, no CPU.
 *
 * Crecer NO reordena el enrutado del dosel, a propósito — ese va por
 * `TAMANO_POOL` y no por `workers.length` (ver `indiceWorkerParaTile`). Si
 * fuera por la longitud real, cada worker nuevo reasignaría TODAS las teselas
 * a otro dueño y tiraría la caché de dosel de los que ya estaban: pagaríamos
 * una tormenta de red justo en el momento de más carga, que es exactamente lo
 * contrario de lo que se busca al crecer.
 */
function quizaCrecer(pool) {
    if (pool.length >= WORKERS_TOPE) { tSaturadoDesde = 0; return; }
    const ahora = performance.now();
    if (pendientes.size < pool.length * SATURACION_POR_WORKER) {
        tSaturadoDesde = 0;
        return;
    }
    if (!tSaturadoDesde) { tSaturadoDesde = ahora; return; }
    if (ahora - tSaturadoDesde < SATURACION_SOSTENIDA_MS) return;

    const nuevo = crearWorker();
    for (const [clave, archivo] of doselLocal) enviarDoselLocal(nuevo, clave, archivo);
    pool.push(nuevo);
    cargaPorWorker.push(0);
    tSaturadoDesde = ahora;
    arrancarRevisionReposo();
}

/**
 * Suelta TODOS los workers (RAM: cada uno guarda dosel, uso de suelo y teselas en sus cachés). Solo si no hay nada en
 * vuelo; el pool se vuelve a crear solo al pedir algo (`asegurarPool`). Lo llama el mapa al dejar las bases con árboles.
 */
export function soltarPool() {
    if (!workers || pendientes.size > 0) return false;
    for (const w of workers) { memoriaPorWorker.delete(w); w.terminate(); }
    workers = null; cargaPorWorker = null;
    clearInterval(temporizadorReposo); temporizadorReposo = 0;
    return true;
}

/** Retira los workers que sobran cuando el pool lleva un rato sin trabajo. */
function revisarReposo() {
    if (!workers || workers.length <= TAMANO_POOL) {
        clearInterval(temporizadorReposo);
        temporizadorReposo = 0;
        return;
    }
    if (pendientes.size > 0) return;
    if (performance.now() - tUltimoTrabajo < REPOSO_PARA_RETIRAR_MS) return;

    // Solo por la cola, y solo uno con la carga a cero: los de más allá de
    // `TAMANO_POOL` nunca reciben dosel (ver `quizaCrecer`), así que retirar
    // uno no deja ninguna tesela huérfana. Uno por revisión, no todos de
    // golpe: si la ráfaga vuelve, el pool ya está a medio camino.
    if (cargaPorWorker[workers.length - 1] !== 0) return;
    const retirado = workers.pop();
    memoriaPorWorker.delete(retirado);
    retirado.terminate();
    cargaPorWorker.pop();
    if (workers.length <= TAMANO_POOL) {
        clearInterval(temporizadorReposo);
        temporizadorReposo = 0;
    }
}

function arrancarRevisionReposo() {
    if (temporizadorReposo) return;
    temporizadorReposo = setInterval(revisarReposo, REVISION_REPOSO_MS);
}

// Traza (`pool·<tipo>`): ida y vuelta de cada mensaje, con la espera en cola
// incluida (el trabajo solo, sin cola, lo mide el worker: `w·<tipo>`), y los
// bytes que cruzan entre hilos: `enviado` (lo transferido, p. ej. el PNG del
// uso de suelo) y `recibido` (píxeles de Terrarium, bitmaps de los tintes).
const bytesMensaje = (d) => (d?.pixeles?.byteLength ?? 0)
    + (d?.bitmap ? d.bitmap.width * d.bitmap.height * 4 : 0);

function enviar(w, mensaje, transfer = [], signal = null) {
    const id = ++idContador;
    const t0 = performance.now();
    const enviado = transfer.reduce((b, t) => b + (t.byteLength ?? 0), 0);
    const anotar = (contadores) => perfEvento(`pool·${mensaje.tipo}`, performance.now() - t0,
        enviado ? { ...contadores, 'enviado bytes': enviado } : contadores);
    return new Promise((resolve0, reject0) => {
        const resolve = (d) => { const b = bytesMensaje(d); anotar(b ? { 'recibido bytes': b } : null); resolve0(d); };
        const reject = (err) => { anotar(err?.name === 'AbortError' ? { canceladas: true } : { fallos: true }); reject0(err); };
        const cancelada = () => new DOMException('Tesela cancelada', 'AbortError');
        if (signal?.aborted) { reject(cancelada()); return; }
        pendientes.set(id, { resolve, reject });
        w.postMessage({ id, ...mensaje }, transfer);
        // MapLibre cancela las teselas que la cámara ya dejó atrás (al alejar,
        // decenas por segundo): el worker se entera y no pinta para nadie.
        signal?.addEventListener('abort', () => {
            if (!pendientes.delete(id)) return;
            w.postMessage({ tipo: 'cancelar', idCancelado: id });
            reject(cancelada());
        }, { once: true });
    });
}

/** Índice del worker con MENOS mensajes 'candidatos' en vuelo ahora mismo. */
function indiceMenosOcupado(pool) {
    let mejor = 0;
    for (let i = 1; i < pool.length; i++) {
        if (cargaPorWorker[i] < cargaPorWorker[mejor]) mejor = i;
    }
    return mejor;
}

/**
 * Construye los candidatos de un chunk (utils/arbolesDatos.js:construirChunk)
 * en un worker en vez del hilo principal. Devuelve `elegidos` SIN `.suelo`
 * — quien llama debe rellenarlo con `map.queryTerrainElevation`, que no se
 * puede pedir desde aquí. El worker lee él mismo el dosel crudo, el uso de
 * suelo y la máscara de suelo construido.
 *
 * Repartido AL MENOS OCUPADO (no por turno fijo), a propósito distinto del
 * enrutado estable de `tinteDoselEnWorker`: aquí lo que importa es
 * repartir CARGA de CPU entre los workers, no compartir caché — cada chunk
 * es un cómputo independiente, no hay nada que ganar fijándolo siempre al
 * mismo worker. Antes era por turno (round-robin): si a un worker le tocaba
 * un chunk lento (tesela nueva esperando red), seguía recibiendo trabajo
 * nuevo en su turno aunque otro worker del pool ya estuviera libre — con
 * esto, un worker que terminó rápido su tanda anterior se lleva el
 * siguiente chunk antes que uno todavía ocupado.
 */
/** Cómo está el pool AHORA. Lo lee el diagnóstico (utils/perfLog.js).
 *
 * Se expone en vez de que el diagnóstico hurgue en las variables del módulo:
 * `cargaPorWorker` y `pendientes` son detalles internos que cambian —ya
 * cambiaron una vez, de turno fijo a menos-ocupado— y una pantalla de
 * depuración no debería obligar a mantenerlos.
 *
 * `pool` es cuántos hay CREADOS (nulo hasta el primer chunk: el pool es
 * perezoso), `ideal` cuántos decidió el aparato, y `enVuelo` cuántos mensajes
 * de candidatos están sin contestar en este instante. Si `enVuelo` se queda
 * alto y quieto, hay chunks colgados.
 */
// Milisegundos del trabajo de candidatos más reciente dentro de un worker: una
// muestra de "cuánto tarda un chunk" para la precarga. El de CADA chunk viaja
// en su propio resultado (`elegidos.msWorker`): leer este global tras un await
// daba el de otro chunk concurrente y los resúmenes sumaban tiempos ajenos.
let ultimoMsWorker = 0;
export const msUltimoWorker = () => ultimoMsWorker;

/** Cachés de cada worker vivo, según su último `perfResumen`. */
export const resumenMemoriaWorkers = () => (workers ?? [])
    .map((w, i) => `w${i}: ${memoriaPorWorker.get(w) ?? 'sin dato aún'}`).join(' | ');

export function estadoDelPool() {
    return {
        ideal: TAMANO_POOL,
        tope: WORKERS_TOPE,
        pool: workers ? workers.length : 0,
        enVuelo: pendientes.size,
        porWorker: cargaPorWorker ? [...cargaPorWorker] : [],
        nucleos: NUCLEOS,
        // `undefined` en Safari/iOS: sin dato, no "poca". Ver `tamanoPoolIdeal`.
        memoriaGb: navigator.deviceMemory ?? null,
    };
}


export function construirCandidatosEnWorker(z, x, y, cupo, cupoBaja) {
    const pool = asegurarPool();
    quizaCrecer(pool);
    tUltimoTrabajo = performance.now();
    const i = indiceMenosOcupado(pool);
    cargaPorWorker[i]++;
    // La máscara de calles, edificios y puentes la lee el propio worker (ver
    // utils/mascaraTeselas.js); `provisional` = no pudo leerla.
    // Sin superficie de dosel: el worker la lee cruda él mismo (ver
    // utils/doselSuperficie.js::alturasDoselCrudas).
    return enviar(pool[i], { tipo: 'candidatos', z, x, y, cupo, cupoBaja })
        // `msWorker` viaja de vuelta para poder separar trabajo de espera en
        // cola — ver el comentario en arbolesChunkWorker.js::onmessage.
        .then((r) => {
            ultimoMsWorker = r.msWorker ?? 0;
            // Propiedad del array en ESTE hilo (el clon estructurado no la
            // llevaría): quien cachea la mira para no guardar un provisional.
            if (r.provisional) r.elegidos.provisional = true;
            r.elegidos.msWorker = r.msWorker ?? 0;
            return r.elegidos;
        })
        .finally(() => { cargaPorWorker[i]--; });
}

// Hash entero simple (FNV-1a variante de 3 términos) para elegir SIEMPRE el
// mismo worker para la misma tesela z/x/y — a diferencia del round-robin de
// arriba, aquí la meta es justo lo contrario: que la caché de
// `superficieDosel` DENTRO de un worker sirva de caché COMPARTIDA real entre
// los consumidores (árboles y el tinte de dosel.js). Sin esto,
// la misma tesela pedida por dos consumidores distintos (o dos veces por el
// mismo, en dos remuestreos) podía caer en DOS workers diferentes por pura
// suerte del turno, y cada uno la volvía a bajar y procesar por su cuenta —
// confirmado en vivo con logs reales (misma clave de tesela, doble
// pmtiles+decode, la segunda pasada 3-5x más lenta por la contención). No
// hace falta que el hash sea criptográfico, solo determinístico y bien
// repartido entre `pool.length` valores.
function indiceWorkerParaTile(z, x, y, poolLength) {
    let h = 2166136261;
    h = (h ^ z) * 16777619;
    h = (h ^ x) * 16777619;
    h = (h ^ y) * 16777619;
    return (h >>> 0) % poolLength;
}

/**
 * Tesela de TINTE de dosel ya pintada (`{ bitmap }`, o null fuera de
 * cobertura), en el worker DUEÑO de la tesela (`indiceWorkerParaTile`): el que
 * ya tiene su superficie de dosel en caché. Lo pide el protocolo
 * `dosel-color://` (utils/dosel.js) en vez de pintar en el hilo principal.
 */
export function tinteDoselEnWorker(z, x, y, estilo, signal) {
    const pool = asegurarPool();
    const w = pool[indiceWorkerParaTile(z, x, y, TAMANO_POOL)];
    return enviar(w, { tipo: 'tinteDosel', z, x, y, estilo }, [], signal)
        .then((r) => (r.bitmap ? r : null));
}

/**
 * Tesela de relieve Terrarium convertida a codificación mapbox:
 * `{ data: Uint8ClampedArray, width, height }` o null si no existe. Para
 * utils/relieveHybrid.js; al worker menos ocupado.
 */
export function terrariumEnWorker(url) {
    const pool = asegurarPool();
    const i = indiceMenosOcupado(pool);
    cargaPorWorker[i]++;
    return enviar(pool[i], { tipo: 'terrarium', url })
        .then((r) => (r.pixeles ? { data: new Uint8ClampedArray(r.pixeles), width: r.ancho, height: r.alto } : null))
        .finally(() => { cargaPorWorker[i]--; });
}

/**
 * Tesela de uso de suelo teñida (`{ bitmap, tenidos, pxTotal }`) a partir de
 * sus bytes PNG ya descargados, que se TRANSFIEREN. Al worker menos ocupado:
 * no hay caché que aprovechar, solo CPU.
 */
/** Cobertura global de fuera de Yucatán: bajada, teñida y recortada en un
 *  worker (utils/coberturaGlobal.js). `anillos`: borde del dato propio en
 *  píxeles de la tesela (Float32Array por anillo), o null si no lo cruza. */
export function tinteCoberturaEnWorker(url, estilo, anillos, signal) {
    const pool = asegurarPool();
    const i = indiceMenosOcupado(pool);
    cargaPorWorker[i]++;
    return enviar(pool[i], { tipo: 'tinteCobertura', url, estilo, anillos }, (anillos ?? []).map((a) => a.buffer), signal)
        .finally(() => { cargaPorWorker[i]--; });
}

export function tinteUsoSueloEnWorker(png, signal) {
    const pool = asegurarPool();
    const i = indiceMenosOcupado(pool);
    cargaPorWorker[i]++;
    return enviar(pool[i], { tipo: 'tinteUsoSuelo', png }, [png], signal)
        .finally(() => { cargaPorWorker[i]--; });
}
