// Contador de progreso COMPARTIDO entre las dos capas que cargan tiles por
// protocolo custom: terreno (relieveHybrid.js) y vegetación (dosel.js).
// MapLibre solo llega a 'idle' cuando TODAS las fuentes terminan — un
// contador que solo mirara una de las dos mostraba "100%" mientras la otra
// seguía trabajando, y el loading se quedaba pegado sin explicación
// aparente. Un solo contador para las dos evita que se repita.
// ── Por qué el contador se REINICIA solo ────────────────────────────────────
// Estos totales son de módulo, así que sobreviven a que la pantalla del mapa se
// desmonte y se vuelva a montar. Sin reinicio, cada visita sumaba sobre la
// anterior: se reportó que al salir y volver al mapa la tarjeta decía 4 MB,
// luego 15, luego 30, "y así hasta el infinito". El porcentaje sufría lo mismo,
// porque pasaba a ser la proporción de toda la vida de la pestaña en vez de la
// de esta carga.
//
// Se reinicia al empezar una TANDA NUEVA, no desde fuera: si la anterior quedó
// completa (todo lo pedido se resolvió) y llega una petición más, eso es una
// carga distinta y los totales vuelven a cero. Así no hay que acordarse de
// llamar a nada al montar el mapa —que es justo el tipo de llamada que se
// olvida— y las dos capas que comparten el contador siguen sumando juntas
// dentro de la misma tanda.
const progreso = { solicitados: 0, resueltos: 0, fallidos: 0, bytes: 0 };
const oyentes = new Set();

const tandaTerminada = () =>
    progreso.solicitados > 0 && progreso.resueltos >= progreso.solicitados;

function notificar() {
    oyentes.forEach((cb) => cb({ ...progreso }));
}

export function onProgresoCarga(cb) {
    oyentes.add(cb);
    cb({ ...progreso });
    return () => oyentes.delete(cb);
}

/**
 * Empieza una carga nueva: los totales vuelven a cero.
 *
 * Lo llama la pantalla del mapa al montarse, y hace falta porque el reinicio
 * automático de abajo no basta. Ese espera a que una tanda TERMINE —que todo
 * lo pedido se haya resuelto—, y en un mapa vivo eso casi nunca pasa: los
 * árboles remuestrean, la cámara se mueve, siempre hay alguna tesela en
 * vuelo. Así que al salir del mapa y volver, los totales seguían donde
 * estaban y los megas subían sin parar: 35, 37, 38, 39… Se reportó como "sale
 * descarga y empieza a crecer infinitamente".
 *
 * Con un reinicio explícito, "esta carga" es la que empieza cuando el usuario
 * entra al mapa, que es lo que la tarjeta dice estar midiendo.
 */
export function reiniciarProgreso() {
    progreso.solicitados = 0;
    progreso.resueltos = 0;
    progreso.bytes = 0;
    notificar();
}

export function registrarSolicitud() {
    if (tandaTerminada()) {
        progreso.solicitados = 0;
        progreso.resueltos = 0;
        progreso.fallidos = 0;
        progreso.bytes = 0;
    }
    progreso.solicitados += 1;
    notificar();
}

export function registrarResuelto(bytes = 0) {
    progreso.resueltos += 1;
    progreso.bytes += bytes;
    notificar();
}

// Aparte de `registrarResuelto`: una tesela que truena (404, sin red) sigue
// siendo un intento TERMINADO —hay que contarlo para que el porcentaje
// llegue al 100 % y la tarjeta no se quede colgada esperando algo que no va
// a volver a intentarse— pero no es lo mismo que una que sí cargó. Antes las
// dos sumaban a `resueltos` sin distinción: con una tanda entera fallando
// (el 404 del relieve en producción, por ejemplo) la tarjeta llegaba a
// "100 % · 0.0 MB" y se quedaba ahí — un 100 % que en realidad significa
// "nada cargó", que es lo contrario de lo que dice. Reportado tal cual:
// "dice que está al 100% [...] eso no tiene sentido".
export function registrarFallido() {
    progreso.fallidos += 1;
    notificar();
}
