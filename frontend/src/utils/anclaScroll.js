/**
 * El scroll no se mueve solo: en NINGÚN contenedor de la app.
 *
 * ── El problema, global ──────────────────────────────────────────────────
 * Cualquier cosa que ENCOGE el contenido por debajo de donde estás mirando
 * —cambiar de pestaña o de pastilla (el contenido nuevo llega como esqueleto
 * más corto), una lista que se vacía mientras recarga, un panel que se
 * cierra— hace que el navegador RECORTE el desplazamiento al nuevo tope: la
 * pantalla brinca hacia arriba y, cuando los datos llegan, ya no vuelve.
 * Reportado varias veces: "cambiar entre pestañas o secciones afecta mi
 * scroll… no quiero que un elemento o hacer una acción me mueva el scroll…
 * ojo, este es un error global". Arreglarlo componente a componente dejaba
 * fuera al siguiente (medido: el catálogo vaciaba su lista 680 ms DESPUÉS
 * del cambio, fuera del bloque que se vigilaba, y la pantalla bajaba 6 px).
 *
 * ── La solución ──────────────────────────────────────────────────────────
 * Un ancla por cada `ion-content` (páginas, hojas, el panel), instalada una
 * sola vez para toda la app: cuando lo de dentro cambia de tamaño y la
 * posición en la que estabas deja de caber, se añade al final un ESPACIADOR
 * que mide justo lo que falta y se devuelve la posición. Todo ocurre en el
 * `ResizeObserver`, que el navegador llama tras calcular el layout y ANTES
 * de pintar: el recorte existe un instante en memoria pero nunca llega a la
 * pantalla.
 *
 * El espaciador solo CRECE cuando el contenido encoge; al desplazarte solo
 * puede ENCOGER (bajar no fabrica aire infinito) y desaparece en cuanto el
 * contenido real vuelve a alcanzar o subes. Si lo nuevo es de verdad más
 * corto, al final queda aire hasta que subas: la pantalla nunca se mueve
 * sola.
 *
 * ── Salvo cuando ES otra pantalla ────────────────────────────────────────
 * Conservar el sitio es lo correcto al cambiar de pestaña o de filtro, que
 * son la MISMA pantalla con otro contenido. Un paso de un asistente no: es
 * una pantalla nueva y se lee desde arriba. Sin distinguirlo, el paso 4 del
 * alta heredaba el desplazamiento del 3 (mucho más largo) y lo único a la
 * vista era el espaciador: pantalla en blanco hasta volver atrás y adelante,
 * o "aparezco hasta abajo" (reportado con capturas). Quien navega dentro
 * del mismo contenedor lo dice con `pantallaNueva(contenido)`.
 */
import { animacionesActivas } from './movimiento';

const REINICIAR = 'ancla-scroll:pantalla-nueva';
const BARRA_ARRIBA = 'ancla-scroll:barra-arriba';

/**
 * Se cambió de pestaña desde `barra` (bits/RubberSegment). Si la barra ya
 * quedó por ENCIMA del borde (se había bajado más allá), la página sube lo
 * justo para dejarla arriba y lo nuevo empieza ahí: conservar la posición
 * con una pestaña más corta dejaba la pantalla en blanco, solo espaciador
 * (visto en vídeo en Mi Resumen → Proyectos). Si la barra se ve, no se
 * mueve nada: es la misma pantalla con otro contenido.
 */
export function barraArriba(barra) {
    barra?.closest('ion-content')?.dispatchEvent(new CustomEvent(BARRA_ARRIBA, { detail: barra }));
}

/** Lo que hay en `contenido` (un `ion-content`) es otra pantalla: quita el
 *  espaciador, olvida la posición y sube al principio. */
export function pantallaNueva(contenido) {
    contenido?.dispatchEvent(new CustomEvent(REINICIAR));
}
const anclados = new WeakSet();
// Las cajas que se están deslizando por `deslizarA`: ese movimiento es el
// del ancla, no un salto que haya que deshacer.
const deslizandose = new WeakSet();
// Dónde dejó la caja el último cuadro de `deslizarA`: si el navegador la mueve
// por su cuenta a media subida, se devuelve ahí; y si el aviso de ese último
// cuadro llega cuando la subida ya terminó (WebKit lo manda un cuadro tarde),
// se reconoce como del ancla y no como un salto (ver `alDesplazar`).
const esperado = new WeakMap();
// Tras cambiar de pestaña, cuánto tiempo se vigila que la posición no se
// mueva sola (ver `alDesplazar`).
const GUARDIA_MS = 1500;

/**
 * Lleva `caja` hasta `y` con una curva suave (sale rápido y frena), en vez
 * de asignar `scrollTop` de golpe. Reportado: al cambiar de pestaña la subida
 * "casi me teletransporta". Si quien mira toca o mueve la rueda a medio
 * camino, se suelta: el gesto manda. Con reducir movimiento o gama baja,
 * directo. Cada cuadro mueve `scrollTop`, así que el ancla lo sigue como un
 * desplazamiento más (ver `alDesplazar`).
 */
function deslizarA(caja, y) {
    const desde = caja.scrollTop;
    const distancia = y - desde;
    if (!animacionesActivas() || Math.abs(distancia) < 2) {
        caja.scrollTop = y;
        return;
    }
    const duracion = Math.min(700, 320 + Math.abs(distancia) * 0.18);
    const inicio = performance.now();
    let suelto = false;
    deslizandose.add(caja);
    // Desde YA, no desde el primer cuadro: mientras React monta la lista
    // nueva el primer cuadro puede tardar cientos de ms, y en ese hueco
    // WebKit mandaba la vista al fondo (medido: 1400 → 3564 → 191). Lo que se
    // mueva antes de empezar vuelve al punto de partida.
    esperado.set(caja, desde);
    const soltar = () => { suelto = true; deslizandose.delete(caja); esperado.delete(caja); };
    caja.addEventListener('touchstart', soltar, { once: true, passive: true });
    caja.addEventListener('wheel', soltar, { once: true, passive: true });
    const cuadro = (t) => {
        if (suelto) return;
        const p = Math.min(1, (t - inicio) / duracion);
        caja.scrollTop = desde + distancia * (1 - (1 - p) ** 3);
        esperado.set(caja, caja.scrollTop);
        if (p < 1) requestAnimationFrame(cuadro);
        else {
            // `esperado` se queda con el destino hasta que llegue su aviso.
            deslizandose.delete(caja);
            caja.removeEventListener('touchstart', soltar);
            caja.removeEventListener('wheel', soltar);
        }
    };
    requestAnimationFrame(cuadro);
}

function anclar(contenido) {
    if (anclados.has(contenido)) return;
    anclados.add(contenido);
    contenido.getScrollElement?.().then((caja) => {
        if (!caja || !contenido.isConnected) return;
        let ultimo = caja.scrollTop;
        let espaciador = null;
        // Tras un cambio de pestaña, hasta cuándo se vigila la posición, y la
        // última vez que la persona tocó, arrastró o usó rueda/teclado aquí.
        let guardiaHasta = 0;
        let tocado = 0;
        const alTocarCaja = () => { tocado = performance.now(); };
        for (const ev of ['touchstart', 'touchmove', 'wheel', 'keydown', 'pointerdown']) {
            caja.addEventListener(ev, alTocarCaja, { passive: true });
        }

        const altoEspaciador = () => espaciador?.offsetHeight ?? 0;
        // El espaciador NUNCA mueve la vista. En WebKit (Safari, iPhone),
        // añadirlo o agrandarlo mandaba la vista al FONDO de la página en ese
        // mismo instante —medido: 1400 → 3564 justo en esta función— y de ahí
        // salían los saltos al cambiar de pestaña (luego 191, luego los
        // destellos a media subida). Chrome no lo hace. Si se movió, vuelve
        // a donde estaba antes de pintar.
        const poner = (alto) => {
            const antes = caja.scrollTop;
            if (alto <= 0) {
                espaciador?.remove();
                espaciador = null;
            } else {
                if (!espaciador) {
                    espaciador = document.createElement('div');
                    espaciador.className = 'ancla-scroll';
                    espaciador.setAttribute('aria-hidden', 'true');
                    contenido.append(espaciador);
                }
                espaciador.style.height = `${Math.ceil(alto)}px`;
            }
            if (Math.abs(caja.scrollTop - antes) > 1) caja.scrollTop = antes;
        };
        // Tope de desplazamiento SIN el espaciador.
        const topeNatural = () => caja.scrollHeight - altoEspaciador() - caja.clientHeight;
        let topeVisto = topeNatural();

        // Que se pueda VOLVER a `ultimo`. Con el contenido más corto que la
        // pantalla, `scrollHeight` vale el alto visible y no el real, así que
        // el espaciador calculado con él se quedaba corto: no llegaba a haber
        // scroll y la página se quedaba arriba ("me fuerza un scroll arriba",
        // Mi Resumen → Proyectos con la cuenta vacía). Se agranda lo que falte.
        const sostener = () => {
            for (let i = 0; i < 3; i++) {
                const alcance = caja.scrollHeight - caja.clientHeight;
                if (alcance >= ultimo - 1) break;
                poner(altoEspaciador() + (ultimo - alcance));
            }
            if (Math.abs(caja.scrollTop - ultimo) > 1) caja.scrollTop = ultimo;
        };

        // El contenido cambió de tamaño (tras el layout, antes de pintar).
        const alCambiar = () => {
            if (!contenido.isConnected) { soltar(); return; }
            topeVisto = topeNatural();
            const falta = ultimo - topeVisto;
            poner(falta > 1 ? falta : 0);
            if (falta > 1) sostener();
        };
        // Un desplazamiento. Puede ser tuyo… o el RECORTE del navegador, si
        // el contenido encogió en un layout forzado desde código (alguien
        // mide justo después de vaciar una lista): entonces el aviso de
        // `scroll` llega ANTES que el ResizeObserver. Se reconoce porque la
        // posición baja Y el tope también bajó; tú, al subir, no cambias el
        // tope. Este evento se atiende antes de pintar, así que el recorte
        // tampoco llega a verse.
        const alDesplazar = () => {
            // Justo tras cambiar de pestaña, una posición que cambia SOLA (sin
            // toque, rueda ni teclado, y sin ser la subida suave del ancla) es
            // el navegador reacomodando la vista mientras se reemplaza la
            // lista. En Safari pasaba así, sin recorte que detectar más abajo:
            // la vista saltaba de 535 a 191 px con la barra a la vista (medido
            // en WebKit). Se devuelve a donde estaba, antes de pintar.
            const ahora = performance.now();
            // A media subida suave, lo mismo: si la vista no está donde la dejó
            // el último cuadro, la movió el navegador (en WebKit se veía
            // 1400 → 3564 → 191 → 643: destellos). Vuelve a su sitio.
            const debia = esperado.get(caja);
            const delAncla = debia != null && Math.abs(caja.scrollTop - debia) <= 2;
            if (delAncla) {
                // Lo puso la subida: se acepta (sigue abajo y actualiza
                // `ultimo`). Terminada, ya no hay nada que esperar.
                if (!deslizandose.has(caja)) esperado.delete(caja);
            } else if (deslizandose.has(caja) && debia != null) {
                caja.scrollTop = debia;
                return;
            } else if (ahora < guardiaHasta && !deslizandose.has(caja) && ahora - tocado > 400
                && Math.abs(caja.scrollTop - ultimo) > 2) {
                sostener();
                return;
            }
            const tope = topeNatural();
            const recorte = caja.scrollTop < ultimo - 1 && tope < topeVisto - 1 && caja.scrollTop >= tope - 1;
            topeVisto = tope;
            if (recorte) {
                poner(ultimo - tope);
                sostener();
                return;
            }
            ultimo = caja.scrollTop;
            // Aquí el espaciador solo ENCOGE: bajar no fabrica aire.
            if (!espaciador) return;
            const falta = ultimo - tope;
            if (falta <= 1) poner(0);
            else if (falta < altoEspaciador()) poner(falta);
        };

        const reiniciar = () => {
            poner(0);
            caja.scrollTop = 0;
            ultimo = 0;
            topeVisto = topeNatural();
        };
        contenido.addEventListener(REINICIAR, reiniciar);

        // La barra de pestañas ya pasada: se sube a dejarla arriba (ver
        // `barraArriba`). Antes de que cambie el contenido, así el recorte
        // posterior ya parte de la posición nueva.
        const alCambiarPestana = (e) => {
            const barra = e.detail;
            if (!barra?.isConnected) return;
            const margen = 8;
            const y = Math.max(0, Math.round(caja.scrollTop + barra.getBoundingClientRect().top - caja.getBoundingClientRect().top - margen));
            // Aire DE SOBRA antes de que cambie el contenido, medido desde
            // donde se está AHORA (la subida es animada y empieza aquí): por
            // corto que llegue lo nuevo, el navegador no tiene qué recortar.
            // En Firefox la corrección del ResizeObserver llega después de
            // pintar y el recorte se veía un cuadro (el "parpadeo"). En cuanto
            // lo nuevo se mide, `alCambiar` lo deja en lo justo.
            poner(Math.max(altoEspaciador(), caja.scrollTop + caja.clientHeight));
            guardiaHasta = performance.now() + GUARDIA_MS;
            if (caja.scrollTop > y + 1) deslizarA(caja, y);
        };
        contenido.addEventListener(BARRA_ARRIBA, alCambiarPestana);

        const ro = new ResizeObserver(alCambiar);
        const observar = () => {
            // El espaciador, siempre el ÚLTIMO: si React añade un hijo al
            // final, quedaría un hueco en medio del contenido.
            if (espaciador && contenido.lastElementChild !== espaciador) contenido.append(espaciador);
            for (const hijo of contenido.children) {
                if (hijo !== espaciador && !hijo.slot) ro.observe(hijo);
            }
        };
        observar();
        // Hijos que llegan después (el contenido de una hoja que se monta).
        const mo = new MutationObserver(observar);
        mo.observe(contenido, { childList: true });
        caja.addEventListener('scroll', alDesplazar, { passive: true });

        function soltar() {
            ro.disconnect();
            mo.disconnect();
            caja.removeEventListener('scroll', alDesplazar);
            contenido.removeEventListener(REINICIAR, reiniciar);
            contenido.removeEventListener(BARRA_ARRIBA, alCambiarPestana);
            for (const ev of ['touchstart', 'touchmove', 'wheel', 'keydown', 'pointerdown']) {
                caja.removeEventListener(ev, alTocarCaja);
            }
            espaciador?.remove();
            espaciador = null;
            anclados.delete(contenido);
        }
    });
}

let puesto = false;

/** Una vez, desde main.jsx: ancla cada `ion-content` que aparezca. */
export function vigilarAnclaScroll() {
    if (puesto || typeof document === 'undefined') return;
    puesto = true;
    const buscar = (raiz) => {
        if (raiz.tagName === 'ION-CONTENT') anclar(raiz);
        for (const c of raiz.getElementsByTagName?.('ion-content') ?? []) anclar(c);
    };
    buscar(document.body);
    new MutationObserver((cambios) => {
        for (const cambio of cambios) {
            for (const nodo of cambio.addedNodes) if (nodo.nodeType === 1) buscar(nodo);
        }
    }).observe(document.body, { childList: true, subtree: true });
}

export default vigilarAnclaScroll;
