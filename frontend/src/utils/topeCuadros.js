// Tope de cuadros por segundo del mapa mientras se mueve.
//
// MapLibre dibuja en CADA refresco de pantalla mientras la cámara se mueve.
// En una pantalla de 144 Hz (la MSI Cyborg 15 del usuario; su pulso marcaba
// 82-98 fps) eso son hasta 144 mapas completos por segundo —árboles, relieve,
// rótulos— para un movimiento que a 60-72 se ve igual. Medido con la GPU
// integrada real (Radeon 610M): cada cuadro cuesta ~8 ms de hilo principal
// más su trabajo en el proceso de la GPU, así que la frecuencia de la
// pantalla multiplicaba directamente el CPU al arrastrar ("20 % moviendo el
// mapa tantito").
//
// Se salta un refresco de cada dos cuando llegan a menos de `MS_ENTRE_CUADROS`
// uno de otro, y se pide el siguiente: queda alineado con la pantalla, sin
// tirones. Resultado: 60 Hz y 90 Hz sin cambio; 120 Hz → 60; 144 Hz → 72.
//
// Toca `_render`, que es interno de MapLibre (5.x). Si una versión futura lo
// cambia, esto no hace nada en vez de romper: se comprueba que exista.
export const MS_ENTRE_CUADROS = 10;

/** ¿Se salta este cuadro? `ts` es la marca del refresco (rAF); 0 = pintado
 *  forzado (`map.redraw()`, lo usan las miniaturas), que nunca se salta. */
export const saltarCuadro = (ts, ultimo, msMin = MS_ENTRE_CUADROS) => ts > 0 && ts - ultimo < msMin;

export function toparCuadros(map, msMin = MS_ENTRE_CUADROS) {
    const original = map?._render;
    if (typeof original !== 'function' || typeof map.triggerRepaint !== 'function') return;
    let ultimo = -Infinity;
    map._render = function renderConTope(ts) {
        if (saltarCuadro(ts, ultimo, msMin)) {
            this.triggerRepaint();
            return this;
        }
        if (ts > 0) ultimo = ts;
        return original.call(this, ts);
    };
}

// ── Símbolos: colocación completa SOLO en el primer cuadro tras el reposo ──
//
// Reportado: picos de 20-34 % de CPU "sin hacer nada". Medido: con la cámara
// quieta, CUALQUIER cosa que pida un cuadro (una tesela que llega, un
// temporizador) desataba 7-59 cuadros seguidos del mapa entero. Es la
// colocación de rótulos e íconos de MapLibre: la reparte en tramos de 2 ms
// por cuadro, luego desvanece 300 ms, y luego la rehace una vez más.
//
// Sin desvanecido (`fadeDuration` 0) la coloca entera en un cuadro, PERO la
// rehace entera en CADA cuadro. Una primera versión lo dejaba en 0 "en
// reposo" (de moveend a movestart) y fue peor: tras soltar la cámara siguen
// llegando cuadros (árboles naciendo, teselas), y en el centro de Mérida
// cada uno pagaba ~50 ms de colocación (log del usuario: 2 456 ms de
// colocación en 5 s, 5-13 fps).
//
// Así que 0 SOLO para el primer cuadro que sigue a 'idle' (el que dispara el
// pico): coloca de una vez y no deja cola. En cuanto ese cuadro se dibuja,
// vuelve el desvanecido normal, para cualquier animación que siga. Toca
// `_fadeDuration`, interno de MapLibre 5; si desaparece, no hace nada.
export function colocarCompletoEnReposo(map) {
    if (!map || typeof map._fadeDuration !== 'number') return;
    const fundido = map._fadeDuration;
    map.on('idle', () => { map._fadeDuration = 0; });
    const normal = () => { if (map._fadeDuration !== fundido) map._fadeDuration = fundido; };
    map.on('render', normal);
    map.on('movestart', normal);
}
