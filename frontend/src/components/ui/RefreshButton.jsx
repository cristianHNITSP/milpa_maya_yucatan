import { useCallback, useRef } from 'react';
import Boton from '../bits/Boton';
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

    // bits/Boton claro: mientras recarga, el LatticeLoader del kit en el
    // sitio del icono y el rótulo se queda (el ancho no brinca).
    return (
        <Boton
            variante="claro"
            tam="sm"
            icono={refreshOutline}
            cargando={loading}
            onClick={handleClick}
            aria-label={label}
            {...rest}
        >
            {iconOnly ? null : label}
        </Boton>
    );
};

export default RefreshButton;
