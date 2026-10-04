// El ancho real de un elemento, en vivo (ResizeObserver). Para que las
// gráficas de la guía dibujen con el ancho que tienen —todo el contenedor, en
// escritorio también— en vez de con uno fijo escalado: la curva se alarga y
// el texto conserva su tamaño (pedido: "deben ajustar de forma continua al
// tamaño del contenedor").
import { useLayoutEffect, useState } from 'react';

export function useAncho(ref, inicial = 320) {
    const [ancho, setAncho] = useState(inicial);
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        const medir = () => { const w = Math.round(el.getBoundingClientRect().width); if (w > 0) setAncho(w); };
        medir();
        const ro = new ResizeObserver(medir);
        ro.observe(el);
        return () => ro.disconnect();
    }, [ref]);
    return ancho;
}
