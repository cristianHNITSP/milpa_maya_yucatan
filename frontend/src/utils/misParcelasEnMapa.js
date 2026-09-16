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

// ── La parcela que se está MIRANDO, sin tener que tocar nada ────────────
//
// Reportado: "la parcela sí o sí debe mostrarse en el mapa, no que salga ese
// indicador y tenga que presionarlo para que se renderice; ese icono es para
// cuando me alejo mucho y pueda ubicarla visualmente".
//
// Así que la parcela a la vista se elige SOLA a partir de la cámara: de
// entre las que caen en el encuadre, la más cercana al centro. Con una en
// Mérida y otra en Progreso nunca hay dos a la vez; con dos vecinas gana la
// que se está mirando y la otra conserva su contorno (ver
// `contornosDeParcelas`). Por debajo del zoom mínimo no se elige ninguna: a
// esa escala manda la chincheta.
export const ZOOM_PARCELA_VISTA = 15;
// Un nivel de holgura para soltarla: sin histéresis, al borde del zoom la
// parcela aparecía y desaparecía a cada rueda.
export const ZOOM_SOLTAR_VISTA = 14;

/**
 * @param parcelas  la lista normalizada
 * @param {{ zoom:number, centro:[lng,lat], limites:[[w,s],[e,n]] }} vista
 * @param actualId  la que ya está a la vista (para la histéresis), o null
 * @returns la parcela a mostrar, o null
 */
export function parcelaAutoVista(parcelas, vista, actualId = null) {
    if (!vista || !Number.isFinite(vista.zoom)) return null;
    const umbral = actualId != null ? ZOOM_SOLTAR_VISTA : ZOOM_PARCELA_VISTA;
    if (vista.zoom < umbral) return null;
    const [[w, s], [e, n]] = vista.limites;
    // ── Con HOLGURA, y por la caja de la parcela, no por su centro ────────
    //
    // Reportado: "solo por salirme de la vista de ese chunk por un muy poco
    // desaparece por completo". Era esto: se exigía el CENTROIDE dentro del
    // encuadre, así que con la mitad de la parcela aún en pantalla ya se
    // soltaba y quedaba solo su contorno. Ahora entra mientras su caja toque
    // el encuadre ensanchado media pantalla por cada lado.
    const hx = (e - w) * 0.5;
    const hy = (n - s) * 0.5;
    const toca = (p) => {
        const caja = cajaDe(p);
        return caja && caja[2] >= w - hx && caja[0] <= e + hx && caja[3] >= s - hy && caja[1] <= n + hy;
    };
    const dentro = (parcelas ?? []).filter(toca);
    if (!dentro.length) return null;
    const porCercania = parcelasPorCercania(dentro, vista.centro);
    // Histéresis: la que ya se mira se conserva mientras siga tocando el
    // encuadre, salvo que OTRA tenga su centro dentro de la pantalla y la
    // actual ya no — que es pasar de una parcela a su vecina.
    const actual = actualId != null
        ? porCercania.find((p) => Number(String(p.id).replace(/^PRC-/, '')) === Number(actualId))
        : null;
    if (actual) {
        const centroEn = (p) => Array.isArray(p.coords)
            && p.coords[0] >= w && p.coords[0] <= e && p.coords[1] >= s && p.coords[1] <= n;
        const rival = porCercania.find((p) => p !== actual && centroEn(p));
        if (!rival || centroEn(actual)) return actual;
        return rival;
    }
    return porCercania[0] ?? null;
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
