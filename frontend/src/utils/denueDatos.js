// Negocios reales (DENUE/INEGI) para complementar los íconos de POI de
// OpenStreetMap — ver backend/app/gis/denue.py para el porqué completo:
// verificado en vivo que OSM casi no tiene nada mapeado en pueblos chicos de
// Yucatán (Telchac Pueblo: 9 POI de OSM, 2 útiles, contra 345 negocios
// reales en DENUE a 1.5km del centro). Este archivo solo pide los datos al
// endpoint propio (que ya hace de intermediario ante INEGI, con caché); la
// categoría que devuelve cada negocio (`categoria`) ya viene resuelta a uno
// de los 6 grupos de utils/poiIconos.js, así que un negocio de DENUE usa
// exactamente el mismo glifo que uno de OSM sin tratamiento aparte aquí.
import { GIS_BASE } from './gisRasterDatos';

/**
 * Negocios de DENUE en un radio (metros) alrededor de un punto, como
 * FeatureCollection GeoJSON lista para `source.setData()`. `signal` para
 * cancelar la petición anterior si el usuario ya movió la cámara de nuevo
 * (mismo patrón AbortController que utils/buscarLugar.js).
 */
export async function negociosDenueGeoJSON(lat, lng, radioM, signal) {
    const params = new URLSearchParams({
        lat: String(lat),
        lng: String(lng),
        radio: String(Math.round(radioM)),
    });
    try {
        const res = await fetch(`${GIS_BASE}/denue?${params}`, { signal });
        if (!res.ok) return { type: 'FeatureCollection', features: [] };
        const negocios = await res.json();
        return {
            type: 'FeatureCollection',
            features: negocios.map((n) => ({
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [n.lng, n.lat] },
                properties: { nombre: n.nombre, categoria: n.categoria },
            })),
        };
    } catch {
        // Cancelada (nueva petición en camino) o sin red — no hay negocios
        // que mostrar esta vez, no es un error que deba interrumpir el mapa.
        return { type: 'FeatureCollection', features: [] };
    }
}
