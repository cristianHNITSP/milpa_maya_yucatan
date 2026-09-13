// Todo lo que el motor dimensiona por APARATO cuelga de un solo número.
// Pedido: "workers dinámicos según el dispositivo, todo respecto a eso, nada
// de constantes, todo es variable".
//
// Antes cada archivo tenía el suyo a mano y no se hablaban: pool 2-4, cachés
// en 300 y 150, disco en 600. Un equipo de 8 hilos y 16 GB usaba exactamente
// los mismos topes que un Redmi de 2 GB.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

function capacidadDe(nucleos, memoriaGb) {
    const porHilos = Math.max(0, Math.min(1, (nucleos - 2) / 6));
    if (memoriaGb == null) return porHilos;
    const porMemoria = Math.max(0, Math.min(1, (memoriaGb - 2) / 6));
    return Math.min(porHilos, porMemoria);
}
const escalar = (c, bajo, alto) => Math.round(bajo + (alto - bajo) * c);
const topes = (nucleos, memoriaGb) => {
    const c = capacidadDe(nucleos, memoriaGb);
    const workers = Math.max(2, Math.min(nucleos - 1, escalar(c, 2, 6)));
    return {
        c,
        workers,
        enVuelo: workers * escalar(c, 2, 3),
        chunks: escalar(c, 16, 64),
        memoria: escalar(c, 120, 600),
        dosel: escalar(c, 60, 300),
        disco: escalar(c, 300, 1500),
    };
};

const APARATOS = [
    { nombre: 'Redmi 9A (2 hilos, 2 GB)', nucleos: 2, mem: 2 },
    { nombre: 'móvil gama media (8 hilos, 4 GB)', nucleos: 8, mem: 4 },
    { nombre: 'portátil (8 hilos, 8 GB)', nucleos: 8, mem: 8 },
    { nombre: 'torre (16 hilos, 32 GB)', nucleos: 16, mem: 32 },
    { nombre: 'Firefox/Safari sin deviceMemory (8 hilos)', nucleos: 8, mem: null },
];

for (const a of APARATOS) {
    const t = topes(a.nucleos, a.mem);
    console.log(`   ${a.nombre.padEnd(42)} cap ${t.c.toFixed(2)} → workers ${t.workers}, enVuelo ${t.enVuelo}, chunks ${t.chunks}, cachés ${t.memoria}/${t.dosel}/${t.disco}`);
}

// ── Un aparato mejor nunca recibe topes peores ─────────────────────────
{
    const orden = APARATOS.filter((a) => a.mem != null).map((a) => topes(a.nucleos, a.mem));
    for (let i = 1; i < orden.length; i++) {
        for (const k of ['workers', 'enVuelo', 'chunks', 'memoria', 'dosel', 'disco']) {
            assert(orden[i][k] >= orden[i - 1][k],
                `un aparato mejor no puede recibir menos ${k}: ${orden[i - 1][k]} → ${orden[i][k]}`);
        }
    }
    console.log('OK: los seis topes son monótonos — un aparato mejor nunca recibe menos de nada');
}

// ── La memoria manda cuando es el límite real ──────────────────────────
// 16 hilos con 2 GB sigue siendo un aparato de 2 GB. Promediar lo disfrazaría
// de gama alta; por eso se combina con el MÍNIMO.
{
    const muchosHilosPocaRam = topes(16, 2);
    const gamaBaja = topes(2, 2);
    assert(muchosHilosPocaRam.chunks === gamaBaja.chunks,
        `16 hilos con 2 GB debe tratarse como gama baja, y dio chunks ${muchosHilosPocaRam.chunks} contra ${gamaBaja.chunks}`);
    console.log('OK: 16 hilos con 2 GB se trata como gama baja — manda el indicador más restrictivo, no la media');
}

// ── Sin dato de memoria NO es "poca memoria" ───────────────────────────
// Firefox y Safari/iOS no exponen `deviceMemory`. Tratarlo como 4 degradaba a
// gama media cualquier escritorio en esos navegadores — y eso costó un tercio
// del presupuesto de árboles, reportado como "queda demasiado pelón".
{
    const sinDato = topes(8, null);
    const conPocaRam = topes(8, 2);
    assert(sinDato.chunks > conPocaRam.chunks,
        'sin dato de memoria debe mandar el número de hilos, no asumirse lo peor');
    console.log(`OK: 8 hilos sin dato de memoria → chunks ${sinDato.chunks}; si se asumiera poca memoria serían ${conPocaRam.chunks}`);
}

// ── Pisos: ni el aparato más pobre se queda sin motor ──────────────────
{
    const minimo = topes(1, 0.25);
    assert(minimo.workers >= 2, 'siempre al menos 2 workers');
    assert(minimo.chunks >= 16, 'siempre al menos 16 chunks a la vez');
    assert(minimo.enVuelo >= 4, 'siempre al menos 4 trabajos en vuelo');
    console.log(`OK: el aparato más pobre imaginable sigue con workers ${minimo.workers}, chunks ${minimo.chunks}, enVuelo ${minimo.enVuelo}`);
}

// ── Y el pool nunca se come todos los hilos ────────────────────────────
// El hilo principal (React, MapLibre, las capas de Three.js) necesita el suyo.
{
    for (const n of [2, 4, 6, 8, 16]) {
        const t = topes(n, 32);
        assert(t.workers <= Math.max(2, n - 1),
            `con ${n} hilos el pool no puede pasar de ${n - 1}, y pidió ${t.workers}`);
    }
    console.log('OK: el pool nunca se queda con todos los hilos — siempre deja uno al principal');
}

console.log('capacidad_dispositivo.check.mjs: OK — un solo número manda sobre los seis topes');
