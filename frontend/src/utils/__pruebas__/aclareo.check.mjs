// Aclareo estable al tope (utils/aclareo.js, módulo real).
//
// Medido en la cadena completa con dosel real, a pitch 70: con el recorte por
// orden de chunks, girar 1° hacía desaparecer el 57 % de los árboles.
import { factorAclareo, conservadosCon, sorteoAclareo, REFUERZO_DIBUJADO } from '../aclareo.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

// Una vista de 30 000 candidatos: árboles con posición estable (su sorteo) y
// un tamaño en pantalla que baja hacia el horizonte.
const N = 30_000; const TOPE = 10_800; const PX_MEDIO = 14;
const forma = Float64Array.from({ length: N }, (_, i) => (Math.sin(i * 12.9898) * 43758.5453) % 1 + 0.5 - Math.floor((Math.sin(i * 12.9898) * 43758.5453) % 1 + 0.5));
// Tamaño en pantalla que cae hacia el horizonte: ~5 800 árboles de ≥14 px,
// menos que el tope, como en una vista inclinada real.
const pxBase = Float64Array.from({ length: N }, (_, i) => 90 * Math.exp(-i / 3000) + 1);
const sorteosDe = () => Float32Array.from(forma, (f) => sorteoAclareo(f));
const pesosDe = (px) => Float32Array.from(px, (v) => Math.max(0.02, Math.min(1, v / PX_MEDIO)));
const conservados = (px) => {
    const pesos = pesosDe(px);
    const c = factorAclareo(pesos, TOPE, sorteosDe());
    const s = new Set();
    for (let i = 0; i < N; i++) if (sorteoAclareo(forma[i]) < Math.min(1, c * pesos[i])) s.add(i);
    return s;
};

// ── 1. Cabe en el tope ─────────────────────────────────────────────────
const a = conservados(pxBase);
assert(a.size === TOPE, `el aclareo debe dejar exactamente ${TOPE} (dejó ${a.size})`);
console.log(`OK: de ${N} candidatos quedan ${a.size} (tope ${TOPE})`);

// ── 2. Lo grande en pantalla se conserva entero ────────────────────────
const grandes = [...Array(N).keys()].filter((i) => pxBase[i] >= PX_MEDIO);
const grandesConservados = grandes.filter((i) => a.has(i)).length;
assert(grandesConservados === grandes.length, `todos los árboles de ≥${PX_MEDIO} px deben conservarse (${grandesConservados} de ${grandes.length})`);
console.log(`OK: los ${grandes.length} árboles que se ven grandes se conservan todos; se aclara solo lo diminuto del horizonte`);

// ── 3. Un giro de 1°: cambian solo unos pocos ──────────────────────────
// Un grado de giro cambia el tamaño en pantalla de cada árbol como mucho un
// 1.5 % (medido en modelo_camara.check.mjs).
const pxGiro = Float64Array.from(pxBase, (v, i) => v * (1 + 0.015 * Math.sin(i)));
const b = conservados(pxGiro);
let desaparecen = 0;
for (const i of a) if (!b.has(i)) desaparecen++;
assert(desaparecen / a.size < 0.05, `un giro de 1° no puede hacer desaparecer más del 5 % (desaparecieron ${(desaparecen / a.size * 100).toFixed(1)} %)`);
console.log(`OK: un giro de 1° hace desaparecer el ${(desaparecen / a.size * 100).toFixed(2)} % — con el corte por orden de chunks era el 57 %`);

// ── 4. Parejo: sin agujeros con forma de chunk ─────────────────────────
// Los candidatos van en bloques de 1 000 (un chunk). El corte viejo dejaba
// bloques enteros vacíos; el aclareo, ninguno con dosel pequeño.
let bloquesVacios = 0;
for (let k = 0; k < N; k += 1000) {
    let n = 0; for (let i = k; i < k + 1000; i++) if (a.has(i)) n++;
    if (n === 0) bloquesVacios++;
}
assert(bloquesVacios === 0, `ningún chunk puede quedar vacío por el aclareo (${bloquesVacios} vacíos)`);
console.log('OK: ningún chunk queda vacío — el horizonte se aclara parejo, sin agujeros cuadrados');

// ── 5. Sin tope que cumplir, no toca nada ──────────────────────────────
assert(factorAclareo(new Float32Array(500).fill(0.5), 1000, new Float32Array(500)) === Infinity, 'por debajo del tope no se aclara');
// Y el sorteo no correlaciona con `forma` (que elige la variante del modelo).
let v0 = 0; let v0c = 0;
for (let i = 0; i < N; i++) { if (forma[i] < 0.5) { v0++; if (a.has(i)) v0c++; } }
assert(Math.abs(v0c / a.size - v0 / N) < 0.03, 'el aclareo no puede sesgar la variante de modelo');
console.log(`OK: por debajo del tope no se aclara, y la proporción de variantes se mantiene (${(v0 / N * 100).toFixed(0)} % → ${(v0c / a.size * 100).toFixed(0)} %)`);

// ── 6. Relleno inflado y luego el dato real: lo que se veía no muere ────
// Al alejar un nivel, la pintura inicial trae el relleno de hijos (muchos más
// candidatos) y 290 ms después llega el dato real. Medido en el arnés: 80
// árboles pequeños aclarados en la primera y devueltos en la segunda.
{
    const sorteos = sorteosDe();
    const visibles = conservados(pxBase); // lo dibujado antes del gesto
    // Relleno: los mismos árboles y 30 000 más pequeños de otro nivel.
    const EXTRA = 30_000;
    const pesosRelleno = new Float32Array(N + EXTRA);
    const sorteosRelleno = new Float32Array(N + EXTRA);
    const base = pesosDe(pxBase);
    for (let i = 0; i < N; i++) { pesosRelleno[i] = base[i] * (visibles.has(i) ? REFUERZO_DIBUJADO : 1); sorteosRelleno[i] = sorteos[i]; }
    for (let i = 0; i < EXTRA; i++) { pesosRelleno[N + i] = 0.1; sorteosRelleno[N + i] = sorteoAclareo((i * 0.618034) % 1); }
    const c = factorAclareo(pesosRelleno, TOPE, sorteosRelleno);
    assert(conservadosCon(c, pesosRelleno, sorteosRelleno) === TOPE, 'con relleno inflado se cumple el tope exacto');
    let muertos = 0;
    for (const i of visibles) if (!(sorteos[i] < Math.min(1, c * pesosRelleno[i]))) muertos++;
    const sinRefuerzo = factorAclareo(Float32Array.from({ length: N + EXTRA }, (_, i) => (i < N ? base[i] : 0.1)), TOPE, sorteosRelleno);
    let muertosSin = 0;
    for (const i of visibles) if (!(sorteos[i] < Math.min(1, sinRefuerzo * base[i]))) muertosSin++;
    assert(muertos < muertosSin / 2, `el refuerzo protege lo visible: mueren ${muertos} (sin refuerzo ${muertosSin})`);
    console.log(`OK: relleno inflado: mueren ${muertos} de ${visibles.size} visibles con refuerzo, ${muertosSin} sin él`);
}

console.log('aclareo.check.mjs: OK — el tope se cumple sin que un giro mínimo borre chunks enteros');
