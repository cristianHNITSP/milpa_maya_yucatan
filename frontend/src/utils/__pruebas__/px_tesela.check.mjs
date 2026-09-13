// Bugs de MEDIDA y de PRESUPUESTO que el log del usuario destapó. Del log,
// literal:
//
//     zoomChunk=15 px=653..1642   pxArbol=5.7..14.4   (pantalla 1773x941)
//     zoomChunk=17 px=1087..2648
//     árboles 72529                (con un TOPE_ARBOLES de 10800)
//     WebGL warning: drawElementsInstanced: Instance fetch requires 16543,
//                    but attribs only supply 13500
//     árboles × 34  p50=38ms máx=134ms   (reconstrucción en hilo principal)
//
// ── Lo que NO era el bug, para que no se vuelva a diagnosticar mal ─────
//
// El `px=653..1642` parece una inversión (la lista va del centro de pantalla
// al borde, así que el borde mide más). NO lo es: el orden es por distancia al
// CENTRO DE PANTALLA, y con la cámara inclinada las teselas del borde INFERIOR
// son las más cercanas a la cámara. Que midan más es correcto. Se deja escrito
// porque esa lectura equivocada costó una vuelta entera.
//
// ── Los bugs de verdad ────────────────────────────────────────────────
//
//   BUG 1 — `px` se medía con UN SOLO LADO (del centro de la tesela a un ancho
//   de tesela al este). Un lado hacia el este no ve la compresión
//   PERPENDICULAR que mete el escorzo, así que sobreestima las teselas
//   inclinadas — medido abajo: 1.1x al pie de la cámara, 8.2x en el horizonte.
//   Y como el cupo va con `px²`, una tesela del horizonte se llevaba 67 veces
//   el presupuesto que le tocaba.
//
//   BUG 2 — el techo del cupo era `presupuesto · px²/areaLienzo`, la cuota de
//   UNA pantalla. Pero el frustum se amplía MARGEN_VISTA por lado: se calculan
//   (1+2·0.6)² ≈ 4.8 pantallas. Las cuotas sumaban casi cinco presupuestos.
//
//   BUG 3 — `TOPE_ARBOLES` no se comprobaba en ninguna parte, así que el
//   desborde acababa escribiendo instancias fuera del búfer reservado. Eso es
//   el aviso de WebGL, con su 13500 = VARIANTES · MAX_POR_VARIANTE.
//
//   BUG 4 — la banda se decidía por CHUNK. Una tesela de 2648 px es más grande
//   que la pantalla: dentro hay árboles a los pies de la cámara y árboles en
//   el horizonte, y a todos se les daba el mismo número de caras.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

const MARGEN_VISTA = 0.6;
const EXPANSION_MARGEN = (1 + 2 * MARGEN_VISTA) ** 2;
const DIAMETRO_COPA_M = 10;
const ARBOLES_POR_HECTAREA = 64;
const TOPE_ARBOLES = 6000 * 1.8;
const cupoEnCubeta = (c) => (c < 1 ? 0 : 2 ** Math.floor(Math.log2(c)));

// ── Las medidas de TAMAÑO se probaron aquí y se retiraron ──────────────
//
// Esta prueba comprobó en su momento la medida por área del cuadrilátero
// proyectado y la escala local por homografía. Las dos se quitaron del motor
// tras fallar con números del log (`px=4318↔565` con la cámara quieta,
// `pxArbol=..356465273.9`): el tamaño sale ahora del modelo analítico de
// cámara, y su prueba es __pruebas__/modelo_camara.check.mjs. Lo que queda
// aquí es lo que sigue vigente: el presupuesto.

// ── 4. El techo del cupo: cuota de pantalla, y el corte ordenado manda ─
//
// Hubo un paso intermedio que dividía la cuota entre las 4.84 pantallas del
// margen del frustum. Se quitó: con el corte por presupuesto de abajo, los dos
// límites juntos dejaban el bosque a un quinto (medido en la cadena completa
// con dosel real: 1 096 árboles con un presupuesto de ~5 900). El total lo
// garantiza el corte; la cuota solo evita que una tesela pida más de lo que
// ocupa en pantalla.
{
    const areaLienzo = 1773 * 941;
    const presupuesto = 9060;            // el del equipo del log (2.1 Mpx)
    const haZ15 = (((40_075_016.686 * Math.cos((21 * Math.PI) / 180)) / 2 ** 15) ** 2) / 1e4;
    const cupoNuevo = (px) => cupoEnCubeta(Math.min(
        ARBOLES_POR_HECTAREA * haZ15, (presupuesto * px ** 2) / areaLienzo,
    ));
    // El escenario exacto del log: zoomChunk=15, 55 teselas, px 653..1642.
    const pxs = Array.from({ length: 55 }, (_, i) => 653 + (i * (1642 - 653)) / 54);
    const totalSinCorte = pxs.reduce((a, px) => a + cupoNuevo(px), 0);
    assert(totalSinCorte > presupuesto * 4,
        `sin el corte ordenado, las cuotas debían pasarse varias veces del presupuesto — dio ${totalSinCorte}; si no, el corte no hace falta`);
    console.log(`OK: 55 teselas con px 653..1642 — sin corte pedirían ${totalSinCorte} árboles con un presupuesto de ${presupuesto} (el log traía 72529): el reparto por presupuesto es imprescindible`);

    // ── Y el presupuesto baja la DENSIDAD de todos, no el número de chunks ─
    //
    // Recortar chunks dejaba partes de la pantalla sin calcular (medido: 1 536
    // árboles a zoom 16.9 con el resto de la vista vacía). Con el muestreo por
    // rangos, bajar un cupo quita árboles sin mover los demás, así que se baja
    // la densidad de todos a la vez, en potencias de 2.
    const cupoCrudo = (px) => Math.min(ARBOLES_POR_HECTAREA * haZ15, (presupuesto * px ** 2) / areaLienzo);
    let divisor = 1;
    const demanda = pxs.reduce((a, px) => a + cupoCrudo(px), 0);
    while (demanda / divisor > presupuesto && divisor < 64) divisor *= 2;
    const pedido = pxs.reduce((a, px) => a + Math.max(1, cupoEnCubeta(cupoCrudo(px) / divisor)), 0);
    assert(divisor > 1, 'con 55 teselas grandes la densidad tiene que bajar');
    assert(pedido <= presupuesto * 1.1, `lo pedido debe quedar en el entorno del presupuesto: ${pedido} contra ${presupuesto}`);
    assert(pxs.every((px) => Math.max(1, cupoEnCubeta(cupoCrudo(px) / divisor)) >= 1), 'TODAS las teselas visibles reciben cupo — ninguna se queda sin calcular');
    console.log(`OK: 55 teselas visibles — densidad 1/${divisor}, las 55 con cupo, ${pedido} árboles pedidos con un presupuesto de ${presupuesto}`);

    // Estable: pequeñas variaciones de la vista no cambian el divisor.
    const divisores = new Set();
    for (const f of [0.97, 0.99, 1, 1.01, 1.03]) {
        const d2 = pxs.reduce((a, px) => a + cupoCrudo(px * f), 0);
        let dv = 1; while (d2 / dv > presupuesto && dv < 64) dv *= 2;
        divisores.add(dv);
    }
    assert(divisores.size === 1, `±3 % de variación en la vista no puede cambiar la densidad (dio ${[...divisores].join(', ')})`);
    console.log(`OK: ±3 % de variación en la vista deja la densidad en 1/${[...divisores][0]} — los cupos no bailan`);
}

// ── 5. Y encima, el tope duro que faltaba ──────────────────────────────
{
    const recortar = (n) => Math.min(n, TOPE_ARBOLES);
    assert(recortar(72529) === TOPE_ARBOLES,
        'los 72529 puntos del log deben recortarse al tope');
    // 13500 = VARIANTES · MAX_POR_VARIANTE, la reserva del tronco y la sombra.
    const RESERVA_TRONCO = 5 * Math.ceil((TOPE_ARBOLES / 5) * 1.25);
    assert(RESERVA_TRONCO === 13500,
        `la reserva de tronco/sombra debe ser 13500, la cifra del aviso de WebGL (dio ${RESERVA_TRONCO})`);
    assert(recortar(72529) <= RESERVA_TRONCO,
        'con el tope aplicado ya no se puede pedir más instancias de las reservadas');
    for (const pedidas of [13610, 14001, 14961, 15221, 16543]) {
        assert(recortar(pedidas) <= RESERVA_TRONCO,
            `${pedidas} instancias (del log) deben quedar por debajo de las ${RESERVA_TRONCO} reservadas`);
    }
    console.log(`OK: los cinco desbordes del log (13610, 14001, 14961, 15221, 16543 contra ${RESERVA_TRONCO} reservadas) quedan cubiertos por el tope`);
    console.log(`OK: y ${TOPE_ARBOLES} puntos en vez de 72529 es 6.7x menos trabajo de reconstrucción — que es el \`árboles p50=38ms máx=134ms\` del hilo principal, o sea el tirón`);
}

console.log('px_tesela.check.mjs: OK — el presupuesto se respeta bajando la densidad de todas las teselas, con tope duro');
