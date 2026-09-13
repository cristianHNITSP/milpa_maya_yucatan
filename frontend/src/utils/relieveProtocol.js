// Registro del protocolo `pmtiles://` en MapLibre — UNA sola vez por app,
// no por instancia de mapa (maplibregl.addProtocol es un registro global del
// módulo maplibre-gl). Se hace en el import top-level de este archivo para
// que cualquier módulo que lo importe (MapView, el selector de descargas)
// comparta el mismo Protocol y su caché interna de directorios/tiles.
import maplibregl from 'maplibre-gl';
import { PMTiles, Protocol, FileSource } from 'pmtiles';
import { avisarCapaCaida } from './avisoCapaCaida';

export const protocol = new Protocol();
// Envuelto, no registrado directo: `protocol.tile` ya deduplica la petición
// de red por archivo (cachea la promesa del encabezado, incluso si
// rechaza — ver pmtiles/dist/esm/index.js, SharedPromiseCache.getHeader), así
// que esto NO reintenta nada ni añade tráfico. Solo escucha el rechazo para
// convertirlo en un aviso visible en vez de dejarlo morir en la consola —
// reportado: "en vez de insistir, mandar avisos [...] y dejar de intentar
// conectarse". El resto de argumentos se reenvía TAL CUAL (incluye el
// `AbortController` con el que MapLibre cancela teselas fuera de vista) para
// no romper el contrato de `addProtocol`.
const tileOriginal = protocol.tile.bind(protocol);
maplibregl.addProtocol('pmtiles', async (params, abortController) => {
    try {
        return await tileOriginal(params, abortController);
    } catch (err) {
        // Una tesela cancelada porque el usuario ya se movió NO es un fallo
        // de la capa — es el funcionamiento normal de un mapa que se
        // desplaza. Avisar de eso sería peor que el silencio que se quiere
        // arreglar: un aviso cada vez que alguien hace pan.
        if (err?.name !== 'AbortError') avisarCapaCaida(params.url);
        throw err;
    }
});

// Fuente remota (streaming): no hace falta registrar nada — Protocol crea un
// FetchSource automáticamente la primera vez que ve una URL http(s) como key
// (ver pmtiles/dist/esm/index.js, rama `tiles.get(key) || new PMTiles(key)`).
// Solo se expone el armado de la URL de estilo para no repetirlo en MapView.
export const fuentePmtilesRemota = (url) => `pmtiles://${url}`;

// Fuente local (offline): un archivo ya descargado y guardado en disco por
// Capacitor Filesystem, leído como bytes. `clave` (CVEGEO del municipio, p.
// ej. "31050") se usa como key del Source — es lo que después referencia el
// `url: pmtiles://<clave>` en MapView. Debe registrarse ANTES de que
// MapLibre pida el primer tile con esa key, o cae en el intento de
// FetchSource (fallará: "31050" no es una URL).
// Archivos locales registrados, observables. El protocolo `pmtiles://` solo
// sirve al hilo principal (a MapLibre); los workers de árboles leen el dosel
// por su cuenta y necesitan enterarse de que hay un archivo descargado (ver
// `usarDoselLocal` en utils/doselSuperficie.js).
const archivosLocales = new Map();   // clave -> File
const oyentesLocales = new Set();

/** Suscribe a altas y bajas de archivos locales. Llama de inmediato con los
 *  que ya hay. Devuelve la función para darse de baja. */
export function onPmtilesLocal(cb) {
    for (const [clave, archivo] of archivosLocales) cb(clave, archivo);
    oyentesLocales.add(cb);
    return () => oyentesLocales.delete(cb);
}

export function registrarPmtilesLocal(clave, bytes) {
    const archivo = new File([bytes], clave);
    const instancia = new PMTiles(new FileSource(archivo));
    protocol.add(instancia);
    archivosLocales.set(clave, archivo);
    for (const cb of oyentesLocales) cb(clave, archivo);
    return instancia;
}

export function quitarPmtilesLocal(clave) {
    protocol.tiles.delete(clave);
    archivosLocales.delete(clave);
    for (const cb of oyentesLocales) cb(clave, null);
}

export const fuentePmtilesLocal = (clave) => `pmtiles://${clave}`;

// Fuente local COMBINADA: una parcela real puede caer justo en la línea
// entre dos (o tres) municipios — con un solo pmtiles:// activo, el terreno
// se cortaba en seco en el borde del municipio descargado (mismo problema
// de fondo que el "muro" del híbrido online, pero offline no hay Terrarium
// al que caer). Este protocolo prueba cada municipio activo EN ORDEN para
// el mismo tile: como los recortes de generar_relieve_offline.py no se
// superponen (cada uno es su propio municipio), el primero que responda es
// el correcto — no hace falta mezclar/promediar nada.
let registradoCombo = false;
export function registrarProtocoloCombo() {
    if (registradoCombo) return;
    registradoCombo = true;
    maplibregl.addProtocol('pmtiles-combo', async (params) => {
        const m = params.url.match(/pmtiles-combo:\/\/([^/]+)\/(\d+)\/(\d+)\/(\d+)/);
        if (!m) throw new Error(`URL de pmtiles-combo inválida: ${params.url}`);
        const claves = m[1].split(',');
        const [z, x, y] = [Number(m[2]), Number(m[3]), Number(m[4])];
        for (const clave of claves) {
            const instancia = protocol.get(clave);
            if (!instancia) continue;
            const tile = await instancia.getZxy(z, x, y);
            if (tile) return { data: tile.data };
        }
        return { data: null };
    });
}

export const fuentePmtilesCombo = (claves) => `pmtiles-combo://${claves.join(',')}`;
