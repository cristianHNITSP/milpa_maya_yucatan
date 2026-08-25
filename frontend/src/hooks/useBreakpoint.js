import { useEffect, useState } from 'react';

// Breakpoints de Ionic (los mismos que usan ion-hide-* y los size-* del grid),
// MÁS una condición de alto.
//
// El alto hace falta porque un teléfono en horizontal supera los 992 px de
// ancho y, con un corte de solo anchura, se le daba el armazón de escritorio
// —raíl lateral, encabezado grande, dos columnas— en 390 px de alto. Se rompía
// entero. Un móvil tumbado sigue siendo un móvil: lo que le falta no es ancho,
// es alto.
//
// El mismo 32rem está en theme/desktop-nav.css; si se cambia, cámbialo en los
// dos o el CSS y el JS discreparán sobre qué pantalla es cuál.
const ALTO_ESCRITORIO = '(min-height: 32rem)';
const QUERIES = {
    isMobile: `(max-width: 767px), not all and ${ALTO_ESCRITORIO}`,
    isTouch: `(max-width: 991px), not all and ${ALTO_ESCRITORIO}`,
    isDesktop: `(min-width: 992px) and ${ALTO_ESCRITORIO}`,
};

const leer = () =>
    Object.fromEntries(
        Object.entries(QUERIES).map(([k, q]) => [k, window.matchMedia(q).matches]),
    );

/**
 * Estado de breakpoint para la lógica en JS (§8 del sistema de diseño).
 * Para VISIBILIDAD se usan los helpers `ion-hide-*` en el marcado, no esto:
 * este hook es solo para decisiones que no se pueden tomar con CSS
 * (qué componente montar, side de un menú, interface de un select…).
 */
export const useBreakpoint = () => {
    const [bp, setBp] = useState(leer);

    useEffect(() => {
        const mqls = Object.values(QUERIES).map((q) => window.matchMedia(q));
        const onChange = () => setBp(leer());
        mqls.forEach((mql) => mql.addEventListener('change', onChange));
        return () => mqls.forEach((mql) => mql.removeEventListener('change', onChange));
    }, []);

    return bp;
};

export default useBreakpoint;
