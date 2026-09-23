import { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * Conserva el desplazamiento al cambiar de pestaña o de filtro.
 *
 * Cambiar el segmento (PanelDeSegmento) o una pastilla (Filtrado) REMONTA lo
 * de abajo. Entre que se va el contenido viejo y llega el nuevo, la página
 * mide menos, el navegador recorta el `scrollTop` a lo que quede, y cuando
 * el contenido vuelve a crecer la posición ya se perdió: la pantalla salta
 * arriba (reportado: "si cambio de pestaña o de jelly radio en móvil me
 * manda hacia arriba y es molesto").
 *
 * Cada valor de `clave` guarda LO SUYO: volver a una pestaña te deja donde
 * la dejaste, y entrar a una que no habías visitado te deja arriba, como en
 * cualquier app con pestañas. Arrastrar la posición de una pestaña a otra
 * (que es lo que hacía una sola posición compartida) dejaba a media página
 * de un contenido que no tiene nada que ver, o recortado a su tope.
 *
 * La posición se anota al EMPEZAR cada gesto (`pointerdown`, `keydown`) y
 * NUNCA en un `scroll`: el recorte que hace el navegador al remontar llega
 * como un `scroll` más, y guardarlo era guardar justo lo que se quiere
 * evitar (medido: 700 se guardaba como 262, el tope de la pestaña nueva).
 * Con la foto del gesto basta, porque cualquier toque posterior —incluido
 * el que cambia de pestaña— vuelve a retratar la posición de ese momento.
 *
 * Al cambiar `clave` se restaura en el mismo cuadro (efecto de layout, antes
 * de pintar) y se insiste mientras el contenido crece, por si lo nuevo
 * termina de medirse tarde (gráficas con ResizeObserver, imágenes).
 */
export function useConservarScroll(clave, ref, { compartida = false } = {}) {
    // Un FILTRO reordena la misma lista: quien filtra espera quedarse donde
    // está, así que todos sus valores comparten posición. Una PESTAÑA es otro
    // contenido: cada una guarda la suya (`compartida: false`).
    const llave = compartida ? '·' : clave;
    const posiciones = useRef(new Map());
    const viva = useRef(llave);
    const restaurando = useRef(false);
    const primera = useRef(true);

    const caja = () => {
        const contenido = ref?.current?.closest?.('ion-content');
        return contenido?.shadowRoot?.querySelector('.inner-scroll') ?? null;
    };

    useEffect(() => {
        // La caja NO existe todavía cuando esto corre la primera vez: el
        // `ion-content` aún no ha armado su shadow DOM, así que `caja()` da
        // null. Antes se rendía aquí —efecto con deps vacías, sin reintento—
        // y el hook se quedaba SIN oyentes para toda la vida de la página:
        // lo que parecía "conservar la posición" era el recorte del propio
        // navegador. Se engancha en cuanto aparece.
        const anotar = () => {
            const c = caja();
            // Mientras se restaura, lo que llega es el recorte del navegador:
            // guardarlo sería perder justo lo que se quiere conservar.
            if (c && !restaurando.current) posiciones.current.set(viva.current, c.scrollTop);
        };
        let caj = null;
        let pedido = 0;
        let intentos = 0;
        const enganchar = () => {
            caj = caja();
            if (!caj) {
                if (intentos++ < 90) pedido = requestAnimationFrame(enganchar);
                return;
            }
            anotar();
        };
        enganchar();
        // La foto BUENA se toma al TOCAR, no al desplazar. Cuando el toque
        // cambia el filtro, lo de abajo se remonta, la página mide menos y
        // el navegador recorta el `scrollTop`; ese recorte llega como un
        // `scroll` más y se guardaba como si fuera la posición del usuario
        // —así que se "restauraba" justo al sitio equivocado—. Con la foto
        // del gesto, lo que se guarda es dónde estaba ANTES de tocar.
        document.addEventListener('pointerdown', anotar, { capture: true, passive: true });
        document.addEventListener('keydown', anotar, { capture: true, passive: true });
        return () => {
            cancelAnimationFrame(pedido);
            document.removeEventListener('pointerdown', anotar, { capture: true });
            document.removeEventListener('keydown', anotar, { capture: true });
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useLayoutEffect(() => {
        // La primera pintada no restaura nada: no hay nada que conservar.
        if (primera.current) { primera.current = false; viva.current = llave; return undefined; }
        const destino = posiciones.current.get(llave) ?? 0;
        viva.current = llave;
        const c = caja();
        if (!c) return undefined;
        // Pestaña nueva: arriba del todo, y a propósito — si lo anterior era
        // más largo, el navegador deja el desplazamiento heredado a medias.
        if (destino <= 0) { c.scrollTop = 0; return undefined; }
        restaurando.current = true;

        // Se INSISTE mientras el contenido crece. Al cambiar de filtro, lo
        // primero que se pinta es el esqueleto —más corto que la lista— así
        // que en ese instante el tope de desplazamiento todavía no da para
        // volver a donde estabas; cuando llega la lista de verdad, ya nadie
        // lo intentaba y la pantalla se quedaba arriba (reportado: "aún me
        // sigue moviendo el scroll estos elementos"). El observador reacciona
        // a cada cambio de alto, y se para en cuanto llega al destino o
        // pasado el margen de gracia.
        let listo = false;
        const poner = () => {
            if (listo) return;
            const tope = Math.max(0, c.scrollHeight - c.clientHeight);
            c.scrollTop = Math.min(destino, tope);
            if (tope >= destino) listo = true;
        };
        poner();
        const ro = new ResizeObserver(poner);
        // El alto lo cambia el CONTENIDO, no la caja: se observa lo de dentro.
        for (const hijo of c.children) ro.observe(hijo);
        ro.observe(c);
        const r1 = requestAnimationFrame(poner);
        const fin = setTimeout(() => { poner(); listo = true; ro.disconnect(); restaurando.current = false; }, 1500);
        return () => {
            cancelAnimationFrame(r1);
            clearTimeout(fin);
            ro.disconnect();
            restaurando.current = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [llave, clave]);
}

export default useConservarScroll;
