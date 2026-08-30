import { avisoOk, avisoError } from './avisos';

/**
 * El aviso de cierre de una acción masiva.
 *
 * `resultado` es lo que devuelve el endpoint `eliminar-varios` (o
 * `-permanente`) de turno: `{ ok: [ids], fallidos: [{id, error}] }`. El
 * backend corre la regla de negocio de cada fila —versión antes de la baja,
 * auditoría, permisos, referencias que la bloquean— fila por fila y en una
 * sola petición (ver `app/common/masivo.py`); aquí solo se traduce el
 * resultado a un mensaje.
 *
 * `participio` va en plural y concuerda con "elementos": "eliminados",
 * "eliminados permanentemente".
 */
export function avisarResultadoMasivo({ ok, fallidos }, participio) {
    if (fallidos.length === 0) {
        avisoOk(`${ok.length} ${participio}.`);
        return;
    }
    if (ok.length === 0) {
        avisoError(fallidos.length === 1
            ? fallidos[0].error || 'No se pudo completar.'
            : `No se pudo completar ninguno de los ${fallidos.length}.`);
        return;
    }
    avisoError(`${ok.length} ${participio}, ${fallidos.length} no se ${fallidos.length === 1 ? 'pudo' : 'pudieron'}.`);
}
