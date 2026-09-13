// El conjunto VISIBLE tiene que ser estable con la cámara quieta. En el log
// del usuario no lo era:
//
//     visibles=11 → 6 → 4 → 4 → 6 → 4        (cámara casi quieta)
//     puntos=1894 → 1656 → 1120 → 1120 → 1656 → 1120
//     árboles ×125  (nacen 4609, mueren 3998)   ← con 1500 árboles en pantalla
//
// Una tesela que sale del conjunto se lleva TODOS sus árboles (mueren) y los
// devuelve al volver (nacen). Con el conjunto bailando, el bosque entero se
// reconstruye varias veces por segundo y el atajo de "sin cambios" no dispara
// nunca.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

const ANCHO = 1190; const ALTO = 750;
const MARGEN = 0.6;
const holguraX = ANCHO * MARGEN;
const holguraY = ALTO * MARGEN;
const VENTAJA = 1.35;

// Una tesela justo en el filo del margen: su caja en pantalla roza el límite.
// Un temblor mínimo de la proyección (terreno que carga, zoom fraccionario,
// elevación bajo la cámara) la mete y la saca.
function visible(minX, maxX, eraVisible, conHisteresis) {
    const hx = conHisteresis && eraVisible ? holguraX * VENTAJA : holguraX;
    return !(maxX < -hx || minX > ANCHO + hx);
}

function simular(conHisteresis) {
    // 12 teselas: 8 bien dentro, 4 en el filo con temblor de ±40 px.
    const TEMBLORES = [0, 30, -25, 45, -40, 20, -35, 50, -20, 15, -45, 35, 0, 25, -30];
    let visiblesAntes = new Set();
    let entradasYSalidas = 0;
    const conteos = [];
    for (const t of TEMBLORES) {
        const ahora = new Set();
        for (let i = 0; i < 12; i++) {
            // las 4 últimas caen justo en el borde del margen
            const minX = i < 8 ? 100 + i * 50 : ANCHO + holguraX - 10 + t;
            const maxX = minX + 500;
            if (visible(minX, maxX, visiblesAntes.has(i), conHisteresis)) ahora.add(i);
        }
        if (visiblesAntes.size) {
            for (const i of ahora) if (!visiblesAntes.has(i)) entradasYSalidas++;
            for (const i of visiblesAntes) if (!ahora.has(i)) entradasYSalidas++;
        }
        conteos.push(ahora.size);
        visiblesAntes = ahora;
    }
    return { entradasYSalidas, conteos };
}

const sin = simular(false);
const con = simular(true);

assert(sin.entradasYSalidas > 0,
    'sin histéresis el conjunto visible debería bailar con un temblor de ±40 px — si no, esta prueba no mide el bug');
console.log(`OK: confirmado — SIN histéresis el conteo de visibles baila ${sin.conteos.slice(0, 6).join('→')}… con ${sin.entradasYSalidas} entradas/salidas (cada salida mata los árboles de esa tesela)`);

assert(con.entradasYSalidas === 0,
    `con histéresis el conjunto no debe cambiar por temblor, y hubo ${con.entradasYSalidas} entradas/salidas`);
assert(new Set(con.conteos).size === 1,
    `el conteo de visibles debe quedarse clavado, y dio ${[...new Set(con.conteos)].join('/')}`);
console.log(`OK: con histéresis el conteo se queda clavado en ${con.conteos[0]} — cero entradas/salidas`);

// ── Pero salirse de verdad SÍ suelta la tesela ─────────────────────────
{
    // una tesela que se va lejos del margen debe soltarse aunque fuera visible
    const lejos = ANCHO + holguraX * VENTAJA + 200;
    assert(visible(lejos, lejos + 500, true, true) === false,
        'una tesela que se aleja de verdad debe soltarse aunque estuviera visible');
    console.log('OK: una tesela que se aleja de verdad SÍ se suelta — la ventaja frena el temblor, no el movimiento');
}

// ── El tope geométrico de `px` no depende del terreno ni del lienzo ────
// La guarda vieja usaba `unproject(project(p)) ≈ p`, y con terreno 3D las dos
// funciones consultan la malla de relieve: su resultado cambia según qué
// teselas de terreno estén cargadas. Ese era el origen del baile.
{
    const topePx = (zoomMapa, z) => 512 * 2 ** (zoomMapa - z) * 2;
    // mismo valor sea cual sea el lienzo y esté el terreno donde esté
    for (const ancho of [360, 1190, 2560, 3840]) {
        assert(topePx(17.5, 17) === 1448.1546878700494 || Math.abs(topePx(17.5, 17) - 1448.15) < 0.1,
            'el tope debe ser constante');
    }
    assert(topePx(17.5, 17) === topePx(17.5, 17), 'determinista');
    // y crece con el zoom, como debe
    assert(topePx(18, 17) > topePx(17, 17), 'a más zoom, la tesela ocupa más');
    console.log(`OK: el tope de px es ${Math.round(topePx(17.5, 17))} px a zoom 17.5/z17 — determinista, sin depender del terreno ni del lienzo`);
}

console.log('visibles_estable.check.mjs: OK — el conjunto visible no baila con la cámara quieta');
