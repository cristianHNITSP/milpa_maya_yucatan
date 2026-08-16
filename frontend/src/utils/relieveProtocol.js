// Registro del protocolo `pmtiles://` en MapLibre — UNA sola vez por app,
// no por instancia de mapa (maplibregl.addProtocol es un registro global del
// módulo maplibre-gl). Se hace en el import top-level de este archivo para
// que cualquier módulo que lo importe (MapView, el selector de descargas)
// comparta el mismo Protocol y su caché interna de directorios/tiles.
import maplibregl from 'maplibre-gl';
import { PMTiles, Protocol, FileSource } from 'pmtiles';

export const protocol = new Protocol();
maplibregl.addProtocol('pmtiles', protocol.tile);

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
export function registrarPmtilesLocal(clave, bytes) {
    const archivo = new File([bytes], clave);
    const instancia = new PMTiles(new FileSource(archivo));
    protocol.add(instancia);
    return instancia;
}

export function quitarPmtilesLocal(clave) {
    protocol.tiles.delete(clave);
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
