// Qué capas del mapa FALTAN, y qué significa eso para la base "Ciudad 3D".
// Puro (sin avisos, sin DOM): lo envuelve utils/avisoCapaCaida.js, que es
// quien enseña el toast, y lo prueba __pruebas__/aviso_capa_caida.check.mjs.

export const NOMBRES_CAPA = {
    calles: 'Calles',
    puentes3d: 'Puentes',
    agua: 'Agua',
    humedal: 'Humedales',
    oceano: 'Mar abierto',
    rotulos: 'Rótulos',
    poi: 'Puntos de interés',
    edificios: 'Edificios',
    dosel: 'Vegetación',
    usosuelo: 'Uso de suelo',
    historicos: 'Zonas arqueológicas',
    infraestructura: 'Infraestructura',
    negocios: 'Negocios',
    municipios: 'Límites municipales',
};

export function nombreDeArchivo(url) {
    const m = String(url ?? '').match(/([a-z0-9]+)\.pmtiles/i);
    const clave = m?.[1]?.replace(/^\d+_/, '');
    return NOMBRES_CAPA[clave] ?? 'una capa del mapa';
}

// Sin lo que la base "Ciudad 3D" NO ES Ciudad 3D: los edificios (el volumen
// que le da nombre) y las calles (el suelo entre ellos). Solo si FALTA una de
// estas dos la base queda inelegible.
//
// Antes bastaba con que cayera cualquiera de siete (agua, humedales, mar,
// rótulos, POI…) y la base entera se declaraba caída y caía a Satélite.
// Reportado: "dice que Ciudad 3D no está disponible pero luego sí me deja
// seleccionarlo, y con solo Ciudad 3D y vegetación va bien: solo avisar que
// no hay tal dato; solo cuando de plano no hay capa 3D no puede
// seleccionarse". Un río sin dibujar es un aviso; un mapa sin edificios no
// es la base.
export const CAPAS_ESENCIALES_CIUDAD3D = ['Edificios', 'Calles'];

/**
 * ¿El archivo NO EXISTE, o solo no llegó esta vez?
 *
 * `pmtiles` lanza `Error("Bad response code: <status>")` con el status del
 * servidor. Un 4xx (404 no está, 403 no se puede, 410 se fue) es definitivo
 * para esta visita. Todo lo demás —`TypeError: Failed to fetch` (red caída,
 * DNS, un móvil que cambió de antena), un 5xx, un 502 de Nginx reiniciando—
 * es transitorio: declarar "no disponible" por eso era lo que dejaba la base
 * apagada un rato y luego "de la nada" disponible otra vez.
 */
export function esFaltaDefinitiva(err) {
    const m = /Bad response code: (\d{3})/.exec(String(err?.message ?? err ?? ''));
    if (!m) return false;
    const status = Number(m[1]);
    return status >= 400 && status < 500;
}

/** El registro de una visita al mapa: qué falta y qué solo parpadeó. */
export function crearRegistroCapas() {
    const caidas = new Set();
    const transitorios = new Map();
    return {
        /** @returns {string|null} el nombre de la capa si es la PRIMERA vez que falta; null si no cuenta */
        registrar(urlOClave, err = null) {
            const nombre = nombreDeArchivo(urlOClave);
            // Sin error concreto (llamadas viejas) se asume definitivo.
            if (err != null && !esFaltaDefinitiva(err)) {
                transitorios.set(nombre, (transitorios.get(nombre) ?? 0) + 1);
                return null;
            }
            if (caidas.has(nombre)) return null;
            caidas.add(nombre);
            return nombre;
        },
        estaCaida: (nombre) => caidas.has(nombre),
        ciudad3DCaida: () => CAPAS_ESENCIALES_CIUDAD3D.some((n) => caidas.has(n)),
        doselCaido: () => caidas.has('Vegetación'),
        transitorios: () => Object.fromEntries(transitorios),
        reiniciar() { caidas.clear(); transitorios.clear(); },
    };
}
