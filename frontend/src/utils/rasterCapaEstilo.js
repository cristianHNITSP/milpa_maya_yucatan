// Preferencia de la capa de datos GIS (rasters) sobre el mapa. Mismo patrón
// pub-sub que utils/doselEstilo.js: MapView, la leyenda y el menú de
// preferencias se suscriben directo, sin pasar props por MapPage.
const STORAGE_KEY = 'raster-capa-prefs';
const DIMENSION_DEFECTO = 'aptitud';
const OPACIDAD_DEFECTO = 0.5;

// Puede haber VARIAS capas elegidas (`dimensiones`): con una sola se pinta
// sobre el mapa como siempre (`pinta`); con dos o más no se pinta ninguna
// (encimadas no se leería nada) y sirven para las banderitas, que enseñan el
// valor de todas en su punto (pedido: "dejar cargar múltiples capas para
// poner una chincheta y que traiga la info de todas; el ráster solo sale con
// una sola capa"). `dimension` sigue siendo la primera, para quien solo
// necesita una (la leyenda, la paleta).
function normalizar(e) {
    const dimensiones = e.dimensiones.length ? e.dimensiones : [e.dimension || DIMENSION_DEFECTO];
    const activo = e.activo && dimensiones.length > 0;
    return { ...e, dimensiones, dimension: dimensiones[0], activo, pinta: activo && dimensiones.length === 1 };
}

function leerGuardado() {
    try {
        const g = JSON.parse(localStorage.getItem(STORAGE_KEY));
        const dimension = typeof g?.dimension === 'string' ? g.dimension : DIMENSION_DEFECTO;
        return normalizar({
            // Apagada por defecto a propósito: es una capa nueva y pesada
            // visualmente, nadie debería verla sin pedirla.
            activo: typeof g?.activo === 'boolean' ? g.activo : false,
            dimension,
            dimensiones: Array.isArray(g?.dimensiones) ? g.dimensiones.filter((d) => typeof d === 'string') : [dimension],
            opacidad: typeof g?.opacidad === 'number' ? g.opacidad : OPACIDAD_DEFECTO,
        });
    } catch {
        return normalizar({ activo: false, dimension: DIMENSION_DEFECTO, dimensiones: [DIMENSION_DEFECTO], opacidad: OPACIDAD_DEFECTO });
    }
}

let estado = leerGuardado();
const oyentes = new Set();

function guardar(siguiente) {
    estado = normalizar(siguiente);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(estado));
    oyentes.forEach((cb) => cb(estado));
}

export function obtenerRasterCapa() {
    return estado;
}

export function establecerActivo(activo) {
    if (activo === estado.activo) return;
    guardar({ ...estado, activo });
}

/** Una sola capa (la de antes: elegir una deja solo esa). */
export function establecerDimension(dimension) {
    if (estado.dimensiones.length === 1 && dimension === estado.dimension) return;
    guardar({ ...estado, dimensiones: [dimension] });
}

/** Añade o quita una capa de las elegidas; sin ninguna, se apaga. */
export function alternarDimension(dimension) {
    if (!estado.activo) { guardar({ ...estado, activo: true, dimensiones: [dimension] }); return; }
    const ya = estado.dimensiones.includes(dimension);
    const dimensiones = ya ? estado.dimensiones.filter((d) => d !== dimension) : [...estado.dimensiones, dimension];
    if (!dimensiones.length) { guardar({ ...estado, activo: false }); return; }
    guardar({ ...estado, dimensiones });
}

export function establecerOpacidad(opacidad) {
    if (opacidad === estado.opacidad) return;
    guardar({ ...estado, opacidad });
}

// cb se llama de entrada con el estado actual (mismo patrón que
// onCambioEstiloDosel) para que quien se suscribe no tenga que leer
// obtenerRasterCapa() aparte antes de suscribirse.
export function onCambioRasterCapa(cb) {
    oyentes.add(cb);
    cb(estado);
    return () => oyentes.delete(cb);
}
