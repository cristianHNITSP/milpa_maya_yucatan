// URLs del servicio de relieve (DEM). En prod, Nginx sirve /api/relieve/
// directo desde disco (ver backend/nginx/nginx.conf); en dev sin Docker, el
// propio Flask lo sirve igual bajo la misma ruta (ver backend/app/relieve/routes.py).
// Mismo prefijo /api/ en los dos casos: el código de cliente no necesita
// saber cuál de los dos lo está sirviendo.
const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000';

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

// Manifiesto de recortes por municipio: [{clave, nombre, size_bytes, archivo}]
// — lo que se puede descargar completo para el modo sin conexión.
export const relieveManifestUrl = () => `${RELIEVE_BASE}/municipios/manifest.json`;

export const relieveMunicipioUrl = (claveMunicipio) => `${RELIEVE_BASE}/municipios/${claveMunicipio}.pmtiles`;
