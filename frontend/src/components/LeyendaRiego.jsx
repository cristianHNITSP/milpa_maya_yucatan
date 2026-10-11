import { RIEGO_AGUA, RIEGO_TINTA, RIEGO_TUBO, RIEGO_PVC, RIEGO_PVC_FILO } from './graficas/paleta';
import './LeyendaRiego.css';

/**
 * Qué es cada cosa del mapa de riego — FUERA del mapa.
 *
 * El dibujo enseña dónde va todo, pero no dice qué es: una línea azul gruesa
 * y otra gris discontinua son dos cosas distintas y ninguna lleva su nombre
 * encima. Poner rótulos sobre el terreno ya se probó y estorbaba —tapan justo
 * la esquina donde está el equipo—, así que la explicación va debajo, donde
 * se lee sin quitar nada de vista.
 *
 * Las marcas se dibujan con los MISMOS colores y trazos que las capas del
 * mapa (MapView: `riego-tuberia`, `riego-cableado`), no con una aproximación:
 * una leyenda cuyo azul no es el azul del mapa no explica, confunde.
 */
const LeyendaRiego = ({ hayGoteo, hayAspersion, hayEquipo }) => {
    if (!hayGoteo && !hayAspersion && !hayEquipo) return null;

    return (
        <ul className="leyenda-riego">
            {hayGoteo && (
                <li>
                    <span className="leyenda-riego__marca" aria-hidden="true">
                        <svg viewBox="0 0 24 12">
                            <line
                                x1="1" y1="6" x2="23" y2="6"
                                stroke={RIEGO_AGUA} strokeWidth="2" strokeLinecap="round"
                            />
                            <circle cx="7" cy="6" r="1.6" fill={RIEGO_TINTA} />
                            <circle cx="17" cy="6" r="1.6" fill={RIEGO_TINTA} />
                        </svg>
                    </span>
                    Cinta de goteo, con sus goteros
                </li>
            )}
            {hayAspersion && (
                <li>
                    <span className="leyenda-riego__marca" aria-hidden="true">
                        <svg viewBox="0 0 24 12">
                            <circle cx="12" cy="9" r="2.4" fill={RIEGO_TINTA} />
                            <path
                                d="M12 7 Q18 2 22 9" fill="none"
                                stroke={RIEGO_AGUA} strokeWidth="2" strokeLinecap="round"
                            />
                            <path
                                d="M12 7 Q6 2 2 9" fill="none"
                                stroke={RIEGO_AGUA} strokeWidth="2" strokeLinecap="round"
                            />
                        </svg>
                    </span>
                    Aspersor
                </li>
            )}
            {hayEquipo && (
                <>
                    <li>
                        <span className="leyenda-riego__marca" aria-hidden="true">
                            <svg viewBox="0 0 24 12">
                                {/* PVC: claro con filo oscuro, como en el mapa
                                    (`riego-tuberia`) y en el diagrama. */}
                                <line x1="2" y1="6" x2="22" y2="6"
                                    stroke={RIEGO_PVC_FILO} strokeWidth="6.5" strokeLinecap="round" />
                                <line x1="2" y1="6" x2="22" y2="6"
                                    stroke={RIEGO_PVC} strokeWidth="4.5" strokeLinecap="round" />
                            </svg>
                        </span>
                        Tubería: del pozo a la orilla de los mecates
                    </li>
                    <li>
                        <span className="leyenda-riego__marca" aria-hidden="true">
                            <svg viewBox="0 0 24 12">
                                <line x1="1" y1="6" x2="23" y2="6"
                                    stroke={RIEGO_TUBO} strokeWidth="3" strokeLinecap="round" />
                            </svg>
                        </span>
                        Manguera: reparte el agua entre los mecates
                    </li>
                    <li>
                        <span className="leyenda-riego__marca" aria-hidden="true">
                            <svg viewBox="0 0 24 12">
                                <rect
                                    x="1.5" y="1.5" width="21" height="9"
                                    fill={RIEGO_TINTA} fillOpacity="0.14"
                                    stroke={RIEGO_TINTA} strokeWidth="1.4"
                                    strokeDasharray="3 2.5" strokeOpacity="0.75"
                                />
                            </svg>
                        </span>
                        Zona del equipo: dejar libre
                    </li>
                    <li>
                        <span className="leyenda-riego__marca" aria-hidden="true">
                            <svg viewBox="0 0 24 12">
                                {/* Discontinua, como en el mapa: es corriente,
                                    no agua. Una va en zanja y la otra por
                                    bandeja. */}
                                <line
                                    x1="1" y1="6" x2="23" y2="6"
                                    stroke={RIEGO_TINTA} strokeWidth="2.5"
                                    strokeLinecap="round" strokeDasharray="5 4"
                                />
                            </svg>
                        </span>
                        Cable: de los paneles al controlador y a la bomba
                    </li>
                </>
            )}
        </ul>
    );
};

export default LeyendaRiego;
