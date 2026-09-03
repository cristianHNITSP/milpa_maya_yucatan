import { apiFetch } from './apiCliente';

/** Separaciones de cinta de respaldo, para cuando ni el cultivo sugiere una
 *  ni hay medida a mano — ver `SeparacionCintaPreset` en
 *  backend/app/parcelas/models.py.
 *
 *  Se cachea en memoria, mismo criterio que `texturasSuelo.js`. */
let cache = null;

export async function separacionesPreset() {
    if (cache) return cache;
    const { separaciones } = await apiFetch('/api/parcelas/separaciones-preset');
    cache = separaciones ?? [];
    return cache;
}
