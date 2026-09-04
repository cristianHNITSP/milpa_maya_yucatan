import { apiFetch } from './apiCliente';

/** Accesorios de la conducción de respaldo, para cuando la parcela no los
 *  lista a mano — ver `AccesoriosPreset` en backend/app/parcelas/models.py.
 *
 *  Se cachea en memoria, mismo criterio que `texturasSuelo.js`. */
let cache = null;

export async function accesoriosPreset() {
    if (cache) return cache;
    const { accesorios } = await apiFetch('/api/parcelas/accesorios-preset');
    cache = accesorios ?? [];
    return cache;
}
