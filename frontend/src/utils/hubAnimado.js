// La columna de controles del mapa se acomoda CON SUAVIDAD y sin alborotar:
// solo se anima el control que cambia (pedido: "solo ajusta el que cambió;
// para acomodar algo pequeñito no desacomodes todo").
//
//   · El que APARECE abre su hueco desde cero (alto en columna, ancho en
//     fila) mientras crece con un rebote y se funde: los vecinos se recorren
//     solos porque el hueco crece, sin transformarlos.
//   · El que SE VA deja un fantasma (su copia) que se encoge y se desvanece:
//     los vecinos se cierran tras él. MapLibre lo quita del DOM de golpe, así
//     que la copia es lo único que se puede animar.
//
// Todo se hace en el callback del observador (antes de pintar): ni un cuadro
// con el hueco vacío o el control a medias. El ORDEN lo fija MapView.css.
import { animacionesActivas } from './movimiento';

const ESQUINAS = '.maplibregl-ctrl-top-left, .maplibregl-ctrl-top-right, .maplibregl-ctrl-bottom-left, .maplibregl-ctrl-bottom-right';
const FANTASMA = 'hub-fantasma';
// Los que se animan SOLOS y no se tocan: la ranura de la bombilla (se cierra
// con su transición al abrir la tarjeta y la gota aterriza con la suya).
// Montarles esto encima la encimaba sobre «capas» (reportado con captura).
const PROPIO = '.gota-ayuda__ranura';
const ajeno = (el) => el.classList.contains(FANTASMA) || el.matches(PROPIO);
const ENTRA_MS = 340;
const SALE_MS = 220;
const REBOTE = 'cubic-bezier(0.34, 1.45, 0.64, 1)';
const SUAVE = 'cubic-bezier(0.22, 0.61, 0.36, 1)';

const enFila = (esquina) => getComputedStyle(esquina).flexDirection.startsWith('row');

// El hueco que ocupa un control en el eje de su esquina: tamaño y márgenes.
function hueco(el, fila) {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return fila
        ? { tam: r.width, m1: cs.marginLeft, m2: cs.marginRight, visible: r.width > 0 && r.height > 0 }
        : { tam: r.height, m1: cs.marginTop, m2: cs.marginBottom, visible: r.width > 0 && r.height > 0 };
}

const lado = (fila) => (fila ? ['width', 'marginLeft', 'marginRight'] : ['height', 'marginTop', 'marginBottom']);

function entra(el, esquina) {
    const fila = enFila(esquina);
    const h = hueco(el, fila);
    const [t, a, b] = lado(fila);
    // El hueco, de cero a su tamaño (los vecinos se recorren solos)…
    el.animate([{ [t]: '0px', [a]: '0px', [b]: '0px' }, { [t]: `${h.tam}px`, [a]: h.m1, [b]: h.m2 }],
        { duration: ENTRA_MS * 0.7, easing: SUAVE });
    // …y él, creciendo con rebote.
    el.animate([{ opacity: 0, scale: '0.5' }, { opacity: 1, scale: '1' }],
        { duration: ENTRA_MS, easing: REBOTE });
}

function sale(copia, esquina, antes, siguiente) {
    const fila = enFila(esquina);
    const [t, a, b] = lado(fila);
    const fantasma = copia.cloneNode(true);
    fantasma.classList.add(FANTASMA);
    fantasma.setAttribute('aria-hidden', 'true');
    fantasma.removeAttribute('id');
    fantasma.style.pointerEvents = 'none';
    fantasma.style.display = '';
    esquina.insertBefore(fantasma, siguiente && siguiente.parentNode === esquina ? siguiente : null);
    fantasma.animate([{ opacity: 1, scale: '1' }, { opacity: 0, scale: '0.5' }],
        { duration: SALE_MS, easing: 'ease-in', fill: 'forwards' });
    const cierre = fantasma.animate(
        [{ [t]: `${antes.tam}px`, [a]: antes.m1, [b]: antes.m2 }, { [t]: '0px', [a]: '0px', [b]: '0px' }],
        { duration: SALE_MS, delay: SALE_MS * 0.4, easing: SUAVE, fill: 'forwards' });
    cierre.onfinish = () => fantasma.remove();
    cierre.oncancel = () => fantasma.remove();
}

/** Empieza a animar lo que entra y sale de las esquinas de `contenedor` (el
 *  del mapa). Devuelve con qué parar. */
export function animarHub(contenedor) {
    const esquinas = [...(contenedor?.querySelectorAll(ESQUINAS) ?? [])];
    if (!esquinas.length) return () => {};
    // Cómo estaba cada control la última vez (su hueco y si se veía).
    const antes = new WeakMap();
    const anotar = () => {
        for (const esquina of esquinas) {
            const fila = enFila(esquina);
            for (const el of esquina.children) if (!ajeno(el)) antes.set(el, hueco(el, fila));
        }
    };
    anotar();

    // Al PRESTAR el mapa al asistente (y al devolverlo) MapLibre muda los
    // controles de capas de una esquina a otra: eso no es "algo que aparece",
    // es una mudanza. Un rato sin animar; solo se anota.
    let prestado = Boolean(contenedor.closest('.mapa--prestado'));
    let silencioHasta = 0;
    // Y al cambiar el tamaño de la VENTANA (girar, las barras del navegador):
    // MapLibre muda los controles de esquina y la columna se reparte de
    // nuevo, pero nada "aparece": se coloca en su sitio sin animar (se veía
    // el ≡ y los consejos reacomodarse sin motivo al girar; reportado).
    const callar = () => { silencioHasta = performance.now() + 900; };
    window.addEventListener('resize', callar);
    window.addEventListener('orientationchange', callar);
    const revisar = (registros) => {
        const ahoraPrestado = Boolean(contenedor.closest('.mapa--prestado'));
        if (ahoraPrestado !== prestado) { prestado = ahoraPrestado; silencioHasta = performance.now() + 700; }
        const animar = animacionesActivas() && performance.now() > silencioHasta;
        for (const esquina of esquinas) {
            // La columna se está repartiendo sin animación
            // (utils/hubDesborde.js: al girar, al volver de otra pestaña).
            const animarAqui = animar && !esquina.hasAttribute('data-hub-quieto');
            // Lo que se FUE del DOM (MapLibre lo quitó): su fantasma, en su sitio.
            for (const r of registros) {
                if (r.type !== 'childList' || r.target !== esquina) continue;
                for (const n of r.removedNodes) {
                    if (n.nodeType !== 1 || ajeno(n)) continue;
                    // Ya está en otra parte: es una MUDANZA (GotaAyuda manda a
                    // la otra esquina lo que su tarjeta tapa, con su propia
                    // animación; MapLibre muda los de capas al prestar el
                    // mapa). Ni fantasma ni entrada.
                    if (n.isConnected) continue;
                    const previo = antes.get(n);
                    if (animarAqui && previo?.visible) sale(n, esquina, previo, r.nextSibling);
                    antes.delete(n);
                }
            }
            const fila = enFila(esquina);
            for (const el of [...esquina.children]) {
                if (ajeno(el)) continue;
                const previo = antes.get(el);
                const ahora = hueco(el, fila);
                antes.set(el, ahora);
                if (!animarAqui) continue;
                // Apareció (nuevo, o dejó de estar oculto).
                if (ahora.visible && !previo?.visible) entra(el, esquina);
                // Se ocultó (sigue en el DOM): su fantasma justo antes de él.
                else if (!ahora.visible && previo?.visible) sale(el, esquina, previo, el);
            }
        }
    };
    const obs = new MutationObserver(revisar);
    for (const esquina of esquinas) {
        // Solo los hijos directos y su estilo: lo de DENTRO de un control
        // (un contador, un estado) no reacomoda nada.
        obs.observe(esquina, { childList: true });
        for (const el of esquina.children) obs.observe(el, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    }
    // Los controles nuevos también se vigilan; y lo que se oculta por una clase
    // del MAPA (trazando, mapa prestado) se ve aquí.
    const obsNuevos = new MutationObserver((rs) => {
        for (const r of rs) for (const n of r.addedNodes) {
            if (n.nodeType === 1 && !n.classList.contains(FANTASMA)) obs.observe(n, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
        }
    });
    for (const esquina of esquinas) obsNuevos.observe(esquina, { childList: true });
    const obsMapa = new MutationObserver(() => revisar([]));
    obsMapa.observe(contenedor, { attributes: true, attributeFilter: ['class'] });
    return () => {
        obs.disconnect();
        obsNuevos.disconnect();
        obsMapa.disconnect();
        window.removeEventListener('resize', callar);
        window.removeEventListener('orientationchange', callar);
    };
}
