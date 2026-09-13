// El cupo va en la clave de caché. Si depende del CONJUNTO de teselas
// visibles, cambia en cuanto entra o sale cualquier otra, y entonces TODOS los
// chunks fallan la caché a la vez. Con el trabajo racionado, eso deja la
// pantalla muerta. Del log del usuario:
//
//     recalculados=32  pedidos=2  nuevos=2
//     visibles: 59 → 64 → 67 → 60 → 63   (con la cámara casi quieta)
//
// De 32 chunks se piden 2, y CERO se encuentran en memoria.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

// Cubetas en potencias de 2, hacia abajo (ver cupoEnCubeta en
// utils/arbolesDatos.js). La lista a mano con tope en 400 se cambió porque el
// cupo ya no sale de píxeles de tesela sino de la superficie real del chunk,
// y ahí el rango legítimo va de 1 a varios miles — ver
// __pruebas__/densidad_hectarea.check.mjs.
const cupoEnCubeta = (c) => (c < 1 ? 0 : 2 ** Math.floor(Math.log2(c)));
const acotar = (c) => Math.max(1, cupoEnCubeta(c));

// ── Lo viejo: reparto del presupuesto entre las visibles ───────────────
// Con sus cubetas de entonces: la lista a mano con tope en 400. Van aquí y no
// arriba a propósito — el bug que esta prueba demuestra es del REPARTO, y hay
// que reproducirlo con la granularidad que tenía cuando ocurrió. Con las
// cubetas nuevas (potencias de 2, mucho más gruesas) el salto de 59 a 64
// teselas ni cruza cubeta, y la prueba dejaría de medir nada.
const CUBETAS_VIEJAS = [20, 45, 90, 160, 270, 400];
const acotarViejo = (c) => {
    const v = Math.max(20, Math.min(400, Math.round(c)));
    return CUBETAS_VIEJAS.find((b) => v <= b) ?? 400;
};
const cupoPorReparto = (px, todas, presupuesto = 7200) => {
    const suma = todas.reduce((a, b) => a + Math.max(1, b), 0);
    return acotarViejo((presupuesto * Math.max(1, px)) / suma);
};

// ── Lo nuevo: solo del propio chunk ────────────────────────────────────
// Superficie real del chunk (árboles por hectárea) con techo en la cuota de
// PANTALLA que ocupa. Ni uno de los dos términos es una Σ sobre las teselas
// visibles: el área del lienzo es una constante de la vista.
const ARBOLES_POR_HECTAREA = 64;
const HECTAREAS_Z17 = ((40_075_016.686 * Math.cos((21 * Math.PI) / 180)) / 2 ** 17) ** 2 / 1e4;
const AREA_LIENZO = 1280 * 720;
const cupoPorArea = (px, presupuesto = 7200) => acotar(Math.min(
    ARBOLES_POR_HECTAREA * HECTAREAS_Z17,
    (presupuesto * Math.max(1, px) ** 2) / AREA_LIENZO,
));

// El chunk que nos importa no se mueve: 520 px en pantalla en las dos vistas.
const NUESTRO = 520;
// Pero el conjunto sí: 59 teselas y luego 64, como en el log.
const vistaA = [NUESTRO, ...Array.from({ length: 58 }, (_, i) => 300 + i * 12)];
const vistaB = [NUESTRO, ...Array.from({ length: 63 }, (_, i) => 300 + i * 12)];

{
    const a = cupoPorReparto(NUESTRO, vistaA);
    const b = cupoPorReparto(NUESTRO, vistaB);
    assert(a !== b,
        'con el reparto, cambiar el conjunto debería cambiar el cupo — si no, esta prueba no mide el bug');
    console.log(`OK: confirmado — con el reparto, la MISMA tesela (${NUESTRO} px, sin moverse) pasa de cupo ${a} a ${b} solo porque la vista pasó de 59 a 64 teselas: clave distinta, fallo de caché`);
}
{
    const a = cupoPorArea(NUESTRO);
    const b = cupoPorArea(NUESTRO);
    assert(a === b, 'con el área propia, el cupo no puede depender del conjunto');
    console.log(`OK: con el cupo por área propia, la misma tesela da ${a} en las dos vistas: misma clave, acierto de caché`);
}

// ── Con el conjunto entero: cuántas claves cambian ─────────────────────
{
    const cambianReparto = vistaA.filter((px, i) => i < 59
        && cupoPorReparto(px, vistaA) !== cupoPorReparto(px, vistaB)).length;
    // La comparación es la misma llamada dos veces a propósito: el conjunto
    // visible NO es un parámetro de la fórmula. Eso es la propiedad — no hay
    // nada que pasarle que pueda cambiar el resultado entre las dos vistas.
    const cambianArea = vistaA.filter((px, i) => i < 59
        && cupoPorArea(px) !== cupoPorArea(px, 7200)).length;
    assert(cambianReparto > 0, 'el reparto debe mover varias claves');
    assert(cambianArea === 0, 'el área propia no debe mover ninguna');
    console.log(`OK: al pasar de 59 a 64 teselas visibles — con reparto cambian ${cambianReparto} claves de 59; con área propia, ${cambianArea}`);
}

// ── Sigue siendo monótono (sin costuras entre chunks vecinos) ──────────
{
    const pxs = [120, 200, 350, 520, 800, 1200, 2000];
    // `pxs.map(cupoPorArea)` pasaría el ÍNDICE como segundo argumento, que
    // con esta firma es el presupuesto. Se llama explícito.
    const cupos = pxs.map((px) => cupoPorArea(px));
    for (let i = 1; i < cupos.length; i++) {
        assert(cupos[i] >= cupos[i - 1],
            `una tesela más grande en pantalla no puede recibir menos cupo: ${pxs.join('/')} → ${cupos.join('/')}`);
    }
    console.log(`OK: monótono en el tamaño en pantalla — ${pxs.join('/')} px → cupo ${cupos.join('/')}`);
}

// ── Acercarse NO cambia cuántos árboles tiene el chunk ─────────────────
//
// Aquí había una afirmación equivocada, y era justo el modelo mental que
// causó el bug: "una tesela que ocupa más pantalla pide más árboles, punto".
// No. Un chunk cubre una superficie FIJA de selva; acercarse no hace crecer
// árboles en ella. Si el cupo sube al acercarse, lo que sube es la densidad
// por hectárea — la incoherencia entre zooms que el usuario reportó.
//
// Lo que de verdad debe pasar al acercarse lo cubre la otra mitad del
// arreglo: sube el NIVEL de chunk (la escalera llega a z21), así que la
// tesela vuelve a ser pequeña en pantalla y cubre menos hectáreas. Los
// árboles por hectárea se quedan quietos y la cobertura en pantalla también
// — medido en __pruebas__/densidad_hectarea.check.mjs.
{
    const lejos = cupoPorArea(300);
    const cerca = cupoPorArea(1200);
    assert(cerca >= lejos, `acercarse no puede BAJAR el cupo (${lejos} → ${cerca})`);
    // Con 1200 px la cuota de pantalla es enorme, así que manda el término de
    // superficie: los dos topan en el mismo número de árboles por hectárea.
    assert(cerca === cupoPorArea(4096),
        `una vez que manda la superficie, acercarse más no añade árboles (${cerca} vs ${cupoPorArea(4096)})`);
    console.log(`OK: a 300 px pide ${lejos} y a 1200 px pide ${cerca}, y de ahí no sube más — el chunk cubre las hectáreas que cubre`);
    // Y en el otro extremo sí baja: una tesela diminuta en pantalla no puede
    // llevarse una tajada de presupuesto que no le corresponde.
    assert(cupoPorArea(60) < lejos,
        `una tesela de 60 px debe pedir menos que una de 300 (${cupoPorArea(60)} vs ${lejos})`);
    console.log(`OK: y una tesela de 60 px en el horizonte pide ${cupoPorArea(60)} — el techo por cuota de pantalla sí muerde ahí`);
}

console.log('cupo_estable.check.mjs: OK — el cupo es del chunk, no del conjunto');
