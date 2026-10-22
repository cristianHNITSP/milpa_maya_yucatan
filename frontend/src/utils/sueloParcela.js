// ¿El trazo en curso cae sobre la ciudad? (calles, edificios,
// infraestructura, sitios históricos, suelo construido)
//
// Pedido: "no podemos dimensionar sobre infraestructura y suelo básicamente de
// ciudad; validación backend y frontend, que no pueda bypasearse". El que
// manda es el backend (backend/app/gis/suelo_urbano.py: 409 al crear,
// redibujar, restaurar y dimensionar). Esto le pregunta a ESE mismo validador
// mientras se marcan las esquinas, en vez de reimplementar la regla aquí: así
// la pantalla y el servidor nunca discrepan, y vale en cualquier base de mapa
// (en la satelital las capas de calles y edificios ni siquiera se cargan).
import { apiFetch } from './apiCliente';

/**
 * `{ bloqueo, avisos }` del trazo (`[[lng, lat], …]`, abierto). `bloqueo` es
 * `{ texto, motivo, zonas }` si cae sobre la ciudad o es mayormente agua, y
 * `null` si no. `avisos` son las sugerencias del sitio (gis/sitio.py): no
 * impiden nada. Si la consulta falla (sin red, sin sesión) todo vacío: la
 * pantalla no puede decidir, y el guardado lo valida igual.
 */
export async function sitioDelTrazo(anillo, { signal } = {}) {
    const cerrado = [...anillo, anillo[0]];
    try {
        const r = await apiFetch('/api/gis/parcelas/validar-suelo', {
            method: 'POST',
            body: JSON.stringify({ geometry: { type: 'Polygon', coordinates: [cerrado] } }),
            signal,
        });
        return {
            bloqueo: r?.ok === false ? { texto: r.texto, motivo: r.motivo, zonas: r.zonas } : null,
            avisos: r?.avisos ?? [],
        };
    } catch {
        return { bloqueo: null, avisos: [] };
    }
}

/** Solo lo que impide trazar ahí (ver `sitioDelTrazo`), o `null`. */
export async function sueloDelTrazo(anillo, opciones) {
    return (await sitioDelTrazo(anillo, opciones)).bloqueo;
}

/** Sugerencias del sitio para donde irá el pozo (`[]` si falla la consulta). */
export async function avisosDelPozo([lng, lat], { signal } = {}) {
    try {
        const r = await apiFetch('/api/gis/pozo/avisos-sitio', {
            method: 'POST', body: JSON.stringify({ lng, lat }), signal,
        });
        return r?.avisos ?? [];
    } catch {
        return [];
    }
}
