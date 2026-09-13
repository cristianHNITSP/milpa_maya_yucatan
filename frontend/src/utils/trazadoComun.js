// ── Lo que comparten las dos implementaciones de la capa de trazado ─────────
//
// Mismo criterio que `arbolesComun.js`: separado de `trazadoCapa3d.js` porque
// son solo constantes y funciones puras, sin nada específico de Three.js.
//
// Aquí van solo cosas puras (números y funciones sin estado). La geometría
// —tubos en un caso, `PathLayer` en el otro— es justamente lo que cambia.

// Separación entre nudos al partir un lado, en metros. 6 m es bastante más
// fino que el relieve yucateco (~200 m de desnivel en todo el estado repartidos
// en decenas de kilómetros), así que el cordón se pega al suelo sin que se
// noten los tramos rectos.
export const PASO_M = 6;

// Techo de nudos por lado. Sin él, un lado de 10 km —que se puede trazar de un
// toque estando alejado— pediría 1600 consultas de elevación.
export const MAX_NUDOS = 180;

// ── Grosor en PÍXELES, no en metros ─────────────────────────────────────────
// Un grosor fijo en METROS crece al acercarse hasta tapar media parcela
// (reportado con captura) y se vuelve un pelo al alejarse. Lo que se quiere es
// lo que hace cualquier línea de mapa: el MISMO grosor en pantalla a cualquier
// zoom. Con Three.js hay que recalcular el radio del tubo a partir de los
// metros que mide un pixel
// (`metrosPorPixel` en trazadoCapa3d.js) y rehacer las mallas al cambiar el
// zoom.
export const GROSOR_PX = 5;
export const GROSOR_REJILLA_PX = 1.6;

// Cuánto se levanta del suelo. Lo justo para que no pelee con la superficie en
// las pendientes fuertes; como no hay prueba de profundidad, no hace falta más.
export const ALZADO_M = 0.4;

// Hasta cuánto cambio de altura (metros ya exagerados) se ANIMA la transición
// en vez de saltar. Animar sirve para el afinado fino —el DEM gana resolución
// al acercar el zoom y la cota se corrige unos pocos metros—, no para un
// cambio de estado del propio terreno, donde ver el cordón "bajar" durante
// medio segundo se siente peor que el corte.
export const SALTO_ANIMABLE_M = 10;
export const DURACION_ELEVACION_MS = 500;

// Con la rejilla visible EN GESTO, cada cuántas llamadas a `actualizar()` se
// remuestrea de verdad. Mismo valor que `K_VALIDACION_COMPLETA` en
// MapPage.jsx, mismo motivo: 1 de cada 3 alcanza para que no se note el
// escalón y para no competir por el presupuesto de cuadro con el resto.
export const K_REJILLA_GESTO = 3;

// La rejilla de mecates: blanca y translúcida, por encima del terreno
// (`MeshBasicMaterial` con `opacity: 0.55` en trazadoCapa3d.js). El alfa va
// en el propio color para no repetir el mismo número en dos sitios.
export const colorRejilla = [255, 255, 255, Math.round(0.55 * 255)];

/** Distancia en metros entre dos [lng, lat]. Aproximación plana: a la escala
 *  de una parcela (cientos de metros) el error es despreciable. */
export function distanciaAprox([lng1, lat1], [lng2, lat2]) {
    const mLat = 111132;
    const mLng = 111320 * Math.cos((lat1 * Math.PI) / 180);
    const dx = (lng2 - lng1) * mLng;
    const dy = (lat2 - lat1) * mLat;
    return Math.hypot(dx, dy);
}

/** De color hexadecimal (0x2c7da0, como lo manda MapView) a [r, g, b]. */
export function aRgb(hex) {
    const n = Number.isFinite(hex) ? hex : 0x2c7da0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
