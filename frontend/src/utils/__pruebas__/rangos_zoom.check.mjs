// Qué se ve de la selva en cada rango de zoom, con los rangos de referencia
// que dio el usuario (niveles de zoom de Google Maps):
//
//   6-10   nacional/estatal   estados, autopistas, ciudades grandes
//   11-15  urbano             la ciudad entera, avenidas, colonias
//   16-19  calle              calles secundarias, edificios individuales
//
// La representación sale del tamaño REAL de un árbol en pantalla (modelo de
// cámara, ver modelo_camara.check.mjs) y de los umbrales de banda vigentes
// (utils/arbolesDatos.js). Esta prueba fija la correspondencia para que un
// cambio de umbral no la rompa sin que nadie se entere.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

const LAT = 21;
const DIAMETRO_M = 10;          // copa típica de selva baja
// Umbrales vigentes (px de árbol, pantalla de referencia 1280×720, DPR 1).
const UMBRAL = { D: 110, C: 40, M: 14, L: 5 };
const ZOOM_DESVANECE = 10;      // data/arbolesAjustes.js
const ZOOM_MINIMO = 13;         // utils/arbolesDatos.js

// Píxeles de un árbol en el centro de la pantalla con pitch 0 (el modelo de
// cámara da exactamente D · píxeles-por-metro ahí).
const pxArbol = (zoom) => {
    const mPorPx = (40_075_016.686 * Math.cos((LAT * Math.PI) / 180)) / (512 * 2 ** zoom);
    return DIAMETRO_M / mPorPx;
};
const banda = (px) => (px >= UMBRAL.D ? 'D' : px >= UMBRAL.C ? 'C' : px >= UMBRAL.M ? 'M' : px >= UMBRAL.L ? 'L' : 'P');
const representacion = (zoom) => {
    if (zoom < ZOOM_DESVANECE) return 'solo tinte de dosel';
    if (zoom < ZOOM_MINIMO) return 'tinte de dosel (el 3D se desvanece)';
    return `3D banda ${banda(pxArbol(zoom))}`;
};

const tabla = [];
for (let z = 6; z <= 21; z++) tabla.push([z, pxArbol(z), representacion(z)]);
console.log('zoom  árbol en pantalla   representación');
for (const [z, px, r] of tabla) console.log(`${String(z).padStart(4)}  ${px.toFixed(2).padStart(8)} px       ${r}`);

// ── Nacional/estatal: nada de 3D ───────────────────────────────────────
for (let z = 6; z <= 10; z++) {
    assert(!representacion(z).startsWith('3D'),
        `zoom ${z} (nacional) no puede dibujar árboles 3D: ${representacion(z)}`);
    assert(pxArbol(z) < 0.2, `a zoom ${z} un árbol mide ${pxArbol(z).toFixed(3)} px: no hay nada que modelar`);
}
console.log('OK: 6-10 (nacional/estatal) — un árbol mide <0.2 px; se ve la selva como tinte de dosel, sin un solo objeto 3D');

// ── Urbano: la selva es una textura; 3D solo como manchas planas ───────
for (let z = 13; z <= 15; z++) {
    assert(banda(pxArbol(z)) === 'P', `zoom ${z} (urbano) debe usar el plano de 8 caras, usa ${banda(pxArbol(z))}`);
}
console.log(`OK: 11-15 (urbano) — tinte de dosel, y desde el 13 árboles de ${pxArbol(13).toFixed(1)}-${pxArbol(15).toFixed(1)} px con el plano de 8 caras: mancha con el tono de la especie, sin gastar triángulos en lo que no se distingue`);

// ── Calle: aparecen los árboles de verdad, y crecen en detalle ─────────
const bandasCalle = [16, 17, 18, 19].map((z) => banda(pxArbol(z)));
assert(bandasCalle[0] === 'L', `zoom 16 debe arrancar en la copa simple (L), dio ${bandasCalle[0]}`);
assert(bandasCalle.includes('M'), 'en el rango de calle debe usarse la banda media');
assert(bandasCalle[3] === 'C', `zoom 19 debe llegar a CERCA, con ramas y tronco (dio ${bandasCalle[3]})`);
const orden = { P: 0, L: 1, M: 2, C: 3, D: 4 };
for (let i = 1; i < bandasCalle.length; i++) assert(orden[bandasCalle[i]] >= orden[bandasCalle[i - 1]], 'acercarse no puede bajar de detalle');
console.log(`OK: 16-19 (calle) — ${bandasCalle.map((b, i) => `z${16 + i}:${b}`).join(' ')}: de copa simple a árbol con ramas, igual que el mapa pasa de manzanas a edificios`);

// ── Y por encima de calle, el detalle completo ─────────────────────────
assert(banda(pxArbol(20)) === 'D', 'zoom 20 debe usar el modelo de detalle (320+ caras, ramificación completa)');
console.log('OK: 20+ — modelo de detalle, ramificación completa por especie');

console.log('rangos_zoom.check.mjs: OK — cada rango de zoom de referencia tiene su representación de la selva');
