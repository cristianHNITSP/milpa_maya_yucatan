// El interruptor de la instrumentación de rendimiento.
//
// Estas trazas (`[perf][...]`) se pusieron para localizar por qué el mapa
// tardaba en aparecer, y sirvieron: de ahí salieron el bucle de repintado a
// 60 fps, el `maxzoom` del relieve que no coincidía con los datos y la
// carrera que dejaba los árboles sin colocar. Pero encendidas siempre son un
// estorbo con dientes:
//
//   · Un remuestreo normal escupe cientos de líneas, y cuando de verdad hay
//     un fallo que mirar, el fallo queda sepultado. Ha pasado dos veces con
//     capturas de consola donde lo único legible era `[perf][render]`
//     repetido.
//   · La consola guarda cada línea, así que dejarlas corriendo una tarde es
//     memoria que no vuelve.
//
// Y borrarlas tampoco: la próxima vez que algo vaya lento habría que
// escribirlas otra vez, adivinando dónde estaban los puntos de medida que ya
// se habían acertado una vez.
//
// Así que quedan, apagadas. Para encenderlas, en la consola del navegador:
//
//     localStorage.simdes_perf = '1'   // y recargar
//
// o abriendo la página con `?perf=1`, que además lo deja guardado — más
// cómodo para pedírselo a alguien que está reproduciendo un problema.

function leerBandera() {
    try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('perf') === '1') {
            window.localStorage.setItem('simdes_perf', '1');
            return true;
        }
        if (params.get('perf') === '0') {
            window.localStorage.removeItem('simdes_perf');
            return false;
        }
        return window.localStorage.getItem('simdes_perf') === '1';
    } catch {
        // Modo privado, cookies bloqueadas, o un contexto sin `window` (un
        // worker). Sin bandera legible, apagado: es lo que no molesta.
        return false;
    }
}

// Se resuelve UNA vez, al cargar el módulo. Consultarlo en cada traza sería
// tocar `localStorage` —que es síncrono y bloquea— dentro justo de los
// bucles que se están midiendo: la propia medida cambiaría lo medido.
export const PERF_ACTIVO = leerBandera();

/** Una traza de rendimiento. No hace nada si la instrumentación está apagada. */
export function perf(...partes) {
    if (!PERF_ACTIVO) return;
    console.log(...partes);
}
