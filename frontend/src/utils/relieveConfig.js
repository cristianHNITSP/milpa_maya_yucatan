import { ENTORNO } from './entorno';
// URLs del servicio de relieve (DEM). En prod, Nginx sirve /api/relieve/
// directo desde disco (ver backend/nginx/nginx.conf); en dev sin Docker, el
// propio Flask lo sirve igual bajo la misma ruta (ver backend/app/relieve/routes.py).
// Mismo prefijo /api/ en los dos casos: el código de cliente no necesita
// saber cuál de los dos lo está sirviendo.
// Ver la nota en utils/apiCliente.js: vacía = mismo origen, vía proxy de Vite.
const API_BASE = ENTORNO.API_BASE;

export const RELIEVE_BASE = `${API_BASE}/api/relieve`;

// PMTiles maestro: todo Yucatán, 15m, streaming online (el cliente solo pide
// por HTTP Range los tiles del viewport actual, nunca los 73MB completos).
export const relieveEstadoUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_15m.pmtiles`;

// Altura de dosel (0m = sin copa: terreno abierto/milpa/agua), NO elevación
// de terreno — ver backend/scripts/dosel_canopy.py. Mismo formato Terrain-RGB
// que el DEM, así que se lee con el mismo terrainSource()/registrarPmtilesLocal.
export const doselUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_dosel.pmtiles`;

// Huellas de edificio (Overture Maps, altura real cuando existe) para la
// base "Ciudad 3D" — ver backend/scripts/overture_edificios.py y
// MapView.jsx::FUENTE_EDIFICIOS. Vectorial, no Terrain-RGB.
export const edificiosUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_edificios.pmtiles`;

// Calles/agua/rótulos propios (OSM vía Overpass) para la base "Ciudad 3D" —
// reemplazan a OpenFreeMap (proveedor remoto de terceros, ~900ms medidos por
// tile) con el mismo patrón PMTiles ya usado arriba. Ver
// backend/scripts/osm_calles.py y MapView.jsx.
export const callesUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_calles.pmtiles`;
export const aguaUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_agua.pmtiles`;
// Humedales (manglar/ciénaga) de ESA WorldCover. Fuente aparte de `agua`
// porque no viene de OSM — ver backend/scripts/humedal_worldcover.py.
export const humedalUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_humedal.pmtiles`;

// Mar abierto, aparte del agua interior de arriba: cubre MUCHO más terreno
// (todo el Golfo/Caribe a la vista) pero llega solo a z10 — es un relleno
// plano y MapLibre lo reescala solo al acercarse. Ver
// backend/scripts/osm_calles.py::ZOOM_MAX_OCEANO.
export const oceanoUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_oceano.pmtiles`;
export const rotulosUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_rotulos.pmtiles`;
export const poiUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_poi.pmtiles`;

// Manifiesto de recortes por municipio: [{clave, nombre, size_bytes, archivo}]
// — lo que se puede descargar completo para el modo sin conexión.
export const relieveManifestUrl = () => `${RELIEVE_BASE}/municipios/manifest.json`;

export const relieveMunicipioUrl = (claveMunicipio) => `${RELIEVE_BASE}/municipios/${claveMunicipio}.pmtiles`;
