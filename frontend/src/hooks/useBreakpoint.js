import { useEffect, useState } from 'react';

// Breakpoints de Ionic (los mismos que usan ion-hide-* y los size-* del grid).
const QUERIES = {
    isMobile: '(max-width: 767px)',
    isTouch: '(max-width: 991px)',
    isDesktop: '(min-width: 992px)',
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
