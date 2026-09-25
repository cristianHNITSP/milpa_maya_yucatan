import { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * Mantener y deslizar, con el dedo: el gesto del Dock para cualquier control.
 *
 * El Dock (bits/Dock.jsx) es la referencia de lo que se siente bien: un toque
 * corto es un toque; si el dedo se QUEDA quieto un instante, el control se
 * "enciende" y a partir de ahí sigue al dedo; al soltar, se elige lo que quedó
 * debajo. Este hook lleva ese mismo gesto a los controles que viven DENTRO de
 * páginas que se desplazan (RubberSegment, JellyRadio, GlideSelect), donde el
 * Dock puede permitirse `touch-action: none` y ellos no: el dedo tiene que
 * poder seguir desplazando la página o la tira cuando lo que quiere es eso.
 *
 * ── Cómo se reparte el dedo (el modelo de `UIScrollView` de iOS) ─────────
 *   · Se MUEVE antes de la espera: es un desplazamiento. El gesto se suelta
 *     entero al navegador (ni un `preventDefault`), que desplaza como siempre.
 *     Excepción, igual que el Dock: si el control no tiene nada que desplazar
 *     en el eje del arrastre (`armarDeLado`), arrastrar de lado arma al acto.
 *   · Se QUEDA quieto la espera (220 ms, la del Dock): se arma. Desde ahí cada
 *     `touchmove` se cancela —la página ya no se mueve debajo— y el control
 *     sigue al dedo. Si el dedo llega al filo de una caja que se desplaza
 *     (`caja`), la caja corre sola hacia ese lado, como en iOS.
 *   · Suelta armado: `alSoltar(índice bajo el dedo)`, y se cancela el clic
 *     sintético (iría al elemento donde EMPEZÓ el toque).
 *
 * ── Las dos trampas por las que esto antes no funcionaba en iPhone ───────
 *   1. El oyente de `touchmove` NO pasivo tiene que existir ANTES del primer
 *      movimiento. Si se añade después (al abrirse un menú, en un efecto de
 *      React), el navegador ya decidió que ese gesto es un desplazamiento y
 *      el `preventDefault` se ignora: "gana el vertical". Aquí se pone al
 *      montar, en el propio elemento, no en `document` —en el documento haría
 *      que TODO desplazamiento de la app esperase al hilo principal—.
 *   2. Los eventos de PUNTERO no sirven para esto en iOS: en cuanto Safari
 *      sospecha un desplazamiento, cancela el puntero (`pointercancel`) y el
 *      arrastre muere a medias. Van eventos `touch`.
 *
 * `opciones` se relee en cada evento (una ref), así que puede cambiar en cada
 * render sin volver a enganchar nada:
 *   indiceEn(x, y)        → índice bajo el dedo, o null
 *   alArmar(i, x, y, t)   al encenderse (`t`: marca de tiempo, en ms)
 *   alPasar(i, x, y, t)   en cada movimiento armado (y cuando la caja corre)
 *   alSoltar(i, x, y, t)  al levantar el dedo armado
 *   alCancelar()        si el sistema se quedó el gesto
 *   armarDeLado(dx, dy) → ¿este arrastre arma sin esperar?
 *   caja()              → { el, eje: 'x' | 'y' } que corre al llegar al filo
 *   activo()            → false lo apaga (desactivado, sin opciones…)
 */
export const ESPERA_MANTENER = 220;
const HOLGURA = 8;
const FILO = 40;
const CORRE_MAX = 14;

/** La caja que de verdad se desplaza en ese eje, desde `el` hacia arriba. */
export function cajaQueDesliza(el, eje = 'x') {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
        const sobra = eje === 'y' ? n.scrollHeight - n.clientHeight : n.scrollWidth - n.clientWidth;
        if (sobra <= 1) continue;
        const o = getComputedStyle(n)[eje === 'y' ? 'overflowY' : 'overflowX'];
        if (o === 'auto' || o === 'scroll') return n;
    }
    return null;
}

export function useMantenerYDeslizar(ref, opciones) {
    const op = useRef(opciones);
    // La última versión de las opciones, sin volver a enganchar los oyentes.
    useLayoutEffect(() => { op.current = opciones; });

    useEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        let g = null;

        const indice = (x, y) => op.current.indiceEn?.(x, y) ?? null;
        const parar = () => {
            if (!g) return;
            clearTimeout(g.reloj);
            cancelAnimationFrame(g.raf);
        };
        const armar = () => {
            if (!g || g.armado) return;
            g.armado = true;
            el.dataset.mantenido = '';
            navigator.vibrate?.(8);
            op.current.alArmar?.(indice(g.x, g.y), g.x, g.y, performance.now());
        };
        const cancelar = () => {
            if (!g) return;
            const estaba = g.armado;
            parar();
            g = null;
            delete el.dataset.mantenido;
            if (estaba) op.current.alCancelar?.();
        };

        // La caja corre sola mientras el dedo está pegado a su filo, y lo que
        // hay bajo el dedo cambia aunque el dedo no se mueva.
        const correr = () => {
            if (!g?.armado) return;
            const c = op.current.caja?.();
            if (!c?.el) return;
            const r = c.el.getBoundingClientRect();
            const [p, ini, fin] = c.eje === 'y' ? [g.y, r.top, r.bottom] : [g.x, r.left, r.right];
            let v = 0;
            if (p < ini + FILO) v = -CORRE_MAX * Math.min(1, (ini + FILO - p) / FILO);
            else if (p > fin - FILO) v = CORRE_MAX * Math.min(1, (p - (fin - FILO)) / FILO);
            if (!v) return;
            const antes = c.eje === 'y' ? c.el.scrollTop : c.el.scrollLeft;
            if (c.eje === 'y') c.el.scrollTop += v; else c.el.scrollLeft += v;
            const despues = c.eje === 'y' ? c.el.scrollTop : c.el.scrollLeft;
            if (despues === antes) return; // ya en el tope
            op.current.alPasar?.(indice(g.x, g.y), g.x, g.y, performance.now());
            g.raf = requestAnimationFrame(correr);
        };

        const alTocar = (e) => {
            if (g) cancelar();
            if (e.touches.length !== 1 || op.current.activo?.() === false) return;
            const t = e.touches[0];
            g = { x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY, armado: false, raf: 0 };
            g.reloj = setTimeout(armar, ESPERA_MANTENER);
        };
        const alMover = (e) => {
            if (!g) return;
            if (e.touches.length !== 1) { cancelar(); return; }
            const t = e.touches[0];
            g.x = t.clientX;
            g.y = t.clientY;
            if (!g.armado) {
                const dx = g.x - g.x0;
                const dy = g.y - g.y0;
                if (Math.hypot(dx, dy) <= HOLGURA) return;
                if (!op.current.armarDeLado?.(dx, dy)) { cancelar(); return; }
                clearTimeout(g.reloj);
                armar();
            }
            // El navegador ya se quedó el gesto (empezó a desplazar antes de
            // que esto se armara): no se le puede quitar; se cede limpio.
            if (!e.cancelable) { cancelar(); return; }
            e.preventDefault();
            op.current.alPasar?.(indice(g.x, g.y), g.x, g.y, e.timeStamp);
            cancelAnimationFrame(g.raf);
            g.raf = requestAnimationFrame(correr);
        };
        const alSoltar = (e) => {
            if (!g) return;
            const { armado, x, y } = g;
            parar();
            g = null;
            delete el.dataset.mantenido;
            if (!armado) return; // toque corto: lo atiende el clic de siempre
            if (e.cancelable) e.preventDefault(); // sin clic sintético
            op.current.alSoltar?.(indice(x, y), x, y, e.timeStamp);
        };
        // Android abre el menú contextual con el dedo quieto ~500 ms, y eso
        // cancela el toque a mitad del gesto.
        const sinMenu = (e) => { if (g) e.preventDefault(); };

        el.addEventListener('touchstart', alTocar, { passive: true });
        el.addEventListener('touchmove', alMover, { passive: false });
        el.addEventListener('touchend', alSoltar, { passive: false });
        el.addEventListener('touchcancel', cancelar, { passive: true });
        el.addEventListener('contextmenu', sinMenu);
        return () => {
            cancelar();
            el.removeEventListener('touchstart', alTocar);
            el.removeEventListener('touchmove', alMover);
            el.removeEventListener('touchend', alSoltar);
            el.removeEventListener('touchcancel', cancelar);
            el.removeEventListener('contextmenu', sinMenu);
        };
    }, [ref]);
}

export default useMantenerYDeslizar;
