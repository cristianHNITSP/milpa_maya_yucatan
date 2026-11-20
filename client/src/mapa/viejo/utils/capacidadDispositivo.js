import { EQUIPO, puntajeGpu, puntajeMemoria, puntajeCpu } from '../../../lib/equipo.js';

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
// Lo que se sabe del equipo (y de dónde sale cada dato) vive en lib/equipo.js; aquí solo se dimensiona.
const NUCLEOS_INFORMADOS = EQUIPO.hilos.valor ?? 4;
// Memoria IMPLAUSIBLE (< 1 GB) = escudo antihuella mintiendo (Brave): lib/equipo.js ya la descarta.
const MEMORIA_CRUDA = navigator.deviceMemory ?? null;
const MEMORIA_GB = EQUIPO.memoriaGB.valor;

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

// La prueba de CPU (400 000 vueltas fijas: medida igual en Chromium, WebKit y Firefox, ~2 ms a velocidad plena,
// 4.1 con la CPU frenada ×2, 9 ×4, 13.7 ×6, 23.2 ×10) y la estimación de núcleos se hacen UNA vez en
// lib/equipo.js; aquí se toman de ahí (y se reexportan las funciones puras para quien las importaba de aquí).
export { nucleosEstimados, puntajeGpu, puntajeCpu, puntajeHilos, puntajeMemoria } from '../../../lib/equipo.js';
export const MS_CPU = EQUIPO.msCpu.valor;
export const NUCLEOS = EQUIPO.nucleos.valor ?? NUCLEOS_INFORMADOS;

// Regla del usuario (2026-11-19): nada de clases de aparato; todo por lo que el equipo INFORMA y por el estrés que se
// MIDE (mapa/recursos.js), y lo que no se informa es el PEOR caso. Si no se informa, antes de rendirse se mira la
// ficha conocida (lib/equiposConocidos.json: iPhone/iPad por pantalla y versión, con tope 0.7).
const FICHA = EQUIPO.ficha.valor?.nivel ?? null;
const oPeor = (v) => v ?? FICHA ?? 0;

// ── La GPU ──────────────────────────────────────────────────────────────
// Se lee en la prueba única de lib/equipo.js (antes había aquí otra, con su propio contexto WebGL). Reportado
// en su día: una laptop con RTX 4050 dibujaba con la integrada (Chrome elige); quien dibuja es la GPU.
export const GPU_RENDERER = EQUIPO.gpu.valor;
// Por su nombre (puntajeGpu); enmascarada (Safari) o desconocida → ficha o peor caso; por software → 0.
export const PUNTAJE_GPU = EQUIPO.sinGpu ? 0 : oPeor(EQUIPO.puntajeGpu.valor); void puntajeGpu;

/**
 * Capacidad de CÁLCULO (procesador y memoria): de ella cuelgan los workers,
 * las cachés y la RAM retenida. El MÍNIMO: un equipo rápido con 2 GB sigue limitado por la memoria.
 */
export const CAPACIDAD_CPU = Math.min(puntajeCpu(MS_CPU) ?? 0, oPeor(puntajeMemoria(MEMORIA_GB)));

// ── Lo que el aparato demostró: las pérdidas del lienzo ─────────────────
//
// El nombre de la GPU no dice cuánta memoria de video le deja el navegador a
// la página. En Android el proceso de GPU se queda sin ella y se lleva el
// lienzo del mapa ("el navegador se llevó el dibujo", pantalla que se
// oscurece un instante), mientras que un iPhone con lo mismo aguanta. La
// única medida fiable es que ya pasó: cada pérdida real se anota aquí y baja
// la capacidad de dibujo de las cargas siguientes (resolución, árboles,
// chunks, teselas en caché). Caduca a los 3 días: un mal rato no condena al
// aparato para siempre.
const CLAVE_PERDIDAS = 'simdes.lienzo.perdidas';
const VENTANA_PERDIDAS_MS = 3 * 24 * 3600 * 1000;
function perdidasRecientes() {
    try {
        const ahora = Date.now();
        const lista = JSON.parse(localStorage.getItem(CLAVE_PERDIDAS) ?? '[]');
        return Array.isArray(lista) ? lista.filter((t) => ahora - t < VENTANA_PERDIDAS_MS) : [];
    } catch { return []; }
}
/** Cuántas veces se perdió el lienzo del mapa en los últimos 3 días. */
export const perdidasLienzo = () => perdidasRecientes().length;
export function anotarPerdidaLienzo() {
    try {
        localStorage.setItem(CLAVE_PERDIDAS, JSON.stringify([...perdidasRecientes(), Date.now()].slice(-5)));
    } catch { /* modo privado: sin memoria, sin rebaja */ }
}
/** 1 sin pérdidas, 0.6 con una, 0.35 con dos o más. */
export function factorPerdidas() {
    return [1, 0.6, 0.35][Math.min(2, perdidasLienzo())];
}
/** La capacidad de dibujo AHORA (la constante se fijó al cargar la página). */
export const gpuEfectiva = () => (PUNTAJE_GPU ?? CAPACIDAD_CPU) * factorPerdidas();

/**
 * Capacidad de DIBUJO: de ella cuelga cuánto se pinta (árboles, plantas,
 * chunks a la vista, teselas retenidas en GPU, calidad visual). Sin GPU
 * conocida se asume a la par del procesador: en un iPhone el chip gráfico es
 * de la misma generación que la CPU que sí se midió.
 */
export const CAPACIDAD_GPU = (PUNTAJE_GPU ?? CAPACIDAD_CPU) * factorPerdidas();

/**
 * Un solo número de 0 a 1 que resume "cuánto aguanta este aparato": el menor
 * de los dos. Lo usan las animaciones de la interfaz (utils/movimiento.js).
 */
export const CAPACIDAD = Math.min(CAPACIDAD_CPU, CAPACIDAD_GPU);

/** Interpola entre el valor de gama baja y el de gama alta según `cap`. */
const escalarCon = (cap, bajo, alto) => Math.round(bajo + (alto - bajo) * cap);
const escalar = (bajo, alto) => escalarCon(CAPACIDAD_CPU, bajo, alto);
const escalarDibujo = (bajo, alto) => escalarCon(CAPACIDAD_GPU, bajo, alto);

/**
 * Cuánta MEMORIA aguanta, aparte de lo rápido que corre. Un iPhone 13 es
 * gama alta por su chip y recibía los presupuestos de memoria más grandes
 * (172 565 árboles en RAM, 5 niveles de teselas por fuente), pero Safari no
 * informa la RAM e iOS mata la pestaña con mucho menos margen que una
 * computadora: "Se volvió a cargar la página debido a que un problema ocurrió
 * varias veces" al alternar vistas y acercar/alejar rápido (reportado
 * 2026-10-06). Sin dato de RAM, un teléfono cuenta como uno de ~4 GB.
 */
// iPhone/iPad (Safari no informa la RAM): COMO SI TUVIERA 2 GB (pedido
// 2026-10-06, tras ver la pestaña morir otra vez): presupuestos de memoria
// al mínimo —32 MB de árboles, 2 niveles de teselas—. Otro teléfono sin
// dato, como uno de ~4 GB.
// ── Teléfonos ANTIGUOS: modo ligero, como de 1 GB ─────────────────────────
// Pedido (2026-10-06): "si es un iPhone X o inferior, dejar el consumo de RAM
// a 1 GB y no usar todos sus núcleos ni workers; iPhone 13 en adelante, el
// flujo normal de 2 GB; lo mismo en Android". El navegador no dice el
// modelo, así que se deduce:
//   · iPhone: iOS 16 o menos (el iPhone X y anteriores no pasan de ahí), o
//     un procesador lento en la prueba de arranque (A11 y anteriores).
//   · Android: 2 GB o menos informados, o un procesador muy lento.
// Ya no se deduce el «antiguo» por modelo: ARRANCA BAJO quien al cargar tiene poca capacidad conocida (o no se
// sabe: peor caso). Solo decide los presupuestos FIJOS al cargar (workers, cachés, plantas, trozos), que no se
// pueden cambiar sin recargar; lo que sí puede, lo decide en vivo mapa/recursos.js. 0.25 y no 0.5: una
// computadora con integrada modesta (Radeon 610M = 0.5) no es un teléfono viejo.
// `?gama=baja` en la dirección lo fuerza (pruebas con el arnés: simula el equipo más limitado).
const FORZADA_BAJA = typeof location !== 'undefined' && new URLSearchParams(location.search).get('gama') === 'baja';
export const ARRANCA_BAJO = FORZADA_BAJA || CAPACIDAD < 0.25;
// Windows se queda con 3-4 GB para sí: 8 GB informados son ~5 libres para el
// navegador (en Linux, ~6-7). Se descuentan 3 al repartir la memoria.
const ES_WINDOWS = /Windows/.test(UA);
export const MEMORIA_SUPUESTA_GB = ARRANCA_BAJO ? 1
    : (MEMORIA_GB != null ? Math.max(1, MEMORIA_GB - (ES_WINDOWS ? 3 : 0)) : (APPLE_TACTIL ? 2 : null));
export const CAPACIDAD_MEMORIA = Math.min(
    CAPACIDAD,
    MEMORIA_SUPUESTA_GB != null ? puntajeMemoria(MEMORIA_SUPUESTA_GB) : (ES_TELEFONO ? 0.35 : 1),
);
// Un equipo antiguo baja de "gama baja": la MITAD del valor más bajo (el
// puntaje de memoria ya es 0 desde 2 GB y no distingue 1 GB de 2).
// SIMDES (client): UN solo perfil de memoria, el BAJO, para todos (pedido: «que ocupe lo mínimo; que
// jale en aparatos de 1 GB»). Antes crecía con la RAM que el aparato dice tener: en la computadora
// los workers de árboles llegaban a ~47 MB de cachés de dosel tras un recorrido (medido); el dosel
// se vuelve a leer del .pmtiles local en milisegundos, así que guardarlo tanto no ganaba nada.
const escalarMemoria = (bajo) => (ARRANCA_BAJO ? Math.max(1, Math.round(bajo / 2)) : bajo);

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
// Antiguo: dos y nunca más (pedido: "no usar todos sus núcleos").
export const WORKERS = ARRANCA_BAJO ? 2 : Math.max(2, Math.min(MITAD_HILOS - 1, escalar(2, 4)));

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
// SIMDES (client): techo de 3 por MEMORIA (cada worker de árboles retiene ~10 MB entre JS y búferes;
// en un teléfono de 8 núcleos el pool llegaba a 4-6).
export const WORKERS_TOPE = ARRANCA_BAJO ? WORKERS : Math.min(3, Math.max(WORKERS, escalar(WORKERS, Math.min(6, MITAD_HILOS))));

/**
 * Workers de MapLibre (teselas vectoriales, sombreado). MapLibre 5 usa UNO
 * fuera de Safari: en Mérida cada tesela z14-15 trae decenas de miles de
 * edificios, calles, rótulos y agua, y al alejar entran decenas de golpe —
 * perfilado, 12.3 s de CPU en ese único worker en 25 s de alejamiento,
 * mientras los de árboles quedaban ociosos. Uno por cada cuatro hilos
 * (4 → 1, 8 → 2, 12+ → 3), y uno solo con memoria escasa: cada worker carga
 * su copia del estilo y de las teselas en proceso.
 */
export const WORKERS_MAPLIBRE = CAPACIDAD_CPU === 0 || ARRANCA_BAJO ? 1 : Math.max(1, Math.min(3, Math.floor(NUCLEOS / 4)));

/**
 * Trabajos EN VUELO a la vez. Es la contrapresión: cuántas peticiones nuevas
 * puede tener el motor pedidas sin respuesta. Dos por worker en gama baja,
 * tres en gama alta — más cola no llega antes, solo ocupa memoria y se
 * invalida con el siguiente gesto de cámara.
 */
export const EN_VUELO_MAX = WORKERS * (ARRANCA_BAJO ? 1 : escalar(2, 3));

/**
 * Chunks que se CONSIDERAN a la vez (techo de dibujo, no de trabajo: el
 * trabajo lo raciona EN_VUELO_MAX). Con más memoria caben más instancias vivas
 * sin que la GPU empiece a perder el contexto.
 */
export const CHUNKS_A_LA_VEZ = ARRANCA_BAJO ? 8 : escalarDibujo(16, 64);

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
export const PRESUPUESTO_RAM_MB = escalarMemoria(32, 96);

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
export const TOPE_CACHE_MEMORIA = escalarMemoria(120, 600);

/** Superficies de dosel por WORKER (40 % del presupuesto, repartido entre el
 *  máximo de workers que el pool puede llegar a tener). */
// SIMDES (client): piso de 8 (antes 16): medido, los dos workers retenían ~25 MB de dosel y máscaras.
export const TOPE_CACHE_DOSEL = Math.max(8, Math.floor(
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
export const NIVELES_CACHE_TESELAS = escalarMemoria(2, 5);

/**
 * Plantas de cultivo con modelo 3D a la vez (utils/cultivosCapa3d.js). Cada
 * una son 90-150 triángulos: 3 000 son ~400 k en gama baja, 12 000 ~1.7 M en
 * gama alta. Las de más allá se dibujan como tramos de surco.
 */
export const PLANTAS_CERCA = ARRANCA_BAJO ? 1500 : escalarDibujo(3000, 12000);

/** Plantas con modelo SIMPLE (6-12 triángulos) en la vista media: toda la
 *  parcela, si cabe. Más allá de esto la parcela se dibuja con tramos. */
export const PLANTAS_MEDIA = ARRANCA_BAJO ? 12000 : escalarDibujo(25000, 80000);

/**
 * Parcelas con riego en 3D a la vez (MapaVivo, `revisarRiego3d`): las más cercanas. Cada una trae sus
 * aspersores, tubos y goteros: con varias parcelas grandes juntas, un teléfono viejo se calentaba.
 */
export const PARCELAS_RIEGO_3D = ARRANCA_BAJO ? 3 : escalarDibujo(4, 8);

/**
 * Lado (m) de los trozos del riego (aspersores, agua, tubos). Más grande = menos llamadas de dibujo
 * (cada trozo son varias mallas) pero menos culling: en gama baja se prefiere menos llamadas.
 */
// Solo para lo FIJO al cargar (tamaño de los trozos). Dormir el agua y el viento se decide EN VIVO con la holgura
// (mapa/recursos.js): un equipo que arrancó bajo pero demuestra que aguanta, anima; uno que se ahoga, duerme.
export const RIEGO_GAMA_BAJA = ARRANCA_BAJO;
export const CELDA_RIEGO_M = RIEGO_GAMA_BAJA ? 256 : 128;

/**
 * Tope de trozos por familia del riego: cada trozo es al menos una llamada de dibujo (los aspersores,
 * varias). Con la celda fija, varias parcelas grandes juntas daban 33-110 llamadas (contra 38 de antes
 * de partir en trozos). La celda crece hasta que la caja de lo dibujado cabe en este número de trozos:
 * de cerca se sigue descartando lo que no se ve, y las llamadas quedan acotadas.
 */
export const TOPE_TROZOS = RIEGO_GAMA_BAJA ? 6 : 12;
/**
 * Rejilla para repartir puntos [x, z] en trozos: lado ≥ `base`, como mucho TOPE_TROZOS celdas sobre su
 * caja (alineada a la esquina de la caja). Devuelve la clave de la celda de un punto.
 */
export function rejillaPara(base, puntos, tope = TOPE_TROZOS) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of puntos) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    const w = Math.max(x1 - x0, 1e-3), h = Math.max(z1 - z0, 1e-3);
    let c = base;
    while (Math.ceil(w / c) * Math.ceil(h / c) > tope) c *= 1.25;
    return (x, z) => `${Math.floor((x - x0) / c)},${Math.floor((z - z0) / c)}`;
}

/** Goteros dibujados como modelo (todas las parcelas juntas); el resto se lee como cinta. */
export const GOTEROS_MAX = ARRANCA_BAJO ? 2500 : escalarDibujo(4000, 8000);

/** Entradas de la caché PERSISTENTE (IndexedDB). Es disco, no RAM, así que
 *  puede ser mucho más generosa — pero en un equipo con poca memoria también
 *  suele haber poco disco libre. */
export const TOPE_CACHE_DISCO = escalar(300, 1500);

/** Resumen para el pulso de perfLog: sin esto no hay forma de saber en qué
 *  gama se clasificó el aparato del usuario cuando reporta algo. */
export const resumenCapacidad = () => (
    `cap ${CAPACIDAD.toFixed(2)} [cálculo ${CAPACIDAD_CPU.toFixed(2)}, dibujo ${CAPACIDAD_GPU.toFixed(2)}]`
    + ` · memoria ${MEMORIA_SUPUESTA_GB ?? 'n/d'} GB${ARRANCA_BAJO ? ' (arranca bajo: modo ligero)' : ''}`
    + ` · mapa oculto ${mantenerMapaOculto() ? 'vivo' : 'se suelta'}`
    + ` (bucle ${MS_CPU == null ? 'n/d' : `${MS_CPU.toFixed(1)} ms`}`
    + `, hilos ${NUCLEOS}${NUCLEOS !== NUCLEOS_INFORMADOS ? ` (el navegador informa ${NUCLEOS_INFORMADOS})` : ''}`
    + `, mem ${MEMORIA_GB ?? 'n/d'}${MEMORIA_CRUDA != null && MEMORIA_GB == null ? ` (informa ${MEMORIA_CRUDA}, implausible)` : ''}`
    + `${MEMORIA_CRUDA == null && typeof window !== 'undefined' && window.isSecureContext === false ? ' — página sin HTTPS: el navegador oculta la memoria' : ''}`
    + `, GPU ${PUNTAJE_GPU == null ? 'n/d' : PUNTAJE_GPU.toFixed(2)})`
    + ` → workers ${WORKERS}${WORKERS_TOPE > WORKERS ? `..${WORKERS_TOPE}` : ' (fijo)'} + MapLibre ${WORKERS_MAPLIBRE}`
    + `, enVuelo ${EN_VUELO_MAX}, chunks ${CHUNKS_A_LA_VEZ}`
    + `, RAM ${PRESUPUESTO_RAM_MB} MB (árboles ${TOPE_ARBOLES_MEMORIA}, dosel ${TOPE_CACHE_DOSEL}/worker), disco ${TOPE_CACHE_DISCO}`
    + `, caché teselas ${NIVELES_CACHE_TESELAS} niveles`
    + `${perdidasLienzo() ? `, lienzo perdido ${perdidasLienzo()}× en 3 días (dibujo ×${factorPerdidas()})` : ''}`
);

// ── ¿Se puede tener DOS mapas vivos a la vez? ─────────────────────────────
//
// Abrir el detalle de una parcela monta su propio mapa mientras el mapa
// grande sigue vivo en su pestaña. En un iPhone eso le costaba el lienzo al
// detalle: iOS se quedaba sin memoria y mataba el contexto WebGL (registrado
// en producción, 2026-10-05: 172 565 árboles en memoria, 2 pérdidas en 3
// días). Pedido: mantener vivo el mapa grande solo en equipos con RAM de
// sobra; en los demás, soltarlo y rearmarlo al volver (tarda unos segundos).
//
// Más ESTRICTO (2026-10-06, pedido: "una laptop con 8 GB y un Ryzen 3 7000
// es gama baja; 8 GB en Windows no es lo mismo que en Linux; sé más sensible
// con el procesador"). Hacen falta las TRES cosas:
//   · Memoria: 8 GB informados (el tope que da el navegador: "8 o más"), y
//     NUNCA en Windows con 8 —el sistema se come 3-4 GB y el navegador ya
//     no tiene de sobra—. Sin dato (Safari, Firefox), no: no se sabe.
//   · Procesador: 8 hilos o más y el bucle de arranque rápido (CPU ≥ 0.8).
//   · Gráfica: dedicada o integrada de las buenas (GPU ≥ 0.75). Una
//     integrada de gama baja (Radeon 610M, Intel UHD) no llega.
// Teléfonos, nunca. Y si este equipo perdió el lienzo hace poco, tampoco.
// En la duda, se suelta: rearmar cuesta unos segundos; quedarse sin
// memoria cuesta la pestaña.
export function mantenerMapaOculto() {
    if (ES_TELEFONO || perdidasLienzo() > 0) return false;
    if (MEMORIA_GB == null || MEMORIA_GB < 8 || ES_WINDOWS) return false;
    return NUCLEOS >= 8 && CAPACIDAD_CPU >= 0.8 && (PUNTAJE_GPU ?? 0) >= 0.75;
}
