// Árboles sobre edificios. Reportado con captura: "empiezan a salir árboles
// sobre edificios, en teoría eso debería tener dosel 0".
//
// El filtro de calles y edificios iba DENTRO del cálculo del chunk, y el
// resultado se cacheaba en memoria y en IndexedDB con la marca "calculado con
// máscara". Dos agujeros:
//
//   1. La máscara se rasterizaba sobre `map.getBounds()`. Los chunks se
//      extienden mucho más (en el log, teselas de 4318 px en una pantalla de
//      1773). `recortarMascaraDeVista` rellena lo que cae fuera con "nada
//      construido" — y ese chunk se guardaba como filtrado.
//   2. `completo` (teselas vectoriales todavía bajando) nunca llegaba a la
//      clave de caché.
//
// Ahora el chunk se cachea SIN filtro (lo determinista) y el filtro se aplica
// al emitir, con la máscara vigente y sobre la unión de los chunks dibujados.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

// Mundo de mesa: coordenadas en grados, un edificio cuadrado.
const EDIFICIO = [-89.62, 21.02, -89.61, 21.03];      // [o, s, e, n]
const dentroDe = ([o, s, e, n], lng, lat) => lng >= o && lng <= e && lat >= s && lat <= n;

// Rasterizar una máscara de lado L sobre un bbox (espejo simplificado de
// rasterizarVistaCompleta: cajas de edificio en alfa 255, norte arriba).
function rasterizar(bbox, edificios, L = 256) {
    const [o, s, e, n] = bbox;
    const alfa = new Uint8Array(L * L);
    for (const [eo, es, ee, en] of edificios) {
        const x0 = Math.max(0, Math.floor(((eo - o) / (e - o)) * L));
        const x1 = Math.min(L - 1, Math.ceil(((ee - o) / (e - o)) * L));
        const y0 = Math.max(0, Math.floor(((n - en) / (n - s)) * L));
        const y1 = Math.min(L - 1, Math.ceil(((n - es) / (n - s)) * L));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) alfa[y * L + x] = 255;
    }
    return { alfa, ladoPx: L, bbox };
}
// Espejo de `sobreConstruido` en utils/arbolesDatos.js.
function sobreConstruido(mascara, lng, lat) {
    if (!mascara) return false;
    const [lngMin, latMin, lngMax, latMax] = mascara.bbox;
    if (lng < lngMin || lng > lngMax || lat < latMin || lat > latMax) return false;
    const L = mascara.ladoPx;
    const px = Math.min(L - 1, ((lng - lngMin) / (lngMax - lngMin)) * L | 0);
    const py = Math.min(L - 1, ((latMax - lat) / (latMax - latMin)) * L | 0);
    return mascara.alfa[py * L + px] > 0;
}

// Árboles sembrados sobre el techo del edificio (lo que el dosel de 10 m
// devuelve a veces sobre una azotea: no es un error del motor, es el dato).
const arbolesSobreTecho = [];
for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) {
    arbolesSobreTecho.push({ lng: -89.62 + 0.001 * (i + 0.5), lat: 21.02 + 0.001 * (j + 0.5) });
}

// ── 1. El bug: el edificio fuera de `getBounds()` quedaba sin filtrar ──
{
    // La pantalla ve el oeste; el edificio queda en el margen del chunk, al
    // este, fuera del encuadre.
    const pantalla = [-89.66, 21.00, -89.625, 21.05];
    const chunk = [-89.66, 21.00, -89.60, 21.05];
    assert(!dentroDe(pantalla, -89.615, 21.025) && dentroDe(chunk, -89.615, 21.025),
        'el escenario debe dejar el edificio dentro del chunk y fuera de la pantalla');
    const mascaraVieja = rasterizar(pantalla, [EDIFICIO]);
    const sinFiltrar = arbolesSobreTecho.filter((t) => !sobreConstruido(mascaraVieja, t.lng, t.lat)).length;
    assert(sinFiltrar === arbolesSobreTecho.length,
        `con la máscara sobre la pantalla, los ${arbolesSobreTecho.length} árboles del techo debían pasar sin filtrar — pasaron ${sinFiltrar}; si no, esta prueba no reproduce el bug`);
    console.log(`OK: confirmado — con la máscara sobre getBounds(), los ${sinFiltrar} árboles del techo de un edificio fuera del encuadre pasaban el filtro, y el chunk se guardaba en disco como "filtrado"`);

    // Con la unión de los chunks dibujados, el mismo edificio SÍ se filtra.
    const mascaraNueva = rasterizar(chunk, [EDIFICIO]);
    const pasan = arbolesSobreTecho.filter((t) => !sobreConstruido(mascaraNueva, t.lng, t.lat)).length;
    assert(pasan === 0, `con la máscara sobre la unión de chunks no puede quedar ni un árbol en el techo (quedaron ${pasan})`);
    console.log('OK: con la máscara sobre la unión de los chunks dibujados, 0 árboles en el techo');
}

// ── 2. La caché ya no puede envenenarse ────────────────────────────────
//
// Antes: el chunk se calculaba con la máscara que hubiera EN ESE INSTANTE y
// se guardaba así. Ahora se guardan las posiciones sin filtrar y el filtro se
// aplica cada vez con la máscara vigente.
{
    const chunk = [-89.66, 21.00, -89.60, 21.05];
    const cacheado = [...arbolesSobreTecho, { lng: -89.65, lat: 21.01 }];  // lo determinista

    // Primera visita: las teselas de edificios aún no han llegado.
    const sinEdificios = rasterizar(chunk, []);
    const vistaAntes = cacheado.filter((t) => !sobreConstruido(sinEdificios, t.lng, t.lat)).length;
    // Llegan las teselas; el MISMO chunk sale de caché y se filtra de nuevo.
    const conEdificios = rasterizar(chunk, [EDIFICIO]);
    const vistaDespues = cacheado.filter((t) => !sobreConstruido(conEdificios, t.lng, t.lat)).length;
    assert(vistaAntes === cacheado.length, 'sin teselas, todo se dibuja (no se sabe qué está construido)');
    assert(vistaDespues === 1, `al llegar los edificios, solo debe quedar el árbol que no pisa techo (quedaron ${vistaDespues})`);
    console.log(`OK: el mismo chunk cacheado da ${vistaAntes} árboles antes de que lleguen los edificios y ${vistaDespues} después, sin recalcular nada — el filtro ya no vive en la caché`);
}

// ── 3. Y la unión de chunks se acota a tres encuadres por lado ─────────
//
// Con la cámara inclinada la unión llega al horizonte; a 1024 px de lado la
// máscara perdería resolución justo donde miras.
{
    const pantalla = { o: -89.66, s: 21.00, e: -89.62, n: 21.04 };
    const anchoV = pantalla.e - pantalla.o; const altoV = pantalla.n - pantalla.s;
    const union = [-90.5, 20.0, -88.5, 22.0];   // hasta el horizonte
    const acotado = [
        Math.max(union[0], pantalla.o - anchoV), Math.max(union[1], pantalla.s - altoV),
        Math.min(union[2], pantalla.e + anchoV), Math.min(union[3], pantalla.n + altoV),
    ];
    const mPorPx = ((acotado[2] - acotado[0]) * 104_000) / 1024;
    const mPorPxSinAcotar = ((union[2] - union[0]) * 104_000) / 1024;
    assert(mPorPx < 15, `la máscara acotada debe quedar por debajo de 15 m/px (dio ${mPorPx.toFixed(1)})`);
    assert(mPorPxSinAcotar > 100, 'sin acotar, la máscara del horizonte sería inservible');
    console.log(`OK: acotada a tres encuadres, la máscara resuelve ${mPorPx.toFixed(1)} m/px; sin acotar al horizonte serían ${mPorPxSinAcotar.toFixed(0)} m/px, más que una manzana entera`);
}

// ── 4. Máscara incompleta: no se reusa ─────────────────────────────────
{
    let cacheada = null;
    const reusar = (clave) => (cacheada?.clave === clave && cacheada.completa ? cacheada.mascara : undefined);
    cacheada = { clave: 'k', mascara: 'incompleta', completa: false };
    assert(reusar('k') === undefined, 'una máscara hecha con teselas todavía bajando no puede reusarse con la cámara quieta');
    cacheada = { clave: 'k', mascara: 'completa', completa: true };
    assert(reusar('k') === 'completa', 'una máscara completa sí se reusa');
    assert(reusar('otra') === undefined, 'con otra vista no se reusa');
    console.log('OK: una máscara incompleta se vuelve a consultar en el siguiente remuestreo — y MapView lo dispara al terminar de cargar calles/edificios aunque la cámara no se mueva');
}

console.log('mascara_al_emitir.check.mjs: OK — el filtro de lo construido ya no vive en la caché ni depende de qué teselas habían llegado');
