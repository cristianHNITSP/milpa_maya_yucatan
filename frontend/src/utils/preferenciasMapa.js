import { BASE_LAYERS } from '../components/mapBaseLayers';

/**
 * Cómo tiene el usuario configurado SU mapa.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────
 *
 * Las vistas de parcela —la miniatura de la lista y el mapa del detalle—
 * traían su propia configuración escrita a mano: dosel encendido, cámara
 * inclinada. Y eso está mal aunque se vea bonito: si alguien puso el mapa
 * principal en foto plana sin árboles, es porque así lo quiere ver —o
 * porque su teléfono no da para más— y que otra pantalla se lo devuelva en
 * 3D es ignorar una decisión suya.
 *
 * Aquí viven las que NO tenían dónde guardarse: `baseLayer` vivía en un
 * `useState` de MapPage, así que se perdía al recargar y no salía de esa
 * pantalla.
 *
 * El estilo del dosel ya tenía el suyo (`utils/doselEstilo.js`) y se deja
 * donde está; esto no lo duplica.
 *
 * (El relieve 3D real — `map.setTerrain()` — vivió aquí como preferencia
 * un tiempo, hasta que se desactivó en todas partes, pedido explícito: el
 * hillshade sigue dando la impresión de relieve sobre el mapa plano, sin
 * mesh que encender o apagar, así que ya no hay nada que recordar aquí.)
 *
 * ── En localStorage y no en sessionStorage ──────────────────────────────
 *
 * A diferencia de la cámara (`utils/vistaMapa.js`, que es de sesión porque
 * dónde estabas mirando no es una preferencia), esto SÍ lo es: quien elige
 * una base o apaga la vegetación porque su aparato va justo no quiere
 * volver a elegirla cada vez que abre la app.
 */
const CLAVE = 'simdes.mapa.preferencias';

const POR_DEFECTO = {
    baseLayer: BASE_LAYERS.CIUDAD3D,
    // ── La VEGETACIÓN, que vivía suelta ─────────────────────────────────
    //
    // Estaba en un `useState` de MapPage, y de ahí salían cuatro fallos
    // distintos que parecían no tener relación:
    //
    //   · No se heredaba: un mini-mapa nunca sabía si la habías apagado.
    //   · No sobrevivía a recargar la página.
    //   · La regla de "en satélite sobra" se aplicaba con un `useRef` DE
    //     ESA PANTALLA, así que cambiar de capa desde otro mapa se la
    //     saltaba y quedaban las dos encendidas.
    //   · Y al restaurar, ese mismo `ref` reescribía el estilo del dosel
    //     con el que había guardado antes, pisando el que hubieras elegido
    //     entre medias: "de la nada me cambia mi preset de árboles 3D a
    //     vegetación natural".
    //
    // Aquí es una preferencia como las demás: una sola copia, compartida,
    // que sobrevive. Y la regla del satélite ya no la MUTA (ver
    // `doselEfectivo` abajo): se deriva al pintar, así que nunca pierde lo
    // que el usuario eligió.
    dosel: true,
    // Cielo, nubes y lluvia (utils/cieloCapa.js): una capa EXTRA de
    // ambiente, encendida por omisión y apagable en Ajustes avanzados.
    cielo: true,
    // Nubes y lluvia, aparte (Ajustes avanzados): apagarlas deja el cielo.
    nubes: true,
};

function leer() {
    try {
        const crudo = JSON.parse(localStorage.getItem(CLAVE));
        if (!crudo || typeof crudo !== 'object') return { ...POR_DEFECTO };
        return {
            baseLayer: Object.values(BASE_LAYERS).includes(crudo.baseLayer)
                ? crudo.baseLayer : POR_DEFECTO.baseLayer,
            dosel: typeof crudo.dosel === 'boolean'
                ? crudo.dosel : POR_DEFECTO.dosel,
            cielo: typeof crudo.cielo === 'boolean'
                ? crudo.cielo : POR_DEFECTO.cielo,
            nubes: typeof crudo.nubes === 'boolean'
                ? crudo.nubes : POR_DEFECTO.nubes,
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

/**
 * Si la vegetación se DIBUJA ahora mismo, que no es lo mismo que si el
 * usuario la quiere.
 *
 * La vista de satélite es una foto del terreno: encima de ella, el tinte de
 * vegetación y las copas 3D repiten con símbolos lo que la foto ya enseña, y
 * de paso la tapan. Así que en satélite no se dibuja.
 *
 * Esto es una función DERIVADA y no un valor guardado, y esa es la
 * diferencia que arregla los fallos: antes se apagaba la preferencia de
 * verdad al entrar en satélite y se intentaba restaurar al salir, con un
 * `ref` que solo existía en una pantalla. Guardar la INTENCIÓN y derivar lo
 * que se PINTA hace que la regla valga en todos los mapas a la vez —el
 * grande y cada miniatura— sin que nadie tenga que acordarse de aplicarla,
 * y que la preferencia sobreviva intacta a ir y volver del satélite.
 */
export const doselEfectivo = (prefs = actual) =>
    Boolean(prefs.dosel) && prefs.baseLayer !== BASE_LAYERS.SATELITE;

/** Por qué está apagada, para poder decirlo en el botón. `null` si no lo
 *  está por esta regla. */
export const motivoDoselApagado = (prefs = actual) =>
    (prefs.baseLayer === BASE_LAYERS.SATELITE
        ? 'En satélite la vegetación ya se ve en la foto'
        : null);

export function guardarPreferenciaMapa(parcial) {
    const nuevo = { ...actual, ...parcial };
    if (nuevo.baseLayer === actual.baseLayer
        && nuevo.dosel === actual.dosel
        && nuevo.cielo === actual.cielo
        && nuevo.nubes === actual.nubes) {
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
