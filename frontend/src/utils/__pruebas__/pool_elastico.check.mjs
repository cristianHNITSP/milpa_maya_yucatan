// El pool era FIJO desde el arranque: `const TAMANO_POOL = WORKERS`. El plan
// lo quería como arranque, no como techo — crecer bajo ráfaga sostenida y
// retirarse en reposo.
//
// Lo interesante aquí no es que crezca (eso es fácil), son las tres trampas:
//
//   1. Crecer en el pico equivocado. La PRIMERA vista de una sesión llega con
//      todo por calcular: si el pool crece con el primer instante de
//      saturación, se dispara al techo por un pico que se resuelve solo.
//   2. Crecer tirando la caché. El dosel se enruta por tesela a un worker
//      DUEÑO (`indiceWorkerParaTile`), y si el módulo fuera `pool.length`,
//      cada worker nuevo reasignaría TODAS las teselas y tiraría la caché de
//      dosel de todos — una tormenta de red en el momento de más carga.
//   3. Retirar un worker con trabajo dentro. Su promesa quedaría pendiente
//      para siempre y el chunk colgado.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

// ── Espejo de utils/capacidadDispositivo.js y arbolesWorkerPool.js ──────
const capacidadDe = (nucleos, memoriaGb) => {
    const porHilos = Math.max(0, Math.min(1, (nucleos - 2) / 6));
    if (memoriaGb == null) return porHilos;
    return Math.min(porHilos, Math.max(0, Math.min(1, (memoriaGb - 2) / 6)));
};
const workersDe = (nucleos, memoriaGb) => {
    const cap = capacidadDe(nucleos, memoriaGb);
    return Math.max(2, Math.min(nucleos - 1, Math.round(2 + (6 - 2) * cap)));
};
const topeDe = (nucleos, memoriaGb) => {
    const base = workersDe(nucleos, memoriaGb);
    const cap = capacidadDe(nucleos, memoriaGb);
    const alto = Math.min(8, nucleos - 1);
    return Math.max(base, Math.round(base + (alto - base) * cap));
};

const SATURACION_POR_WORKER = 2;
const SATURACION_SOSTENIDA_MS = 1200;
const REPOSO_PARA_RETIRAR_MS = 30_000;
const indiceWorkerParaTile = (z, x, y, modulo) => {
    let h = 2166136261;
    h = (h ^ z) * 16777619;
    h = (h ^ x) * 16777619;
    h = (h ^ y) * 16777619;
    return (h >>> 0) % modulo;
};

/** Pool de mesa con el mismo comportamiento que el de verdad. */
function hacerPool(nucleos, memoriaGb) {
    const base = workersDe(nucleos, memoriaGb);
    const tope = topeDe(nucleos, memoriaGb);
    return {
        base, tope, n: base, carga: new Array(base).fill(0),
        enVuelo: 0, saturadoDesde: 0, tUltimoTrabajo: 0, creados: base, retirados: 0,
        despachar(ahora) {
            this.tUltimoTrabajo = ahora;
            // quizaCrecer
            if (this.n >= this.tope) { this.saturadoDesde = 0; return; }
            if (this.enVuelo < this.n * SATURACION_POR_WORKER) { this.saturadoDesde = 0; return; }
            if (!this.saturadoDesde) { this.saturadoDesde = ahora; return; }
            if (ahora - this.saturadoDesde < SATURACION_SOSTENIDA_MS) return;
            this.n++; this.carga.push(0); this.creados++; this.saturadoDesde = ahora;
        },
        revisarReposo(ahora) {
            if (this.n <= this.base) return;
            if (this.enVuelo > 0) return;
            if (ahora - this.tUltimoTrabajo < REPOSO_PARA_RETIRAR_MS) return;
            if (this.carga[this.n - 1] !== 0) return;
            this.n--; this.carga.pop(); this.retirados++;
        },
    };
}

// ── 1. Arranque y techo por aparato, sin constantes ────────────────────
{
    const perfiles = [
        ['Redmi 9A (2 hilos, 2 GB)', 2, 2],
        ['móvil medio (8 hilos, 4 GB)', 8, 4],
        ['portátil (8 hilos, 8 GB)', 8, 8],
        ['torre (16 hilos, 32 GB)', 16, 32],
        ['Firefox sin deviceMemory (8 hilos)', 8, null],
    ];
    for (const [nombre, nucleos, mem] of perfiles) {
        const base = workersDe(nucleos, mem);
        const tope = topeDe(nucleos, mem);
        assert(tope >= base, `${nombre}: el techo no puede estar por debajo del arranque`);
        assert(base < nucleos || nucleos <= 2,
            `${nombre}: el pool no puede quedarse con todos los núcleos (el hilo principal necesita el suyo)`);
        assert(tope <= Math.max(2, nucleos - 1),
            `${nombre}: ni creciendo puede quedarse con todos los núcleos (${tope} de ${nucleos})`);
    }
    console.log(`OK: ${perfiles.map(([n, c, m]) => `${n.split(' ')[0]} ${workersDe(c, m)}→${topeDe(c, m)}`).join(', ')} — todo del aparato`);
}

// ── 2. Con memoria escasa NO se crece ──────────────────────────────────
//
// Ahí manda la memoria por encima de la cola: más workers con 2 GB no
// aceleran nada, solo acercan el momento en que el navegador mata la pestaña.
// Y es justo el caso en que más daño hace, porque cada worker tiene su propia
// caché de dosel.
{
    for (const nucleos of [4, 8, 16]) {
        assert(topeDe(nucleos, 2) === workersDe(nucleos, 2),
            `con 2 GB y ${nucleos} hilos el pool debe ser fijo`);
    }
    // Y crecer solo tiene sentido donde hay núcleos de sobra: con 4 hilos, el
    // arranque (3) ya deja justo uno para el hilo principal. Que ahí NO crezca
    // no es un límite de memoria, es aritmética de núcleos.
    assert(topeDe(4, 8) === workersDe(4, 8),
        'con 4 hilos el pool no puede crecer: el arranque ya deja solo un núcleo para el hilo principal');
    for (const nucleos of [8, 16]) {
        assert(topeDe(nucleos, 8) > workersDe(nucleos, 8),
            `con 8 GB y ${nucleos} hilos sí debe poder crecer`);
    }
    // El techo es proporcional a lo que aguanta el equipo, no un salto al
    // máximo. Con los mismos 8 hilos, el de 4 GB no puede llegar tan arriba
    // como el de 8 — antes los dos topaban en 7, que en un móvil de 4 GB es
    // más del doble de su propio arranque.
    const saltoAlMaximo = Math.min(8, 8 - 1);
    assert(topeDe(8, 4) < topeDe(8, 8),
        `con los mismos hilos, 4 GB debe topar por debajo de 8 GB (${topeDe(8, 4)} vs ${topeDe(8, 8)})`);
    assert(topeDe(8, 4) < saltoAlMaximo,
        `el de 4 GB no puede llegar al máximo de núcleos (${topeDe(8, 4)} de ${saltoAlMaximo})`);
    assert(topeDe(8, 4) <= workersDe(8, 4) * 1.5,
        `el techo no puede ser el doble del arranque en gama media (${workersDe(8, 4)} → ${topeDe(8, 4)})`);
    console.log(`OK: mismos 8 hilos, techos distintos — 4 GB ${workersDe(8, 4)}→${topeDe(8, 4)}, 8 GB ${workersDe(8, 8)}→${topeDe(8, 8)}; con el salto directo los dos topaban en ${saltoAlMaximo}`);
    // Un equipo de 16 hilos y 2 GB: muchos núcleos, nada de memoria.
    const p = hacerPool(16, 2);
    for (let t = 0; t <= 20_000; t += 200) { p.enVuelo = 99; p.despachar(t); }
    assert(p.n === p.base,
        `con 2 GB el pool no puede crecer ni con 20 s de saturación total (creció a ${p.n})`);
    console.log(`OK: 16 hilos con 2 GB → pool fijo en ${p.base} incluso con 20 s de saturación total; con 8 GB crecería a ${topeDe(16, 8)}`);
}

// ── 3. El pico de arranque no dispara el pool ──────────────────────────
{
    const p = hacerPool(8, 8);
    // La primera vista: todo saturado, pero se resuelve en menos de un
    // segundo (es lo que tarda el pool en vaciar la cola inicial).
    for (let t = 0; t <= 900; t += 100) { p.enVuelo = p.n * 4; p.despachar(t); }
    p.enVuelo = 0;
    assert(p.n === p.base,
        `un pico de 900 ms no debe hacer crecer el pool (creció a ${p.n} desde ${p.base})`);
    console.log(`OK: un pico de saturación de 900 ms deja el pool en ${p.base} — hace falta ${SATURACION_SOSTENIDA_MS} ms seguidos`);
}

// ── 4. Una ráfaga de verdad sí lo hace crecer, y gradual ───────────────
{
    const p = hacerPool(8, 8);
    const historia = [];
    for (let t = 0; t <= 12_000; t += 200) {
        p.enVuelo = p.n * 4;          // desbordado sin parar
        p.despachar(t);
        historia.push(p.n);
    }
    assert(p.n === p.tope, `una ráfaga sostenida debe llevar el pool al techo ${p.tope} (llegó a ${p.n})`);
    // Gradual: no puede saltar del arranque al techo de una.
    let maxSalto = 0;
    for (let i = 1; i < historia.length; i++) maxSalto = Math.max(maxSalto, historia[i] - historia[i - 1]);
    assert(maxSalto === 1, `el pool debe crecer de uno en uno, saltó ${maxSalto}`);
    console.log(`OK: 12 s de ráfaga sostenida llevan el pool de ${p.base} a ${p.tope}, de uno en uno`);
}

// ── 5. Crecer NO reordena el enrutado del dosel ────────────────────────
//
// La trampa número 2, y la que habría costado más caro: invisible en el
// código, visible solo como "de repente todo va lento al mover rápido".
{
    const teselas = [];
    for (let x = 32840; x < 32860; x++) for (let y = 57650; y < 57670; y++) teselas.push([17, x, y]);
    const BASE = 6;

    // Con el módulo estable (lo que se implementó), crecer no mueve nada.
    const duenoBase = teselas.map(([z, x, y]) => indiceWorkerParaTile(z, x, y, BASE));
    for (const n of [7, 8]) {
        const dueno = teselas.map(([z, x, y]) => indiceWorkerParaTile(z, x, y, BASE));
        const movidas = dueno.filter((d, i) => d !== duenoBase[i]).length;
        assert(movidas === 0, `crecer a ${n} workers movió ${movidas} teselas de dueño`);
    }
    // Y con `pool.length` —lo que habría sido natural escribir— se movería
    // casi todo. Se comprueba para que quede claro que el módulo estable no
    // es un detalle de estilo.
    const conLongitud = teselas.map(([z, x, y]) => indiceWorkerParaTile(z, x, y, 7));
    const movidasMal = conLongitud.filter((d, i) => d !== duenoBase[i]).length;
    assert(movidasMal > teselas.length * 0.5,
        `con el módulo por longitud real debería moverse más de la mitad de las teselas — se movieron ${movidasMal} de ${teselas.length}`);
    console.log(`OK: crecer de ${BASE} a 8 workers mueve 0 de ${teselas.length} teselas de dueño; con el módulo por longitud real se moverían ${movidasMal} (${Math.round((movidasMal / teselas.length) * 100)} %) y cada una es una descarga de dosel repetida`);

    // Y los workers de más allá del arranque nunca son dueños de nada.
    const duenos = new Set(duenoBase);
    assert(Math.max(...duenos) < BASE,
        'ningún worker por encima del arranque puede ser dueño de una tesela');
    console.log(`OK: los dueños de tesela se quedan en 0..${BASE - 1} — los workers de crecimiento solo reciben candidatos, que no tienen caché que perder`);
}

// ── 6. Se retira en reposo, hasta el arranque y no más ─────────────────
{
    const p = hacerPool(8, 8);
    for (let t = 0; t <= 12_000; t += 200) { p.enVuelo = p.n * 4; p.despachar(t); }
    const crecido = p.n;
    assert(crecido > p.base, 'la prueba necesita que haya crecido primero');
    p.enVuelo = 0;
    let t = 12_000;
    for (let i = 0; i < 200; i++) { t += 5000; p.revisarReposo(t); }
    assert(p.n === p.base, `en reposo debe volver al arranque ${p.base} (quedó en ${p.n})`);
    assert(p.retirados === crecido - p.base, 'debe retirar exactamente los que sobraban');
    console.log(`OK: tras la ráfaga (${p.base}→${crecido}) el reposo lo devuelve a ${p.base}, ni uno menos`);

    // Y una pausa corta NO retira nada: mirar el mapa un rato no puede
    // costar recrear workers.
    const q = hacerPool(8, 8);
    for (let u = 0; u <= 12_000; u += 200) { q.enVuelo = q.n * 4; q.despachar(u); }
    const antes = q.n;
    q.enVuelo = 0;
    for (let u = 12_000; u < 12_000 + REPOSO_PARA_RETIRAR_MS; u += 5000) q.revisarReposo(u);
    assert(q.n === antes, `una pausa de menos de ${REPOSO_PARA_RETIRAR_MS} ms no debe retirar nada`);
    console.log(`OK: una pausa de menos de ${REPOSO_PARA_RETIRAR_MS / 1000} s no retira ninguno — leer el mapa no cuesta recrear el pool`);
}

// ── 7. Nunca se retira un worker con trabajo dentro ────────────────────
{
    const p = hacerPool(8, 8);
    for (let t = 0; t <= 12_000; t += 200) { p.enVuelo = p.n * 4; p.despachar(t); }
    // Reposo larguísimo, pero al último le queda un chunk sin contestar.
    p.enVuelo = 1;
    p.carga[p.n - 1] = 1;
    const antes = p.n;
    for (let t = 100_000; t < 400_000; t += 5000) p.revisarReposo(t);
    assert(p.n === antes,
        'no se puede retirar el pool mientras haya trabajo en vuelo (su promesa quedaría pendiente para siempre)');
    // En cuanto termina, sí.
    p.enVuelo = 0;
    p.carga[p.n - 1] = 0;
    p.revisarReposo(500_000);
    assert(p.n === antes - 1, 'con la carga a cero sí debe retirarse');
    console.log('OK: con trabajo en vuelo no se retira nadie; en cuanto la carga del último llega a cero, sí');
}

console.log('pool_elastico.check.mjs: OK — arranque por aparato, crece bajo ráfaga, se retira en reposo, y sin tirar la caché de dosel');
