// Colores del estilo «Ilustrado»: salen de los tokens CSS del proyecto
// (client/src/index.css) leídos con getComputedStyle, así que siguen al tema
// claro/oscuro y a la paleta elegida. Los TINTES son opacos (mezclas), como en
// las ilustraciones del PDF (docs/metodologia-ilustraciones-pdf.md §4.2).

export const mezcla = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Paleta viva: se rellena con `leerPaleta()`; claro()/oscuro() la consultan. */
export const P = { tinta: [38, 38, 38], blanco: [255, 255, 255] };
export const claro = (c, t) => mezcla(c, P.blanco, t);
export const oscuro = (c, t) => mezcla(c, P.tinta, t);
export const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

let pincel = null;
/** Cualquier valor CSS (oklch, color-mix, var(...)) → [r,g,b]. */
function aRgb(valorCss, respaldo) {
    try {
        const el = document.createElement('span');
        el.style.cssText = `position:fixed;left:-9px;top:-9px;color:${valorCss}`;
        document.body.appendChild(el);
        const c = getComputedStyle(el).color;
        el.remove();
        pincel ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        pincel.canvas.width = pincel.canvas.height = 1;
        pincel.clearRect(0, 0, 1, 1);
        pincel.fillStyle = c;
        pincel.fillRect(0, 0, 1, 1);
        const d = pincel.getImageData(0, 0, 1, 1).data;
        if (d[3] > 0) return [d[0], d[1], d[2]];
    } catch { /* sin DOM: vale el respaldo */ }
    return respaldo;
}

export const esOscuro = () => document.documentElement.classList.contains('dark');

/**
 * Lee los tokens y deriva todas las piezas. El sistema de diseño del proyecto
 * no tiene verdes/tierras como tokens: se derivan de success/chart mezclados
 * con la tinta, mate y sin saturar (design_system_rules).
 */
export function leerPaleta() {
    const oscuroTema = esOscuro();
    const tinta = aRgb('var(--color-neutral-900)', [23, 23, 23]);
    P.tinta = tinta;
    const agua = aRgb('var(--info)', [59, 130, 246]);
    const oro = aRgb('var(--warning)', [245, 158, 11]);
    const exito = aRgb('var(--success)', [16, 185, 129]);
    const naranja = aRgb('var(--chart-1)', [234, 88, 12]);
    const verdeAzul = aRgb('var(--chart-2)', [13, 148, 136]);
    const papel = aRgb('var(--background)', oscuroTema ? [10, 10, 10] : [255, 255, 255]);
    const gris = aRgb('var(--color-neutral-400)', [163, 163, 163]);
    const piedra = aRgb('var(--color-stone-400)', [168, 162, 158]);
    // En tema oscuro los rellenos suben un punto para no perderse en el fondo.
    const sube = (c) => (oscuroTema ? claro(c, 0.1) : c);
    const hoja = sube(mezcla(mezcla(exito, [120, 160, 60], 0.45), tinta, 0.12));
    const tierra = sube(mezcla(naranja, [110, 70, 45], 0.55));
    const out = {
        oscuroTema, tinta, papel, exito: claro(sube(exito), 0.25),
        halo: oscuroTema ? [226, 232, 240] : [255, 255, 255],
        haloAlfa: oscuroTema ? 0.62 : 0.9,
        agua: sube(agua), aguaClara: claro(sube(agua), 0.45), oro: sube(oro),
        hoja, hojaClara: claro(hoja, 0.28), hojaOsc: oscuro(hoja, 0.34),
        hojaSeca: sube(mezcla(oro, [120, 110, 50], 0.5)),
        tierra, tierraClara: claro(tierra, 0.3),
        metal: sube(mezcla(gris, [150, 160, 175], 0.35)), metalOsc: oscuro(sube(gris), 0.35),
        piedra: sube(piedra),
        madera: sube(mezcla([150, 110, 70], tinta, 0.15)),
        corteza: sube(mezcla([140, 130, 118], tinta, 0.18)),
        panelVidrio: mezcla(tinta, agua, 0.32), panelMarco: claro(gris, 0.5),
        controlador: sube(mezcla(gris, [120, 130, 140], 0.4)),
        naranja: sube(mezcla(naranja, oro, 0.35)), verdeAzul: sube(verdeAzul),
        flor: [250, 245, 230], fruto: sube(mezcla(naranja, oro, 0.15)),
        suelo: sube(mezcla(claro(tierra, 0.35), exito, 0.25)),
    };
    Object.assign(P, out);
    return P;
}
