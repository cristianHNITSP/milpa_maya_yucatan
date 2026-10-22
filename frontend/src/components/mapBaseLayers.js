// Capas base del mapa, compartidas entre MapView y MapPage.
// En módulo aparte para no romper fast-refresh (un archivo de componente no
// debe exportar también constantes).
export const BASE_LAYERS = { SATELITE: 'satelite', TOPO: 'topo', CIUDAD3D: 'ciudad3d' };

/**
 * Créditos de las tecnologías y datos del mapa.
 *
 * Esto SUSTITUYE al control de atribución de MapLibre, que se desactiva en
 * MapView (`attributionControl: false`) — ver CreditosMapaModal.jsx. Ojo: la
 * atribución de estas fuentes es OBLIGATORIA por licencia (ODbL de OSM,
 * CC-BY-SA de OpenTopoMap, términos de Esri). Puede vivir detrás de
 * un botón, como aquí, pero no puede desaparecer: si añades una fuente al
 * estilo de MapView, añade su crédito en esta lista.
 *
 * `capa` acota un crédito a una capa base concreta (BASE_LAYERS); sin `capa`,
 * el crédito aplica siempre.
 */
export const CREDITOS = [
    {
        grupo: 'Imágenes y mapa base',
        items: [
            {
                nombre: 'Esri, Maxar, Earthstar Geographics',
                detalle: 'Imágenes satelitales (fuente sin llave) y etiquetas',
                url: 'https://www.esri.com/en-us/legal/terms/data-attributions',
                capa: BASE_LAYERS.SATELITE,
            },
            {
                // Calles, agua, costa y mar, rótulos, puntos de interés y
                // monumentos históricos: todo sale de OSM en PMTiles propios
                // (backend/scripts/osm_calles.py, puentes3d.py).
                nombre: 'OpenStreetMap',
                detalle: 'Calles, agua, costa, rótulos, puntos de interés y monumentos. Licencia ODbL',
                url: 'https://www.openstreetmap.org/copyright',
            },
            {
                nombre: 'OpenTopoMap',
                detalle: 'Mapa topográfico, licencia CC-BY-SA',
                url: 'https://opentopomap.org/about',
                capa: BASE_LAYERS.TOPO,
            },
            {
                // Solo la tipografía de los rótulos (`glyphs` en MapView.jsx);
                // los datos de calles ya son PMTiles propios de OSM.
                nombre: 'OpenFreeMap',
                detalle: 'Tipografía de los rótulos del mapa, sin llave',
                url: 'https://openfreemap.org/',
                capa: BASE_LAYERS.CIUDAD3D,
            },
        ],
    },
    {
        // La ciudad en 3D: edificios con altura e infraestructura vertical,
        // auto-hospedados (backend/scripts/overture_edificios.py e
        // infraestructura_overture.py). Overture fusiona OSM con huellas de
        // Microsoft y Google, de ahí los tres nombres.
        grupo: 'Ciudad en 3D',
        items: [
            {
                nombre: 'Overture Maps Foundation',
                detalle: 'Edificios con altura real e infraestructura (antenas, torres, tanques). CDLA-Permissive 2.0 / ODbL',
                url: 'https://overturemaps.org/',
                capa: BASE_LAYERS.CIUDAD3D,
            },
            {
                nombre: 'Microsoft Global ML Building Footprints y Google Open Buildings',
                detalle: 'Huellas de edificio incluidas en Overture, ODbL / CC-BY 4.0',
                url: 'https://docs.overturemaps.org/attribution/',
                capa: BASE_LAYERS.CIUDAD3D,
            },
        ],
    },
    {
        grupo: 'Territorio y cobertura del suelo',
        items: [
            {
                // uso_suelo.py (tono del suelo), humedal_worldcover.py
                // (manglar y humedal herbáceo) y verificar_costa.py (línea
                // de costa). La atribución es la que pide la licencia.
                nombre: 'ESA WorldCover 2021',
                detalle: 'Uso de suelo, manglar, humedales y línea de costa a 10 m. © ESA WorldCover project, con datos modificados de Copernicus Sentinel (2021). CC-BY 4.0',
                url: 'https://esa-worldcover.org/',
            },
            {
                nombre: 'INEGI, Marco Geoestadístico 2020',
                detalle: 'Límites municipales de Yucatán',
                url: 'https://www.inegi.org.mx/temas/mg/',
            },
            {
                nombre: 'INEGI, DENUE',
                detalle: 'Negocios y tiendas cercanas (Directorio Estadístico Nacional de Unidades Económicas)',
                url: 'https://www.inegi.org.mx/app/mapa/denue/',
            },
            {
                // Sin `url`: artículo, no un recurso en línea que abrir.
                nombre: 'Palma-López y Bautista (2019)',
                detalle: 'Clasificación maya de los suelos de Yucatán y su equivalencia WRB',
            },
        ],
    },
    {
        grupo: 'Relieve y vegetación',
        items: [
            {
                nombre: 'INEGI, Continuo de Elevaciones Mexicano 4.0',
                detalle: 'Modelo de elevación a 15 m dentro de Yucatán',
                url: 'https://www.inegi.org.mx/app/geo2/elevacionesmex/',
            },
            {
                nombre: 'Terrarium (AWS Terrain Tiles)',
                detalle: 'Elevación global fuera de la cobertura del CEM',
                url: 'https://registry.opendata.aws/terrain-tiles/',
            },
            {
                nombre: 'SRTM',
                detalle: 'Misión topográfica de radar (NASA/USGS)',
                url: 'https://www.earthdata.nasa.gov/sensors/srtm',
            },
            {
                // Lo que se sirve (31_dosel.pmtiles) sale de las teselas ETH
                // a 10 m (backend/scripts/dosel_canopy.py), no del de Meta a
                // 1 m (dosel_meta_1m.py existe pero no es lo desplegado).
                nombre: 'ETH Zürich, Global Canopy Height',
                detalle: 'Altura de dosel de vegetación a 10 m, 2020. CC-BY 4.0',
                url: 'https://langnico.github.io/globalcanopyheight/',
            },
        ],
    },
    {
        // Los que alimentan el cálculo y la capa GIS de datos. Quedan fuera
        // INIFAP, la evaporación de CONAGUA y el viento observado de NOAA
        // GSOD: se usaron para VALIDAR (docs/estudios/, tests), no los sirve
        // la app. Créditos es por lo que se usa en producción.
        grupo: 'Clima y agua',
        items: [
            {
                nombre: 'NASA POWER',
                detalle: 'Irradiación solar, temperatura y humedad para la evapotranspiración (Penman-Monteith, FAO-56)',
                url: 'https://power.larc.nasa.gov/',
            },
            {
                // backend/app/services/clima_era5.py: solo el VIENTO sale de
                // aquí (el de POWER quedaba a la mitad y bajaba la ET0 9 %).
                nombre: 'ERA5 (ECMWF, Copernicus Climate Change Service)',
                detalle: 'Viento a 10 m para la evapotranspiración. Contiene información modificada de Copernicus (2015-2024)',
                url: 'https://cds.climate.copernicus.eu/datasets/reanalysis-era5-single-levels',
            },
            {
                nombre: 'Open-Meteo',
                detalle: 'Servicio de consulta del histórico de ERA5, CC-BY 4.0',
                url: 'https://open-meteo.com/',
            },
            {
                // backend/scripts/cargar_chirps.py → gis.precipitacion_chirps.
                nombre: 'CHIRPS v2.0 (Climate Hazards Center, UC Santa Barbara)',
                detalle: 'Lluvia mensual por municipio, 2015-2024',
                url: 'https://www.chc.ucsb.edu/data/chirps',
            },
            {
                nombre: 'CONAGUA',
                detalle: 'Nivel freático, interpolado de mediciones de pozos cercanos',
                url: 'https://www.gob.mx/conagua',
            },
            {
                // Documento interno (docs/estudios/dimensionamiento-
                // valladolid.md), sin enlace público.
                nombre: 'Prototipo de Suministro de Agua para la Milpa Maya',
                detalle: 'Informe de Tercera Etapa, CICY',
            },
        ],
    },
    {
        // Lo que alimenta «Tu terreno», las capas de suelo y las rayas y puntos del
        // mapa (backend/scripts/suelo_openlandmap.py → 31_suelo.npz). Son
        // ESTIMACIONES de unos 250 m: orientan, no sustituyen medir.
        grupo: 'Suelo y pendiente',
        items: [
            {
                nombre: 'OpenLandMap (OpenGeoHub)',
                detalle: 'Arcilla, arena y acidez del suelo, estimadas a unos 250 m (0 a 30 cm de profundidad)',
                url: 'https://openlandmap.org/',
            },
            {
                nombre: 'MERIT DEM (Yamazaki y colaboradores)',
                detalle: 'Pendiente del terreno a unos 250 m, vía OpenLandMap',
            },
        ],
    },
    {
        // Inspiración, no datos ni código: el tema «Industrial» del mapa y varios
        // gestos de la interfaz salen de cómo se ve y se usa este juego.
        grupo: 'Inspiración',
        items: [
            {
                nombre: 'Arknights: Endfield, de Hypergryph (Gryphline)',
                detalle: 'Gracias por la inspiración visual y de interacción: curvas de nivel, retícula, placas ámbar y la lectura de planos industriales. Obra y marca de sus autores; SIMDES no está afiliado ni respaldado por ellos',
                url: 'https://endfield.gryphline.com/',
            },
        ],
    },
    {
        grupo: 'Software libre',
        items: [
            {
                nombre: 'MapLibre GL JS',
                detalle: 'Motor de mapas, licencia BSD-3',
                url: 'https://maplibre.org/',
            },
            {
                nombre: 'PMTiles',
                detalle: 'Formato de teselas en un solo archivo, para uso sin conexión',
                url: 'https://docs.protomaps.com/pmtiles/',
            },
            {
                nombre: 'GDAL y DuckDB',
                detalle: 'Procesamiento de los rásteres y de los datos de Overture',
                url: 'https://gdal.org/',
            },
            {
                nombre: 'React Bits',
                detalle: 'Componentes de interfaz adaptados (Dock, pestañas, selectores, gráficos de interacción)',
                url: 'https://reactbits.dev/',
            },
            {
                nombre: 'Ionic Framework',
                detalle: 'Armazón de la app, licencia MIT',
                url: 'https://ionicframework.com/',
            },
        ],
    },
];
