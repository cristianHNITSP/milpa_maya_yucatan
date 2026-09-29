import { useState } from 'react';
import { useDireccionSegmento } from '../utils/direccionSegmento';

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
/*
 * `esperando`: ya se pidió otro valor y todavía no llega. `clave` debe ser la
 * de lo que SE ESTÁ VIENDO (no la de la pastilla recién tocada): así lo de
 * antes se queda, atenuado, hasta que lo nuevo está listo y entra una sola
 * vez. Cambiar la clave al tocar vaciaba el bloque y lo sustituía por un
 * esqueleto más corto: la página se encogía bajo el dedo, el navegador
 * recortaba el desplazamiento y, en Firefox, el scroll daba tirones y
 * parpadeaba (medido: 3094 → 1415 px al cambiar de pastilla; reportado:
 * "me vuelve loco el scroll… parpadeos").
 */
export default function Filtrado({ clave, orden = [], esperando = false, children }) {
    const [inicial] = useState(clave);
    const [animar, setAnimar] = useState(false);
    if (!animar && clave !== inicial) setAnimar(true);
    const lado = useDireccionSegmento(clave, orden);
    // Cambiar de pastilla no mueve la pantalla: utils/anclaScroll.js.
    const clase = !animar ? 'filtrado filtrado--quieto'
        : `filtrado ${lado === 'seg-entra-der' ? 'filtrado--der' : lado === 'seg-entra-izq' ? 'filtrado--izq' : ''}`;
    return (
        <div key={clave} className={`${clase.trim()}${esperando ? ' filtrado--esperando' : ''}`} aria-busy={esperando || undefined}>
            {children}
        </div>
    );
}
