import { IonButton, IonIcon } from '@ionic/react';
import { closeOutline } from 'ionicons/icons';
import './FilaDesplegable.css';

/**
 * Envoltorio de un panel que se despliega DENTRO de una lista (bajo su
 * fila): le pone una cabecera con el nombre y una X para cerrarlo AHÍ
 * MISMO, sin tener que volver a buscar el botón que lo abrió —que con el
 * panel expandido suele quedar fuera de la pantalla—. Reportado: "hay
 * menús tipo panel en candidatos y en tiendas que no tienen opción de
 * cerrarlos o minimizarlos".
 *
 * `onCerrar` normalmente es el MISMO setter que lo abrió (un toggle), así
 * que cerrar desde aquí y desde el botón de origen hacen lo mismo.
 */
const FilaDesplegable = ({ titulo, onCerrar, children, className = '' }) => (
    <div className={`catalogo-enlaces-fila ${className}`.trim()}>
        <div className="fila-desplegable__cab">
            <span className="fila-desplegable__titulo">{titulo}</span>
            {onCerrar && (
                <IonButton
                    fill="clear"
                    size="small"
                    className="sin-medallon"
                    onClick={onCerrar}
                    aria-label={`Cerrar ${titulo}`}
                >
                    <IonIcon slot="icon-only" icon={closeOutline} />
                </IonButton>
            )}
        </div>
        {children}
    </div>
);

export default FilaDesplegable;
