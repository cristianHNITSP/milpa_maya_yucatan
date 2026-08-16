import { useCallback, useRef } from 'react';
import { IonButton, IonIcon } from '@ionic/react';
import { refreshOutline } from 'ionicons/icons';

/**
 * Botón de refrescar, según §6 del sistema de diseño.
 *
 * - El icono GIRA mientras carga (.lq-spin), la etiqueta se colapsa.
 * - Ancho estable: el texto se reserva con `visibility` en vez de desmontarse,
 *   para que el botón no brinque al empezar/terminar la carga.
 * - Anti-spam: ignora clics repetidos dentro de `debounceMs`.
 * - Siempre muestra la palabra (no es un icono mudo); si se fuerza
 *   `iconOnly`, conserva el aria-label.
 */
const RefreshButton = ({
    loading = false,
    onReload,
    label = 'Actualizar',
    iconOnly = false,
    debounceMs = 600,
    ...rest
}) => {
    const ultimoClic = useRef(0);

    const handleClick = useCallback(() => {
        const ahora = Date.now();
        if (loading || ahora - ultimoClic.current < debounceMs) return;
        ultimoClic.current = ahora;
        onReload?.();
    }, [loading, onReload, debounceMs]);

    return (
        <IonButton
            fill="clear"
            size="small"
            onClick={handleClick}
            disabled={loading}
            aria-label={label}
            aria-busy={loading || undefined}
            {...rest}
        >
            <IonIcon
                slot={iconOnly ? 'icon-only' : 'start'}
                icon={refreshOutline}
                className={loading ? 'lq-spin' : undefined}
                aria-hidden="true"
            />
            {!iconOnly && (
                <span style={{ visibility: loading ? 'hidden' : 'visible' }}>{label}</span>
            )}
        </IonButton>
    );
};

export default RefreshButton;
