import { useRef, useState } from 'react';
import { useDireccionSegmento } from '../utils/direccionSegmento';
import { useConservarScroll } from '../hooks/useConservarScroll';

/**
 * Lo que un filtro cambia, entra POR EL LADO del que viene (theme/segmentos.css,
 * `.filtrado`): las pastillas de un JellyRadio son una fila, igual que las
 * pestañas, así que elegir una más a la derecha trae el contenido desde la
 * derecha, y una más a la izquierda, desde la izquierda (pedido: "mover o
 * desplazar de izquierda a derecha según el contexto del jelly radio").
 *
 * `clave` es el valor del filtro y `orden` la lista de valores tal como van
 * las pastillas. Cada cambio remonta a los hijos (`key`) y vuelve a correr la
 * entrada. La PRIMERA pintura no anima: el panel de la pestaña ya entra con
 * `seg-entra` y dos entradas a la vez sobre la misma región es justo lo que
 * ese CSS evita para `lq-enter`. Estado derivado en el render (patrón de
 * React para "reaccionar a una prop"), igual que en ui/AvatarImg.jsx.
 */
export default function Filtrado({ clave, orden = [], children }) {
    const [inicial] = useState(clave);
    const [animar, setAnimar] = useState(false);
    if (!animar && clave !== inicial) setAnimar(true);
    const lado = useDireccionSegmento(clave, orden);
    // Cambiar de pastilla tampoco lleva arriba del todo (mismo motivo que
    // las pestañas): hooks/useConservarScroll.js.
    const ref = useRef(null);
    // `compartida`: cambiar de filtro no te mueve del sitio (es la misma
    // lista, filtrada); cambiar de PESTAÑA sí, porque cada una guarda la suya.
    useConservarScroll(clave, ref, { compartida: true });
    const clase = !animar ? 'filtrado filtrado--quieto'
        : `filtrado ${lado === 'seg-entra-der' ? 'filtrado--der' : lado === 'seg-entra-izq' ? 'filtrado--izq' : ''}`;
    return (
        <div ref={ref} key={clave} className={clase.trim()}>
            {children}
        </div>
    );
}
