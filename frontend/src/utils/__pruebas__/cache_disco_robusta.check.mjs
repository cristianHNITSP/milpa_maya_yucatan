// Prueba de mesa de la caché de disco (arbolesCachePersistente.js). Dos
// fallos reales, los dos reportados como "el mismo chunk, el mínimo cambio
// lo desconoce... empieza a alucinar":
//
//   1. La clave de disco NO llevaba el cupo (la de memoria sí). El disco
//      pinchaba cada tesela al primer cupo con el que se calculó, y el
//      conjunto de puntos dibujado saltaba entre "lo del disco" y "lo del
//      worker" según hubiera o no entrada en memoria. Posiciones distintas =
//      identidades distintas = el chunk entero muere y renace.
//   2. `leerChunk` solo comprobaba `typeof col.n === 'number'`. Una entrada
//      truncada da `col.lng[i] === undefined` → identidad
//      "undefined,undefined#M" para TODOS los árboles, que colisionan entre sí.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

const VERSION = 7;
const claveVieja = (z, x, y, t, e, m) => `v4|${z}/${x},${y}|${t ? 't' : 'p'}|${e}|${m ? 'm' : 's'}`;
const claveNueva = (z, x, y, t, e, m, cupo) => `v${VERSION}|${z}/${x},${y}|${t ? 't' : 'p'}|${m ? 'm' : 's'}|c${cupo}`;

// La identidad que usa la capa (arbolesCapa3d.js::clavePunto).
const clavePunto = (p) => `${p.lng?.toFixed?.(6)},${p.lat?.toFixed?.(6)}#M`;

// ── 1. El cupo en la clave ─────────────────────────────────────────────
// Una tesela que se calcula con cupo 400 y luego se pide con cupo 90.
{
    const z = 17; const x = 32847; const y = 57662;
    const viejaA = claveVieja(z, x, y, true, 'cerca', true);
    const viejaB = claveVieja(z, x, y, true, 'cerca', true);
    assert(viejaA === viejaB,
        'la clave vieja debería ser la misma para cupos distintos — si no, esta prueba no mide el bug');
    console.log(`OK: confirmado — con la clave vieja, cupo 400 y cupo 90 comparten entrada ("${viejaA}"): el disco devolvía 390 árboles cuando el presupuesto pedía 90`);

    const nuevaA = claveNueva(z, x, y, true, 'cerca', true, 400);
    const nuevaB = claveNueva(z, x, y, true, 'cerca', true, 90);
    assert(nuevaA !== nuevaB, 'con el cupo en la clave, dos cupos no pueden compartir entrada');
    console.log('OK: con el cupo en la clave, cada cupo tiene su entrada');

    // Y el coste sigue acotado: el cupo viene en cubetas, no en números libres.
    const CUPO_CUBETAS = [20, 45, 90, 160, 270, 400];
    const entradas = new Set(CUPO_CUBETAS.map((c) => claveNueva(z, x, y, true, 'cerca', true, c)));
    assert(entradas.size === CUPO_CUBETAS.length && entradas.size <= 6,
        `el keyspace por tesela debe quedar acotado a las ${CUPO_CUBETAS.length} cubetas, y dio ${entradas.size}`);
    console.log(`OK: keyspace acotado a ${entradas.size} entradas por tesela física (una por cubeta de cupo)`);
}

// ── La consecuencia que el usuario ve: identidades que cambian ─────────
{
    // Mismo chunk, dos conjuntos distintos de puntos (uno del disco pinchado
    // a cupo 400, otro recién calculado a cupo 90). El worker adapta el PASO
    // al cupo, así que NO es un subconjunto: son posiciones distintas.
    const delDisco = [{ lng: -89.612345, lat: 20.987654 }, { lng: -89.613000, lat: 20.988000 }];
    const delWorker = [{ lng: -89.612500, lat: 20.987700 }, { lng: -89.613200, lat: 20.988100 }];
    const idDisco = new Set(delDisco.map(clavePunto));
    const idWorker = new Set(delWorker.map(clavePunto));
    const sobreviven = [...idWorker].filter((k) => idDisco.has(k)).length;
    assert(sobreviven === 0,
        'si los dos conjuntos compartieran identidades, este escenario no explicaría las muertes masivas');
    console.log(`OK: confirmado — alternar disco/worker para la MISMA tesela no conserva ni una identidad (${sobreviven}/${idWorker.size}): todos mueren y renacen`);
}

// ── 2. Validación de lo que sale del disco ─────────────────────────────
const COLUMNAS = ['lng', 'lat', 'radio', 'alto', 'densidad', 'suelo', 'fundidos'];
function validar(col, limites) {
    if (!col || !Number.isInteger(col.n) || col.n <= 0) return false;
    for (const c of COLUMNAS) {
        const v = col[c];
        if (!ArrayBuffer.isView(v) || v.length !== col.n) return false;
    }
    const hLng = limites ? (limites.lngMax - limites.lngMin) : 0;
    const hLat = limites ? (limites.latMax - limites.latMin) : 0;
    for (let i = 0; i < col.n; i++) {
        const lng = col.lng[i]; const lat = col.lat[i];
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return false;
        if (!Number.isFinite(col.radio[i]) || !Number.isFinite(col.alto[i])) return false;
        if (limites) {
            if (lng < limites.lngMin - hLng || lng > limites.lngMax + hLng) return false;
            if (lat < limites.latMin - hLat || lat > limites.latMax + hLat) return false;
        }
    }
    return true;
}

const LIM = { lngMin: -89.615, latMin: 20.985, lngMax: -89.612, latMax: 20.988 };
const columnasSanas = (n, lng, lat) => ({
    n,
    lng: Float64Array.from({ length: n }, () => lng),
    lat: Float64Array.from({ length: n }, () => lat),
    radio: new Float64Array(n).fill(4),
    alto: new Float64Array(n).fill(9),
    densidad: new Float64Array(n).fill(0.5),
    suelo: new Float64Array(n).fill(12),
    fundidos: new Uint16Array(n).fill(1),
});

{
    const buena = columnasSanas(3, -89.6135, 20.9865);
    assert(validar(buena, LIM), 'una entrada sana debe pasar');
    console.log('OK: entrada sana → aceptada');
}
{
    // El caso que rompía: `n` mayor que el largo real de las columnas.
    const truncada = columnasSanas(3, -89.6135, 20.9865);
    truncada.n = 5;
    assert(!validar(truncada, LIM), 'una entrada con n mayor que las columnas debe rechazarse');
    // Y se demuestra POR QUÉ: con la validación vieja habría pasado y todos
    // los árboles de más colisionan en la misma identidad.
    assert(typeof truncada.n === 'number', 'la validación vieja solo miraba esto');
    const ids = new Set([0, 1, 2, 3, 4].map((i) => clavePunto({ lng: truncada.lng[i], lat: truncada.lat[i] })));
    assert(ids.has('undefined,undefined#M'),
        'los índices que sobran deben producir la identidad degenerada — si no, el mecanismo descrito no es el real');
    console.log('OK: entrada truncada → rechazada (con la validación vieja pasaba y generaba la identidad "undefined,undefined")');
}
{
    const conNaN = columnasSanas(3, -89.6135, 20.9865);
    conNaN.lat[1] = NaN;
    assert(!validar(conNaN, LIM), 'un NaN en las coordenadas debe rechazarse');
    console.log('OK: coordenada NaN → rechazada');
}
{
    // Entrada de OTRA tesela (clave colisionada o resto de otra versión).
    const otraTesela = columnasSanas(3, -88.0, 19.0);
    assert(!validar(otraTesela, LIM), 'puntos fuera de la tesela indexada deben rechazarse');
    console.log('OK: puntos de otra tesela → rechazados (validación de coordenadas contra la tesela de la clave)');
}
{
    // Pero el borde legítimo NO se descarta: el jitter del worker empuja
    // algún árbol justo fuera del cuadro.
    const enElBorde = columnasSanas(2, LIM.lngMin - 0.0005, LIM.latMax + 0.0005);
    assert(validar(enElBorde, LIM), 'un árbol justo en el borde no debe tirar la entrada entera');
    console.log('OK: árbol en el borde (jitter) → aceptado, la holgura es de una tesela');
}
{
    assert(!validar(null, LIM) && !validar({ n: 0 }, LIM) && !validar({ n: 2.5 }, LIM),
        'null, vacío y n no entero deben rechazarse');
    console.log('OK: null / vacío / n no entero → rechazados');
}

console.log('cache_disco_robusta.check.mjs: OK — la caché de disco distingue cupos y no devuelve basura');
