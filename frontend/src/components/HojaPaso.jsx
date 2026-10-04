/**
 * Lo que un paso del asistente tiene "de más" (guía, ajustes, el riego, la
 * distancia al pozo), en táctil: una HOJA nativa que sube desde abajo con su
 * tirador, y no un panel flotando sobre el mapa. Pedido: "prefiero que sean
 * modales que se abren en vez de paneles flotantes" — los flotantes se
 * descolocaban (columnas que desbordaban, filas que se tapaban).
 *
 *     <BarraHoja titulo="Riego" resumen="Elige cómo riegas" onClick={abrir} />
 *     <HojaPaso abierta={abierta} onCerrar={cerrar} titulo="Cómo riegas">…</HojaPaso>
 *
 * Mide lo que mide su contenido (con tope) y deja el mapa a la vista y
 * tocable, sin velo: lo que se elige se ve aplicarse encima.
 */
import { IonIcon, IonModal } from '@ionic/react';
import { chevronUp } from 'ionicons/icons';
import Cabecera from './bits/Cabecera';
import Boton from './bits/Boton';
import './HojaPaso.css';

export function HojaPaso({ abierta, onCerrar, titulo, children }) {
    // Altura AUTOMÁTICA (el patrón de "auto height sheet" de Ionic: un solo
    // punto de parada en 1 y `--height: auto`): mide lo que mide su contenido,
    // con tope en HojaPaso.css. Con puntos fijos (0.55) unas se quedaban
    // cortas y había que subirlas a mano (reportado).
    return (
        <IonModal
            isOpen={abierta}
            onDidDismiss={onCerrar}
            className="hoja-paso"
            breakpoints={[0, 1]}
            initialBreakpoint={1}
            // Sin velo: el mapa de detrás se sigue viendo y tocando.
            backdropBreakpoint={1}
            expandToScroll={false}
            handle
        >
            <div className="hoja-paso__pagina">
                <Cabecera variante="hoja" titulo={titulo}
                    fin={<Boton variante="claro" onClick={onCerrar}>Listo</Boton>} />
                <div className="hoja-paso__contenido">{children}</div>
            </div>
        </IonModal>
    );
}

// La hoja MINIMIZADA: una barra al pie con lo que falta o lo elegido. Tocarla
// abre la hoja (con su animación nativa).
export function BarraHoja({ icono, titulo, resumen, tono = 'normal', onClick }) {
    return (
        <button type="button" className={`barra-hoja barra-hoja--${tono}`} onClick={onClick} aria-haspopup="dialog">
            {icono && <IonIcon className="barra-hoja__icono" icon={icono} aria-hidden="true" />}
            <span className="barra-hoja__textos">
                <span className="barra-hoja__titulo">{titulo}</span>
                {resumen && <span className="barra-hoja__resumen">{resumen}</span>}
            </span>
            <IonIcon className="barra-hoja__abrir" icon={chevronUp} aria-hidden="true" />
        </button>
    );
}

export default HojaPaso;
