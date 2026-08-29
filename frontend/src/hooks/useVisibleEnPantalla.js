import { useEffect, useRef, useState } from 'react';

/**
 * ¿Este elemento está a la vista? — para no montar lo caro fuera de pantalla.
 *
 * ── El problema que resuelve ────────────────────────────────────────────
 *
 * Cada tarjeta de parcela (MecateCard) monta un MapView, y un MapView es
 * un contexto WebGL entero. Los navegadores tienen un tope de contextos
 * simultáneos —del orden de 8 a 16, sin API para consultarlo— y cuando se
 * pasa NO fallan: matan los más viejos. Eso es lo que salía en consola,
 * repetido y sin explicación aparente:
 *
 *     WebGL context was lost.        (x2, y otra vez, y otra vez)
 *     [perf][montaje] new maplibregl.Map=6224.0ms
 *
 * El mapa perdido se reconstruye, vuelve a pasarse del tope, y se pierde
 * otro: un ciclo que se retroalimenta. Los 6.2 s del primer montaje son
 * consecuencia, no causa — es la GPU recompilando shaders para contextos
 * que se acaban de destruir.
 *
 * `usePantallaVisible` (utils/cargaPerezosa.js) no sirve aquí: va con el
 * ciclo de vida de la PÁGINA de Ionic, y el problema es que dentro de una
 * página visible hay diez tarjetas de las que solo se ven dos.
 *
 * ── Cómo ────────────────────────────────────────────────────────────────
 *
 *     const [ref, visible] = useVisibleEnPantalla();
 *     <div ref={ref}>{visible ? <MapView …/> : <Marcador />}</div>
 *
 * El margen por omisión adelanta el montaje media pantalla, para que al
 * desplazarse el mapa ya esté listo y no se vea aparecer.
 *
 * `unaVez` para lo que solo debe cargarse (una imagen, una petición); por
 * omisión es false, que es lo que hace falta para WebGL: al salir de la
 * vista el mapa se DESMONTA y devuelve su contexto, que es justamente el
 * recurso escaso que se estaba agotando.
 */
export default function useVisibleEnPantalla({
    margen = '50% 0px',
    unaVez = false,
} = {}) {
    const ref = useRef(null);
    // Sin IntersectionObserver (navegador viejo, jsdom en pruebas) se
    // arranca en `true`: se pierde el ahorro, pero no la funcionalidad.
    const [visible, setVisible] = useState(
        () => typeof IntersectionObserver === 'undefined');

    useEffect(() => {
        const nodo = ref.current;
        if (!nodo || typeof IntersectionObserver === 'undefined') return undefined;

        const obs = new IntersectionObserver(([entrada]) => {
            if (entrada.isIntersecting) {
                setVisible(true);
                if (unaVez) obs.disconnect();
            } else if (!unaVez) {
                setVisible(false);
            }
        }, { rootMargin: margen });

        obs.observe(nodo);
        return () => obs.disconnect();
    }, [margen, unaVez]);

    return [ref, visible];
}
