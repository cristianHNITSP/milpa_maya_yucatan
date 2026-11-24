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
// `sorteo < min(1, c·peso)`, con `c` elegido para que queden justo `tope`. Un giro pequeño cambia un poco los pesos y un poco `c`, así que solo
// cambian de estado los árboles cuyo sorteo cae justo en el margen: unos pocos
// por ciento, repartidos, en vez de chunks enteros.

// ── Lo que ya se ve pesa más ─────────────────────────────────────────────
//
// Durante la carga una emisión puede traer muchos más candidatos que la
// siguiente (el relleno con hijos de un nivel más fino: 33 466 contra 19 380
// medidos al alejar un nivel), y `c` baja un instante: se aclaraban árboles
// pequeños que ya estaban en pantalla y volvían 290 ms después (80 "renacen"
// en el arnés). Multiplicar el peso de lo YA DIBUJADO da histéresis por árbol:
// sigue cabiendo en el tope (entra en el cálculo de `c`), pero para sacarlo
// hace falta un exceso de candidatos real, no uno de relleno.
export const REFUERZO_DIBUJADO = 3;

/**
 * Umbral EXACTO: el árbol i se conserva si `sorteos[i] < min(1, c·pesos[i])`,
 * o sea si `sorteos[i] / pesos[i] < c` (el sorteo es < 1). Así que `c` es el
 * `tope`-ésimo umbral ordenado y quedan exactamente `tope`. Antes se buscaba
 * `c` con el total ESPERADO (Σ min(1, c·w)), que solo es cierto si el sorteo
 * no tiene nada que ver con el peso — y con REFUERZO_DIBUJADO sí lo tiene (lo
 * reforzado es justo lo que pasó el sorteo antes): salían 4 500 de 5 382.
 *
 * @param {Float32Array|number[]} pesos    > 0
 * @param {number} tope                     árboles a conservar
 * @param {Float32Array|number[]} sorteos   en [0, 1), estables por árbol
 * @returns {number} c                      conservar i si sorteo_i < min(1, c·pesos[i])
 */
export function factorAclareo(pesos, tope, sorteos) {
    const n = pesos.length;
    const k = Math.floor(tope);
    if (n <= k) return Infinity;
    const umbral = new Float64Array(n);
    for (let i = 0; i < n; i++) umbral[i] = sorteos[i] / Math.max(1e-6, pesos[i]);
    umbral.sort();
    return umbral[k];
}

/** Cuántos se conservan con el factor `c` (para la histéresis del llamador). */
export function conservadosCon(c, pesos, sorteos) {
    let n = 0;
    for (let i = 0; i < pesos.length; i++) if (sorteos[i] < Math.min(1, c * pesos[i])) n++;
    return n;
}

/** Sorteo uniforme en [0,1) derivado de un valor ya uniforme (`forma`), pero
 *  descorrelacionado de él: `forma` también elige la variante de modelo, y
 *  aclarar con el mismo número dejaría solo árboles de una variante. */
export const sorteoAclareo = (forma) => {
    const v = forma * 997.13 + 0.1234;
    return v - Math.floor(v);
};

/**
 * Hasta dónde llega el bosque que quedó (para la bruma, mapa/bruma.js): la distancia, en metros, bajo la que está el
 * 90 % de los árboles conservados. Con pocos (< 300: un claro, una ciudad) no hay dato, 0: no limita nada.
 * @param {Float32Array} dist  distancias al ojo (se ordena en sitio)
 * @param {number} m           cuántas valen
 */
export function alcanceDe(dist, m) {
  if (m < 300) return 0;
  return dist.subarray(0, m).sort()[Math.floor(m * 0.9)];
}
