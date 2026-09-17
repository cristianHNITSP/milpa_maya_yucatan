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

function avisar() {
    const abierto = abiertos.size > 0;
    oyentes.forEach((cb) => cb(abierto));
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

// ── Y el MAPA GRANDE en concreto, que no es lo mismo ─────────────────────
//
// `mapaEstaAbierto()` dice "hay un mapa interactivo a la vista", y para lo
// que se escribió (que el gesto de borde del menú no pelee con el del mapa)
// eso es exactamente lo que hace falta: da igual cuál sea.
//
// Para OTRAS cosas no da igual. Los avisos van abajo en el mapa grande —ahí
// la mitad de arriba es lo que se mira y abajo solo hay terreno— pero un
// modal con mapa dentro NO es eso: tiene sus botones abajo, y un aviso
// encima tapa justo lo que hay que pulsar. Reportado tal cual: "en modales
// donde haya el mapa se abre abajo entorpeciendo mis botones; hay secciones
// donde llamo mapas pero no es el mapa grande".
//
// Así que se distingue por QUIÉN se registró, no por si hay alguno.
const ID_MAPA_PRINCIPAL = 'map-page';

/**
 * ¿Es el mapa GRANDE lo que se está mirando, y nada encima?
 *
 * Las dos condiciones, y las dos hacen falta:
 *
 *   · que MapPage esté a la vista, y
 *   · que no haya NINGÚN otro mapa registrado — porque cualquier otro está
 *     dentro de algo (un modal), y ese algo trae sus propios botones abajo.
 *
 * El caso que lo obliga es el mixto: el detalle de una parcela abierto
 * ENCIMA del mapa grande. MapPage sigue registrado, así que mirar solo si
 * está no bastaba, y el aviso salía abajo tapando "Guardar la propuesta" y
 * "Generar el documento" (reportado con captura).
 */
export function mapaPrincipalAbierto() {
    return abiertos.size === 1 && abiertos.has(ID_MAPA_PRINCIPAL);
}

/** Como `onCambioMapaAbierto`, pero solo para el mapa grande. */
export function onCambioMapaPrincipal(cb) {
    const envoltura = () => cb(mapaPrincipalAbierto());
    oyentes.add(envoltura);
    cb(mapaPrincipalAbierto());
    return () => oyentes.delete(envoltura);
}

// cb se llama de entrada con el valor actual, mismo patrón que
// onCambioEstiloDosel: quien se suscribe no tiene que leer mapaEstaAbierto()
// aparte antes.
export function onCambioMapaAbierto(cb) {
    oyentes.add(cb);
    cb(mapaEstaAbierto());
    return () => oyentes.delete(cb);
}

/**
 * DÓNDE debe salir un aviso de Sileo, decidido en el momento de CREARLO.
 *
 * No basta con cambiar la `position` del `<Toaster>`: Sileo guarda la
 * posición dentro de cada toast al construirlo (`buildSileoItem`, con
 * `store.position` como respaldo) y no la vuelve a mirar, así que un aviso
 * creado un instante antes de que el mapa se registrara se quedaba arriba
 * aunque el Toaster ya apuntara abajo. Reportado: "primero siempre se
 * dispara uno arriba y luego de detectar que está en el mapa ya pasan
 * abajo". Con esto cada aviso pregunta por el contexto al nacer.
 */
export const posicionAvisos = () => (
    mapaPrincipalAbierto() && !hayModalEncima() ? 'bottom-center' : 'top-center'
);

/**
 * ¿Hay un modal, hoja o alerta de Ionic presentada AHORA? Un modal sin mapa
 * (el de dimensionar, un formulario) no se registra en `abiertos`, así que
 * "solo el mapa grande" seguía siendo cierto y el aviso salía abajo — bajo
 * la hoja, tapando sus botones. Reportado: "al dimensionar los toasts salen
 * abajo; entiendo que es por el mapa grande, pero estoy sobre ese elemento".
 * Se mira el DOM al crear el aviso: Ionic marca lo presentado con
 * `.show-modal` / `overlay-hidden` ausente.
 */
export function hayModalEncima() {
    if (typeof document === 'undefined') return false;
    return Boolean(document.querySelector(
        'ion-modal.show-modal:not(.overlay-hidden), ion-action-sheet:not(.overlay-hidden), ion-alert:not(.overlay-hidden), ion-popover:not(.overlay-hidden)',
    ));
}
