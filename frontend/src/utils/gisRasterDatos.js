import { ENTORNO } from './entorno';
// Rasters GIS calculados por el backend (backend/app/gis/raster.py):
// interpolación IDW real sobre datos NASA (ET0/precipitación/irradiación) y
// pozos (nivel freático), más un índice de aptitud compuesto. Abiertos
// temporalmente sin token (ver el comentario en backend/app/gis/routes.py) —
// por eso este módulo hace fetch directo, sin ningún header de autenticación.
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';

// Ver la nota en utils/apiCliente.js: vacía = mismo origen, vía proxy de Vite.
const API_BASE = ENTORNO.API_BASE;
export const GIS_BASE = `${API_BASE}/api/gis`;

// Una entrada por dimensión visible en el selector (PreferenciasMenu.jsx).
// `propKey` es el nombre de propiedad que devuelve cada endpoint (fijado en
// raster.py vía `prop_key=`) — si el backend cambia ese nombre, este es el
// único lugar del frontend que hay que tocar.
export const DIMENSIONES_RASTER = [
    { id: 'aptitud', endpoint: 'aptitud', propKey: 'aptitud', label: 'Aptitud agrícola', unidad: '0–100', necesitaMes: true },
    { id: 'irradiacion', endpoint: 'irradiacion', propKey: 'irradiacion_hsp', label: 'Irradiación solar', unidad: 'HSP/día', necesitaMes: true },
    { id: 'precipitacion', endpoint: 'precipitacion', propKey: 'precipitacion_mm', label: 'Precipitación', unidad: 'mm/mes', necesitaMes: true },
    { id: 'et0', endpoint: 'et0', propKey: 'et0_mm', label: 'Evapotranspiración (ET0)', unidad: 'mm/mes', necesitaMes: true },
    { id: 'evaporacion', endpoint: 'evaporacion', propKey: 'evaporacion_mm', label: 'Evaporación', unidad: 'mm/mes', necesitaMes: true },
    { id: 'nivel_freatico', endpoint: 'nivel_freatico', propKey: 'nivel_freatico_m', label: 'Nivel freático', unidad: 'm de profundidad', necesitaMes: false },
    // Suelo y pendiente, estimados a ~250 m (backend gis/suelo.py): orientan, no
    // miden. Mismo contrato que las demás: una grilla estatal sin mes.
    { id: 'arcilla', endpoint: 'arcilla', propKey: 'arcilla_pct', label: 'Arcilla del suelo', unidad: '%', necesitaMes: false },
    { id: 'arena', endpoint: 'arena', propKey: 'arena_pct', label: 'Arena del suelo', unidad: '%', necesitaMes: false },
    { id: 'ph', endpoint: 'ph', propKey: 'ph', label: 'Acidez del suelo (pH)', unidad: 'pH', necesitaMes: false },
    { id: 'pendiente', endpoint: 'pendiente', propKey: 'pendiente_pct', label: 'Pendiente del terreno', unidad: '% de pendiente', necesitaMes: false },
];

export const dimensionPorId = (id) => DIMENSIONES_RASTER.find((d) => d.id === id) || DIMENSIONES_RASTER[0];

const mesActual = () => new Date().getMonth() + 1; // mes calendario actual: la vista "de ahora"

// ── Descarga sin conexión ────────────────────────────────────────────────
// Estas capas son ESTATALES (una sola grilla sobre todo Yucatán, no una
// por municipio — ver backend/app/gis/_helpers.py::make_grid), así que no
// hay un recorte "por zona" real que hacer sin inventar uno arbitrario: se
// guardan como UN solo paquete compartido (utils/rasterOffline.js lo expone
// en la misma pantalla de Preferencias → Datos sin conexión, junto a las
// descargas del estado completo).
//
// Filesystem de Capacitor, NO idb-keyval — mismo plugin que ya usa
// utils/relieveOffline.js para el .pmtiles, y por el mismo motivo: en
// iOS/Android nativo escribe un archivo real en el almacenamiento de la
// app (más protegido de limpiezas del sistema que el IndexedDB del
// WebView, que es donde vive idb-keyval); en un navegador de escritorio o
// móvil, el propio plugin cae solo a su implementación web (que por dentro
// SÍ es IndexedDB) — no hace falta preguntar "¿estoy en nativo?" en ningún
// lado, el plugin ya se autodetecta. Regiones aisladas con señal pobre son
// justo el caso de uso: que sobreviva mejor que el mínimo común es lo que
// importa.
//
// Encoding.UTF8 (no base64): a diferencia del .pmtiles, que es binario,
// esto es JSON de texto — Filesystem lo escribe/lee como texto plano
// directo, sin el ida-y-vuelta de bytesABase64/base64ABytes que sí necesita
// relieveOffline.js para datos binarios.
const CARPETA_OFFLINE = 'raster-capas';
const rutaArchivoOffline = (clave) => `${CARPETA_OFFLINE}/${clave}.json`;
export const claveOffline = (dimId, mes) => `${dimId}-${mes}`;

async function guardarCapaOffline(clave, valor) {
    await Filesystem.mkdir({ path: CARPETA_OFFLINE, directory: Directory.Data, recursive: true }).catch(() => {});
    await Filesystem.writeFile({
        path: rutaArchivoOffline(clave),
        directory: Directory.Data,
        data: JSON.stringify(valor),
        encoding: Encoding.UTF8,
    });
}

/** null si no hay copia guardada (nunca se descargó, o se borró) — nunca lanza. */
export async function leerCapaOffline(clave) {
    try {
        const { data } = await Filesystem.readFile({ path: rutaArchivoOffline(clave), directory: Directory.Data, encoding: Encoding.UTF8 });
        return JSON.parse(data);
    } catch {
        return null;
    }
}

/** Claves de TODO lo guardado (no solo el mes actual) — para poder limpiar meses viejos al borrar. */
export async function listarClavesOffline() {
    try {
        const { files } = await Filesystem.readdir({ path: CARPETA_OFFLINE, directory: Directory.Data });
        return files
            .map((f) => (typeof f === 'string' ? f : f.name)) // versiones de Filesystem difieren: string[] vs FileInfo[]
            .filter((nombre) => nombre.endsWith('.json'))
            .map((nombre) => nombre.slice(0, -5));
    } catch {
        return []; // carpeta aún no existe (nunca se descargó nada) — no es un error
    }
}

export async function borrarCapaOffline(clave) {
    await Filesystem.deleteFile({ path: rutaArchivoOffline(clave), directory: Directory.Data }).catch(() => {});
}

// Caché en memoria (vive mientras la pestaña esté abierta): el mapa y la
// leyenda piden la misma capa por separado (ver MapView.jsx y
// LeyendaRaster.jsx) y no tiene sentido duplicar la petición de red — ambos
// comparten la misma promesa. Distinta del store offline de arriba, que
// persiste entre sesiones.
const cacheEnMemoria = new Map();

/**
 * Descarga (o reutiliza de caché) el GeoJSON de una dimensión, con el mínimo
 * y máximo REALES calculados sobre las celdas recibidas — el mapa y la
 * leyenda usan estos mismos min/max para que el color pintado y el
 * gradiente de la leyenda coincidan exacto.
 *
 * Todo fetch exitoso se guarda en el store offline de PASO (así que
 * descargar el paquete offline — ver rasterOffline.js — es, literalmente,
 * llamar esta función una vez por dimensión mientras hay red). Si el fetch
 * falla (sin red, mantenimiento, CORS…) se cae al paquete guardado si
 * existe, antes de rendirse — no hace falta que quien llama sepa si está
 * online o no.
 *
 * Devuelve null si no hay ni respuesta de red ni copia local: quien llama
 * debe dejar la capa en su último estado o vacía, nunca inventar datos.
 */
export async function obtenerCapaRaster(dimensionId) {
    const dim = dimensionPorId(dimensionId);
    const mes = mesActual();
    const clave = claveOffline(dim.id, dim.necesitaMes ? mes : 'na');

    if (cacheEnMemoria.has(clave)) return cacheEnMemoria.get(clave);

    const promesa = (async () => {
        try {
            const url = dim.necesitaMes
                ? `${GIS_BASE}/raster/${dim.endpoint}?mes=${mes}`
                : `${GIS_BASE}/raster/${dim.endpoint}`;
            const res = await fetch(url);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const featureCollection = await res.json();
            const resultado = parsearCapaRaster(dim, featureCollection);
            if (resultado) {
                // SÍ se espera (a diferencia de un intento anterior sin
                // await): si esto no bloquea, "descargar el paquete offline"
                // (rasterOffline.js) podía reportarse listo ANTES de que el
                // archivo terminara de escribirse — bug real, medido: el
                // primer chequeo justo después de descargar daba "no
                // descargado" aunque el archivo ya estaba en camino. Un JSON
                // de este tamaño (cientos de KB) escribe en milisegundos, así
                // que esperarlo no se nota.
                await guardarCapaOffline(clave, resultado).catch(() => {});
            }
            return resultado;
        } catch {
            // Sin red (o el fetch falló por otra razón): usar la copia
            // descargada si el usuario la pidió de antemano.
            return await leerCapaOffline(clave);
        }
    })();

    cacheEnMemoria.set(clave, promesa);
    const resultado = await promesa;
    if (!resultado) cacheEnMemoria.delete(clave); // no cachear fallos: reintentar la próxima vez
    return resultado;
}

/**
 * De un FeatureCollection crudo (lo que devuelve el backend) a la forma que
 * usan MapView/LeyendaRaster: min/max reales + la grilla cruda para el
 * relieve continuo. Aparte de obtenerCapaRaster() para que
 * utils/rasterOffline.js pueda reutilizarla si alguna vez necesita parsear
 * sin pasar por el fetch (hoy no lo necesita: descarga = llamar
 * obtenerCapaRaster, que ya guarda solo).
 */
export function parsearCapaRaster(dim, featureCollection) {
    // Min/max sobre las celdas YA RECORTADAS al estado real (no la
    // península completa, ver backend/app/gis/analisis.py): el rango que ve
    // la leyenda y el que pinta el mapa reflejan Yucatán de verdad, no un
    // bbox más ancho que lo infla o lo achata.
    let min = Infinity, max = -Infinity;
    for (const f of featureCollection.features || []) {
        const v = f.properties?.[dim.propKey];
        if (typeof v !== 'number' || Number.isNaN(v)) continue;
        if (v < min) min = v;
        if (v > max) max = v;
    }
    if (!Number.isFinite(min)) return null; // sin celdas útiles

    // Grilla CRUDA y completa (sin recortar, metadata.grid — ver raster.py)
    // para el tinte de color continuo (utils/rasterCapaColor.js): necesita
    // un rectángulo sin huecos para interpolar, el recorte a la geometría
    // real de Yucatán lo hace ese módulo, punto por punto — no esta grilla.
    const meta = featureCollection.metadata || {};
    const g = meta.grid;
    const [lonMin, latMin] = meta.bbox || [];
    const grid = g && lonMin != null
        ? { ancho: g.ancho, alto: g.alto, valores: g.valores, lonMin, latMin, res: meta.resolucion_grados }
        : null;

    return { featureCollection, min, max, propKey: dim.propKey, dimension: dim, grid };
}

/** Claves (dimensión-mes) de las 6 capas para el mes actual — usado por rasterOffline.js. */
export const clavesDelMesActual = () => {
    const mes = mesActual();
    return DIMENSIONES_RASTER.map((d) => claveOffline(d.id, d.necesitaMes ? mes : 'na'));
};
