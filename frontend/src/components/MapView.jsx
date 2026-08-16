import { useRef, useEffect, useState } from 'react';
import { useIonViewDidEnter } from '@ionic/react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import './MapView.css';
import { BASE_LAYERS } from './mapBaseLayers';
import { fuentePmtilesLocal, fuentePmtilesCombo, registrarProtocoloCombo } from '../utils/relieveProtocol';
import { registrarProtocoloHibrido, HYBRID_DEM_TILES } from '../utils/relieveHybrid';
import { registrarProtocoloDoselColor, doselColorTiles } from '../utils/dosel';
import { registrarProtocoloFusion, RELIEVE_VEG_TILES } from '../utils/relieveVegetacion';
import { obtenerEstiloDosel, onCambioEstiloDosel, esModoArboles3D, paletaDeEstilo } from '../utils/doselEstilo';
import { CapaArboles3D } from '../utils/arbolesCapa3d';
import { puntosArbolesEnVista, ZOOM_MINIMO_ARBOLES } from '../utils/arbolesDatos';
import { obtenerRasterCapa, onCambioRasterCapa } from '../utils/rasterCapaEstilo';
import { registrarProtocoloRasterRelieve, rasterRelieveDemTiles, rasterRelieveColorTiles } from '../utils/rasterCapaRelieve';

registrarProtocoloHibrido();
registrarProtocoloDoselColor();
registrarProtocoloCombo();
registrarProtocoloFusion();
registrarProtocoloRasterRelieve();

// Exageración vertical: Yucatán es casi plano (planicie kárstica), así que
// sin exagerar el relieve real (sur, colinas Puuc) no se percibiría. Subido
// a petición, para que el terreno se lea más. Pasarse lleva al look
// "plástico"/deformado, con laderas que no existen. La elevación del readout
// se consulta SIN exageración, así que este número es solo visual y nunca
// contamina el dato que ve el usuario.
const TERRAIN_EXAGGERATION = 1.75;

// Lee un token del sistema de diseño como string literal. MapLibre (paint de
// capas, opciones de Marker) NO resuelve var(): necesita el color ya calculado.
// Por eso los colores del mapa se centralizan en variables.css y aquí solo se
// leen; nada de hex sueltos en el componente (§2, §10). Se relee cuando cambia
// el tema (ver el observer de más abajo), así que el mapa acompaña claro/oscuro.
const token = (nombre, fallback = '') =>
    getComputedStyle(document.documentElement).getPropertyValue(nombre).trim() || fallback;

// Colores del mapa derivados de tokens, en el momento de leerlos.
const mapColors = () => ({
    shade: token('--map-shade', '#121a1c'),
    highlight: token('--map-highlight', '#fbfcf9'),
    marker: token('--map-marker', '#c0553f'), // terracota: contrasta con el verde del satélite (§10)
    ctrlActive: token('--ion-color-primary', '#235c74'),
    ctrlInactive: token('--text-muted', '#6e7372'),
});

// Satélite keyless (Esri, sin API key ni cuenta — política del proyecto:
// nada de servicios que dependan de una key para funcionar).
const satelliteSource = () => ({
    type: 'raster',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    tileSize: 256,
    // Esri no tiene imagen de alta resolución en zonas rurales de Yucatán a
    // partir de cierto zoom: en vez de foto real, sirve una tile placeholder
    // con "Map data not yet available" quemado en el PNG. 18 es un punto
    // medio: más detalle real en zonas con cobertura (la mayoría) que con
    // 17, sin llegar al 19 original donde el placeholder aparecía muy
    // seguido en rural.
    maxzoom: 18,
    attribution: 'Imágenes &copy; Esri, Maxar, Earthstar Geographics, GIS User Community',
});
// DEM propio: INEGI CEM 4.0 a 15m (ver backend/scripts/inegi_cem.py), muy
// superior a los ~30-90m de las fuentes globales (Terrarium) para
// terreno tan plano como Yucatán, y con soporte offline real (ver
// utils/relieveOffline.js) — algo que ninguna fuente externa keyless ofrece.
// `offlineClaves` son los CVEGEO de los municipios ya descargados y
// registrados en el protocolo pmtiles (relieveProtocol.js) que el usuario
// marcó como activos para el modo sin conexión (hasta
// utils/relieveOffline.js::MAX_MUNICIPIOS_ACTIVOS a la vez — una parcela
// real puede caer justo en la línea entre dos o tres municipios). Con 2+ se
// usa el protocolo combinado (fuentePmtilesCombo): prueba cada uno en orden
// para el mismo tile, así el terreno no se corta en el borde municipal.
//
// EN LÍNEA (offlineClaves vacío): protocolo híbrido (utils/relieveHybrid.js) —
// nuestro DEM real dentro de Yucatán, Terrarium (AWS, keyless, cobertura
// mundial) fuera. Sin esto, el terreno terminaba en un borde duro justo en
// la frontera del estado: MapLibre dibuja una "falda" vertical (skirt) en
// cualquier borde de tile sin dato vecino, una pared oscura al inclinar la
// cámara hacia el límite de cobertura. El híbrido nunca tiene ese borde,
// sin importar cuántos estados vecinos se procesen — no depende de eso.
const terrainSource = (offlineClaves) => ({
    type: 'raster-dem',
    ...(offlineClaves?.length === 1
        ? { url: fuentePmtilesLocal(offlineClaves[0]) }
        : offlineClaves?.length > 1
          ? { tiles: [fuentePmtilesCombo(offlineClaves)], minzoom: 6, maxzoom: 13 }
          : { tiles: HYBRID_DEM_TILES, minzoom: 0, maxzoom: 15 }),
    encoding: 'mapbox',
    tileSize: 256,
});

// Rango de zoom COMPARTIDO por las dos capas que dibujan vegetación: el
// relieve fusionado (geometría) y el color del dosel (que ilumina esa misma
// geometría, ver utils/dosel.js). Tienen que pedir exactamente los mismos
// tiles o la sombra pintada se quedaría a menor resolución que las facetas
// del relieve, y se vería desalineada al acercarse.
//
// maxzoom 15 (NO el maxzoom real del dosel, que es 13) a propósito: pasado
// 13, utils/doselSuperficie.js reutiliza el tile ancestro del dato real (no
// hay más detalle medido que dar) pero evalúa las facetas con la coordenada
// de píxel del tile FINO que sí pide MapLibre — eso es lo que gana textura
// al acercarse. Con maxzoom 13 aquí, MapLibre nunca pediría esos tiles.
const RANGO_DOSEL = { minzoom: 6, maxzoom: 15 };

// Relieve real fusionado con altura de dosel (utils/relieveVegetacion.js) —
// el terreno desnudo (arriba) más los bultos de vegetación, ya integrados
// en la MISMA malla 3D que dibuja MapLibre (no una capa aparte). Solo tiene
// sentido en línea (el fallback offline recorta un municipio del PMTiles
// real tal cual, sin dosel disponible ahí).
const terrainSourceFusion = () => ({
    type: 'raster-dem',
    tiles: RELIEVE_VEG_TILES,
    ...RANGO_DOSEL,
    encoding: 'mapbox',
    tileSize: 256,
});

// Relieve real fusionado con la capa de datos GIS activa
// (utils/rasterCapaRelieve.js) — terreno desnudo + "bulto" de irradiación/
// precipitación/ET0/evaporación/nivel freático/aptitud, con INTERPOLACIÓN
// BILINEAL entre celdas (relieve continuo, con laderas — no un cubo
// discreto por celda, primer intento descartado). Mismo criterio DTM+dato=
// DSM que ya usa terrainSourceFusion() con el dosel; aquí el "dato" es
// climático en vez de altura de vegetación.
const terrainSourceRasterRelieve = (dimension) => ({
    type: 'raster-dem',
    tiles: rasterRelieveDemTiles(dimension),
    minzoom: 0,
    maxzoom: 15,
    encoding: 'mapbox',
    tileSize: 256,
});

// Qué fuente de terreno usar según el estado actual — en ORDEN DE
// PRIORIDAD, porque MapLibre solo admite UNA activa a la vez
// (map.setTerrain()):
//
//   1. Capa de datos GIS activa → el relieve ES esa variable (irradiación,
//      ET0, etc.), apoyada en el terreno real. Tiene precedencia sobre la
//      fusión de vegetación: no tiene sentido ver bultos de dosel Y de
//      clima a la vez, y climáticamente hablando el usuario ya eligió qué
//      quiere ver.
//   2. Sin capa de datos: fusionada con dosel (mostrarDosel) si hay
//      conexión — el comportamiento de siempre.
//   3. Terreno desnudo — sin conexión, con la capa de dosel apagada, o en
//      modo 'arboles3d' (ahí la vegetación la representan las copas 3D de
//      utils/arbolesCapa3d.js; fusionarla además al DEM la contaría dos
//      veces).
const fuenteTerrenoActiva = (offlineClaves, mostrarDosel, estiloDosel, rasterCapa) => {
    if (rasterCapa?.activo && !offlineClaves?.length) return terrainSourceRasterRelieve(rasterCapa.dimension);
    return mostrarDosel && !offlineClaves?.length && !esModoArboles3D(estiloDosel)
        ? terrainSourceFusion()
        : terrainSource(offlineClaves);
};

// Estilo con dos bases que se alternan por visibilidad:
//   · 'satelite' → imagen satelital Esri + capa de etiquetas aparte
//   · 'topo'     → OpenTopoMap (curvas de nivel + altitudes), keyless
// Más (opcional) DEM para el relieve 3D y el hillshade.
const buildStyle = (withTerrain, baseLayer = BASE_LAYERS.SATELITE, offlineClaves = [], mostrarDosel = false, estiloDosel = 'natural', rasterCapa = obtenerRasterCapa()) => {
    const vis = (layer) => (baseLayer === layer ? 'visible' : 'none');
    const colors = mapColors();
    return {
        version: 8,
        sources: {
            satelite: satelliteSource(),
            // Etiquetas (nombres de pueblos/carreteras) aparte de la imagen
            // satelital: Esri las sirve en una fuente propia sin key.
            etiquetas: {
                type: 'raster',
                tiles: [
                    'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
                ],
                tileSize: 256,
                maxzoom: 19,
                attribution: 'Etiquetas &copy; Esri',
            },
            topo: {
                type: 'raster',
                tiles: [
                    'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
                    'https://b.tile.opentopomap.org/{z}/{x}/{y}.png',
                    'https://c.tile.opentopomap.org/{z}/{x}/{y}.png',
                ],
                tileSize: 256,
                maxzoom: 17,
                attribution: 'Topografía &copy; OpenTopoMap (CC-BY-SA) · OSM, SRTM',
            },
            ...(withTerrain && { terrain: fuenteTerrenoActiva(offlineClaves, mostrarDosel, estiloDosel, rasterCapa) }),
            // Altura de dosel (vegetación) recoloreada al vuelo — ver
            // utils/dosel.js. Fuente aparte del DEM de terreno: es
            // informativa (tinte semitransparente), no eleva el relieve 3D.
            dosel: { type: 'raster', tiles: doselColorTiles(paletaDeEstilo(estiloDosel)), tileSize: 256, ...RANGO_DOSEL },
            // Tinte de color de la capa de datos GIS — el RELIEVE de esa
            // misma variable lo aporta `terrain` (ver fuenteTerrenoActiva);
            // esta fuente aparte es solo lo que se VE (utils/rasterCapaRelieve.js).
            'raster-relieve-color': { type: 'raster', tiles: rasterRelieveColorTiles(rasterCapa.dimension), tileSize: 256 },
        },
        layers: [
            { id: 'satelite', type: 'raster', source: 'satelite', layout: { visibility: vis(BASE_LAYERS.SATELITE) } },
            { id: 'topo', type: 'raster', source: 'topo', layout: { visibility: vis(BASE_LAYERS.TOPO) } },
            ...(withTerrain
                ? [{
                      id: 'hillshade',
                      type: 'hillshade',
                      source: 'terrain',
                      paint: {
                          'hillshade-exaggeration': 0.9,
                          // Por defecto la sombra rota con la cámara (viewport) en
                          // vez de quedar fija al norte geográfico como el sol
                          // real: al girar el mapa el relieve se ve "artificial".
                          // 'map' la ancla a la geografía, no a la vista.
                          'hillshade-illumination-anchor': 'map',
                          // Tonos mate (nunca negro/blanco puro, §1.1) leídos de
                          // los tokens --map-shade / --map-highlight. El paint de
                          // MapLibre no resuelve var(), por eso se pasan ya
                          // calculados (ver token()/mapColors()).
                          'hillshade-shadow-color': colors.shade,
                          'hillshade-highlight-color': colors.highlight,
                          'hillshade-accent-color': colors.shade,
                      },
                  }]
                : []),
            // El dosel va DESPUÉS del hillshade, no antes. Con la fusión
            // activa, los bultos de vegetación forman parte del DEM, así que
            // el hillshade también los sombrea — con su blanco y negro de
            // terreno (--map-highlight / --map-shade). Cuando esta capa
            // quedaba debajo, ese gris se pintaba ENCIMA del verde y los
            // árboles se veían como cerros de roca gris (bug reportado); su
            // propio sombreado de copa (utils/dosel.js) quedaba tapado.
            // Debajo del hillshade solo debe quedar el suelo.
            {
                id: 'dosel',
                type: 'raster',
                source: 'dosel',
                layout: { visibility: mostrarDosel ? 'visible' : 'none' },
            },
            // Encima del tinte de dosel (para que se lea con claridad) pero
            // debajo de las etiquetas (nombres de pueblo/carretera siguen
            // legibles siempre). El RELIEVE de esta variable ya lo aporta
            // `terrain`/hillshade (fuenteTerrenoActiva) — esta capa solo
            // pinta el color por encima, transparente fuera de Yucatán
            // (ver utils/rasterCapaRelieve.js) y con la opacidad del slider
            // de Preferencias.
            {
                id: 'raster-relieve-color',
                type: 'raster',
                source: 'raster-relieve-color',
                layout: { visibility: rasterCapa.activo ? 'visible' : 'none' },
                paint: { 'raster-opacity': rasterCapa.opacidad },
            },
            { id: 'etiquetas', type: 'raster', source: 'etiquetas', layout: { visibility: vis(BASE_LAYERS.SATELITE) } },
        ],
        ...(withTerrain && { terrain: { source: 'terrain', exaggeration: TERRAIN_EXAGGERATION } }),
    };
};

// SVG inline (no dependen de que el custom element <ion-icon> esté registrado,
// a diferencia de usarlo como HTML crudo fuera del árbol de React de Ionic).
const SVG_GLOBE =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>';
const SVG_MAP =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"></polygon><line x1="8" y1="2" x2="8" y2="18"></line><line x1="16" y1="6" x2="16" y2="22"></line></svg>';
const SVG_LAYERS =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg>';

// Control nativo de MapLibre con dos botones (satélite / topográfico). Al ser
// un IControl real, se apila con los demás controles (zoom, terreno) y hereda
// su mismo estilo blanco redondeado, en la misma esquina.
class BaseLayerControl {
    constructor(getBase, onSelect) {
        this._getBase = getBase;
        this._onSelect = onSelect;
    }
    onAdd() {
        this._container = document.createElement('div');
        this._container.className = 'maplibregl-ctrl maplibregl-ctrl-group';
        this._satBtn = this._makeButton(SVG_GLOBE, 'Ver satélite', BASE_LAYERS.SATELITE);
        this._topoBtn = this._makeButton(SVG_MAP, 'Ver topográfico', BASE_LAYERS.TOPO);
        this._container.appendChild(this._satBtn);
        this._container.appendChild(this._topoBtn);
        this.update();
        return this._container;
    }
    _makeButton(svg, title, value) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.title = title;
        btn.setAttribute('aria-label', title);
        btn.innerHTML = svg;
        btn.addEventListener('click', () => this._onSelect(value));
        return btn;
    }
    update() {
        const active = this._getBase();
        const c = mapColors();
        const setActive = (btn, isActive) => {
            // Marca (activo) / gris muted (inactivo), desde tokens: acompañan el
            // tema. El fondo del control lo pone MapLibre (blanco redondeado).
            btn.style.color = isActive ? c.ctrlActive : c.ctrlInactive;
            btn.setAttribute('aria-pressed', String(isActive));
        };
        setActive(this._satBtn, active === BASE_LAYERS.SATELITE);
        setActive(this._topoBtn, active === BASE_LAYERS.TOPO);
    }
    onRemove() {
        this._container?.remove();
    }
}

// Acceso rápido a la capa de datos GIS DESDE los controles del mapa (no solo
// desde el menú de Preferencias, que sigue existiendo con el slider de
// opacidad): un botón que despliega las 6 variables ahí mismo. Elegir una la
// activa (si ya estaba activa esa misma, la apaga — mismo gesto que el
// toggle de dosel). Vanilla JS porque es un IControl real de MapLibre, igual
// que BaseLayerControl arriba: se apila con los demás controles nativos y
// hereda su estilo (ver MapView.css).
class RasterCapaControl {
    constructor(alAbrir) {
        this._alAbrir = alAbrir;
    }
    onAdd() {
        this._container = document.createElement('div');
        this._container.className = 'maplibregl-ctrl maplibregl-ctrl-group raster-ctrl';

        this._btn = document.createElement('button');
        this._btn.type = 'button';
        this._btn.title = 'Capas de datos';
        this._btn.setAttribute('aria-label', 'Capas de datos');
        this._btn.setAttribute('aria-haspopup', 'true');
        this._btn.innerHTML = SVG_LAYERS;
        // El BOTÓN vive aquí (es una celda más de la columna de controles),
        // pero el MENÚ lo abre React con un overlay nativo de Ionic.
        //
        // Antes el panel era un <div> hecho a mano, hermano del botón dentro
        // de este mismo contenedor. Dos problemas: §1.5 del sistema de diseño
        // pide componentes de Ionic siempre que existan —y para un menú
        // anclado a un botón existen—, y sobre todo se CORTABA: abría hacia
        // arriba (`bottom: 100%`) desde el control más alto de la columna, y
        // cuando no había hueco por encima se salía de la pantalla, sin
        // manera de reposicionarse. Los overlays de Ionic sí resuelven eso.
        this._btn.addEventListener('click', (e) => {
            e.stopPropagation();
            this._alAbrir?.();
        });
        this._container.appendChild(this._btn);

        this._unsub = onCambioRasterCapa((estado) => this._render(estado));
        this._render(obtenerRasterCapa());
        return this._container;
    }
    _render(estado) {
        const c = mapColors();
        // El botón indica si hay una capa encendida, igual que el resto de la
        // columna: color de acento = activo, gris = apagado.
        this._btn.style.color = estado.activo ? c.ctrlActive : c.ctrlInactive;
    }
    onRemove() {
        this._unsub?.();
        this._container?.remove();
    }
}

/**
 * Mapa MapLibre reutilizable.
 *
 * - MapPage lo usa interactivo, con terreno 3D y controles.
 * - Las cards de mecates lo usan como preview estático con un marcador.
 *
 * onReady(map) y onClick(e, map) entregan la instancia del mapa para que
 * el consumidor haga consultas (elevación, etc.) o gestione marcadores.
 */
const MapView = ({
    center,
    zoom = 8,
    minZoom,
    pitch = 0,
    bearing = 0,
    interactive = true,
    maxBounds,
    terrain = false,
    // CVEGEO de los municipios descargados marcados como activos (ver
    // utils/relieveOffline.js) para leer el relieve del archivo local en vez
    // de streamearlo — pensado para el modo sin conexión (MapPage decide
    // cuándo pasarlo, según useNetworkStatus + obtenerMunicipiosActivos()).
    offlineClaves = [],
    // Capa de color de altura de dosel (utils/dosel.js) — informativa,
    // independiente del terreno 3D. false por defecto: es una capa densa de
    // leer encima del satélite, mejor que el usuario la prenda a propósito.
    mostrarDosel = false,
    // Congela pan/zoom/rotación (no el mapa entero: sigue renderizando) —
    // pensado para mientras carga el terreno. Sin esto, el usuario podía
    // arrastrar la cámara ANTES de que terminara la carga inicial, lo que
    // dispara tiles nuevos sin parar y el mapa nunca llega a 'idle' de
    // verdad (el loading se quedaba pegado en 100% para siempre).
    bloqueado = false,
    navControl = false,
    marker = null,
    baseLayer = BASE_LAYERS.SATELITE,
    onBaseLayerChange,
    // Se llama al tocar el botón de "Capas de datos". El menú lo pinta el
    // consumidor con un overlay de Ionic (ver pages/MapPage.jsx): aquí solo
    // vive el botón, que es una celda de la columna de controles.
    onAbrirCapas,
    onReady,
    onClick,
    style,
}) => {
    const containerRef = useRef(null);
    const mapRef = useRef(null);
    const markerRef = useRef(null);
    const baseCtrlRef = useRef(null);

    // Refs para que el handler registrado una sola vez use siempre la última versión.
    const onClickRef = useRef(onClick);
    onClickRef.current = onClick;
    const onReadyRef = useRef(onReady);
    onReadyRef.current = onReady;
    const onBaseLayerChangeRef = useRef(onBaseLayerChange);
    onBaseLayerChangeRef.current = onBaseLayerChange;
    const onAbrirCapasRef = useRef(onAbrirCapas);
    onAbrirCapasRef.current = onAbrirCapas;
    const baseLayerRef = useRef(baseLayer);
    baseLayerRef.current = baseLayer;
    const bloqueadoRef = useRef(bloqueado);
    bloqueadoRef.current = bloqueado;
    const mostrarDoselRef = useRef(mostrarDosel);
    mostrarDoselRef.current = mostrarDosel;

    // El estilo de vegetación vive fuera de React (utils/doselEstilo.js, es
    // preferencia persistida) pero aquí sí se necesita como ESTADO: en modo
    // 'arboles3d' cambia también la fuente de terreno, así que tiene que
    // entrar en el swapKey de más abajo como cualquier otra dependencia.
    const [estiloDosel, setEstiloDosel] = useState(obtenerEstiloDosel);
    useEffect(() => onCambioEstiloDosel(setEstiloDosel), []);
    const estiloDoselRef = useRef(estiloDosel);
    estiloDoselRef.current = estiloDosel;
    const capaArbolesRef = useRef(null);

    // Capa de datos GIS (rasters): igual que estiloDosel, es una preferencia
    // que vive fuera de React (rasterCapaEstilo.js) pero aquí se necesita
    // como estado para disparar los efectos de más abajo cuando cambia.
    const [rasterCapa, setRasterCapa] = useState(obtenerRasterCapa);
    useEffect(() => onCambioRasterCapa(setRasterCapa), []);

    useEffect(() => {
        if (!containerRef.current) return;

        const map = new maplibregl.Map({
            container: containerRef.current,
            style: buildStyle(terrain, baseLayer, offlineClaves, mostrarDosel, obtenerEstiloDosel(), obtenerRasterCapa()),
            center,
            zoom,
            minZoom,
            pitch,
            bearing,
            maxBounds,
            interactive,
            // Sin esto el relieve 3D se ve dentado en los bordes (silueta del
            // terreno, sombra del hillshade) al inclinar la cámara. Cuesta algo
            // de GPU, pero en un mapa centrado en terreno vale la pena. En
            // MapLibre GL v5 va anidado en canvasContextAttributes, no como
            // opción de nivel superior (ahí se ignora silenciosamente).
            canvasContextAttributes: { antialias: true },
            // Sin el control de atribución de MapLibre: lo sustituye el botón
            // de Créditos de MapPage (components/CreditosMapaModal.jsx). El
            // suyo es un <details> diminuto anclado abajo-izquierda que la
            // barra de pestañas flotante tapaba, no sigue el sistema de diseño
            // y, con `compact`, MapLibre lo monta ABIERTO en cada arranque (su
            // _updateCompact solo lo colapsa al interactuar con el mapa), así
            // que reaparecía desplegado en cada recarga.
            //
            // La atribución NO se pierde: sigue siendo obligatoria por licencia
            // y vive en CREDITOS (components/mapBaseLayers.js). Si añades una
            // fuente al estilo de arriba, agrega ahí su crédito.
            attributionControl: false,
        });
        mapRef.current = map;

        // Aplica el bloqueo inicial AQUÍ, no solo en el efecto reactivo de
        // más abajo: ese corre en cuanto cambia `bloqueado`, pero en el
        // primer render el mapa todavía no existe (se crea recién aquí,
        // en un efecto aparte) — su guarda `if (!map) return` lo saltaba
        // siempre en el primer valor, y como `bloqueado` no volvía a
        // cambiar hasta que el terreno terminaba de cargar, el disable()
        // nunca se llegaba a ejecutar. Se lee de un ref (bloqueadoRef) para
        // tener el valor más reciente sin volver a disparar este efecto de
        // montaje por cada cambio de la prop.
        // Un mapa no interactivo (mini-mapa de card) apaga los handlers de forma
        // EXPLÍCITA, además del `interactive: false` del constructor: MapLibre
        // los deja creados —de hecho sigue poniendo las clases
        // `maplibregl-touch-drag-pan` y `maplibregl-touch-zoom-rotate` en el
        // contenedor— y basta con que alguien llame a `enable()` para
        // resucitarlos. Apagarlos aquí deja el estado inequívoco.
        if (!interactive || bloqueadoRef.current) {
            [map.dragPan, map.scrollZoom, map.dragRotate, map.touchZoomRotate, map.doubleClickZoom, map.keyboard]
                .forEach((h) => h.disable());
        }

        if (navControl) {
            if (onBaseLayerChangeRef.current) {
                baseCtrlRef.current = new BaseLayerControl(
                    () => baseLayerRef.current,
                    (value) => onBaseLayerChangeRef.current?.(value),
                );
                map.addControl(baseCtrlRef.current, 'bottom-right');
            }
            map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
            if (terrain) {
                map.addControl(
                    new maplibregl.TerrainControl({ source: 'terrain', exaggeration: TERRAIN_EXAGGERATION }),
                    'bottom-right',
                );
            }
            // Se agrega AL FINAL a propósito: MapLibre apila cada control
            // nuevo ARRIBA de los anteriores en una esquina (por eso
            // TerrainControl, aunque se agrega después de NavigationControl,
            // ya aparecía por encima de él) — así este queda el más visible
            // de la columna, tal como se pidió.
            map.addControl(new RasterCapaControl(() => onAbrirCapasRef.current?.()), 'bottom-right');
        }

        map.on('load', () => {
            if (terrain) {
                map.setTerrain({ source: 'terrain', exaggeration: TERRAIN_EXAGGERATION });
                // Capa de copas 3D: presente desde el montaje pero VACÍA
                // (0 instancias) mientras no toque poblarla. Es más simple y
                // más robusto que añadirla y quitarla según el modo — el
                // efecto de más abajo decide cuándo tiene árboles y cuándo no.
                capaArbolesRef.current = new CapaArboles3D();
                map.addLayer(capaArbolesRef.current);
            }
            onReadyRef.current?.(map);
        });

        map.on('click', (e) => onClickRef.current?.(e, map));

        return () => {
            map.remove();
            mapRef.current = null;
            markerRef.current = null;
            capaArbolesRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Alterna la base visible (satélite ↔ topográfico) sin recrear el mapa ni
    // perder el terreno 3D: solo cambia la visibilidad de las capas raster.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        const apply = () => {
            const sat = baseLayer === BASE_LAYERS.SATELITE;
            map.setLayoutProperty('satelite', 'visibility', sat ? 'visible' : 'none');
            if (map.getLayer('etiquetas')) map.setLayoutProperty('etiquetas', 'visibility', sat ? 'visible' : 'none');
            map.setLayoutProperty('topo', 'visibility', baseLayer === BASE_LAYERS.TOPO ? 'visible' : 'none');
        };
        if (map.isStyleLoaded()) apply();
        else map.once('idle', apply);
        baseCtrlRef.current?.update();
    }, [baseLayer]);

    // Toggle de la capa de dosel: solo visibilidad, la fuente ya está en el
    // estilo desde el montaje. NO se espera 'load' si el estilo no está listo
    // (patrón que sí usan baseLayer/offlineClaves arriba/abajo): 'load' es un
    // evento de UNA sola vez que ya se disparó al montar el mapa — si el
    // usuario alterna este botón mientras el mapa está "ocupado" (tiles de
    // la capa recién prendida todavía cargando, isStyleLoaded()===false),
    // ese 'load' nunca vuelve a disparar y el cambio de visibilidad se
    // pierde en silencio (el estado de React sí cambia, el mapa no se
    // entera). setLayoutProperty no necesita el estilo "cargado" en ese
    // sentido — solo que la capa exista, que ya es cierto desde el montaje.
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !map.getLayer('dosel')) return;
        map.setLayoutProperty('dosel', 'visibility', mostrarDosel ? 'visible' : 'none');
    }, [mostrarDosel]);

    // Tinte de color de la capa de datos GIS: cambia de URL de tile con la
    // DIMENSIÓN (como el dosel cambia con la paleta) — hay que quitar y
    // volver a poner fuente + capa para pedir tiles frescos, los ya
    // cacheados son de la variable anterior. El RELIEVE de esta misma
    // variable lo maneja aparte el swap de `terrain` de más abajo
    // (swapKey ya incluye rasterCapa.activo/dimension).
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !map.getLayer('raster-relieve-color')) return;
        const swap = () => {
            const visibilidad = rasterCapa.activo ? 'visible' : 'none';
            map.removeLayer('raster-relieve-color');
            map.removeSource('raster-relieve-color');
            map.addSource('raster-relieve-color', { type: 'raster', tiles: rasterRelieveColorTiles(rasterCapa.dimension), tileSize: 256 });
            // beforeId: sin él, addLayer la pone al FINAL (encima de todo) y
            // las etiquetas de pueblos quedarían tapadas — igual criterio
            // que el swap de dosel.
            map.addLayer(
                {
                    id: 'raster-relieve-color',
                    type: 'raster',
                    source: 'raster-relieve-color',
                    layout: { visibility: visibilidad },
                    paint: { 'raster-opacity': rasterCapa.opacidad },
                },
                map.getLayer('etiquetas') ? 'etiquetas' : undefined,
            );
        };
        if (map.isStyleLoaded()) swap();
        else map.once('idle', swap);
        // rasterCapa.activo/opacidad se LEEN aquí (estado inicial de la capa
        // recién creada) pero no deben disparar este swap — ya tienen sus
        // propios efectos, más baratos (visibilidad/paint sin pedir tiles
        // nuevos). Solo un cambio de DIMENSIÓN justifica quitar y volver a
        // poner la fuente.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rasterCapa.dimension]);

    // Encender/apagar sin tocar la fuente: la dimensión no cambió, no hace
    // falta pedir tiles nuevos, solo mostrar/ocultar los ya pedidos.
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !map.getLayer('raster-relieve-color')) return;
        map.setLayoutProperty('raster-relieve-color', 'visibility', rasterCapa.activo ? 'visible' : 'none');
    }, [rasterCapa.activo]);

    // Opacidad aparte, más liviana: mover el slider no debe repetir ninguna
    // petición, solo el paint de opacidad.
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !map.getLayer('raster-relieve-color')) return;
        map.setPaintProperty('raster-relieve-color', 'raster-opacity', rasterCapa.opacidad);
    }, [rasterCapa.opacidad]);

    // Estilo de color del dosel (utils/doselEstilo.js) — preferencia del
    // usuario entre la paleta natural (deja ver la foto real) y la clásica
    // (colores sólidos). El valor va CODIFICADO en la URL del tile (ver
    // dosel.js), así que a los ojos de MapLibre es una fuente distinta —
    // hay que quitar y volver a poner fuente + capa para que pida tiles
    // frescos (los ya cacheados son de la paleta anterior). Se suscribe una
    // sola vez al montar (no depende de `mostrarDosel` en el array de
    // efectos): la visibilidad de la capa recién creada se lee de
    // mostrarDoselRef, no hace falta re-suscribirse cuando ese valor cambia.
    useEffect(() => {
        const cancelar = onCambioEstiloDosel((estilo) => {
            const map = mapRef.current;
            if (!map || !map.getLayer('dosel')) return;
            const swap = () => {
                const visibilidad = mostrarDoselRef.current ? 'visible' : 'none';
                map.removeLayer('dosel');
                map.removeSource('dosel');
                map.addSource('dosel', { type: 'raster', tiles: doselColorTiles(paletaDeEstilo(estilo)), tileSize: 256, ...RANGO_DOSEL });
                // beforeId: sin él, addLayer la pone al FINAL (encima de
                // todo) y las etiquetas de pueblos quedarían tapadas por el
                // color del dosel. Debe reinsertarse en su sitio: sobre el
                // hillshade (ver el orden en buildStyle) y bajo etiquetas.
                map.addLayer(
                    { id: 'dosel', type: 'raster', source: 'dosel', layout: { visibility: visibilidad } },
                    map.getLayer('etiquetas') ? 'etiquetas' : undefined,
                );
            };
            if (map.isStyleLoaded()) swap();
            else map.once('idle', swap);
        });
        return cancelar;
    }, []);

    // Copas 3D: solo en modo 'arboles3d', con la capa encendida y a partir
    // de ZOOM_MINIMO_ARBOLES (más lejos no se distinguirían y sería trabajo
    // tirado). Se remuestrea en 'moveend' — cuando el usuario SOLTÓ la
    // cámara, no en cada cuadro: muestrear durante el arrastre dispararía
    // cientos de consultas de elevación por segundo.
    const modo3D = esModoArboles3D(estiloDosel);
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;

        let cancelado = false;
        const remuestrear = async () => {
            const capa = capaArbolesRef.current;
            if (!capa) return;
            if (!modo3D || !mostrarDoselRef.current || map.getZoom() < ZOOM_MINIMO_ARBOLES) {
                capa.actualizarArboles([]);
                return;
            }
            const { puntos, elevacionCompleta } = await puntosArbolesEnVista(map);
            if (cancelado) return;
            capa.actualizarArboles(puntos);
            // Si el terreno de parte del recuadro aún no había cargado, la
            // altura del suelo de esos árboles es una estimación y quedarían
            // mal apoyados (ver utils/arbolesDatos.js). Se rehace cuando el
            // mapa se asienta, que es cuando ya llegaron esos tiles.
            if (!elevacionCompleta) map.once('idle', remuestrear);
        };

        remuestrear();
        map.on('moveend', remuestrear);
        return () => {
            cancelado = true;
            map.off('moveend', remuestrear);
            map.off('idle', remuestrear);
        };
    }, [modo3D, mostrarDosel]);

    // Fuente del relieve: local (offline) ↔ remota (streaming) ↔ fusionada
    // con dosel (mostrarDosel, solo en línea — ver fuenteTerrenoActiva). A
    // diferencia de la visibilidad de capas raster, raster-dem no admite
    // cambiar `url`/`tiles` en caliente — hay que quitar y volver a poner
    // fuente + capa + terreno. Solo corre después del primer render (evita
    // duplicar el trabajo que ya hace buildStyle al montar el mapa con el
    // estado inicial). El hillshade SIEMPRE debe apuntar a la fuente
    // realmente activa (si quedara desincronizado, las sombras no
    // coincidirían con los bultos del dosel) — por eso el swap de dosel
    // reutiliza este mismo mecanismo en vez de uno aparte.
    // El modo de árboles 3D entra en la clave porque también cambia la
    // fuente de terreno (pasa a desnuda, ver fuenteTerrenoActiva). La capa
    // de datos GIS igual: activarla/cambiar de variable cambia qué relieve
    // se ve, y tiene PRIORIDAD sobre la fusión de dosel (ver
    // fuenteTerrenoActiva) — por eso entra completa (activo Y dimensión),
    // no solo un booleano.
    const swapKey = `${offlineClaves.join(',')}|${mostrarDosel && !offlineClaves.length}|${esModoArboles3D(estiloDosel)}|${rasterCapa.activo}|${rasterCapa.dimension}`;
    const swapKeyRef = useRef(swapKey);
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !terrain || swapKeyRef.current === swapKey) return;
        swapKeyRef.current = swapKey;
        const swap = () => {
            map.setTerrain(null);
            if (map.getLayer('hillshade')) map.removeLayer('hillshade');
            if (map.getSource('terrain')) map.removeSource('terrain');
            map.addSource('terrain', fuenteTerrenoActiva(offlineClaves, mostrarDosel, estiloDoselRef.current, rasterCapa));
            const c = mapColors();
            // beforeId 'dosel': el hillshade tiene que volver DEBAJO del
            // color del dosel. Sin esto, al re-agregarlo quedaba encima y
            // volvía a pintar de gris los bultos de vegetación (ver el
            // comentario del orden de capas en buildStyle).
            map.addLayer({
                id: 'hillshade',
                type: 'hillshade',
                source: 'terrain',
                paint: {
                    'hillshade-exaggeration': 0.9,
                    'hillshade-illumination-anchor': 'map',
                    'hillshade-shadow-color': c.shade,
                    'hillshade-highlight-color': c.highlight,
                    'hillshade-accent-color': c.shade,
                },
            }, map.getLayer('dosel') ? 'dosel' : undefined);
            map.setTerrain({ source: 'terrain', exaggeration: TERRAIN_EXAGGERATION });
        };
        // 'idle' y NO 'load' para el trabajo diferido: 'load' se dispara UNA
        // sola vez en la vida del mapa, así que un cambio que llegue cuando
        // el estilo no está listo (isStyleLoaded() === false) se encolaría a
        // un evento ya pasado y se perdería en silencio. 'idle' vuelve a
        // dispararse cada vez que el mapa termina de asentarse. Es una
        // precaución: hoy el swap llega con el estilo listo, pero el modo de
        // vegetación puede cambiar mientras cargan tiles y ahí sí aplicaría.
        if (map.isStyleLoaded()) swap();
        else map.once('idle', swap);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [swapKey, terrain]);

    // Marcador: se crea/actualiza cuando cambia `marker`, y se elimina si es null.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        if (!marker) {
            markerRef.current?.remove();
            markerRef.current = null;
            return;
        }
        if (markerRef.current) {
            markerRef.current.setLngLat(marker);
        } else {
            markerRef.current = new maplibregl.Marker({ color: mapColors().marker }).setLngLat(marker).addTo(map);
        }
    }, [marker]);

    // Ver comentario junto a la prop `bloqueado`: apaga los manejadores de
    // interacción (no el mapa completo — sigue pudiendo hacer zoom con los
    // botones +/- si algún día se necesita) mientras el terreno carga.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;

        // `interactive === false` gana SIEMPRE. Sin esta guarda, este efecto
        // llamaba a `enable()` en los mini-mapas de las cards: allí `bloqueado`
        // llega `undefined` (falsy), así que al montar rehabilitaba dragPan,
        // scrollZoom, rotación y zoom por doble toque, deshaciendo el
        // `interactive: false` con el que se creó el mapa. Resultado: las
        // tarjetas de parcela se podían arrastrar y ampliar, cuando son una
        // miniatura y no un mapa.
        if (!interactive) return;

        const handlers = [map.dragPan, map.scrollZoom, map.dragRotate, map.touchZoomRotate, map.doubleClickZoom, map.keyboard];
        handlers.forEach((h) => (bloqueado ? h.disable() : h.enable()));
    }, [bloqueado, interactive]);

    // El tema (claro/oscuro) se alterna con la clase .ion-palette-dark en <html>
    // (ThemeContext). Los colores del mapa ya se leyeron de los tokens al
    // construirlo, así que hay que reaplicarlos cuando la clase cambia: relieve
    // (setPaintProperty), botones de capa (control.update) y el marcador
    // (Marker no tiene setColor → se recrea en el mismo punto).
    useEffect(() => {
        const observer = new MutationObserver(() => {
            const map = mapRef.current;
            if (!map || !map.isStyleLoaded()) return;
            const c = mapColors();
            if (map.getLayer('hillshade')) {
                map.setPaintProperty('hillshade', 'hillshade-shadow-color', c.shade);
                map.setPaintProperty('hillshade', 'hillshade-highlight-color', c.highlight);
                map.setPaintProperty('hillshade', 'hillshade-accent-color', c.shade);
            }
            baseCtrlRef.current?.update();
            if (markerRef.current) {
                const lngLat = markerRef.current.getLngLat();
                markerRef.current.remove();
                markerRef.current = new maplibregl.Marker({ color: c.marker }).setLngLat(lngLat).addTo(map);
            }
        });
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        return () => observer.disconnect();
    }, []);

    // Ionic monta la página fuera de pantalla durante la transición; recalculamos
    // el tamaño cuando ya está visible y con su tamaño final.
    useIonViewDidEnter(() => {
        mapRef.current?.resize();
    });

    return <div ref={containerRef} style={style} />;
};

export default MapView;
