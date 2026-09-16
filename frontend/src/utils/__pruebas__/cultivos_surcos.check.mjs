// Surcos a escala dentro de los mecates (utils/cultivosSurcos.js): distancia
// entre hileras del cultivo, recorte al mecate con cabecera, continuidad entre
// mecates vecinos y respeto al giro de la rejilla.
import { tramosDeSurcos, perfilDeCultivo, TOPE_TRAMOS } from '../cultivosSurcos.js';
import { metrosPorGradoLat, metrosPorGradoLng } from '../mecates.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const LNG = -89.65, LAT = 21.05;
const mLat = metrosPorGradoLat(LAT), mLng = metrosPorGradoLng(LAT);
const ll = (x, y) => [LNG + x / mLng, LAT + y / mLat];
const aLocal = ([lng, lat]) => [(lng - LNG) * mLng, (lat - LAT) * mLat];
const cuadro = (x0, y0, lado = 20) => [ll(x0, y0), ll(x0 + lado, y0), ll(x0 + lado, y0 + lado), ll(x0, y0 + lado)];
const maiz = perfilDeCultivo('Maíz');
const perfilDe = (id) => (id === 1 ? maiz : id === 2 ? perfilDeCultivo('Calabaza') : null);

// Un mecate de maíz: 25 surcos a 0.8 m, dentro del cuadro y con cabecera.
{
    const t = tramosDeSurcos([{ esquinas: cuadro(0, 0), cultivoId: 1, angulo: 0, origen: ll(0, 0) }], perfilDe);
    const ys = [...new Set(t.map((p) => aLocal([p.lng, p.lat])[1].toFixed(2)))];
    assert(ys.length === 25, `25 surcos de maíz en 20 m (${ys.length})`);
    for (const p of t) {
        const [x, y] = aLocal([p.lng, p.lat]);
        assert(x - p.largo / 2 >= 0.29 && x + p.largo / 2 <= 19.71, `cabecera respetada (x=${x.toFixed(2)})`);
        assert(y > 0 && y < 20, 'dentro del mecate');
        assert(p.alto > 1.8 && p.alto < 2.6, `altura de maíz a escala (${p.alto})`);
    }
}
// Sin sembrar: nada.
assert(tramosDeSurcos([{ esquinas: cuadro(0, 0), cultivoId: null, origen: ll(0, 0) }], perfilDe).length === 0, 'sin cultivo no hay surcos');
// Calabaza: 10 surcos a 2 m.
{
    const t = tramosDeSurcos([{ esquinas: cuadro(0, 0), cultivoId: 2, origen: ll(0, 0) }], perfilDe);
    assert(new Set(t.map((p) => aLocal([p.lng, p.lat])[1].toFixed(2))).size === 10, 'calabaza a 2 m entre hileras');
}
// Dos mecates vecinos del mismo cultivo: mismos surcos (fase anclada al origen).
{
    const o = ll(0, 0);
    const a = tramosDeSurcos([{ esquinas: cuadro(0, 0), cultivoId: 1, origen: o }], perfilDe);
    const b = tramosDeSurcos([{ esquinas: cuadro(20, 0), cultivoId: 1, origen: o }], perfilDe);
    const filas = (t) => [...new Set(t.map((p) => aLocal([p.lng, p.lat])[1].toFixed(3)))].sort().join();
    assert(filas(a) === filas(b), 'los surcos continúan de un mecate al vecino');
}
// Rejilla girada 30°: los tramos van girados y caen dentro del cuadro girado.
{
    const ang = Math.PI / 6, c = Math.cos(ang), s = Math.sin(ang);
    const rot = (x, y) => ll(x * c - y * s, x * s + y * c);
    const esquinas = [rot(0, 0), rot(20, 0), rot(20, 20), rot(0, 20)];
    const t = tramosDeSurcos([{ esquinas, cultivoId: 1, angulo: ang, origen: ll(0, 0) }], perfilDe);
    assert(t.length > 300 && t.every((p) => p.angulo === ang), 'girados con la rejilla');
    for (const p of t) {
        const [x, y] = aLocal([p.lng, p.lat]);
        const xr = x * c + y * s, yr = -x * s + y * c;
        assert(xr > 0 && xr < 20 && yr > 0 && yr < 20, 'dentro del mecate girado');
    }
}
// Separación del catálogo manda; valores absurdos no.
assert(perfilDeCultivo('Maíz', 1.2).surco === 1.2 && perfilDeCultivo('Maíz', 0).surco === 0.8, 'separación del catálogo');
// Tope: una parcela enorme se queda bajo el tope alargando tramos.
{
    const celdas = [];
    for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) celdas.push({ esquinas: cuadro(i * 20, j * 20), cultivoId: 1, origen: ll(0, 0) });
    const t = tramosDeSurcos(celdas, perfilDe);
    assert(t.length <= TOPE_TRAMOS && t.length > TOPE_TRAMOS / 3, `tope de tramos (${t.length})`);
}
console.log('cultivos_surcos OK');
import { hexARgb } from '../cultivosSurcos.js';
assert(JSON.stringify(hexARgb('#ff8000')) === JSON.stringify([1, 128 / 255, 0]) && hexARgb(null) === null && hexARgb('#abc') === null, 'hexARgb');

// ── Plantas individuales (modelo de cerca) ────────────────────────────────
import { plantasDeSurcos, TOPE_PLANTAS } from '../cultivosSurcos.js';
{
    const celda = { esquinas: cuadro(0, 0), cultivoId: 1, angulo: 0, origen: ll(0, 0) };
    const plantas = plantasDeSurcos([celda], perfilDe);
    const tramos = tramosDeSurcos([celda], perfilDe);
    const filasP = new Set(plantas.map((p) => aLocal([p.lng, p.lat])[1].toFixed(0)));
    // 25 surcos × ~55 matas a 0.35 m en 19.4 m útiles.
    assert(plantas.length > 1250 && plantas.length < 1450, `maíz: matas por mecate a su separación real (${plantas.length})`);
    assert(filasP.size >= 20, `plantas en los mismos surcos que los tramos (${filasP.size} filas)`);
    for (const p of plantas) {
        const [x, y] = aLocal([p.lng, p.lat]);
        assert(x > 0.2 && x < 19.8 && y > 0 && y < 20, `planta dentro del mecate (${x.toFixed(2)}, ${y.toFixed(2)})`);
        assert(p.alto > 1.7 && p.alto < 2.7 && Number.isFinite(p.giro) && p.forma === 0, 'maíz a escala, con giro');
    }
    // Estables: mismas plantas en cada llamada (sin azar de reloj).
    assert(JSON.stringify(plantasDeSurcos([celda], perfilDe).slice(0, 5)) === JSON.stringify(plantas.slice(0, 5)), 'plantas deterministas');
    assert(tramos.length < plantas.length, 'hay más plantas que tramos');
    // Calabaza a 1.2 m: pocas y grandes.
    const cal = plantasDeSurcos([{ ...celda, cultivoId: 2 }], perfilDe);
    assert(cal.length > 120 && cal.length < 200 && cal.every((p) => p.forma === 2), `calabaza (${cal.length})`);
    // Por encima del tope: [] (la capa se queda con los tramos).
    assert(plantasDeSurcos([celda], perfilDe, 100).length === 0 && TOPE_PLANTAS >= 10000, 'tope de plantas');
}
console.log('plantas OK');
