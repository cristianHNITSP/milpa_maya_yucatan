import { IonItem, IonLabel, IonIcon, IonNote, IonButton } from '@ionic/react';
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
 * estarlo. Va como texto secundario, no como botón — el botón lo convertiría
 * otra vez en lo importante de la pantalla.
 *
 * `className` es opcional: para cuando ESTE vacío es lo único que hay en la
 * pantalla (no una fila más entre otras) y el padding discreto de por
 * defecto se ve corto — ver `.candidatos-vacio` en CandidatosPanel.jsx.
 */
const ListaVacia = ({ icono, children, detalle = null, accion = null, className = '' }) => (
    <IonItem lines="none" className={`lista-vacia${className ? ` ${className}` : ''}`}>
        {icono && <IonIcon slot="start" icon={icono} aria-hidden="true" />}
        <IonLabel className="ion-text-wrap">
            <p className="lista-vacia__texto">{children}</p>
            {detalle && <IonNote className="lista-vacia__detalle">{detalle}</IonNote>}
        </IonLabel>
        {/* `accion` = `{ texto, onClick, icono }`, para el vacío que LLEVA a
            donde se resuelve: decir qué falta sin decir dónde arreglarlo deja
            al usuario buscando la pantalla por su cuenta.

            En `clear` y pequeño: sigue siendo un estado vacío, y un botón
            sólido lo devolvería a ser lo más llamativo de la pantalla. */}
        {accion && (
            <IonButton slot="end" size="small" fill="clear" onClick={accion.onClick}>
                {accion.texto}
                {accion.icono && <IonIcon slot="end" icon={accion.icono} />}
            </IonButton>
        )}
    </IonItem>
);

export default ListaVacia;
