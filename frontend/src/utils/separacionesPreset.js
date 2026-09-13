import { apiFetch } from './apiCliente';

/** Separaciones de respaldo del goteo, para cuando no hay medida a mano —
 *  ver `SeparacionCintaPreset` en backend/app/parcelas/models.py.
 *
 *  ── Dos ejes, dos listas ───────────────────────────────────────────────
 *
 *  La tabla guarda DOS magnitudes que no son intercambiables:
 *
 *    · 'entre_cintas'  — de una manguera a la siguiente (0.30 a 1.50 m)
 *    · 'entre_goteros' — de un gotero al siguiente a lo largo de la MISMA
 *                        manguera (0.10 a 0.50 m)
 *
 *  La caché es POR EJE a propósito. Era una sola variable, y con dos ejes
 *  la primera pantalla que pidiera una lista dejaría a la otra enseñando
 *  la equivocada — números diez veces más chicos o más grandes en la
 *  pregunta de al lado, sin que nada avise.
 *
 *  Sin `eje` devuelve las dos, que es lo que hacía antes: quien ya llamaba
 *  así sigue funcionando igual. */
const cache = new Map();

export async function separacionesPreset(eje) {
    const clave = eje ?? '__todas__';
    if (cache.has(clave)) return cache.get(clave);

    const ruta = eje
        ? `/api/parcelas/separaciones-preset?eje=${encodeURIComponent(eje)}`
        : '/api/parcelas/separaciones-preset';
    const { separaciones } = await apiFetch(ruta);
    cache.set(clave, separaciones ?? []);
    return cache.get(clave);
}
