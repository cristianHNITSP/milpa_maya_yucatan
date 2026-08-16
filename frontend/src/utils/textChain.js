/**
 * Partido de cadenas de datos (§3.2 del sistema de diseño).
 *
 * El backend suele mandar descripciones armadas en una sola cadena con
 * separadores vagos, p. ej.:
 *   "Maíz · 2.4 ha · Motul | HSP 5.6 kWh/m²·día"
 *
 * La UI no debe pintar esos separadores: se parte en tokens y cada uno se
 * muestra como chip (`chainTokens`) o se junta con coma cuando el texto vive
 * en una sola línea truncada (`chainText`).
 *
 * Cuidado: el `·` también aparece DENTRO de unidades reales (kWh/m²·día) y el
 * `-` dentro de números con signo (-89.6237). Por eso el partido no es un
 * `split` ingenuo.
 */

// Separadores decorativos, solo cuando van rodeados de espacio (así "kWh/m²·día"
// y "Base 0.00" quedan intactos). El guion largo y la barra también se aceptan
// pegados, porque nunca forman parte de un dato real.
const SEPARADORES = /\s+[·|]\s+|\s*[—–]\s*|\s*\|\s*|\s+\+\s+/g;

/**
 * @param {string} str cadena cruda del backend
 * @returns {string[]} tokens limpios, sin vacíos ni placeholders de "sin dato"
 */
export const chainTokens = (str) => {
    if (!str || typeof str !== 'string') return [];
    return str
        .split(SEPARADORES)
        .map((t) => t.trim())
        // Un "—" suelto es el placeholder de "sin dato" del backend: se descarta,
        // la ausencia se comunica con texto real ("Sin dato"), no con un guion.
        .filter((t) => t && t !== '-' && t !== '—' && t !== '–');
};

/**
 * Versión para una sola línea con ellipsis: junta con coma, nunca con símbolos.
 * @param {string} str
 * @returns {string}
 */
export const chainText = (str) => chainTokens(str).join(', ');
