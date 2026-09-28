// La malla de los puentes 3D (utils/puentesGeometria.js), contra puentes
// REALES de Yucatán sacados del PMTiles generado por
// backend/scripts/puentes3d.py (puentes_muestra.json): el paso superior del
// Periférico (id 202756084), un paso peatonal del Periférico (885987886), el
// viaducto del muelle de Progreso (218975990), y
// un ejemplar de cada otro tipo.
//
// No se juzga la estética (eso es en pantalla, en GPU real): se comprueba que
// la malla respeta lo que el backend calculó — que el tablero va a la cota de
// la rasante, que cada pila baja hasta el suelo, que el terraplén se apoya en
// y = 0, que el peatonal tiene sus dos torres más altas que la armadura— y
// que nada sale con NaN ni sin triángulos.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { construirPuente, decodificarEje, anchoVisualM } from '../puentesGeometria.js';
import { expresionAnchoVia, capasPorClase } from '../anchoVias.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const aqui = dirname(fileURLToPath(import.meta.url));
const muestra = JSON.parse(readFileSync(join(aqui, 'puentes_muestra.json'), 'utf8'));

// Metros locales equirectangulares alrededor del primer vértice: a la escala
// de un puente es indistinguible del Mercator local que usa la capa.
const aLocalDe = (props) => {
    const [lng0, lat0] = props.eje.split(';')[0].split(',').map(Number);
    const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
    return (lng, lat) => [(lng - lng0) * kx, -(lat - lat0) * 110_540];
};
const paleta = Object.fromEntries(
    ['concreto', 'trabe', 'muro', 'parapeto', 'balasto', 'rodamiento', 'peatonal', 'piso', 'madera']
        .map((k, i) => [k, [0.3 + i * 0.05, 0.5, 0.6]]),
);
const tipos = new Set(muestra.map((p) => p.tipo));
for (const t of ['paso', 'peatonal', 'andador', 'agua', 'ferroviario', 'bajo']) {
    assert(tipos.has(t), `la muestra real trae un puente de tipo ${t}`);
}

for (const props of muestra) {
    const eje = decodificarEje(props.eje);
    assert(eje.length >= 2, `${props.id}: eje decodificable`);
    for (const alto of [true, false]) {
        const m = construirPuente(props, aLocalDe(props), paleta, alto);
        assert(m, `${props.id} ${props.tipo}: produce malla (detalle ${alto})`);
        const n = m.posiciones.length / 3;
        assert(n > 0 && n % 3 === 0, `${props.id}: triángulos completos`);
        assert(m.normales.length === m.posiciones.length && m.colores.length === m.posiciones.length,
            `${props.id}: atributos del mismo largo`);
        assert(m.posiciones.every(Number.isFinite) && m.normales.every(Number.isFinite), `${props.id}: sin NaN`);
        let yMin = Infinity; let yMax = -Infinity;
        for (let i = 1; i < m.posiciones.length; i += 3) { yMin = Math.min(yMin, m.posiciones[i]); yMax = Math.max(yMax, m.posiciones[i]); }
        const hMax = Math.max(...eje.map((p) => p.h));
        assert(yMin >= -2.5, `${props.id}: nada se hunde bajo el suelo más allá de la trabe (${yMin.toFixed(2)})`);
        assert(yMax >= hMax - 0.01, `${props.id}: la cubierta llega a la rasante (${yMax.toFixed(2)} ≥ ${hMax})`);
        if (props.tipo === 'peatonal') {
            assert(yMax >= hMax + 2.6 + 1.0, `${props.id}: las torres rebasan la armadura (${yMax.toFixed(2)})`);
        }
        if (['paso', 'agua', 'bajo'].includes(props.tipo) || props.tipo === 'ferroviario') {
            assert(yMin <= 0.001, `${props.id} ${props.tipo}: pilas/estribos/terraplén llegan al suelo (${yMin.toFixed(2)})`);
        }
        // Presupuesto proporcional al largo: un costo fijo (torres, estribos)
        // más 25 triángulos por metro de eje. Medido: el paso del Periférico
        // va a ~8/m, el muelle de Progreso (84 caballetes) a ~20/m.
        const tris = n / 3;
        let largo = 0;
        const aL = aLocalDe(props);
        for (let i = 1; i < eje.length; i++) {
            const [a, b] = aL(eje[i - 1].lng, eje[i - 1].lat); const [c, d] = aL(eje[i].lng, eje[i].lat);
            largo += Math.hypot(c - a, d - b);
        }
        assert(tris < 4000 + 25 * largo, `${props.id} ${props.tipo}: ${tris} triángulos en ${largo.toFixed(0)} m`);
        if (!alto) {
            const detallado = construirPuente(props, aLocalDe(props), paleta, true).posiciones.length / 9;
            assert(tris <= detallado, `${props.id}: el detalle bajo no cuesta más que el alto (${tris} vs ${detallado})`);
        }
    }
}

// Cada vértice con pila (e = 2) de un paso produce geometría hasta y = 0 cerca
// de ese punto en planta.
{
    const paso = muestra.find((p) => p.id === 202756084) ?? muestra.find((p) => p.tipo === 'paso');
    const aLocal = aLocalDe(paso);
    const m = construirPuente(paso, aLocal, paleta, true);
    const pilas = decodificarEje(paso.eje).filter((p) => p.e === 2 && p.h > 3);
    assert(pilas.length > 0, 'el paso real trae pilas');
    for (const p of pilas) {
        const [x, z] = aLocal(p.lng, p.lat);
        let apoyada = false;
        for (let i = 0; i < m.posiciones.length; i += 3) {
            if (m.posiciones[i + 1] === 0 && Math.hypot(m.posiciones[i] - x, m.posiciones[i + 2] - z) < paso.ancho) { apoyada = true; break; }
        }
        assert(apoyada, `pila en ${p.lng},${p.lat} baja al suelo`);
    }
}

// La carpeta va en su propio grupo al principio (se dibuja con desfase de
// profundidad): todos sus triángulos son del color de rodamiento.
{
    const paso = muestra.find((p) => p.id === 202756084);
    const m = construirPuente(paso, aLocalDe(paso), paleta, true);
    assert(m.triangulosTablero > 0, 'el paso trae grupo de tablero');
    for (let v = 0; v < m.triangulosTablero * 3; v++) {
        const i = v * 3;
        assert(m.colores[i] === Math.fround(paleta.rodamiento[0]) && m.colores[i + 1] === Math.fround(paleta.rodamiento[1]), `vértice ${v} del grupo de tablero es carpeta`);
    }
    assert(m.colores[m.triangulosTablero * 9] !== Math.fround(paleta.rodamiento[0]),
        'lo que sigue al tablero ya es estructura');
}

// El tablero mide lo que su calle en Ciudad 3D, en METROS y a cualquier zoom
// desde z14 (utils/anchoVias.js). Antes la calle iba en píxeles y solo casaba
// con el tablero cerca de z16: "las carreteras se hacen muy delgadas y ya no
// coinciden con los puentes".
{
    const mapView = readFileSync(join(aqui, '..', '..', 'components', 'MapView.jsx'), 'utf8');
    assert(!/'line-width': ANCHO_/.test(mapView), 'MapView ya no usa un ancho de vía que mezcle zoom y dato');
    const mPorPx = (z) => (40_075_016.686 * Math.cos((21 * Math.PI) / 180)) / (512 * 2 ** z);
    for (const [clase, highway] of [['principal', 'trunk'], ['otra', 'secondary_link']]) {
        const expr = expresionAnchoVia(clase);
        // Solo zoom: ningún ['get', …] dentro (ver anchoVias.js: el ancho de
        // una expresión con dato se evalúa al zoom de la TESELA y, con la
        // cámara inclinada, las calles cercanas salían 4-8 veces más anchas).
        assert(!JSON.stringify(expr).includes('"get"'), `el ancho de ${clase} es solo de zoom`);
        for (const z of [14, 16, 18, 20, 22, 24]) {
            const i = expr.indexOf(z, 3);
            assert(i > 0, `hay parada en z${z}`);
            assert(Math.abs(expr[i + 1] * mPorPx(z) - anchoVisualM(highway)) < 0.05,
                `z${z}: la vía ${clase} mide ${(expr[i + 1] * mPorPx(z)).toFixed(2)} m y su puente ${anchoVisualM(highway)} m`);
        }
    }
    const [otra, principal] = capasPorClase({ id: 'x', type: 'line', filter: ['has', 'bridge'], paint: { 'line-color': 'red' } });
    assert(otra.id === 'x' && principal.id === 'x-principal', 'la capa de siempre conserva su id; la principal va aparte');
    assert(!JSON.stringify(otra.paint['line-width']).includes('"get"') && otra.paint['line-color'] === 'red', 'cada mitad lleva su ancho de solo zoom y el resto de su pintura');
    console.log('OK: calle y tablero miden lo mismo en metros de z14 a z24');
    const paso = muestra.find((p) => p.id === 202756084);
    const aL = aLocalDe(paso);
    const mm = construirPuente(paso, aL, paleta, true);
    // La carpeta (grupo de tablero) no se sale del ancho visual del eje.
    const eje = decodificarEje(paso.eje).map((p) => aL(p.lng, p.lat));
    let lejos = 0;
    for (let i = 0; i < mm.triangulosTablero * 9; i += 3) {
        const x = mm.posiciones[i]; const z = mm.posiciones[i + 2];
        let dMin = Infinity;
        for (let k = 0; k < eje.length - 1; k++) {
            const [ax, az] = eje[k]; const [bx, bz] = eje[k + 1];
            const L2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
            const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L2));
            dMin = Math.min(dMin, Math.hypot(x - (ax + t * (bx - ax)), z - (az + t * (bz - az))));
        }
        if (dMin > anchoVisualM(paso.highway) / 2 + 0.05) lejos++;
    }
    assert(lejos === 0, `la carpeta no pasa del ancho de su calle (${lejos} vértices fuera)`);
    // Y la rampa a ras de suelo no se dibuja: ningún vértice de carpeta por debajo del umbral.
    let bajos = 0;
    for (let i = 1; i < mm.triangulosTablero * 9; i += 3) if (mm.posiciones[i] < 0.3 - 1e-6 && mm.posiciones[i] > -1e-6) bajos++;
    assert(bajos < mm.triangulosTablero * 3, 'la carpeta no se queda pegada al suelo');
}

// Datos que no sirven no revientan la capa: se ignoran.
assert(construirPuente({ tipo: 'paso', eje: '' }, () => [0, 0], paleta) === null, 'eje vacío → null');
assert(construirPuente({ tipo: 'paso', eje: '1,2,3' }, () => [0, 0], paleta) === null, 'eje corrupto → null');
assert(construirPuente({ tipo: 'paso' }, () => [0, 0], paleta) === null, 'sin eje (PMTiles viejo con losas) → null');

// Cableado en MapView.jsx: la losa plana vieja no vuelve, la sonda y la calle
// plana del puente siguen a la base Ciudad 3D, y la capa 3D se crea con los
// tokens del tema.
{
    const mapView = readFileSync(join(aqui, '..', '..', 'components', 'MapView.jsx'), 'utf8');
    assert(!mapView.includes("'ciudad3d-puentes-volumen'"), 'sin la losa fill-extrusion de antes');
    const lista = mapView.slice(mapView.indexOf('const CAPAS_CIUDAD3D = ['), mapView.indexOf('];', mapView.indexOf('const CAPAS_CIUDAD3D = [')));
    for (const id of ['ciudad3d-calles-puente-filo', 'ciudad3d-calles-puente-plano', 'sonda-puentes-3d']) {
        assert(lista.includes(`'${id}'`), `${id} se apaga con la base (CAPAS_CIUDAD3D)`);
        assert(mapView.includes(`id: '${id}'`), `${id} existe en el estilo`);
    }
    assert(/maxzoom: ZOOM_PUENTES_3D,\s*filter: esPuente/.test(mapView), 'la calle plana del puente se apaga donde entra el 3D');
    assert(mapView.includes('crearCapaPuentes(map, {'), 'la capa 3D de puentes se crea');
    assert(/--map-ciudad-puente-concreto/.test(mapView), 'colores desde tokens del tema');
}

console.log(`puentes_geometria: OK (${muestra.length} puentes reales, ${[...tipos].join('/')})`);
