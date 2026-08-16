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
    aptitud: ['#e2f3d0', '#b3e08a', '#7ac13f', '#4f9a1f', '#2e6b0a'], // verde — qué tan apto
};

/** Gradiente CSS con los mismos stops, para que la leyenda coincida exacto con el mapa. */
export function gradienteCss(dimensionId) {
    const stops = RAMPAS[dimensionId] || RAMPAS.aptitud;
    return `linear-gradient(to right, ${stops.join(', ')})`;
}

const hexARgb = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/**
 * Color [r,g,b] en un punto t∈[0,1] de la rampa de una dimensión —
 * interpolación por PÍXEL (no una expresión de MapLibre): la usa
 * utils/rasterCapaRelieve.js para pintar el tile de color al vuelo. Mismos
 * stops que gradienteCss(), así que mapa y leyenda nunca se desalinean.
 */
export function colorEnRampa(dimensionId, t) {
    const stops = RAMPAS[dimensionId] || RAMPAS.aptitud;
    const tt = Math.min(1, Math.max(0, t));
    const escala = tt * (stops.length - 1);
    const i0 = Math.floor(escala);
    const i1 = Math.min(stops.length - 1, i0 + 1);
    const f = escala - i0;
    const [r0, g0, b0] = hexARgb(stops[i0]);
    const [r1, g1, b1] = hexARgb(stops[i1]);
    return [r0 + (r1 - r0) * f, g0 + (g1 - g0) * f, b0 + (b1 - b0) * f];
}

// Altura del "bulto" de dato, en metros REALES sobre el terreno real —
// independiente de TERRAIN_EXAGGERATION de MapView.jsx, que se aplica
// DESPUÉS, por parejo, al terreno completo (real + bulto), igual que ya
// pasa con la fusión de dosel (utils/relieveVegetacion.js). Yucatán es casi
// plano (relieve real de pocas decenas de metros); este valor tiene que
// dominarlo con claridad para leerse como una montaña de datos y no como
// una ondulación que se confunda con el terreno real de abajo — pero sin
// pasarse a una aguja inverosímil. 900 m reales (~1575 m ya exagerados) es
// el punto donde se ve dramático sin dejar de leerse como relieve.
export const ALTURA_BUMP_MAX_M = 900;
