// El interruptor de la instrumentación de rendimiento.
//
// Estas trazas (`[perf][...]`) se pusieron para localizar por qué el mapa
// tardaba en aparecer, y sirvieron: de ahí salieron el bucle de repintado a
// 60 fps, el `maxzoom` del relieve que no coincidía con los datos y la
// carrera que dejaba los árboles sin colocar. Pero encendidas siempre son un
// estorbo con dientes:
//
//   · Un remuestreo normal escupe cientos de líneas, y cuando de verdad hay
//     un fallo que mirar, el fallo queda sepultado. Ha pasado dos veces con
//     capturas de consola donde lo único legible era `[perf][render]`
//     repetido.
//   · La consola guarda cada línea, así que dejarlas corriendo una tarde es
//     memoria que no vuelve.
//
// Y borrarlas tampoco: la próxima vez que algo vaya lento habría que
// escribirlas otra vez, adivinando dónde estaban los puntos de medida que ya
// se habían acertado una vez.
//
// ── ENCENDIDAS por defecto EN DESARROLLO, apagadas en producción ────────────
//
// Estuvieron apagadas un rato en desarrollo, y fue un error de criterio: el
// ruido es un problema mío al leer las capturas, no de quien está depurando
// su propia aplicación. Quien tiene el mapa delante EN DESARROLLO quiere ver
// qué hace, y no puede adivinar que existe un interruptor. Una herramienta
// de depuración que hay que descubrir no se usa.
//
// Pero eso vale para quien está desarrollando la app, no para cualquier
// visitante del sitio en producción — reportado tal cual: alguien sin
// ninguna relación con el proyecto veía trazas de montaje/rendimiento en la
// consola de simdes-mx-cicy.duckdns.org sin haber pedido nada de eso. Así
// que el defecto ahora depende de `import.meta.env.PROD` (una constante que
// Vite resuelve al compilar, no algo que dependa de qué diga el navegador de
// quien mira): encendidas en `npm run dev`, apagadas en la build servida de
// verdad.
//
// El interruptor manual sigue funcionando IGUAL en los dos entornos —
// incluido encenderlas a propósito en producción, para investigar un
// problema real sin tener que replicarlo en desarrollo:
//
//     localStorage.simdes_perf = '0'   // apagar (o '1' para encender)
//
// o abriendo la página con `?perf=0`/`?perf=1`, que además lo deja guardado.
//
// Se conserva el interruptor —en vez de volver a `console.log` a pelo— por
// dos motivos que siguen valiendo: hay un caso real en el que estorban (una
// demo, una captura para reportar OTRA cosa), y el pulso de más abajo
// registra un observador de rendimiento que no tiene sentido montar si nadie
// va a mirar lo que mide.

function leerBandera() {
    try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('perf') === '1') {
            window.localStorage.setItem('simdes_perf', '1');
            return true;
        }
        if (params.get('perf') === '0') {
            window.localStorage.setItem('simdes_perf', '0');
            return false;
        }
        // Guardado explícito (encendido O apagado a propósito, con
        // ?perf=1/0 alguna vez) manda siempre, en cualquier entorno — es la
        // vía de escape para depurar un problema real en producción sin
        // tener que republicar nada.
        const guardado = window.localStorage.getItem('simdes_perf');
        if (guardado != null) return guardado !== '0';
        // Sin nada guardado: el DEFECTO depende del entorno. En desarrollo,
        // encendidas — el razonamiento de arriba (quien tiene el mapa
        // delante quiere ver qué hace) sigue valiendo mientras se
        // desarrolla la propia app. En PRODUCCIÓN, apagadas: un visitante
        // cualquiera no pidió ver trazas de rendimiento ni de depuración
        // interna, y `import.meta.env.PROD` es una constante que Vite
        // resuelve en tiempo de build (no en el navegador de quien mira),
        // así que nada de esto se puede activar desde fuera sin la
        // preferencia guardada de arriba.
        return !import.meta.env.PROD;
    } catch {
        // Modo privado, cookies bloqueadas, o un contexto sin `window` (un
        // worker). Sin poder leer la preferencia se respeta el defecto de
        // arriba: encendido en desarrollo, apagado en producción.
        return !import.meta.env.PROD;
    }
}

// Se resuelve UNA vez, al cargar el módulo. Consultarlo en cada traza sería
// tocar `localStorage` —que es síncrono y bloquea— dentro justo de los
// bucles que se están midiendo: la propia medida cambiaría lo medido.
export let PERF_ACTIVO = leerBandera();

// ── NIVEL de detalle ────────────────────────────────────────────────────
//
// Pedido literal: "trata de empaquetar mejor los logs, la consola no da y tu
// input no da para subirte demasiados logs, se disparan demasiado". Y es
// cierto: `[perf][actualizarArboles]` solo ya escupía 30-60 renglones por
// segundo, casi todos con NÚMEROS IDÉNTICOS, y ahogaba justo lo que sí hacía
// falta leer.
//
//   1 (defecto) — RESUMEN. Un bloque cada 5 s con todo agregado, más
//                 `[perf][vista]`. Legible, y cabe en un mensaje.
//   2           — DETALLE. Todo renglón a renglón, como antes. Para
//                 perseguir una tesela concreta.
//
// Se elige con `?perf=2` o `localStorage.simdes_perf = '2'`.
export let PERF_NIVEL = (() => {
    if (!PERF_ACTIVO) return 0;
    try {
        const params = new URLSearchParams(window.location.search);
        const p = params.get('perf');
        if (p === '2') { window.localStorage.setItem('simdes_perf', '2'); return 2; }
        return window.localStorage.getItem('simdes_perf') === '2' ? 2 : 1;
    } catch { return 1; }
})();

/**
 * Un worker no ve `localStorage` ni la URL: el nivel se lo manda el pool al
 * crearlo (utils/arbolesWorkerPool.js). Sin esto, en producción con
 * `?perf=1` los workers se quedaban mudos, y en desarrollo sin nada guardado
 * contaban aunque se hubiera apagado.
 */
export function configurarPerf(nivel) {
    PERF_NIVEL = nivel;
    PERF_ACTIVO = nivel > 0;
}

/** Bytes legibles y exactos a la unidad que toca: 812 B, 38.4 KB, 12.31 MB, 1.20 GB. */
export function formatoBytes(b) {
    if (!Number.isFinite(b)) return 'n/d';
    if (b < 1024) return `${Math.round(b)} B`;
    if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
    if (b < 1073741824) return `${(b / 1048576).toFixed(2)} MB`;
    return `${(b / 1073741824).toFixed(2)} GB`;
}

// ── Cuánto retiene una caché de promesas ───────────────────────────────
//
// Las cachés de teselas guardan la PROMESA (para compartir la petición en
// vuelo), así que su tamaño no se puede leer del valor. `anotarBytes` apunta
// en la propia promesa, al resolverse, los bytes de sus arrays; `medirCache`
// los suma. Una promesa aún en vuelo cuenta como entrada con 0 bytes.
const bytesDe = (v) => {
    if (!v || typeof v !== 'object') return 0;
    if (v instanceof ArrayBuffer) return v.byteLength;
    if (ArrayBuffer.isView(v)) return v.byteLength;
    let b = 0;
    for (const x of Object.values(v)) if (x instanceof ArrayBuffer || ArrayBuffer.isView(x)) b += x.byteLength;
    return b;
};

export function anotarBytes(promesa) {
    promesa.then((r) => { promesa.bytes = bytesDe(r); }, () => {});
    return promesa;
}

/** `n entradas · X` de una caché cuyos valores pasaron por `anotarBytes`. */
export function medirCache(mapa, tope = null) {
    let b = 0;
    for (const p of mapa.values()) b += p?.bytes ?? 0;
    return `${mapa.size}${tope ? `/${tope}` : ''} · ${formatoBytes(b)}`;
}

/** Una traza de DETALLE: solo en nivel 2. Es la que se dispara en bucles. */
export function perf(...partes) {
    if (PERF_NIVEL < 2) return;
    console.log(...partes);
}

/** Una traza que SIEMPRE se ve con la instrumentación encendida. Reservada a
 *  lo que ocurre pocas veces por segundo y resume de por sí (el remuestreo de
 *  la vista, el pulso). */
export function perfClave(...partes) {
    if (!PERF_ACTIVO) return;
    console.log(...partes);
}

// ── El agregador ────────────────────────────────────────────────────────
//
// En vez de imprimir cada suceso, se acumula y se saca un bloque por pulso.
// Cada categoría guarda cuántas veces pasó, el tiempo (mediana y máximo) y
// unos contadores con nombre libre que cada sitio decide.
//
// `mediana` y no media: un chunk servido de disco (0 ms) y otro esperando red
// (1.5 s) en la misma cuenta dan una media que no describe a ninguno de los
// dos. La mediana dice cómo va el caso típico, y el máximo ya cuenta el peor.
const acumulado = new Map(); // categoría -> { n, ms: number[], contadores: Map }

/**
 * Registra un suceso para el resumen. `ms` opcional; `contadores` es un
 * objeto `{ nombre: cuánto }` que se va sumando (o `{ nombre: true }` para
 * contar veces).
 */
// Trabajo SÍNCRONO del hilo principal, con cuándo terminó: lo que se reparte
// el peor tirón de cada pulso (ver `atribuir`). `chunk` no entra: su tiempo es
// de reloj de pared con esperas de red y de worker, no hilo ocupado. `render`
// (capa de árboles) tampoco: ocurre DENTRO del cuadro de MapLibre (`mapa`) y
// se contaría dos veces.
const SINCRONAS = new Set(['mapa', 'mapa·mensajes', 'árboles', 'puentes', 'trazado', 'cultivos']);
const recientes = []; // { fin, cat, ms }, los últimos ~240

/** Cuánto de la ventana (fin − dur, fin] ocupó cada categoría síncrona. */
export function atribuir(fin, dur, eventos = recientes) {
    const porCat = new Map();
    for (const e of eventos) {
        const ini = e.fin - e.ms;
        const solape = Math.min(fin, e.fin) - Math.max(fin - dur, ini);
        if (solape > 0.5) porCat.set(e.cat, (porCat.get(e.cat) ?? 0) + solape);
    }
    const suma = [...porCat.values()].reduce((a, b) => a + b, 0);
    const partes = [...porCat].sort((a, b) => b[1] - a[1]).map(([c, v]) => `${c} ${Math.round(v)}ms`);
    partes.push(`sin atribuir ${Math.max(0, Math.round(dur - suma))}ms`);
    return partes.join(', ');
}

export function perfEvento(categoria, ms = null, contadores = null) {
    if (!PERF_ACTIVO) return;
    if (ms != null && SINCRONAS.has(categoria)) {
        recientes.push({ fin: performance.now(), cat: categoria, ms });
        if (recientes.length > 240) recientes.splice(0, recientes.length - 240);
    }
    let a = acumulado.get(categoria);
    if (!a) { a = { n: 0, ms: [], contadores: new Map() }; acumulado.set(categoria, a); }
    a.n += 1;
    // Tope de muestras: el resumen solo necesita mediana y máximo, y guardar
    // decenas de miles de números entre pulsos sería fugar memoria justo en
    // la herramienta que mide fugas.
    if (ms != null && a.ms.length < 2000) a.ms.push(ms);
    if (ms != null) a.maxMs = Math.max(a.maxMs ?? 0, ms);
    if (contadores) {
        for (const [k, v] of Object.entries(contadores)) {
            if (v === false || v == null) continue;
            a.contadores.set(k, (a.contadores.get(k) ?? 0) + (v === true ? 1 : v));
        }
    }
}

function mediana(xs) {
    if (!xs.length) return null;
    const o = [...xs].sort((p, q) => p - q);
    return o[Math.floor(o.length / 2)];
}

const ms = (v) => (v == null ? '' : (v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}ms`));

// Contadores con sufijo ` bytes` se imprimen como tamaño y se juntan con su
// contador hermano: `{ red: 12, 'red bytes': 1.4e6 }` → `red 12 · 1.34 MB`.
// Con `maximo`, de mayor a menor peso y el resto sumado en `otros`: la red
// lista un archivo por contador y sin tope el renglón no cabía en la consola.
const FIJOS = new Set(['caché HTTP', 'sin tamaño']);
export function formatearContadores(contadores, maximo = Infinity) {
    const bytesDeK = (k) => contadores.get(`${k} bytes`);
    let bases = [...contadores.keys()].filter((k) => !k.endsWith(' bytes'));
    const huerfanos = [...contadores.keys()].filter((k) => k.endsWith(' bytes') && !contadores.has(k.slice(0, -6)));
    let otros = null;
    if (bases.length > maximo) {
        // De más pesado a más ligero (bytes si los hay, si no el valor) y el
        // resto sumado en `otros`.
        const peso = (k) => bytesDeK(k) ?? contadores.get(k);
        const fijos = bases.filter((k) => FIJOS.has(k));
        const orden = bases.filter((k) => !FIJOS.has(k)).sort((a, b) => peso(b) - peso(a));
        if (orden.length > maximo) {
            const resto = orden.slice(maximo);
            otros = { n: resto.reduce((t, k) => t + contadores.get(k), 0), b: resto.reduce((t, k) => t + (bytesDeK(k) ?? 0), 0) };
            bases = [...orden.slice(0, maximo), ...fijos];
        }
    }
    const numero = (v) => (Number.isInteger(v) ? v : v.toFixed(1));
    const texto = (k) => {
        if (k.endsWith(' bytes')) return `${k.slice(0, -6)} ${formatoBytes(contadores.get(k))}`;
        const b = bytesDeK(k);
        return b != null ? `${k} ${numero(contadores.get(k))} · ${formatoBytes(b)}` : `${k} ${numero(contadores.get(k))}`;
    };
    // Sin recorte, en el orden en que se registraron; con recorte, por peso.
    const partes = (otros ? [...bases, ...huerfanos] : [...contadores.keys()]
        .filter((k) => !k.endsWith(' bytes') || huerfanos.includes(k))).map(texto);
    if (otros) partes.push(`otros ${numero(otros.n)}${otros.b ? ` · ${formatoBytes(otros.b)}` : ''}`);
    return partes.join(', ');
}

/** Vacía el acumulado y devuelve el bloque de texto, o null si no hubo nada. */
function volcarResumen() {
    if (acumulado.size === 0) return null;
    const filas = [];
    for (const cat of [...acumulado.keys()].sort()) {
        const a = acumulado.get(cat);
        const partes = [`${cat.padEnd(14)} ×${String(a.n).padStart(4)}`];
        const med = mediana(a.ms);
        if (med != null) partes.push(`p50=${ms(med)} máx=${ms(a.maxMs)}`);
        const tope = cat.endsWith('red') ? 10 : cat === 'mapa·capas' ? 8 : Infinity;
        if (a.contadores.size) partes.push(`(${formatearContadores(a.contadores, tope)})`);
        filas.push(`  ${partes.join('  ')}`);
    }
    acumulado.clear();
    return filas.join('\n');
}

// Totales de red de la sesión (ver `observarRed`).
const redSesion = { peticiones: 0, bytes: 0, bytesWorkers: 0 };

// ── Lo que miden los workers ────────────────────────────────────────────
//
// Cada worker tiene su propio `acumulado` (este módulo se instancia por hilo).
// Lo vacía y lo manda al hilo principal (`exportarAcumulado`), que lo funde en
// el suyo con el prefijo `w·` (`fundirAcumulado`): así un solo resumen dice qué
// leyó de red o de disco CADA hilo, sin mezclar los del mapa con los del pool.
export function exportarAcumulado() {
    if (acumulado.size === 0) return null;
    const datos = [...acumulado].map(([cat, a]) => [cat, a.n, a.ms, a.maxMs ?? null, [...a.contadores]]);
    acumulado.clear();
    return datos;
}

export function fundirAcumulado(datos, prefijo = 'w·') {
    if (!PERF_ACTIVO || !datos) return;
    for (const [cat, n, muestras, maxMs, contadores] of datos) {
        const clave = `${prefijo}${cat}`;
        let a = acumulado.get(clave);
        if (!a) { a = { n: 0, ms: [], contadores: new Map() }; acumulado.set(clave, a); }
        a.n += n;
        for (const m of muestras) if (a.ms.length < 2000) a.ms.push(m);
        if (maxMs != null) a.maxMs = Math.max(a.maxMs ?? 0, maxMs);
        for (const [k, v] of contadores) a.contadores.set(k, (a.contadores.get(k) ?? 0) + v);
        if (cat === 'red') for (const [k, v] of contadores) if (k.endsWith(' bytes')) redSesion.bytesWorkers += v;
    }
}

// ── La red, entera y sin tope ───────────────────────────────────────────
//
// El pulso sumaba `performance.getEntriesByType('resource')`, y ese búfer se
// LLENA a las 250 entradas (el tope por defecto de Chrome y Firefox): a partir
// de ahí el log repetía "red 250 peticiones" congelado mientras el mapa seguía
// bajando teselas. Un observador recibe cada entrada aunque el búfer esté
// lleno. Cada petición va a la categoría `red`, contada por archivo (los
// .pmtiles, por nombre) o por servidor, con los bytes que viajaron por el
// cable (`transferSize`: con cabeceras, comprimido).
//
//   · `caché HTTP` — respondió la caché del navegador, 0 bytes de red.
//   · `sin tamaño` — de otro origen sin Timing-Allow-Origin (el satélite): el
//     navegador no deja saber cuánto pesó. Se cuenta, no se inventa.
let observadorRed = null;

const etiquetaRecurso = (url) => {
    try {
        const u = new URL(url);
        const archivo = u.pathname.split('/').pop();
        if (/\.(pmtiles|json)$/.test(archivo)) return archivo;
        if (u.pathname.startsWith('/api/')) return `api ${u.pathname.split('/').slice(2, 4).join('/')}`;
        if (u.pathname.startsWith('/teselas/')) return u.pathname.split('/').slice(1, 3).join('/');
        return u.origin === self.location?.origin ? `local ${u.pathname.split('/')[1] || '/'}` : u.host;
    } catch { return 'otro'; }
};

export function observarRed() {
    if (!PERF_ACTIVO || observadorRed || typeof PerformanceObserver === 'undefined') return;
    if (!PerformanceObserver.supportedEntryTypes?.includes('resource')) return;
    observadorRed = new PerformanceObserver((lista) => {
        for (const e of lista.getEntries()) {
            // Los módulos de la app en desarrollo (Vite) no son datos del mapa.
            if (/\/(src|node_modules)\/|\/@[a-z-]+/.test(e.name)) continue;
            const etiqueta = etiquetaRecurso(e.name);
            const bytes = e.transferSize || 0;
            const contadores = { [etiqueta]: true };
            if (bytes) contadores[`${etiqueta} bytes`] = bytes;
            else if (e.decodedBodySize > 0) contadores['caché HTTP'] = true;
            else contadores['sin tamaño'] = true;
            perfEvento('red', e.duration, contadores);
            redSesion.peticiones += 1;
            redSesion.bytes += bytes;
        }
    });
    try { observadorRed.observe({ type: 'resource', buffered: true }); } catch { observadorRed = null; }
}


// ─────────────────────────────────────────────────────────────────────────────
// EL PULSO: un renglón cada pocos segundos, en vez de mil sueltos
// ─────────────────────────────────────────────────────────────────────────────
//
// Las trazas de arriba cuentan sucesos ("este chunk tardó 244 ms"). Sirven
// para perseguir una causa concreta, y son las que ahogaban la consola cuando
// estaban siempre encendidas.
//
// Lo que faltaba es lo otro: cómo va el sistema AHORA MISMO. Eso no se
// responde con mil renglones sino con uno solo, repetido a un ritmo que se
// pueda leer, con todo lo que hace falta para saber si el aparato va sobrado
// o ahogado:
//
//     [perf][pulso] 58 fps (min 41) · 1512x742 @2x = 4.5 Mpx · GPU Apple M1
//                   hilos 8, memoria 8 GB · pool 4/4, en vuelo 3
//                   bloqueos 2 (máx 91 ms) · heap 142/2048 MB
//                   red sesión 812 peticiones, 96.41 MB + workers 31.20 MB
//     [perf][resumen 5s]
//       red        × 34  (31_calles.pmtiles 12 · 1.10 MB, caché HTTP 9, ...)
//       disco      ×  6  (estado/negocios 6 · 212.4 KB)
//       w·red      × 20  (31_dosel.pmtiles 14 · 3.02 MB, teselas/relieve 6 · 480.0 KB)
//     [perf][almacén] (cada 30 s) sitio, descargas, IndexedDB, cachés, MapLibre
//
// ── Sobre el "CPU" ──────────────────────────────────────────────────────────
//
// El navegador NO deja medir el uso de CPU: no hay API, y no la va a haber
// porque delataría lo que hacen las otras pestañas. Lo que sí se puede medir
// es lo que de verdad importa aquí, que es si el hilo principal se queda
// atascado:
//
//   · `hardwareConcurrency` — cuántos hilos dice el aparato que tiene. Es lo
//     que el pool de vegetación usa para decidir su tamaño.
//   · LONG TASKS — tareas que bloquearon el hilo más de 50 ms. Es la medida
//     honesta de "se está ahogando": mientras dura una, no hay fotogramas ni
//     respuesta al dedo. Se cuentan y se guarda la peor.
//   · Los FPS reales, contados a mano. Un pulso de 60 con bloqueos a 0 es un
//     aparato holgado; 24 fps con bloqueos de 150 ms es uno sufriendo.
//
// ── Cómo se enciende ────────────────────────────────────────────────────────
//
//     localStorage.simdes_perf = '1'    (y recargar)
//
// o abriendo con `?perf=1`, que además lo deja guardado.

const MS_PULSO = 5000;

let pulso = null;

/** Lo que el navegador dice de sí mismo. Se pide UNA vez: no cambia. */
function delAparato(glMapa = null) {
    const datos = {
        hilos: navigator.hardwareConcurrency ?? null,
        // Redondeada a un conjunto fijo (0.25, 0.5, 1, 2, 4, 8) y ausente en
        // Safari/iOS. Sin dato NO es lo mismo que poca.
        memoriaGb: navigator.deviceMemory ?? null,
        dpr: window.devicePixelRatio || 1,
    };
    // Qué GPU hay debajo. Es lo que distingue "va lento porque el equipo es
    // modesto" de "va lento porque cayó a render por software", que es un
    // problema distinto y con arreglo distinto (ver utils/webglDisponible.js).
    //
    // Se lee del contexto DEL MAPA, no de uno nuevo: crear un canvas WebGL
    // solo para preguntar el nombre de la GPU suma un contexto vivo más en
    // una página que ya pierde el suyo (log del usuario, Radeon R9 200:
    // "WebGL context was lost" justo después de este aviso). Y se pregunta
    // primero `RENDERER`, que Firefox ya devuelve sin enmascarar: la
    // extensión WEBGL_debug_renderer_info solo se pide si el nombre sale
    // genérico, porque en Firefox pedirla imprime "is deprecated".
    try {
        const gl = glMapa ?? document.createElement('canvas').getContext('webgl2');
        let gpu = gl?.getParameter(gl.RENDERER) ?? null;
        if (gl && (!gpu || /webkit webgl/i.test(gpu))) {
            const info = gl.getExtension('WEBGL_debug_renderer_info');
            if (info) gpu = gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
        }
        if (gpu) datos.gpu = gpu;
    } catch { /* sin WebGL o extensión bloqueada: se queda sin el dato */ }
    return datos;
}


/**
 * Arranca el pulso. Devuelve la función que lo para.
 *
 * No hace NADA si la instrumentación está apagada, ni siquiera registrar el
 * observador de bloqueos: medir cuesta, y lo que no se va a enseñar no se
 * mide.
 */
export function iniciarPulso(leerExtra = null, glMapa = null, leerAlmacen = null) {
    if (!PERF_ACTIVO || pulso) return () => {};
    observarRed();
    let latidos = 0;

    const aparato = delAparato(glMapa);
    let cuadros = 0;
    let peorCuadroMs = 0;
    let ultimo = performance.now();
    let bloqueos = 0;
    let peorBloqueoMs = 0;
    let vivo = true;

    // Tareas que bloquearon el hilo principal más de 50 ms. Mientras dura una
    // no hay fotograma ni respuesta al dedo, así que es la medida honesta de
    // "se está ahogando". No lo soportan todos los navegadores.
    //
    // ── Y se comprueba el soporte ANTES, no con try/catch ───────────────
    //
    // El try/catch no bastaba, y el resultado era un log que MENTÍA. En
    // Firefox `observe({entryTypes:['longtask']})` NO lanza: avisa por
    // consola ("Ignorando entryTypes no compatibles: longtask", "entryTypes
    // no válidas; se aborta registro") y no registra nada. El objeto seguía
    // siendo no nulo, así que el pulso imprimía `bloqueos 0` — con el
    // detector ciego. Eso es peor que no medir: el usuario reportaba tirones
    // mientras el log decía que no había ninguno.
    //
    // `supportedEntryTypes` es la comprobación de capacidad que la especifica
    // define justo para esto.
    let observador = null;
    const soportaLongtask = Array.isArray(PerformanceObserver?.supportedEntryTypes)
        && PerformanceObserver.supportedEntryTypes.includes('longtask');
    if (soportaLongtask) {
        try {
            observador = new PerformanceObserver((lista) => {
                for (const t of lista.getEntries()) {
                    bloqueos += 1;
                    peorBloqueoMs = Math.max(peorBloqueoMs, t.duration);
                }
            });
            observador.observe({ entryTypes: ['longtask'] });
        } catch { observador = null; }
    }

    // Medida de tirones que funciona en TODOS los navegadores: cuadros que
    // tardaron más de 100 ms. No necesita ninguna API opcional, solo el
    // `requestAnimationFrame` que ya se usa para los fps. Con `longtask`
    // ausente esto es lo único que dice la verdad, y con `longtask` presente
    // sirve de contraste — un tirón que el navegador no atribuye a una tarea
    // larga (recompilar un shader, subir un búfer grande a la GPU) aquí sí
    // se ve.
    let tirones = 0;
    let peorTironMs = 0;
    // A qué se fue el peor tirón: sin esto, en Firefox (sin `longtask`) el
    // pulso decía "tirones 15 (máx 416 ms)" sin forma de saber si era MapLibre,
    // los árboles o la GPU (log del usuario).
    let atribucionPeor = '';

    const contar = () => {
        if (!vivo) return;
        const ahora = performance.now();
        const dt = ahora - ultimo;
        ultimo = ahora;
        cuadros += 1;
        // El primer cuadro tras una pausa larga (pestaña oculta) no cuenta
        // como cuadro lento: no lo fue, es que nadie pidió dibujar.
        if (dt < 500) peorCuadroMs = Math.max(peorCuadroMs, dt);
        if (dt >= 100 && dt < 2000) {
            tirones += 1;
            if (dt > peorTironMs) atribucionPeor = atribuir(ahora, dt);
            peorTironMs = Math.max(peorTironMs, dt);
        }
        requestAnimationFrame(contar);
    };
    requestAnimationFrame(contar);

    const latido = setInterval(() => {
        const fps = Math.round((cuadros * 1000) / MS_PULSO);
        const fpsMin = peorCuadroMs > 0 ? Math.round(1000 / peorCuadroMs) : null;
        const extra = leerExtra?.() ?? {};

        const partes = [`${fps} fps` + (fpsMin != null ? ` (min ${fpsMin})` : '')];
        if (extra.motor) partes.push(`motor ${extra.motor}`);
        if (extra.ancho && extra.alto) {
            const mpx = (extra.ancho * extra.alto * aparato.dpr ** 2) / 1e6;
            partes.push(`${extra.ancho}x${extra.alto} @${aparato.dpr}x = ${mpx.toFixed(1)} Mpx`);
        }
        if (aparato.gpu) partes.push(`GPU ${aparato.gpu}`);
        partes.push(`hilos ${aparato.hilos ?? 'n/d'}`
            + `, memoria ${aparato.memoriaGb != null ? `${aparato.memoriaGb} GB` : 'n/d'}`);
        if (extra.pool) {
            // `pool.tope` (nuevo): el pool ya no está fijo en `ideal` — puede
            // crecer bajo carga real hasta `tope` (ver
            // arbolesWorkerPool.js::evaluarCrecimiento). Mostrarlo aquí es lo
            // que deja VER que está creciendo de verdad, no solo confiar en
            // que pasa.
            const tope = extra.pool.tope != null && extra.pool.tope !== extra.pool.ideal
                ? ` (tope ${extra.pool.tope})` : '';
            partes.push(`pool ${extra.pool.pool}/${extra.pool.ideal}${tope}`
                + `, en vuelo ${extra.pool.enVuelo}`);
        }
        // Cómo se clasificó el APARATO. Sin esto no hay forma de saber, cuando
        // el usuario reporta algo, con qué topes estaba corriendo su equipo —
        // y ahora TODOS (pool, contrapresión, techo de chunks, las tres
        // cachés) cuelgan de ese mismo número.
        if (extra.capacidad) {
            partes.push(extra.capacidad);
        }
        partes.push(observador
            ? `bloqueos ${bloqueos}` + (peorBloqueoMs ? ` (máx ${Math.round(peorBloqueoMs)} ms)` : '')
            : 'bloqueos n/d (sin longtask)');
        // Siempre, con soporte o sin él: es la medida que no depende de nada.
        partes.push(`tirones ${tirones}`
            + (peorTironMs ? ` (máx ${Math.round(peorTironMs)} ms: ${atribucionPeor})` : ''));
        if (extra.usosuelo) partes.push(extra.usosuelo);
        if (extra.memoria) partes.push(extra.memoria);
        // Sólo en Chromium, y son megas del heap de JS — no la memoria del
        // proceso ni la de la GPU, que es donde de verdad duele un mapa.
        if (performance.memory) {
            const mb = (b) => Math.round(b / 1048576);
            partes.push(`heap ${mb(performance.memory.usedJSHeapSize)}`
                + `/${mb(performance.memory.jsHeapSizeLimit)} MB`);
        }
        // Total de la SESIÓN (el detalle por archivo de estos 5 s va en el
        // resumen, categoría `red`). Los workers bajan su propio dosel, uso de
        // suelo, máscara y Terrarium: van aparte para ver quién consume.
        partes.push(`red sesión ${redSesion.peticiones} peticiones, ${formatoBytes(redSesion.bytes)}`
            + ` + workers ${formatoBytes(redSesion.bytesWorkers)}`);
        if (extra.arboles != null) partes.push(`árboles ${extra.arboles}`);
        // Sólo se imprime si de verdad pasó. Una pérdida de contexto WebGL no
        // es ruido: cada una costaba un juego completo de recursos de GPU
        // fugado y la animación de entrada del bosque entero (ver
        // `_liberarGPU` y `_construir` en utils/arbolesCapa3d.js). Si este
        // número sube solo con navegar, la espiral sigue viva.
        if (extra.contextosPerdidos) {
            partes.push(`⚠ contexto WebGL perdido ×${extra.contextosPerdidos}`);
        }

        const resumen = volcarResumen();
        perfClave(`[perf][pulso] ${partes.join(' · ')}`
            + (resumen ? `\n[perf][resumen ${MS_PULSO / 1000}s]\n${resumen}` : ''));
        // Almacenamiento y memoria de cachés: al primer latido y cada 30 s. Es
        // asíncrono (cuota del navegador, IndexedDB) y cambia despacio.
        if (leerAlmacen && latidos++ % 6 === 0) {
            leerAlmacen().then((t) => { if (vivo && t) perfClave(`[perf][almacén] ${t}`); })
                .catch((err) => perfClave(`[perf][almacén] no se pudo leer: ${err?.message ?? err}`));
        }

        cuadros = 0;
        peorCuadroMs = 0;
        tirones = 0;
        peorTironMs = 0;
        atribucionPeor = '';
        bloqueos = 0;
        peorBloqueoMs = 0;
    }, MS_PULSO);

    pulso = () => {
        vivo = false;
        clearInterval(latido);
        observador?.disconnect();
        pulso = null;
    };
    return pulso;
}
