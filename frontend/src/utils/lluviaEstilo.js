// Preferencia de la lluvia decorativa (utils/lluviaCapa3d.js) — un solo
// interruptor global, mismo patrón pub-sub que doselEstilo.js/
// rasterCapaEstilo.js: MapView y quien ponga el control (MecateDetalleModal,
// "en el dimensionamiento") se suscriben directo, sin pasar props por medio
// docena de componentes.
//
// A propósito NO es lo mismo que rasterCapaEstilo.js (la capa GIS): esa
// preferencia se filtró sin querer a las miniaturas de Mis Parcelas porque
// CUALQUIER MapView la hereda igual (bug ya corregido, ver MapView.jsx). La
// lluvia SÍ debe verse en esas miniaturas —pedido explícito— así que aquí el
// interruptor global es justamente lo que se quiere, no un descuido: prende
// o apaga la lluvia en TODOS los mini-mapas 3D a la vez. La intensidad de
// cada uno la sigue decidiendo su propia `precipitacionMm` (prop de
// MapView), así que dos parcelas con distinto clima no se ven igual aunque
// compartan el mismo interruptor.
const STORAGE_KEY = 'lluvia-activa';

// ── Descartada, no borrada ───────────────────────────────────────────────
// Tras varias rondas de rediseño (ondas 3D → tsParticles + sombra CSS) no
// convenció ("no me termino de convencer") — se apaga en LA RAÍZ en vez de
// desmontar cada pieza por su cuenta: con esto en `false`, ningún código de
// lluvia se ejecuta (MapView.jsx no crea la capa 3D ni monta el overlay de
// pantalla, AjustesMapaModal.jsx no dibuja su sección, main.jsx no monta el
// motor de tsParticles) y no queda accesible desde ningún lado de la UI.
// El resto de los archivos (lluviaCapa3d.js, LluviaOverlay.jsx, etc.) se
// deja intacto por si se retoma más adelante — todos ya importan esta
// bandera en vez de tener su propio criterio de encendido.
export const LLUVIA_HABILITADA = false;

function leerGuardado() {
    if (!LLUVIA_HABILITADA) return false;
    // Apagada por defecto: es un adorno, no algo que deba sorprender a quien
    // solo quiere ver dónde está su parcela.
    return localStorage.getItem(STORAGE_KEY) === '1';
}

let activa = leerGuardado();
const oyentes = new Set();

export function obtenerLluviaActiva() {
    return activa;
}

export function establecerLluviaActiva(valor) {
    if (!LLUVIA_HABILITADA) return; // interruptor inerte mientras esté descartada
    if (valor === activa) return;
    activa = valor;
    localStorage.setItem(STORAGE_KEY, activa ? '1' : '0');
    oyentes.forEach((cb) => cb(activa));
}

// cb se llama de entrada con el valor actual (mismo patrón que
// onCambioEstiloDosel) para que quien se suscribe no tenga que leer
// obtenerLluviaActiva() aparte antes de suscribirse.
export function onCambioLluviaActiva(cb) {
    oyentes.add(cb);
    cb(activa);
    return () => oyentes.delete(cb);
}
