/**
 * La mascota (la hoja de SIMDES con carita), en React. El dibujo vive en
 * utils/mascota.js (texto SVG, estático y nuestro: sin datos del usuario).
 */
import { useMemo } from 'react';
import { mascotaSVG } from '../utils/mascota';
import './Mascota.css';

export default function Mascota({ animo = 'contento', tam = 36, className = '' }) {
    // El MISMO objeto mientras no cambie la cara: React 19 reescribe el
    // innerHTML si el objeto es otro (compara el objeto, no el texto), y cada
    // render —pasar el mouse sobre un aviso lo pausa y lo vuelve a pintar—
    // rehacía el SVG y le cortaba la animación.
    const html = useMemo(() => ({ __html: mascotaSVG(animo) }), [animo]);
    return (
        <span
            className={`mascota-caja ${className}`.trim()}
            style={{ width: tam, height: tam }}
            aria-hidden="true"
            // SVG propio y fijo (utils/mascota.js), sin datos del usuario.
            dangerouslySetInnerHTML={html}
        />
    );
}
