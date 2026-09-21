/**
 * Un filo de color en el borde de lo que hay que destacar: lo
 * seleccionado, lo nuevo. Adaptado de React Bits (BorderGlow, JS+CSS).
 *
 * Capa DENTRO de la tarjeta, no envoltura (mismo criterio que
 * SpotlightCard): envolver una `IonCard` cambiaría sus márgenes y, al
 * marcarla, volvería a montar lo de dentro (el minimapa de una parcela).
 *
 * Sin el barrido del original. Reportado por el usuario en los avisos:
 * "esa animación extraña en el fondo no va, no van backgrounds animados
 * así". Y era un fallo además de un gusto: la máscara del barrido (anillo
 * XOR cono) dejaba ver el degradado DENTRO de la tarjeta donde el cono era
 * transparente. Ahora el anillo de 2 px aparece con un fundido y se queda
 * mientras dure `encendido`; nada se mueve por el fondo.
 */
import './bits.css';

export default function BorderGlow({ encendido = false }) {
    return <span className={`bits-borde${encendido ? ' bits-borde--encendido' : ''}`} aria-hidden="true" />;
}
