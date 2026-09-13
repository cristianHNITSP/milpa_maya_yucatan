// El agregador de perfLog. Pedido literal: "trata de empaquetar mejor los
// logs, la consola no da y tu input no da para subirte demasiados logs, se
// disparan demasiado".
//
// Lo que se comprueba es la propiedad que importa: que N sucesos se conviertan
// en UN renglón sin perder lo que hace falta para diagnosticar (cuántos, el
// caso típico, el peor, y los contadores con nombre).
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

const acumulado = new Map();
function perfEvento(categoria, ms = null, contadores = null) {
    let a = acumulado.get(categoria);
    if (!a) { a = { n: 0, ms: [], contadores: new Map() }; acumulado.set(categoria, a); }
    a.n += 1;
    if (ms != null && a.ms.length < 2000) a.ms.push(ms);
    if (ms != null) a.maxMs = Math.max(a.maxMs ?? 0, ms);
    if (contadores) {
        for (const [k, v] of Object.entries(contadores)) {
            if (v === false || v == null) continue;
            a.contadores.set(k, (a.contadores.get(k) ?? 0) + (v === true ? 1 : v));
        }
    }
}
const mediana = (xs) => (xs.length ? [...xs].sort((p, q) => p - q)[Math.floor(xs.length / 2)] : null);
function volcarResumen() {
    if (acumulado.size === 0) return null;
    const filas = [];
    for (const [cat, a] of acumulado) {
        const partes = [`${cat} ×${a.n}`];
        const med = mediana(a.ms);
        if (med != null) partes.push(`p50=${Math.round(med)} máx=${Math.round(a.maxMs)}`);
        if (a.contadores.size) partes.push(`(${[...a.contadores].map(([k, v]) => `${k} ${v}`).join(', ')})`);
        filas.push(partes.join('  '));
    }
    acumulado.clear();
    return filas.join('\n');
}

// ── Una ráfaga como la del log real del usuario ────────────────────────
// 64 reconstrucciones de la capa en 5 s, 58 de ellas idénticas a la anterior;
// 41 chunks (22 de disco, 15 de worker, 4 tirados por zoom).
const RECONSTRUCCIONES = 64;
for (let i = 0; i < RECONSTRUCCIONES; i++) {
    perfEvento('árboles', 3 + (i % 8), { 'sin cambios': i >= 6, nacen: i < 6 ? 150 : 0, mueren: i < 6 ? 156 : 0 });
}
for (let i = 0; i < 22; i++) perfEvento('chunk', 0, { disco: true });
for (let i = 0; i < 15; i++) perfEvento('chunk', 100 + i * 90, { worker: true });
for (let i = 0; i < 4; i++) perfEvento('chunk', 800, { 'tirados por zoom': true, 'ms tirados': 800 });

const renglonesAntes = RECONSTRUCCIONES + 41; // uno por suceso, como era antes
const bloque = volcarResumen();
const renglonesDespues = bloque.split('\n').length;

assert(renglonesDespues <= 3,
    `el resumen debe caber en unos pocos renglones, y ocupó ${renglonesDespues}`);
console.log(`OK: ${renglonesAntes} renglones → ${renglonesDespues} (${Math.round(renglonesAntes / renglonesDespues)}x menos ruido en 5 s)`);
console.log(bloque.split('\n').map((l) => `      ${l}`).join('\n'));

// ── Y sin perder lo que hace falta para diagnosticar ───────────────────
assert(bloque.includes('árboles ×64'), 'el resumen debe decir cuántas reconstrucciones hubo');
assert(bloque.includes('sin cambios 58'),
    'el resumen debe decir cuántas reconstrucciones NO cambiaron nada — es el síntoma del bucle de remuestreo');
assert(bloque.includes('mueren 936'), 'el resumen debe conservar el total de árboles que mueren en la ventana');
assert(bloque.includes('disco 22') && bloque.includes('worker 15') && bloque.includes('tirados por zoom 4'),
    'el resumen debe separar chunks de disco, de worker y tirados');
console.log('OK: conserva reconstrucciones, cuántas fueron inútiles, muertes totales y el desglose de chunks');

// ── La mediana, no la media ────────────────────────────────────────────
// Un chunk de disco (0 ms) y uno esperando red (1.5 s) en la misma cuenta dan
// una media que no describe a ninguno de los dos.
{
    acumulado.clear();
    for (let i = 0; i < 20; i++) perfEvento('chunk', 0);
    perfEvento('chunk', 1500);
    const a = acumulado.get('chunk');
    const media = a.ms.reduce((x, y) => x + y, 0) / a.ms.length;
    assert(mediana(a.ms) === 0, 'la mediana debe describir el caso típico (disco, 0 ms)');
    assert(media > 50, 'la media estaría distorsionada por el caso raro — por eso no se usa');
    assert(a.maxMs === 1500, 'el máximo debe conservar el peor caso');
    console.log(`OK: 20 chunks a 0ms + 1 a 1500ms → p50=0 máx=1500 (la media habría dicho ${Math.round(media)}ms, que no le pasa a nadie)`);
}

// ── El acumulado se vacía: no puede crecer entre pulsos ────────────────
{
    acumulado.clear();
    perfEvento('x', 1);
    volcarResumen();
    assert(acumulado.size === 0, 'volcar debe vaciar el acumulado');
    assert(volcarResumen() === null, 'sin sucesos no debe imprimirse nada');
    console.log('OK: el acumulado se vacía en cada pulso y un pulso sin sucesos no imprime nada');
}

// ── Tope de muestras: la herramienta que mide fugas no puede fugar ─────
{
    acumulado.clear();
    for (let i = 0; i < 5000; i++) perfEvento('y', i);
    const a = acumulado.get('y');
    assert(a.n === 5000, 'el CONTEO no se topa');
    assert(a.ms.length === 2000, `las MUESTRAS sí se topan, y guardó ${a.ms.length}`);
    assert(a.maxMs === 4999, 'el máximo se sigue actualizando aunque ya no se guarden muestras');
    console.log('OK: 5000 sucesos → 2000 muestras guardadas, conteo y máximo exactos (sin fuga de memoria)');
}

console.log('perf_resumen.check.mjs: OK — los logs caben en un mensaje sin perder el diagnóstico');
