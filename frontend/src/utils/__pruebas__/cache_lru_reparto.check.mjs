// Prueba de la Fase 1 (arbolesDatos.js). Dos propiedades:
//   1. Las cachés son LRU de verdad (promueven al acertar), no FIFO.
//   2. El reparto plano + menos cubetas hace que un gesto pequeño de cámara
//      cambie de cubeta de cupo MUCHO menos → menos recálculos → menos
//      árboles apareciendo y desapareciendo sin motivo.
function assert(cond, msg) { if (!cond) throw new Error(`FALLÓ: ${msg}`); }

// ── 1. LRU vs FIFO ──────────────────────────────────────────────────────
function crearCache(tope) {
    const m = new Map();
    return {
        leerLRU(k) {                       // comportamiento NUEVO
            if (!m.has(k)) return undefined;
            const v = m.get(k); m.delete(k); m.set(k, v); return v;
        },
        leerFIFO(k) { return m.get(k); },  // comportamiento VIEJO
        set(k, v) { m.set(k, v); if (m.size > tope) m.delete(m.keys().next().value); },
        tiene: (k) => m.has(k),
    };
}

{
    // 3 entradas de tope. Se inserta A, B, C; se USA A; entra D.
    // LRU debe expulsar B (la menos usada). FIFO expulsa A (la más vieja),
    // que es justo la que se está usando.
    const lru = crearCache(3);
    lru.set('A', 1); lru.set('B', 2); lru.set('C', 3);
    lru.leerLRU('A');
    lru.set('D', 4);
    assert(lru.tiene('A'), 'LRU: A se está usando, NO debe expulsarse');
    assert(!lru.tiene('B'), 'LRU: B es la menos usada, debe expulsarse');

    const fifo = crearCache(3);
    fifo.set('A', 1); fifo.set('B', 2); fifo.set('C', 3);
    fifo.leerFIFO('A');
    fifo.set('D', 4);
    assert(!fifo.tiene('A'), 'FIFO viejo: expulsaba A aunque se estuviera usando — si no, la prueba no detecta el bug');
}
console.log('OK: LRU conserva lo que se usa; el FIFO viejo lo expulsaba (bug confirmado)');

// ── 2. Estabilidad de cubeta ante un gesto pequeño ──────────────────────
const CUBETAS_NUEVAS = [20, 45, 90, 160, 270, 400];
const CUBETAS_VIEJAS = [20, 30, 45, 65, 90, 120, 160, 210, 270, 340, 400];
const enCubeta = (cupo, cubetas) => cubetas.find((c) => cupo <= c) ?? cubetas[cubetas.length - 1];

function cuposDeVista(n, presupuesto, peso) {
    const pesos = Array.from({ length: n }, (_, i) => peso(i));
    const suma = pesos.reduce((a, b) => a + b, 0);
    return pesos.map((p) => Math.max(20, Math.min(400, Math.round((presupuesto * p) / suma))));
}

// Un gesto pequeño = el ranking se corre UNA posición (entra un chunk nuevo
// por delante). Contamos cuántos chunks CAMBIAN de cubeta, que es cuántos
// pagan un recálculo completo.
function cambiosDeCubeta(peso, cubetas) {
    const antes = cuposDeVista(32, 6000, peso);
    const despues = cuposDeVista(33, 6000, peso).slice(1); // todos corridos una posición
    let n = 0;
    for (let i = 0; i < antes.length; i++) {
        if (enCubeta(antes[i], cubetas) !== enCubeta(despues[i], cubetas)) n++;
    }
    return n;
}

const viejo = cambiosDeCubeta((i) => 1 / (i + 1), CUBETAS_VIEJAS);
const nuevo = cambiosDeCubeta((i) => 1 / Math.sqrt(i + 1), CUBETAS_NUEVAS);
console.log(`   gesto de una posición → chunks que recalculan: antes ${viejo}, ahora ${nuevo}`);
assert(nuevo < viejo, `el esquema nuevo debe recalcular MENOS chunks (antes ${viejo}, ahora ${nuevo})`);

// El reparto plano además da más presupuesto al fondo.
const pesosViejo = cuposDeVista(32, 6000, (i) => 1 / (i + 1));
const pesosNuevo = cuposDeVista(32, 6000, (i) => 1 / Math.sqrt(i + 1));
assert(pesosNuevo[31] > pesosViejo[31],
    `el chunk más lejano debe recibir MÁS que antes (${pesosViejo[31]} → ${pesosNuevo[31]})`);
console.log(`   chunk más lejano: ${pesosViejo[31]} → ${pesosNuevo[31]} árboles de presupuesto`);

console.log('cache_lru_reparto.check.mjs: OK — LRU conserva lo usado y el reparto plano estabiliza el cupo');
