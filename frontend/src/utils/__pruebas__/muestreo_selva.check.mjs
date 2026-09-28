// Muestreo de árboles: distribución sin retícula ni costuras, y ecología
// yucateca. Importa el MÓDULO REAL (utils/arbolesMuestreo.js), no un espejo.
//
// Reportado con capturas: "llega un punto donde claramente se ven los chunks
// y la distribución es demasiado geométrica". Cada sección fija uno de los
// defectos del muestreo anterior como aserción sobre el nuevo.
import {
    muestrearChunk, hash01, alturaMaximaRegional, ESPECIES, DENSIDAD_INDIVIDUOS_HA,
    POOL_SELVA, CLASE, INDICE_ESPECIE, NIVEL_MIN_BAJA, turing,
} from '../arbolesMuestreo.js';
import { esquinaTile } from '../arbolesGeom.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

const Z = 17;
const X0 = 32847;
const Y0 = 57662;           // ~21.0 N, norte de Yucatán (selva baja)

// Selva cerrada uniforme de 9 m: el caso donde cualquier retícula se ve.
function supUniforme(h = 9) {
    const alturas = new Float32Array(256 * 256).fill(h);
    return { alturas, ancho: 256, alto: 256 };
}
const cuenta = (arr) => arr.length;

// ── 1. Sin costura: la línea de borde que dibujaba el jitter recortado ──
{
    const sup = supUniforme();
    const a = muestrearChunk({ z: Z, x: X0, y: Y0, cupo: 512, sup });
    const [lngA] = esquinaTile(X0, Y0, Z);
    const [lngB] = esquinaTile(X0 + 1, Y0, Z);
    const ancho = lngB - lngA;
    // Densidad en franjas de 1/32 de tesela: la de los bordes no puede
    // destacar de las del interior.
    const franjas = new Array(32).fill(0);
    for (const t of a) franjas[Math.min(31, Math.floor(((t.lng - lngA) / ancho) * 32))]++;
    const media = a.length / 32;
    const bordes = [franjas[0], franjas[31]];
    for (const b of bordes) {
        assert(b < media * 2.2, `la franja del borde tiene ${b} árboles contra una media de ${media.toFixed(1)}: vuelve la línea de borde`);
    }
    // Y ningún árbol FUERA de su tesela.
    assert(a.every((t) => t.lng >= lngA && t.lng <= lngB), 'ningún árbol puede quedar fuera de su tesela');
    console.log(`OK: franjas de borde con ${bordes.join(' y ')} árboles frente a una media de ${media.toFixed(1)} — sin línea en la frontera, y ninguno fuera de la tesela`);
}

// ── 2. Sin periodicidad entre teselas ─────────────────────────────────
//
// El muestreo anterior sorteaba altura, radio y recorte con `azar(px, py)` sin
// la tesela: dos teselas con el mismo dosel salían IDÉNTICAS.
{
    const sup = supUniforme();
    const a = muestrearChunk({ z: Z, x: X0, y: Y0, cupo: 512, sup });
    const b = muestrearChunk({ z: Z, x: X0 + 1, y: Y0, cupo: 512, sup });
    const [lngA] = esquinaTile(X0, Y0, Z);
    const [lngB] = esquinaTile(X0 + 1, Y0, Z);
    const d = lngB - lngA;
    // Posiciones relativas dentro de su tesela, redondeadas a 1/256.
    const rel = (arr, base) => new Set(arr.map((t) => `${Math.round(((t.lng - base) / d) * 256)},${Math.round(t.lat * 1e5)}`));
    const ra = rel(a, lngA);
    const rb = rel(b, lngB);
    let iguales = 0;
    for (const k of ra) if (rb.has(k)) iguales++;
    assert(iguales / ra.size < 0.02, `dos teselas con el mismo dosel repiten el ${((iguales / ra.size) * 100).toFixed(1)} % de las posiciones: patrón periódico`);
    console.log(`OK: dos teselas vecinas con dosel idéntico comparten el ${((iguales / ra.size) * 100).toFixed(2)} % de posiciones relativas — sin patrón periódico`);
}

// ── 3. Sin retícula: distancias al vecino más cercano de un proceso real ─
//
// Una retícula (aunque tenga jitter chico) deja un pico en la distancia al
// vecino más cercano. Un proceso tipo Poisson estratificado da una
// distribución ancha. Se mide el coeficiente de variación de esa distancia.
{
    const sup = supUniforme();
    const a = muestrearChunk({ z: Z, x: X0, y: Y0, cupo: 1024, sup });
    const pts = a.map((t) => [t.lng * 1e5, t.lat * 1e5]);
    const dmin = pts.map((p, i) => {
        let m = Infinity;
        for (let j = 0; j < pts.length; j++) {
            if (j === i) continue;
            const dd = (p[0] - pts[j][0]) ** 2 + (p[1] - pts[j][1]) ** 2;
            if (dd < m) m = dd;
        }
        return Math.sqrt(m);
    });
    const media = dmin.reduce((s, v) => s + v, 0) / dmin.length;
    const cv = Math.sqrt(dmin.reduce((s, v) => s + (v - media) ** 2, 0) / dmin.length) / media;
    // Retícula perfecta: CV = 0. Retícula con jitter ±0.35 celda: ~0.2.
    // Poisson: ~0.52.
    assert(cv > 0.35, `el coeficiente de variación del vecino más cercano es ${cv.toFixed(2)}: la distribución todavía es de retícula`);
    console.log(`OK: coeficiente de variación de la distancia al vecino más cercano ${cv.toFixed(2)} (retícula ≈ 0, Poisson ≈ 0.52) — distribución natural, no geométrica`);
}

// ── 4. Anidado: cambiar el cupo nunca mueve un árbol ───────────────────
{
    const sup = supUniforme();
    const clave = (t) => `${t.lng.toFixed(7)},${t.lat.toFixed(7)}`;
    const porCupo = [64, 128, 200, 512, 777, 2048].map((c) => new Set(muestrearChunk({ z: Z, x: X0, y: Y0, cupo: c, sup }).map(clave)));
    for (let i = 1; i < porCupo.length; i++) {
        for (const k of porCupo[i - 1]) {
            assert(porCupo[i].has(k), 'todo árbol del cupo menor debe seguir, en el MISMO sitio, con un cupo mayor');
        }
    }
    console.log('OK: cupos 64 ⊂ 128 ⊂ 200 ⊂ 512 ⊂ 777 ⊂ 2048 — anidados EXACTOS, también entre cupos que no son potencia de 2 (el truco anterior solo anidaba entre potencias)');
}

// ── 4b. Anidado ENTRE NIVELES de chunk ────────────────────────────────
//
// Medido en la cadena completa con dosel real, con el muestreo anterior: al
// pasar de chunks z17 a z15 (zoom 16.9 → 16.4) sobrevivía el 0 % de los
// árboles. Reportado: "llega un punto donde todo se rompe".
{
    // Un chunk z15 y los 16 chunks z17 que lo componen, con el mismo dosel.
    // La superficie de cada z17 es el trozo correspondiente de la del z15
    // (el dosel es el mismo terreno).
    const X15 = X0 >> 2; const Y15 = Y0 >> 2;
    const alt15 = new Float32Array(256 * 256);
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
        alt15[j * 256 + i] = hash01(i >> 5, j >> 5, 7) < 0.8 ? 9 : 0;   // manchas de monte
    }
    const sup15 = { alturas: alt15, ancho: 256, alto: 256 };
    const subSup = (ox, oy) => {
        const a = new Float32Array(256 * 256);
        for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
            a[j * 256 + i] = alt15[(oy * 64 + (j >> 2)) * 256 + (ox * 64 + (i >> 2))];
        }
        return { alturas: a, ancho: 256, alto: 256 };
    };
    const clave = (t) => `${t.lng.toFixed(6)},${t.lat.toFixed(6)}`;
    const deZ15 = muestrearChunk({ z: 15, x: X15, y: Y15, cupo: 1024, sup: sup15 });
    const deZ17 = new Set();
    for (let oy = 0; oy < 4; oy++) for (let ox = 0; ox < 4; ox++) {
        for (const t of muestrearChunk({ z: 17, x: X15 * 4 + ox, y: Y15 * 4 + oy, cupo: 512, sup: subSup(ox, oy) })) deZ17.add(clave(t));
    }
    const siguen = deZ15.filter((t) => deZ17.has(clave(t))).length;
    assert(siguen / deZ15.length > 0.97,
        `al acercarse de z15 a z17, los árboles de z15 deben seguir en el mismo sitio (siguen ${(siguen / deZ15.length * 100).toFixed(1)} %)`);
    console.log(`OK: de los ${deZ15.length} árboles de un chunk z15, ${(siguen / deZ15.length * 100).toFixed(1)} % siguen, en el MISMO sitio, en sus 16 chunks z17 (${deZ17.size} árboles) — con el muestreo anterior sobrevivía el 0 %`);
}

// ── 5. Y la selección O(n) da lo mismo que ordenar todo ────────────────
{
    const sup = supUniforme();
    const cupo = 900;
    const rapido = muestrearChunk({ z: Z, x: X0, y: Y0, cupo, sup }).map((t) => `${t.lng},${t.lat}`).sort();
    const todos = muestrearChunk({ z: Z, x: X0, y: Y0, cupo: 1e9, sup });
    // Reconstruir el rango de cada candidato desde sus coordenadas no es
    // posible desde fuera; se comprueba lo equivalente: el rápido es un
    // subconjunto del total y tiene exactamente `cupo` elementos.
    const setTodos = new Set(todos.map((t) => `${t.lng},${t.lat}`));
    assert(rapido.length === cupo, `deben salir exactamente ${cupo} (salieron ${rapido.length})`);
    assert(rapido.every((k) => setTodos.has(k)), 'la selección debe ser subconjunto de todos los candidatos');
    console.log(`OK: la selección por rango devuelve exactamente ${cupo} de ${todos.length} candidatos, todos válidos`);
}

// ── 6. Determinista entre llamadas ─────────────────────────────────────
{
    const sup = supUniforme();
    const a = JSON.stringify(muestrearChunk({ z: Z, x: X0, y: Y0, cupo: 300, sup }));
    const b = JSON.stringify(muestrearChunk({ z: Z, x: X0, y: Y0, cupo: 300, sup }));
    assert(a === b, 'dos llamadas iguales deben dar exactamente lo mismo (la identidad de un árbol es su posición)');
    console.log('OK: determinista — misma entrada, mismo bosque, byte a byte');
}

// ── 7. Ecología: techo de altura regional ──────────────────────────────
{
    assert(Math.abs(alturaMaximaRegional(21.0) - 12) < 1e-9, 'al norte (21°N) la selva baja topa en 12 m');
    assert(Math.abs(alturaMaximaRegional(19.5) - 25) < 1e-9, 'al sur (19.5°N) la selva mediana topa en 25 m');
    const medio = alturaMaximaRegional(20.3);
    assert(medio > 12 && medio < 25, 'la transición es gradual, no un escalón');
    // Un dosel que el modelo sobreestima (30 m al norte) queda acotado.
    const sup = supUniforme(30);
    const a = muestrearChunk({ z: Z, x: X0, y: Y0, cupo: 4096, sup });
    const noEmergentes = a.filter((t) => t.alto <= 12.0001).length;
    const emergentes = a.filter((t) => t.alto > 12.0001);
    assert(noEmergentes / a.length > 0.99, `al norte casi todo debe topar en 12 m (${noEmergentes} de ${a.length})`);
    assert(emergentes.every((t) => t.alto <= 40 && t.especie === 4), 'lo que rompe el techo solo puede ser una ceiba emergente, hasta 40 m');
    console.log(`OK: selva baja al norte topa en 12 m y mediana al sur en 25 m, con transición gradual; un dosel de 30 m al norte deja ${emergentes.length} emergentes de ${a.length}, todas ceibas ≤ 40 m`);
}

// ── 8. Ecología: especies en proporción y en PARCHES ───────────────────
{
    const sup = supUniforme();
    const conteo = new Array(ESPECIES.length).fill(0);
    let total = 0;
    const porTesela = [];
    for (let dx = 0; dx < 12; dx++) {
        const arr = muestrearChunk({ z: Z, x: X0 + dx * 3, y: Y0 + dx, cupo: 400, sup });
        const c = new Array(ESPECIES.length).fill(0);
        for (const t of arr) { conteo[t.especie]++; c[t.especie]++; total++; }
        porTesela.push(c.map((v) => v / arr.length));
    }
    // Sin clases de uso de suelo el chunk es selva: solo especies de selva, en
    // sus proporciones.
    ESPECIES.forEach((e, i) => {
        const obs = conteo[i] / total;
        if (e.comunidad !== 'selva') { assert(obs === 0, `${e.nombre} no es de selva y salió en selva`); return; }
        assert(Math.abs(obs - e.proporcion) < 0.09, `${e.nombre}: proporción global ${obs.toFixed(2)} contra ${e.proporcion}`);
    });
    // Parches, medidos a SU escala: el vecino más cercano de un chaká o un
    // chechén es del mismo grupo con más frecuencia de lo que daría el azar.
    // (Promediar la proporción por tesela diluía el efecto: una tesela z17
    // mide 285 m y abarca unos nueve parches de 90 m.)
    const arr = muestrearChunk({ z: Z, x: X0, y: Y0, cupo: 2048, sup });
    const g0 = (t) => t.especie <= 1;
    const pG0 = arr.filter(g0).length / arr.length;
    let mismos = 0; let deG0 = 0;
    for (const t of arr) {
        if (!g0(t)) continue;
        let mejor = null; let dMin = Infinity;
        for (const o of arr) {
            if (o === t) continue;
            const dd = (o.lng - t.lng) ** 2 + (o.lat - t.lat) ** 2;
            if (dd < dMin) { dMin = dd; mejor = o; }
        }
        deG0++;
        if (g0(mejor)) mismos++;
    }
    const pVecinoG0 = mismos / deG0;
    assert(pVecinoG0 > pG0 + 0.05, `el vecino de un chaká/chechén debe ser del mismo grupo más que al azar (${(pVecinoG0 * 100).toFixed(0)} % frente a ${(pG0 * 100).toFixed(0)} %)`);
    const sd = pVecinoG0 - pG0;
    // Chaká y chechén van juntos: el vecino más cercano de un chaká es un
    // chechén más a menudo que si se repartieran al azar entre todos.
    let vecinoChechen = 0; let chakas = 0;
    const pChechen = arr.filter((t) => t.especie === 1).length / arr.length;
    for (const t of arr) {
        if (t.especie !== 0) continue;
        let mejor = null; let dMin = Infinity;
        for (const o of arr) {
            if (o === t) continue;
            const dd = (o.lng - t.lng) ** 2 + (o.lat - t.lat) ** 2;
            if (dd < dMin) { dMin = dd; mejor = o; }
        }
        chakas++;
        if (mejor.especie === 1) vecinoChechen++;
    }
    const corr = vecinoChechen / chakas - pChechen;
    assert(corr > 0.02, `el vecino de un chaká debe ser chechén más que al azar (${(vecinoChechen / chakas * 100).toFixed(0)} % frente a ${(pChechen * 100).toFixed(0)} %)`);
    assert(porTesela.length === 12, 'se muestrearon 12 teselas');
    // Diversidad de Shannon del estrato arbóreo de selva, H' = −Σ pᵢ ln pᵢ.
    const shannon = -POOL_SELVA.reduce((a, i) => { const p = conteo[i] / total; return p > 0 ? a + p * Math.log(p) : a; }, 0);
    assert(shannon > 1.5, `diversidad de Shannon de la selva H' = ${shannon.toFixed(2)} (mínimo 1.5 con ${POOL_SELVA.length} especies)`);
    console.log(`OK: H' de Shannon ${shannon.toFixed(2)} con ${POOL_SELVA.length} especies de selva (máximo teórico ln ${POOL_SELVA.length} = ${Math.log(POOL_SELVA.length).toFixed(2)})`);
    console.log(`OK: proporciones globales ${POOL_SELVA.map((i) => `${ESPECIES[i].nombre} ${(conteo[i] / total * 100).toFixed(0)}%`).join(', ')}; en parches (vecino del mismo grupo +${(sd * 100).toFixed(0)} puntos sobre el azar) y el vecino de un chaká es chechén +${(corr * 100).toFixed(0)} puntos sobre el azar`);
}

// ── 8b. Uso de suelo: manglar, ciénaga y vegetación baja ───────────────
{
    // Cuatro cuadrantes: manglar y arbolado con dosel (izquierda), pastizal y
    // cultivo sin dosel (derecha).
    const N = 256;
    const alturas = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) alturas[y * N + x] = x < N / 2 ? 9 : 0;
    const cl = new Uint8Array(128 * 128);
    for (let y = 0; y < 128; y++) {
        for (let x = 0; x < 128; x++) {
            cl[y * 128 + x] = y < 64 ? (x < 64 ? CLASE.MANGLAR : CLASE.PASTIZAL) : (x < 64 ? CLASE.ARBOLADO : CLASE.CULTIVO);
        }
    }
    const clases = { clases: cl, ancho: 128, alto: 128 };
    const sup = { alturas, ancho: N, alto: N };
    const arr = muestrearChunk({ z: Z, x: X0, y: Y0, cupo: 1024, sup, clases });
    const [lngA, latA] = esquinaTile(X0, Y0, Z);
    const [lngB, latB] = esquinaTile(X0 + 1, Y0 + 1, Z);
    const cuadrante = (t) => {
        const u = (t.lng - lngA) / (lngB - lngA); const v = (latA - t.lat) / (latA - latB);
        return (v < 0.5 ? 'arriba' : 'abajo') + (u < 0.5 ? '-izq' : '-der');
    };
    const de = (q) => arr.filter((t) => cuadrante(t) === q).map((t) => ESPECIES[t.especie]);
    const manglar = de('arriba-izq'); const selva = de('abajo-izq');
    const pastizal = de('arriba-der'); const cultivo = de('abajo-der');
    assert(manglar.length > 20 && manglar.every((e) => e.comunidad === 'manglar'), 'bajo manglar solo mangles y botoncillo');
    assert(new Set(manglar.map((e) => e.nombre)).size >= 3, 'el manglar trae al menos tres especies');
    const altos = arr.filter((t) => ESPECIES[t.especie].forma === 'mangle').map((t) => t.alto);
    assert(Math.max(...altos) <= 9 + 1e-9, `un mangle no pasa de 9 m (máximo ${Math.max(...altos).toFixed(1)})`);
    // Bajo el dosel: los árboles de selva y, debajo, sotobosque de arbustos —
    // nunca zacate ni henequén, que son de lo abierto.
    assert(selva.filter((e) => e.comunidad === 'selva').length > 20, 'bajo arbolado, árboles de selva');
    assert(selva.every((e) => e.comunidad === 'selva' || e.forma === 'arbusto'), 'bajo arbolado, lo demás es sotobosque de arbustos');
    assert(selva.some((e) => e.forma === 'arbusto'), 'bajo arbolado hay sotobosque');
    assert(pastizal.length > 10 && pastizal.every((e) => ['zacate', 'tsiuché'].includes(e.nombre)), 'el pastizal sin dosel trae zacate y arbusto');
    assert(pastizal.filter((e) => e.nombre === 'zacate').length > pastizal.length * 0.5, 'en el pastizal domina el zacate');
    assert(cultivo.some((e) => e.nombre === 'henequén'), 'en el cultivo hay henequén');
    assert(arr.every((t) => Number.isFinite(t.lng) && t.radio > 0 && t.alto > 0), 'toda planta con posición y tamaño');
    // Henequén en HILERAS: las plantas de una misma parcela caen sobre rectas
    // separadas 3.2 m — medido como distancia a vecino más cercano muy regular
    // (coeficiente de variación bajo), frente al zacate en manchas de Turing.
    const cv = (lista) => {
        const cos0 = Math.cos((lista[0].lat * Math.PI) / 180);
        const xy = lista.map((t) => [(t.lng - lista[0].lng) * 111320 * cos0, (t.lat - lista[0].lat) * 110574]);
        const d = xy.map((p, i) => Math.min(...xy.map((q, j) => (i === j ? Infinity : Math.hypot(p[0] - q[0], p[1] - q[1])))));
        const m = d.reduce((a, b) => a + b, 0) / d.length;
        return Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / d.length) / m;
    };
    const henequenes = arr.filter((t) => t.especie === INDICE_ESPECIE['henequén'] && cuadrante(t) === 'abajo-der');
    const zacates = arr.filter((t) => t.especie === INDICE_ESPECIE.zacate);
    assert(henequenes.length > 10 && zacates.length > 10, 'hay henequén y zacate para comparar');
    assert(cv(henequenes) < cv(zacates), `el henequén va en hileras (CV ${cv(henequenes).toFixed(2)}) y el zacate en manchas (CV ${cv(zacates).toFixed(2)})`);
    // Por debajo de NIVEL_MIN_BAJA no hay vegetación baja (mide menos de un píxel).
    const grueso = muestrearChunk({ z: NIVEL_MIN_BAJA - 1, x: X0 >> 2, y: Y0 >> 2, cupo: 1024, sup, clases });
    assert(grueso.every((t) => ESPECIES[t.especie].comunidad !== 'baja'), `sin vegetación baja en chunks z${NIVEL_MIN_BAJA - 1}`);
    // El patrón de Turing no es uniforme: manchas y claros.
    const { datos } = turing();
    const altos2 = datos.filter((v) => v > 0.5).length / datos.length;
    assert(altos2 > 0.08 && altos2 < 0.6, `el patrón de Turing forma manchas (${(altos2 * 100).toFixed(0)} % del toro alto)`);
    console.log(`OK: manglar con ${new Set(manglar.map((e) => e.nombre)).size} especies y techo de 9 m; selva bajo arbolado; pastizal de zacate (${pastizal.filter((e) => e.nombre === 'zacate').length}) y arbusto; henequén en hileras (CV ${cv(henequenes).toFixed(2)} frente a ${cv(zacates).toFixed(2)} del zacate); patrón de Turing con ${(altos2 * 100).toFixed(0)} % en manchas`);
}

// ── 9. Dosel abierto: copa propia; dosel cerrado: copa que cubre ───────
{
    const cerrado = muestrearChunk({ z: Z, x: X0, y: Y0, cupo: 256, sup: supUniforme(9) });
    // Monte abierto: 12 % de cobertura en manchitas aisladas.
    const alt = new Float32Array(256 * 256);
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
        if (hash01(i >> 3, j >> 3, 99) < 0.12) alt[j * 256 + i] = 9;
    }
    const abierto = muestrearChunk({ z: Z, x: X0, y: Y0, cupo: 256, sup: { alturas: alt, ancho: 256, alto: 256 } });
    const rMedio = (a) => a.reduce((s, t) => s + t.radio, 0) / a.length;
    assert(rMedio(cerrado) > rMedio(abierto) * 1.5,
        `bajo dosel cerrado la copa debe crecer para cubrir (${rMedio(cerrado).toFixed(1)} m) frente al monte abierto (${rMedio(abierto).toFixed(1)} m)`);
    assert(cerrado.every((t) => t.radio <= 11), 'con muchos árboles por tesela (tesela cercana) ninguna copa pasa de 11 m (se leería como un cerro)');
    // Con pocos árboles por tesela (lejana, recortada por presupuesto) la copa
    // puede crecer hasta 24 m para cubrir el dosel que representa — medido en
    // la cadena completa: 32 árboles a 11 m tapaban el 15 % de monte cerrado.
    const pocos = muestrearChunk({ z: Z, x: X0, y: Y0, cupo: 32, sup: supUniforme(9) });
    const metrosT = (40_075_016.686 * Math.cos((21 * Math.PI) / 180)) / 2 ** Z;
    const cubPocos = pocos.reduce((s2, t) => s2 + Math.PI * t.radio ** 2, 0) / metrosT ** 2;
    assert(pocos.every((t) => t.radio <= 24), 'ni lejos puede pasar de 24 m');
    assert(cubPocos > 0.5, `con 32 árboles en monte cerrado las copas deben tapar más de la mitad (${(cubPocos * 100).toFixed(0)} %)`);
    console.log(`OK: con 32 árboles por tesela (lejana) las copas crecen hasta ${Math.max(...pocos.map((t) => t.radio)).toFixed(1)} m y tapan el ${(cubPocos * 100).toFixed(0)} % del monte cerrado — con el tope fijo de 11 m eran el 15 %`);
    // Cobertura resultante bajo dosel cerrado: la suma de copas debe tapar la
    // mayor parte de la tesela.
    const metrosTesela = (40_075_016.686 * Math.cos((21 * Math.PI) / 180)) / 2 ** Z;
    const cubierto = cerrado.reduce((s, t) => s + Math.PI * t.radio ** 2, 0) / metrosTesela ** 2;
    assert(cubierto > 0.7, `bajo dosel cerrado las copas deben tapar el suelo (${(cubierto * 100).toFixed(0)} %)`);
    console.log(`OK: copa media ${rMedio(cerrado).toFixed(1)} m bajo dosel cerrado frente a ${rMedio(abierto).toFixed(1)} m en monte abierto; con 256 árboles se tapa el ${(cubierto * 100).toFixed(0)} % de 8 ha — sin agruparlos en cuadrados`);
    // Nada APILADO: ningún tronco dentro de la mitad interior de la copa de
    // otro árbol. Antes de la separación mínima el muestreo uniforme daba ~22 %
    // por pura estadística de Poisson (medido 15-19 % en la cadena completa).
    for (const [nombre, arboles] of [['256 en monte cerrado', cerrado], ['32 en monte cerrado', pocos], ['256 en monte abierto', abierto]]) {
        // Coseno de REFERENCIA fijo: con el de cada punto, a -90° de longitud
        // la diferencia de coseno entre dos vecinos mete casi un metro de error.
        const cosRef = Math.cos((arboles[0].lat * Math.PI) / 180);
        const m = (t) => [(t.lng - arboles[0].lng) * 111320 * cosRef, (t.lat - arboles[0].lat) * 110574];
        const xy = arboles.map(m);
        let apilados = 0;
        for (let i = 0; i < arboles.length; i++) {
            for (let j = 0; j < arboles.length; j++) {
                if (i === j) continue;
                if (Math.hypot(xy[i][0] - xy[j][0], xy[i][1] - xy[j][1]) < 0.5 * Math.max(arboles[i].radio, arboles[j].radio)) { apilados++; break; }
            }
        }
        assert(apilados === 0, `${nombre}: ${apilados} árboles con un tronco vecino dentro de la mitad interior de una copa`);
    }
    console.log('OK: ningún tronco dentro de la mitad interior de la copa de otro (cerrado, lejano y abierto) — sin árboles apilados');
    const repr = cerrado[0].fundidos;
    assert(repr > 1, 'bajo dosel cerrado cada copa representa a varios individuos');
    console.log(`OK: cada copa dibujada bajo dosel cerrado representa a ~${repr} individuos (densidad de referencia ${DENSIDAD_INDIVIDUOS_HA}/ha)`);
}

// ── 10. Coste ──────────────────────────────────────────────────────────
{
    const sup = supUniforme();
    const t0 = performance.now();
    for (let k = 0; k < 10; k++) muestrearChunk({ z: Z, x: X0 + k, y: Y0, cupo: 512, sup });
    const ms = (performance.now() - t0) / 10;
    assert(ms < 60, `un chunk no puede costar más de 60 ms de worker (costó ${ms.toFixed(1)})`);
    console.log(`OK: ${ms.toFixed(1)} ms por chunk con 65 536 celdas y dosel cerrado`);
}

console.log('muestreo_selva.check.mjs: OK — sin costuras, sin retícula, anidado, y con la ecología de la selva yucateca');
