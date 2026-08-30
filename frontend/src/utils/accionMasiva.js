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
export function avisarResultadoMasivo({ ok, fallidos }, participio, irA = null) {
    if (fallidos.length === 0) {
        avisoOk(`${ok.length} ${participio}.`);
        return;
    }

    // ── Llevar a lo que bloquea ─────────────────────────────────────────
    //
    // El backend dice a QUÉ está ligada la fila que no se pudo borrar
    // (`bloqueado_por`, ver app/common/masivo.py). Si hay UNA sola cosa
    // bloqueando, el aviso ofrece ir directo: "no puedes borrar esta parcela
    // porque su proyecto todavía existe" sin un botón deja al usuario
    // buscando ese proyecto a mano por la aplicación.
    //
    // Solo con una: con tres bloqueos distintos no hay un "ver" que valga
    // para los tres, y un botón que lleva a uno de ellos sin decir a cuál
    // confunde más de lo que ayuda.
    const bloqueos = fallidos.map((f) => f.bloqueado_por).filter(Boolean);
    const unico = bloqueos.length === 1 ? bloqueos[0] : null;
    const accion = unico && irA
        ? { texto: `Ver ${unico.nombre}`, onClick: () => irA(unico) }
        : null;

    if (ok.length === 0) {
        avisoError(
            fallidos.length === 1
                ? fallidos[0].error || 'No se pudo completar.'
                : `No se pudo completar ninguno de los ${fallidos.length}.`,
            'No se pudo completar la acción.',
            accion,
        );
        return;
    }
    avisoError(
        `${ok.length} ${participio}, ${fallidos.length} no se ${fallidos.length === 1 ? 'pudo' : 'pudieron'}.`,
        'No se pudo completar la acción.',
        accion,
    );
}
