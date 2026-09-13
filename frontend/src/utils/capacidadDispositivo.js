// Todo lo que este motor dimensiona a partir del APARATO, en un solo sitio.
//
// Pedido explícito: "workers dinámicos según el dispositivo, workers que
// trabajan cada chunk según el dispositivo y su memoria, todo respecto a eso,
// nada de constantes, todo debe ser al dispositivo, todo es variable".
//
// Antes cada archivo tenía su número a mano: el pool en 2-4
// (arbolesWorkerPool), las cachés en 300 y 150 (arbolesDatos,
// doselSuperficie), la caché de disco en 600 (arbolesCachePersistente). Ni se
// consultaban entre sí ni miraban el mismo aparato con el mismo criterio: un
// equipo de 8 hilos y 16 GB usaba exactamente los mismos topes que un Redmi de
// 2 GB.
//
// ── Qué se puede saber del aparato, y qué no ────────────────────────────
//
//   · `navigator.hardwareConcurrency` — hilos. Existe en todos lados, aunque
//     WebKit lo topa por debajo del real.
//   · `navigator.deviceMemory` — GB, REDONDEADO a {0.25, 0.5, 1, 2, 4, 8}.
//     No existe en Firefox ni en Safari/iOS. Sin dato NO es "poca memoria":
//     es "no se sabe", y entonces manda el otro indicador. Tratarlo como 4
//     degradaba a gama media a cualquier equipo en esos navegadores.
//   · El uso de CPU no se puede medir desde el navegador, y no lo va a haber.
//     Lo que sí se mide son los bloqueos del hilo principal — eso vive en
//     perfLog.js, no aquí.
const NUCLEOS = navigator.hardwareConcurrency ?? 4;
const MEMORIA_GB = navigator.deviceMemory ?? null;

/**
 * Un solo número de 0 a 1 que resume "cuánto aguanta este aparato", y del que
 * cuelga todo lo demás. Así los topes no pueden volver a contradecirse entre
 * archivos: si uno sube, suben todos, y en la misma proporción.
 *
 * Se combinan los dos indicadores con el MÍNIMO, no con la media: un equipo de
 * 16 hilos con 2 GB sigue estando limitado por la memoria, y promediar lo
 * disfrazaría de gama alta.
 */
export const CAPACIDAD = (() => {
    // 2 hilos → 0, 8 hilos o más → 1.
    const porHilos = Math.max(0, Math.min(1, (NUCLEOS - 2) / 6));
    // Sin dato de memoria manda lo que sí tenemos: los hilos.
    if (MEMORIA_GB == null) return porHilos;
    // 2 GB → 0, 8 GB o más → 1.
    const porMemoria = Math.max(0, Math.min(1, (MEMORIA_GB - 2) / 6));
    return Math.min(porHilos, porMemoria);
})();

/** Interpola entre el valor de gama baja y el de gama alta según CAPACIDAD. */
const escalar = (bajo, alto) => Math.round(bajo + (alto - bajo) * CAPACIDAD);

/**
 * Workers del pool. Uno menos que los hilos, con techo por capacidad: el hilo
 * principal (React, MapLibre, las tres capas de Three.js) también necesita el
 * suyo.
 */
//
// Con techo en la MITAD de los hilos, no en todos menos uno. En el log del
// usuario (8 hilos, pool de 6 que crecía a 7) el mapa caía a 6-7 fps mientras
// llegaban chunks: además de estos workers corren los de MapLibre (teselas
// vectoriales y terreno), el hilo principal y el proceso de GPU — con 7 de 8
// hilos ocupados por los árboles, el cuadro esperaba turno de CPU. Desde que
// el worker lee el dosel crudo con caché de ancestros, un chunk cuesta del
// orden de 2-20 ms y la mitad de los hilos sobra.
const MITAD_HILOS = Math.max(2, Math.floor(NUCLEOS / 2));
export const WORKERS = Math.max(2, Math.min(MITAD_HILOS - 1, escalar(2, 4)));

/**
 * Hasta dónde puede CRECER el pool bajo ráfaga sostenida. `WORKERS` es el
 * arranque, no el techo: en reposo sobran, y crear workers de más desde el
 * primer segundo cuesta memoria (cada uno arranca su propio módulo y su
 * propia caché de dosel) para un trabajo que casi nunca llega en ráfaga.
 *
 * Interpolado por CAPACIDAD igual que todo lo demás, y no saltando de golpe
 * a `min(8, NUCLEOS − 1)`: con ese salto, un móvil de 8 hilos y 4 GB
 * (capacidad 0.33) pasaba de arrancar con 3 workers a poder tener 7 — más del
 * doble, en el aparato que menos lo aguanta. Interpolando, el margen de
 * crecimiento es proporcional a lo que el equipo aguanta.
 *
 * Y sale gratis la regla de "con memoria escasa no se crece": con 2 GB la
 * capacidad es 0, así que esto devuelve exactamente `WORKERS` y el pool queda
 * fijo. No hace falta un caso especial para eso — sería una segunda regla
 * diciendo lo mismo, y de las dos solo una se acordaría de actualizarse.
 */
export const WORKERS_TOPE = Math.max(WORKERS, escalar(WORKERS, Math.min(6, MITAD_HILOS)));

/**
 * Trabajos EN VUELO a la vez. Es la contrapresión: cuántas peticiones nuevas
 * puede tener el motor pedidas sin respuesta. Dos por worker en gama baja,
 * tres en gama alta — más cola no llega antes, solo ocupa memoria y se
 * invalida con el siguiente gesto de cámara.
 */
export const EN_VUELO_MAX = WORKERS * escalar(2, 3);

/**
 * Chunks que se CONSIDERAN a la vez (techo de dibujo, no de trabajo: el
 * trabajo lo raciona EN_VUELO_MAX). Con más memoria caben más instancias vivas
 * sin que la GPU empiece a perder el contexto.
 */
export const CHUNKS_A_LA_VEZ = escalar(16, 64);

// ── Presupuesto de RAM, en BYTES, no en entradas ────────────────────────
//
// Reportado: "la memoria no se libera, conforme me muevo y me alejo todo sigue
// mega lento, tengo que forzar un Ctrl+Shift+R para que se liberen recursos".
//
// Los topes eran número de ENTRADAS por caché, y nadie los sumaba:
//
//   · Superficies de dosel: 300 entradas × 262 KB (Float32 de 256×256) en
//     CADA worker × 7 workers ≈ 550 MB.
//   · Árboles calculados en el hilo principal: 600 chunks × ~512 árboles ×
//     ~350 B por árbol ≈ 107 MB.
//
// Navegando se llenaban todas, y a ~650 MB la pestaña entra en presión de
// memoria: el recolector corre sin parar y todo va a tirones. Recargar lo
// arreglaba porque vaciaba las cachés. No era una fuga: eran topes que, sumados,
// no cabían.
//
// Ahora el presupuesto es de la PESTAÑA entera y se reparte: primero se decide
// cuánta RAM se permite en total según el aparato, y de ahí salen los topes.

/** RAM total que el motor de árboles se permite retener en cachés. */
// Bajado de 48-220 a 32-96 MB cuando recalcular dejó de ser caro. Los topes
// se pusieron cuando un chunk tardaba 5-8 s en llegar (superficie de dosel por
// la cola compartida): valía la pena guardar 395 000 árboles para no repetir.
// Con el dosel crudo un chunk cuesta 20-100 ms (medido en la cadena completa),
// y el pulso del usuario mostraba las cachés siempre topadas — "no se libera".
// 96 MB guardan 2-4 vistas enteras; lo demás se suelta por LRU.
export const PRESUPUESTO_RAM_MB = escalar(32, 96);

// Bytes de una superficie de dosel: Float32Array de 256×256.
const BYTES_SUPERFICIE = 256 * 256 * 4;
// Bytes aproximados de un árbol calculado en memoria: el objeto con sus ~10
// campos numéricos más lo derivado que la capa le cuelga (arbolesCapa3d.js).
export const BYTES_POR_ARBOL = 350;

/** Árboles calculados que se retienen en el hilo principal (60 % del
 *  presupuesto): relleno de lo ya visto y caché de chunks. */
export const TOPE_ARBOLES_MEMORIA = Math.floor((PRESUPUESTO_RAM_MB * 0.6 * 1024 * 1024) / BYTES_POR_ARBOL);

/** Entradas de las cachés EN MEMORIA por chunk. Ya no es el límite que manda
 *  (lo es TOPE_ARBOLES_MEMORIA, en árboles); queda como red para chunks
 *  vacíos, que no pesan pero sí ocupan clave. */
export const TOPE_CACHE_MEMORIA = escalar(120, 600);

/** Superficies de dosel por WORKER (40 % del presupuesto, repartido entre el
 *  máximo de workers que el pool puede llegar a tener). */
export const TOPE_CACHE_DOSEL = Math.max(16, Math.floor(
    (PRESUPUESTO_RAM_MB * 0.4 * 1024 * 1024) / BYTES_SUPERFICIE / Math.max(1, WORKERS_TOPE),
));

/** Entradas de la caché PERSISTENTE (IndexedDB). Es disco, no RAM, así que
 *  puede ser mucho más generosa — pero en un equipo con poca memoria también
 *  suele haber poco disco libre. */
export const TOPE_CACHE_DISCO = escalar(300, 1500);

/** Resumen para el pulso de perfLog: sin esto no hay forma de saber en qué
 *  gama se clasificó el aparato del usuario cuando reporta algo. */
export const resumenCapacidad = () => (
    `cap ${CAPACIDAD.toFixed(2)} (hilos ${NUCLEOS}, mem ${MEMORIA_GB ?? 'n/d'})`
    + ` → workers ${WORKERS}${WORKERS_TOPE > WORKERS ? `..${WORKERS_TOPE}` : ' (fijo)'}`
    + `, enVuelo ${EN_VUELO_MAX}, chunks ${CHUNKS_A_LA_VEZ}`
    + `, RAM ${PRESUPUESTO_RAM_MB} MB (árboles ${TOPE_ARBOLES_MEMORIA}, dosel ${TOPE_CACHE_DOSEL}/worker), disco ${TOPE_CACHE_DISCO}`
);
