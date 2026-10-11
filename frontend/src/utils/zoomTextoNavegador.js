// El «tamaño de texto» del NAVEGADOR (Safari en iPhone: aA → letras más
// grandes, hasta 300 %). Agranda SOLO las letras: las cajas, los iconos y los
// botones se quedan igual, y la pantalla se rompía —textos encima de otros,
// palabras partidas letra por letra— (reportado con captura).
//
// La salida: WebKit deja que una página ignore ese zoom (`-webkit-text-zoom:
// reset`, en theme/accessibility.css) y aquí se mide cuánto pidió la persona
// para dárselo con la escala PROPIA de la app (AccessibilityContext), que
// agranda letras y cajas juntas, con su tope probado. Se respeta la
// preferencia sin romper nada.
//
// Se mide con una sonda que SÍ deja pasar el zoom: su letra de 100 px sale
// con el tamaño ya multiplicado. Si la persona lo cambia con la página
// abierta, la sonda cambia de tamaño y se avisa.
const HAY = typeof CSS !== 'undefined' && CSS.supports?.('-webkit-text-zoom', 'reset');

let sonda = null;
function crearSonda() {
    if (sonda || !HAY || !document.body) return sonda;
    sonda = document.createElement('span');
    sonda.textContent = 'M';
    sonda.setAttribute('aria-hidden', 'true');
    sonda.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;pointer-events:none;'
        + 'font-size:100px;line-height:1;white-space:nowrap;-webkit-text-zoom:normal;';
    document.body.appendChild(sonda);
    return sonda;
}

/** Cuánto agranda el navegador el texto (1 = nada). */
export function zoomTextoNavegador() {
    const s = crearSonda();
    if (!s) return 1;
    const f = parseFloat(getComputedStyle(s).fontSize) / 100;
    return Number.isFinite(f) && f > 0 ? f : 1;
}

/** Avisa `f(factor)` cuando la persona cambia el tamaño de texto del
 *  navegador. Devuelve cómo darse de baja. */
export function alCambiarZoomTexto(f) {
    const s = crearSonda();
    if (!s) return () => {};
    const ro = new ResizeObserver(() => f(zoomTextoNavegador()));
    ro.observe(s);
    return () => ro.disconnect();
}
