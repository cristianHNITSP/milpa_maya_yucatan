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
 * La posición NO se lee durante el render (los refs no se pueden leer ahí):
 * se sigue con un oyente pasivo de `scroll`, y al cambiar `clave` se
 * restaura en el mismo cuadro (efecto de layout, antes de pintar) y otra vez
 * en los dos siguientes, por si lo nuevo termina de medirse tarde (gráficas
 * que se dibujan con ResizeObserver, imágenes).
 */
export function useConservarScroll(clave, ref) {
    const ultima = useRef(0);
    const restaurando = useRef(false);
    const primera = useRef(true);

    const caja = () => {
        const contenido = ref?.current?.closest?.('ion-content');
        return contenido?.shadowRoot?.querySelector('.inner-scroll') ?? null;
    };

    useEffect(() => {
        const c = caja();
        if (!c) return undefined;
        const alDesplazar = () => {
            // Mientras se restaura, lo que llega es el recorte del navegador:
            // guardarlo sería perder justo lo que se quiere conservar.
            if (!restaurando.current) ultima.current = c.scrollTop;
        };
        // La foto BUENA se toma al TOCAR, no al desplazar. Cuando el toque
        // cambia el filtro, lo de abajo se remonta, la página mide menos y
        // el navegador recorta el `scrollTop`; ese recorte llega como un
        // `scroll` más y se guardaba como si fuera la posición del usuario
        // —así que se "restauraba" justo al sitio equivocado—. Con la foto
        // del gesto, lo que se guarda es dónde estaba ANTES de tocar.
        const alTocar = () => { if (!restaurando.current) { ultima.current = c.scrollTop; } };
        c.addEventListener('scroll', alDesplazar, { passive: true });
        document.addEventListener('pointerdown', alTocar, { capture: true, passive: true });
        document.addEventListener('keydown', alTocar, { capture: true, passive: true });
        ultima.current = c.scrollTop;
        return () => {
            c.removeEventListener('scroll', alDesplazar);
            document.removeEventListener('pointerdown', alTocar, { capture: true });
            document.removeEventListener('keydown', alTocar, { capture: true });
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useLayoutEffect(() => {
        // La primera pintada no restaura nada: no hay nada que conservar.
        if (primera.current) { primera.current = false; return undefined; }
        const destino = ultima.current;
        if (destino <= 0) return undefined;
        const c = caja();
        if (!c) return undefined;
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
    }, [clave]);
}

export default useConservarScroll;
