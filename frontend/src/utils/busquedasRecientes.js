// Lugares elegidos en el buscador del mapa (components/MapaBuscadorModal.jsx),
// recordados entre sesiones — mismo patrón simple de utils/localStorage que
// usa el resto de preferencias del proyecto (leyendasPlegadas.js,
// doselEstilo.js), pero SIN pub-sub: a diferencia de esas, esto solo lo lee
// el propio modal, nunca hace falta que otro componente se entere en vivo de
// un cambio.
//
// Se guarda el objeto COMPLETO que ya devuelve utils/buscarLugar.js
// ({ tipo, nombre, lng, lat, capital? }) — es justo lo que `onSeleccionar`
// espera recibir al tocar un resultado, así que un reciente se puede volver
// a elegir sin ninguna conversión.
const STORAGE_KEY = 'busquedas-recientes';

// 6: de sobra para "el pueblo al que siempre estoy volviendo" sin que la
// lista de recientes compita en tamaño con los resultados de una búsqueda
// real (utils/buscarLugar.js pide hasta 10).
const TOPE = 6;

function leerGuardado() {
    try {
        const crudo = JSON.parse(localStorage.getItem(STORAGE_KEY));
        return Array.isArray(crudo) ? crudo : [];
    } catch {
        // Dato corrupto o localStorage no disponible (modo privado de algunos
        // navegadores): se arranca sin recientes, no es un dato crítico.
        return [];
    }
}

function guardar(lista) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(lista));
    } catch {
        // Si no se puede guardar, los recientes de esta sesión se pierden al
        // recargar — molesto, no roto: el buscador en sí sigue funcionando.
    }
}

/** Los lugares más recientes primero (ya recortados a TOPE). */
export function obtenerRecientes() {
    return leerGuardado();
}

/**
 * Registra `lugar` como el más reciente. Si ya estaba en la lista (mismo
 * nombre+coordenadas — un lugar puede repetirse de nombre en dos
 * municipios), se MUEVE al frente en vez de duplicarse.
 */
export function agregarReciente(lugar) {
    const clave = (l) => `${l.nombre}|${l.lat}|${l.lng}`;
    const actuales = leerGuardado().filter((l) => clave(l) !== clave(lugar));
    const lista = [lugar, ...actuales].slice(0, TOPE);
    guardar(lista);
    return lista;
}

export function borrarRecientes() {
    guardar([]);
    return [];
}
