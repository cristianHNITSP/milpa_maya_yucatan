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
        c.addEventListener('scroll', alDesplazar, { passive: true });
        ultima.current = c.scrollTop;
        return () => c.removeEventListener('scroll', alDesplazar);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useLayoutEffect(() => {
        // La primera pintada no restaura nada: no hay nada que conservar.
        if (primera.current) { primera.current = false; return undefined; }
        const destino = ultima.current;
        if (destino <= 0) return undefined;
        restaurando.current = true;
        const poner = () => {
            const c = caja();
            if (!c) return;
            // Nunca más allá del final: si lo nuevo es más corto, se queda
            // donde alcance, igual que haría el navegador.
            c.scrollTop = Math.min(destino, Math.max(0, c.scrollHeight - c.clientHeight));
        };
        poner();
        const r1 = requestAnimationFrame(poner);
        const r2 = setTimeout(() => { poner(); restaurando.current = false; }, 160);
        return () => { cancelAnimationFrame(r1); clearTimeout(r2); restaurando.current = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [clave]);
}

export default useConservarScroll;
