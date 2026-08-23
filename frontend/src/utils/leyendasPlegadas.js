// ¿Está plegada cada leyenda del mapa? Una entrada por leyenda, recordada
// entre sesiones.
//
// Mismo patrón pub-sub que utils/doselEstilo.js y utils/calidadVisual.js:
// `obtenerX` / `alternarX` / `onCambioX`, con el callback llamado también de
// entrada. Sin Context, porque los únicos que lo leen son las propias
// leyendas.
//
// ── Por qué se guarda ───────────────────────────────────────────────────────
//
// Plegar una leyenda es decir "esto ya me lo sé, quítamelo de encima". Si al
// volver al mapa reapareciera desplegada, habría que volver a plegarla cada
// vez y el botón no serviría de nada. Se guarda por leyenda y no en bloque:
// alguien puede tener clarísimos los colores de vegetación y seguir
// necesitando la escala de la capa de datos, que cambia con la variable.

const STORAGE_KEY = 'leyendas-plegadas';

/** Identificadores de las leyendas plegables. */
export const LEYENDA_VEGETACION = 'vegetacion';
export const LEYENDA_RASTER = 'raster';

function leerGuardado() {
    try {
        const crudo = JSON.parse(localStorage.getItem(STORAGE_KEY));
        return crudo && typeof crudo === 'object' ? crudo : {};
    } catch {
        // Dato corrupto o localStorage no disponible (modo privado de algunos
        // navegadores): se arranca con todo desplegado, que es el estado que
        // no esconde información.
        return {};
    }
}

let plegadas = leerGuardado();
const oyentes = new Set();

export const estaPlegada = (id) => plegadas[id] === true;

export function alternarPlegada(id) {
    plegadas = { ...plegadas, [id]: !plegadas[id] };
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(plegadas));
    } catch {
        // Si no se puede guardar, el pliegue sigue funcionando en esta sesión.
        // Perder la preferencia es molesto; romper el botón, peor.
    }
    oyentes.forEach((cb) => cb(plegadas));
}

/** `cb` se llama de entrada con el estado actual. Devuelve la baja. */
export function onCambioPlegadas(cb) {
    oyentes.add(cb);
    cb(plegadas);
    return () => oyentes.delete(cb);
}
