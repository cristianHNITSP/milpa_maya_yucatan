// Prueba de mesa de `asignarZonas` (utils/asignarZonas.js), el gemelo JS
// de `trazado.py::asignar_zonas`. Se ejecuta con `node` a secas:
//
//     node src/utils/__pruebas__/asignarZonas.check.mjs
//
// Réplica exacta, no un import — mismo motivo que `reescalado_dosel.
// check.mjs`: `asignarZonas.js` importa `./mecates` SIN extensión (así lo
// hace todo `utils/`, Vite lo resuelve solo), y el resolutor ESM de Node a
// secas no. Cambiar esa importación solo para que node la encuentre
// tocaría el archivo real por un motivo ajeno al código. Cualquier cambio
// en el algoritmo de `asignarZonas.js` se refleja aquí también.
const metrosPorGradoLat = () => 111_320;
const metrosPorGradoLng = (lat) => 111_320 * Math.cos((lat * Math.PI) / 180);

function asignarZonas({ celdas, zonas }) {
    const conPozo = (zonas ?? []).filter((z) => z.puntoEquipo);
    if (!conPozo.length || !Array.isArray(celdas) || !celdas.length) return {};

    if (conPozo.length === 1) {
        const unica = conPozo[0].numero;
        const solo = {};
        for (const celda of celdas) {
            if (!celda.zonaFijada && celda.zonaNumero !== unica) solo[celda.clave] = unica;
        }
        return solo;
    }

    const latP = conPozo[0].puntoEquipo[1];
    const mLat = metrosPorGradoLat(latP);
    const mLng = metrosPorGradoLng(latP);
    const metros = (a, b) => Math.hypot((b[0] - a[0]) * mLng, (b[1] - a[1]) * mLat);

    const ESCALA = 1e7;
    const clave = (x, y) => `${Math.round(x * ESCALA)},${Math.round(y * ESCALA)}`;
    const desdeClave = (k) => k.split(',').map((n) => Number(n) / ESCALA);

    const grafo = new Map();
    const une = (ka, kb, d) => {
        if (!grafo.has(ka)) grafo.set(ka, []);
        if (!grafo.has(kb)) grafo.set(kb, []);
        grafo.get(ka).push([kb, d]);
        grafo.get(kb).push([ka, d]);
    };
    const nodosDe = new Map();
    for (const celda of celdas) {
        if (celda.zonaFijada) continue;
        const anillo = [...celda.esquinas, celda.esquinas[0]];
        const suyos = new Set();
        for (let i = 0; i < anillo.length - 1; i++) {
            const a = anillo[i];
            const b = anillo[i + 1];
            const medio = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            const ka = clave(a[0], a[1]);
            const km = clave(medio[0], medio[1]);
            const kb = clave(b[0], b[1]);
            if (ka !== km) une(ka, km, metros(a, medio));
            if (km !== kb) une(km, kb, metros(medio, b));
            suyos.add(ka).add(km).add(kb);
        }
        nodosDe.set(celda.clave, suyos);
    }
    if (!grafo.size || !nodosDe.size) return {};

    const visto = new Map();
    const cola = [];
    const tomados = new Set();
    const pozos = new Map();
    for (const z of conPozo) {
        pozos.set(z.numero, z.puntoEquipo);
        let raiz = null;
        let mejorD = Infinity;
        for (const k of grafo.keys()) {
            if (tomados.has(k)) continue;
            const d = metros(desdeClave(k), z.puntoEquipo);
            if (d < mejorD) { mejorD = d; raiz = k; }
        }
        if (raiz) { tomados.add(raiz); cola.push([0, raiz, z.numero]); }
    }
    while (cola.length) {
        cola.sort((a, b) => a[0] - b[0]);
        const [d, actual, zona] = cola.shift();
        if (visto.has(actual)) continue;
        visto.set(actual, zona);
        for (const [vecino, peso] of grafo.get(actual) ?? []) {
            if (!visto.has(vecino)) cola.push([d + peso, vecino, zona]);
        }
    }

    const cambios = {};
    for (const celda of celdas) {
        if (celda.zonaFijada) continue;
        const nodos = nodosDe.get(celda.clave);
        if (!nodos) continue;
        const conteo = new Map();
        for (const n of nodos) {
            const z = visto.get(n);
            if (z !== undefined) conteo.set(z, (conteo.get(z) ?? 0) + 1);
        }
        let ganadora = null;
        if (!conteo.size) {
            const centro = desdeClave(nodos.values().next().value);
            let mejorD = Infinity;
            for (const [numero, pozo] of pozos) {
                const d = metros(centro, pozo);
                if (d < mejorD) { mejorD = d; ganadora = numero; }
            }
        } else {
            let mejor = -1;
            for (const [z, c] of conteo) {
                if (c > mejor) { mejor = c; ganadora = z; }
            }
        }
        if (ganadora !== null && ganadora !== celda.zonaNumero) cambios[celda.clave] = ganadora;
    }

    // Ninguna bomba se queda sin nada que regar: con dos pozos casi en el
    // mismo punto, el frente de onda de uno gana el voto en TODAS las
    // celdas y la otra zona sale vacía — una bomba comprada que no riega
    // nada. Toda zona con pozo se lleva al menos el mecate más cercano al
    // suyo, y solo se le quita a una que quede con más de uno. Misma nota y
    // mismo criterio en `trazado.py::asignar_zonas`.
    if (pozos.size > 1) {
        const libres = celdas.filter((c) => !c.zonaFijada && nodosDe.get(c.clave));
        const final = new Map(libres.map((c) => [c.clave, cambios[c.clave] ?? c.zonaNumero]));
        const previa = new Map(libres.map((c) => [c.clave, c.zonaNumero]));
        const centroDe = new Map(
            libres.map((c) => [c.clave, desdeClave(nodosDe.get(c.clave).values().next().value)]));
        const cuantas = new Map();
        for (const z of final.values()) cuantas.set(z, (cuantas.get(z) ?? 0) + 1);
        for (const numero of [...pozos.keys()].sort((a, b) => a - b)) {
            if (cuantas.get(numero)) continue;
            const candidatas = [...final.keys()]
                .filter((c) => (cuantas.get(final.get(c)) ?? 0) > 1)
                .sort((a, b) => metros(centroDe.get(a), pozos.get(numero))
                    - metros(centroDe.get(b), pozos.get(numero)));
            if (!candidatas.length) continue;
            const elegida = candidatas[0];
            cuantas.set(final.get(elegida), cuantas.get(final.get(elegida)) - 1);
            final.set(elegida, numero);
            cuantas.set(numero, 1);
            if (previa.get(elegida) !== numero) cambios[elegida] = numero;
            else delete cambios[elegida];
        }
    }
    return cambios;
}

let fallas = 0;
const ok = (cond, msg) => {
    if (cond) { console.log('OK   ', msg); }
    else { console.log('FALLA', msg); fallas++; }
};

// Un mecate cuadrado de lado `m` (en grados) con esquina inferior-izquierda
// en (cx, cy).
const m = 0.00018; // ~20 m
const celda = (clave, cx, cy, extra = {}) => ({
    clave,
    esquinas: [
        [cx, cy], [cx + m, cy], [cx + m, cy + m], [cx, cy + m],
    ],
    zonaNumero: 1, zonaFijada: false, ...extra,
});

// ── 1. Sin ningún pozo: no hay nada que repartir ────────────────────────
ok(Object.keys(asignarZonas({ celdas: [celda('A', 0, 0)], zonas: [] })).length === 0,
    'sin zonas con pozo, no cambia nada');
// Un solo pozo, y es el de la zona 1: nadie se mueve, ya están ahí.
ok(Object.keys(asignarZonas({
    celdas: [celda('A', 0, 0)], zonas: [{ numero: 1, puntoEquipo: [-0.001, 0] }],
})).length === 0, 'un solo pozo, el de la zona 1: todo sigue igual');

// ── 1b. El único pozo es el de la ZONA 2 ───────────────────────────────
// Antes devolvía {} y el pozo de la 2 se ignoraba: los mecates se quedaban
// en una zona 1 que no tiene de dónde sacar agua.
ok(asignarZonas({
    celdas: [celda('A', 0, 0), celda('B', m, 0)],
    zonas: [{ numero: 2, puntoEquipo: [-0.001, 0] }],
}).A === 2, 'con la zona 1 sin pozo, los mecates son de la zona 2');

// ── 1c. Dos pozos casi en el mismo punto ───────────────────────────────
// Empate de raíz: las dos semillas caían en el MISMO nodo y la segunda se
// descartaba entera, dejando esa zona sin una sola celda que regar.
{
    const celdas = [celda('A', 0, 0), celda('B', m, 0)];
    const cambios = asignarZonas({
        celdas,
        zonas: [
            { numero: 1, puntoEquipo: [m, 0] },
            { numero: 2, puntoEquipo: [m + 1e-8, 0] },
        ],
    });
    const zonaFinal = (c) => cambios[c] ?? 1;
    const usadas = new Set(celdas.map((c) => zonaFinal(c.clave)));
    ok(usadas.size === 2,
        `con los pozos juntos, ninguna zona se queda sin mecates (vio ${[...usadas]})`);
}

// ── 2. Dos mecates en fila, un pozo a cada extremo ──────────────────────
// A (0,0) queda pegado al pozo de la zona 1; B (m,0) al de la zona 2.
{
    const celdas = [celda('A', 0, 0), celda('B', m, 0)];
    const zonas = [
        { numero: 1, puntoEquipo: [-0.0005, 0] },
        { numero: 2, puntoEquipo: [m + 0.0005, 0] },
    ];
    const cambios = asignarZonas({ celdas, zonas });
    ok(!('A' in cambios), 'A se queda en su zona (1), la más cercana');
    ok(cambios.B === 2, 'B pasa a la zona 2, la más cercana a SU pozo');
}

// ── 3. zonaFijada: no entra a la cuenta aunque le convenga más la otra ──
{
    const celdas = [
        celda('A', 0, 0),
        celda('B', m, 0, { zonaFijada: true }), // fijada a mano en zona 1
    ];
    const zonas = [
        { numero: 1, puntoEquipo: [-0.0005, 0] },
        { numero: 2, puntoEquipo: [m + 0.0005, 0] },
    ];
    const cambios = asignarZonas({ celdas, zonas });
    ok(!('B' in cambios), 'una celda fijada a mano no se reasigna, aunque el pozo 2 esté más cerca');
}

// ── 4. Tres mecates en fila: quién manda es la RETÍCULA, no una recta ──
{
    const celdas = [celda('A', 0, 0), celda('B', m, 0), celda('C', 2 * m, 0)];
    const zonas = [
        { numero: 1, puntoEquipo: [-0.0005, 0] },
        { numero: 2, puntoEquipo: [2 * m + 0.0005, 0] },
    ];
    const cambios = asignarZonas({ celdas, zonas });
    ok(!('A' in cambios), 'A (extremo 1) se queda en zona 1');
    ok(cambios.C === 2, 'C (extremo 2) pasa a zona 2');
    ok(cambios.B === undefined || cambios.B === 2,
        'B decide por el camino más corto sobre la retícula (uno de los dos, sin empatar mal)');
}

console.log(fallas === 0 ? `\nTodo OK (0 fallas)` : `\n${fallas} falla(s)`);
process.exit(fallas === 0 ? 0 : 1);
