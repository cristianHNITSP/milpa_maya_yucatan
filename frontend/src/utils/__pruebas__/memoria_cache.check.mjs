// La memoria que "no se liberaba". Reportado: "conforme me muevo y me alejo
// todo sigue mega lento, tengo que forzar Ctrl+Shift+R para que se liberen
// recursos".
//
// No era una fuga: eran topes en ENTRADAS que, sumados, no cabían —
// 300 superficies de dosel × 262 KB × 7 workers ≈ 550 MB, más 600 chunks de
// hasta miles de árboles en el hilo principal. Aquí se prueba el LRU con PESO
// real (utils/lruConPeso.js) y el reparto del presupuesto por aparato.
import { crearPeso, ponerConPeso, quitarConPeso, fijarPeso } from '../lruConPeso.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

// ── 1. Navegar mucho no puede pasar del tope de árboles ────────────────
{
    const mapa = new Map();
    const peso = crearPeso(50_000);
    let maxVisto = 0;
    // 2 000 chunks visitados, cada uno de 100 a 2 000 árboles.
    for (let i = 0; i < 2000; i++) {
        const n = 100 + ((i * 7919) % 1900);
        ponerConPeso(mapa, peso, `c${i}`, new Array(n), n, 600);
        maxVisto = Math.max(maxVisto, peso.total);
        // El total guardado debe coincidir SIEMPRE con la suma real.
        if (i % 97 === 0) {
            let real = 0;
            for (const v of mapa.values()) real += v.length;
            assert(real === peso.total, `el contador de peso (${peso.total}) no coincide con lo retenido (${real})`);
        }
    }
    assert(maxVisto <= 50_000 + 2000, `navegando se retuvieron ${maxVisto} árboles con un tope de 50 000`);
    console.log(`OK: 2 000 chunks visitados (100-2 000 árboles cada uno) — nunca más de ${maxVisto} árboles retenidos con tope 50 000, y el contador coincide siempre con lo retenido`);
    // Con el tope por ENTRADAS de antes (600), lo retenido habría sido:
    const conTopeViejo = Array.from({ length: 600 }, (_, k) => 100 + (((2000 - 600 + k) * 7919) % 1900)).reduce((a, b) => a + b, 0);
    console.log(`OK: con el tope viejo de 600 entradas se habrían retenido ${conTopeViejo} árboles (${((conTopeViejo * 350) / 1048576).toFixed(0)} MB), ${(conTopeViejo / 50_000).toFixed(1)}× el presupuesto`);
}

// ── 2. LRU: lo que se está mirando no se expulsa ───────────────────────
{
    const mapa = new Map();
    const peso = crearPeso(3000);
    ponerConPeso(mapa, peso, 'visible', new Array(1000), 1000);
    for (let i = 0; i < 50; i++) {
        ponerConPeso(mapa, peso, `otro${i}`, new Array(500), 500);
        // El chunk visible se consulta en cada remuestreo: se promueve.
        const v = mapa.get('visible');
        mapa.delete('visible'); mapa.set('visible', v);
    }
    assert(mapa.has('visible'), 'el chunk que se consulta en cada remuestreo no puede expulsarse');
    assert(peso.total <= 3000, `el peso debe cumplir el tope (${peso.total})`);
    console.log(`OK: con 50 chunks nuevos entrando, el que se mira sigue en memoria (${mapa.size} entradas, ${peso.total} árboles)`);
}

// ── 3. Una promesa sin resolver pesa 0, y al resolver se cuenta ────────
{
    const mapa = new Map();
    const peso = crearPeso(1000);
    ponerConPeso(mapa, peso, 'a', 'promesa', 0);
    assert(peso.total === 0, 'una entrada sin resolver no pesa');
    fijarPeso(mapa, peso, 'a', 700);
    assert(peso.total === 700, 'al resolver se cuenta su peso real');
    ponerConPeso(mapa, peso, 'b', 'promesa', 0);
    fijarPeso(mapa, peso, 'b', 600);
    assert(!mapa.has('a') && mapa.has('b') && peso.total === 600, 'al resolver b se pasa del tope y sale a, la menos usada');
    // fijarPeso sobre una clave ya expulsada no hace nada.
    fijarPeso(mapa, peso, 'a', 999);
    assert(peso.total === 600 && !mapa.has('a'), 'resolver una promesa ya expulsada no puede resucitarla ni sumar peso');
    console.log('OK: las promesas pesan al resolver, expulsan a la menos usada, y una expulsada no resucita');
}

// ── 4. Nunca se vacía del todo ─────────────────────────────────────────
{
    const mapa = new Map();
    const peso = crearPeso(100);
    ponerConPeso(mapa, peso, 'enorme', new Array(5000), 5000);
    assert(mapa.has('enorme'), 'un chunk más grande que todo el presupuesto tiene que poder quedarse (si no, no se dibuja)');
    quitarConPeso(mapa, peso, 'enorme');
    assert(peso.total === 0 && mapa.size === 0, 'quitar deja el peso en cero');
    console.log('OK: un chunk mayor que el presupuesto entero se queda (tiene que poder dibujarse), y quitarlo deja el peso en cero');
}

// ── 5. El presupuesto por aparato ──────────────────────────────────────
{
    const perfiles = [['Redmi (2 hilos, 2 GB)', 2, 2], ['portátil (8 hilos, 8 GB)', 8, 8], ['Firefox 8 hilos sin dato', 8, undefined]];
    for (const [nombre, hilos, mem] of perfiles) {
        Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: hilos, deviceMemory: mem }, configurable: true });
        const m = await import(`../capacidadDispositivo.js?${nombre}`);
        const doselMB = (m.TOPE_CACHE_DOSEL * 262144 * m.WORKERS_TOPE) / 1048576;
        const arbolesMB = (m.TOPE_ARBOLES_MEMORIA * m.BYTES_POR_ARBOL) / 1048576;
        assert(doselMB + arbolesMB <= m.PRESUPUESTO_RAM_MB * 1.05 + 16 * 0.25 * m.WORKERS_TOPE,
            `${nombre}: dosel ${doselMB.toFixed(0)} MB + árboles ${arbolesMB.toFixed(0)} MB pasan del presupuesto de ${m.PRESUPUESTO_RAM_MB} MB`);
        console.log(`OK: ${nombre} — presupuesto ${m.PRESUPUESTO_RAM_MB} MB: dosel ${doselMB.toFixed(0)} MB (${m.TOPE_CACHE_DOSEL}/worker × ${m.WORKERS_TOPE}) + árboles ${arbolesMB.toFixed(0)} MB`);
    }
    console.log('OK: con los topes viejos, un portátil retenía ~550 MB solo en dosel (300 × 262 KB × 7 workers)');
}

console.log('memoria_cache.check.mjs: OK — la RAM retenida tiene tope en bytes, repartido entre workers, y no crece navegando');
