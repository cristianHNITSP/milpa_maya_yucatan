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
export const PERF_ACTIVO = leerBandera();

/** Una traza de rendimiento. No hace nada si la instrumentación está apagada. */
export function perf(...partes) {
    if (!PERF_ACTIVO) return;
    console.log(...partes);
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
//                   red 37 peticiones, 12.4 MB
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
function delAparato() {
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
    try {
        const gl = document.createElement('canvas').getContext('webgl2')
            ?? document.createElement('canvas').getContext('webgl');
        const info = gl?.getExtension('WEBGL_debug_renderer_info');
        if (gl && info) datos.gpu = gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
        // El contexto se suelta solo al perder la referencia. NO se llama a
        // `loseContext()`: contaría como una pérdida real contra el cupo de
        // contextos de la página. Ver utils/webglDisponible.js.
    } catch { /* sin WebGL o extensión bloqueada: se queda sin el dato */ }
    return datos;
}

/** Cuánto pesa lo que se ha bajado, y en cuántas peticiones. */
function deLaRed() {
    try {
        const recursos = performance.getEntriesByType('resource');
        const bytes = recursos.reduce(
            (t, r) => t + (r.transferSize || r.encodedBodySize || 0), 0);
        return { peticiones: recursos.length, mb: bytes / 1024 / 1024 };
    } catch {
        return null;
    }
}

/**
 * Arranca el pulso. Devuelve la función que lo para.
 *
 * No hace NADA si la instrumentación está apagada, ni siquiera registrar el
 * observador de bloqueos: medir cuesta, y lo que no se va a enseñar no se
 * mide.
 */
export function iniciarPulso(leerExtra = null) {
    if (!PERF_ACTIVO || pulso) return () => {};

    const aparato = delAparato();
    let cuadros = 0;
    let peorCuadroMs = 0;
    let ultimo = performance.now();
    let bloqueos = 0;
    let peorBloqueoMs = 0;
    let vivo = true;

    // Tareas que bloquearon el hilo principal más de 50 ms. Mientras dura una
    // no hay fotograma ni respuesta al dedo, así que es la medida honesta de
    // "se está ahogando". No lo soportan todos los navegadores.
    let observador = null;
    try {
        observador = new PerformanceObserver((lista) => {
            for (const t of lista.getEntries()) {
                bloqueos += 1;
                peorBloqueoMs = Math.max(peorBloqueoMs, t.duration);
            }
        });
        observador.observe({ entryTypes: ['longtask'] });
    } catch { /* sin soporte: el renglón dirá "bloqueos n/d" */ }

    const contar = () => {
        if (!vivo) return;
        const ahora = performance.now();
        const dt = ahora - ultimo;
        ultimo = ahora;
        cuadros += 1;
        // El primer cuadro tras una pausa larga (pestaña oculta) no cuenta
        // como cuadro lento: no lo fue, es que nadie pidió dibujar.
        if (dt < 500) peorCuadroMs = Math.max(peorCuadroMs, dt);
        requestAnimationFrame(contar);
    };
    requestAnimationFrame(contar);

    const latido = setInterval(() => {
        const fps = Math.round((cuadros * 1000) / MS_PULSO);
        const fpsMin = peorCuadroMs > 0 ? Math.round(1000 / peorCuadroMs) : null;
        const red = deLaRed();
        const extra = leerExtra?.() ?? {};

        const partes = [`${fps} fps` + (fpsMin != null ? ` (min ${fpsMin})` : '')];
        if (extra.ancho && extra.alto) {
            const mpx = (extra.ancho * extra.alto * aparato.dpr ** 2) / 1e6;
            partes.push(`${extra.ancho}x${extra.alto} @${aparato.dpr}x = ${mpx.toFixed(1)} Mpx`);
        }
        if (aparato.gpu) partes.push(`GPU ${aparato.gpu}`);
        partes.push(`hilos ${aparato.hilos ?? 'n/d'}`
            + `, memoria ${aparato.memoriaGb != null ? `${aparato.memoriaGb} GB` : 'n/d'}`);
        if (extra.pool) {
            partes.push(`pool ${extra.pool.pool}/${extra.pool.ideal}`
                + `, en vuelo ${extra.pool.enVuelo}`);
        }
        partes.push(observador
            ? `bloqueos ${bloqueos}` + (peorBloqueoMs ? ` (máx ${Math.round(peorBloqueoMs)} ms)` : '')
            : 'bloqueos n/d');
        // Sólo en Chromium, y son megas del heap de JS — no la memoria del
        // proceso ni la de la GPU, que es donde de verdad duele un mapa.
        if (performance.memory) {
            const mb = (b) => Math.round(b / 1048576);
            partes.push(`heap ${mb(performance.memory.usedJSHeapSize)}`
                + `/${mb(performance.memory.jsHeapSizeLimit)} MB`);
        }
        if (red) partes.push(`red ${red.peticiones} peticiones, ${red.mb.toFixed(1)} MB`);
        if (extra.arboles != null) partes.push(`árboles ${extra.arboles}`);

        perf(`[perf][pulso] ${partes.join(' · ')}`);

        cuadros = 0;
        peorCuadroMs = 0;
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
