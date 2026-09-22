import { useRef } from 'react';
import { useDireccionSegmento } from '../utils/direccionSegmento';
import { useConservarScroll } from '../hooks/useConservarScroll';

/**
 * El contenido de una pestaña, y SOLO él.
 *
 * ── Qué se mueve al cambiar de pestaña ──────────────────────────────────
 *
 * Lo que cambia. Ni los indicadores de arriba, ni la propia barra de
 * pestañas: esos siguen ahí, dicen lo mismo y verlos deslizarse hace pensar
 * que se ha ido la pantalla entera. Se reportó tal cual — "se mueve todo
 * cuando realmente solo debería moverse el contenido de la tab".
 *
 * ── Y por qué es TAMBIÉN el contenedor de columnas ──────────────────────
 *
 * Porque si no, no funciona ninguna de las dos cosas. El reparto en dos
 * columnas se decide con `:has(> ion-list:nth-of-type(3))`, que cuenta listas
 * HIJAS DIRECTAS: un `<div>` metido en medio solo para animar las esconde del
 * selector y la pantalla se cae a una columna. Poniendo aquí la clase de
 * columnas, este bloque es a la vez lo que se anima y lo que se reparte, y
 * las listas vuelven a ser hijas directas de quien las cuenta.
 *
 * `.pagina-columnas` anidado no estorba al de fuera: el de fuera solo tiene a
 * este div y a las piezas que cruzan el ancho, así que nunca llega a las tres
 * listas que pide el selector para partirse.
 *
 * La `key` remonta el bloque, que es lo que hace que la animación vuelva a
 * dispararse en cada cambio.
 */
const PanelDeSegmento = ({ valor, orden, children }) => {
    const clase = useDireccionSegmento(valor, orden);
    // Cambiar de pestaña no debe llevarte arriba del todo: ver
    // hooks/useConservarScroll.js.
    const ref = useRef(null);
    useConservarScroll(valor, ref);
    return (
        <div ref={ref} key={valor} className={`pagina-columnas${clase ? ` ${clase}` : ''}`}>
            {children}
        </div>
    );
};

export default PanelDeSegmento;
