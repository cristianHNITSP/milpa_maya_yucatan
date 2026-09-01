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
import { PERF_ACTIVO } from './perfLog';

function tamanoPoolIdeal() {
    const nucleos = navigator.hardwareConcurrency ?? 4;
    const memoria = navigator.deviceMemory; // undefined en Safari/iOS — sin dato, no "poca"
    // ≤2: cubre el bucket que reporta Chrome para los 2-3 GB reales de un
    // Redmi 9A/10A (el valor viene REDONDEADO a un conjunto fijo — 0.25, 0.5,
    // 1, 2, 4, 8 — nunca el GB exacto). 4 GB en adelante se trata como gama
    // media normal, no entra en esta rama.
    if (memoria != null && memoria <= 2) return 2;
    return Math.max(2, Math.min(4, nucleos - 1));
}
const TAMANO_POOL = tamanoPoolIdeal();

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

function crearWorker() {
    const w = new Worker(new URL('../workers/arbolesChunkWorker.js', import.meta.url), { type: 'module' });
    // Un worker no ve `localStorage`, así que la bandera de instrumentación se
    // le dice. Va sin `id` a propósito: no espera respuesta y el despachador
    // de abajo no tiene nada que resolver. Ver utils/perfLog.js.
    if (PERF_ACTIVO) w.postMessage({ tipo: 'perf', activo: true });
    w.onmessage = (e) => {
        const { id, ok, error } = e.data;
        const p = pendientes.get(id);
        if (!p) return; // ya se resolvió/rechazó por otra vía, o es de un montaje anterior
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

function asegurarPool() {
    if (!workers) {
        workers = Array.from({ length: TAMANO_POOL }, crearWorker);
        cargaPorWorker = new Array(TAMANO_POOL).fill(0);
    }
    return workers;
}

function enviar(w, mensaje) {
    const id = ++idContador;
    return new Promise((resolve, reject) => {
        pendientes.set(id, { resolve, reject });
        w.postMessage({ id, ...mensaje });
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
 * puede pedir desde aquí. `sup` ya viene RESUELTO por quien llama (ver
 * `superficieDoselCompartida` más abajo) — este worker ya no pide dosel por
 * su cuenta, ver workers/arbolesChunkWorker.js.
 *
 * Repartido AL MENOS OCUPADO (no por turno fijo), a propósito distinto del
 * enrutado estable de `superficieDoselCompartida`: aquí lo que importa es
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
export function estadoDelPool() {
    return {
        ideal: TAMANO_POOL,
        pool: workers ? workers.length : 0,
        enVuelo: pendientes.size,
        porWorker: cargaPorWorker ? [...cargaPorWorker] : [],
        nucleos: navigator.hardwareConcurrency ?? null,
        // `undefined` en Safari/iOS: sin dato, no "poca". Ver `tamanoPoolIdeal`.
        memoriaGb: navigator.deviceMemory ?? null,
    };
}


export function construirCandidatosEnWorker(z, x, y, cupo, sup, estado) {
    const pool = asegurarPool();
    const i = indiceMenosOcupado(pool);
    cargaPorWorker[i]++;
    return enviar(pool[i], { tipo: 'candidatos', z, x, y, cupo, sup, estado })
        .then((r) => r.elegidos)
        .finally(() => { cargaPorWorker[i]--; });
}

// Hash entero simple (FNV-1a variante de 3 términos) para elegir SIEMPRE el
// mismo worker para la misma tesela z/x/y — a diferencia del round-robin de
// arriba, aquí la meta es justo lo contrario: que la caché de
// `superficieDosel` DENTRO de un worker sirva de caché COMPARTIDA real entre
// los tres consumidores (árboles, relieveVegetacion.js, dosel.js). Sin esto,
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
 * Superficie de dosel (alturas/ancho/alto, o null fuera de cobertura) para
 * el tile z/x/y — MISMA función que `utils/doselSuperficie.js::superficieDosel`,
 * pero corriendo en el worker DUEÑO de esta tesela (ver
 * `indiceWorkerParaTile`) en vez de en quien llama. Usada por:
 *
 *   · utils/arbolesDatos.js (árboles) — antes de repartir el cómputo de
 *     candidatos entre el pool.
 *   · utils/relieveVegetacion.js y utils/dosel.js (hilo principal, terreno
 *     fusionado + color de dosel) — en vez de llamar a `superficieDosel`
 *     directo, que les daba SU PROPIA copia en la caché del hilo principal,
 *     separada de la de los árboles.
 */
export function superficieDoselCompartida(z, x, y, tamSalida = 256) {
    const pool = asegurarPool();
    const w = pool[indiceWorkerParaTile(z, x, y, pool.length)];
    return enviar(w, { tipo: 'dosel', z, x, y, tamSalida }).then((r) => r.sup);
}
