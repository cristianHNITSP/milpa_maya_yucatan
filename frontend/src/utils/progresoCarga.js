// Contador de progreso COMPARTIDO entre las dos capas que cargan tiles por
// protocolo custom: terreno (relieveHybrid.js) y vegetación (dosel.js).
// MapLibre solo llega a 'idle' cuando TODAS las fuentes terminan — un
// contador que solo mirara una de las dos mostraba "100%" mientras la otra
// seguía trabajando, y el loading se quedaba pegado sin explicación
// aparente. Un solo contador para las dos evita que se repita.
const progreso = { solicitados: 0, resueltos: 0, bytes: 0 };
const oyentes = new Set();

function notificar() {
    oyentes.forEach((cb) => cb({ ...progreso }));
}

export function onProgresoCarga(cb) {
    oyentes.add(cb);
    cb({ ...progreso });
    return () => oyentes.delete(cb);
}

export function registrarSolicitud() {
    progreso.solicitados += 1;
    notificar();
}

export function registrarResuelto(bytes = 0) {
    progreso.resueltos += 1;
    progreso.bytes += bytes;
    notificar();
}
