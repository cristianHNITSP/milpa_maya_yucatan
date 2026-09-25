/**
 * El aviso de "desliza para actualizar", del kit. El mismo para el dedo
 * (IonRefresher, AppLayout) y para la rueda del ratón (su gesto propio):
 * antes eran dos piezas distintas —el spinner de Ionic en el teléfono y una
 * etiqueta gris en escritorio— y ninguna decía cuánto faltaba.
 *
 * Una píldora arriba al centro con un aro que se LLENA mientras tiras y una
 * flecha hacia abajo; al pasar el umbral el aro se cierra, la píldora da un
 * pequeño salto, la flecha da media vuelta y dice "Suelta para actualizar";
 * mientras carga, el aro gira; al terminar, una palomita y "Actualizado" un
 * momento. Entra y sale
 * con el fundido del sistema (desenfoque + escala, sin `translate`, §1.4).
 *
 * `estado`: 'inactivo' | 'tirando' | 'listo' | 'cargando' | 'hecho'
 * `progreso`: 0..1 mientras se tira.
 */
import { IonIcon } from '@ionic/react';
import { arrowDown, checkmark } from 'ionicons/icons';
import './Actualizar.css';

const TEXTOS = {
    tirando: 'Desliza para actualizar',
    listo: 'Suelta para actualizar',
    cargando: 'Actualizando…',
    hecho: 'Actualizado',
};

export default function Actualizar({ estado, progreso = 0, slot }) {
    if (estado === 'inactivo') return null;
    const p = estado === 'tirando' ? Math.max(0, Math.min(1, progreso)) : 1;
    return (
        <div className="actualizar" data-estado={estado} role="status" aria-live="polite" slot={slot}>
            <span className="actualizar__aro" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                    <circle className="actualizar__pista" cx="12" cy="12" r="10" pathLength="1" />
                    <circle className="actualizar__lleno" cx="12" cy="12" r="10" pathLength="1" style={{ strokeDashoffset: 1 - p }} />
                </svg>
                {estado !== 'cargando' && (
                    // Hacia abajo mientras tiras; media vuelta al pasar el
                    // umbral (la señal de "ya puedes soltar").
                    <IonIcon icon={estado === 'hecho' ? checkmark : arrowDown} className="actualizar__flecha" />
                )}
            </span>
            <span className="actualizar__texto">{TEXTOS[estado]}</span>
        </div>
    );
}
