// Preferencia de la capa de datos GIS (rasters) sobre el mapa. Mismo patrón
// pub-sub que utils/doselEstilo.js: MapView, la leyenda y el menú de
// preferencias se suscriben directo, sin pasar props por MapPage.
const STORAGE_KEY = 'raster-capa-prefs';
const DIMENSION_DEFECTO = 'aptitud';
const OPACIDAD_DEFECTO = 0.5;

function leerGuardado() {
    try {
        const g = JSON.parse(localStorage.getItem(STORAGE_KEY));
        return {
            // Apagada por defecto a propósito: es una capa nueva y pesada
            // visualmente, nadie debería verla sin pedirla.
            activo: typeof g?.activo === 'boolean' ? g.activo : false,
            dimension: typeof g?.dimension === 'string' ? g.dimension : DIMENSION_DEFECTO,
            opacidad: typeof g?.opacidad === 'number' ? g.opacidad : OPACIDAD_DEFECTO,
        };
    } catch {
        return { activo: false, dimension: DIMENSION_DEFECTO, opacidad: OPACIDAD_DEFECTO };
    }
}

let estado = leerGuardado();
const oyentes = new Set();

function guardar() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(estado));
    oyentes.forEach((cb) => cb(estado));
}

export function obtenerRasterCapa() {
    return estado;
}

export function establecerActivo(activo) {
    if (activo === estado.activo) return;
    estado = { ...estado, activo };
    guardar();
}

export function establecerDimension(dimension) {
    if (dimension === estado.dimension) return;
    estado = { ...estado, dimension };
    guardar();
}

export function establecerOpacidad(opacidad) {
    if (opacidad === estado.opacidad) return;
    estado = { ...estado, opacidad };
    guardar();
}

// cb se llama de entrada con el estado actual (mismo patrón que
// onCambioEstiloDosel) para que quien se suscribe no tenga que leer
// obtenerRasterCapa() aparte antes de suscribirse.
export function onCambioRasterCapa(cb) {
    oyentes.add(cb);
    cb(estado);
    return () => oyentes.delete(cb);
}
