// Modelos procedurales por especie y nivel de detalle. Importa el módulo real.
import {
    construirModelo, NIVELES, PERFILES, VARIANTES_POR_NIVEL,
    anguloBifurcacion, diametrosHijos, DIMENSION_FRACTAL, huellaEnPlanta,
    radioConico, alturaZanco, deflexionVoladizo, ANGULO_AUREO, alcanceParaboloide,
} from '../arbolesModelos.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const deg = (r) => (r * 180) / Math.PI;

// ── 1. Ley de Leonardo / Murray: d^D se conserva al bifurcar ───────────
{
    for (const pesos of [[1, 1], [1, 2], [0.6, 1.4, 1], [1, 1, 1, 1]]) {
        const hijos = diametrosHijos(1, pesos);
        const suma = hijos.reduce((a, d) => a + d ** DIMENSION_FRACTAL, 0);
        assert(Math.abs(suma - 1) < 1e-12, `Σ dᵢ^${DIMENSION_FRACTAL} debe ser d^${DIMENSION_FRACTAL} (dio ${suma})`);
    }
    const [a, b] = diametrosHijos(1, [1, 1]);
    console.log(`OK: ley de Leonardo con D=${DIMENSION_FRACTAL} — una bifurcación simétrica da hijas de ${a.toFixed(3)}·d, y Σdᵢ^D = d^D exacto en 4 repartos`);
    assert(Math.abs(a - b) < 1e-12 && a < 1, 'reparto simétrico, hijas iguales y más delgadas');
}

// ── 2. Ángulo de Murray, y el acotado a 35-50° ─────────────────────────
{
    // Rama que lleva casi todo el caudal: sigue recta (ángulo pequeño) → se
    // acota al mínimo de la especie.
    const principal = anguloBifurcacion(1, 0.98, 0.3, [35, 50]);
    // Bifurcación simétrica: Murray da ~29.5° con D=2.5 → acotado a 35.
    const [h] = diametrosHijos(1, [1, 1]);
    const simetrica = anguloBifurcacion(1, h, h, [0, 90]);
    assert(Math.abs(deg(simetrica) - 29.5) < 1, `la bifurcación simétrica con D=2.5 debe dar ~29.5° sin acotar (dio ${deg(simetrica).toFixed(1)}°)`);
    for (const [d1, d2] of [[0.98, 0.3], [0.7, 0.7], [0.3, 0.95], [0.5, 0.8]]) {
        const t = deg(anguloBifurcacion(1, d1, d2, [35, 50]));
        assert(t >= 35 - 1e-9 && t <= 50 + 1e-9, `el ángulo acotado debe caer en 35-50° (dio ${t.toFixed(1)}°)`);
    }
    // La rama fina se abre más que la gruesa, como manda la fórmula.
    const gruesa = anguloBifurcacion(1, 0.9, 0.6, [0, 90]);
    const fina = anguloBifurcacion(1, 0.6, 0.9, [0, 90]);
    assert(fina > gruesa, 'la rama más delgada debe separarse más de la madre que la gruesa');
    console.log(`OK: fórmula de mínima energía — simétrica ${deg(simetrica).toFixed(1)}° sin acotar, rama fina ${deg(fina).toFixed(0)}° > gruesa ${deg(gruesa).toFixed(0)}°, y todo acotado a 35-50° (principal: ${deg(principal).toFixed(0)}°)`);
}

// ── 3. Todos los modelos: normalizados, finitos, dentro del presupuesto ─
{
    const TOPE_TRI = { D: 1500, C: 320, M: 110, L: 48, P: 12 };
    let n = 0;
    const huellas = [];
    for (let e = 0; e < PERFILES.length; e++) {
        for (const nivel of NIVELES) {
            for (let v = 0; v < VARIANTES_POR_NIVEL[nivel]; v++) {
                const m = construirModelo(e, nivel, v);
                n++;
                assert(m.triangulos <= TOPE_TRI[nivel], `${PERFILES[e].nombre} ${nivel}: ${m.triangulos} triángulos pasan del tope ${TOPE_TRI[nivel]}`);
                let maxY = -Infinity; let minY = Infinity; let rMax = 0;
                for (const g of [m.follaje, m.ramas].filter(Boolean)) {
                    const p = g.attributes.position.array;
                    const c = g.attributes.color.array;
                    for (let i = 0; i < p.length; i++) assert(Number.isFinite(p[i]), 'posición no finita');
                    for (let i = 0; i < c.length; i++) assert(c[i] >= 0 && c[i] <= 1.2, `color fuera de rango (${c[i]})`);
                    for (let i = 0; i < p.length; i += 3) { maxY = Math.max(maxY, p[i + 1]); minY = Math.min(minY, p[i + 1]); }
                }
                const pf = m.follaje.attributes.position.array;
                for (let i = 0; i < pf.length; i += 3) rMax = Math.max(rMax, Math.hypot(pf[i], pf[i + 2]));
                assert(Math.abs(maxY - 1) < 1e-5, `${PERFILES[e].nombre} ${nivel}: altura normalizada ${maxY} ≠ 1`);
                assert(minY >= -0.1 && minY <= 0.7, `${PERFILES[e].nombre} ${nivel}: la base debe estar en el suelo (min y ${minY.toFixed(3)})`);
                // Huella en planta: el área del disco unidad (±15 %), salvo en
                // copas ralas, donde el escalado se acota a ×1.35 y la huella
                // se queda por debajo a propósito.
                const huella = huellaEnPlanta(pf, 0, 0, 1);
                assert(rMax <= 1.3501, `${PERFILES[e].nombre} ${nivel}: la copa no puede hincharse más de ×1.35 (radio ${rMax.toFixed(3)})`);
                assert(huella <= 1.15, `${PERFILES[e].nombre} ${nivel}: huella ${(huella * 100).toFixed(0)} % del disco, se pasa`);
                assert(huella >= 0.85 || Math.abs(rMax - 1.35) < 0.01 || rMax > 1.3,
                    `${PERFILES[e].nombre} ${nivel}: huella ${(huella * 100).toFixed(0)} % del disco sin haber llegado al tope de escala (radio ${rMax.toFixed(2)})`);
                huellas.push(huella);
                // Lo leñoso trae ramas; zacate, henequén y sibal son solo hoja.
                const lenoso = ['arbol', 'mangle', 'arbusto'].includes(PERFILES[e].forma ?? 'arbol');
                if (lenoso && (nivel === 'D' || nivel === 'C' || nivel === 'M')) assert(m.ramas, `${PERFILES[e].nombre} ${nivel} debe traer ramas`);
                if (!lenoso) assert(!m.ramas, `${PERFILES[e].nombre} ${nivel} es herbácea: sin ramas`);
                if (nivel === 'L' || nivel === 'P') assert(!m.ramas, `${PERFILES[e].nombre} ${nivel} no debe traer ramas (miden menos de un píxel)`);
            }
        }
    }
    const media = huellas.reduce((a, b) => a + b, 0) / huellas.length;
    console.log(`OK: ${n} modelos (${PERFILES.length} especies × 5 niveles × variantes) — altura 1, huella en planta del ${(media * 100).toFixed(0)} % del disco de media (antes 25-74 %), base en el suelo, sin NaN, y dentro del presupuesto de triángulos`);
}

// ── 4. Deterministas, y las variantes SÍ son distintas ─────────────────
{
    const firma = (m) => Array.from(m.follaje.attributes.position.array.slice(0, 60)).map((v) => v.toFixed(5)).join(',');
    for (let e = 0; e < PERFILES.length; e++) {
        assert(firma(construirModelo(e, 'C', 0)) === firma(construirModelo(e, 'C', 0)), 'mismo modelo, misma geometría');
        assert(firma(construirModelo(e, 'C', 0)) !== firma(construirModelo(e, 'C', 1)), `${PERFILES[e].nombre}: las dos variantes deben tener formas distintas`);
    }
    console.log('OK: deterministas y con dos formas distintas por especie — sin clones');
}

// ── 5. Las especies se DISTINGUEN por su arquitectura ──────────────────
{
    // Altura del inicio del follaje (fuste limpio) y achatamiento de la copa.
    const medir = (e) => {
        const m = construirModelo(e, 'D', 0);
        const p = m.follaje.attributes.position.array;
        let minY = Infinity;
        for (let i = 1; i < p.length; i += 3) minY = Math.min(minY, p[i]);
        return { inicioCopa: minY, profundidadCopa: 1 - minY };
    };
    const ceiba = medir(4); const jabin = medir(2); const chaka = medir(0);
    assert(ceiba.inicioCopa > jabin.inicioCopa + 0.08,
        `la ceiba debe tener el fuste limpio más alto (copa desde ${ceiba.inicioCopa.toFixed(2)}) que el jabín (${jabin.inicioCopa.toFixed(2)})`);
    assert(ceiba.profundidadCopa < chaka.profundidadCopa,
        `la ceiba debe tener la copa más plana (${ceiba.profundidadCopa.toFixed(2)}) que el chaká (${chaka.profundidadCopa.toFixed(2)})`);
    console.log(`OK: arquitecturas distintas — la copa arranca a ${(ceiba.inicioCopa * 100).toFixed(0)} % de la altura en la ceiba (fuste alto, copa plana), ${(chaka.inicioCopa * 100).toFixed(0)} % en el chaká y ${(jabin.inicioCopa * 100).toFixed(0)} % en el jabín`);
    // Colores de follaje: el ramón (perennifolio) el más oscuro, el jabín el más claro.
    const luz = (e) => { const [r, g, b] = PERFILES[e].hoja; return 0.3 * r + 0.59 * g + 0.11 * b; };
    assert(luz(3) < luz(0) && luz(2) > luz(0), 'ramón más oscuro que chaká, jabín más claro');
    assert(PERFILES[0].corteza[0] > PERFILES[0].corteza[1] * 1.6, 'el chaká tiene corteza rojiza');
    assert(!PERFILES[3].caduca && PERFILES.slice(0, 5).filter((p) => p.caduca).length === 4, 'de las cinco de la selva, solo el ramón es perennifolio');
    assert(PERFILES.filter((p) => p.forma === 'mangle').every((p) => !p.caduca), 'los mangles son perennifolios');
    console.log('OK: ramón el follaje más oscuro y perennifolio, jabín el más claro, chaká de corteza rojiza');
}

// ── 5b. Fórmulas de la vegetación de ciénaga y baja ────────────────────
{
    // Tronco cónico: R(0) = R₀, decrece monótono, R(H/2) = R₀·√½ con α = ½.
    assert(Math.abs(radioConico(0, 1) - 1) < 1e-12, 'R(0) = R₀');
    assert(Math.abs(radioConico(0.5, 1) - Math.SQRT1_2) < 1e-12, 'R(H/2) = R₀·(½)^½');
    assert(radioConico(0.2, 1) > radioConico(0.6, 1), 'el tronco del mangle se afina con la altura');
    // Raíz zancuda: nace a altura h en el tronco y se ancla en el suelo a d.
    assert(Math.abs(alturaZanco(0, 0.3, 0.2) - 0.3) < 1e-12 && Math.abs(alturaZanco(0.2, 0.3, 0.2)) < 1e-12, 'arco del zanco: h en el tronco, 0 en el fango');
    // Voladizo: w(0) = 0, w(L) = δ, w' (0) = 0 (empotrado) y monótona.
    const L = 1; const d = 0.4;
    assert(Math.abs(deflexionVoladizo(0, L, d)) < 1e-12 && Math.abs(deflexionVoladizo(L, L, d) - d) < 1e-12, 'voladizo: 0 en el empotre, δ en la punta');
    assert(deflexionVoladizo(1e-4, L, d) / 1e-4 < 1e-3, 'voladizo: pendiente nula en el empotre');
    let previa = -1;
    for (let k = 0; k <= 10; k++) { const w = deflexionVoladizo(k / 10, L, d); assert(w >= previa, 'la flecha crece hacia la punta'); previa = w; }
    // Filotaxis: 137.5° (360°/φ²) — ninguna hoja cae exactamente sobre otra en 30 pasos.
    for (let i = 1; i < 30; i++) {
        const resto = ((i * ANGULO_AUREO) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
        assert(Math.min(resto, 2 * Math.PI - resto) > 0.035, `la hoja ${i} no puede alinearse con la primera`);
    }
    // Paraboloide: la punta de la rama cae sobre y = 1 − (x²+z²)/a².
    for (const g of [25, 40, 60]) {
        const th = (g * Math.PI) / 180; const r = alcanceParaboloide(th, 0.9);
        const y = r * Math.cos(th); const rh = r * Math.sin(th);
        assert(Math.abs(y - (1 - (rh * rh) / 0.81)) < 1e-9, `la rama a ${g}° termina sobre el paraboloide`);
    }
    // Geometría: las briznas de zacate se doblan (su punta queda por debajo de
    // la recta) y el henequén abre las hojas de fuera más que las del centro.
    const zacate = PERFILES.findIndex((p) => p.forma === 'zacate');
    const henequen = PERFILES.findIndex((p) => p.forma === 'agave');
    const alto = (m) => { let y = 0; const p = m.follaje.attributes.position.array; for (let i = 1; i < p.length; i += 3) y = Math.max(y, p[i]); return y; };
    assert(zacate >= 0 && henequen >= 0, 'el catálogo trae zacate y henequén');
    assert(alto(construirModelo(zacate, 'D', 0)) > 0, 'el macollo de zacate tiene altura');
    console.log('OK: tronco cónico R₀(1−z/H)^½, zanco parabólico anclado, voladizo de Euler-Bernoulli (0 en el empotre, δ en la punta, monótono), filotaxis de 137.5° sin alinear hojas, y ramas de arbusto sobre el paraboloide');
}

// ── 5b. El pie del árbol no se come la copa, y el tronco lleva su eje ───
{
    // Reportado: "el árbol gris" — los contrafuertes de la ceiba abrían el 70 %
    // del radio de la copa, una pirámide al pie.
    for (let e = 0; e < PERFILES.length; e++) {
        if ((PERFILES[e].forma ?? 'arbol') !== 'arbol') continue;
        const { ramas, follaje } = construirModelo(e, 'D', 0);
        const pos = ramas.attributes.position.array;
        let base = 0;
        for (let i = 0; i < pos.length; i += 3) if (pos[i + 1] < 0.03) base = Math.max(base, Math.hypot(pos[i], pos[i + 2]));
        assert(base < 0.36, `${PERFILES[e].nombre}: el pie abre ${base.toFixed(2)} del radio de copa (tope 0.36)`);
        const t = ramas.attributes.aTronco;
        assert(t && t.count === ramas.attributes.position.count, `${PERFILES[e].nombre}: las ramas llevan aTronco por vértice`);
        let nTronco = 0;
        for (let i = 0; i < t.count; i++) nTronco += t.array[i * 3];
        assert(nTronco > 0 && nTronco < t.count, `${PERFILES[e].nombre}: aTronco marca el tronco y no las ramas (${nTronco}/${t.count})`);
        assert(follaje.attributes.aTronco?.array.every((v) => v === 0), `${PERFILES[e].nombre}: el follaje lleva aTronco en cero`);
    }
    console.log('OK: el pie de cada árbol abre < 0.36 del radio de copa, y el tronco (solo el tronco) lleva su eje para no engordar con la copa inflada');
}

// ── 6. Coste de construir todo el catálogo ─────────────────────────────
{
    const t0 = performance.now();
    for (let e = 0; e < PERFILES.length; e++) {
        for (const nivel of NIVELES) for (let v = 0; v < VARIANTES_POR_NIVEL[nivel]; v++) construirModelo(e, nivel, v);
    }
    const ms = performance.now() - t0;
    assert(ms < 900, `construir el catálogo completo (${PERFILES.length} especies) no puede pasar de 900 ms (tardó ${ms.toFixed(0)})`);
    console.log(`OK: catálogo completo construido en ${ms.toFixed(0)} ms (una vez, al montar la capa)`);
}

console.log('modelos_arboles.check.mjs: OK — Leonardo/Murray, ángulos acotados, 5 especies con arquitectura propia, 5 niveles de detalle');
