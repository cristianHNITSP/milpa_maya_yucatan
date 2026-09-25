// ¿El trazo en curso se encima con alguna parcela ya trazada?
//
// Reportado: "que las parcelas se vean entre ellas, para validar que no pueda
// trazar o dimensionar sobre una parcela que ya tracé". El que manda es el
// backend (backend/app/gis/traslape.py: área común > 1 m² → 409), porque una
// pantalla se puede saltar; esto es el mismo criterio en vivo, para avisar
// MIENTRAS se marcan las esquinas y no al guardar.
//
// Tocarse por el lindero NO es encimarse (dos parcelas vecinas comparten
// orilla), así que no basta con "se intersectan": se busca un cruce PROPIO de
// lados, o un punto de una claramente DENTRO de la otra (a más de
// `HOLGURA_M` de su borde).
import { metrosPorGradoLat, metrosPorGradoLng } from './mecates';

const HOLGURA_M = 0.3;

const aMetros = (lat0, lng0) => {
    const mLat = metrosPorGradoLat(lat0);
    const mLng = metrosPorGradoLng(lat0);
    return ([lng, lat]) => [(lng - lng0) * mLng, (lat - lat0) * mLat];
};

const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** Cruce PROPIO: los dos segmentos se atraviesan (tocarse o ir encimados
 *  por el mismo lindero no cuenta). */
function secruzan(a, b, c, d) {
    const eps = 1e-6;
    const o1 = orient(a, b, c); const o2 = orient(a, b, d);
    const o3 = orient(c, d, a); const o4 = orient(c, d, b);
    return ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps))
        && ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps));
}

function dentro([x, y], anillo) {
    let si = false;
    for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
        const [xi, yi] = anillo[i]; const [xj, yj] = anillo[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) si = !si;
    }
    return si;
}

function distanciaAlBorde(p, anillo) {
    let min = Infinity;
    for (let i = 0; i < anillo.length; i++) {
        const a = anillo[i]; const b = anillo[(i + 1) % anillo.length];
        const dx = b[0] - a[0]; const dy = b[1] - a[1];
        const l2 = dx * dx + dy * dy || 1e-12;
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
        min = Math.min(min, Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)));
    }
    return min;
}

const claramenteDentro = (p, anillo) => dentro(p, anillo) && distanciaAlBorde(p, anillo) > HOLGURA_M;

const caja = (anillo) => anillo.reduce(
    ([x0, y0, x1, y1], [x, y]) => [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)],
    [Infinity, Infinity, -Infinity, -Infinity],
);

// Muestras por lado de la rejilla con la que se busca área común. 24×24 sobre
// la caja común: un traslape más chico que una celda puede escaparse aquí —
// lo atrapa el backend, que mide el área exacta.
const MUESTRAS = 24;

/** ¿Se enciman los dos anillos (en metros locales)? */
export function seEnciman(a, b) {
    const [ax0, ay0, ax1, ay1] = caja(a);
    const [bx0, by0, bx1, by1] = caja(b);
    const x0 = Math.max(ax0, bx0); const y0 = Math.max(ay0, by0);
    const x1 = Math.min(ax1, bx1); const y1 = Math.min(ay1, by1);
    if (x1 - x0 <= HOLGURA_M || y1 - y0 <= HOLGURA_M) return false;
    for (let i = 0; i < a.length; i++) {
        for (let j = 0; j < b.length; j++) {
            if (secruzan(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
        }
    }
    // Sin cruces de lados puede haber igual área común: una dentro de otra,
    // idénticas, o alineadas compartiendo linderos (dos rectángulos de la
    // misma altura corridos: ningún lado se CRUZA). Se busca un punto que
    // esté claramente dentro de las dos.
    for (let i = 0; i < MUESTRAS; i++) {
        for (let j = 0; j < MUESTRAS; j++) {
            const p = [x0 + ((i + 0.5) / MUESTRAS) * (x1 - x0), y0 + ((j + 0.5) / MUESTRAS) * (y1 - y0)];
            if (claramenteDentro(p, a) && claramenteDentro(p, b)) return true;
        }
    }
    return false;
}

/**
 * La primera parcela de `parcelas` con la que se encima el trazo `vertices`
 * ([lng, lat][]), o null. `omitirId` es la que se está editando.
 */
export function parcelaEncimada(vertices, parcelas, omitirId = null) {
    if (!Array.isArray(vertices) || vertices.length < 3) return null;
    const conv = aMetros(vertices[0][1], vertices[0][0]);
    const nuevo = vertices.map(conv);
    for (const p of parcelas ?? []) {
        const v = p?.vertices;
        if (!Array.isArray(v) || v.length < 3) continue;
        const id = Number(String(p.id).replace(/^PRC-/, ''));
        if (omitirId != null && id === Number(omitirId)) continue;
        if (seEnciman(nuevo, v.map(conv))) return p;
    }
    return null;
}
