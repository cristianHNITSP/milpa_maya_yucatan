import { useCallback, useEffect, useState } from 'react';
import {
    listarDesactualizados, onCambioDescargas, comprobarActualizaciones,
    mantenimientoDescargas, volverADescargar, SinEspacioError,
} from '../utils/relieveOffline';
import { avisoOk, presentarAviso, AVISO_DESCARTABLE } from '../utils/avisos';

/**
 * Descargas sin conexión cuya versión del servidor cambió (ver
 * `comprobarActualizaciones` en utils/relieveOffline.js).
 *
 * Cuentan en la campana hasta que se vuelven a descargar: no hay "marcar como
 * visto", porque el aviso deja de ser cierto justo cuando se actualiza, igual
 * que los "Primeros pasos". El progreso de una actualización en curso se
 * comparte entre las instancias (campana del raíl, de la barra y el panel).
 */
const progresos = new Map(); // id de paquete -> fracción 0..1
const suscritosProgreso = new Set();
const avisarProgreso = () => suscritosProgreso.forEach((cb) => cb(new Map(progresos)));

export function useAvisosDescargas() {
    const [desactualizados, setDesactualizados] = useState([]);
    const [enCurso, setEnCurso] = useState(() => new Map(progresos));

    useEffect(() => {
        let vivo = true;
        const recargar = () => listarDesactualizados().then((l) => { if (vivo) setDesactualizados(l); });
        recargar();
        const quitar = onCambioDescargas(recargar);
        suscritosProgreso.add(setEnCurso);
        mantenimientoDescargas();
        // Al volver la conexión: lo que cambió mientras no había red.
        const alConectar = () => comprobarActualizaciones();
        window.addEventListener('online', alConectar);
        return () => {
            vivo = false;
            quitar();
            suscritosProgreso.delete(setEnCurso);
            window.removeEventListener('online', alConectar);
        };
    }, []);

    const actualizar = useCallback(async (paquete) => {
        if (progresos.has(paquete.id)) return;
        progresos.set(paquete.id, 0);
        avisarProgreso();
        try {
            await volverADescargar(paquete, (f) => { progresos.set(paquete.id, f); avisarProgreso(); });
            avisoOk(`${paquete.nombre} actualizado.`);
        } catch (err) {
            presentarAviso({
                message: err instanceof SinEspacioError
                    ? `No hay espacio para actualizar ${paquete.nombre}. ${err.message}.`
                    : `No se pudo actualizar ${paquete.nombre}. Revisa tu conexión.`,
                duration: 3200, position: 'top', color: 'danger', ...AVISO_DESCARTABLE,
            });
        } finally {
            progresos.delete(paquete.id);
            avisarProgreso();
        }
    }, []);

    return { desactualizados, pendientes: desactualizados.length, enCurso, actualizar };
}
