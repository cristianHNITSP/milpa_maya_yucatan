import { IonIcon } from '@ionic/react';
import { closeOutline } from 'ionicons/icons';
import HoldButton from './bits/HoldButton';
import Counter from './bits/Counter';
import './BarraSeleccionMasiva.css';
import Boton from './bits/Boton';

/**
 * Barra de acciones cuando hay filas marcadas con casilla — la misma en las
 * cuatro listas con papelera (usuarios, catálogo, agronomía, parcelas): dice
 * CUÁNTAS van marcadas y ofrece las acciones sobre ese lote. Ver
 * `useSeleccionMasiva` (el estado) y `utils/accionMasiva.js` (la ejecución).
 *
 * `acciones`: [{ clave, etiqueta, icono, color, onClick, mantener }]. Cada
 * botón ya lleva su confirmación propia (¿cuántos, cuáles, deshace o no?) —
 * esta barra solo ofrece el disparador, no decide el mensaje. Con
 * `mantener`, el botón es de mantener pulsado (bits/HoldButton): lo
 * definitivo (borrar para siempre) se confirma con el gesto, sin alerta, y
 * `onClick` se llama al completarlo.
 */
const BarraSeleccionMasiva = ({ cantidad, onCancelar, acciones, procesando = false }) => {
    if (cantidad === 0) return null;

    return (
        <div className="barra-seleccion lq-sheet">
            <div className="barra-seleccion__info">
                <Boton variante="claro" tam="sm" icono={closeOutline} className="sin-medallon" onClick={onCancelar} disabled={procesando} aria-label="Cancelar selección" />
                <span className="barra-seleccion__cuenta">
                    <Counter value={cantidad} /> seleccionado{cantidad === 1 ? '' : 's'}
                </span>
            </div>
            <div className="barra-seleccion__acciones">
                {acciones.map((a) => (a.mantener ? (
                    <HoldButton
                        key={a.clave}
                        size="sm"
                        icon={<IonIcon icon={a.icono} aria-hidden="true" />}
                        onHold={a.onClick}
                        disabled={procesando}
                    >
                        {a.etiqueta}
                    </HoldButton>
                ) : (
                    <Boton
                        tam="sm"
                        icono={a.icono}
                        key={a.clave}
                        // Cada acción trae su forma (`fill`) y su color como
                        // en IonButton: por omisión, contorno de peligro.
                        variante={(() => {
                            const fill = a.fill ?? 'outline';
                            const peligro = (a.color ?? 'danger') === 'danger';
                            if (fill === 'clear') return 'claro';
                            if (fill === 'outline') return peligro ? 'peligro' : 'secundario';
                            return peligro ? 'peligro' : 'principal';
                        })()}
                        className={(a.fill === 'clear' && (a.color ?? 'danger') === 'danger') ? 'boton--tinta-peligro' : ''}
                        onClick={a.onClick}
                        disabled={procesando}
                    >
                        
                        {a.etiqueta}
                    </Boton>
                )))}
            </div>
        </div>
    );
};

export default BarraSeleccionMasiva;
