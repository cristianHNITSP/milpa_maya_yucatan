import { pointInRing } from './geo';
// Dónde están MIS parcelas, en el mapa grande.
//
// Reportado: "no veo ningún icono especial para ubicar mis parcelas que están
// en el mapa grande, y luego en Mis Parcelas no hay un elemento que me
// redirija a dicha parcela pero en el mapa grande, y no estoy seguro de si
// reflejan en tiempo real su estado".
//
// Las tres cosas son la misma: el mapa grande solo sabía pintar UNA parcela,
// la que traía `pedirVerEnMapa` desde el menú de una tarjeta. Las demás no
// existían ahí, así que no había nada que tocar ni nada que se actualizara.
//
// ── Qué se pinta, y por qué el centroide y no el trazo ──────────────────
//
// Una chincheta por parcela, en su centroide. El TRAZO de cada una también
// viaja en la lista (`vertices`), pero a la escala a la que se busca una
// parcela —un municipio entero en pantalla— un polígono de 80 m es medio
// píxel: no se ve, y dibujar cien de ellos costaría lo mismo que si se
// vieran. La chincheta se ve a cualquier zoom, colisiona con sus vecinas y
// se puede tocar con el dedo. El trazo ya lo dibuja `dibujo` cuando se abre
// una en concreto.
//
// ── El estado va en el COLOR ────────────────────────────────────────────
//
// Es lo que se quería saber de un vistazo ("si reflejan en tiempo real su
// estado"): calculada, recalculada, borrador o revisión. Los colores son
// tokens del tema, no hex sueltos (§2), y los resuelve quien pinta — este
// módulo solo dice a qué GRUPO pertenece cada parcela.

/** Los cuatro grupos, en el orden en que importan. */
export const ESTADOS_PARCELA = ['calculada', 'revision', 'borrador', 'inactiva'];

/**
 * A qué grupo pertenece una parcela ya normalizada
 * (`utils/parcelasGuardadas.js::normalizar`, que deja `estadoProyecto` con
 * la etiqueta que se le enseña al usuario).
 */
export function grupoDeParcela(p) {
    const e = String(p?.estadoProyecto ?? '').toLowerCase();
    if (e === 'calculado' || e === 'recalculado') return 'calculada';
    if (e === 'revisión' || e === 'revision') return 'revision';
    if (e === 'inactivo') return 'inactiva';
    return 'borrador';
}

/**
 * La colección de puntos para la capa. Pura: entra la lista normalizada,
 * sale el GeoJSON.
 *
 * `omitirId` es la parcela que ya se está viendo con su trazo dibujado: su
 * chincheta sobraría encima de su propio contorno.
 */
export function coleccionDeParcelas(parcelas, omitirId = null) {
    const features = [];
    for (const p of parcelas ?? []) {
        const c = p?.coords;
        if (!Array.isArray(c) || c.length < 2
            || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
        // `id` viene como "PRC-123" de `normalizar`; el numérico es el que
        // entienden el resto de las API y `pedirAbrirDetalle`.
        const numerico = Number(String(p.id).replace(/^PRC-/, ''));
        if (!Number.isFinite(numerico)) continue;
        if (omitirId != null && numerico === Number(omitirId)) continue;
        features.push({
            type: 'Feature',
            // `id` numérico a nivel de rasgo: es lo que `setFeatureState` y
            // las consultas de MapLibre necesitan.
            id: numerico,
            properties: {
                parcelaId: numerico,
                nombre: p.nombre || `Parcela ${numerico}`,
                grupo: grupoDeParcela(p),
                // Para el rótulo: "2.4 ha" dice más que el nombre cuando
                // hay varias con nombres parecidos.
                hectareas: p.areaM2 ? +(p.areaM2 / 10000).toFixed(2) : null,
            },
            geometry: { type: 'Point', coordinates: [Number(c[0]), Number(c[1])] },
        });
    }
    return { type: 'FeatureCollection', features };
}

/** El encuadre que las contiene a todas, o `null` si no hay ninguna.
 *  `[[oeste, sur], [este, norte]]`, como lo quiere `map.fitBounds`. */
export function encuadreDeParcelas(coleccion) {
    let o = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const f of coleccion?.features ?? []) {
        const [lng, lat] = f.geometry.coordinates;
        if (lng < o) o = lng;
        if (lng > e) e = lng;
        if (lat < s) s = lat;
        if (lat > n) n = lat;
    }
    return Number.isFinite(o) ? [[o, s], [e, n]] : null;
}

/**
 * Las parcelas ORDENADAS por cercanía a un punto, con su distancia.
 *
 * Reportado: "debe ser ubicable, o sea que si me alejo, una opción que me
 * mande de nuevo a las N parcelas que tengo dimensionadas (recuerda que uno
 * puede estar en Mérida y otra en Progreso, por lo tanto se requiere un mejor
 * sistema)".
 *
 * Ese es justo el caso que rompe un "centrar en mis parcelas" a secas: con
 * una en Mérida y otra en Progreso, el encuadre que las contiene a las dos
 * deja las dos como dos puntos en un mapa de medio estado. Por eso lo que se
 * ofrece es una LISTA por cercanía —"la de aquí al lado" primero— y el
 * encuadre de todas como una opción más, no como la única.
 *
 * Distancia en línea recta, con la corrección de longitud por latitud. Basta:
 * sirve para ordenar y para decir "a 32 km", no para navegar.
 */
export function parcelasPorCercania(parcelas, desde) {
    const [lng0, lat0] = Array.isArray(desde) ? desde : [null, null];
    const mLat = 111132;
    const mLng = 111320 * Math.cos(((lat0 ?? 21) * Math.PI) / 180);
    const lista = [];
    for (const p of parcelas ?? []) {
        const c = p?.coords;
        if (!Array.isArray(c) || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
        const metros = (lng0 == null || lat0 == null) ? null
            : Math.hypot((c[0] - lng0) * mLng, (c[1] - lat0) * mLat);
        lista.push({ ...p, metros });
    }
    // Sin punto de referencia no hay cercanía que ordenar: alfabético, que es
    // el orden que alguien puede predecir.
    if (lng0 == null) return lista.sort((a, b) => String(a.nombre).localeCompare(String(b.nombre)));
    return lista.sort((a, b) => a.metros - b.metros);
}

/** "a 320 m" / "a 32 km". `null` si no se sabe desde dónde. */
export function distanciaLegible(metros) {
    if (!Number.isFinite(metros)) return null;
    if (metros < 1000) return `a ${Math.round(metros / 10) * 10} m`;
    if (metros < 10000) return `a ${(metros / 1000).toFixed(1)} km`;
    return `a ${Math.round(metros / 1000)} km`;
}

// ── La parcela que se está MIRANDO: la que se TOCA ──────────────────────
//
// Antes se elegía sola desde la cámara (la más cercana al centro en cada
// `moveend`). Reportado después: con parcelas juntas, girar o hacer zoom
// rápido la cambiaba o la soltaba a media carga, y "es algo molesto". Pedido
// explícito: que no dependa del ángulo ni del centroide, que se cargue al
// PRESIONARLA; mientras tanto su contorno gris dice "aquí hay algo".
//
// Por debajo de este zoom manda la chincheta y la parcela a la vista se
// suelta (a esa escala sus mecates ni se distinguen). 15: el mismo zoom al
// que las chinchetas dejan de ser círculos con número (MapView.jsx) —
// pedido: "donde hay chincheta, ninguna parcela cargada".
export const ZOOM_SOLTAR_VISTA = 15;
// Desde aquí un toque CARGA la parcela; por debajo solo acerca la cámara
// (pedido: "nunca debe cargarlas, debo darle la confirmación").
export const ZOOM_CARGAR_VISTA = 16;

// ── Por TAMAÑO EN PANTALLA, no por zoom fijo ─────────────────────────────
// Pedido: "si la parcela es muy chica y la info choca, a cierto zoom
// volverla chincheta; si es más grande y espaciosa, más tolerancia". Una
// parcela de 4 mecates a z16 mide ~60 px y sus rótulos se enciman; una de
// 9 ha a z14 mide ~200 px y se lee bien. Se mira el lado mayor de su caja
// proyectada, con histéresis para que no parpadee en el borde.
export const PX_SOLTAR_VISTA = 90;
export const PX_CARGAR_VISTA = 140;

/** El lado mayor, en píxeles de pantalla, de la caja de `vertices`. */
export function ladoEnPantalla(map, vertices) {
    if (!map || !Array.isArray(vertices) || vertices.length < 3) return 0;
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const v of vertices) {
        const p = map.project(v);
        x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
        y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    const lado = Math.max(x1 - x0, y1 - y0);
    return Number.isFinite(lado) ? lado : 0;
}

/**
 * La parcela bajo el punto tocado, o null. Si dos se encimaran, la de caja
 * más chica: la que está dentro de la otra es la que se quiso tocar.
 * @param parcelas  la lista normalizada
 * @param {[number, number]} punto  [lng, lat]
 */
export function parcelaEnPunto(parcelas, [lng, lat]) {
    let mejor = null;
    let areaMejor = Infinity;
    for (const p of parcelas ?? []) {
        if (!(p?.vertices?.length >= 3) || !pointInRing(lng, lat, p.vertices)) continue;
        const [w, s, e, n] = cajaDe(p);
        const area = (e - w) * (n - s);
        if (area < areaMejor) { mejor = p; areaMejor = area; }
    }
    return mejor;
}

/** [w, s, e, n] de los vértices de una parcela, o de su centro si no tiene
 *  trazo. `null` sin ninguna de las dos cosas. */
function cajaDe(p) {
    const v = p?.vertices;
    if (Array.isArray(v) && v.length >= 3) {
        let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
        for (const [x, y] of v) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
        return [w, s, e, n];
    }
    const c = p?.coords;
    return Array.isArray(c) ? [c[0], c[1], c[0], c[1]] : null;
}

/**
 * Los CONTORNOS de todas las parcelas, para dibujarlos siempre — la que se
 * está mirando trae además sus mecates, tuberías y equipo por su propio
 * camino, así que se omite aquí para no pintar su borde dos veces.
 */
export function contornosDeParcelas(parcelas, omitirId = null) {
    const features = [];
    for (const p of parcelas ?? []) {
        const v = p?.vertices;
        if (!Array.isArray(v) || v.length < 3) continue;
        const id = Number(String(p.id).replace(/^PRC-/, ''));
        if (omitirId != null && id === Number(omitirId)) continue;
        features.push({
            type: 'Feature',
            properties: { parcelaId: id, nombre: p.nombre, grupo: grupoDeParcela(p) },
            geometry: { type: 'Polygon', coordinates: [[...v, v[0]]] },
        });
    }
    return { type: 'FeatureCollection', features };
}
