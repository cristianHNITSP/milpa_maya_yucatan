// Sube `el` para que su borde inferior quede `gapPx` por encima del panel
// flotante que lo taparía. `panel`: su caja en el viewport ({ top, left,
// right }). Con `panel` null/undefined, deja el margen normal de `el` (nada
// que despejar).
//
// Solo si el panel de verdad queda DEBAJO (se cruzan en horizontal): con el
// teléfono en horizontal el panel va centrado y la columna a un lado, y
// subirla igual la sacaba por arriba de la pantalla —consejos y la mano
// desaparecían— (reportado con captura).
//
// Mide la posición NATURAL primero (resetea el margen propio, fuerza que el
// navegador recalcule el layout) en vez de sumar a mano alto+separaciones:
// entre `el` y el borde de la pantalla hay varias capas de margen (las de su
// propio CSS, más lo que MapLibre/Ionic ya meten por su cuenta), y sumarlas
// a ciegas se desincroniza en cuanto una sola cambia — probado dos veces
// (primero quedó un hueco enorme, después se corrigió el hueco pero volvió
// a solaparse: los dos por calcular en vez de medir). Midiendo la posición
// real, cuánto falta sale solo, sin tener que conocer esas capas.
export function elevarSobrePanel(el, panel, gapPx = 12) {
    if (!el) return;
    el.style.marginBottom = '';
    if (panel == null) return;
    const natural = el.getBoundingClientRect();
    if (natural.right <= panel.left || natural.left >= panel.right) return;
    const faltante = natural.bottom - (panel.top - gapPx);
    if (faltante > 0) {
        const marginActual = parseFloat(getComputedStyle(el).marginBottom) || 0;
        el.style.marginBottom = `${marginActual + faltante}px`;
    }
}
