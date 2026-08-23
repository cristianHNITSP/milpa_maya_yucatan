import logoCicy from '../assets/logo-cicy.png';
import './AccesoShell.css';

/**
 * Armazón compartido de ACCESO y REGISTRO.
 *
 * Los dos formularios son la misma pantalla en dos momentos, así que viven
 * dentro del mismo contenedor y se turnan — no se navega entre ellos.
 *
 * ── Escritorio: panel de marca que se desliza ───────────────────────────────
 *
 * En pantalla ancha la pantalla se parte en dos: el formulario a un lado y un
 * panel de marca al otro. Al cambiar de acceso a registro, el panel CRUZA al
 * lado contrario y los formularios se turnan bajo él. Es el patrón de las
 * pantallas de acceso modernas y resuelve de paso el lienzo vacío que quedaba
 * a los lados de una tarjeta suelta.
 *
 * ⚠️ USA `translateX`, que §1.4 prohíbe. Es la misma EXTENSIÓN de la excepción
 * de §14.6 que ya se aplicó a los pasos del alta de parcela, y por el motivo
 * que ese apartado da: el movimiento lateral es AQUÍ el contenido — el panel
 * cambiando de lado es lo que cuenta que has pasado de una pantalla a la otra.
 * Con escala y opacidad no queda nada de eso.
 *
 * La prohibición sigue vigente para todo lo demás.
 *
 * ── Móvil ───────────────────────────────────────────────────────────────────
 *
 * No hay panel ni dos columnas: no cabe. Los formularios se turnan con una
 * entrada direccional corta, la misma idea que entre pasos del alta.
 */
const AccesoShell = ({ enRegistro, login, registro }) => (
    <div className={`acceso${enRegistro ? ' acceso--registro' : ''}`}>
        {/* Panel de marca. `aria-hidden`: es decorativo y su texto se repite
            dentro de cada formulario, así que un lector de pantalla que lo
            leyera solo diría dos veces lo mismo. */}
        <aside className="acceso__marca" aria-hidden="true">
            {/* El logo del CICY vive AQUÍ en escritorio, no dentro del
                formulario: es de la institución, no del formulario, así que
                viaja con el panel de marca de un lado al otro. Dentro de la
                tarjeta se quedaba quieto mientras todo lo demás cruzaba, que
                era justo lo que hacía que el cambio no se leyera completo.
                En móvil no hay panel y el logo sigue en el formulario (ver
                LoginPage.css). */}
            <img
                className="acceso__marca-logo"
                src={logoCicy}
                alt=""
            />
            {/* `key`: al cambiar de pantalla este bloque se REMONTA a
                propósito, y por eso vuelve a correr su entrada liquid glass.
                Sin la key React solo cambiaría el texto y la animación —que ya
                terminó— no se repetiría: el texto cambiaría de golpe a mitad
                del viaje del panel. */}
            <div className="acceso__marca-texto" key={enRegistro ? 'reg' : 'log'}>
                <p className="acceso__marca-titulo">
                    {enRegistro ? 'Bienvenido de vuelta' : 'Tu milpa, medida'}
                </p>
                <p className="acceso__marca-sub">
                    {enRegistro
                        ? 'Si ya tienes cuenta, entra y sigue donde lo dejaste'
                        : 'Marca tu parcela, reparte tus cultivos y calcula tu sistema de riego solar'}
                </p>
            </div>
        </aside>

        {/* Los DOS formularios se montan siempre y se turnan por CSS, no con un
            ternario: desmontar y montar perdería lo escrito al cambiar de
            pantalla por error, y además no habría nada que animar en la que
            sale. */}
        <div className="acceso__panel acceso__panel--login">{login}</div>
        <div className="acceso__panel acceso__panel--registro">{registro}</div>
    </div>
);

export default AccesoShell;
