import { IonIcon } from '@ionic/react';
import Boton from './bits/Boton';
import Waves from './bits/Waves';
import './ListaVacia.css';

/**
 * "Aquí no hay nada todavía", dicho como lo que es.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────
 *
 * Un hueco no es una noticia. Los estados vacíos estaban escritos a mano en
 * cada pantalla —veinte sitios, cada uno a su manera— y varios usaban el
 * texto principal y un icono a tamaño normal, así que el aviso de "todavía
 * no tienes parcelas" pesaba en la pantalla más que el contenido de verdad.
 * Se reportó tal cual: "contrasta mucho para indicar que algo está vacío, se
 * ve muy principal".
 *
 * Aquí todo va en tono secundario y el icono pequeño: se lee sin llamar la
 * atención, que es exactamente lo que tiene que hacer la ausencia de datos.
 *
 * `accion` es opcional y sirve para el caso en que sí hay algo que hacer
 * ("traza una desde Mis Parcelas"): un vacío que además explica cómo dejar de
 * estarlo. Va como botón CLARO y pequeño: uno lleno lo convertiría otra vez
 * en lo importante de la pantalla.
 *
 * De fondo, las ondas de React Bits (bits/Waves), muy tenues: un hueco que
 * se mueve un poco se lee como "todavía no hay nada", no como un fallo.
 * Van en un marco propio, debajo del contenido.
 *
 * `className` es opcional: para cuando ESTE vacío es lo único que hay en la
 * pantalla (no una fila más entre otras) y el padding discreto de por
 * defecto se ve corto — ver `.candidatos-vacio` en CandidatosPanel.jsx.
 */
const ListaVacia = ({ icono, children, detalle = null, accion = null, className = '' }) => (
    <div className={`lista-vacia-marco ${className}`.trim()}>
        <Waves />
        <div className="lista-vacia">
            {icono && <IonIcon className="lista-vacia__icono" icon={icono} aria-hidden="true" />}
            <div className="lista-vacia__cuerpo">
                <p className="lista-vacia__texto">{children}</p>
                {detalle && <p className="lista-vacia__detalle">{detalle}</p>}
            </div>
            {/* `accion` = `{ texto, onClick, icono }`, para el vacío que LLEVA a
                donde se resuelve. Botón claro y pequeño: sigue siendo un
                estado vacío, y uno lleno lo volvería lo más llamativo. */}
            {accion && (
                <Boton variante="claro" tam="sm" iconoFin={accion.icono} onClick={accion.onClick}>
                    {accion.texto}
                </Boton>
            )}
        </div>
    </div>
);

export default ListaVacia;
