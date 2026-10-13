/**
 * Qué armazón toca: el de escritorio (raíl lateral) o el de móvil (barra
 * inferior). UNA sola decisión, aquí, para que no haya media queries sueltas
 * por el proyecto respondiendo cada una por su cuenta.
 *
 * ── Por qué no basta una media query ────────────────────────────────────────
 * `@media (min-width: 768px)` mide el viewport en píxeles CSS, y el ZOOM DE
 * PÁGINA los cambia: al acercar, el mismo teléfono tumbado pasa de 800 px a
 * 500, cae por debajo del corte y la app entera se convierte en móvil a media
 * lectura. Se reportaron los dos síntomas por separado —"activó la píldora de
 * iOS o sea la nav bottom y eso no debiera suceder si hago zoom" y "el buscador
 * antes estaba arriba a la izquierda y ahora se pasó abajo"— y son el mismo
 * fallo: dos sitios distintos preguntando por el ancho zoomeado.
 *
 * Acercar la imagen es pedir VER MÁS GRANDE, no cambiar de aparato. El armazón
 * tiene que quedarse quieto.
 *
 * ── De dónde sale el ancho entonces ─────────────────────────────────────────
 * En un aparato TÁCTIL, de `screen`: el navegador ocupa la pantalla entera, así
 * que el ancho de la pantalla ES el de la ventana, y el zoom no lo toca. iOS
 * intercambia `screen.width`/`height` al girar, así que sirve tal cual.
 *
 * En ESCRITORIO no vale: `screen.width` es el monitor, no la ventana, y ahí
 * redimensionar la ventana SÍ tiene que cambiar el armazón. Se usa
 * `innerWidth`, como siempre. El zoom de escritorio también lo encoge, pero ahí
 * es lo correcto: una ventana al 200% tiene de verdad la mitad de sitio útil.
 *
 * Pone `armazon-ancho` en el <html>. El CSS cuelga de esa clase en vez de la
 * media query, así que la regla vive en un solo sitio para todos.
 */

const CORTE = 768;

// Banda muerta alrededor del corte. Sin ella, un ancho que se queda justo en
// 768 —una barra de scroll que aparece y desaparece, la barra de herramientas
// de Safari al hacer scroll, el teclado— hace que el armazón entero parpadee
// entre móvil y escritorio. Con histéresis, para SALIR de escritorio hay que
// bajar de 744, no basta con rozar el corte.
const HISTERESIS = 24;

// Alto por debajo del cual la barra INFERIOR sale demasiado cara. 32rem
// (512 px) es el mismo número que ya usa desktop-nav.css para el contenido
// en dos columnas, así que no se inventa un corte nuevo.
//
// Un teléfono tumbado tiene ~375-430 px de alto: la barra inferior le come
// ~56 px más el área segura, sobre lo poco que le queda. El raíl lateral no
// cuesta ni un píxel de altura, y de ancho le sobra. Por eso un viewport
// BAJO entra al armazón de raíl aunque no llegue a los 768 px de ancho —
// que es justo el caso que se reportó: iPhone tumbado a 667 px mostrando la
// barra inferior.
const CORTE_ALTO = 512;

// …pero el raíl necesita sitio horizontal (72 px) y hay que dejar algo
// utilizable al lado. Sin este mínimo, una ventana de escritorio estrecha y
// bajita se llevaría el raíl a un espacio donde estorba más de lo que ahorra.
const ANCHO_MIN_RAIL = 500;

/**
 * Ancho útil en píxeles CSS, tomado del VIEWPORT DE MAQUETACIÓN.
 *
 * `document.documentElement.clientWidth` es la medida correcta aquí, y es
 * distinta de `innerWidth` en justo los casos que importan:
 *
 *   · PINCH-ZOOM (iOS). El viewport meta no lleva `user-scalable=no`, así que
 *     se puede acercar con dos dedos. Eso encoge `innerWidth` —es el viewport
 *     VISUAL— pero no `clientWidth`, que sigue siendo el de maquetación. Es
 *     exactamente el fallo que se reportó ("activó la píldora de iOS o sea la
 *     nav bottom y eso no debiera suceder si hago zoom"): acercar la imagen es
 *     pedir VER MÁS GRANDE, no cambiar de aparato.
 *
 *   · SPLIT VIEW / SLIDE OVER (iPad). Aquí `clientWidth` es lo que de verdad
 *     ocupa la app, mientras que `screen.width` es la pantalla completa. La
 *     versión anterior leía `screen` en aparatos táctiles y por eso metía el
 *     raíl de escritorio en media pantalla de iPad, donde no cabe.
 *
 *   · ZOOM DE NAVEGADOR (escritorio). Sí encoge `clientWidth`, y ahí es lo
 *     correcto: una ventana al 200 % tiene de verdad la mitad de sitio útil.
 *
 * Se prefiere a `screen` también porque no depende de que el navegador
 * intercambie `screen.width`/`height` al girar, que era la otra fuente de
 * rarezas al rotar.
 */
export function anchoDeArmazon() {
    if (typeof document === 'undefined') return CORTE;
    return document.documentElement?.clientWidth || window.innerWidth || CORTE;
}

// Decisión vigente: `null` = todavía no se ha decidido nada. Se declara
// ANTES de `decidir()`, que la lee — con `let` viviría en zona muerta
// temporal y una llamada durante la carga del módulo reventaría.
let ultimo = null;

/** Alto útil, misma fuente y mismos motivos que `anchoDeArmazon`. */
export function altoDeArmazon() {
    if (typeof document === 'undefined') return CORTE_ALTO;
    return document.documentElement?.clientHeight || window.innerHeight || CORTE_ALTO;
}

/** ¿Falta ALTO (teléfono tumbado)? El raíl vertical con todos sus iconos
 *  no cabe: quien lo pinta quita lo prescindible (el «+», Dock). */
export const esArmazonBajo = () => altoDeArmazon() < CORTE_ALTO;

/**
 * Decisión con histéresis. Se entra al armazón de raíl por DOS caminos:
 *
 *   · Hay ancho de sobra (>= 768): el caso de tablet y escritorio.
 *   · Falta ALTO (< 512) y hay ancho para el raíl: el teléfono tumbado. Aquí
 *     el raíl no es un lujo de pantalla grande, es lo que devuelve los ~56 px
 *     que la barra inferior le quitaría a una pantalla de 375 px de alto.
 *
 * El margen de histéresis se aplica a los dos cortes en la dirección que
 * mantiene la decisión actual, para no parpadear en el borde.
 */
function decidir() {
    const w = anchoDeArmazon();
    const h = altoDeArmazon();
    const margen = ultimo ? HISTERESIS : 0;
    const anchoDeSobra = w >= CORTE - margen;
    const altoEscaso = h < CORTE_ALTO + margen && w >= ANCHO_MIN_RAIL - margen;
    return anchoDeSobra || altoEscaso;
}

// Devuelve la decisión VIGENTE, no un cálculo nuevo: MapView la consulta para
// colocar sus controles y tiene que coincidir con la clase del <html>, o el
// buscador acaba en una esquina que no corresponde al armazón pintado.
export const esArmazonAncho = () => (ultimo === null ? decidir() : ultimo);

// Pub-sub como el resto de estado que vive fuera de React (utils/doselEstilo.js).
// Hace falta porque no todo se puede resolver con la clase del <html>: MapLibre
// registra cada control EN UNA ESQUINA, y esa decisión se toma una sola vez. Sin
// avisar a quien la tomó, girar el aparato dejaba el buscador en la esquina de
// cuando se creó el mapa.
const oyentes = new Set();

export function onCambioArmazon(cb) {
    oyentes.add(cb);
    return () => oyentes.delete(cb);
}

function aplicar() {
    const ancho = decidir();
    document.documentElement.classList.toggle('armazon-ancho', ancho);
    if (ancho === ultimo) return;
    anotar(`armazón → ${ancho ? 'raíl' : 'barra'}`);
    ultimo = ancho;
    oyentes.forEach((cb) => cb(ancho));
}

// ── Registro del giro (diagnóstico) ──────────────────────────────────────────
// En el iPhone (Brave/Safari) girar a veces deja el raíl con el tamaño de
// ANTES del giro (iconos grandes, cortado) o un hueco a la izquierda, y otras
// veces no; solo se arregla recargando (reportado con capturas). No se
// reproduce fuera de un iPhone, así que cada giro se GRABA: cada evento que
// llega (resize, orientationchange, viewport visual) con las medidas que da
// el navegador en ese instante, la decisión del armazón y con qué alto midió
// el Dock sus iconos. A los 2.5 s se manda al registro del servidor
// (`docker logs simdes-api | grep giro-registro`) para ver QUÉ hace iOS y
// corregir la causa, no el síntoma.
let registro = null;
let nGiro = 0;
function anotar(evento) {
    if (!registro) return;
    const d = document.documentElement;
    const rail = document.querySelector('.bits-dock--vertical nav, .bits-dock--vertical');
    const r = rail?.getBoundingClientRect();
    const vv = window.visualViewport;
    registro.l.push([
        Math.round(performance.now() - registro.t0), evento,
        `${window.innerWidth}x${window.innerHeight}`, `${d.clientWidth}x${d.clientHeight}`,
        vv ? `${Math.round(vv.width)}x${Math.round(vv.height)}@${Math.round(vv.offsetLeft)},${Math.round(vv.offsetTop)}×${vv.scale.toFixed(3)}` : '-',
        `contenido=${d.scrollWidth}`,
        `app=${(() => { const a = document.querySelector('ion-app')?.getBoundingClientRect(); return a ? `${Math.round(a.left)}..${Math.round(a.right)}` : '-'; })()}`,
        `scroll=${window.scrollX},${d.scrollLeft}`,
        screen.orientation?.type ?? '-', d.classList.contains('armazon-ancho') ? 'raíl' : 'barra',
        r ? `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}` : '-',
        rail?.closest('.bits-dock')?.dataset.medida ?? '-',
    ].join(' '));
}
function empezarRegistro() {
    if (registro) return;
    registro = { t0: performance.now(), l: [] };
    anotar('inicio');
    const n = ++nGiro;
    setTimeout(() => {
        anotar('fin');
        const datos = registro.l.join('\n');
        registro = null;
        import('./reportarFallo').then(({ reportarFallo }) => {
            const e = new Error(`giro ${n}`);
            e.stack = datos;
            reportarFallo('giro-registro', e, navigator.userAgent, { tambienEnDesarrollo: true });
        });
    }, 4000);
}

/** Arranca la vigilancia. Idempotente: llamarlo dos veces no duplica nada. */
let puesto = false;
export function vigilarArmazon() {
    if (puesto || typeof window === 'undefined') return;
    puesto = true;
    aplicar();
    // ── Se decide cuando el tamaño se ASIENTA, no con cada aviso ──────────
    // Grabado en un iPhone con Brave (utils/armazon.js, registro de giros):
    // avisa el giro al EMPEZAR y las medidas reales llegan 0.9–1.8 s después,
    // pasando por medidas de paso absurdas (844×176 durante ~70 ms). Decidir
    // con cada aviso montaba el raíl con esas medidas —iconos de 50 px en
    // 176 de alto, "todo achocado"— y lo rehacía al siguiente: el parpadeo
    // reportado. Ahora se decide UNA vez, cuando el tamaño lleva un momento
    // quieto.
    let reloj = 0;
    const aplicarAsentado = () => { clearTimeout(reloj); reloj = setTimeout(aplicar, 160); };
    window.addEventListener('resize', () => { anotar('resize'); aplicarAsentado(); });
    window.addEventListener('orientationchange', () => { empezarRegistro(); anotar('orientationchange'); aplicarAsentado(); });
    // `orientationchange` está declarado obsoleto; `screen.orientation` es el
    // sustituto y en algunos navegadores es el ÚNICO que llega. Se escuchan
    // los dos: el que sobre no hace daño (aplicar() no repite trabajo).
    screen.orientation?.addEventListener?.('change', () => { empezarRegistro(); anotar('screen.orientation'); aplicarAsentado(); });

    // Split View / Slide Over en iPad y la barra de Safari al hacer scroll
    // cambian el sitio disponible sin que siempre llegue un `resize` de
    // ventana. El viewport visual sí lo reporta. Un pinch-zoom también dispara
    // esto, pero ahí `clientWidth` no cambia y `aplicar()` no hace nada — que
    // es justo lo que se quiere.
    window.visualViewport?.addEventListener?.('resize', () => { anotar('vv.resize'); aplicarAsentado(); });
}
