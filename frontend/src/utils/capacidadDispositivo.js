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
//   · `navigator.hardwareConcurrency` — hilos. Existe en todos lados, pero NO
//     es de fiar hacia abajo: WebKit lo topa en iOS y los escudos antihuella
//     (Brave, Firefox con `resistFingerprinting`) lo falsean en cualquier
//     sistema. Ver el bloque de abajo: por debajo de 5 se mide.
//   · `navigator.deviceMemory` — GB, REDONDEADO a {0.25, 0.5, 1, 2, 4, 8}.
//     No existe en Firefox ni en Safari/iOS. Sin dato NO es "poca memoria":
//     es "no se sabe", y entonces manda el otro indicador. Tratarlo como 4
//     degradaba a gama media a cualquier equipo en esos navegadores.
//   · El uso de CPU no se puede medir desde el navegador, y no lo va a haber.
//     Lo que sí se mide son los bloqueos del hilo principal — eso vive en
//     perfLog.js, no aquí.
const NUCLEOS_INFORMADOS = navigator.hardwareConcurrency ?? 4;
// Memoria IMPLAUSIBLE = escudo antihuella mintiendo, no un aparato de 256 MB.
// Brave "farblea" `deviceMemory` con su escudo y puede devolver 0.25 o 0.5 en
// un equipo de 16 GB; ningún teléfono capaz de abrir esta app tiene menos de
// 1 GB. Por debajo de eso el dato no se usa: manda el otro indicador.
const MEMORIA_CRUDA = navigator.deviceMemory ?? null;
const MEMORIA_GB = MEMORIA_CRUDA != null && MEMORIA_CRUDA >= 1 ? MEMORIA_CRUDA : null;

// ── Los hilos informados MIENTEN, y no solo en iPhone ───────────────────
//
// Reportado: "sigue detectando mi iPhone 13 como gama baja; estaba usando
// Brave y es posible que en Safari también — hazlo multiplataforma para que
// eso no pase: Brave, Safari, Chrome, Edge".
//
// `navigator.hardwareConcurrency` se topa o se falsea en varios sitios a la
// vez, y por motivos distintos:
//
//   · WebKit (Safari, y CUALQUIER navegador en iOS —Brave, Chrome y Edge de
//     iPhone son WebKit por obligación de la App Store—) informa 2 o 4 en
//     todo iPhone y iPad, sea cual sea el chip, para que no se identifique el
//     aparato.
//   · Los escudos antihuella lo alteran a propósito: Brave devuelve 2 en modo
//     estricto y un valor con ruido en el normal, en ESCRITORIO y en Android
//     igual. Firefox con `resistFingerprinting` informa 2.
//
// Así que el número informado no es el de núcleos: es un TECHO cuando es
// grande y una mentira cuando es pequeño. Por eso, en cuanto baja de 5, se
// MIDE — en cualquier navegador y cualquier sistema, no solo en Apple. Con 5
// o más nadie está topando nada y no vale la pena gastar milisegundos al
// arrancar.
const UA = navigator.userAgent ?? '';
const APPLE_TACTIL = /iPhone|iPad|iPod/.test(UA)
    || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1);
// Un teléfono no tiene 8 núcleos grandes por mucho que corra rápido: el A15
// del iPhone 13 son 6 (2 de rendimiento + 4 de eficiencia). El tope evita que
// un móvil rápido pida el presupuesto de un escritorio.
const ES_TELEFONO = APPLE_TACTIL || /Android|Mobile/.test(UA);

// Trabajo FIJO, tiempo medido: 400 000 vueltas de coma flotante. Se eligió
// fijo (y no "cuántas vueltas caben en N ms") porque el reloj de WebKit tiene
// resolución de 1 ms —medido: `performance.now()` avanza de milisegundo en
// milisegundo— y un presupuesto corto se cuantiza hasta un 25 %. Con trabajo
// fijo, el caso más rápido ya tarda más de 2 ms y el más lento decenas.
const VUELTAS = 400000;
function msBucleFijo() {
    let x = 0.5, acc = 0;
    const arr = new Float64Array(256);
    const t0 = performance.now();
    for (let i = 0; i < VUELTAS; i++) {
        x = (x * 3.9) * (1 - x);
        arr[i & 255] = Math.sqrt(x * i + 1);
        acc += arr[(i * 7) & 255] * 0.5;
    }
    return acc > 0 ? performance.now() - t0 : Infinity;
}

/**
 * El motor de JavaScript NO cambia esta medida — comprobado, no supuesto.
 *
 * Hubo aquí un factor de corrección de 4.2 para WebKit, sacado de una primera
 * calibración que decía que el mismo equipo tardaba 2.7 ms en Chromium y
 * 11.4 en WebKit. Era mentira: ese medidor contaba VUELTAS DENTRO DE UN
 * PRESUPUESTO DE TIEMPO, con un `performance.now()` por lote, y el reloj de
 * WebKit y el de Firefox avanzan de milisegundo en milisegundo (medido) — o
 * sea que estaba midiendo la resolución del reloj, no el procesador.
 *
 * Medido contra ESTA función (400 000 vueltas, tiempo medido, la mejor de
 * cinco tras calentar), sobre la misma máquina de 8 hilos:
 *
 *     Chromium 2.0 ms · WebKit 2.0 ms · Firefox 2.0 ms
 *
 * Los tres iguales. Y con la CPU frenada, que es el eje que sí importa:
 * ×2 → 4.1 ms, ×4 → 9.0, ×6 → 13.7, ×10 → 23.2.
 *
 * Por eso no hay factor por motor ni hace falta olfatear el navegador: lo que
 * se mide es el procesador. Si alguien vuelve a ver una diferencia enorme
 * entre motores, que sospeche primero de su medidor.
 */

/**
 * Núcleos estimados a partir de lo que tardó el bucle. Pura: la prueba de
 * mesa la llama con medidas sintéticas
 * (`__pruebas__/capacidad_dispositivo.check.mjs`).
 *
 * Los cortes salen de la calibración de arriba: 2.0 ms a velocidad plena,
 * 4.1 con la CPU frenada ×2, 9.0 ×4, 13.7 ×6 y 23.2 ×10.
 */
export function nucleosEstimados(msNormalizado, informados, esTelefono) {
    const techo = esTelefono ? 6 : 8;
    let estimados;
    if (msNormalizado <= 4) estimados = 8;
    else if (msNormalizado <= 8) estimados = 6;
    else if (msNormalizado <= 16) estimados = 4;
    else estimados = informados; // de verdad va lento: lo informado ya es suficiente
    // Nunca POR DEBAJO de lo informado: si el navegador dice 4 y la medida
    // sale peor, el que se queda corto es el medidor (contención al arrancar).
    return Math.max(informados, Math.min(techo, estimados));
}

/** La MEJOR de varias medidas: la más rápida es la que menos contención tuvo. */
function medirCpu() {
    // Calentar el JIT: la PRIMERA medida es el intérprete. Medido en
    // Chromium 5.2 ms contra 2.0 ya compilado, y en WebKit 7.0 contra 2.0.
    msBucleFijo();
    let mejor = Infinity;
    const t0 = performance.now();
    for (let i = 0; i < 3; i++) {
        mejor = Math.min(mejor, msBucleFijo());
        // Ya se sabe que es rápido, o ya se gastó demasiado en averiguarlo:
        // en un aparato lento cada pasada cuesta decenas de ms y esto corre
        // al arrancar, con la pantalla todavía en blanco.
        if (mejor <= 4 || performance.now() - t0 > 60) break;
    }
    return mejor;
}

// Se mide la MEJOR de tres pasadas, no la primera ni la media: al arrancar,
// el hilo principal comparte CPU con React, MapLibre y los workers, y una
// medida solo puede salir PEOR por contención, nunca mejor.
// Sin DOM (pruebas de mesa en Node) no se mide: ahí `navigator` es un doble
// y el bucle mediría esta máquina, no el aparato del perfil que se prueba.
export const MS_CPU = (NUCLEOS_INFORMADOS > 4 || typeof document === 'undefined') ? null : (() => {
    try { return medirCpu(); } catch { return null; }
})();

export const NUCLEOS = MS_CPU == null
    ? NUCLEOS_INFORMADOS
    : nucleosEstimados(MS_CPU, NUCLEOS_INFORMADOS, ES_TELEFONO);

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
 * Workers de MapLibre (teselas vectoriales, sombreado). MapLibre 5 usa UNO
 * fuera de Safari: en Mérida cada tesela z14-15 trae decenas de miles de
 * edificios, calles, rótulos y agua, y al alejar entran decenas de golpe —
 * perfilado, 12.3 s de CPU en ese único worker en 25 s de alejamiento,
 * mientras los de árboles quedaban ociosos. Uno por cada cuatro hilos
 * (4 → 1, 8 → 2, 12+ → 3), y uno solo con memoria escasa: cada worker carga
 * su copia del estilo y de las teselas en proceso.
 */
export const WORKERS_MAPLIBRE = CAPACIDAD === 0 ? 1 : Math.max(1, Math.min(3, Math.floor(NUCLEOS / 4)));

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

/**
 * Niveles de zoom de teselas que MapLibre guarda FUERA de vista, por fuente
 * (`maxTileCacheZoomLevels`, 5 por defecto). No es una fuga —medido 8 vueltas
 * Mérida↔Progreso: el heap se estabiliza en ~70 MB— pero es memoria de GPU: a
 * la octava vuelta había 726 teselas guardadas, 89 de ellas de sombreado, y
 * cada una retiene su textura de relieve, su framebuffer y su profundidad
 * (~0.8 MB). En una tarjeta vieja eso es lo que precede a "WebGL context was
 * lost". Gama baja guarda 2 niveles; gama alta, los 5 de MapLibre.
 */
export const NIVELES_CACHE_TESELAS = escalar(2, 5);

/**
 * Plantas de cultivo con modelo 3D a la vez (utils/cultivosCapa3d.js). Cada
 * una son 90-150 triángulos: 3 000 son ~400 k en gama baja, 12 000 ~1.7 M en
 * gama alta. Las de más allá se dibujan como tramos de surco.
 */
export const PLANTAS_CERCA = escalar(3000, 12000);

/** Plantas con modelo SIMPLE (6-12 triángulos) en la vista media: toda la
 *  parcela, si cabe. Más allá de esto la parcela se dibuja con tramos. */
export const PLANTAS_MEDIA = escalar(25000, 80000);

/** Entradas de la caché PERSISTENTE (IndexedDB). Es disco, no RAM, así que
 *  puede ser mucho más generosa — pero en un equipo con poca memoria también
 *  suele haber poco disco libre. */
export const TOPE_CACHE_DISCO = escalar(300, 1500);

/** Resumen para el pulso de perfLog: sin esto no hay forma de saber en qué
 *  gama se clasificó el aparato del usuario cuando reporta algo. */
export const resumenCapacidad = () => (
    `cap ${CAPACIDAD.toFixed(2)} (hilos ${NUCLEOS}${NUCLEOS !== NUCLEOS_INFORMADOS
        ? ` estimados de ${MS_CPU.toFixed(1)} ms de bucle, el navegador informa ${NUCLEOS_INFORMADOS}`
        : ''}, mem ${MEMORIA_GB ?? 'n/d'}${MEMORIA_CRUDA != null && MEMORIA_GB == null ? ` (informa ${MEMORIA_CRUDA}, implausible)` : ''})`
    + ` → workers ${WORKERS}${WORKERS_TOPE > WORKERS ? `..${WORKERS_TOPE}` : ' (fijo)'} + MapLibre ${WORKERS_MAPLIBRE}`
    + `, enVuelo ${EN_VUELO_MAX}, chunks ${CHUNKS_A_LA_VEZ}`
    + `, RAM ${PRESUPUESTO_RAM_MB} MB (árboles ${TOPE_ARBOLES_MEMORIA}, dosel ${TOPE_CACHE_DOSEL}/worker), disco ${TOPE_CACHE_DISCO}`
    + `, caché teselas ${NIVELES_CACHE_TESELAS} niveles`
);
