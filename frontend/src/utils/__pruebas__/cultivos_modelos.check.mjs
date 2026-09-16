// Modelos de planta (utils/cultivosModelos.js): normalizados (base 0, alto ≤ 1,
// radio ≤ ~0.55), low-poly, sin NaN, con canal de luz y máscara de punta.
import { modelosDePlanta } from '../cultivosModelos.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const nombres = ['caña', 'mata', 'rastrera'];
modelosDePlanta().forEach((geo, i) => {
    const p = geo.attributes.position.array;
    const c = geo.attributes.aCanal.array;
    const n = geo.attributes.normal.array;
    const tris = p.length / 9;
    assert(tris >= 30 && tris <= 160, `${nombres[i]}: ${tris} triángulos (low-poly)`);
    let yMin = Infinity, yMax = -Infinity, rMax = 0, puntas = 0;
    for (let v = 0; v < p.length; v += 3) {
        assert(Number.isFinite(p[v]) && Number.isFinite(p[v + 1]) && Number.isFinite(p[v + 2]), `${nombres[i]}: sin NaN`);
        yMin = Math.min(yMin, p[v + 1]); yMax = Math.max(yMax, p[v + 1]);
        rMax = Math.max(rMax, Math.hypot(p[v], p[v + 2]));
        assert(Number.isFinite(n[v]), `${nombres[i]}: normales válidas`);
    }
    for (let v = 1; v < c.length; v += 2) if (c[v] > 0.5) puntas++;
    assert(yMin >= -0.05 && yMax <= 1.05, `${nombres[i]}: base en 0 y alto 1 (${yMin.toFixed(2)}..${yMax.toFixed(2)})`);
    assert(rMax <= 0.62, `${nombres[i]}: radio normalizado (${rMax.toFixed(2)})`);
    assert(puntas > 0, `${nombres[i]}: tiene espiga/flor/fruto`);
    console.log(`${nombres[i]}: ${tris} triángulos, alto ${yMax.toFixed(2)}, radio ${rMax.toFixed(2)}`);
});
console.log('cultivos_modelos OK');
import { modelosSimplesDePlanta } from '../cultivosModelos.js';
modelosSimplesDePlanta().forEach((geo, i) => {
    const p = geo.attributes.position.array;
    const tris = p.length / 9;
    let yMax = -Infinity, yMin = Infinity, rMax = 0;
    for (let v = 0; v < p.length; v += 3) { yMax = Math.max(yMax, p[v + 1]); yMin = Math.min(yMin, p[v + 1]); rMax = Math.max(rMax, Math.hypot(p[v], p[v + 2])); }
    assert(tris >= 4 && tris <= 14, `${nombres[i]} simple: ${tris} triángulos`);
    assert(yMin >= -0.01 && yMax <= 1.01 && rMax <= 0.55, `${nombres[i]} simple: misma caja que el detallado`);
});
console.log('modelos simples OK');
