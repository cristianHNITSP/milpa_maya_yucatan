// Estilo de color de la capa de vegetación (utils/dosel.js) — preferencia
// del usuario entre dos paletas, no una decisión nuestra fija. Mismo patrón
// pub-sub que utils/progresoCarga.js (más liviano que un Context de React
// para un valor que solo leen 2 sitios: PreferenciasMenu y MapView).
const STORAGE_KEY = 'dosel-estilo';

// El PRIMERO es el que se usa por defecto (ver ESTILO_POR_DEFECTO abajo), y
// por eso encabeza la lista: en el selector, la opción activa de fábrica se
// lee primero en vez de al final.
export const ESTILOS_DOSEL = [
    {
        valor: 'arboles3d',
        label: 'Árboles 3D',
        detalle: 'Copas en tres dimensiones al acercarte. Se ve mejor, pero pide más del equipo.',
    },
    {
        valor: 'natural',
        label: 'Natural (foto)',
        detalle: 'Deja ver el grano de la foto satelital real, con un tinte sutil por altura.',
    },
    {
        valor: 'clasico',
        label: 'Clásico (color sólido)',
        detalle: 'Colores planos y saturados por altura. Más fáciles de leer de un vistazo.',
    },
];

// Con qué se entra la primera vez, y a qué se vuelve cuando hay que apagar
// las copas (ver MapPage: sobre la foto satelital estorban).
export const ESTILO_POR_DEFECTO = 'arboles3d';

// El estilo SIN copas 3D. No es el mismo concepto que el de por defecto
// —aunque antes coincidían— y tenerlos separados evita que cambiar uno
// arrastre al otro sin querer.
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
    const guardado = localStorage.getItem(STORAGE_KEY);
    return ESTILOS_DOSEL.some((e) => e.valor === guardado) ? guardado : ESTILO_POR_DEFECTO;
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

// cb se llama de entrada con el valor actual (mismo patrón que
// onProgresoCarga) para que quien se suscribe no tenga que leer
// obtenerEstiloDosel() aparte antes de suscribirse.
export function onCambioEstiloDosel(cb) {
    oyentes.add(cb);
    cb(estiloActual);
    return () => oyentes.delete(cb);
}
