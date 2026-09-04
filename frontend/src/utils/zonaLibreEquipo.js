import { celdasMecate, claveDeCelda } from './rejillaMecates';
import { SIN_USAR } from './cultivos';
import { MECATE_M2, MECATE_LADO_M } from './mecates';

/** Techo de mecates que `mecatesLibresAlrededor` se molesta en contar. Un
 *  clic en medio de una parcela grande sin sembrar no necesita recorrer
 *  miles de celdas: alcanza con saber que hay "más que suficiente". */
export const TOPE_MECATES_CONTADOS = 60;

/**
 * Dónde SÍ se puede plantar el bloque de equipo (bomba+controlador+paneles)
 * dentro o alrededor de la parcela — usado por `CuadriculaPozo.jsx`.
 *
 * ── Por qué en el frontend y no pidiéndoselo al backend ─────────────────
 *
 * `PintorMecates`/`NuevaParcelaModal` ya tienen, en memoria, exactamente lo
 * que hace falta: el anillo de la parcela y qué mecate tiene cultivo
 * asignado (`celdas`, `{clave: nombreCultivo}`). Pedirle esto al servidor
 * sería un viaje de red por cada clic, para recalcular algo que ya está
 * aquí — y la validación real y definitiva sigue siendo el 400 del
 * servidor si de todos modos se manda un punto inválido.
 *
 * ── Lo que NO hace ────────────────────────────────────────────────────
 *
 * No mide el hueco fuera del trazo: fuera de la parcela no hay rejilla de
 * mecates que consultar, así que ahí no hay colisión posible por
 * construcción — un punto fuera del anillo siempre es "zona libre".
 */

/** ¿Esta celda (por clave `col,fila`) tiene un cultivo asignado?
 *  `SIN_USAR` y ausente cuentan igual: son mecate libre. */
const celdaOcupada = (clave, celdas) => {
    const cultivo = celdas[clave];
    return Boolean(cultivo) && cultivo !== SIN_USAR;
};

/**
 * ¿El punto cae sobre un mecate con cultivo?
 *
 * Fuera del anillo de la parcela nunca hay colisión: no hay rejilla que
 * consultar ahí. Dentro, se resuelve la celda con la MISMA aritmética con
 * la que se pintó (`claveDeCelda`, mismo origen y ángulo que `PintorMecates`
 * usó para armar `celdas`) — si el ancla no coincide, la clave resuelta no
 * es la que el reparto realmente tiene pintada ahí.
 */
export function puntoColisionaConCultivo(lngLat, { vertices, celdas, origen, angulo = 0 }) {
    if (!vertices || vertices.length < 3) return false;
    const clave = claveDeCelda(lngLat, origen ?? vertices[0], angulo);
    return celdaOcupada(clave, celdas ?? {});
}

/**
 * Cuántos mecates libres hay pegados al punto (contando el suyo), en
 * cadena por los cuatro lados — no en diagonal, para no contar un hueco
 * que en realidad está partido por una fila sembrada.
 *
 * Tope de búsqueda (`maxCeldas`) para que un clic en medio de una parcela
 * grande sin sembrar no recorra miles de celdas: alcanza con saber que hay
 * "más que suficiente", no el número exacto cuando ya sobra espacio.
 */
export function mecatesLibresAlrededor(
    lngLat, { vertices, celdas, origen, angulo = 0 }, maxCeldas = TOPE_MECATES_CONTADOS,
) {
    if (!vertices || vertices.length < 3) return maxCeldas; // fuera del trazo: libre por definición

    const ancla = origen ?? vertices[0];
    const claveInicio = claveDeCelda(lngLat, ancla, angulo);
    if (celdaOcupada(claveInicio, celdas ?? {})) return 0;

    // El universo de celdas reales de ESTA parcela (las que `celdasMecate`
    // reconoce dentro del anillo) — moverse solo dentro de él evita salir
    // a "celdas" que la aritmética infinita inventaría fuera del trazo.
    const dentroDelAnillo = new Set(celdasMecate(vertices, ancla, angulo).map((c) => c.clave));
    if (!dentroDelAnillo.has(claveInicio)) return maxCeldas; // el punto ya cayó fuera: libre

    const visitadas = new Set([claveInicio]);
    const cola = [claveInicio];
    while (cola.length > 0 && visitadas.size < maxCeldas) {
        const [col, fila] = cola.shift().split(',').map(Number);
        for (const [dc, df] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const vecina = `${col + dc},${fila + df}`;
            if (visitadas.has(vecina) || !dentroDelAnillo.has(vecina)) continue;
            if (celdaOcupada(vecina, celdas ?? {})) continue;
            visitadas.add(vecina);
            cola.push(vecina);
        }
    }
    return visitadas.size;
}

/**
 * Cuántos paneles caben en ese hueco, a partir del ancho REAL del panel
 * que ya usa `sprites_equipo` en el backend (mediana de los que cumplen).
 *
 * ESTIMACIÓN, no medida: convierte mecates libres a m² (400 c/u) y los
 * reparte entre lo que ocupa un panel más un pasillo de servicio corto
 * (0.5 m, para poder caminar entre filas a limpiarlos) — no la disposición
 * final exacta, que decide `trazado.py::sprites_equipo` con los offsets
 * reales del arreglo. Sirve para avisar "aquí caben unos N", no para
 * plantar el último panel exacto.
 */
export function panelesQueCaben(mecatesLibres, anchoPanelM) {
    if (!(anchoPanelM > 0) || mecatesLibres <= 0) return 0;
    const areaLibreM2 = mecatesLibres * MECATE_M2;
    const profundidadConPasillo = anchoPanelM + 0.5;
    const areaPorPanel = anchoPanelM * profundidadConPasillo;
    return Math.max(0, Math.floor(areaLibreM2 / areaPorPanel));
}

// Reexportado porque `CuadriculaPozo.jsx` dibuja la malla con el mismo
// lado de mecate que usa la rejilla real — una sola fuente del tamaño.
export { MECATE_LADO_M };
