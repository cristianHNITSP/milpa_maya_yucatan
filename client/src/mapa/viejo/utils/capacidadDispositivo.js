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
//
// Se mide SIEMPRE (con navegador), no solo cuando los hilos informados son
// pocos: la velocidad del procesador es un indicador de gama por sí misma
// (`puntajeCpu`), no solo una forma de desmentir a WebKit. En un equipo
// rápido cuesta ~5 ms al arrancar (calentar + una pasada que ya sale ≤ 4).
export const MS_CPU = typeof document === 'undefined' ? null : (() => {
    try { return medirCpu(); } catch { return null; }
})();
// Para estimar núcleos, solo cuando el navegador informa pocos (ver arriba).
const MS_CPU_HILOS = NUCLEOS_INFORMADOS > 4 ? null : MS_CPU;

export const NUCLEOS = MS_CPU_HILOS == null
    ? NUCLEOS_INFORMADOS
    : nucleosEstimados(MS_CPU_HILOS, NUCLEOS_INFORMADOS, ES_TELEFONO);

// ── La GPU, que antes no se miraba ─────────────────────────────────────
//
// Reportado con log: una MSI Cyborg 15 (12 hilos, 16 GB, RTX 4050) salía en
// capacidad 1.00 y aun así iba a tirones — el pulso decía `GPU ANGLE (Intel,
// Intel(R) UHD Graphics …)`: Chrome dibujaba con la GRÁFICA INTEGRADA, y todo
// se dimensionaba como si pintara la 4050. La capacidad se calculaba solo con
// hilos y memoria; quien dibuja el mapa, los árboles y el relieve es la GPU.
//
// Se lee el nombre del renderizador de un contexto de un solo uso (pedido con
// `high-performance`, lo mismo que pide MapLibre); el recolector lo suelta.
function leerGpu() {
    if (typeof document === 'undefined') return null;
    try {
        const c = document.createElement('canvas');
        const attrs = { powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false };
        const gl = c.getContext('webgl2', attrs) || c.getContext('webgl', attrs);
        if (!gl) return null;
        let r = gl.getParameter(gl.RENDERER);
        // Chromium y Safari enmascaran RENDERER ("WebKit WebGL"); Firefox no,
        // y en Firefox pedir la extensión imprime un aviso de obsoleta.
        if (!r || /webkit webgl/i.test(r)) {
            const info = gl.getExtension('WEBGL_debug_renderer_info');
            if (info) r = gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
        }
        // SIN `loseContext()` (era el primer "WebGL context was lost" de la
        // consola, reportado): forzar la pérdida cuenta para el tope de
        // contextos que el navegador concede por página, y ya se midió que
        // agotarlo deja la página sin mapa (ver utils/webglDisponible.js, que
        // quitó lo mismo). El lienzo queda sin referencias y el recolector se
        // lleva el contexto.
        return r || null;
    } catch {
        return null;
    }
}

/**
 * Qué tan capaz es una GPU, de 0 a 1, por su nombre. `null` = no se sabe
 * (nombre enmascarado, como el "Apple GPU" de iOS, o desconocido): entonces
 * no opina y manda la CPU. Pura: la prueba de mesa la llama con nombres
 * reales (`__pruebas__/capacidad_dispositivo.check.mjs`).
 *
 * Por familias y generación, no por modelo exacto: el objetivo es separar
 * "render por software" / "integrada modesta" / "móvil de gama media" /
 * "discreta", que es lo que cambia cuánto se puede dibujar.
 */
export function puntajeGpu(renderer) {
    const r = String(renderer ?? '').toLowerCase();
    if (!r) return null;
    if (/swiftshader|llvmpipe|softpipe|basic render|software/.test(r)) return 0;
    if (/apple m\d/.test(r)) return 1;
    if (/apple/.test(r)) return null; // iOS/Safari lo enmascara: no se sabe qué chip es
    if (/nvidia|geforce|quadro|rtx|gtx/.test(r)) {
        return /geforce (mx|gt )|\bmx ?\d{3}\b|\bgt \d{3}\b/.test(r) ? 0.5 : 1;
    }
    if (/intel/.test(r)) {
        if (/\barc\b/.test(r)) return 0.85;
        if (/iris.*xe|xe graphics/.test(r)) return 0.55;
        if (/iris/.test(r)) return 0.45;
        return 0.3; // UHD / HD Graphics
    }
    if (/radeon|amd/.test(r)) {
        if (/r[79] \d{3}|hd \d{4}/.test(r)) return 0.5; // Radeon viejas (R9 200, HD 7000)
        if (/\brx\b|radeon pro/.test(r)) return 0.9;
        return 0.5; // integradas: "AMD Radeon(TM) Graphics", Vega 8
    }
    const adreno = r.match(/adreno[^0-9]*(\d{3})/);
    if (adreno) {
        const n = Number(adreno[1]);
        if (n >= 730) return 1;
        if (n >= 700) return 0.85;
        if (n >= 640) return 0.65;
        if (n >= 600) return 0.45;
        if (n >= 500) return 0.25;
        return 0.1;
    }
    if (/immortalis/.test(r)) return 0.95;
    if (/xclipse/.test(r)) return 0.8;
    const mali = r.match(/mali-g(\d{2,3})/);
    if (mali) {
        const n = Number(mali[1]);
        if (n >= 100) return 0.8;  // G710, G715, G720…
        if (n >= 76) return 0.55;  // G76, G77, G78
        if (n >= 70) return 0.35;  // G71, G72
        if (n >= 50) return 0.25;  // G51, G52, G57
        return 0.1;                // G31
    }
    if (/mali|powervr/.test(r)) return 0.15;
    return null;
}

/**
 * Velocidad del procesador, de 0 a 1, por lo que tardó el bucle fijo (ver la
 * calibración de arriba): 2.5 ms o menos → 1 (escritorio actual, A15 de un
 * iPhone 13), 12 ms o más → 0 (Helio G25 de un Redmi 9A). Pura.
 */
export const puntajeCpu = (ms) => (ms == null ? null : Math.max(0, Math.min(1, (12 - ms) / 9.5)));

/**
 * Paralelismo, de 0 a 1: 2 hilos → 0, 6 o más → 1.
 *
 * Era `(hilos − 2) / 6` con los teléfonos topados a 6 hilos: ningún teléfono
 * podía pasar de 0.67, así que un iPhone 13 era gama media POR CONSTRUCCIÓN
 * (reportado: "mi iPhone es gama alta, un 13, y lo trata como gama baja o
 * media"). Seis hilos ya alcanzan para el pool entero; más no cambia nada.
 */
export const puntajeHilos = (hilos) => Math.max(0, Math.min(1, (hilos - 2) / 4));

/** Memoria, de 0 a 1: 2 GB → 0, 8 GB (el máximo que informa Chrome) → 1. */
export const puntajeMemoria = (gb) => (gb == null ? null : Math.max(0, Math.min(1, (gb - 2) / 6)));

/** El MÍNIMO de lo que sí se sabe: un equipo de 16 hilos con 2 GB sigue
 *  limitado por la memoria, y promediar lo disfrazaría de gama alta. */
const minimoConocido = (...v) => {
    const sabidos = v.filter((x) => x != null);
    return sabidos.length ? Math.min(...sabidos) : 0.5;
};

export const GPU_RENDERER = leerGpu();
// SIMDES (client): un solo perfil, bajo, para todos (sin detectar la gráfica).
export const PUNTAJE_GPU = 0.3; void puntajeGpu;

/**
 * Capacidad de CÁLCULO (procesador y memoria): de ella cuelgan los workers,
 * las cachés y la RAM retenida.
 */
export const CAPACIDAD_CPU = 0.35; void minimoConocido;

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
const IOS_MAYOR = Number((UA.match(/OS (\d+)_\d/) ?? [])[1]) || null;
export const EQUIPO_ANTIGUO = ES_TELEFONO && (APPLE_TACTIL
    ? ((IOS_MAYOR != null && IOS_MAYOR <= 16) || CAPACIDAD_CPU < 0.45)
    : ((MEMORIA_GB != null && MEMORIA_GB <= 2) || CAPACIDAD_CPU < 0.3));
// Windows se queda con 3-4 GB para sí: 8 GB informados son ~5 libres para el
// navegador (en Linux, ~6-7). Se descuentan 3 al repartir la memoria.
const ES_WINDOWS = /Windows/.test(UA);
export const MEMORIA_SUPUESTA_GB = EQUIPO_ANTIGUO ? 1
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
const escalarMemoria = (bajo) => (EQUIPO_ANTIGUO ? Math.max(1, Math.round(bajo / 2)) : bajo);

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
export const WORKERS = EQUIPO_ANTIGUO ? 2 : Math.max(2, Math.min(MITAD_HILOS - 1, escalar(2, 4)));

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
export const WORKERS_TOPE = EQUIPO_ANTIGUO ? WORKERS : Math.min(3, Math.max(WORKERS, escalar(WORKERS, Math.min(6, MITAD_HILOS))));

/**
 * Workers de MapLibre (teselas vectoriales, sombreado). MapLibre 5 usa UNO
 * fuera de Safari: en Mérida cada tesela z14-15 trae decenas de miles de
 * edificios, calles, rótulos y agua, y al alejar entran decenas de golpe —
 * perfilado, 12.3 s de CPU en ese único worker en 25 s de alejamiento,
 * mientras los de árboles quedaban ociosos. Uno por cada cuatro hilos
 * (4 → 1, 8 → 2, 12+ → 3), y uno solo con memoria escasa: cada worker carga
 * su copia del estilo y de las teselas en proceso.
 */
export const WORKERS_MAPLIBRE = CAPACIDAD_CPU === 0 || EQUIPO_ANTIGUO ? 1 : Math.max(1, Math.min(3, Math.floor(NUCLEOS / 4)));

/**
 * Trabajos EN VUELO a la vez. Es la contrapresión: cuántas peticiones nuevas
 * puede tener el motor pedidas sin respuesta. Dos por worker en gama baja,
 * tres en gama alta — más cola no llega antes, solo ocupa memoria y se
 * invalida con el siguiente gesto de cámara.
 */
export const EN_VUELO_MAX = WORKERS * (EQUIPO_ANTIGUO ? 1 : escalar(2, 3));

/**
 * Chunks que se CONSIDERAN a la vez (techo de dibujo, no de trabajo: el
 * trabajo lo raciona EN_VUELO_MAX). Con más memoria caben más instancias vivas
 * sin que la GPU empiece a perder el contexto.
 */
export const CHUNKS_A_LA_VEZ = EQUIPO_ANTIGUO ? 8 : escalarDibujo(16, 64);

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
export const PLANTAS_CERCA = EQUIPO_ANTIGUO ? 1500 : escalarDibujo(3000, 12000);

/** Plantas con modelo SIMPLE (6-12 triángulos) en la vista media: toda la
 *  parcela, si cabe. Más allá de esto la parcela se dibuja con tramos. */
export const PLANTAS_MEDIA = EQUIPO_ANTIGUO ? 12000 : escalarDibujo(25000, 80000);

/**
 * Parcelas con riego en 3D a la vez (MapaVivo, `revisarRiego3d`): las más cercanas. Cada una trae sus
 * aspersores, tubos y goteros: con varias parcelas grandes juntas, un teléfono viejo se calentaba.
 */
export const PARCELAS_RIEGO_3D = EQUIPO_ANTIGUO ? 3 : escalarDibujo(4, 8);

/**
 * Lado (m) de los trozos del riego (aspersores, agua, tubos). Más grande = menos llamadas de dibujo
 * (cada trozo son varias mallas) pero menos culling: en gama baja se prefiere menos llamadas.
 */
// `?gama=baja` en la dirección lo fuerza (pruebas con el arnés: simula un teléfono viejo).
const GAMA_FORZADA = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('gama') : null;
// Solo el equipo antiguo de verdad (iPhone ≤ X, Android viejo) o `?gama=baja`. Antes también `CAPACIDAD < 0.4`,
// pero CAPACIDAD es FIJA (≤ 0.35 en todo aparato, ver PUNTAJE_GPU/CAPACIDAD_CPU): salía verdadero SIEMPRE y en la
// computadora el agua y el viento se dormían a los 4 s quietos (reportado: «de la nada se queda en 0, deja de animarse»).
export const RIEGO_GAMA_BAJA = GAMA_FORZADA === 'baja' || EQUIPO_ANTIGUO;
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
export const GOTEROS_MAX = EQUIPO_ANTIGUO ? 2500 : escalarDibujo(4000, 8000);

/** Entradas de la caché PERSISTENTE (IndexedDB). Es disco, no RAM, así que
 *  puede ser mucho más generosa — pero en un equipo con poca memoria también
 *  suele haber poco disco libre. */
export const TOPE_CACHE_DISCO = escalar(300, 1500);

/** Resumen para el pulso de perfLog: sin esto no hay forma de saber en qué
 *  gama se clasificó el aparato del usuario cuando reporta algo. */
export const resumenCapacidad = () => (
    `cap ${CAPACIDAD.toFixed(2)} [cálculo ${CAPACIDAD_CPU.toFixed(2)}, dibujo ${CAPACIDAD_GPU.toFixed(2)}]`
    + ` · memoria ${MEMORIA_SUPUESTA_GB ?? 'n/d'} GB${EQUIPO_ANTIGUO ? ' (antiguo: modo ligero)' : ''}`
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
