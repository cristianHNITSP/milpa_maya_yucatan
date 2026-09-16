import { svgDeCultivo } from '../utils/iconosCultivo';

/** Icono SVG del cultivo (ver utils/iconosCultivo.js). Decorativo: el nombre
 *  va siempre en texto al lado, así que se oculta a lectores de pantalla. */
const IconoCultivo = ({ nombre, tam = 18, className }) => {
    const svg = svgDeCultivo(nombre, tam);
    if (!svg) return null;
    return (
        <span
            className={`icono-cultivo${className ? ` ${className}` : ''}`}
            aria-hidden="true"
            style={{ display: 'inline-flex', width: tam, height: tam, flexShrink: 0 }}
            // Marcado constante del módulo; el nombre solo elige el dibujo.
            dangerouslySetInnerHTML={{ __html: svg }}
        />
    );
};

export default IconoCultivo;
