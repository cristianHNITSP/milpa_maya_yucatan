import { useCallback, useRef, useState } from 'react';

/**
 * Lectura al apuntar, para las gráficas del panel.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────
 * Una gráfica en pantalla es interactiva por defecto: la capa de lectura no es
 * un extra, es parte de la gráfica. Antes no había ninguna —se reportó como "al
 * pasar el mouse o presionar no sale más información de que en cierto punto hay
 * tal cosa"— salvo un `<title>` de SVG en la dispersión, que el navegador tarda
 * un segundo largo en mostrar, no sale nunca al tocar con el dedo, y no se puede
 * dar estilo.
 *
 * ── Ratón Y dedo, con el mismo código ───────────────────────────────────────
 * Se escucha `pointer*`, no `mouse*`: el mismo manejador cubre ratón, lápiz y
 * dedo. Cada marca engancha `pointerdown` Y `pointerenter`: con ratón manda el
 * segundo (pasar por encima sin pulsar), y con el dedo el primero, porque ahí
 * no existe "pasar por encima" y esperar al `enter` dejaba la lectura sin
 * abrirse en la mitad de los toques. Y `focus`/`blur` para quien navega con
 * teclado: la misma información por las tres vías, que es la regla.
 *
 * El tooltip NO es la única forma de llegar al dato. Cada barra lleva su valor
 * al lado y la dona su leyenda con cantidad y porcentaje: esto AÑADE detalle,
 * nunca lo esconde detrás de un gesto.
 *
 * ── Posición ────────────────────────────────────────────────────────────────
 * Se coloca respecto del contenedor de la gráfica, no de la página, y se
 * mantiene dentro de sus bordes: en un teléfono, un tooltip anclado al punto se
 * salía por la derecha en las barras largas.
 */
export function useTooltip() {
    const [lectura, setLectura] = useState(null);
    const cajaRef = useRef(null);

    const mostrar = useCallback((ev, contenido) => {
        const caja = cajaRef.current;
        if (!caja) return;
        const r = caja.getBoundingClientRect();
        // Con teclado no hay coordenadas de puntero: se usa el centro del
        // elemento enfocado, que es donde el lector espera ver la burbuja.
        const origen = ev.clientX != null && ev.clientX !== 0
            ? { x: ev.clientX, y: ev.clientY }
            : (() => {
                const e = ev.currentTarget?.getBoundingClientRect?.();
                return e ? { x: e.left + e.width / 2, y: e.top } : { x: r.left, y: r.top };
            })();
        // Se mantiene DENTRO de la caja de su gráfica. Sin esto, la burbuja del
        // último mes —que es el que más se consulta— se salía por la derecha y
        // quedaba cortada contra el borde de la tarjeta. El ancho se lee del
        // propio CSS (--tooltip-ancho) para no repetir el número en dos sitios.
        const ancho = parseFloat(getComputedStyle(caja).getPropertyValue('--tooltip-ancho')) || 112;
        const margen = 8;
        const bruto = origen.x - r.left;
        const x = Math.min(Math.max(bruto, ancho / 2 + margen), r.width - ancho / 2 - margen);
        // Cerca del borde de arriba no cabe encima del punto (se recortaba,
        // visto en el teléfono): entonces va DEBAJO (Tooltip.jsx, `abajo`).
        const y = origen.y - r.top;
        setLectura({ ...contenido, x, y, abajo: y < 76 });
    }, []);

    const ocultar = useCallback(() => setLectura(null), []);

    return { lectura, cajaRef, mostrar, ocultar };
}
