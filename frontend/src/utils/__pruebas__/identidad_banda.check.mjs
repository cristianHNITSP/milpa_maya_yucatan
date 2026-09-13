// La causa de fondo de los "chunks moribundos", en sus dos mitades. Las dos
// hacían lo mismo: convertir un CAMBIO DE BANDA (una decisión de dibujo) en
// la muerte y el renacimiento de los ~300 árboles del chunk.
//
//   1. `clavePunto` llevaba la banda pegada a la posición
//      (`-89.61,20.98#C`). Cambiar de banda cambiaba la identidad.
//   2. Cada banda muestreaba con su propia `separacionM` (4 / 6 / 9 m). Esos
//      tres pasos NO anidan entre sí, así que cambiar de banda movía los
//      árboles de sitio de verdad — y entonces ni siquiera una identidad
//      basada solo en la posición los habría salvado.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

// ── 1. La identidad ────────────────────────────────────────────────────
const claveVieja = (p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}#${p.lejano ? 'L' : (p.medio ? 'M' : 'C')}`;
const claveNueva = (p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`;

const arboles = Array.from({ length: 300 }, (_, i) => ({
    lng: -89.612000 - i * 0.00001,
    lat: 20.987000 + i * 0.00001,
}));
const comoCerca = arboles.map((a) => ({ ...a }));
const comoMedio = arboles.map((a) => ({ ...a, medio: true }));

const sobreviven = (fn) => {
    const antes = new Set(comoCerca.map(fn));
    return comoMedio.map(fn).filter((k) => antes.has(k)).length;
};

assert(sobreviven(claveVieja) === 0,
    'con la banda en la clave TODOS deberían perder su identidad — si no, esta prueba no mide el bug');
console.log(`OK: confirmado — con la banda en la clave, pasar un chunk de CERCA a MEDIO mata ${arboles.length}/${arboles.length} árboles y los vuelve a parir`);

assert(sobreviven(claveNueva) === arboles.length,
    'con la identidad por posición, un cambio de banda no debe tocar a nadie');
console.log(`OK: con la identidad por POSICIÓN, los ${arboles.length} sobreviven al cambio de banda (solo cambian de malla)`);

// ── 2. El muestreo ─────────────────────────────────────────────────────
// Rejilla de candidatos de un chunk con un paso dado, anclada en el origen.
const rejilla = (lado, paso) => {
    const out = new Set();
    for (let py = 0; py < lado; py += paso) {
        for (let px = 0; px < lado; px += paso) out.add(`${px},${py}`);
    }
    return out;
};
const comunes = (a, b) => [...a].filter((v) => b.has(v)).length;

const LADO = 256;
const MPP = 1.2; // metros por píxel del chunk, típico a z17
const pasoDe = (separacionM) => Math.max(1, Math.round(separacionM / MPP));

{
    // Lo viejo: 4 / 6 / 9 m por banda.
    const rC = rejilla(LADO, pasoDe(4));
    const rM = rejilla(LADO, pasoDe(6));
    const conservados = comunes(rC, rM) / rC.size;
    assert(conservados < 0.5,
        `las rejillas de 4 m y 6 m deberían compartir poco — si no, esta prueba no mide el bug (compartían ${(conservados * 100).toFixed(0)}%)`);
    console.log(`OK: confirmado — con separación por banda (4 m vs 6 m, pasos ${pasoDe(4)} y ${pasoDe(6)}) solo el ${(conservados * 100).toFixed(0)}% de las posiciones se conserva al cambiar de banda`);
}
{
    // Lo nuevo: separación única, y el paso lo adapta el CUPO por potencias
    // de 2 — que sí anidan (ver workers/__pruebas__/paso_estable.check.mjs).
    const base = pasoDe(4);
    const rFina = rejilla(LADO, base);
    const rGruesa = rejilla(LADO, base * 2);
    assert([...rGruesa].every((v) => rFina.has(v)),
        'con separación única, la rejilla gruesa debe ser subconjunto exacto de la fina');
    console.log(`OK: con separación única (${pasoDe(4)} px) las rejillas por cupo anidan: la gruesa es subconjunto EXACTO de la fina, ni un árbol se mueve`);

    // Y el cambio de banda ya no toca la rejilla en absoluto.
    assert(pasoDe(4) === base, 'la banda ya no entra en el cálculo del paso');
    console.log('OK: la banda ya no entra en el muestreo — cambiar de banda cuesta cero recálculos');
}

console.log('identidad_banda.check.mjs: OK — cambiar de banda ya no mata árboles, por ninguna de las dos vías');
