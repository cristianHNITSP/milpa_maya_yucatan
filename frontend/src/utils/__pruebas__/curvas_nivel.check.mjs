// Curvas de nivel del tema industrial (utils/temaIndustrial.js): un cono de
// 0 a 40 m da anillos cerrados en cada múltiplo del intervalo, y lo plano
// (el mar) no da ninguno.
import { segmentosCurvas, equidistancia } from '../temaIndustrial.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const n = 65;
const cono = new Float32Array(n * n);
for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
    cono[j * n + i] = Math.max(0, 40 - Math.hypot(i - 32, j - 32) * 1.5);
}
const { menor, maestra } = segmentosCurvas(cono, n, 5);
assert(menor.length > 0 && maestra.length > 0, 'hay curvas menores y maestras');
// Cada segmento cae sobre su nivel: el radio de sus puntos da 40 − r·1.5 ∈ múltiplos de 5.
for (let q = 0; q < menor.length; q += 2) {
    const h = 40 - Math.hypot(menor[q] - 32, menor[q + 1] - 32) * 1.5;
    assert(Math.abs(h / 5 - Math.round(h / 5)) < 0.08, `punto fuera de nivel (${h.toFixed(2)} m)`);
}
const plano = new Float32Array(n * n);
assert(segmentosCurvas(plano, n, 1).menor.length === 0, 'el mar plano no da curvas');
assert(equidistancia(11) > equidistancia(16), 'más cerca, curvas más juntas');
console.log('curvas_nivel OK');
