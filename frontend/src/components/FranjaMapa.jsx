/**
 * La franja de arriba del mapa: la lectura (CoordinateChips) y "Marcar
 * parcela" en una fila que envuelve (MapPage.css). Cuando una pieza cambia
 * de sitio —el botón baja a la segunda fila porque la lectura creció o la
 * ventana se estrechó— el salto se ANIMA con FLIP: se recuerda dónde
 * estaba, y al verse en otro sitio arranca desde el viejo y viaja al nuevo
 * (reportado: "no tiene animación cuando cambia de posición").
 *
 * A mano y no con `layout` de motion: al redimensionar la ventana el
 * navegador ya movió la pieza antes de que React se entere, y motion no
 * tiene un "antes" que medir. Aquí el "antes" es la última posición vista.
 */
import { useLayoutEffect, useRef } from 'react';
import { animacionesActivas } from '../utils/movimiento';

export function FranjaMapa({ children }) {
    return <div className="map-hud-arriba">{children}</div>;
}

/** Una pieza de la franja cuya posición se anima al cambiar. */
export function PiezaFranja({ className, children }) {
    const ref = useRef(null);
    const ultimo = useRef(null);
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        // Posición de MAQUETACIÓN (offset*), ajena a la transformación que
        // esta misma animación aplica.
        const comprobar = () => {
            const ahora = { x: el.offsetLeft, y: el.offsetTop };
            const antes = ultimo.current;
            ultimo.current = ahora;
            if (!antes || !animacionesActivas()) return;
            const dx = antes.x - ahora.x;
            const dy = antes.y - ahora.y;
            if (!dx && !dy) return;
            el.animate(
                [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
                { duration: 380, easing: 'cubic-bezier(0.34, 1.4, 0.64, 1)' },
            );
        };
        comprobar();
        // La fila cambia de alto al envolver (una fila → dos) y la pieza de al
        // lado cambia de ancho al crecer: las dos avisan por aquí.
        const ro = new ResizeObserver(comprobar);
        ro.observe(el.parentElement);
        [...el.parentElement.children].forEach((h) => ro.observe(h));
        window.addEventListener('resize', comprobar);
        return () => { ro.disconnect(); window.removeEventListener('resize', comprobar); };
    }, []);
    // Y tras cada pintado (la lectura cambió por React).
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el || !ultimo.current) return;
        const ahora = { x: el.offsetLeft, y: el.offsetTop };
        const dx = ultimo.current.x - ahora.x;
        const dy = ultimo.current.y - ahora.y;
        ultimo.current = ahora;
        if ((dx || dy) && animacionesActivas()) {
            el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(0.34, 1.4, 0.64, 1)' });
        }
    });
    return <div ref={ref} className={className}>{children}</div>;
}
