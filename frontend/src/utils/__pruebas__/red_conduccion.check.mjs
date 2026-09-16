// Red de conducción (utils/redConduccion.js): la versión optimizada (un
// Dijkstra por paso de Prim, montículo) da EXACTAMENTE la misma red que el
// algoritmo de referencia, y en una parcela grande con el pozo lejos tarda
// milisegundos, no decenas de segundos.
import { redDeConduccion, Monticulo } from '../redConduccion.js';
import { redDeConduccion as referencia } from './redConduccion.referencia.mjs';
import { celdasMecate } from '../rejillaMecates.js';
import { metrosPorGradoLat, metrosPorGradoLng } from '../mecates.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const LNG = -89.65, LAT = 21.05;
const ll = (x, y) => [LNG + x / metrosPorGradoLng(LAT), LAT + y / metrosPorGradoLat(LAT)];

// Montículo: orden por prioridad y, a igualdad, por orden de entrada.
{
    const h = new Monticulo();
    [[3, 'a'], [1, 'b'], [2, 'c'], [1, 'd'], [0, 'e'], [2, 'f']].forEach(([p, v]) => h.push(p, v));
    const out = [];
    while (h.size) out.push(h.pop()[2]);
    assert(out.join('') === 'ebdcfa', `montículo estable (${out.join('')})`);
}

const casos = [
    { lado: 80, pozo: [-30, 10], siembra: () => true },
    { lado: 160, pozo: [-40, -40], siembra: (i) => i % 5 !== 2 },
    { lado: 240, pozo: [-300, 120], siembra: (i) => i % 7 < 3 },
    { lado: 120, pozo: [60, 60], siembra: (i) => i % 3 === 0 }, // pozo dentro
];
for (const { lado, pozo, siembra } of casos) {
    const anillo = [ll(0, 0), ll(lado, 0), ll(lado, lado), ll(0, lado)];
    const celdas = celdasMecate(anillo, anillo[0], 0);
    const sembradas = new Set(celdas.filter((c, i) => siembra(i)).map((c) => c.clave));
    const dentro = pozo[0] > 0 && pozo[1] > 0;
    const args = { celdas, sembradas, pozo: ll(...pozo), entrada: dentro ? null : ll(Math.max(0, pozo[0]), Math.max(0, pozo[1])) };
    const a = referencia(args);
    const b = redDeConduccion(args);
    assert(JSON.stringify(a) === JSON.stringify(b),
        `misma red que la referencia (${celdas.length} mecates, ${sembradas.size} sembrados): ${a?.longitudM} m/${a?.tramos.length} tramos vs ${b?.longitudM} m/${b?.tramos.length}`);
}
// Grande y lejos: el caso reportado ("se queda atorado al repartir tuberías").
{
    const anillo = [ll(0, 0), ll(400, 0), ll(400, 400), ll(0, 400)];
    const celdas = celdasMecate(anillo, anillo[0], 0);
    const sembradas = new Set(celdas.filter((c, i) => i % 7 < 3).map((c) => c.clave));
    const t0 = performance.now();
    const r = redDeConduccion({ celdas, sembradas, pozo: ll(-600, -600), entrada: ll(0, 0) });
    const ms = performance.now() - t0;
    assert(r && r.bloques > 0 && ms < 3000, `400 mecates con el pozo a 850 m en ${ms.toFixed(0)} ms (antes ~30 s)`);
    console.log(`red grande: ${ms.toFixed(0)} ms, ${r.longitudM} m`);
}
console.log('red_conduccion OK');
