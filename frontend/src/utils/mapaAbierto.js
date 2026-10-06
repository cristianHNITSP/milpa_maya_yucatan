// Si hay un mapa INTERACTIVO grande visible ahora mismo — el mapa principal
// (MapPage.jsx, ruta /map) o el de un modal como MecateDetalleModal.jsx.
// NO cuenta una miniatura no interactiva (MecateCard, FabricaMiniaturas):
// esas no tienen gestos propios con los que competir.
//
// Por qué hace falta: el gesto de borde de PreferenciasMenu.jsx (deslizar
// desde el borde para abrir el panel) vive fuera de estos mapas —el menú es
// global, se monta una sola vez— así que no hay forma de que le lleguen por
// props. Mismo patrón pub-sub que utils/doselEstilo.js o utils/armazon.js.
//
// Conjunto, no un booleano suelto: MapPage y un modal con mapa (p. ej.
// MecateDetalleModal) pueden estar montados A LA VEZ — si el segundo en
// cerrarse pisara con `false` sin más, el primero que sigue abierto se
// quedaría sin protección.
const abiertos = new Set();
const oyentes = new Set();

const oyentesDeCuales = new Set();

function avisar() {
    const abierto = abiertos.size > 0;
    oyentes.forEach((cb) => cb(abierto));
    oyentesDeCuales.forEach((cb) => cb(new Set(abiertos)));
}

// CUÁLES están abiertos (no solo si hay alguno): el mapa grande quiere saber
// si se abrió el del detalle para soltarse en equipos justos de memoria
// (ver `mantenerMapaOculto` en utils/capacidadDispositivo.js).
export function onCambioMapasAbiertos(cb) {
    oyentesDeCuales.add(cb);
    cb(new Set(abiertos));
    return () => oyentesDeCuales.delete(cb);
}

export function marcarMapaAbierto(id) {
    if (abiertos.has(id)) return;
    abiertos.add(id);
    avisar();
}

export function marcarMapaCerrado(id) {
    if (!abiertos.has(id)) return;
    abiertos.delete(id);
    avisar();
}

export function mapaEstaAbierto() {
    return abiertos.size > 0;
}

// cb se llama de entrada con el valor actual, mismo patrón que
// onCambioEstiloDosel: quien se suscribe no tiene que leer mapaEstaAbierto()
// aparte antes.
export function onCambioMapaAbierto(cb) {
    oyentes.add(cb);
    cb(mapaEstaAbierto());
    return () => oyentes.delete(cb);
}
