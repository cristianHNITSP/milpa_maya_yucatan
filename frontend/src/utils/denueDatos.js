// Negocios reales (DENUE/INEGI) para complementar los íconos de POI de
// OpenStreetMap — ver backend/app/gis/denue.py para el porqué completo:
// verificado en vivo que OSM casi no tiene nada mapeado en pueblos chicos de
// Yucatán (Telchac Pueblo: 9 POI de OSM, 2 útiles, contra 345 negocios
// reales en DENUE a 1.5km del centro). Este archivo solo pide los datos al
// endpoint propio (que ya hace de intermediario ante INEGI, con caché); la
// categoría que devuelve cada negocio (`categoria`) ya viene resuelta a uno
// de los 6 grupos de utils/poiIconos.js, así que un negocio de DENUE usa
// exactamente el mismo glifo que uno de OSM sin tratamiento aparte aquí.
import { GIS_BASE } from './gisRasterDatos';

/**
 * Negocios de DENUE en un radio (metros) alrededor de un punto, como
 * FeatureCollection GeoJSON lista para `source.setData()`. `signal` para
 * cancelar la petición anterior si el usuario ya movió la cámara de nuevo
 * (mismo patrón AbortController que utils/buscarLugar.js).
 */
export async function negociosDenueGeoJSON(lat, lng, radioM, signal) {
    const params = new URLSearchParams({
        lat: String(lat),
        lng: String(lng),
        radio: String(Math.round(radioM)),
    });
    try {
        const res = await fetch(`${GIS_BASE}/denue?${params}`, { signal });
        // `null` = no se pudo saber. Es DISTINTO de una lista vacía, que
        // significa "aquí no hay negocios" — y quien llame tiene que poder
        // diferenciarlos: pintar la lista vacía de una petición fallida
        // BORRA del mapa los negocios que ya estaban.
        if (!res.ok) return null;
        const negocios = await res.json();
        return {
            type: 'FeatureCollection',
            features: negocios.map((n) => ({
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [n.lng, n.lat] },
                properties: { nombre: n.nombre, categoria: n.categoria },
            })),
        };
    } catch {
        // Cancelada (hay otra petición en camino), sin red, o agotó el
        // tiempo. Devuelve `null`, NO una lista vacía.
        //
        // Antes devolvía vacío y ese era el fallo de "los negocios aparecen
        // y desaparecen": al mover el mapa se cancela la petición anterior,
        // esa cancelación resolvía como "cero negocios", y el mapa se
        // vaciaba solo. Cuanto más te movías, más se borraba.
        return null;
    }
}


// ── Rejilla fija de celdas ───────────────────────────────────────────────────
//
// POR QUÉ una rejilla y no seguir pidiendo "centro + radio":
//
// Los negocios de DENUE NO cambian de un momento a otro — es un registro
// oficial, no un dato vivo. Pero pidiéndolos por centro+radio, cada píxel que
// se mueve la cámara produce unas coordenadas distintas, o sea una clave de
// caché distinta: ni el caché del navegador ni el del backend (que indexa por
// lat/lng/radio, ver gis/denue.py) aciertan nunca. El resultado era pedir una
// y otra vez, al backend y a INEGI, exactamente los mismos negocios.
//
// Con la rejilla el espacio deja de ser continuo: una celda se pide UNA vez,
// se guarda, y a partir de ahí moverse o hacer zoom sobre esa zona no cuesta
// ni una petición. Y como cada celda llega por su cuenta, los negocios se van
// pintando CONFORME LLEGAN en vez de esperar a que termine todo.
// 0.04° ≈ 4.4 km de lado, con un radio de 3000 m (el tope del backend) que
// la cubre de sobra: desde el centro de la celda, 3 km alcanzan cualquier
// esquina (media diagonal ≈ 3.1 km) y aún sobra margen hacia afuera.
const CELDA_GRADOS = 0.04;
const RADIO_CELDA_M = 3000;

// Celdas por movimiento.
//
// Estuvo en 1 mientras los negocios venían de la API de INEGI: con 9, esa
// API rechazaba las nueve consultas (`BadStatusLine('HTTP/1.1 000')` en los
// logs) y el mapa se quedaba vacío. Ahora los datos viven en NUESTRA base
// (ver backend/scripts/denue_carga.py) y cada consulta tarda ~0.35 s sin
// límite de uso, así que se pueden pedir varias sin castigo a nadie.
//
// 4 cubre una pantalla ancha sin dispararse; el resto llega al moverte.
const MAX_CELDAS_POR_VISTA = 4;
const MAX_CELDAS_EN_MEMORIA = 120;            // ~250 km² de negocios guardados

// clave de celda -> array de features.
//
// Se guarda TAMBIÉN en localStorage, y no es un lujo: el servicio de INEGI
// rechaza consultas cuando lo aprietas (comprobado en los logs: tras una
// ráfaga empezó a responder `BadStatusLine('HTTP/1.1 000')` a todo, incluso
// a peticiones sueltas). Sin persistir, un usuario que abre la app en uno de
// esos ratos se queda con el mapa pelón aunque ayer ya hubiera cargado esa
// zona. Con el respaldo en disco, ve los negocios de la última vez.
const CLAVE_DISCO = 'simdes:denue:celdas';
const celdas = new Map(cargarDeDisco());

function cargarDeDisco() {
    try {
        const crudo = localStorage.getItem(CLAVE_DISCO);
        return crudo ? Object.entries(JSON.parse(crudo)) : [];
    } catch {
        // Sin localStorage (modo privado), lleno, o guardado corrupto: se
        // arranca en blanco. No es motivo para romper el mapa.
        return [];
    }
}

let guardadoPendiente = null;
function guardarEnDisco() {
    // Se aplaza: durante una carga se llama por cada celda, y serializar
    // miles de negocios en cada una bloquearía el hilo principal.
    clearTimeout(guardadoPendiente);
    guardadoPendiente = setTimeout(() => {
        try {
            localStorage.setItem(CLAVE_DISCO, JSON.stringify(Object.fromEntries(celdas)));
        } catch {
            // Cuota llena: se tira lo más viejo y se reintenta una vez. Si
            // tampoco cabe, se sigue con el caché en memoria y ya.
            const mitad = Math.floor(celdas.size / 2);
            for (let i = 0; i < mitad; i += 1) celdas.delete(celdas.keys().next().value);
            try {
                localStorage.setItem(CLAVE_DISCO, JSON.stringify(Object.fromEntries(celdas)));
            } catch { /* se queda solo en memoria */ }
        }
    }, 1500);
}

const claveCelda = (i, j) => `${i}:${j}`;
const indiceCelda = (lat, lng) => [Math.floor(lat / CELDA_GRADOS), Math.floor(lng / CELDA_GRADOS)];
const centroCelda = (i, j) => ({
    lat: (i + 0.5) * CELDA_GRADOS,
    lng: (j + 0.5) * CELDA_GRADOS,
});

/** Celdas que tocan el rectángulo visible, de la más cercana al centro hacia
 * afuera — así lo que se ve primero es lo que se pide primero. */
export function celdasDeVista(bounds, centro) {
    const [iMin, jMin] = indiceCelda(bounds.getSouth(), bounds.getWest());
    const [iMax, jMax] = indiceCelda(bounds.getNorth(), bounds.getEast());
    const lista = [];
    for (let i = iMin; i <= iMax; i += 1) {
        for (let j = jMin; j <= jMax; j += 1) {
            const c = centroCelda(i, j);
            lista.push({
                i, j, clave: claveCelda(i, j), centro: c,
                dist: Math.hypot(c.lat - centro.lat, c.lng - centro.lng),
            });
        }
    }
    // De la más cercana al centro hacia afuera: lo que se está mirando es lo
    // primero que se pide. El tope (ver MAX_CELDAS_POR_VISTA) deja fuera el
    // resto a propósito — si te mueves hacia allá, se pedirán entonces.
    lista.sort((a, b) => a.dist - b.dist);
    return lista.slice(0, MAX_CELDAS_POR_VISTA);
}

export const celdaCargada = (clave) => celdas.has(clave);

// ── Freno cuando INEGI nos rechaza ──────────────────────────────────────────
//
// DENUE limita por uso, y con el token de DEMOSTRACIÓN ("PRUEBA", el que
// trae config.py por defecto) el margen es estrecho: comprobado en vivo —
// tras una tanda de consultas empezó a cortar la conexión y devolvía
// `HTTP/1.1 000` a TODO durante varios minutos, incluso a una petición
// suelta con radio chico y llamando directo a INEGI sin pasar por nosotros.
//
// Seguir pidiendo mientras tanto no trae nada y alarga el castigo. Tras un
// fallo se espera antes de reintentar, doblando la espera si sigue fallando.
const ESPERA_MIN_MS = 30_000;
const ESPERA_MAX_MS = 300_000;
let esperaActual = 0;
let reintentarDespuesDe = 0;

/** ¿Toca esperar antes de volver a molestar a INEGI? */
export const enEspera = () => Date.now() < reintentarDespuesDe;

function apuntarFallo() {
    esperaActual = esperaActual ? Math.min(esperaActual * 2, ESPERA_MAX_MS) : ESPERA_MIN_MS;
    reintentarDespuesDe = Date.now() + esperaActual;
}

function apuntarExito() {
    esperaActual = 0;
    reintentarDespuesDe = 0;
}

/** Todos los negocios ya guardados, como FeatureCollection. */
export function negociosAcumulados() {
    const features = [];
    for (const lista of celdas.values()) features.push(...lista);
    return { type: 'FeatureCollection', features };
}

/**
 * Pide UNA celda y la guarda. Devuelve `true` si trajo datos (aunque sean
 * cero negocios: eso también es saber), `false` si no se pudo.
 *
 * Una celda vacía se guarda igual —con lista vacía— para no volver a
 * preguntar por una zona donde ya se sabe que no hay nada.
 */
export async function cargarCelda(celda, signal) {
    const geojson = await negociosDenueGeoJSON(celda.centro.lat, celda.centro.lng, RADIO_CELDA_M, signal);
    if (!geojson) {
        // No se guarda —se reintentará— pero se anota el fallo para no
        // insistir de inmediato.
        apuntarFallo();
        return false;
    }
    apuntarExito();
    if (celdas.size >= MAX_CELDAS_EN_MEMORIA) {
        // Se tira la más vieja: Map conserva el orden de inserción, así que
        // la primera clave es la que lleva más tiempo sin renovarse.
        celdas.delete(celdas.keys().next().value);
    }
    celdas.set(celda.clave, geojson.features);
    guardarEnDisco();
    return true;
}
