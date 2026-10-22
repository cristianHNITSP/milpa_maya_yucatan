// El suelo pintado como textura no tapa ni confunde a la vegetación:
//  · cubre poco (las marcas son escasas: el color de la vegetación manda);
//  · cada marca contrasta con los tonos de vegetación contra los que cae.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { PALETA_NATURAL, marcaDeSuelo, escalaDeSuelo } from '../sueloColores.js';


const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const veg = [...readFileSync(join(raiz, 'tintesRaster.js'), 'utf8').matchAll(/\[(\d+), (\d+), (\d+)\]/g)].map((m) => [+m[1], +m[2], +m[3]]);
assert.ok(veg.length >= 10, 'no se leyeron los tonos de vegetación');

// Cobertura en los suelos de Yucatán (arcilla 25-50 %, arena 30-58 %).
for (const [arcilla, arena, tope] of [[48, 30, 0.28], [37, 40, 0], [30, 58, 0.15], [36, 40, 0]]) {
    let marcados = 0;
    for (let py = 0; py < 120; py++) for (let px = 0; px < 120; px++) if (marcaDeSuelo(arcilla, arena, px, py)) marcados++;
    const f = marcados / 14400;
    console.log(`arcilla ${arcilla} arena ${arena}: cubre ${(f * 100).toFixed(1)} %`);
    assert.ok(f <= tope + 1e-9, `cubre demasiado (${(f * 100).toFixed(1)} %)`);
}
assert.equal(marcaDeSuelo(36, 40, 0, 0), null, 'la tierra intermedia no lleva marca');

// Cada marca es de dos tonos (oscuro y claro): contra CUALQUIER fondo, al menos uno
// de los dos tiene que contrastar. Los fondos: todos los tonos de vegetación, el
// beige del suelo de Ciudad 3D, el agua y el gris del tema industrial.
import { FILO_OSCURO } from '../sueloColores.js';
const lab = ([r, g, b]) => {
    const f = (v) => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; };
    const [R, G, B] = [f(r), f(g), f(b)];
    const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
    const g2 = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    return [116 * g2(Y) - 16, 500 * (g2(X) - g2(Y)), 200 * (g2(Y) - g2(Z))];
};
const dE = (a, b) => { const A = lab(a), B = lab(b); return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]); };
const fondos = [...veg, [236, 230, 216], [170, 207, 220], [18, 20, 23], [230, 230, 226]];
for (const [nombre, tonos] of [['rayas', [PALETA_NATURAL[0], PALETA_NATURAL[1]]], ['puntos', [FILO_OSCURO, PALETA_NATURAL[1]]]]) {
    let peor = 999; let donde = null;
    for (const f of fondos) {
        const mejor = Math.max(...tonos.map((t) => dE(t, f)));
        if (mejor < peor) { peor = mejor; donde = f; }
    }
    console.log(`${nombre}: contraste mínimo contra cualquier fondo ΔE ${peor.toFixed(1)} (fondo ${donde})`);
    assert.ok(peor >= 40, `las ${nombre} se pierden sobre rgb(${donde})`);
}

// De cerca el patrón se afina: más chico con el zoom, sin pasar del 45 %, y a zoom
// medio igual que siempre.
assert.equal(escalaDeSuelo(12), 1);
assert.ok(escalaDeSuelo(16) < escalaDeSuelo(15) && escalaDeSuelo(15) < 1);
assert.equal(escalaDeSuelo(20), 0.45);
// Y sigue legible a esa escala: la marca existe, tiene sus dos tonos y cubre poco.
for (const z of [14, 16, 18, 19]) {
    let marcados = 0; const colores = new Set();
    for (let py = 0; py < 160; py++) for (let px = 0; px < 160; px++) {
        const m = marcaDeSuelo(48, 30, px, py, PALETA_NATURAL, escalaDeSuelo(z));
        if (m) { marcados++; colores.add(m.slice(0, 3).join(',')); }
    }
    assert.ok(marcados > 0 && colores.size >= 2, `z${z}: las rayas pierden un tono`);
    assert.ok(marcados / 25600 <= 0.42, `z${z}: cubre demasiado (${(marcados / 256).toFixed(1)} %)`);
}
console.log('suelo_fisico: OK');
