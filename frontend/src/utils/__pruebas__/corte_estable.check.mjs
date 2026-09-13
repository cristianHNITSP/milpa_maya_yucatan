// Prueba de mesa de la última causa de las "capas moribundas": el corte del
// techo (`slice(0, techo)`) se hacía por ranking puro. En el log del usuario
// `visibles=92 techo=32`: de 92 teselas que pasan el frustum solo caben 32, y
// las que están en los puestos 31/32/33 entran y salen con el temblor más
// pequeño de cámara. Al salir NO se dibujan, así que TODOS sus árboles mueren;
// al volver, TODOS nacen. Con cupos de 45-90 eso son los
// `creciendo=1736 muriendo=778` con la cámara casi quieta.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

const TECHO = 32;
const VISIBLES = 92;
const VENTAJA = 0.7;

// 92 teselas; su distancia al centro de pantalla crece con el índice. El
// temblor de cámara mueve cada distancia un ±3% por cuadro — nada, pero basta
// para reordenar a los que están empatados cerca del corte.
const base = Array.from({ length: VISIBLES }, (_, i) => ({
    clave: `t${i}`,
    d: 100 + i * 10,
}));
// rng determinista para que la prueba no sea escamosa
let semilla = 12345;
const tembloroso = () => {
    semilla = (semilla * 1103515245 + 12345) & 0x7fffffff;
    return (semilla / 0x7fffffff - 0.5) * 0.06; // ±3%
};

function simular(conHisteresis, cuadros) {
    let dentro = new Set();
    let entradasYSalidas = 0;
    for (let k = 0; k < cuadros; k++) {
        const orden = base
            .map((t) => {
                const d = t.d * (1 + tembloroso());
                return { clave: t.clave, dEf: d * (conHisteresis && dentro.has(t.clave) ? VENTAJA : 1) };
            })
            .sort((a, b) => (a.dEf - b.dEf) || (a.clave < b.clave ? -1 : 1));
        const nuevo = new Set(orden.slice(0, TECHO).map((t) => t.clave));
        if (k > 0) {
            for (const c of nuevo) if (!dentro.has(c)) entradasYSalidas++;
            for (const c of dentro) if (!nuevo.has(c)) entradasYSalidas++;
        }
        dentro = nuevo;
    }
    return entradasYSalidas;
}

const CUADROS = 60;
semilla = 12345;
const sinHisteresis = simular(false, CUADROS);
semilla = 12345;
const conHisteresis = simular(true, CUADROS);

assert(sinHisteresis > 0,
    'el corte por ranking puro debería bailar con un temblor de ±3% — si no, esta prueba no mide el bug reportado');
console.log(`OK: confirmado — corte por ranking puro: ${sinHisteresis} entradas/salidas en ${CUADROS} cuadros con la cámara casi quieta (cada salida mata un chunk entero de árboles)`);

assert(conHisteresis === 0,
    `con ventaja de incumbente el corte no debe bailar por temblor, y hubo ${conHisteresis} entradas/salidas`);
console.log(`OK: con ventaja de incumbente (${VENTAJA}): ${conHisteresis} entradas/salidas — el conjunto se queda quieto`);

// ── Pero un movimiento REAL sí debe renovar el conjunto ────────────────
// Si la ventaja congelara la selección, sería peor que el bug: al panear, los
// chunks nuevos nunca entrarían.
{
    let dentro = new Set(base.slice(0, TECHO).map((t) => t.clave));
    // paneo de verdad: el centro se va al otro extremo, las distancias se
    // invierten.
    const orden = base
        .map((t, i) => ({
            clave: t.clave,
            dEf: (100 + (VISIBLES - 1 - i) * 10) * (dentro.has(t.clave) ? VENTAJA : 1),
        }))
        .sort((a, b) => a.dEf - b.dEf);
    const nuevo = new Set(orden.slice(0, TECHO).map((t) => t.clave));
    const renovados = [...nuevo].filter((c) => !dentro.has(c)).length;
    assert(renovados > TECHO / 2,
        `un paneo real debe renovar la mayor parte del conjunto, y solo renovó ${renovados}/${TECHO}`);
    console.log(`OK: un paneo real renueva ${renovados}/${TECHO} chunks — la ventaja frena el temblor, no el movimiento`);
}

console.log('corte_estable.check.mjs: OK — el corte del techo ya no entra y sale por un pixel');
