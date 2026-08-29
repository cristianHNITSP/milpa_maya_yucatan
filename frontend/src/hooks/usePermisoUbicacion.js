import { useCallback, useEffect, useState } from 'react';
import {
    ESTADO, consultarPermiso, pedirPermiso,
} from '../utils/permisoUbicacion';

/**
 * El permiso de ubicación como estado de React.
 *
 * Consulta al montar SIN pedir nada: saber en qué estado está no debe
 * disparar el diálogo del sistema. Pedirlo es una acción aparte, que arranca
 * de un toque del usuario — ver la cabecera de utils/permisoUbicacion.js
 * para el porqué (un "no" dado sin contexto no se puede deshacer sin ir a
 * los ajustes).
 *
 * Se revisa de nuevo al VOLVER a la pestaña: el permiso puede haber cambiado
 * fuera de la app —en los ajustes del teléfono, en el candado del
 * navegador— y sin esto la pantalla seguiría enseñando las instrucciones
 * para activarlo cuando ya está activo.
 */
export default function usePermisoUbicacion() {
    const [estado, setEstado] = useState(null);   // null = todavía mirando
    const [pidiendo, setPidiendo] = useState(false);

    const revisar = useCallback(() => {
        consultarPermiso().then(setEstado);
    }, []);

    useEffect(() => {
        revisar();
        const alVolver = () => { if (!document.hidden) revisar(); };
        document.addEventListener('visibilitychange', alVolver);
        return () => document.removeEventListener('visibilitychange', alVolver);
    }, [revisar]);

    const pedir = useCallback(async () => {
        setPidiendo(true);
        try {
            const nuevo = await pedirPermiso();
            setEstado(nuevo);
            return nuevo;
        } finally {
            setPidiendo(false);
        }
    }, []);

    return {
        estado,
        pidiendo,
        revisar,
        pedir,
        // Atajos, para que las pantallas no repitan la comparación.
        concedido: estado === ESTADO.CONCEDIDO,
        denegado: estado === ESTADO.DENEGADO,
        puedePreguntar: estado === ESTADO.PREGUNTAR,
        sinSoporte: estado === ESTADO.NO_DISPONIBLE,
        // El permiso está dado pero no hubo posición: se reintenta, no se
        // manda a los ajustes.
        sinSenal: estado === ESTADO.SIN_SENAL,
    };
}
