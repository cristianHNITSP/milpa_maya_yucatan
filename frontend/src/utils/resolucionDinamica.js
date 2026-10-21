// Resolución dinámica del mapa: dibujar MENOS píxeles de los que tiene la
// pantalla cuando la GPU no da, y dejar que el navegador los estire.
//
// Reportado (y medido en sus logs): la portátil del usuario no es de gama
// alta y tiene una pantalla grande — 1735×901 CSS a 1.25× son 2.4 Mpx por
// cuadro, y en modo "responsive" a 2× llegaban a 7.1 Mpx. "Con resoluciones
// bajas me va mucho mejor… agarra la resolución del dispositivo y bájale
// unos px, tipo DLSS pero sin reescalado". El costo de dibujar el mapa crece
// con los píxeles; con una GPU modesta, es lo que manda.
//
// Dos piezas, como la resolución dinámica de los juegos:
//   · de ARRANQUE, un presupuesto de megapíxeles según la clase de GPU
//     (utils/capacidadDispositivo.js): la escala sale de ahí;
//   · en MARCHA, mide lo que de verdad tarda cada cuadro mientras la cámara
//     se mueve y ajusta: baja si va lento, sube (con más calma) si sobra.
// El cambio se aplica al SOLTAR la cámara, nunca a mitad de un gesto (se
// notaría un salto), y se recuerda por tamaño de pantalla.
//
// Con la calidad "Detallada" elegida a mano no se toca: se dibuja a la
// resolución nativa, que es lo que esa opción promete.

// Nunca por debajo de 0.75 píxeles por píxel CSS: más abajo los rótulos se
// ven borrosos de más.
export const RELACION_MIN = 0.75;
export const RELACION_MIN_TACTIL = 1.5;
const MS_LENTO = 36;   // < ~28 fps al mover: bajar
const MS_HOLGADO = 19; // > ~52 fps: se puede subir
const BAJA = 0.88;
const SUBE = 1.08;
const MUESTRAS_MIN = 20;

const redondear = (r) => Math.round(r * 100) / 100;

// Tope en pantallas táctiles: 2 (lo que hacen Mapbox y Google Maps), y menos
// si el navegador ya se llevó el lienzo por falta de memoria de GPU
// (`perdidas`, ver capacidadDispositivo.js): el lienzo, su profundidad y
// los búferes del tamaño de la pantalla crecen con el CUADRADO de esto.
const TOPE_TACTIL = [2, 1.5, 1.25];
export const topeTactil = (dpr, perdidas = 0) => Math.min(dpr, TOPE_TACTIL[Math.min(2, perdidas)]);

/** Relación de píxeles de arranque. `gpu` 0..1 (CAPACIDAD_GPU). Pura. */
export function relacionInicial({ dpr, anchoCss, altoCss, gpu, tactil, perdidas = 0 }) {
    const max = tactil ? topeTactil(dpr, perdidas) : dpr;
    // En un teléfono de pantalla densa (2× o 3×) el piso de 0.75 dejaba los
    // rótulos del mapa pixelados (reportado en iPhone): ahí no se baja de
    // 1.5. El piso viejo sigue para pantallas de escritorio, donde 0.75 de
    // una pantalla 1× apenas se nota.
    const min = Math.min(max, tactil && dpr >= 2 ? RELACION_MIN_TACTIL : RELACION_MIN);
    // Megapíxeles que una GPU de esa clase mueve con holgura en este mapa:
    // ~2 una integrada modesta (0.3), 3 la del usuario (0.5), 6.7 una buena
    // (0.8) y 12 una de gama alta, que así dibuja a la nativa siempre.
    const g = gpu ?? 0.5;
    const presupuesto = (1 + 3 * g + 8 * g ** 4) * 1e6;
    const r = Math.sqrt(presupuesto / Math.max(1, anchoCss * altoCss));
    return { relacion: redondear(Math.min(max, Math.max(min, r))), min, max };
}

/** La siguiente relación según la mediana de ms por cuadro al mover. Pura.
 *  `holgadosSeguidos`: cuántos gestos seguidos fueron holgados (para subir
 *  hacen falta dos: bajar es urgente, subir no). */
export function siguienteRelacion(actual, msMediana, { min, max }, holgadosSeguidos = 0) {
    if (msMediana > MS_LENTO) return { relacion: Math.max(min, redondear(actual * BAJA)), holgados: 0 };
    if (msMediana < MS_HOLGADO) {
        const holgados = holgadosSeguidos + 1;
        if (holgados >= 2) return { relacion: Math.min(max, redondear(actual * SUBE)), holgados: 0 };
        return { relacion: actual, holgados };
    }
    return { relacion: actual, holgados: 0 };
}

const clave = (w, h, dpr) => `simdes.resolucion:${w}x${h}@${dpr}`;

/**
 * Sigue la resolución de `map`. `gpu` 0..1; `fija()` → true si NO hay que
 * tocarla (calidad "Detallada"). Devuelve `{ relacion, destruir }`.
 */
export function seguirResolucion(map, { gpu, tactil, perdidas = () => 0, fija = () => false, alCambiar } = {}) {
    if (typeof map?.setPixelRatio !== 'function') return { relacion: () => null, destruir() {} };
    const dpr = window.devicePixelRatio || 1;
    let limites = null;
    let actual = null;
    let holgados = 0;
    let tamano = '';

    const leerGuardada = (w, h) => {
        try { return Number(localStorage.getItem(clave(w, h, dpr))) || null; } catch { return null; }
    };
    const guardar = (w, h, r) => {
        try { localStorage.setItem(clave(w, h, dpr), String(r)); } catch { /* modo privado */ }
    };
    const aplicar = (r) => {
        if (r === actual) return;
        actual = r;
        map.setPixelRatio(r);
        alCambiar?.(r);
    };
    const arrancar = () => {
        const lienzo = map.getContainer();
        const w = lienzo.clientWidth; const h = lienzo.clientHeight;
        if (!w || !h) return;
        tamano = `${w}x${h}`;
        const ini = relacionInicial({ dpr, anchoCss: w, altoCss: h, gpu, tactil, perdidas: perdidas() });
        limites = ini;
        if (fija()) { aplicar(ini.max); return; }
        const guardada = leerGuardada(w, h);
        aplicar(guardada ? Math.min(ini.max, Math.max(ini.min, guardada)) : ini.relacion);
    };

    // ── Medir mientras la cámara se mueve ───────────────────────────────
    let tiempos = [];
    let ultimo = 0;
    let moviendo = false;
    const alEmpezar = () => { moviendo = true; tiempos = []; ultimo = 0; };
    const alDibujar = () => {
        if (!moviendo) return;
        const t = performance.now();
        if (ultimo) tiempos.push(t - ultimo);
        ultimo = t;
    };
    const alTerminar = () => {
        moviendo = false;
        if (!limites || fija() || tiempos.length < MUESTRAS_MIN) return;
        const orden = [...tiempos].sort((a, b) => a - b);
        const mediana = orden[Math.floor(orden.length / 2)];
        const sig = siguienteRelacion(actual, mediana, limites, holgados);
        holgados = sig.holgados;
        if (sig.relacion !== actual) {
            aplicar(sig.relacion);
            const lienzo = map.getContainer();
            guardar(lienzo.clientWidth, lienzo.clientHeight, sig.relacion);
        }
    };
    // `setPixelRatio` de MapLibre llama a `resize()`, que dispara 'resize':
    // solo se rehace si cambió de verdad el tamaño, o sería un bucle.
    //
    // Y NO se reinicia la resolución con cada cambio de tamaño: al girar el
    // teléfono el navegador pasa por varias medidas de paso (Brave: 6 en un
    // giro) y cada `setPixelRatio` borraba y redibujaba el mapa más nítido o
    // más borroso — el mapa "parpadeaba y cambiaba" cuando solo debía cargar
    // más o menos teselas (reportado). Ahora se espera a que el tamaño se
    // quede quieto, y se CONSERVA la resolución que había si cabe en los
    // límites del tamaño nuevo; solo se ajusta si se sale de ellos.
    let espera = 0;
    const alRedimensionar = () => {
        clearTimeout(espera);
        espera = setTimeout(() => {
            const lienzo = map.getContainer?.();
            const w = lienzo?.clientWidth; const h = lienzo?.clientHeight;
            if (!w || !h || `${w}x${h}` === tamano) return;
            tamano = `${w}x${h}`;
            holgados = 0;
            const ini = relacionInicial({ dpr, anchoCss: w, altoCss: h, gpu, tactil, perdidas: perdidas() });
            limites = ini;
            if (fija()) { aplicar(ini.max); return; }
            if (actual == null) { arrancar(); return; }
            aplicar(Math.min(ini.max, Math.max(ini.min, actual)));
        }, 400);
    };

    arrancar();
    map.on('movestart', alEmpezar);
    map.on('render', alDibujar);
    map.on('moveend', alTerminar);
    map.on('resize', alRedimensionar);
    return {
        relacion: () => actual,
        reaplicar: arrancar,
        destruir() {
            map.off('movestart', alEmpezar);
            map.off('render', alDibujar);
            map.off('moveend', alTerminar);
            map.off('resize', alRedimensionar);
            clearTimeout(espera);
        },
    };
}
