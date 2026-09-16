// Estilo de color de la capa de vegetación (utils/dosel.js) — preferencia
// del usuario entre dos paletas, no una decisión nuestra fija. Pub-sub a mano
// (más liviano que un Context de React para un valor que solo leen 2 sitios: PreferenciasMenu y MapView).
const STORAGE_KEY = 'dosel-estilo';

// ── Una sola presentación: árboles 3D ───────────────────────────────────
//
// Había tres ("Árboles 3D", "Natural (foto)", "Clásico (color sólido)") y se
// retiraron las dos planas por pedido explícito: "quita por completo de la
// app la opción de seleccionar diferentes tipos de presentaciones de
// árboles; solo es árboles 3D y nada más, no se puede seleccionar otra
// opción". La lista se conserva como lista (el selector y las pruebas la
// recorren) pero con un solo elemento, y todo lo que había guardado con
// otro valor se normaliza a este al leerlo.
export const ESTILOS_DOSEL = [
    {
        valor: 'arboles3d',
        label: 'Árboles 3D',
        detalle: 'Copas en tres dimensiones al acercarte.',
    },
];

// Con qué se entra la primera vez, y a qué se vuelve cuando hay que apagar
// las copas (ver MapPage: sobre la foto satelital estorban).
export const ESTILO_POR_DEFECTO = 'arboles3d';

// La PALETA del tinte plano cuando no hay copas (de lejos, o sobre la foto
// satelital). Ya no es una opción del usuario: es la paleta interna que
// acompaña a los árboles 3D (ver `paletaDeEstilo`).
export const ESTILO_SIN_ARBOLES = 'natural';

// El modo de árboles 3D cambia cómo se dibuja el terreno (deja de llevar la
// vegetación fusionada, porque los árboles ya la representan) — por eso se
// consulta desde MapView, no solo desde la capa de color.
export const esModoArboles3D = (estilo) => estilo === 'arboles3d';

// Qué paleta usar para el tinte plano. En modo 3D el tinte sigue existiendo
// (es lo que se ve de lejos, antes de que aparezcan las copas) y reutiliza
// la paleta natural, que es la que mejor convive con la foto real.
export const paletaDeEstilo = (estilo) => (estilo === 'arboles3d' ? 'natural' : estilo);

function leerGuardado() {
    // Un 'natural' o 'clasico' guardado de cuando existían vuelve a 3D — y
    // se sobreescribe, para que no quede un valor muerto en el aparato.
    const guardado = localStorage.getItem(STORAGE_KEY);
    if (ESTILOS_DOSEL.some((e) => e.valor === guardado)) return guardado;
    try { localStorage.setItem(STORAGE_KEY, ESTILO_POR_DEFECTO); } catch { /* sin almacenamiento */ }
    return ESTILO_POR_DEFECTO;
}

let estiloActual = leerGuardado();
const oyentes = new Set();

export function obtenerEstiloDosel() {
    return estiloActual;
}

export function establecerEstiloDosel(valor) {
    if (valor === estiloActual || !ESTILOS_DOSEL.some((e) => e.valor === valor)) return;
    estiloActual = valor;
    localStorage.setItem(STORAGE_KEY, valor);
    oyentes.forEach((cb) => cb(estiloActual));
}

// cb se llama de entrada con el valor actual para que quien se suscribe no tenga que leer
// obtenerEstiloDosel() aparte antes de suscribirse.
export function onCambioEstiloDosel(cb) {
    oyentes.add(cb);
    cb(estiloActual);
    return () => oyentes.delete(cb);
}
