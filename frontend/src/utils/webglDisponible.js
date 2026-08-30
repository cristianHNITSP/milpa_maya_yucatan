// ¿Puede este navegador dibujar mapas? — SIMDES.
//
// MapLibre necesita WebGL, y `new maplibregl.Map(...)` LANZA cuando no lo
// hay. Al ser una excepción durante el montaje de un componente, sube a React
// y se lleva por delante la pantalla entera: la lista de parcelas dejaba de
// verse porque su fábrica de miniaturas no podía crear un mapa escondido.
// Y en bucle, porque el límite de error reintenta y vuelve a fallar.
//
// Pasa más de lo que parece: la aceleración por hardware apagada, un
// controlador de vídeo en lista negra, una sesión remota, una máquina virtual
// o un navegador endurecido. En el registro se reconoce por
// `GL_VENDOR = Disabled` y `Sandboxed = yes`.
//
// MapLibre 5 quitó su `supported()`, así que la comprobación se hace aquí.
//
// Se cachea: crear contextos WebGL para preguntar lo mismo una y otra vez es
// caro, y algunos navegadores limitan cuántos puede haber vivos a la vez.
let cache = null;

export function webglDisponible() {
    if (cache !== null) return cache;
    try {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl2')
            || c.getContext('webgl')
            || c.getContext('experimental-webgl');
        cache = Boolean(gl);
        // NO se llama a `WEBGL_lose_context.loseContext()`.
        //
        // Estaba, para "soltar en el acto" un contexto que solo servía para
        // preguntar. Y es contraproducente: forzar la pérdida cuenta como una
        // pérdida DE VERDAD para el navegador, que lleva un tope por página
        // —y al pasarlo deja de conceder contextos nuevos—. Con la fábrica de
        // miniaturas, el mapa del detalle y el principal montándose y
        // desmontándose, ese tope se alcanza, y entonces el mapa se queda
        // gris: WebGL bloqueado por haber preguntado si había WebGL.
        //
        // No hace falta soltarlo: la comprobación se cachea, así que este
        // contexto se crea UNA vez por carga de página, y el canvas queda sin
        // referencias en cuanto termina la función — el recolector se lleva
        // el contexto con él.
    } catch {
        cache = false;
    }
    return cache;
}

/** Qué decirle a alguien que no puede ver mapas, y qué puede hacer. */
export const MOTIVO_SIN_MAPA = 'Tu navegador no puede dibujar mapas ahora '
    + 'mismo. Suele ser la aceleración por hardware desactivada: búscala en '
    + 'los ajustes del navegador y enciéndela.';
