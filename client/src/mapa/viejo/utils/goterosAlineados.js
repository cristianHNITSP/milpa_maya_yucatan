// Los goteros del mapa, como PUNTOS con la fase compartida.
//
// ── El defecto que arregla: "los goteros se ven en diagonal" ────────────
//
// Se dibujaban con `symbol-placement: 'line'` y `symbol-spacing` (en
// píxeles) sobre las propias cintas. MapLibre reparte esos símbolos a lo
// largo de CADA línea contando desde SU primer vértice, así que la fase del
// punteado es distinta en cada cinta.
//
// Las cintas van paralelas entre sí, pero el borde de la parcela por donde
// arrancan es oblicuo a ellas (una parcela trazada a mano casi nunca tiene
// los lados alineados con la rejilla de mecates). Resultado: el gotero
// número k de cada cinta queda escalonado respecto al de la cinta de al
// lado, y la vista los une en una RAYA DIAGONAL que cruza la parcela. No es
// el sprite —ya se pasó a una mancha vista desde arriba, y la diagonal
// siguió—: es el reparto.
//
// Y "después de un tiempo extrañamente se arreglan y se ven bien, o sea en
// vertical en paralelo" encaja con lo mismo: al cambiar el zoom cambia
// `symbol-spacing`, con él la fase de cada cinta, y por casualidad puede
// caer una combinación en la que las filas sí se leen perpendiculares.
//
// ── La corrección: una sola fase para todas ─────────────────────────────
//
// Los goteros se emiten aquí como geometría de PUNTOS, y la posición de
// cada uno se elige sobre una rejilla GLOBAL medida a lo largo de la
// dirección de las cintas: se conserva un gotero cada vez que su avance
// sobre esa dirección es múltiplo del paso, contado desde un origen común
// a toda la parcela y no desde el arranque de cada cinta.
//
// Como todas las cintas comparten origen y paso, el gotero k de una cae
// exactamente al lado del gotero k de la vecina: las filas salen
// PERPENDICULARES a las cintas —"en vertical en paralelo", lo pedido— sea
// cual sea el zoom, porque la fase ya no depende de píxeles.
//
// ── Lo que cada marca representa ────────────────────────────────────────
//
// Un gotero va cada 30 cm: una parcela mediana tiene decenas de miles y
// dibujarlos todos no cabe ni se distingue. El paso es un MÚLTIPLO entero
// de la separación real (`goteros` en las propiedades dice cuántos), así
// que cada marca cae sobre un gotero que de verdad existe y la cuenta
// sigue cuadrando con el material. Es la misma idea que ya tenía la capa
// anterior ("de lejos cada marca representa varios"), pero sin el escalón.

/** Separación entre goteros de una cinta, en metros. Es la de catálogo más
 *  común; el cálculo puede traer la de la manguera elegida
 *  (`separacion_goteros_m`, ver calculos/por_zona.py::_detallar_goteo) y
 *  entonces se pasa por parámetro. */
export const SEPARACION_GOTEROS_M = 0.3;

/** Lo que como mínimo tiene que medir el paso entre marcas. Por debajo de
 *  esto las manchas se pisan y la cinta se lee como un borrón, que es lo
 *  que ya pasaba con la separación real de 30 cm. */
export const PASO_MIN_M = 2;

/** Techo de puntos por parcela. Con las cintas de una parcela de 10 ha a
 *  paso de 2 m se pasarían de veinte mil, y eso no es una fuente GeoJSON,
 *  es una cuota de memoria. Al topar, el paso CRECE (sigue siendo múltiplo
 *  de la separación real, así que las filas se mantienen alineadas). */
export const MAX_PUNTOS = 4000;

const M_POR_GRADO_LAT = 111320;
const mPorGradoLng = (lat) => M_POR_GRADO_LAT * Math.cos((lat * Math.PI) / 180);

/** Las cintas del trazado: LineString con `tipo: 'cinta'`. */
const cintasDe = (emisores) => (emisores?.features ?? []).filter(
    (f) => f?.properties?.tipo === 'cinta'
        && f.geometry?.type === 'LineString'
        && (f.geometry.coordinates?.length ?? 0) >= 2,
);

/** Largo de una polilínea en metros, con la escala de `lat0`. */
const largoM = (coords, mLng) => {
    let t = 0;
    for (let i = 1; i < coords.length; i++) {
        t += Math.hypot((coords[i][0] - coords[i - 1][0]) * mLng,
                        (coords[i][1] - coords[i - 1][1]) * M_POR_GRADO_LAT);
    }
    return t;
};

/**
 * @param {object|null} emisores  `trazadoRiego.emisores` del backend.
 * @param {object} opciones
 * @param {number} [opciones.separacionM]  separación real entre goteros.
 * @param {number} [opciones.pasoMinM]     paso visual mínimo.
 * @param {number} [opciones.maxPuntos]    techo de puntos.
 * @returns {{type: 'FeatureCollection', features: Array, paso: {metros: number, goteros: number}}}
 */
export function goterosAlineados(emisores, {
    separacionM = SEPARACION_GOTEROS_M,
    pasoMinM = PASO_MIN_M,
    maxPuntos = MAX_PUNTOS,
} = {}) {
    const vacio = { type: 'FeatureCollection', features: [], paso: { metros: 0, goteros: 0 } };
    const cintas = cintasDe(emisores);
    if (!cintas.length) return vacio;
    const sep = separacionM > 0 ? separacionM : SEPARACION_GOTEROS_M;

    // La escala se toma en la latitud del primer vértice: una parcela mide
    // decenas de metros, así que dentro de ella la escala no cambia.
    const lat0 = cintas[0].geometry.coordinates[0][1];
    const mLng = mPorGradoLng(lat0);
    if (!Number.isFinite(mLng) || mLng === 0) return vacio;

    const metros = cintas.reduce((t, f) => t + largoM(f.geometry.coordinates, mLng), 0);
    if (!(metros > 0)) return vacio;

    // ── El paso, como múltiplo ENTERO de la separación real ─────────────
    //
    // `k` arranca en lo que hace falta para llegar al mínimo visual y
    // crece hasta que la cuenta de puntos cabe en el techo. Entero a
    // propósito: así cada marca sigue cayendo sobre un gotero que existe.
    let k = Math.max(1, Math.ceil(pasoMinM / sep));
    while (metros / (sep * k) > maxPuntos) k += 1;
    const paso = sep * k;

    // ── La DIRECCIÓN de las cintas y el ORIGEN de la rejilla ────────────
    //
    // La dirección sale de la cinta más larga (la más fiable: en la más
    // corta un error de un metro tuerce el ángulo), y el origen del primer
    // vértice de esa misma cinta. Los dos son deterministas para un
    // trazado dado, que es lo que hace que la fase no baile entre
    // repintados.
    //
    // El `+ 0.01` del desempate no es cosmético: las cintas de una parcela
    // miden todas casi lo mismo, y las diferencias de coma flotante al
    // convertir grados a metros bastaban para que la "más larga" cambiara
    // de cinta entre dos trazados casi idénticos. Con el origen saltando,
    // la fase entera de la rejilla se movía. Un centímetro de histéresis
    // deja ganar a la PRIMERA cuando están empatadas de hecho.
    let masLarga = cintas[0];
    let mejor = -1;
    for (const f of cintas) {
        const l = largoM(f.geometry.coordinates, mLng);
        if (l > mejor + 0.01) { mejor = l; masLarga = f; }
    }
    const ref = masLarga.geometry.coordinates;
    const o = ref[0];
    const ux0 = (ref[ref.length - 1][0] - o[0]) * mLng;
    const uy0 = (ref[ref.length - 1][1] - o[1]) * M_POR_GRADO_LAT;
    const norma = Math.hypot(ux0, uy0);
    // Una cinta degenerada (ida y vuelta al mismo punto) no da dirección:
    // se cae a la fase por cinta, que es peor pero no revienta.
    const ux = norma > 1e-6 ? ux0 / norma : 1;
    const uy = norma > 1e-6 ? uy0 / norma : 0;

    const features = [];
    for (const f of cintas) {
        const coords = f.geometry.coordinates;
        const props = f.properties ?? {};
        // Avance de ESTE arranque sobre la dirección común, desde el
        // origen global. La fase sale de aquí y no de la cinta.
        const s0 = ((coords[0][0] - o[0]) * mLng) * ux
                 + ((coords[0][1] - o[1]) * M_POR_GRADO_LAT) * uy;
        // Primer múltiplo del paso que queda por delante del arranque.
        let siguiente = (((-s0) % paso) + paso) % paso;

        let recorrido = 0;
        for (let i = 1; i < coords.length; i++) {
            const a = coords[i - 1];
            const b = coords[i];
            const dx = (b[0] - a[0]) * mLng;
            const dy = (b[1] - a[1]) * M_POR_GRADO_LAT;
            const tramo = Math.hypot(dx, dy);
            if (tramo <= 0) continue;
            while (siguiente <= recorrido + tramo) {
                const t = (siguiente - recorrido) / tramo;
                features.push({
                    type: 'Feature',
                    geometry: {
                        type: 'Point',
                        coordinates: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
                    },
                    properties: {
                        tipo: 'gotero',
                        sector: props.sector ?? 0,
                        cultivo_id: props.cultivo_id ?? null,
                        cultivo: props.cultivo ?? null,
                        // Cuántos goteros de verdad representa esta marca.
                        goteros: k,
                        // Las medidas de SU cinta: el globo del gotero las
                        // dice ("un gotero cada 50 cm, lo elegiste…"). Sin
                        // ellas decía "Gotero · Riega Calabaza · Turno 2" y
                        // nada de la separación (reportado).
                        separacion_goteros_m: props.separacion_goteros_m ?? null,
                        origen_separacion_goteros: props.origen_separacion_goteros ?? null,
                        nombre_separacion_goteros: props.nombre_separacion_goteros ?? null,
                        separacion_cintas_m: props.separacion_cintas_m ?? null,
                        turnos_total: props.turnos_total ?? null,
                    },
                });
                siguiente += paso;
            }
            recorrido += tramo;
        }
    }

    return { type: 'FeatureCollection', features, paso: { metros: paso, goteros: k } };
}
