// La vista previa del paso 4 ("Marca tu pozo"): a qué zona va cada mecate y
// por dónde va la tubería. Puro, sin React ni MapLibre ni catálogos: lo corre
// el worker de trazado (workers/trazadoWorker.js) en segundo plano y, si no
// hay workers, el hilo principal. Antes vivía dentro de los `useMemo` de
// components/CuadriculaPozo.jsx y bloqueaba la pantalla mientras se arrastraba
// el pozo ("se queda atorado al repartir tuberías").
import { asignarZonas } from './asignarZonas';
import { redDeConduccion } from './redConduccion';
import { pointInRing } from './geo';
import { metrosPorGradoLat, metrosPorGradoLng } from './mecates';

/**
 * El punto del borde del trazo más cercano al pozo, y a cuántos metros está.
 *
 * Es por donde entraría la tubería de verdad — el mismo criterio que
 * `_punto_de_entrada` en el backend (`ST_ClosestPoint` sobre el anillo), para
 * que la vista previa y el trazado ya dimensionado no digan cosas distintas.
 *
 * Devuelve las dos formas porque las dos hacen falta: `{px, py}` en METROS
 * relativos al pozo (con eso se saca la dirección y se arma el codo) y
 * `lngLat` para poder proyectarlo a pantalla.
 */
export const bordeMasCercano = (vertices, [lng, lat]) => {
    if (!Array.isArray(vertices) || vertices.length < 3) return null;
    const mLat = metrosPorGradoLat(lat);
    const mLng = metrosPorGradoLng(lat);
    const aMetros = ([vlng, vlat]) => [(vlng - lng) * mLng, (vlat - lat) * mLat];

    let mejor = null;
    for (let i = 0; i < vertices.length; i++) {
        const a = aMetros(vertices[i]);
        const b = aMetros(vertices[(i + 1) % vertices.length]);
        const ex = b[0] - a[0];
        const ey = b[1] - a[1];
        const largo2 = ex * ex + ey * ey;
        if (largo2 === 0) continue;
        // Proyección del pozo (el origen, en estas coordenadas) sobre el lado.
        const t = Math.max(0, Math.min(1, -(a[0] * ex + a[1] * ey) / largo2));
        const px = a[0] + ex * t;
        const py = a[1] + ey * t;
        const d2 = px * px + py * py;
        if (!mejor || d2 < mejor.d2) mejor = { d2, px, py };
    }
    if (!mejor) return null;
    return {
        ...mejor,
        distanciaM: Math.sqrt(mejor.d2),
        lngLat: [lng + mejor.px / mLng, lat + mejor.py / mLat],
    };
};

/**
 * @param {object} d
 * @param {Array<{clave, esquinas}>} d.celdasParcela  hojas de la parcela
 * @param {string[]} d.sembradas  claves con cultivo (sin "sin usar")
 * @param {string[]} d.sinTuberia  claves a las que se quitó la tubería a mano
 * @param {Record<string, number>} d.zonasManuales  reasignaciones a mano
 * @param {number} d.numeroZonaActiva
 * @param {Array<{numero, puntoEquipo}>} d.otrasZonas
 * @param {[number, number]|null} d.puntoEquipo
 * @param {Array<[number, number]>} d.vertices
 * @returns {{ zonaDeCelda: Record<string, number>|null, conduccion: object|null }}
 */
export function planTuberia({
    celdasParcela, sembradas, sinTuberia = [], zonasManuales = {},
    numeroZonaActiva, otrasZonas = [], puntoEquipo, vertices,
}) {
    // ── Reparto de mecates por zona ──────────────────────────────────────
    //
    // Con más de un pozo, cada mecate es de la zona que lo alcanza primero
    // por la retícula (gemelo de `trazado.py::asignar_zonas`). `zonaDeCelda`
    // trae el número de la zona GANADORA solo cuando NO es la activa.
    let zonaDeCelda = null;
    const zonasConPozo = [
        { numero: numeroZonaActiva, puntoEquipo },
        ...otrasZonas.filter((z) => z.puntoEquipo && z.numero !== numeroZonaActiva),
    ].filter((z) => z.puntoEquipo);
    if (zonasConPozo.length >= 2 && celdasParcela.length) {
        // `zonaFijada` de verdad: el backend respeta las reasignaciones a mano
        // y la vista previa tiene que decir lo mismo.
        const cambios = asignarZonas({
            celdas: celdasParcela.map((c) => ({
                clave: c.clave,
                esquinas: c.esquinas,
                zonaNumero: zonasManuales[c.clave] ?? numeroZonaActiva,
                zonaFijada: zonasManuales[c.clave] != null,
            })),
            zonas: zonasConPozo,
        });
        // Lo movido a mano MANDA: `asignarZonas` solo devuelve lo que cambia,
        // y una celda fijada a otra zona no "cambia".
        for (const [clave, numero] of Object.entries(zonasManuales)) {
            if (numero === numeroZonaActiva) delete cambios[clave];
            else cambios[clave] = numero;
        }
        zonaDeCelda = cambios;
    }

    // ── La red de tubería de ESTA zona ───────────────────────────────────
    let conduccion = null;
    if (puntoEquipo && celdasParcela.length) {
        const fuera = new Set(sinTuberia);
        const conTubo = new Set(sembradas.filter((clave) => !(zonaDeCelda && clave in zonaDeCelda) && !fuera.has(clave)));
        // Con la bomba FUERA del trazo, la red arranca por el punto del
        // perímetro más cercano; dentro, engancha directo con la retícula.
        const esFuera = !pointInRing(puntoEquipo[0], puntoEquipo[1], vertices);
        const cerca = esFuera ? bordeMasCercano(vertices, puntoEquipo) : null;
        conduccion = redDeConduccion({
            celdas: celdasParcela,
            sembradas: conTubo,
            pozo: puntoEquipo,
            entrada: cerca?.lngLat ?? null,
        });
    }
    return { zonaDeCelda, conduccion };
}

/** Los rumbos que se pueden elegir al poner el pozo por distancia (grados
 *  desde el norte, en el sentido del reloj). */
export const RUMBOS_POZO = [
    { clave: 'N', nombre: 'Norte', grados: 0 },
    { clave: 'NE', nombre: 'Noreste', grados: 45 },
    { clave: 'E', nombre: 'Este', grados: 90 },
    { clave: 'SE', nombre: 'Sureste', grados: 135 },
    { clave: 'S', nombre: 'Sur', grados: 180 },
    { clave: 'SO', nombre: 'Suroeste', grados: 225 },
    { clave: 'O', nombre: 'Oeste', grados: 270 },
    { clave: 'NO', nombre: 'Noroeste', grados: 315 },
];

/**
 * El pozo "a tantos metros, hacia tal lado" del trazo, para quien no sabe
 * marcarlo: el punto en ese rumbo desde el centro de la parcela cuya orilla
 * más cercana queda JUSTO a `metros` (la misma medida que `bordeMasCercano`,
 * por donde entra la tubería). Con `rumbo` nulo, el lado más cercano a lo
 * sembrado (`objetivo`, [lng, lat]): el tendido más corto. Pedido: "a la
 * distancia más corta a esa cantidad… elegir hacia qué lado… si no
 * selecciona, que se calcule solo la mejor posición".
 *
 * @returns {{ punto: [number, number], rumbo: string } | null}
 */
export function pozoADistancia(vertices, metros, rumbo = null, objetivo = null) {
    if (!Array.isArray(vertices) || vertices.length < 3 || !(metros > 0)) return null;
    const c = [
        vertices.reduce((s, v) => s + v[0], 0) / vertices.length,
        vertices.reduce((s, v) => s + v[1], 0) / vertices.length,
    ];
    const mLat = metrosPorGradoLat(c[1]);
    const mLng = metrosPorGradoLng(c[1]);
    const enRumbo = (grados) => {
        const ux = Math.sin(grados * Math.PI / 180);
        const uy = Math.cos(grados * Math.PI / 180);
        const en = (t) => [c[0] + (ux * t) / mLng, c[1] + (uy * t) / mLat];
        const lejos = (t) => {
            const p = en(t);
            return pointInRing(p[0], p[1], vertices) ? 0 : (bordeMasCercano(vertices, p)?.distanciaM ?? 0);
        };
        // Más allá del vértice más adelantado en ese rumbo, a `metros`, la
        // orilla queda a `metros` o más: el punto buscado está antes.
        let hi = Math.max(...vertices.map(([lng, lat]) => (lng - c[0]) * mLng * ux + (lat - c[1]) * mLat * uy)) + metros;
        let lo = 0;
        for (let i = 0; i < 40; i++) {
            const t = (lo + hi) / 2;
            if (lejos(t) < metros) lo = t; else hi = t;
        }
        return en(hi);
    };
    if (rumbo) {
        const r = RUMBOS_POZO.find((x) => x.clave === rumbo);
        return r ? { punto: enRumbo(r.grados), rumbo: r.clave } : null;
    }
    const meta = objetivo ?? c;
    let mejor = null;
    for (const r of RUMBOS_POZO) {
        const p = enRumbo(r.grados);
        const d = Math.hypot((p[0] - meta[0]) * mLng, (p[1] - meta[1]) * mLat);
        if (!mejor || d < mejor.d) mejor = { d, punto: p, rumbo: r.clave };
    }
    return { punto: mejor.punto, rumbo: mejor.rumbo };
}
