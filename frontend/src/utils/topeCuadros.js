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
