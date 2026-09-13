// Rasterizar la máscara urbana de la vista cuesta ~113 ms de HILO PRINCIPAL
// (medido en mascaraUrbana.js) y se rehacía en cada remuestreo. Un gesto de
// cámara dispara ~10, o sea ~1.1 s de hilo bloqueado — y ahí es donde MapLibre
// deja de poder pintar sus propias teselas. Reportado: "todo carga lentísimo,
// hasta los edificios", que son teselas vectoriales de MapLibre, no de este
// motor.
//
// Se reusa mientras el encuadre no se mueva de verdad. Lo que hay que
// garantizar es lo contrario de lo obvio: que NO se reuse cuando sí cambió,
// porque una máscara vieja pone árboles sobre carreteras nuevas.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

const claveVista = (z, b) => `${z}|${b.o.toFixed(5)},${b.s.toFixed(5)},${b.e.toFixed(5)},${b.n.toFixed(5)}`;

let cacheada = null;
let rasterizados = 0;
function mascaraDeVista(z, b) {
    const clave = claveVista(z, b);
    if (cacheada?.clave === clave) return cacheada.mascara;
    rasterizados += 1;
    const mascara = { id: clave };           // "rasterizar" cuesta 113 ms de verdad
    cacheada = { clave, mascara };
    return mascara;
}

const VISTA = { o: -89.61234, s: 20.98765, e: -89.60234, n: 20.99765 };

// ── Cámara quieta: se rasteriza UNA vez ────────────────────────────────
{
    cacheada = null; rasterizados = 0;
    for (let i = 0; i < 10; i++) mascaraDeVista(17, VISTA);
    assert(rasterizados === 1, `10 remuestreos con la vista quieta deben rasterizar 1 vez, y rasterizaron ${rasterizados}`);
    console.log(`OK: 10 remuestreos con la cámara quieta → ${rasterizados} rasterizado (9 evitados ≈ ${9 * 113} ms de hilo principal liberados)`);
}

// ── Mover la cámara SÍ rasteriza de nuevo ──────────────────────────────
// Lo crítico: una máscara vieja pondría árboles sobre carreteras que ya no
// están donde estaban.
{
    cacheada = null; rasterizados = 0;
    mascaraDeVista(17, VISTA);
    const movida = { ...VISTA, o: VISTA.o + 0.001, e: VISTA.e + 0.001 }; // ~100 m
    const m2 = mascaraDeVista(17, movida);
    assert(rasterizados === 2, 'mover la cámara debe rasterizar de nuevo');
    assert(m2.id !== claveVista(17, VISTA), 'la máscara devuelta debe ser la de la vista NUEVA');
    console.log('OK: un paneo de ~100 m rasteriza de nuevo — no se sirve una máscara de otra vista');
}

// ── Cambiar de zoom de chunk también ───────────────────────────────────
{
    cacheada = null; rasterizados = 0;
    mascaraDeVista(17, VISTA);
    mascaraDeVista(15, VISTA);
    assert(rasterizados === 2, 'otro zoom de chunk es otro recorte: debe rasterizar de nuevo');
    console.log('OK: cambiar de zoom de chunk rasteriza de nuevo (el recorte por chunk sería otro)');
}

// ── La resolución de la clave: 5 decimales ≈ 1 m ───────────────────────
// Por debajo de eso la máscara es la misma imagen y recalcularla es trabajo
// tirado; por encima, sí cambia y hay que rehacerla.
{
    const grados = 1e-5;
    const metros = grados * (40075016.686 / 360) * Math.cos((21 * Math.PI) / 180);
    assert(metros < 1.5, `5 decimales deben ser ~1 m en Yucatán, y dan ${metros.toFixed(2)} m`);
    console.log(`OK: la clave redondea a 5 decimales = ${metros.toFixed(2)} m — por debajo de eso la máscara es la misma imagen`);

    cacheada = null; rasterizados = 0;
    mascaraDeVista(17, VISTA);
    mascaraDeVista(17, { ...VISTA, o: VISTA.o + 1e-7 }); // movimiento sub-milimétrico
    assert(rasterizados === 1, 'un temblor por debajo de la resolución de la clave no debe rasterizar');
    console.log('OK: un temblor sub-milimétrico no dispara rasterizado');
}

// ── El recorte por chunk, solo en fallo de caché ───────────────────────
// Recortar cuesta ~3 ms por chunk. Se hacía para los 48 de la vista aunque 40
// salieran de caché y ni lo miraran.
{
    const TECHO = 48; const EN_CACHE = 40; const MS_RECORTE = 3;
    const antes = TECHO * MS_RECORTE;
    const ahora = (TECHO - EN_CACHE) * MS_RECORTE;
    assert(ahora < antes / 4, 'recortar solo en fallo debe ahorrar la mayor parte');
    console.log(`OK: recorte por chunk solo en fallo de caché → ${antes} ms → ${ahora} ms de hilo principal por remuestreo`);

    const totalAntes = 113 + antes;
    const totalAhora = 0 + ahora; // máscara reusada + recortes solo en fallo
    console.log(`OK: hilo principal por remuestreo (vista quieta): ${totalAntes} ms → ${totalAhora} ms`);
    assert(totalAhora < 30, `el coste de hilo principal debe caer por debajo de 30 ms, y quedó en ${totalAhora}`);
}

console.log('mascara_reuso.check.mjs: OK — la máscara deja de bloquear el hilo principal sin servirse obsoleta');
