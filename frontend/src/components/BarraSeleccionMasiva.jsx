import { IonButton, IonIcon } from '@ionic/react';
import { closeOutline } from 'ionicons/icons';
import './BarraSeleccionMasiva.css';

/**
 * Barra de acciones cuando hay filas marcadas con casilla — la misma en las
 * cuatro listas con papelera (usuarios, catálogo, agronomía, parcelas): dice
 * CUÁNTAS van marcadas y ofrece las acciones sobre ese lote. Ver
 * `useSeleccionMasiva` (el estado) y `utils/accionMasiva.js` (la ejecución).
 *
 * `acciones`: [{ clave, etiqueta, icono, color, onClick }]. Cada botón ya
 * lleva su confirmación propia (¿cuántos, cuáles, deshace o no?) — esta
 * barra solo ofrece el disparador, no decide el mensaje.
 */
const BarraSeleccionMasiva = ({ cantidad, onCancelar, acciones, procesando = false }) => {
    if (cantidad === 0) return null;

    return (
        <div className="barra-seleccion lq-sheet">
            <div className="barra-seleccion__info">
                <IonButton
                    fill="clear"
                    size="small"
                    className="sin-medallon"
                    onClick={onCancelar}
                    disabled={procesando}
                    aria-label="Cancelar selección"
                >
                    <IonIcon slot="icon-only" icon={closeOutline} />
                </IonButton>
                <span className="barra-seleccion__cuenta">
                    {cantidad} seleccionado{cantidad === 1 ? '' : 's'}
                </span>
            </div>
            <div className="barra-seleccion__acciones">
                {acciones.map((a) => (
                    <IonButton
                        key={a.clave}
                        size="small"
                        fill={a.fill ?? 'outline'}
                        color={a.color ?? 'danger'}
                        onClick={a.onClick}
                        disabled={procesando}
                    >
                        <IonIcon slot="start" icon={a.icono} />
                        {a.etiqueta}
                    </IonButton>
                ))}
            </div>
        </div>
    );
};

export default BarraSeleccionMasiva;
