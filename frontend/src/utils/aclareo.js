// Aclareo ESTABLE para que una vista quepa en el tope de instancias.
//
// Puro, para probarlo en Node (__pruebas__/aclareo.check.mjs).
//
// ── Por qué no un corte por orden ───────────────────────────────────────
//
// El recorte al tope cortaba la lista de árboles en orden de chunks (de más
// central a más periférico). Un giro de un grado reordena los chunks que están
// en la frontera del corte, y entran o salen CHUNKS ENTEROS. Medido en la
// cadena completa con dosel real, a pitch 70: girar 1° hacía desaparecer el
// 57 % de los árboles. Es literalmente lo reportado: "todavía mueren demasiados
// árboles por un zoom o rotación de cámara que hago aunque sea minúsculo".
//
// ── Cómo es ──────────────────────────────────────────────────────────────
//
// Cada árbol trae un sorteo uniforme ESTABLE (sale de su posición) y un peso
// (cuánto importa verlo: los grandes en pantalla pesan 1). Se conserva si
// `sorteo < min(1, c·peso)`, con `c` elegido para que el total esperado sea el
// tope. Un giro pequeño cambia un poco los pesos y un poco `c`, así que solo
// cambian de estado los árboles cuyo sorteo cae justo en el margen: unos pocos
// por ciento, repartidos, en vez de chunks enteros.

/**
 * @param {Float32Array|number[]} pesos    en (0, 1]
 * @param {number} tope                     árboles a conservar (esperados)
 * @returns {number} c                      conservar i si sorteo_i < min(1, c·pesos[i])
 */
export function factorAclareo(pesos, tope) {
    const n = pesos.length;
    if (n <= tope) return Infinity;
    let minPeso = 1;
    for (let i = 0; i < n; i++) if (pesos[i] < minPeso) minPeso = pesos[i];
    // Σ min(1, c·wᵢ) es monótona en c: bisección.
    let lo = 0;
    let hi = 1 / Math.max(1e-6, minPeso);
    for (let it = 0; it < 40; it++) {
        const c = (lo + hi) / 2;
        let suma = 0;
        for (let i = 0; i < n; i++) suma += Math.min(1, c * pesos[i]);
        if (suma > tope) hi = c; else lo = c;
    }
    return lo;
}

/** Sorteo uniforme en [0,1) derivado de un valor ya uniforme (`forma`), pero
 *  descorrelacionado de él: `forma` también elige la variante de modelo, y
 *  aclarar con el mismo número dejaría solo árboles de una variante. */
export const sorteoAclareo = (forma) => {
    const v = forma * 997.13 + 0.1234;
    return v - Math.floor(v);
};
