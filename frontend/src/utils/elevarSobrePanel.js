// Sube `el` para que su borde inferior quede `gapPx` por encima de `topeY`
// (coordenada Y de viewport — típicamente el `top` de un panel flotante que
// puede tapar el control). Con `topeY` null/undefined, deja el margen normal
// de `el` (nada que despejar).
//
// Mide la posición NATURAL primero (resetea el margen propio, fuerza que el
// navegador recalcule el layout) en vez de sumar a mano alto+separaciones:
// entre `el` y el borde de la pantalla hay varias capas de margen (las de su
// propio CSS, más lo que MapLibre/Ionic ya meten por su cuenta), y sumarlas
// a ciegas se desincroniza en cuanto una sola cambia — probado dos veces
// (primero quedó un hueco enorme, después se corrigió el hueco pero volvió
// a solaparse: los dos por calcular en vez de medir). Midiendo la posición
// real, cuánto falta sale solo, sin tener que conocer esas capas.
export function elevarSobrePanel(el, topeY, gapPx = 12) {
    if (!el) return;
    el.style.marginBottom = '';
    if (topeY == null) return;
    const natural = el.getBoundingClientRect();
    const faltante = natural.bottom - (topeY - gapPx);
    if (faltante > 0) {
        const marginActual = parseFloat(getComputedStyle(el).marginBottom) || 0;
        el.style.marginBottom = `${marginActual + faltante}px`;
    }
}
