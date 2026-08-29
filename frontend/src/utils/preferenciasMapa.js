import { BASE_LAYERS } from '../components/mapBaseLayers';

/**
 * Cómo tiene el usuario configurado SU mapa.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────
 *
 * Las vistas de parcela —la miniatura de la lista y el mapa del detalle—
 * traían su propia configuración escrita a mano: relieve encendido, dosel
 * encendido, cámara inclinada. Y eso está mal aunque se vea bonito: si
 * alguien puso el mapa principal en foto plana sin relieve ni árboles, es
 * porque así lo quiere ver —o porque su teléfono no da para más— y que
 * otra pantalla se lo devuelva en 3D es ignorar una decisión suya.
 *
 * Aquí viven las que NO tenían dónde guardarse:
 *
 *   · `baseLayer` vivía en un `useState` de MapPage, así que se perdía al
 *     recargar y no salía de esa pantalla.
 *   · El relieve lo enciende y apaga el TerrainControl NATIVO de MapLibre,
 *     que no pasa por React: había que enterarse escuchando su evento.
 *
 * El estilo del dosel ya tenía el suyo (`utils/doselEstilo.js`) y se deja
 * donde está; esto no lo duplica.
 *
 * ── En localStorage y no en sessionStorage ──────────────────────────────
 *
 * A diferencia de la cámara (`utils/vistaMapa.js`, que es de sesión porque
 * dónde estabas mirando no es una preferencia), esto SÍ lo es: quien apaga
 * el relieve porque su aparato va justo no quiere volver a apagarlo cada
 * vez que abre la app.
 */
const CLAVE = 'simdes.mapa.preferencias';

const POR_DEFECTO = {
    baseLayer: BASE_LAYERS.CIUDAD3D,
    // El relieve arranca encendido: es lo que da sentido al mapa de una
    // parcela en terreno. Quien lo apague, se le respeta.
    relieve: true,
};

function leer() {
    try {
        const crudo = JSON.parse(localStorage.getItem(CLAVE));
        if (!crudo || typeof crudo !== 'object') return { ...POR_DEFECTO };
        return {
            baseLayer: Object.values(BASE_LAYERS).includes(crudo.baseLayer)
                ? crudo.baseLayer : POR_DEFECTO.baseLayer,
            relieve: typeof crudo.relieve === 'boolean'
                ? crudo.relieve : POR_DEFECTO.relieve,
        };
    } catch {
        // Almacenamiento bloqueado o valor corrupto: se usan los de
        // omisión. Una preferencia ilegible no puede impedir abrir el mapa.
        return { ...POR_DEFECTO };
    }
}

let actual = leer();
const oyentes = new Set();

export const preferenciasMapa = () => actual;

export function guardarPreferenciaMapa(parcial) {
    const nuevo = { ...actual, ...parcial };
    if (nuevo.baseLayer === actual.baseLayer && nuevo.relieve === actual.relieve) {
        return;
    }
    actual = nuevo;
    try {
        localStorage.setItem(CLAVE, JSON.stringify(actual));
    } catch {
        // Sin poder guardar, la preferencia vale para esta sesión y ya.
        // Perderla al recargar es peor que nada, pero mucho mejor que
        // reventar por no poder escribir.
    }
    oyentes.forEach((cb) => cb(actual));
}

/** Se llama de entrada con el valor actual, mismo patrón que
 *  `onCambioEstiloDosel`, para no tener que leerlo aparte al suscribirse. */
export function onCambioPreferenciasMapa(cb) {
    oyentes.add(cb);
    cb(actual);
    return () => oyentes.delete(cb);
}
