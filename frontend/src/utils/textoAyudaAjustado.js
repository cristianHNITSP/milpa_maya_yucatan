// El texto de ayuda (`placeholder`) de los campos, recortado POR PALABRAS con
// «…» cuando no cabe —letra grande, teléfono chico—. Con CSS no se puede en
// el iPhone: WebKit no pinta puntos suspensivos en el placeholder y lo cortaba
// a media palabra (reportado: "Pueblo, colonia, n"; Chromium sí los pinta).
//
// Se mide con el tipo de letra REAL del campo contra su ancho útil (sin
// rellenos), y se vuelve a medir cuando el campo cambia de ancho, cuando
// cambia el tamaño de la letra (la raíz) o cuando la app cambia el texto.
const ORIGINAL = 'phOriginal';
const PUESTO = 'phPuesto';
let lienzo = null;

function anchoTexto(texto, cs) {
    lienzo ??= document.createElement('canvas').getContext('2d');
    lienzo.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    return lienzo.measureText(texto).width;
}

function ajustar(input) {
    const original = input.dataset[ORIGINAL];
    if (!original || !input.isConnected) return;
    const cs = getComputedStyle(input);
    const util = input.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) - 2;
    if (util <= 0) return;
    let texto = original;
    if (anchoTexto(texto, cs) > util) {
        const palabras = original.replace(/[.…\s]+$/, '').split(/\s+/);
        texto = '…';
        for (let n = palabras.length - 1; n >= 1; n--) {
            // Nunca termina en un conector («o», «y», «de»): se lee cortado.
            if (palabras[n - 1].replace(/[,;:]$/, '').length <= 2) continue;
            const prueba = `${palabras.slice(0, n).join(' ').replace(/[,;:]$/, '')}…`;
            if (anchoTexto(prueba, cs) <= util) { texto = prueba; break; }
        }
    }
    if (input.placeholder !== texto) {
        input.dataset[PUESTO] = texto;
        input.placeholder = texto;
    }
}

const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver((es) => es.forEach((e) => ajustar(e.target))) : null;

function vigilar(input) {
    if (!input.placeholder || input.dataset[ORIGINAL] !== undefined) return;
    input.dataset[ORIGINAL] = input.placeholder;
    ro?.observe(input);
    ajustar(input);
}

/** Arranca: todos los campos de texto con placeholder, los de ahora y los
 *  que vengan. Idempotente. */
let puesto = false;
export function vigilarTextosDeAyuda() {
    if (puesto || typeof document === 'undefined') return;
    puesto = true;
    document.querySelectorAll('input[placeholder]').forEach(vigilar);
    // Campos nuevos y textos que la app cambia (solo el atributo
    // `placeholder`: vigilar `style` en todo el documento saltaría en cada
    // cuadro de las animaciones del mapa).
    new MutationObserver((registros) => {
        for (const r of registros) {
            if (r.type === 'attributes') {
                const el = r.target;
                // Solo campos de verdad: `ion-searchbar` también lleva un
                // atributo `placeholder` y recortarlo ahí perdería el original.
                if (el.tagName !== 'INPUT' || !el.placeholder) continue;
                if (el.dataset[ORIGINAL] === undefined) { vigilar(el); continue; }
                // La app cambió el texto (no fuimos nosotros): ese es el nuevo original.
                if (el.placeholder !== el.dataset[PUESTO]) {
                    el.dataset[ORIGINAL] = el.placeholder;
                    ajustar(el);
                }
                continue;
            }
            for (const n of r.addedNodes) {
                if (n.nodeType !== 1) continue;
                if (n.matches('input[placeholder]')) vigilar(n);
                n.querySelectorAll?.('input[placeholder]').forEach(vigilar);
            }
        }
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['placeholder'] });
    // El tamaño de letra cambia en la raíz (AccessibilityContext lo pone en
    // el `style` del <html>): todo se vuelve a medir.
    new MutationObserver(() => document.querySelectorAll('input[placeholder]').forEach(ajustar))
        .observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
}
