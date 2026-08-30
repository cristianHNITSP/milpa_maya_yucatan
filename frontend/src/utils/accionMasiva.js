import { avisoOk, avisoError } from './avisos';

/**
 * Ejecutar una acción (soft delete, borrado definitivo, restaurar…) sobre
 * varios elementos a la vez.
 *
 * No hay un endpoint "masivo" en el backend, y no hace falta uno: cada fila
 * ya sabe auditarse, versionarse y devolver su propio 409 cuando algo la usa
 * (ver backend/app/catalogo/routes.py). Repetir esa llamada N veces reutiliza
 * toda esa lógica tal cual; un endpoint de lote la tendría que reimplementar
 * a mano, y peor, mezclar los errores de una fila con los de las demás.
 *
 * `Promise.allSettled` y no `Promise.all`: un elemento que falla (una bomba
 * que sigue usada por un proyecto, un usuario que ya no existe) no debe
 * tumbar a los demás — cada resultado se cuenta aparte.
 */
export async function ejecutarMasivo(ids, accion) {
    const resultados = await Promise.allSettled(ids.map((id) => accion(id)));
    const ok = [];
    const fallidos = [];
    resultados.forEach((r, i) => {
        (r.status === 'fulfilled' ? ok : fallidos).push(ids[i]);
    });
    return { ok, fallidos };
}

/**
 * El aviso de cierre de una acción masiva. `participio` va en plural y
 * concuerda con "elementos": "eliminados", "eliminados permanentemente",
 * "restaurados".
 */
export function avisarResultadoMasivo({ ok, fallidos }, participio) {
    if (fallidos.length === 0) {
        avisoOk(`${ok.length} ${participio}.`);
        return;
    }
    if (ok.length === 0) {
        avisoError(fallidos.length === 1
            ? 'No se pudo completar. Puede que algo lo esté usando.'
            : `No se pudo completar ninguno de los ${fallidos.length}. Puede que algo los esté usando.`);
        return;
    }
    avisoError(`${ok.length} ${participio}, ${fallidos.length} no se ${fallidos.length === 1 ? 'pudo' : 'pudieron'}.`);
}
