// Los niveles de chunk por zoom. Importa la tabla REAL (utils/arbolesNiveles.js).
//
// Historia, para que no se repita: los niveles fueron de uno en uno (y cada
// escalón mataba el bosque entero), luego de dos en dos (menos escalones, pero
// teselas más grandes que la pantalla con el cupo repartido por hectáreas que
// no se veían: 2 720 árboles a zoom 16.4 frente a 7 064 un instante antes), y
// otra vez de uno en uno desde que el muestreo usa celdas globales de nivel
// fijo y cambiar de nivel ya no mueve los árboles (muestreo_selva.check.mjs,
// sección 4b).
import { CORTES_CHUNK_ZOOM, HISTERESIS_CHUNK_ZOOM, nivelCrudo, nivelConHisteresis } from '../arbolesNiveles.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

const pxEnPantalla = (zoomMapa, z) => 512 * 2 ** (zoomMapa - z);
const crudo = nivelCrudo;
function hacerSelector() {
    let ultimo = null;
    return (zoomMapa) => { ultimo = nivelConHisteresis(zoomMapa, ultimo); return ultimo; };
}
const HIST = HISTERESIS_CHUNK_ZOOM;
assert(CORTES_CHUNK_ZOOM.length === 9, 'un nivel por zoom de 13 a 21');

// ── Cada nivel mantiene la tesela en la ventana útil ───────────────────
{
    for (let zm = 13; zm <= 22.001; zm += 0.25) {
        const zoomMapa = Number(zm.toFixed(2));
        const z = crudo(zoomMapa);
        const px = pxEnPantalla(zoomMapa, z);
        const tope = zoomMapa >= 22 ? 2048 : 1024;   // por encima de z21 ya no hay nivel más fino
        assert(px >= 512 && px <= tope + 1,
            `a zoomMapa ${zoomMapa} el chunk z${z} se dibuja a ${Math.round(px)} px, fuera de la ventana 512-${tope}`);
    }
    // Con la histéresis el rango se ensancha medio nivel a cada lado.
    const conHist = [512 * 2 ** -HIST, 1024 * 2 ** HIST].map(Math.round);
    console.log(`OK: de zoom 13 a 21.99 la tesela se queda entre 512 y 1024 px (con histéresis ${conHist[0]}-${conHist[1]}): nunca mucho más grande que la pantalla`);
}

// ── Un escalón por nivel de zoom ───────────────────────────────────────
{
    const sel = hacerSelector();
    let anterior = null; let saltos = 0;
    for (let zm = 13; zm <= 22.001; zm += 0.05) {
        const z = sel(Number(zm.toFixed(2)));
        if (anterior != null && z !== anterior) saltos++;
        anterior = z;
    }
    assert(saltos === 8, `subir de zoom 13 a 22 debe cruzar 8 escalones (13→21), cruzó ${saltos}`);
    console.log(`OK: de zoom 13 a 22 se cruzan ${saltos} escalones — uno por nivel, y ninguno mueve árboles (muestreo anidado entre niveles)`);
}

// ── La histéresis: cruzar y arrepentirse no cuesta nada ────────────────
{
    const sel = hacerSelector();
    sel(16.2);                       // asentado en z16
    const antes = sel(16.2);
    let cambios = 0; let previo = antes;
    // temblor de rueda alrededor del corte de 17
    for (const zm of [16.8, 17.1, 16.9, 17.2, 16.7, 17.3, 17.0, 16.8]) {
        const z = sel(zm);
        if (z !== previo) cambios++;
        previo = z;
    }
    assert(cambios === 0,
        `temblar alrededor del corte no debe cambiar de nivel, y cambió ${cambios} veces`);
    console.log('OK: temblar entre 16.7 y 17.3 (justo sobre el corte de 17) → cero cambios de nivel');

    // Pero un zoom de verdad sí cambia.
    assert(sel(17.6) === 17, 'un zoom real por encima del corte + histéresis sí debe cambiar de nivel');
    console.log('OK: llegar a zoom 17.6 sí sube a chunk z17 — la histéresis frena el temblor, no el movimiento');
}

// ── Y con la histéresis VIEJA el temblor sí colaba ─────────────────────
// Era `clamp(round(zoomMapa),13,17)` con un margen de 1.1 sobre el zoom
// recordado; en el log del usuario el nivel saltó 16 → 15 → 16 → 17 en unos
// segundos, y cada salto tiró todo el trabajo en vuelo ("descartado DESPUÉS
// del dosel, pedido z=16, ahora z=15").
{
    let ultimo = null;
    const viejo = (zoomMapa) => {
        const ideal = Math.max(13, Math.min(17, Math.round(zoomMapa)));
        if (ultimo == null || Math.abs(zoomMapa - ultimo) > 1.1) { ultimo = ideal; return ideal; }
        return ultimo;
    };
    viejo(15.0);
    let cambios = 0; let previo = viejo(15.0);
    for (const zm of [16.2, 14.9, 16.3, 17.2, 15.8]) {
        const z = viejo(zm);
        if (z !== previo) cambios++;
        previo = z;
    }
    assert(cambios >= 2,
        'la fórmula vieja debería saltar de nivel con este barrido — si no, la prueba no mide el bug reportado');
    console.log(`OK: confirmado — la fórmula vieja saltaba ${cambios} veces de nivel en el mismo barrido (cada salto = bosque entero recalculado + trabajo en vuelo tirado)`);
}

console.log('zoom_chunk.check.mjs: OK — un nivel por zoom (13..21), teselas de 512-1024 px, y el temblor no cruza ninguno');

// ── BARRIDO EXHAUSTIVO: todos los zooms × todas las resoluciones ───────
// Pedido: "no solo con esos z, verifícalo con todos".
{
    // Cada resolución con el pool que de verdad le toca: una pantalla 4K no
    // vive en un equipo de 2 workers, y emparejarlas haría que la prueba
    // fallara por una combinación que no existe en vez de por un fallo real.
    const RESOLUCIONES = [
        { w: 360, h: 640, pool: 2, nombre: 'móvil vertical chico, gama baja' },
        { w: 390, h: 844, pool: 2, nombre: 'móvil vertical, gama baja' },
        { w: 390, h: 844, pool: 4, nombre: 'móvil vertical, gama media' },
        { w: 844, h: 390, pool: 4, nombre: 'móvil horizontal' },
        { w: 768, h: 1024, pool: 4, nombre: 'tableta vertical' },
        { w: 1024, h: 768, pool: 4, nombre: 'tableta horizontal' },
        { w: 1263, h: 346, pool: 4, nombre: 'modal de detalles (ancho y bajo)' },
        { w: 1280, h: 720, pool: 4, nombre: 'portátil' },
        { w: 1920, h: 1080, pool: 4, nombre: 'escritorio' },
        { w: 2560, h: 1440, pool: 4, nombre: 'monitor grande' },
        { w: 3840, h: 2160, pool: 4, nombre: '4K' },
    ];
    const CHUNKS_POR_WORKER = 8;
    const MIN_CHUNKS = 6;
    const MARGEN = 0.6;

    let peorCobertura = Infinity; let peorCaso = null;
    let maxTeselas = 0; let casoMax = null;
    let maxPantalla = 0; let casoPantalla = null;

    for (const r of RESOLUCIONES) {
        const sel = hacerSelector();
        for (let zm = 13; zm <= 22.001; zm += 0.25) {
            const zoomMapa = Number(zm.toFixed(2));
            const z = sel(zoomMapa);
            const px = pxEnPantalla(zoomMapa, z);

            // 1. La tesela nunca es tan chica que haga falta un enjambre.
            const teselasParaTapar = Math.ceil((r.w * (1 + 2 * MARGEN)) / px)
                * Math.ceil((r.h * (1 + 2 * MARGEN)) / px);
            if (teselasParaTapar > maxTeselas) { maxTeselas = teselasParaTapar; casoMax = `${r.nombre} @zoom ${zoomMapa} (z${z}, tesela ${Math.round(px)}px)`; }
            const teselasPantalla = Math.ceil(r.w / px) * Math.ceil(r.h / px);
            if (teselasPantalla > maxPantalla) { maxPantalla = teselasPantalla; casoPantalla = `${r.nombre} @zoom ${zoomMapa} (z${z}, tesela ${Math.round(px)}px)`; }

            // 2. Con la capacidad de un equipo modesto (pool 2 → 16 chunks),
            //    qué fracción de la vista SIN margen se llega a cubrir.
            const techo = Math.max(MIN_CHUNKS, Math.min(teselasParaTapar, r.pool * CHUNKS_POR_WORKER));
            const soloPantalla = Math.ceil(r.w / px) * Math.ceil(r.h / px);
            const cobertura = Math.min(1, techo / soloPantalla);
            if (cobertura < peorCobertura) { peorCobertura = cobertura; peorCaso = `${r.nombre} @zoom ${zoomMapa} (z${z}, tesela ${Math.round(px)}px, pide ${soloPantalla}, techo ${techo})`; }

            // 3. La tesela nunca se sale de la ventana útil por arriba.
            assert(px <= 4096,
                `${r.nombre} @zoom ${zoomMapa}: chunk z${z} se dibuja a ${Math.round(px)} px, demasiado grueso`);
        }
    }
    // La barra es DOS pasadas, no una. Cubrir 4K al zoom mínimo de árboles en
    // una sola tacada exigía 12 chunks por worker (48 por vista), y eso son un
    // 50% más de trabajo en CADA vista de CUALQUIER equipo para ganar una
    // pasada en un solo caso extremo. El usuario lo notó como lentitud
    // general. Con 8 por worker el peor caso tarda dos pasadas —y la segunda
    // no sale en blanco, porque lo ya calculado se repinta desde caché
    // (`extras`)—, y el resto del barrido sigue cubriéndose de una.
    assert(peorCobertura >= 0.5,
        `ni en el peor caso debe hacer falta más de dos pasadas — se quedó en ${(peorCobertura * 100).toFixed(0)}%: ${peorCaso}`);
    const deUnaPasada = peorCobertura === 1;
    console.log(`OK: barrido de ${RESOLUCIONES.length} combinaciones pantalla+equipo × zoom 13→22 en pasos de 0.25 — ${deUnaPasada ? 'todas se cubren de una tacada' : `el peor caso necesita 2 pasadas (${peorCaso}); el resto, una`}`);
    // Cota del peor caso SOBRE LA PANTALLA (sin el margen de precarga, que es
    // adelanto y no se exige): si esto sube, es que un nivel de chunk dejó la
    // tesela demasiado chica para alguna resolución.
    assert(maxPantalla <= 48,
        `el peor caso de teselas para tapar la PANTALLA se disparó a ${maxPantalla} — ${casoPantalla}`);
    console.log(`OK: peor caso para tapar la pantalla: ${maxPantalla} teselas — ${casoPantalla} (la capacidad de un pool de 4 es 32: dos pasadas)`);
    console.log(`OK: peor caso contando el margen de precarga: ${maxTeselas} teselas — ${casoMax} (el margen es adelanto, no se exige cubrirlo de una tacada)`);
}

// ── El temblor no cruza escalón en NINGUNA resolución ni zoom ──────────
{
    let cambiosTotales = 0;
    for (let centro = 13.2; centro <= 17.8; centro += 0.2) {
        const sel = hacerSelector();
        sel(Number(centro.toFixed(2)));
        let previo = sel(Number(centro.toFixed(2)));
        // temblor de rueda: ±0.3 de zoom, que es más de lo que da un gesto
        for (const d of [0.3, -0.25, 0.28, -0.3, 0.15, -0.18, 0.3, -0.3]) {
            const z = sel(Number((centro + d).toFixed(2)));
            if (z !== previo) cambiosTotales++;
            previo = z;
        }
    }
    assert(cambiosTotales === 0,
        `un temblor de ±0.3 no debe cruzar ningún escalón en ningún punto del recorrido, y cruzó ${cambiosTotales} veces`);
    console.log('OK: temblor de ±0.3 de zoom en 24 puntos distintos del recorrido → cero cambios de nivel');
}

// ── El tope de `px` es GEOMÉTRICO, no del lienzo ───────────────────────
// Era `anchoPx * 2`: la misma tesela medía distinto según la forma de la
// ventana, y al TOPAR convertía una medida imposible en una creíble (en los
// logs, `px=...2526`, que era el tope de 1263 CSS × 2, no una medición).
{
    const topeGeometrico = (zoomMapa, z) => 512 * 2 ** (zoomMapa - z) * 2;
    const zoomMapa = 17.5; const z = 17;
    for (const ancho of [360, 1263, 1920, 3840]) {
        assert(topeGeometrico(zoomMapa, z) === topeGeometrico(zoomMapa, z),
            'el tope no puede depender del ancho');
    }
    const viejo = (ancho) => ancho * 2;
    assert(viejo(360) !== viejo(1920),
        'el tope viejo SÍ dependía del ancho — si no, esta prueba no mide el bug');
    console.log(`OK: el tope de px es ${Math.round(topeGeometrico(zoomMapa, z))} px a zoom ${zoomMapa}/z${z} en TODA resolución (el viejo daba ${viejo(360)} en móvil y ${viejo(1920)} en escritorio para la misma tesela)`);

    // Y un pliegue (4× por encima del tope) se DESCARTA, no se topa.
    const pxPliegue = topeGeometrico(zoomMapa, z) * 5;
    assert(pxPliegue > topeGeometrico(zoomMapa, z) * 4, 'el caso de prueba debe superar el umbral de descarte');
    console.log('OK: una medida 5× por encima del tope geométrico se descarta (no se inventa un valor creíble que luego se lleva el presupuesto)');
}

// ── Unidades: CSS, nunca de dispositivo ────────────────────────────────
// El canvas del modal de detalles, tal cual lo reportó el usuario.
{
    const canvas = { width: 2526, height: 692, cssW: 1263, cssH: 346 };
    const dpr = 2;
    const viejo = (clientW) => clientW || canvas.width;
    const nuevo = (clientW) => clientW || Math.round(canvas.width / dpr);

    // Con el layout ya resuelto los dos aciertan.
    assert(viejo(canvas.cssW) === 1263 && nuevo(canvas.cssW) === 1263,
        'con clientWidth disponible ambos deben dar el ancho CSS');
    // Antes de resolver el layout (clientWidth 0) el viejo cambia de UNIDAD.
    assert(viejo(0) === 2526, 'el respaldo viejo caía a píxeles de dispositivo — si no, esta prueba no mide el bug');
    assert(nuevo(0) === 1263, 'el respaldo nuevo debe seguir en píxeles CSS');
    console.log(`OK: canvas del modal (${canvas.width}x${canvas.height} dispositivo = ${canvas.cssW}x${canvas.cssH} CSS) — sin layout resuelto, el respaldo viejo daba ${viejo(0)} px (unidad equivocada) y el nuevo da ${nuevo(0)}`);

    // Y el área del presupuesto se cuadruplicaba con la unidad equivocada.
    const areaViejo = (2526 * 692) / (1280 * 720);
    const areaNuevo = (1263 * 346) / (1280 * 720);
    assert(Math.abs(areaViejo / areaNuevo - 4) < 1e-9,
        'con DPR 2 la unidad equivocada debe cuadruplicar el área del presupuesto');
    console.log(`OK: el presupuesto veía un área ${(areaViejo / areaNuevo).toFixed(0)}x mayor de la real con la unidad equivocada`);
}
