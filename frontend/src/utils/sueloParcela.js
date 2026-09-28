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
 * `{ texto, motivo, zonas }` si el anillo (`[[lng, lat], …]`, abierto) cae
 * sobre la ciudad; `null` si no. Si la consulta falla (sin red, sin sesión)
 * también `null`: la pantalla no puede decidir, y el guardado lo valida igual.
 */
export async function sueloDelTrazo(anillo, { signal } = {}) {
    const cerrado = [...anillo, anillo[0]];
    try {
        const r = await apiFetch('/api/gis/parcelas/validar-suelo', {
            method: 'POST',
            body: JSON.stringify({ geometry: { type: 'Polygon', coordinates: [cerrado] } }),
            signal,
        });
        return r?.ok === false ? { texto: r.texto, motivo: r.motivo, zonas: r.zonas } : null;
    } catch {
        return null;
    }
}
