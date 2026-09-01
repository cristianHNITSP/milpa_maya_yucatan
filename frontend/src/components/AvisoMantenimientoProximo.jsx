import { IonIcon } from '@ionic/react';
import { warningOutline } from 'ionicons/icons';

/**
 * Aviso PREVIO al mantenimiento — no bloquea nada, solo avisa.
 *
 * El backend (app/tasks.py::sync_climatology_nasa_power) publica
 * `MANTENIMIENTO_PROXIMO` por el hub un minuto ANTES de activar el bloqueo
 * real, para que quien ya esté con la app abierta pueda guardar lo que
 * tenga a medias — una parcela a medio trazar, un formulario a medio
 * llenar. Entrar en mantenimiento sin avisar tira ese trabajo sin más.
 *
 * Se queda arriba del todo, sobre el contenido normal (no lo reemplaza,
 * a diferencia de PantallaMantenimiento) — la persona sigue pudiendo
 * moverse y guardar durante ese minuto.
 */
export default function AvisoMantenimientoProximo({ segundos }) {
    return (
        <div
            role="status"
            style={{
                position: 'sticky', top: 0, zIndex: 1000,
                display: 'flex', alignItems: 'center', gap: '0.5rem',
                padding: '0.5rem 1rem',
                background: 'var(--ion-color-warning)',
                color: 'var(--ion-color-warning-contrast)',
                fontSize: '0.85rem',
            }}
        >
            <IonIcon icon={warningOutline} aria-hidden="true" />
            <span>
                Mantenimiento en {segundos}s — guarda lo que estés haciendo.
            </span>
        </div>
    );
}
