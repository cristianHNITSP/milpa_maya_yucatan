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
                nombre: 'OpenStreetMap',
                detalle: 'Datos cartográficos, licencia ODbL',
                url: 'https://www.openstreetmap.org/copyright',
            },
            {
                nombre: 'OpenTopoMap',
                detalle: 'Mapa topográfico, licencia CC-BY-SA',
                url: 'https://opentopomap.org/about',
                capa: BASE_LAYERS.TOPO,
            },
            {
                // Calles/agua/rótulos/POI ya NO vienen de aquí (antes tiles
                // vectoriales remotos de OpenFreeMap, ~900-970ms por tile
                // medidos en vivo — ver el comentario grande en
                // MapView.jsx::sources) — ahora es PMTiles propio generado
                // con datos de OSM (backend/scripts/osm_calles.py), ya
                // cubierto por el crédito "OpenStreetMap" de arriba. Sigue
                // usándose SOLO para la tipografía de los rótulos
                // (`glyphs` en MapView.jsx), de ahí que el crédito se quede,
                // con el detalle actualizado.
                nombre: 'OpenFreeMap',
                detalle: 'Tipografía de los rótulos del mapa, sin llave',
                url: 'https://openfreemap.org/',
                capa: BASE_LAYERS.CIUDAD3D,
            },
            {
                // Edificios auto-hospedados (backend/scripts/overture_edificios.py),
                // fusiona OSM + Microsoft ML Buildings + Google Open
                // Buildings — mejor cobertura rural que OSM solo.
                nombre: 'Overture Maps Foundation',
                detalle: 'Huellas de edificio con altura real, CDLA-Permissive / ODbL',
                url: 'https://overturemaps.org/',
                capa: BASE_LAYERS.CIUDAD3D,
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
                nombre: 'ETH Zürich, Global Canopy Height',
                detalle: 'Altura de dosel de vegetación, 2020',
                url: 'https://langnico.github.io/globalcanopyheight/',
            },
        ],
    },
    {
        // Estos dos SÍ alimentan cálculos que se ven en el mapa: la capa GIS
        // de datos (irradiación/ET0/nivel freático/aptitud, ver
        // 'raster-capa-color' en MapView.jsx) se pinta con estos mismos
        // números, y `generador.py` los cita tal cual en el PDF de la
        // propuesta ("Estimado de pozos cercanos (CONAGUA)"). Antes no
        // estaban — se venían usando sin decirlo. Reportado: "creo que
        // omitimos cosas como el estudio y CONAGUA".
        //
        // Quedan fuera INIFAP y la evaporación de CONAGUA: son datos que el
        // informe de Valladolid usó para VALIDAR el motor (ver docs/
        // estudios/dimensionamiento-valladolid.md §1, columna "¿La usa el
        // motor?" = "no"), no datos que la app sirva de verdad. Créditos es
        // por lo que se usa en producción, no por todo lo que se consultó
        // alguna vez.
        grupo: 'Clima y agua',
        items: [
            {
                nombre: 'NASA POWER',
                detalle: 'Irradiación solar y evapotranspiración de referencia (Penman-Monteith, FAO-56)',
                url: 'https://power.larc.nasa.gov/',
            },
            {
                nombre: 'CONAGUA',
                detalle: 'Nivel freático, interpolado de mediciones de pozos cercanos',
                url: 'https://www.gob.mx/conagua',
            },
            {
                // La cita formal, tal como aparece en la portada del propio
                // informe (Tercera Etapa) — no la descripción genérica que
                // había antes. Sin `url`: es un documento interno del
                // proyecto (docs/estudios/dimensionamiento-valladolid.md),
                // no algo público — enlazarlo como si lo fuera daría un
                // enlace roto a quien lo abra fuera del repositorio.
                // CreditosMapaModal.jsx ya sabe pintar un crédito sin enlace.
                nombre: 'Diseño e Implementación de un Prototipo de Suministro de Agua para la Milpa Maya de Yucatán',
                detalle: 'Informe de Tercera Etapa. José Felipe Pomares Palerm, Rosa Martha Peralta, Luis Orlando Polanco, José Gonzalo Carrillo Baeza, Luis David Patiño López — subproyecto de "Conservación, Uso Sostenible, Incremento de la Capacidad Productiva y Revalorización de la Milpa Maya en Yucatán" (YUC-2018-03-01-119959). De ahí salen los parámetros del escenario "estudio" (riego optimista).',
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
                detalle: 'Formato de tiles en un solo archivo, para uso sin conexión',
                url: 'https://docs.protomaps.com/pmtiles/',
            },
            {
                nombre: 'Ionic Framework',
                detalle: 'Componentes de interfaz, licencia MIT',
                url: 'https://ionicframework.com/',
            },
        ],
    },
];
