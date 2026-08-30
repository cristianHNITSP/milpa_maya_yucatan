// Claves del navegador que la aplicación dejó de usar — SIMDES.
//
// Un dato guardado que ya nadie lee no es inofensivo: sigue ahí, aparece al
// inspeccionar el navegador y hace dudar de si gobierna algo. Peor cuando lo
// gobernaba: `simdes:ubicacion-preguntada` mantenía callado un modal que ya no
// existe, y `simdes:ubicacion-pospuesta` silenciaba durante una semana un
// aviso cuya condición ahora se decide con el municipio del perfil.
//
// Se borran al arrancar, una vez. No hace falta recordar que se borraron: si
// no existen, `removeItem` no hace nada.
const RETIRADAS = [
    // El modal que preguntaba la ubicación al entrar al mapa. Interrumpía y
    // salía UNA vez en la vida; lo sustituyen el control del propio mapa, la
    // tarjeta de las otras pantallas y el botón del campo de municipio.
    'simdes:ubicacion-preguntada',
    // El "ahora no" del aviso de ubicación. La condición es tener municipio o
    // no tenerlo, y eso vive en la base: una copia local solo podía
    // contradecirla.
    'simdes:ubicacion-pospuesta',
];

export function limpiarClavesRetiradas() {
    try {
        RETIRADAS.forEach((k) => localStorage.removeItem(k));
    } catch { /* modo privado: no hay nada guardado que limpiar */ }
}
