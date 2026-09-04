import './MarcaSimdes.css';

/**
 * El nombre de la app, con el mismo tratamiento en todos los sitios donde
 * aparece como marca: "SIM" en la tinta del texto, "DES" en el color
 * primario. Un solo componente y no seis copias del mismo `<span>` — si el
 * color cambia de token, cambia aquí y no hay que ir a buscarlo por toda la
 * app.
 *
 * Toma el tamaño y el peso de donde se use (un <h1> de login, un <h2> de
 * "Acerca de", un renglón de notificación): el componente solo parte el
 * color, no impone tipografía propia.
 */
const MarcaSimdes = () => (
    <span className="marca-simdes">
        SIM<span className="marca-simdes__des">DES</span>
    </span>
);

export default MarcaSimdes;
