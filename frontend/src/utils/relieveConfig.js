import { ENTORNO } from './entorno';
// URLs del servicio de relieve (DEM). En prod, Nginx sirve /api/relieve/
// directo desde disco (ver backend/nginx/nginx.conf); en dev sin Docker, el
// propio Flask lo sirve igual bajo la misma ruta (ver backend/app/relieve/routes.py).
// Mismo prefijo /api/ en los dos casos: el código de cliente no necesita
// saber cuál de los dos lo está sirviendo.
// Ver la nota en utils/apiCliente.js: vacía = mismo origen, vía proxy de Vite.
const API_BASE = ENTORNO.API_BASE;

export const RELIEVE_BASE = `${API_BASE}/api/relieve`;

// PMTiles maestro del relieve: todo Yucatán, 15 m. Solo para el sombreado
// (hillshade), en línea: el cliente pide por HTTP Range los tiles del
// viewport, nunca los 73 MB completos.
export const relieveEstadoUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_15m.pmtiles`;

// Altura de dosel (0m = sin copa: terreno abierto/milpa/agua), NO elevación
// de terreno — ver backend/scripts/dosel_canopy.py. Mismo formato Terrain-RGB
// que el DEM, así que se lee con el mismo terrainSource()/registrarPmtilesLocal.
export const doselUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_dosel.pmtiles`;

// Uso de suelo / cobertura terrestre (ESA WorldCover 10m, 2021) — QUÉ hay en
// el suelo, frente al dosel que dice CUÁNTO mide. Resuelve el caso que el
// dosel no puede: un pastizal, una carretera y un techo miden todos 0 m de
// vegetación y ahí eran indistinguibles. Ver backend/scripts/uso_suelo.py.
// Mismo formato Terrain-RGB que el dosel (el valor decodificado es el CÓDIGO
// DE CLASE, no metros — ver utils/usoSuelo.js).
export const usoSueloUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_usosuelo.pmtiles`;

// Huellas de edificio (Overture Maps, altura real cuando existe) para la
// base "Ciudad 3D" — ver backend/scripts/overture_edificios.py y
// MapView.jsx::FUENTE_EDIFICIOS. Vectorial, no Terrain-RGB.
export const edificiosUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_edificios.pmtiles`;

// Calles/agua/rótulos propios (OSM vía Overpass) para la base "Ciudad 3D" —
// reemplazan a OpenFreeMap (proveedor remoto de terceros, ~900ms medidos por
// tile) con el mismo patrón PMTiles ya usado arriba. Ver
// backend/scripts/osm_calles.py y MapView.jsx.
export const callesUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_calles.pmtiles`;

// Losas de puente en 3D (Polygon, ancho real + altura por nivel) — ver
// backend/scripts/osm_calles.py::construir_puentes3d.
export const puentes3dUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_puentes3d.pmtiles`;
export const aguaUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_agua.pmtiles`;
// Negocios del DENUE (INEGI) en teselas vectoriales — ver
// backend/scripts/denue_pmtiles.py. Visibles en las tres bases.
export const negociosUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_negocios.pmtiles`;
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

// Zonas arqueológicas, ruinas y monumentos (OSM: historic=*, con nombre) —
// ver backend/scripts/osm_calles.py y MapView.jsx::CAPAS_CIUDAD3D.
export const historicosUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_historicos.pmtiles`;

// Infraestructura vertical: torres de agua, silos, tanques, antenas
// (Overture Maps) — ver backend/scripts/infraestructura_overture.py.
export const infraestructuraUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_infraestructura.pmtiles`;

// Límites municipales para el MAPA (línea, no relleno) — el Marco
// Geoestadístico 2020 de INEGI, el mismo polígono que ya vive en
// `gis.municipio.geom` (backend/scripts/cargar_limites_municipales.py) y
// que este archivo empaqueta aparte para teselas vectoriales
// (backend/scripts/generar_limites_pmtiles.py): UN archivo con los 106
// límites, para dibujar sobre el mapa.
export const limitesMunicipalesUrl = (clave = '31') => `${RELIEVE_BASE}/${clave}_municipios.pmtiles`;

// ── Descargas sin conexión: el archivo estatal de cada capa ─────────────────
// (ver utils/relieveOffline.js). El relieve ya no se descarga: solo alimenta
// el sombreado, que se pide en línea (utils/relieveHybrid.js).
export const URL_ESTATAL_POR_CAPA = {
    dosel: doselUrl,
    // Uso de suelo (WorldCover): viaja con el dosel en el paquete de
    // vegetación — el motor de árboles lo lee para saber dónde hay manglar,
    // ciénaga, matorral, pastizal o cultivo (ver CAPAS_VEGETACION).
    usosuelo: usoSueloUrl,
    edificios: edificiosUrl,
    calles: callesUrl,
    puentes3d: puentes3dUrl,
    negocios: negociosUrl,
    agua: aguaUrl,
    humedal: humedalUrl,
    oceano: oceanoUrl,
    rotulos: rotulosUrl,
    poi: poiUrl,
    historicos: historicosUrl,
    infraestructura: infraestructuraUrl,
};
