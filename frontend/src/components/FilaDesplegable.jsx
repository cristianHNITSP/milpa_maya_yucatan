
import { closeOutline } from 'ionicons/icons';
import './FilaDesplegable.css';
import Boton from './bits/Boton';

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
                <Boton variante="claro" tam="sm" icono={closeOutline} className="sin-medallon" onClick={onCerrar} aria-label={`Cerrar ${titulo}`} />
            )}
        </div>
        {children}
    </div>
);

export default FilaDesplegable;
