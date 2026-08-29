import { apiFetch } from './apiCliente';

/** Tipos de suelo, con el ancho de banda húmeda que corresponde a cada uno.
 *
 *  Se cachea en memoria: son tres filas que no cambian, y la pantalla del
 *  riego se abre y cierra muchas veces. */
let cache = null;

export async function texturasSuelo() {
    if (cache) return cache;
    const { texturas } = await apiFetch('/api/parcelas/texturas-suelo');
    cache = texturas ?? [];
    return cache;
}
