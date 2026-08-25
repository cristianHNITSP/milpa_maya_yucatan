import { ENTORNO } from './entorno';
// Nombre del lugar más cercano a un punto — sin API key: Nominatim
// (OpenStreetMap) hace geocodificación inversa gratis. Mismo espíritu que
// utils/dosel.js (alturaDoselEn): una consulta puntual al tocar el mapa, no
// algo que se dispare seguido.
//
// OJO — límite real de esto: la política de uso de Nominatim pide un
// User-Agent identificable y máximo ~1 solicitud/segundo desde la MISMA IP;
// un fetch() de navegador no puede fijar su propio User-Agent (lo pone el
// navegador), así que esto sirve bien para uso real de una persona tocando
// el mapa de vez en cuando, pero NO escala a mucho tráfico concurrente —
// para eso hace falta un proxy propio en el backend con caché. Vale la pena
// dejarlo así por ahora (cero infraestructura nueva) y migrar el día que el
// tráfico lo justifique.
// Del entorno (utils/entorno.js).
const NOMINATIM_URL = ENTORNO.GEOCODIFICADOR_INVERSO;

// Orden de preferencia: poblado chico → grande → división administrativa.
// Yucatán es de comisarías/rancherías pequeñas — mostrar "México" o
// "Yucatán" como único resultado no ayuda a ubicarse, por eso se prueban
// los niveles más específicos primero.
const CAMPOS_PREFERIDOS = [
    'hamlet', 'village', 'town', 'city', 'municipality', 'county', 'state',
];

export async function lugarCercano(lng, lat, signal) {
    const url = `${NOMINATIM_URL}?format=jsonv2&lat=${lat}&lon=${lng}&zoom=14&addressdetails=1&accept-language=es`;
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const data = await res.json();
    const direccion = data.address || {};
    for (const campo of CAMPOS_PREFERIDOS) {
        if (direccion[campo]) return direccion[campo];
    }
    // Último recurso: el primer tramo del nombre completo que arma Nominatim.
    return data.display_name ? data.display_name.split(',')[0] : null;
}
