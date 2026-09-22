/**
 * Una pastilla de dato o estado (el "chip" del sistema de diseño, §4):
 * sustituye a `IonChip` en toda la app. Lleva las MISMAS clases de siempre
 * (`chip-tint chip-tint--<tono>`, `map-chip`…), que ponen su color por
 * tokens; aquí solo la caja. `color` (el de Ionic) se traduce a su tinte.
 * Con `onClick` es un botón.
 */
import './Pastilla.css';

// `button`: herencia de IonChip; aquí lo que hace botón a la pastilla es el
// `onClick`. Se consume para que no llegue al DOM (React avisaba de un
// atributo no booleano `button="true"`).
// eslint-disable-next-line no-unused-vars
export default function Pastilla({ color, className = '', onClick, button, children, ...resto }) {
    const tinte = color && !/\bchip-tint--/.test(className) ? `chip-tint chip-tint--${color === 'medium' ? 'secondary' : color}` : '';
    const clases = ['pastilla', tinte, className].filter(Boolean).join(' ');
    if (onClick) {
        return <button type="button" className={`${clases} pastilla--boton`} onClick={onClick} {...resto}>{children}</button>;
    }
    return <span className={clases} {...resto}>{children}</span>;
}
