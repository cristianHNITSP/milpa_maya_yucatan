/**
 * Lo que está más abajo APARECE al llegar a él: un fundido con un poco de
 * escala y desenfoque, escalonado si entran varios a la vez. Al estilo de
 * los "aparece al desplazar" de React Bits (AnimatedContent / FadeContent),
 * pero instalado una sola vez para toda la app, como el ancla del scroll.
 *
 * Pedido: "una animación de aparición de poco en poco… conforme bajo
 * aparecen los elementos". Solo opacidad, escala y desenfoque —nunca el
 * tamaño ni la posición (§: cero translate)—, así que no cambia la altura de
 * nada y no puede volver a mover el scroll.
 *
 *   · Lo que ya se ve al montarse NO se oculta: nada parpadea al abrir.
 *   · Se observa con IntersectionObserver sobre elementos HTML (en iOS el
 *     de piezas SVG no avisa; el de HTML sí).
 *   · Con reducir movimiento o gama baja, nada: todo se ve directo.
 *   · Atributo `data-revelar` y no una clase: React reescribe `className`
 *     y se la quitaría a media animación. Al terminar se quita, y cada
 *     elemento recupera sus propias transiciones.
 */
import { animacionesActivas } from './movimiento';

// Filas de listas y tarjetas. Si un elemento ya está marcado, lo de dentro
// no se marca otra vez (una fila deslizable contiene su fila).
const SELECTOR = '.seccion .renglon, .guia-tarjeta, .swipe-row';
const ESCALON_MS = 45;
const ESCALON_MAX_MS = 240;
const DURACION_MS = 420; // la de liquid-glass.css

let puesto = false;

export function vigilarRevelado() {
    if (puesto || typeof window === 'undefined' || !('IntersectionObserver' in window)) return;
    puesto = true;

    // Los que siguen ocultos, para la red de seguridad de abajo.
    const ocultos = new Set();

    const io = new IntersectionObserver((entradas) => {
        const llegan = entradas.filter((e) => e.isIntersecting)
            .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        llegan.forEach((e, i) => {
            const el = e.target;
            io.unobserve(el);
            ocultos.delete(el);
            const retraso = Math.min(i * ESCALON_MS, ESCALON_MAX_MS);
            el.style.setProperty('--revelar-retraso', `${retraso}ms`);
            el.dataset.revelar = 'visto';
            // Por reloj y no por `transitionend`: si la transición se corta
            // (la fila se repinta, cambia su estilo) el aviso no llega nunca.
            setTimeout(() => {
                if (el.dataset.revelar !== 'visto') return;
                delete el.dataset.revelar;
                el.style.removeProperty('--revelar-retraso');
            }, DURACION_MS + retraso + 80);
        });
    }, { rootMargin: '0px 0px -6% 0px' });

    const marcar = (raiz) => {
        if (!animacionesActivas()) return;
        const lista = raiz.matches?.(SELECTOR) ? [raiz] : [];
        for (const el of raiz.querySelectorAll?.(SELECTOR) ?? []) lista.push(el);
        const abajo = window.innerHeight;
        for (const el of lista) {
            if (el.dataset.revelar || el.parentElement?.closest('[data-revelar]')) continue;
            // Solo lo que está POR DEBAJO de la pantalla: lo visible se queda.
            if (el.getBoundingClientRect().top <= abajo) continue;
            el.dataset.revelar = 'oculto';
            ocultos.add(el);
            io.observe(el);
        }
    };

    // Red de seguridad: en un desplazamiento rápido WebKit puede no avisar de
    // una fila que entró y salió entre dos comprobaciones; quedaba oculta
    // POR ENCIMA de la pantalla. Lo que ya quedó atrás se muestra en el acto.
    let pendiente = false;
    const repasar = () => {
        pendiente = false;
        for (const el of ocultos) {
            if (!el.isConnected) { ocultos.delete(el); io.unobserve(el); continue; }
            if (el.getBoundingClientRect().bottom < 0) {
                ocultos.delete(el);
                io.unobserve(el);
                delete el.dataset.revelar;
            }
        }
    };
    document.addEventListener('scroll', () => {
        if (pendiente || !ocultos.size) return;
        pendiente = true;
        requestAnimationFrame(repasar);
    }, { capture: true, passive: true });

    marcar(document.body);
    new MutationObserver((cambios) => {
        for (const cambio of cambios) {
            for (const nodo of cambio.addedNodes) if (nodo.nodeType === 1) marcar(nodo);
        }
    }).observe(document.body, { childList: true, subtree: true });
}

export default vigilarRevelado;
