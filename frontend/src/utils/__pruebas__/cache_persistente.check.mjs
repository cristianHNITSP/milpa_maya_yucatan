// Prueba de la Fase 1.4 (arbolesCachePersistente.js): el viaje
// puntos → columnas → puntos debe conservar la IDENTIDAD de cada árbol.
//
// Por qué importa tanto: la identidad de un árbol es
// `${lng.toFixed(6)},${lat.toFixed(6)}` (clavePunto en arbolesCapa3d.js).
// Si el ida y vuelta por la caché cambia aunque sea el sexto decimal, el
// árbol leído de disco es "otro árbol": el viejo muere y el nuevo nace con
// animación. Y guardado en disco, ese fallo sería PERMANENTE.
function assert(cond, msg) { if (!cond) throw new Error(`FALLÓ: ${msg}`); }

// Réplicas exactas de las dos funciones del módulo (no se importa para no
// arrastrar idb-keyval ni IndexedDB a un runner de node a secas).
function aColumnas(puntos) {
    const n = puntos.length;
    const col = {
        n,
        lng: new Float64Array(n), lat: new Float64Array(n),
        radio: new Float64Array(n), alto: new Float64Array(n),
        densidad: new Float64Array(n), suelo: new Float64Array(n),
        fundidos: new Uint16Array(n),
    };
    for (let i = 0; i < n; i++) {
        const p = puntos[i];
        col.lng[i] = p.lng; col.lat[i] = p.lat;
        col.radio[i] = p.radio; col.alto[i] = p.alto;
        col.densidad[i] = p.densidad ?? 0; col.suelo[i] = p.suelo ?? 0;
        col.fundidos[i] = p.fundidos ?? 1;
    }
    return col;
}
function aPuntos(col) {
    const salida = new Array(col.n);
    for (let i = 0; i < col.n; i++) {
        salida[i] = {
            lng: col.lng[i], lat: col.lat[i], radio: col.radio[i], alto: col.alto[i],
            densidad: col.densidad[i], suelo: col.suelo[i], fundidos: col.fundidos[i],
        };
    }
    return salida;
}

const clavePunto = (p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`;

// Coordenadas reales de Yucatán, con los 6 decimales que usa la identidad.
const original = [];
for (let i = 0; i < 400; i++) {
    original.push({
        lng: -89.612345 - i * 0.000123,
        lat: 20.987654 + i * 0.000091,
        radio: 2.5 + (i % 7) * 0.3,
        alto: 8 + (i % 11) * 0.5,
        densidad: (i % 100) / 100,
        suelo: i % 13,
        fundidos: 1 + (i % 4),
    });
}

const ida = aPuntos(aColumnas(original));

// 1. La IDENTIDAD se conserva exacta — lo que de verdad importa.
let distintos = 0;
for (let i = 0; i < original.length; i++) {
    if (clavePunto(original[i]) !== clavePunto(ida[i])) distintos++;
}
assert(distintos === 0,
    `${distintos} de ${original.length} árboles cambian de identidad al pasar por la caché`);
console.log(`OK: los ${original.length} árboles conservan su identidad exacta (lng/lat en Float64)`);

// 2. Confirmar que la prueba detecta el bug: con Float32 en lng/lat, la
//    identidad SÍ se rompe. Si esto no fallara, la prueba no valdría nada.
{
    const lng32 = new Float32Array(original.length);
    const lat32 = new Float32Array(original.length);
    original.forEach((p, i) => { lng32[i] = p.lng; lat32[i] = p.lat; });
    let rotos = 0;
    for (let i = 0; i < original.length; i++) {
        if (clavePunto({ lng: lng32[i], lat: lat32[i] }) !== clavePunto(original[i])) rotos++;
    }
    assert(rotos > 0,
        'con Float32 la identidad debería romperse — si no, esta prueba no protege de nada');
    console.log(`OK: confirmado — en Float32 se romperían ${rotos}/${original.length} identidades`);
}

// 3. TODAS las medidas sobreviven EXACTAS, no "con precisión suficiente".
//    Es la ventaja de tener una sola regla (todo Float64) en vez de decidir
//    campo por campo: no hay que razonar cuánta precisión necesita cada uno,
//    ni acertar al añadir el siguiente.
for (let i = 0; i < original.length; i++) {
    assert(ida[i].radio === original[i].radio, `radio ${i} debe ser exacto`);
    assert(ida[i].alto === original[i].alto, `alto ${i} debe ser exacto`);
    assert(ida[i].densidad === original[i].densidad, `densidad ${i} debe ser exacta`);
    assert(ida[i].suelo === original[i].suelo, `suelo ${i} debe ser exacto`);
    assert(ida[i].fundidos === original[i].fundidos, `fundidos ${i}`);
}
console.log('OK: todas las medidas sobreviven EXACTAS (una sola regla: Float64)');

console.log('cache_persistente.check.mjs: OK — la caché de disco no cambia la identidad de ningún árbol');
