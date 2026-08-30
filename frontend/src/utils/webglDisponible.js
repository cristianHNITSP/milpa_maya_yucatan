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

// Los MISMOS atributos que pide MapLibre al crear su lienzo (ver
// `canvasContextAttributes` en MapView.jsx), y no un contexto a secas.
//
// Es la diferencia entre detectarlo al entrar y detectarlo tarde: con la
// aceleración por hardware apagada, `getContext('webgl2')` sin atributos SÍ
// devuelve un contexto —por software— mientras que el que pide MapLibre
// falla. Así que la comprobación decía "hay WebGL", el mapa se intentaba
// igual y reventaba, y solo entonces se degradaba. Reportado: "no detecta el
// error enseguida, debo forzar el reinicio para que salga el aviso".
//
// `failIfMajorPerformanceCaveat` en false a propósito, igual que MapLibre: un
// renderizador por software es LENTO, pero funciona, y vale más un mapa lento
// que ningún mapa.
const ATRIBUTOS = {
    antialias: true,
    powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: false,
    alpha: true,
    depth: true,
    stencil: true,
    premultipliedAlpha: true,
};

// Lo mínimo con lo que MapLibre todavía puede dibujar. Sin antialias, sin
// pedir la GPU rápida y sin buffer conservado.
//
// Es el segundo intento: hay navegadores que niegan el contexto "bueno" y
// conceden este —un renderizador por software—, y un mapa lento se puede
// usar mientras que uno inexistente no. Perdemos el suavizado de los bordes
// del terreno y la captura de miniaturas; el mapa se ve y se toca.
const ATRIBUTOS_MINIMOS = {
    antialias: false,
    powerPreference: 'default',
    failIfMajorPerformanceCaveat: false,
};

/** El primer contexto que este navegador conceda, o `null`. */
function pedirContexto(atributos) {
    const c = document.createElement('canvas');
    return c.getContext('webgl2', atributos)
        || c.getContext('webgl', atributos)
        || c.getContext('experimental-webgl', atributos);
}

// Si hizo falta bajar a los atributos mínimos. Lo consulta MapView para pedir
// su lienzo igual de modesto: no sirve de nada saber que solo hay contexto
// básico si luego se pide el bueno.
let soloBasico = false;
export const webglSoloBasico = () => soloBasico;

export function webglDisponible() {
    if (cache !== null) return cache;
    try {
        let gl = pedirContexto(ATRIBUTOS);
        if (!gl) {
            // Segundo intento, a lo pobre. Es lo que salva a un navegador con
            // la aceleración por hardware apagada que aun así ofrece
            // renderizado por software.
            gl = pedirContexto(ATRIBUTOS_MINIMOS);
            soloBasico = Boolean(gl);
        }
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

/**
 * "Lo intenté y no se pudo": la respuesta pasa a ser NO para toda la página.
 *
 * La comprobación de arriba se hace sobre un canvas suelto y la creación de
 * verdad puede fallar igualmente —el proceso de GPU se cayó, otro mapa se
 * llevó el último contexto—. Cuando eso pasa, no tiene sentido que la
 * siguiente miniatura vuelva a intentarlo y falle otra vez: se apunta el
 * resultado real y todos los demás mapas degradan a la primera, sin repetir
 * el intento que ya se sabe perdido.
 */
export function marcarSinWebgl() {
    cache = false;
}

/** Qué decirle a alguien que no puede ver mapas, y qué puede hacer. */
export const MOTIVO_SIN_MAPA = 'Tu navegador no puede dibujar mapas ahora '
    + 'mismo. Suele ser la aceleración por hardware desactivada: búscala en '
    + 'los ajustes del navegador y enciéndela.';
