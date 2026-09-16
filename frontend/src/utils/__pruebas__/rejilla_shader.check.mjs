// Rejilla por shader (utils/rejillaShader.js): la retícula base se reconoce con
// su ángulo, lo que no cae en ella (mecates partidos) queda como segmentos, y
// una rejilla con otra ancla no se dibuja por shader.
import { analizarRejilla, conversorRejilla } from '../rejillaShader.js';
import { segmentosRejilla } from '../rejillaMecates.js';
import { metrosPorGradoLat, metrosPorGradoLng } from '../mecates.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const LNG = -89.65, LAT = 21.05;
const mLat = metrosPorGradoLat(LAT), mLng = metrosPorGradoLng(LAT);
const ll = (x, y) => [LNG + x / mLng, LAT + y / mLat];

for (const ang of [0, 0.35, 1.2]) {
    const c = Math.cos(ang), s = Math.sin(ang);
    const rot = (x, y) => ll(x * c - y * s, x * s + y * c);
    const vertices = [rot(0, 0), rot(83, 3), rot(80, 67), rot(-4, 61)];
    const base = segmentosRejilla(vertices, vertices[0], ang);
    assert(base.length > 4, 'hay rejilla');
    const r = analizarRejilla(vertices, base, 0);
    const d = Math.abs(((r.angulo - ang) % (Math.PI / 2) + Math.PI / 2) % (Math.PI / 2));
    assert(r.reticula && Math.min(d, Math.PI / 2 - d) < 1e-6, `ángulo ${ang} deducido (${r.angulo})`);
    assert(r.extras.length === 0, `la base entera va por shader (${r.extras.length} sueltos)`);

    // Un mecate partido en 4: sus dos líneas a 10 m quedan como segmentos.
    const partido = [...base, [rot(10, 20), rot(10, 40)], [rot(0, 30), rot(20, 30)]];
    const p = analizarRejilla(vertices, partido, 0);
    assert(p.reticula && p.extras.length === 2, `subdivisiones sueltas (${p.extras.length})`);
    const aR = conversorRejilla(vertices[0], p.angulo);
    assert(p.extras.every((seg) => seg.every((q) => Math.abs(((aR(q)[0] % 20) + 20) % 20) > 0.1 || Math.abs(((aR(q)[1] % 20) + 20) % 20) > 0.1)), 'los sueltos no caen en la retícula');
}
// Otra ancla (desplazada 7 m): no se dibuja por shader.
{
    const vertices = [ll(0, 0), ll(80, 0), ll(80, 60), ll(0, 60)];
    const otra = segmentosRejilla(vertices, ll(7, 7), 0);
    const r = analizarRejilla(vertices, otra, 0);
    assert(!r.reticula && r.extras.length === otra.length, 'ancla distinta → todo como segmentos');
}
// Sin rejilla dada: la calcula el shader con el ángulo recibido.
assert(analizarRejilla([ll(0, 0), ll(1, 0), ll(1, 1)], null, 0.3).reticula, 'sin rejilla → shader');
console.log('rejilla_shader OK');
