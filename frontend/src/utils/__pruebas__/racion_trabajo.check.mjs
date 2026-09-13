// El techo limitaba CUÁNTOS chunks se consideran, pero no cuántos TRABAJOS
// NUEVOS se lanzan. Con la vista llena de teselas sin calcular, cada
// remuestreo encolaba el techo entero de peticiones — y los remuestreos
// llegan cada 100-500 ms. Del log del usuario:
//
//     visibles=524 techo=32
//     chunk ×55  p50=2.9s máx=5.0s  (ms dosel 92878)   ← 93 s de dosel en 5 s
//     chunk ×39  (tirados por zoom 15, ms tirados 25000)
//
// La cola no drenaba nunca: remuestreos de 9 s, micro-tirones, y el 94% de lo
// visible sin calcular jamás.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

const TECHO = 48;
const MS_POR_CHUNK_FRIO = 250;
const WORKERS = 4;
const EN_VUELO_POR_WORKER = 2;
// Contrapresión: el cupo de trabajo nuevo es el hueco libre del pool.
const cupoNuevos = (enVuelo) => Math.max(0, WORKERS * EN_VUELO_POR_WORKER - enVuelo);
const MAX_NUEVOS = WORKERS * EN_VUELO_POR_WORKER; // cupo con el pool vacío

// Simula N remuestreos seguidos sobre una vista con muchas teselas nuevas.
function simular({ racionar, msEntreRemuestreos = 300 }) {
    const enMemoria = new Set();
    let peticionesTotales = 0;
    let picoCola = 0;
    let cola = 0; // = "en vuelo" desde el punto de vista del pool
    const REMUESTREOS = 20;
    const resueltosPorTanda = Math.round((msEntreRemuestreos / MS_POR_CHUNK_FRIO) * WORKERS);

    for (let r = 0; r < REMUESTREOS; r++) {
        // 524 teselas visibles; el techo considera 48, casi todas sin calcular.
        const considerados = Array.from({ length: TECHO }, (_, i) => `t${(r * 3 + i) % 120}`);
        const cupo = racionar ? cupoNuevos(cola) : Infinity;
        let nuevos = 0;
        for (const c of considerados) {
            if (enMemoria.has(c)) continue;   // gratis, nunca se raciona
            if (nuevos >= cupo) continue;     // espera al siguiente remuestreo
            nuevos += 1;
            peticionesTotales += 1;
            cola += 1;
        }
        picoCola = Math.max(picoCola, cola);
        const drenados = Math.min(cola, resueltosPorTanda);
        cola -= drenados;
        for (let k = 0; k < drenados; k++) enMemoria.add(`t${(r * 3 + k) % 120}`);
    }
    return { peticionesTotales, picoCola, colaFinal: cola };
}

const sinRacion = simular({ racionar: false });
const conRacion = simular({ racionar: true });

assert(sinRacion.colaFinal > 0,
    'sin racionar, la cola debe quedar con trabajo pendiente al final — si no, esta prueba no mide el atasco');
console.log(`OK: confirmado — SIN racionar: ${sinRacion.peticionesTotales} peticiones en 20 remuestreos, pico de cola ${sinRacion.picoCola}, y quedan ${sinRacion.colaFinal} sin resolver (la cola no drena)`);

assert(conRacion.picoCola <= MAX_NUEVOS,
    `con contrapresión el trabajo en vuelo no puede pasar de ${MAX_NUEVOS}, y llegó a ${conRacion.picoCola}`);
console.log(`OK: con contrapresión (hueco libre del pool): el trabajo en vuelo nunca pasa de ${conRacion.picoCola}, frente a ${sinRacion.picoCola} sin ella`);

// Y aguanta aunque los remuestreos lleguen en ráfaga, que es lo que produce un
// gesto de cámara y lo que reventaba la cola.
for (const ms of [100, 200, 300, 500, 1000]) {
    const r = simular({ racionar: true, msEntreRemuestreos: ms });
    assert(r.picoCola <= MAX_NUEVOS,
        `con remuestreos cada ${ms} ms el trabajo en vuelo se disparó a ${r.picoCola}`);
}
console.log(`OK: a 100/200/300/500/1000 ms entre remuestreos el trabajo en vuelo NUNCA pasa de ${MAX_NUEVOS} — la cola no puede reventar a ningún ritmo`);

assert(conRacion.peticionesTotales < sinRacion.peticionesTotales,
    'racionar debe pedir menos en total, no solo repartirlo');
console.log(`OK: ${sinRacion.peticionesTotales} → ${conRacion.peticionesTotales} peticiones (${Math.round((1 - conRacion.peticionesTotales / sinRacion.peticionesTotales) * 100)}% menos trabajo lanzado)`);

// ── Lo que YA está en memoria nunca se raciona ─────────────────────────
// Es la distinción que faltaba: un acierto de caché es gratis y debe pedirse
// siempre; racionarlo dejaría huecos donde sí hay dato.
{
    const enMemoria = new Set(Array.from({ length: 40 }, (_, i) => `c${i}`));
    const considerados = Array.from({ length: 48 }, (_, i) => `c${i}`);
    let nuevos = 0; const pedidos = [];
    for (const c of considerados) {
        if (enMemoria.has(c)) { pedidos.push(c); continue; }
        if (nuevos >= MAX_NUEVOS) continue;
        nuevos += 1; pedidos.push(c);
    }
    assert(pedidos.length === 48,
        `las 40 cacheadas + 8 nuevas deben pedirse todas (48), y se pidieron ${pedidos.length}`);
    assert(nuevos === 8, `solo 8 deben ser trabajo nuevo, y fueron ${nuevos}`);
    for (const c of enMemoria) assert(pedidos.includes(c), `${c} está en memoria: no puede racionarse`);
    console.log('OK: 40 en caché + 8 nuevas = 48 pedidas; lo cacheado nunca se raciona (es gratis)');
}

// ── La vista se llena progresivamente, no de golpe ─────────────────────
{
    const enMemoria = new Set();
    const visibles = Array.from({ length: 48 }, (_, i) => `v${i}`);
    let remuestreos = 0;
    while (enMemoria.size < visibles.length && remuestreos < 50) {
        let nuevos = 0;
        for (const c of visibles) {
            if (enMemoria.has(c)) continue;
            if (nuevos >= MAX_NUEVOS) break;
            nuevos += 1; enMemoria.add(c);
        }
        remuestreos += 1;
    }
    assert(enMemoria.size === visibles.length, 'la vista debe acabar llena');
    assert(remuestreos === Math.ceil(48 / MAX_NUEVOS),
        `deben bastar ${Math.ceil(48 / MAX_NUEVOS)} remuestreos, hicieron falta ${remuestreos}`);
    console.log(`OK: una vista de 48 teselas nuevas se llena en ${remuestreos} remuestreos (~${(remuestreos * 300 / 1000).toFixed(1)} s), sin atragantar el pool en ninguno`);
}

console.log('racion_trabajo.check.mjs: OK — se raciona el trabajo NUEVO, no el número de chunks');

// ── EL PISO: contrapresión sí, parálisis no ────────────────────────────
// La primera versión de esto permitía cupo 0. En el log del usuario:
//
//     zoomChunk=13 ... puntos=0 pedidos=0 nuevos=0   (en vuelo 8)
//
// Cero árboles en toda la pantalla: si el pool iba ocupado cuando el usuario
// entraba a territorio nuevo, esa vista no pedía NADA y se quedaba muerta.
{
    const PISO = 2;
    const cupoConPiso = (enVuelo) => Math.max(PISO, WORKERS * EN_VUELO_POR_WORKER - enVuelo);

    assert(cupoNuevos(WORKERS * EN_VUELO_POR_WORKER) === 0,
        'sin piso, un pool lleno da cupo 0 — si no, esta prueba no mide el bug');
    console.log('OK: confirmado — sin piso, con el pool lleno el cupo es 0: una vista nueva se queda sin un solo árbol');

    for (const enVuelo of [0, 4, 8, 20, 100]) {
        assert(cupoConPiso(enVuelo) >= PISO,
            `con ${enVuelo} en vuelo el cupo debe seguir siendo al menos ${PISO}, y dio ${cupoConPiso(enVuelo)}`);
    }
    console.log(`OK: con piso, incluso con 100 trabajos en vuelo el cupo nunca baja de ${PISO} — ninguna vista se queda muerta`);

    // Y el piso no puede reventar la cola: 2 por remuestreo a 300 ms son ~7/s
    // contra los ~16/s que drena un pool de 4.
    const entranPorSegundo = PISO * (1000 / 300);
    const drenanPorSegundo = (1000 / MS_POR_CHUNK_FRIO) * WORKERS;
    assert(entranPorSegundo < drenanPorSegundo,
        `el piso entra a ${entranPorSegundo.toFixed(1)}/s y solo se drenan ${drenanPorSegundo.toFixed(1)}/s: la cola crecería`);
    console.log(`OK: el piso entra a ${entranPorSegundo.toFixed(1)}/s contra ${drenanPorSegundo.toFixed(1)}/s de drenaje — no puede acumularse`);

    // Comprobación completa: una vista nueva con el pool saturado SÍ avanza.
    let enVuelo = WORKERS * EN_VUELO_POR_WORKER;
    let resueltos = 0;
    for (let r = 0; r < 20; r++) {
        const nuevos = Math.min(cupoConPiso(enVuelo), 48 - resueltos);
        enVuelo += nuevos;
        const drenados = Math.min(enVuelo, Math.round((300 / MS_POR_CHUNK_FRIO) * WORKERS));
        enVuelo -= drenados;
        resueltos = Math.min(48, resueltos + nuevos);
    }
    assert(resueltos === 48,
        `una vista de 48 teselas debe acabar resuelta aunque arranque con el pool lleno, y llegó a ${resueltos}`);
    console.log('OK: una vista nueva que arranca con el pool saturado igualmente se llena entera');
}
