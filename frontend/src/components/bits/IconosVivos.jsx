/**
 * Iconos con vida para los botones que hacen algo que tarda: cada pieza del
 * dibujo se mueve por su cuenta según el estado del botón que los lleva
 * (`:hover`, `:active`, `.boton--cargando`, `data-fase` de
 * bits/SlideCommit::ConfirmarConBoton). Pedido: "una animación mucho más
 * elaborada" que un latido o un giro al pasar el ratón.
 *
 * Sin estado propio ni JS por cuadro: todo es CSS sobre las piezas del SVG
 * (IconosVivos.css). Van en `icono` de bits/Boton como elemento, y el botón
 * los deja en su sitio también mientras carga.
 */
import { useId } from 'react';

import './IconosVivos.css';

/** Descargar: la flecha cae en la bandeja, que acusa el golpe; cargando,
 *  siguen cayendo y la bandeja se va llenando. */
export function IconoDescarga() {
    const recorte = `descarga-${useId().replace(/:/g, '')}`;
    return (
        <svg className="icono-vivo icono-descarga" viewBox="0 0 24 24" aria-hidden="true">
            <defs>
                {/* La flecha desaparece AL ENTRAR en la bandeja, no al tocarla. */}
                <clipPath id={recorte}><rect x="0" y="-12" width="24" height="29.5" /></clipPath>
            </defs>
            <g clipPath={`url(#${recorte})`}>
                <g className="icono-descarga__flecha">
                    <path d="M12 3.5v10" />
                    <path d="M7.5 9.5 12 14l4.5-4.5" />
                </g>
            </g>
            <path className="icono-descarga__bandeja" d="M4 14.5v3.5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3.5" />
            <path className="icono-descarga__llenado" d="M7.5 17.2h9" pathLength="1" />
        </svg>
    );
}

/** Volver a generar: vuelta con rebote; pidiendo, el arco gira y respira
 *  como un indicador nativo; listo, se cierra en círculo con palomita;
 *  falló, se sacude con una cruz. */
export function IconoRegenerar() {
    return (
        <svg className="icono-vivo icono-regenera" viewBox="0 0 24 24" aria-hidden="true">
            <g className="icono-regenera__giro">
                <path className="icono-regenera__arco" d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" pathLength="1" />
                <path className="icono-regenera__punta" d="M18.2 3.4v3.9h-3.9" />
            </g>
            <circle className="icono-regenera__aro" cx="12" cy="12" r="7.5" pathLength="1" />
            <path className="icono-regenera__palomita" d="M8.6 12.3l2.4 2.4 4.5-4.9" pathLength="1" />
            <path className="icono-regenera__cruz" d="M9.6 9.6l4.8 4.8m0-4.8-4.8 4.8" pathLength="1" />
        </svg>
    );
}
