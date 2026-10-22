// Rampas de color para las capas de datos GIS (utils/gisRasterDatos.js).
//
// Regla: UN SOLO TONO por dimensión, claro→oscuro, nunca arcoíris (criterio
// del skill de dataviz para codificar magnitud). Un tono distinto por
// dimensión, no porque se vean juntas (solo una está activa a la vez, ver
// rasterCapaEstilo.js) sino para que el ojo reconozca de inmediato cuál
// variable está viendo al cambiar el selector, sesión tras sesión.
//
// Elegidos a mano (no son parte de la paleta de marca de la UI: esto pinta
// sobre foto satelital, no sobre el fondo de la app), pero respetando la
// forma: 5 pasos, mismo tono, luminosidad decreciente.
export const RAMPAS = {
    irradiacion: ['#fdf1c8', '#f9dd85', '#f0bb3f', '#d99a1f', '#a86e0a'], // ámbar — sol
    evaporacion: ['#fde4d8', '#f8b48f', '#ef7f4f', '#d9531f', '#a83610'], // rojo-naranja — pérdida de agua
    precipitacion: ['#cde2fb', '#86b6ef', '#3987e5', '#1c5cab', '#0d366b'], // azul — lluvia
    et0: ['#fde9c8', '#f8c67c', '#f0993c', '#d9701c', '#a84e0a'], // naranja — demanda hídrica
    nivel_freatico: ['#d3f3f0', '#8fe0da', '#3fc2b8', '#1f958c', '#0a6660'], // cian — acuífero
    arcilla: ['#f3e3d3', '#e0b894', '#c98b5c', '#a1603a', '#6b3a1e'], // arcilla — tierra roja
    arena: ['#fbf3d5', '#f3e0a0', '#e6c86a', '#c9a23a', '#8f6f14'], // arena — amarillo
    ph: ['#f1e1f2', '#dfb4e3', '#c682cf', '#9c4fa8', '#6a2a74'], // violeta — acidez
    pendiente: ['#efeee9', '#d3cfc2', '#aaa391', '#7b735f', '#4a4333'], // pardo — desnivel
    aptitud: ['#e2f3d0', '#b3e08a', '#7ac13f', '#4f9a1f', '#2e6b0a'], // verde — qué tan apto
};

// ── Tema industrial ─────────────────────────────────────────────────────────
// Con el mapa «Industrial» todas las capas de datos comparten UNA rampa de la
// paleta del tema (theme/variables.css, `--ind-*`): gris tenue → ámbar de placa
// → acento (amarillo en oscuro, rojo en claro, donde el acento y la placa son el
// mismo naranja). La magnitud la dice la rampa; QUÉ variable es, la leyenda.
// Se identifica con una clave de texto (`rampaIndustrial().join('_')`) que
// viaja en la URL de las teselas: cambiar de claro a oscuro cambia la clave y
// pide teselas nuevas.
const token = (n, respaldo) =>
    getComputedStyle(document.documentElement).getPropertyValue(n).trim() || respaldo;
const hexComp = (h) => {
    const x = h.replace('#', '');
    const f = x.length === 3 ? x.split('').map((c) => c + c).join('') : x;
    return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16));
};
const mezclar = (a, b, t) => {
    const A = hexComp(a); const B = hexComp(b);
    return `#${A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
};

/** Los 5 colores (`#rrggbb`) de la rampa industrial, con los tokens de ESTE momento. */
export function rampaIndustrial() {
    const tenue = token('--ind-texto-tenue', '#A7A9AD');
    const placa = token('--ind-placa', '#D9821F');
    const acento = token('--ind-acento', '#FFE600');
    const alerta = token('--ind-alerta', '#FF4B2B');
    const tope = acento.toLowerCase() === placa.toLowerCase() ? alerta : acento;
    return [tenue, mezclar(tenue, placa, 0.5), placa, mezclar(placa, tope, 0.5), tope];
}

/** La clave de texto de una rampa (para la URL de las teselas) y su vuelta. */
export const claveDeRampa = (stops) => stops.map((c) => c.replace('#', '')).join('_');
export const rampaDeClave = (clave) => clave.split('_').map((h) => `#${h}`);

/** Gradiente CSS con los mismos stops, para que la leyenda coincida exacto con el mapa.
 *  `claveIndustrial`: la rampa del tema industrial, o nada para la de la variable. */
export function gradienteCss(dimensionId, claveIndustrial = null) {
    const stops = claveIndustrial ? rampaDeClave(claveIndustrial) : (RAMPAS[dimensionId] || RAMPAS.aptitud);
    return `linear-gradient(to right, ${stops.join(', ')})`;
}

const hexARgb = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/**
 * Color [r,g,b] en un punto t∈[0,1] de la rampa de una dimensión —
 * interpolación por PÍXEL (no una expresión de MapLibre): la usa
 * utils/rasterCapaColor.js para pintar el tile de color al vuelo. Mismos
 * stops que gradienteCss(), así que mapa y leyenda nunca se desalinean.
 */
export function colorEnRampa(dimensionId, t, claveIndustrial = null) {
    return colorEnStops(claveIndustrial ? rampaDeClave(claveIndustrial) : (RAMPAS[dimensionId] || RAMPAS.aptitud), t);
}

/** Lo mismo con los stops ya en mano: por píxel, sin volver a leer la clave. */
export function colorEnStops(stops, t) {
    const tt = Math.min(1, Math.max(0, t));
    const escala = tt * (stops.length - 1);
    const i0 = Math.floor(escala);
    const i1 = Math.min(stops.length - 1, i0 + 1);
    const f = escala - i0;
    const [r0, g0, b0] = hexARgb(stops[i0]);
    const [r1, g1, b1] = hexARgb(stops[i1]);
    return [r0 + (r1 - r0) * f, g0 + (g1 - g0) * f, b0 + (b1 - b0) * f];
}
