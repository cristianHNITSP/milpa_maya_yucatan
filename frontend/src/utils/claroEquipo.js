// El CLARO de árboles alrededor del equipo de riego.
//
// ── Por qué existe ──────────────────────────────────────────────────────
//
// Los árboles se aplastan bajo el contorno de la PARCELA (APLASTADO_GLSL en
// utils/arbolesImpostores.js, a través de `aplastarDentroDe` en
// utils/arbolesCapa3d.js). Pero la bomba, el controlador y las filas de
// paneles se plantan en el hueco de al lado del pozo, que normalmente cae
// FUERA de ese contorno —es justo la gracia de buscarle un sitio
// despejado—, así que ahí el aplastado no llegaba y el monte se quedaba de
// pie encima de la instalación.
//
// Reportado con captura: "el área donde están los paneles no deforma en
// shader los árboles como lo hace la geometría del cultivo, básicamente el
// bosque se lo traga".
//
// ── Un disco, no un polígono ────────────────────────────────────────────
//
// La región va a la GPU como `{centro, radioM}`. El recinto del equipo es
// un rectángulo pequeño, y un disco que lo cubra entero cuesta tres
// flotantes y dos líneas de GLSL, contra otros 128 `vec2` y otro bucle si
// fuera un segundo polígono. Ver APLASTADO_GLSL.
//
// Aparte de MapView.jsx para poder fijarlo en una prueba de mesa
// (`__pruebas__/claro_equipo.check.mjs`): es aritmética de cajas y radios,
// y el error de esto no se ve en una captura, se ve en un árbol de más.

import { MARGEN_CLARO_EQUIPO_M, RADIO_CLARO_EQUIPO_MIN_M } from '../data/riegoAjustes';

/** Los vértices de un Polygon/MultiPolygon, sin la topología: para una
 *  caja solo hace falta la nube de puntos. */
const verticesDe = (geometria) => {
    if (!geometria) return [];
    if (geometria.type === 'Polygon') return geometria.coordinates.flat();
    if (geometria.type === 'MultiPolygon') return geometria.coordinates.flat(2);
    return [];
};

/**
 * @param {object|null} equipo  la FeatureCollection `trazadoRiego.equipo`
 *        tal como la manda el backend (calculos/trazado.py::sprites_equipo).
 * @returns {{centro: [number, number], radioM: number}|null}
 */
export function claroDelEquipo(equipo) {
    const features = equipo?.features ?? [];

    // El recinto que YA dibuja el backend (`tipo: 'zona_equipo'`), que es el
    // mismo polígono que se pinta en terracota en el mapa: se despeja
    // exactamente lo que se ve reservado, no un área inventada aquí.
    const puntos = features
        .filter((f) => f?.properties?.tipo === 'zona_equipo')
        .flatMap((f) => verticesDe(f.geometry))
        .filter((v) => Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1]));

    if (!puntos.length) {
        // Sin recinto (equipo supuesto: el backend puede no mandar el
        // polígono) el pozo/bomba sirve de respaldo. Un claro pequeño
        // alrededor de la bomba sigue siendo mejor que ninguno.
        const bomba = features.find((f) => f?.properties?.tipo === 'bomba'
            && f.geometry?.type === 'Point');
        const c = bomba?.geometry?.coordinates;
        if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) return null;
        return { centro: [c[0], c[1]], radioM: RADIO_CLARO_EQUIPO_MIN_M };
    }

    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [lng, lat] of puntos) {
        if (lng < x0) x0 = lng;
        if (lng > x1) x1 = lng;
        if (lat < y0) y0 = lat;
        if (lat > y1) y1 = lat;
    }
    const centro = [(x0 + x1) / 2, (y0 + y1) / 2];

    // Radio = media diagonal de la caja, para que el disco cubra el
    // rectángulo ENTERO (con el semilado se quedarían fuera las esquinas),
    // más un margen: un árbol cuyo TRONCO cae justo fuera del filo sigue
    // tapando los paneles con la copa. El aplastado del shader degrada
    // suave en el borde, así que ese margen no se ve como un corte.
    const mLat = 111320;
    const mLng = 111320 * Math.cos((centro[1] * Math.PI) / 180);
    const semiX = ((x1 - x0) / 2) * mLng;
    const semiY = ((y1 - y0) / 2) * mLat;
    const radioM = Math.max(RADIO_CLARO_EQUIPO_MIN_M,
                            Math.hypot(semiX, semiY) + MARGEN_CLARO_EQUIPO_M);
    return { centro, radioM };
}
