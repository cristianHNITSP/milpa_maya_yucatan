// Lo que el sitio dice de una parcela guardada (backend gis/sitio.py): suelo
// estimado, sugerencias del terreno y del pozo. Aproximado y solo para
// orientar. Se pide una vez por parcela y trazo: la tarjeta de Mis Parcelas, el
// detalle y el panel de la tierra lo comparten sin repetir la consulta.
import { useEffect, useState } from 'react';
import { apiFetch } from './apiCliente';

const VACIO = { suelo: null, avisos: [], avisos_pozo: [] };
const cache = new Map(); // clave -> Promise<datos>

/** `clave` cambia cuando cambia el trazo o el pozo (p. ej. área y punto). */
export function sitioDeParcela(id, clave = '') {
    const k = `${id}|${clave}`;
    if (!cache.has(k)) {
        const p = apiFetch(`/api/gis/parcelas/${id}/sitio`)
            .then((r) => ({ ...VACIO, ...r }))
            .catch(() => { cache.delete(k); return VACIO; });
        cache.set(k, p);
    }
    return cache.get(k);
}

/** `parcela` guardada (id tipo «parcela-12» o numérico) -> datos del sitio. */
export function useSitioParcela(parcela, activo = true) {
    const id = parcela?.id != null ? String(parcela.id).split('-').pop() : null;
    const clave = `${parcela?.area_m2 ?? ''}|${JSON.stringify(parcela?.punto_equipo ?? null)}`;
    const [datos, setDatos] = useState({ clave: null, valor: VACIO });
    useEffect(() => {
        if (!id || !activo) return undefined;
        let vigente = true;
        sitioDeParcela(id, clave).then((valor) => { if (vigente) setDatos({ clave: `${id}|${clave}`, valor }); });
        return () => { vigente = false; };
    }, [id, clave, activo]);
    return datos.clave === `${id}|${clave}` ? datos.valor : VACIO;
}
