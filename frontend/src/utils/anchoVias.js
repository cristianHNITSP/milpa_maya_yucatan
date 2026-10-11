// Ancho de las vías, en METROS, en un solo sitio: lo comparten la calle del
// mapa (MapView.jsx, 'ciudad3d-calles*') y el tablero del puente 3D
// (puentesGeometria.js), que es la MISMA carretera y tiene que medir igual.
//
// Antes el ancho era una rampa en PÍXELES que solo se mantenía en metros entre
// z16 y z20. Fuera de ahí cambiaba de tamaño real con el zoom: en z12 una
// principal medía ~21 m y en z14 ~12; por encima de z20 los píxeles se
// congelaban y la calle se encogía a la mitad por nivel (1.4 m a z22). De ahí
// lo reportado: "las carreteras se hacen muy delgadas y ya no coinciden con los
// puentes" (el tablero sí iba en metros), "de la nada se anchan demasiado", y
// que una vía de doble calzada (dos vías de OSM a ~15 m) se viera a un zoom
// como una sola franja y a otro "se dividiera en dos".
//
// Ahora, desde Z_METRICO, cada vía mide sus metros reales a cualquier zoom;
// por debajo, un mínimo en píxeles para que se siga leyendo (ahí la calle real
// mide menos de un píxel y exagerarla es la única forma de verla).
const CIRCUNFERENCIA_M = 40_075_016.686;
// Latitud de referencia: Yucatán va de 19.5° a 21.6°; el coseno cambia <1.5 %.
const LAT_REF = 21;
const Z_METRICO = 14;
const Z_MAX = 24;

export const PRINCIPALES = ['motorway', 'trunk', 'primary'];
// `peatonal`: malecones y andadores (backend/scripts/puentes3d.py::peatonales).
export const ANCHO_VIA_M = { principal: 9, otra: 6, peatonal: 4 };
// Mínimo legible en píxeles, por debajo de Z_METRICO.
const MIN_PX = { principal: 2, otra: 1.2, peatonal: 0.8 };
const PX_Z12 = { principal: 1.2, otra: 0.5, peatonal: 0.3 };

const mPorPx = (z) => (CIRCUNFERENCIA_M * Math.cos((LAT_REF * Math.PI) / 180)) / (512 * 2 ** z);

/** Ancho del tablero de un puente vial: el de su calle en el mapa. */
export const anchoViaM = (highway) => (PRINCIPALES.includes(highway) ? ANCHO_VIA_M.principal : ANCHO_VIA_M.otra);

// ── El ancho solo puede depender del ZOOM ───────────────────────────────
//
// Una expresión que mezcla zoom y dato (`interpolate` por zoom con un `match`
// de `highway` dentro) MapLibre la evalúa por tesela, al zoom de la TESELA y
// al siguiente, con el factor entre los dos recortado a [0, 1]
// (CompositeExpressionBinder). Con la cámara inclinada, las teselas cercanas
// se cargan 2-3 niveles por ENCIMA del zoom del mapa; el factor queda en 0 y
// su calle sale con el ancho de ese zoom mayor: 4-8 veces más ancha. Reportado
// con capturas del puerto de Progreso: "según el ángulo de inclinación la
// carretera se va haciendo más ancha hasta volverse una" (las dos calzadas se
// funden). Una expresión SOLO de zoom se evalúa con el zoom del mapa, igual en
// toda la pantalla. Así que cada capa de vía va partida en dos por clase
// (`capasPorClase`), cada una con su ancho de solo zoom.

/**
 * `line-width` de una clase de vía ('principal' | 'otra'), solo de zoom.
 * `borde(z)` son los píxeles que el filo (la orilla oscura) le suma a la
 * calle a cada zoom; 0 para la calle. Una parada por nivel entero y base 2
 * entre ellas: entre dos niveles el ancho en metros no se mueve.
 */
export function expresionAnchoVia(clase, borde = () => 0) {
    const tope = (z) => (z < Z_METRICO
        ? PX_Z12[clase]
        : Math.max(MIN_PX[clase], ANCHO_VIA_M[clase] / mPorPx(z))) + borde(z);
    const paradas = [];
    for (let z = 12; z <= Z_MAX; z = z === 12 ? Z_METRICO : z + 1) paradas.push(z, +tope(z).toFixed(2));
    return ['interpolate', ['exponential', 2], ['zoom'], ...paradas];
}

const ES_PRINCIPAL = ['in', ['get', 'highway'], ['literal', PRINCIPALES]];

/**
 * Una capa de vía, partida en dos por clase: la de siempre (mismo id) para las
 * vías comunes y `<id>-principal` encima para las principales. Cada una con
 * su ancho de solo zoom (ver arriba por qué no una sola con `match`).
 */
export function capasPorClase(capa, borde = () => 0) {
    const con = (clase, filtro, id) => ({
        ...capa,
        id,
        filter: capa.filter ? ['all', capa.filter, filtro] : filtro,
        paint: { ...capa.paint, 'line-width': expresionAnchoVia(clase, borde) },
    });
    return [con('otra', ['!', ES_PRINCIPAL], capa.id), con('principal', ES_PRINCIPAL, `${capa.id}-principal`)];
}

/** Los ids que salen de `capasPorClase` para cada id de capa de vía. */
export const idsPorClase = (ids) => ids.flatMap((id) => [id, `${id}-principal`]);
