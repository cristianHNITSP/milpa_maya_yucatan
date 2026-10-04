import { useEffect, useRef } from 'react';

/**
 * Mantener presionado un control abre sus ACCIONES (menú), como en iOS y
 * Android. Pedido: "poder dejar presionado en elementos para acciones".
 *
 * Una instancia sirve para una fila entera de controles: `para(id)` devuelve
 * los manejadores de ESE control y `alMantener(id, elemento)` recibe cuál
 * fue (y el elemento, para anclarle el menú: bits/MenuAcciones). Un
 * toque corto sigue siendo su `onClick`; si el dedo (o el ratón) se queda
 * quieto `ms`, vibra, se llama `alMantener` y se anula el clic que vendría
 * al soltar. Moverse más de unos píxeles lo cancela (era un desplazamiento).
 * Clic derecho = lo mismo en escritorio.
 *
 * El clic al soltar se traga en la VENTANA, no en el control: el menú ya
 * está abierto y, si el control vive abajo (la paleta), el dedo se levanta
 * sobre un botón del propio menú — el clic lo cerraba o, peor, elegía
 * "Quitar…" sin que el usuario lo tocara.
 */
export function tragarClicAlSoltar() {
    const tragar = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    const alSoltar = (ev) => {
        window.removeEventListener('pointerup', alSoltar, true);
        window.removeEventListener('pointercancel', alSoltar, true);
        if (ev.type !== 'pointerup') return;
        window.addEventListener('click', tragar, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', tragar, { capture: true }), 400);
    };
    window.addEventListener('pointerup', alSoltar, true);
    window.addEventListener('pointercancel', alSoltar, true);
}

export function useMantenerPresionado(alMantener, ms = 450) {
    const estado = useRef({ t: 0, x: 0, y: 0 });
    const alMantenerRef = useRef(alMantener);
    useEffect(() => { alMantenerRef.current = alMantener; }, [alMantener]);
    useEffect(() => () => clearTimeout(estado.current.t), []);

    const soltar = () => clearTimeout(estado.current.t);
    return {
        para: (id) => ({
            onPointerDown: (ev) => {
                if (ev.pointerType === 'mouse' && ev.button !== 0) return;
                const e = estado.current;
                const el = ev.currentTarget;
                e.x = ev.clientX; e.y = ev.clientY;
                clearTimeout(e.t);
                e.t = setTimeout(() => {
                    tragarClicAlSoltar();
                    navigator.vibrate?.(8);
                    alMantenerRef.current?.(id, el);
                }, ms);
            },
            onPointerMove: (ev) => {
                const e = estado.current;
                if (Math.hypot(ev.clientX - e.x, ev.clientY - e.y) > 8) clearTimeout(e.t);
            },
            onPointerUp: soltar,
            onPointerLeave: soltar,
            onPointerCancel: soltar,
            onContextMenu: (ev) => {
                ev.preventDefault();
                soltar();
                alMantenerRef.current?.(id, ev.currentTarget);
            },
        }),
    };
}

export default useMantenerPresionado;
