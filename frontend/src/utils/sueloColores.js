// Las MARCAS con que se pinta el suelo en el mapa, PURAS (sin MapLibre; solo los
// tokens del tema industrial): los usan el protocolo, la leyenda y la prueba.
//
// Textura y no relleno: un relleno de color por debajo teñía el dosel y chocaba
// con la leyenda de vegetación (pastizal, agrícola, suelo desnudo…). Rayas
// donde domina la arcilla (tierra roja) y puntos donde domina la arena (tierra
// clara), como en un mapa geológico: encima de la vegetación sin cambiarle los
// colores, y las dos se leen a la vez.

// [núcleo de la arcilla (rojo oscuro), claro]. Cada marca es de DOS TONOS: un
// núcleo oscuro con halo claro (rayas) o un cuadrito claro con filo oscuro
// (arena). Una marca de un solo tono se perdía según el fondo (blanco sobre el
// beige de Ciudad 3D, rojo oscuro sobre la selva): con los dos siempre hay uno
// que contrasta, y la prueba lo exige contra todos los fondos.
export const PALETA_NATURAL = [[110, 40, 30], [255, 248, 232]];
export const ETIQUETAS_SUELO = ['Rayas: tierra arcillosa (roja)', 'Puntos: tierra arenosa (clara)'];
export const FILO_OSCURO = [30, 28, 22];

const hexRgb = (h) => [0, 2, 4].map((i) => parseInt(h.replace('#', '').slice(i, i + 2), 16));
export const claveDePaleta = (rgbs) => rgbs.map((c) => c.map((v) => v.toString(16).padStart(2, '0')).join('')).join('_');
export const paletaDeClave = (clave) => clave.split('_').map((h) => hexRgb(h));

const token = (n, r) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || r;

/** La paleta del tema industrial, con los tokens de ESTE momento: ámbar de placa
 *  para el núcleo de la arcilla y gris tenue para lo claro. */
export function paletaSueloIndustrial() {
    return [hexRgb(token('--ind-placa', '#D9821F')), hexRgb(token('--ind-texto-tenue', '#A7A9AD'))];
}

const acota = (v) => Math.min(1, Math.max(0, v));
// Cuánta arcilla y cuánta arena hace falta para marcar: en Yucatán la arcilla
// va de ~25 a ~50 % y la arena de ~30 a ~58 %. Solo donde DOMINAN: con umbrales
// más bajos las rayas cubrían casi todo el estado y era puro ruido.
export const ARCILLA_DESDE = 38;
export const ARENA_DESDE = 42;

/** Cuánto se encoge el patrón con el zoom de la tesela: tamaño normal hasta z14 y,
 *  al acercarse, más fino (mitad de tamaño hacia z18) para que de cerca se lea como
 *  detalle del terreno y no como rayas gigantes. */
export const escalaDeSuelo = (z) => (z <= 14 ? 1 : Math.max(0.45, 1 - 0.15 * (z - 14)));

/** La marca [r, g, b, a] del píxel `px`,`py` (de la tesela de 512) con `arcilla`
 *  y `arena` en %, o null si ahí no va nada (tierra intermedia). `escala`:
 *  `escalaDeSuelo(z)`. */
export function marcaDeSuelo(arcilla, arena, px, py, paleta = PALETA_NATURAL, escala = 1) {
    const e = (n, min = 1) => Math.max(min, Math.round(n * escala));
    const roja = acota((arcilla - ARCILLA_DESDE) / 10);
    if (roja > 0) {
        // Rayas a 45°: núcleo oscuro con un halo claro a cada lado.
        const paso = e(roja > 0.6 ? 20 : 28, 6);
        const banda = e(5, 3);
        const k = (px + py) % paso;
        if (k < banda) return k === 0 || k === banda - 1 ? [...paleta[1], 215] : [...paleta[0], 255];
    }
    const clara = acota((arena - ARENA_DESDE) / 10);
    if (clara > 0) {
        // Puntitos redondos (el símbolo de la arena en un mapa de suelos): centro
        // oscuro con aro claro. Chicos y separados, para no competir con las calles
        // ni con los íconos.
        const paso = e(clara > 0.5 ? 16 : 24, 8);
        const lado = e(6, 4);
        const u = px % paso, v = py % paso;
        if (u < lado && v < lado) {
            const c = (lado - 1) / 2;
            const d = Math.hypot(u - c, v - c);
            if (d <= c + 0.6) return d <= c * 0.5 + 0.45 ? [...FILO_OSCURO, 245] : [...paleta[1], 240];
        }
    }
    return null;
}
