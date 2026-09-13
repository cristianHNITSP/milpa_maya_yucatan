// Prueba de mesa del bug "zona moribunda en los bordes": un chunk que NO se
// mueve no debe cambiar de banda. La banda va en la identidad de cada árbol
// (arbolesCapa3d.js::clavePunto, `...#C`/`#M`/`#L`) Y en la clave de caché
// del muestreo, así que voltearla no cambia un dibujo: recalcula el chunk
// entero con otras posiciones. En el log del usuario, la misma tesela
// devolvía 390 árboles y luego 159.
//
// Se comparan las DOS fórmulas: la vieja (rango relativo, `i/total`) y la
// nueva (tamaño absoluto en píxeles). La prueba exige que la vieja falle —
// si no falla, no está midiendo el bug.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

// ── Vieja: ranking relativo con histéresis sobre `frac = i/total` ───────
const MARGEN_FRAC = 0.08;
const FRAC_MEDIO = 0.50;
const FRAC_LEJANO = 0.75;
function bandaRelativa(memoria, clave, i, total) {
    const frac = total > 0 ? i / total : 0;
    const ant = memoria.get(clave);
    let nuevo;
    if (ant === 'lejos') {
        nuevo = frac < FRAC_LEJANO - MARGEN_FRAC
            ? (frac < FRAC_MEDIO - MARGEN_FRAC ? 'cerca' : 'medio') : 'lejos';
    } else if (ant === 'medio') {
        nuevo = frac > FRAC_LEJANO + MARGEN_FRAC ? 'lejos'
            : frac < FRAC_MEDIO - MARGEN_FRAC ? 'cerca' : 'medio';
    } else if (ant === 'cerca') {
        nuevo = frac > FRAC_MEDIO + MARGEN_FRAC
            ? (frac > FRAC_LEJANO + MARGEN_FRAC ? 'lejos' : 'medio') : 'cerca';
    } else {
        nuevo = frac >= FRAC_LEJANO ? 'lejos' : frac >= FRAC_MEDIO ? 'medio' : 'cerca';
    }
    memoria.set(clave, nuevo);
    return nuevo;
}

// ── Nueva: el tamaño del ÁRBOL en pantalla, no el de la tesela ─────────
// Los umbrales se comparaban contra el ancho de la TESELA, que casi siempre
// ocupa cientos de píxeles: la banda LEJOS no se activaba nunca
// (`bandas=28C/0M/0L` en el log) y todo se dibujaba con geometría 3D.
const DIAMETRO_COPA_M = 10;
const metrosPorTesela = (z, lat = 20) => (40075016.686 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
const pxPorArbol = (pxTesela, z) => (pxTesela * DIAMETRO_COPA_M) / metrosPorTesela(z);
const PX_CERCA = 40;
const PX_MEDIO = 14;

// Sin memoria: la banda sale del tamaño del árbol y nada más (espejo de
// `bandaDeArbol`). La histéresis que había aquí existía porque la banda iba en
// la identidad del árbol y en la clave de caché — voltearla mataba el chunk.
// Ya no va en ninguna de las dos, así que cruzar un umbral solo cambia de
// malla, y la histéresis se retiró con la banda por chunk.
function bandaPorPixeles(_memoria, _clave, px) {
    return px >= PX_CERCA ? 'cerca' : px >= PX_MEDIO ? 'medio' : 'lejos';
}

// ── ESCENARIO 1: el del log. La cámara NO se mueve; solo entran más
//    teselas en la lista (6 → 16). Las 6 originales conservan su tamaño en
//    pantalla, así que su banda NO debe cambiar.
const px6 = [95, 95, 85, 74, 61, 56]; // px de ÁRBOL, las 6 del log (teselas grandes)
const extra = Array.from({ length: 10 }, (_, k) => 48 - k * 4); // las que entran
const claves6 = px6.map((_, i) => `c${i}`);

// vieja
{
    const mem = new Map();
    const antes = claves6.map((c, i) => bandaRelativa(mem, c, i, 6));
    const total = 16;
    const despues = claves6.map((c, i) => bandaRelativa(mem, c, i, total));
    const cambios = antes.filter((b, i) => b !== despues[i]).length;
    assert(cambios > 0, 'la fórmula RELATIVA debería cambiar de banda al crecer la lista — si no, esta prueba no mide el bug del log');
    console.log(`OK: confirmado — con ranking relativo, pasar de 6 a 16 teselas cambia la banda de ${cambios} de las 6 originales SIN que se muevan (${antes.join('/')} → ${despues.join('/')})`);
}

// nueva
{
    const mem = new Map();
    const antes = claves6.map((c, i) => bandaPorPixeles(mem, c, px6[i]));
    [...claves6, ...extra.map((_, k) => `e${k}`)].forEach((c, i) => {
        bandaPorPixeles(mem, c, i < 6 ? px6[i] : extra[i - 6]);
    });
    const despues = claves6.map((c, i) => bandaPorPixeles(mem, c, px6[i]));
    assert(antes.every((b, i) => b === despues[i]),
        `la banda por píxeles no debe cambiar si el tamaño en pantalla no cambia (${antes.join('/')} → ${despues.join('/')})`);
    console.log(`OK: con tamaño en píxeles, las 6 conservan su banda al entrar 10 teselas más (${antes.join('/')})`);
}

// ── ESCENARIO 2: cámara quieta ⇒ banda idéntica, remuestreo tras remuestreo
//
// Lo que de verdad hacía "morir" zonas quietas era la banda cambiando SIN que
// cambiara el tamaño (el denominador del ranking). Con la banda como función
// pura del tamaño, el mismo tamaño da siempre la misma banda.
{
    let cambios = 0;
    let anterior = bandaPorPixeles(null, 'x', PX_CERCA);
    for (let k = 0; k < 40; k++) {
        const b = bandaPorPixeles(null, 'x', PX_CERCA);
        if (b !== anterior) cambios++;
        anterior = b;
    }
    assert(cambios === 0, `con el mismo tamaño la banda no puede cambiar, y cambió ${cambios} veces`);
    console.log('OK: 40 remuestreos con la cámara quieta → cero cambios de banda (la banda es función pura del tamaño)');
}

// ── ESCENARIO 3: alejarse de verdad SÍ debe bajar de banda ─────────────
{
    const mem = new Map();
    const recorrido = [95, 74, 56, 45, 33, 22, 17, 11, 6];
    const bandas = recorrido.map((px) => bandaPorPixeles(mem, 'viaje', px));
    assert(bandas[0] === 'cerca' && bandas.at(-1) === 'lejos',
        `alejarse debe llevar de cerca a lejos, y dio ${bandas.join('/')}`);
    // monótona: nunca vuelve a subir mientras el tamaño solo baja
    const orden = { cerca: 2, medio: 1, lejos: 0 };
    for (let i = 1; i < bandas.length; i++) {
        assert(orden[bandas[i]] <= orden[bandas[i - 1]], `la banda subió mientras el tamaño bajaba: ${bandas.join('/')}`);
    }
    console.log(`OK: alejarse baja de banda monótonamente (${recorrido.join('→')} px ⇒ ${bandas.join('/')})`);
}

// ── El desempate del orden: mismas teselas ⇒ mismo orden, siempre ───────
{
    const teselas = [
        { x: 5, y: 9, d: 0.25 }, { x: 7, y: 9, d: 0.25 },
        { x: 6, y: 8, d: 0.25 }, { x: 6, y: 10, d: 0.25 },
        { x: 6, y: 9, d: 0.0 },
    ];
    const ordenar = (a) => a.slice().sort((p, q) => (p.d - q.d) || (p.x - q.x) || (p.y - q.y))
        .map((t) => `${t.x},${t.y}`).join(' ');
    const esperado = ordenar(teselas);
    for (const perm of [[4, 3, 2, 1, 0], [1, 0, 4, 2, 3], [2, 4, 0, 3, 1]]) {
        assert(ordenar(perm.map((i) => teselas[i])) === esperado,
            'el desempate por (x,y) debe dar el mismo orden sea cual sea el orden de entrada');
    }
    console.log(`OK: con desempate por (x,y), 4 teselas empatadas dan siempre el mismo orden (${esperado})`);
}

console.log('banda_estable.check.mjs: OK — la banda ya no depende de cuántas teselas haya en la lista');

// ── ESCENARIO 4: la banda sale del ÁRBOL, y por eso se usan las tres ────
// Con el ancho de TESELA como métrica, una tesela de 300-2400 px daba siempre
// CERCA y la banda LEJOS no se activaba jamás. Con el tamaño del árbol, el
// mismo recorrido de zoom recorre las tres bandas.
{
    const banda = (px) => (px >= PX_CERCA ? 'cerca' : px >= PX_MEDIO ? 'medio' : 'lejos');
    // Teselas tal como salen en los logs del usuario, a z17 (287 m de lado).
    const teselasZ17 = [2403, 1000, 500, 300, 160];
    const bandasZ17 = teselasZ17.map((t) => banda(pxPorArbol(t, 17)));
    assert(new Set(bandasZ17).size === 3,
        `el recorrido de teselas de z17 debe tocar las TRES bandas, y dio ${bandasZ17.join('/')}`);
    console.log(`OK: teselas z17 de ${teselasZ17.join('/')} px → árboles de ${teselasZ17.map((t) => pxPorArbol(t, 17).toFixed(0)).join('/')} px → ${bandasZ17.join('/')}`);

    // Con la métrica vieja (ancho de tesela contra umbrales de pantalla) todas
    // caían en CERCA — que es justo lo que el log mostraba.
    const ladoRef = Math.min(1080, Math.max(320, Math.min(1773, 941)));
    const bandaVieja = (pxTesela) => (pxTesela >= 0.35 * ladoRef ? 'cerca' : pxTesela >= 0.12 * ladoRef ? 'medio' : 'lejos');
    const viejas = teselasZ17.map(bandaVieja);
    assert(viejas.filter((b) => b === 'lejos').length === 0,
        'con la métrica vieja no debería salir ni una LEJOS — si sale, esta prueba no mide el bug reportado');
    console.log(`OK: confirmado — con el ancho de TESELA las mismas cinco daban ${viejas.join('/')}: cero sprites, todo geometría 3D`);

    // Y al alejarse (chunk z15, teselas de 1149 m) casi todo pasa a sprite.
    const bandasZ15 = [2866, 1214, 700, 400].map((t) => banda(pxPorArbol(t, 15)));
    assert(bandasZ15.filter((b) => b === 'lejos').length >= 2,
        `alejándose a chunks z15 la mayoría debe ser sprite, y dio ${bandasZ15.join('/')}`);
    console.log(`OK: a z15 (teselas de 1149 m) el mismo rango da ${bandasZ15.join('/')} — los sprites por fin se usan`);
}

// ── ESCENARIO 5: el reparto de presupuesto por ÁREA en pantalla ────────
// Dos teselas vecinas a la misma distancia real deben recibir el MISMO cupo
// aunque una esté más centrada que la otra. Con el peso por rango no era así,
// y esa diferencia es la costura visible entre chunks contiguos.
{
    // dos teselas con el mismo tamaño en pantalla, en puestos muy separados
    const teselas = [
        { px: 400, rango: 0 },
        { px: 120, rango: 1 },
        { px: 120, rango: 14 }, // misma px que la anterior, muy lejos en el ranking
    ];
    const reparte = (pesos) => {
        const suma = pesos.reduce((a, b) => a + b, 0);
        return pesos.map((w) => w / suma);
    };
    const porArea = reparte(teselas.map((t) => t.px));
    assert(Math.abs(porArea[1] - porArea[2]) < 1e-9,
        `dos teselas del mismo tamaño en pantalla deben recibir el mismo cupo, y dieron ${porArea[1]} vs ${porArea[2]}`);
    console.log('OK: dos teselas del mismo tamaño en pantalla reciben el mismo cupo, estén donde estén en el ranking');

    const porRango = reparte(teselas.map((t) => 1 / Math.sqrt(t.rango + 1)));
    assert(Math.abs(porRango[1] - porRango[2]) > 0.05,
        'con peso por rango deberían discrepar — si no, esta prueba no mide la costura reportada');
    console.log(`OK: confirmado — con peso por rango recibían ${(porRango[1] * 100).toFixed(1)}% vs ${(porRango[2] * 100).toFixed(1)}%: esa es la costura entre chunks vecinos`);

    // Y la densidad POR PÍXEL debe quedar plana, que es la definición de
    // "no se nota dónde acaba un chunk y empieza otro".
    // Monotonía: más grande en pantalla ⇒ nunca menos cupo. Es lo que evita
    // la costura entre chunks vecinos, y aguanta aunque el peso no sea el
    // área exacta.
    for (let i = 1; i < teselas.length; i++) {
        if (teselas[i].px <= teselas[i - 1].px) {
            assert(porArea[i] <= porArea[i - 1] + 1e-12,
                'una tesela más chica en pantalla no puede recibir más cupo que una más grande');
        }
    }
    console.log('OK: el cupo es monótono en el tamaño en pantalla — sin costuras entre chunks vecinos');

    // Robustez ante un `px` de pliegue: con peso lineal + tope, una tesela
    // disparatada no puede dejar al resto en el mínimo.
    const conPliegue = reparte([189, 189, Math.min(21534, 1500 * 2)].map((v) => Math.max(1, v)));
    assert(conPliegue[0] > 0.02,
        `con peso lineal y tope, una tesela de pliegue no debe dejar al resto sin presupuesto (le quedó ${(conPliegue[0] * 100).toFixed(1)}%)`);
    const cuadratico = reparte([189, 189, 21534].map((v) => v ** 2));
    assert(cuadratico[0] < 0.001,
        'con peso cuadrático y sin tope el resto debería quedarse sin nada — si no, esta prueba no mide la regresión');
    console.log(`OK: confirmado — con px² sin tope el resto se quedaba con ${(cuadratico[0] * 100).toFixed(3)}% del presupuesto (de ahí los 30 chunks con cupo=20); con px lineal y tope le queda ${(conPliegue[0] * 100).toFixed(1)}%`);
}
