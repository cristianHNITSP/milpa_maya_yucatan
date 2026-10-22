import { useRef, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useIonViewDidEnter, useIonViewWillLeave } from '@ionic/react';
import maplibregl from 'maplibre-gl';
import { animate as animarMotion } from 'motion/react';
import { animacionesActivas } from '../utils/movimiento';
import 'maplibre-gl/dist/maplibre-gl.css';
import './MapView.css';
import { BASE_LAYERS } from './mapBaseLayers';
import { fuentePmtilesRemota } from '../utils/relieveProtocol';
import { fuenteCapaSegunConexion, resumenDescargas } from '../utils/relieveOffline';
import {
    registrarSpritesRiego, quitarSpritesRiego,
    CUADROS_POR_SEGUNDO, avanzarSprites,
} from '../utils/spritesRiego';
import { COLORES_SECTOR, RIEGO_HALO, RIEGO_AGUA, RIEGO_TINTA, RIEGO_TUBO, RIEGO_PVC, RIEGO_PVC_FILO } from './graficas/paleta';
import { IonIcon } from '@ionic/react';
import {
    alertCircleOutline, closeOutline, cubeOutline, flashOutline, gitCommitOutline, gridOutline,
    hardwareChipOutline, rainyOutline, refreshOutline, sunnyOutline, trashOutline, waterOutline,
} from 'ionicons/icons';
import {
    webglDisponible, webglSoloBasico, marcarSinWebgl, MOTIVO_SIN_MAPA,
} from '../utils/webglDisponible';
import './MapViewSinWebgl.css';
import { limitesMunicipalesUrl } from '../utils/relieveConfig';
import { registrarProtocoloHibrido, HYBRID_DEM_TILES, ZOOM_DEM, resumenMemoriaRelieve } from '../utils/relieveHybrid';
import { registrarProtocoloDoselColor, doselColorTiles } from '../utils/dosel';
import {
    registrarProtocoloUsoSuelo, usoSueloTiles, resumenUsoSuelo,
    ZOOM_MIN_USO_SUELO, ZOOM_MAX_USO_SUELO,
} from '../utils/usoSuelo';
import { rotulosEstado, rotulosEstadoActuales, ESTADOS } from '../utils/rotulosEstado';
import { registrarProtocoloCoberturaGlobal, fuenteCoberturaGlobal } from '../utils/coberturaGlobal';
import { registrarProtocoloSatelite, fuenteSatelite } from '../utils/sateliteTeselas';
import { crearSeleccion } from '../utils/seleccionMapa';
import '../utils/seleccionMapa.css';
import {
    registrarProtocoloCurvas, aplicarTemaIndustrial, quitarTemaIndustrial, renovarCurvas, paletaIndustrial,
} from '../utils/temaIndustrial';
import { obtenerEstiloDosel, onCambioEstiloDosel, esModoArboles3D, paletaDeEstilo } from '../utils/doselEstilo';
// Las tres capas 3D no se construyen aquí a mano: las da `utils/motor3d.js`.
// Desde aquí las tres se piden y se sueltan igual.
import {
    crearCapaArboles, crearCapaLluvia, crearCapaPuentes, crearCapaCultivos, crearCapaRiego, ZOOM_PUENTES_3D,
    crearCapaTrazado, quitarCapaTrazado,
} from '../utils/motor3d';
import { LLUVIA_HABILITADA, obtenerLluviaActiva, onCambioLluviaActiva } from '../utils/lluviaEstilo';
import { obtenerLluviaModo, onCambioLluviaModo } from '../utils/lluviaModo';
import LluviaOverlay from './LluviaOverlay';
import ValorCapaCursor from './ValorCapaCursor';
import {
    puntosArbolesEnVista, registrarMovimiento, resumenMemoriaArboles,
} from '../utils/arbolesDatos';
import {
    ZOOM_DESVANECE_ARBOLES, PITCH_SIN_VOLUMEN, PITCH_VOLUMEN_PLENO,
} from '../data/arbolesAjustes';
import { svgDeCultivo } from '../utils/iconosCultivo';
import {
    preferenciasMapa, guardarPreferenciaMapa, onCambioPreferenciasMapa,
    motivoDoselApagado,
} from '../utils/preferenciasMapa';
import {
    UMBRAL_ZOOM_GOTEROS, TAMANO_ICONO_GOTEROS_LEJOS, TAMANO_ICONO_GOTEROS_CERCA,
    UMBRAL_ZOOM_ASPERSORES, TAMANO_ICONO_ASPERSORES_LEJOS, TAMANO_ICONO_ASPERSORES_CERCA,
    TAMANO_ICONO_EQUIPO, TAMANO_ICONO_MECATE, PASOS_FLUJO,
} from '../data/riegoAjustes';
import { claroDelEquipo } from '../utils/claroEquipo';
import { goterosAlineados } from '../utils/goterosAlineados';
import { registrarIconoMecate, quitarIconosMecate } from '../utils/iconosMecate';
import { registrarIconoParcela, quitarIconosParcela } from '../utils/iconoParcela';
import { obtenerRasterCapa, onCambioRasterCapa } from '../utils/rasterCapaEstilo';
import { onCambioCalidadVisual, obtenerCalidadVisual, calidadEfectiva } from '../utils/calidadVisual';
import { registrarProtocoloSueloFisico, ZOOM_MAX_SUELO, sueloFisicoTiles, paletaSueloIndustrial, claveDePaleta } from '../utils/sueloFisico';
import { registrarProtocoloRasterColor, rasterColorTiles, muestraGrilla, dentroDeYucatan } from '../utils/rasterCapaColor';
import { obtenerCapaRaster, dimensionPorId } from '../utils/gisRasterDatos';
import { colorEnRampa, rampaIndustrial, claveDeRampa } from '../utils/rasterColorRampas';
import { elevarSobrePanel } from '../utils/elevarSobrePanel';
import {
    CLASE_A_ICONO_POI, CLASES_CON_ICONO_POI, GRUPOS_CON_ICONO, GIROS_POI, GIRO_POR_CATEGORIA, FAMILIA_DE_GIRO,
    registrarIconosPoi, manejarIconoPoiFaltante,
    CLASE_A_ICONO_HISTORICO, CLASES_CON_ICONO_HISTORICO, registrarIconosHistoricos, manejarIconoHistoricoFaltante,
    CLASE_A_ICONO_INFRAESTRUCTURA, CLASES_CON_ICONO_INFRAESTRUCTURA,
    registrarIconosInfraestructura, manejarIconoInfraestructuraFaltante,
} from '../utils/poiIconos';
import { esArmazonAncho, onCambioArmazon } from '../utils/armazon';
import { ENTORNO } from '../utils/entorno';
import { isMobile, isPlatform } from '../utils/platform';
import { perf, perfEvento, iniciarPulso, PERF_ACTIVO, formatoBytes } from '../utils/perfLog';
import { mapaVivo, reajustarMapa } from '../utils/mapaVivo';
import { toparCuadros, colocarCompletoEnReposo } from '../utils/topeCuadros';
import { remuestreoPermitidoEnSuelo, columnasEnSuelo, firmaMundoSuelo } from '../utils/camaraSuelo';
import { crearCielo } from '../utils/cieloCapa';
import { colocarRotulos } from '../utils/rotulosSinChoque';
import { conCercania, seguirCercania } from '../utils/simbolosCercanos';
import { capasPorClase, idsPorClase, expresionAnchoVia } from '../utils/anchoVias';
import { remuestreoPermitidoAPie } from '../utils/modoSuelo';
import { estiloVisual, onCambioEstiloVisual } from '../utils/estiloVisual';
import { acomodarCapas } from '../utils/ordenCapas';
import { animarHub } from '../utils/hubAnimado';
import { vigilarDesborde } from '../utils/hubDesborde';
import { consultarPermiso, ESTADO as ESTADO_UBICACION } from '../utils/permisoUbicacion';
import { seguirCargaDelMapa, marcarCarga, PRIORIDAD } from '../utils/cargaMapa';
import { estadoDelPool, resumenMemoriaWorkers } from '../utils/arbolesWorkerPool';
import { estadoCachePersistente } from '../utils/arbolesCachePersistente';
import { ciudad3DEstaCaida, onCapaCaida } from '../utils/avisoCapaCaida';
import { distanciaM, centroDe, metrosPorGradoLat, metrosPorGradoLng } from '../utils/mecates';
import {
    resumenCapacidad, WORKERS_MAPLIBRE, NIVELES_CACHE_TESELAS, gpuEfectiva, perdidasLienzo, anotarPerdidaLienzo,
    mantenerMapaOculto, EQUIPO_ANTIGUO,
} from '../utils/capacidadDispositivo';
import { reportarFallo } from '../utils/reportarFallo';
import { seguirResolucion, topeTactil } from '../utils/resolucionDinamica';
import LatticeLoader from './bits/LatticeLoader';
import Boton from './bits/Boton';
import FiltroCapasMenu from './FiltroCapasMenu';
import {
    CAPAS_DE_GRUPO, gruposDisponibles, visiblesRiego3D, visiblesTrazado3D, celdasVisibles,
} from '../utils/filtroCapas';
import { cultivoPorId } from '../utils/cultivos';
import { ZOOM_SOLTAR_VISTA } from '../utils/misParcelasEnMapa';

// Antes de crear cualquier mapa: el pool de MapLibre se dimensiona una vez
// (ver WORKERS_MAPLIBRE en utils/capacidadDispositivo.js).
maplibregl.setWorkerCount(WORKERS_MAPLIBRE);
// Los negocios del DENUE ya no se guardan por celdas en localStorage (ahora
// son teselas, ver la fuente 'denue-poi'): se suelta lo que dejó la versión
// anterior, que podía ocupar los 5 MB enteros del almacenamiento del sitio.
try { localStorage.removeItem('simdes:denue:celdas'); } catch { /* modo privado */ }
registrarProtocoloHibrido();
registrarProtocoloDoselColor();
registrarProtocoloUsoSuelo();
registrarProtocoloCoberturaGlobal();
registrarProtocoloSatelite();
registrarProtocoloCurvas();
registrarProtocoloRasterColor();
registrarProtocoloSueloFisico();

// El relieve 3D real (`map.setTerrain()`, el mesh que de verdad inclina el
// terreno) está DESACTIVADO en todas partes — pedido explícito. La
// exageración vertical (`TERRAIN_EXAGGERATION`/`EXAGERACION_DINAMICA`/
// `TRAMOS_EXAGERACION`/`exageracionParaZoom`, lo que vivía aquí) solo tenía
// sentido para ese mesh, así que se quitó entero con él. Lo que da la
// impresión de relieve ahora es solo el `hillshade` (sombra/luz según la
// pendiente del DEM, una capa de PINTADO — ver 'hillshade' más abajo), que
// no tiene "exageración vertical" que ajustar porque no hay ninguna
// geometría que inclinar.

// Referencia ESTABLE (módulo, no un literal en cada render): el div que
// lleva `containerRef` monta el mapa real de MapLibre — si este objeto
// cambiara de identidad en cada render, React lo trataría como una prop
// nueva sin problema real (no fuerza un remount por sí solo), pero no hay
// motivo para no fijarlo de una vez.
const ESTILO_LIENZO = { position: 'absolute', inset: 0 };

// Teselas que MapLibre retiene por fuente, para `[perf][almacén]`: en vista y
// en su caché fuera de vista, con los bytes crudos de las vectoriales y los de
// textura de las ráster. Lee campos internos de MapLibre 5 (`tileManagers`,
// `_inViewTiles`, `_outOfViewCache`): si una versión los renombra, dice
// `n/d` en vez de romper el pulso.
function resumenTeselasMapLibre(map) {
    try {
        const filas = [];
        let total = 0;
        for (const [id, tm] of Object.entries(map.style?.tileManagers ?? {})) {
            const vistas = tm._inViewTiles?.getAllTiles?.() ?? [];
            const enCache = tm._outOfViewCache?.order?.length ?? 0;
            if (!vistas.length && !enCache) continue;
            let b = 0;
            for (const t of vistas) {
                b += t.latestRawTileData?.byteLength
                    ?? (t.texture?.size ? t.texture.size[0] * t.texture.size[1] * 4 : 0);
            }
            total += b;
            filas.push(`${id} ${vistas.length}+${enCache}${b ? ` · ${formatoBytes(b)}` : ''}`);
        }
        return `${formatoBytes(total)} en vista (${filas.join(', ')})`;
    } catch {
        return 'n/d';
    }
}

// Las fuentes que se quedaron SIN capas visibles (la base que se acaba de
// dejar: satélite, topográfico o ciudad 3D) siguen guardando sus teselas —la
// foto de satélite, texturas grandes de GPU—. En equipos justos de memoria
// (`mantenerMapaOculto`) se vacían: alternar vistas y acercar/alejar rápido
// acumulaba las tres bases y iOS mataba la pestaña (reportado 2026-10-06).
// Usa `tileManagers` (interno de MapLibre 5, como `resumenTeselasMapLibre`):
// si cambia de nombre, no hace nada.
function soltarFuentesOcultas(map) {
    const usadas = new Set();
    const todas = new Set();
    for (const id of map.getLayersOrder?.() ?? []) {
        const capa = map.getLayer(id);
        if (!capa?.source) continue;
        todas.add(capa.source);
        if ((map.getLayoutProperty(id, 'visibility') ?? 'visible') !== 'none') usadas.add(capa.source);
    }
    for (const id of todas) {
        if (!usadas.has(id)) map.style?.tileManagers?.[id]?.clearTiles?.();
    }
}

// Cuánto se espera a que el navegador devuelva un contexto WebGL perdido
// antes de darlo por perdido y ofrecer el botón. Ver `estadoLienzo`.
const MS_ESPERA_LIENZO = 8000;

// Lo que se dice cuando el lienzo se perdió y no volvió. No es culpa de nadie
// ni un error de la aplicación, así que se cuenta como lo que es y con la
// salida al lado.
const MOTIVO_LIENZO_PERDIDO = 'El navegador se llevó el dibujo del mapa.';
// Cuántas veces se rehízo el mapa solo tras perder el lienzo, en esta sesión.
let reintentosLienzo = 0;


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
    sky: token('--map-sky', '#7fa8cc'),
    horizon: token('--map-horizon', '#d6e4ee'),
    fog: token('--map-fog', '#cfdae2'),
    nube: token('--map-nube', '#f4f6f7'),
    tormenta: token('--map-tormenta', '#6b7680'),
    lluvia: token('--map-lluvia', '#a9bccb'),
    poiComida: token('--map-poi-comida', '#c0692f'),
    poiTienda: token('--map-poi-tienda', '#2f6886'),
    poiSalud: token('--map-poi-salud', '#b3443e'),
    poiAgro: token('--map-poi-agro', '#5c7a33'),
    poiAuto: token('--map-poi-auto', '#56606a'),
    poiServicios: token('--map-poi-servicios', '#8a6a38'),
    poiGobierno: token('--map-poi-gobierno', '#3b6c68'),
    poiEducacion: token('--map-poi-educacion', '#6a5896'),
    poiTransporte: token('--map-poi-transporte', '#2b7c95'),
    // Trazado de parcela. Ámbar y no el terracota del marcador: el trazo se
    // dibuja SOBRE la foto satelital y sobre el tinte verde del dosel, y tiene
    // que leerse encima de los dos. El ámbar es el único de la paleta que
    // contrasta con el verde oscuro de selva y con el claro de milpa.
    dibujo: token('--map-dibujo', '#F1F2EC'),
    dibujoFilo: token('--map-dibujo-filo', '#1E2A2E'),
    dibujoInvalido: token('--ion-color-danger', '#c5271d'),
    // Chinchetas de MIS parcelas en el mapa grande (utils/iconoParcela.js).
    // El estado va en el color, y el color sale de los tokens semánticos que
    // ya usa el resto de la app para lo mismo — no de una paleta nueva que
    // diría otra cosa con los mismos nombres.
    parcelaCalculada: token('--ion-color-success', '#2f7d4f'),
    parcelaRevision: token('--ion-color-warning', '#b8860b'),
    parcelaBorrador: token('--text-muted', '#6e7372'),
    parcelaInactiva: token('--border-strong', '#9aa0a0'),
    // Tercera base ("Ciudad 3D"): paleta propia, ver variables.css.
    ciudadFondo: token('--map-ciudad-fondo', '#ece6d8'),
    ciudadAgua: token('--map-ciudad-agua', '#accfd6'),
    // Subtipos de humedal — ver variables.css para por qué son tres.
    ciudadManglar: token('--map-ciudad-manglar', '#6f8f74'),
    ciudadCienaga: token('--map-ciudad-cienaga', '#93ae95'),
    ciudadMarisma: token('--map-ciudad-marisma', '#a4b084'),
    ciudadVerde: token('--map-ciudad-verde', '#cddcc0'),
    ciudadCalle: token('--map-ciudad-calle', '#fbf8f0'),
    ciudadCalleFilo: token('--map-ciudad-calle-filo', '#4a4334'),
    ciudadEdificioBajo: token('--map-ciudad-edificio-bajo', '#c2b280'),
    ciudadEdificioAlto: token('--map-ciudad-edificio-alto', '#7e7453'),
    ciudadRotulo: token('--map-ciudad-rotulo', '#4a4334'),
    // Puntos de interés (tienda, iglesia, escuela...) — ver capas
    // 'ciudad3d-poi-*'. Terracota como --map-marker (mismo criterio: tiene
    // que distinguirse tanto del verde/agua de fondo como de las calles
    // claras), pero un tono aparte para no confundirse con el marcador de
    // "aquí estoy" del propio usuario.
    ciudadPoi: token('--map-ciudad-poi', '#b5502f'),
    ciudadHistorico: token('--map-ciudad-historico', '#3a6b64'),
    ciudadInfraestructura: token('--map-ciudad-infraestructura', '#5b6b73'),
    ciudadPuenteConcreto: token('--map-ciudad-puente-concreto', '#bdb7ab'),
    ciudadPuentePeatonal: token('--map-ciudad-puente-peatonal', '#d8c69c'),
    ciudadPuenteMadera: token('--map-ciudad-puente-madera', '#8a6a4a'),
    // Límite municipal — violeta apagado, sin relación con ningún otro tono
    // del mapa (ni el azul del trazo, ni los pardos/verdes de Ciudad 3D, ni
    // el terracota del marcador/POI): es una línea ADMINISTRATIVA, no
    // geografía física, y por eso no comparte familia con nada que sí lo
    // sea. Ver la nota junto a las capas 'municipios-limite*'.
    limiteMunicipal: token('--map-limite-municipal', '#6f5a80'),
    // Rótulos de zoom de estado (`capasRotulosEstado`): sobre la foto del
    // satélite, blanco con halo oscuro (como los de Esri); sobre las bases
    // claras, la tinta de Ciudad 3D con halo claro.
    rotuloSatelite: token('--map-rotulo-satelite', '#ffffff'),
    rotuloSateliteHalo: token('--map-rotulo-satelite-halo', 'rgba(12, 18, 16, 0.72)'),
});

// ── Nombres a zoom de ESTADO ────────────────────────────────────────────────
//
// Reportado: de lejos "casi no se ven referencias, ni los nombres de
// municipios" (en las tres bases). El archivo de rótulos empieza en z10 y de
// los municipios solo se pintaba el límite. Datos: utils/rotulosEstado.js.
//
// Jerarquía de atlas: los ESTADOS de lejos; los MUNICIPIOS en versalitas
// espaciadas y tenues (nombran un área, no un punto); y los pueblos por
// importancia — ciudades siempre, villas desde 7.5, pueblos desde 8.8—, con
// la colisión de MapLibre decidiendo quién cabe (el orden del backend es la
// prioridad). En z10 toman el relevo los rótulos de cada base.
const ZOOM_RELEVO_ROTULOS = 10;
const IDS_ROTULOS_ESTADO = ['estados-nombres', 'municipios-nombres', 'rotulos-pueblos', 'rotulos-villas', 'rotulos-ciudades'];

function tintaRotulos(colors, baseLayer) {
    return baseLayer === BASE_LAYERS.SATELITE
        ? { texto: colors.rotuloSatelite, halo: colors.rotuloSateliteHalo }
        : { texto: colors.ciudadRotulo, halo: colors.ciudadCalle };
}

function capasRotulosEstado(colors, baseLayer) {
    const { texto, halo } = tintaRotulos(colors, baseLayer);
    const pueblo = (id, clase, minzoom, tam, fuente) => ({
        id, type: 'symbol', source: 'rotulos-estado', minzoom, maxzoom: ZOOM_RELEVO_ROTULOS,
        filter: ['==', ['get', 'clase'], clase],
        layout: {
            'text-field': ['get', 'nombre'],
            'text-font': [fuente],
            'text-size': ['interpolate', ['linear'], ['zoom'], minzoom, tam[0], ZOOM_RELEVO_ROTULOS, tam[1]],
            'text-padding': 3,
            'text-max-width': 8,
            // El orden del backend (clase y población): menor gana su sitio.
            'symbol-sort-key': ['get', 'orden'],
        },
        paint: { 'text-color': texto, 'text-halo-color': halo, 'text-halo-width': 1.4 },
    });
    // De abajo arriba: MapLibre coloca primero la capa de ARRIBA. Ciudades y
    // villas ganan su sitio; luego los MUNICIPIOS (con los pueblos por
    // encima, a z9 no quedaba ni uno: medido) y al final los pueblos.
    return [
        pueblo('rotulos-pueblos', 'village', 8.8, [10, 11.5], 'Noto Sans Regular'),
        {
            id: 'municipios-nombres', type: 'symbol', source: 'municipios-nombres', minzoom: 7, maxzoom: 12.5,
            layout: {
                'text-field': ['upcase', ['get', 'nombre']],
                'text-font': ['Noto Sans Regular'],
                'text-size': ['interpolate', ['linear'], ['zoom'], 7, 8.5, 12, 11.5],
                'text-letter-spacing': 0.14,
                'text-max-width': 7,
                'text-padding': 6,
            },
            paint: {
                'text-color': texto, 'text-halo-color': halo, 'text-halo-width': 1.3,
                // Tenue: nombra el área, no compite con los pueblos.
                'text-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0.75, 11.5, 0.75, 12.5, 0],
            },
        },
        pueblo('rotulos-villas', 'town', 7.5, [11, 13], 'Noto Sans Regular'),
        pueblo('rotulos-ciudades', 'city', 5.5, [11.5, 15], 'Noto Sans Bold'),
        {
            id: 'estados-nombres', type: 'symbol', source: 'estados-nombres', minzoom: 5, maxzoom: 8.5,
            layout: {
                'text-field': ['upcase', ['get', 'nombre']],
                'text-font': ['Noto Sans Bold'],
                'text-size': ['interpolate', ['linear'], ['zoom'], 5, 11, 8.5, 15],
                'text-letter-spacing': 0.25,
                'text-allow-overlap': false,
            },
            paint: { 'text-color': texto, 'text-halo-color': halo, 'text-halo-width': 1.6, 'text-opacity': 0.85 },
        },
    ];
}

// ── Calidad visual: cielo, niebla y sombreado ───────────────────────────────
//
// Todo lo de aquí son propiedades de PINTADO. Ninguna descarga un tile, así
// que alternar entre calidades es instantáneo — que era el requisito.
//
// El sombreado del modo detallado no es "más exageración": es un SOL BAJO.
// Yucatán tiene ~200 m de desnivel en todo el estado, y con el sol alto
// (`illumination-altitude` por defecto) las pendientes suaves no proyectan
// nada y el terreno se ve como una lámina verde. Bajando el sol a 25° las
// mismas pendientes sí generan luces y sombras largas. El método `igor`
// remata: está pensado justo para relieve de poca amplitud, mientras que el
// `standard` por defecto lo aplana.
const PINTADO_HILLSHADE = {
    detallado: {
        'hillshade-method': 'igor',
        'hillshade-exaggeration': 1,
        'hillshade-illumination-altitude': 25,
    },
    plano: {
        'hillshade-method': 'standard',
        'hillshade-exaggeration': 0.9,
        'hillshade-illumination-altitude': 45,
    },
};

/** Aplica cielo + niebla + sombreado según la calidad. Nada pide tiles. */
const aplicarCalidad = (map, calidad) => {
    const c = mapColors();

    // El cielo va en LAS DOS calidades. En 'plano' era `setSky(null)`, y el
    // lienzo de MapLibre se limpia a transparente: al inclinar la cámara, por
    // encima del horizonte se veía el fondo BLANCO de la página (reportado en
    // Edge/Windows, una portátil que cae en 'plano'; en Firefox sí salía
    // cielo porque ahí la misma máquina caía en 'detallado'). Pintarlo es un
    // solo rectángulo por cuadro; la niebla solo actúa con relieve 3D, que
    // está apagado. Lo que distingue las calidades es el sombreado.
    // Con la capa de Cielo encendida (utils/cieloCapa.js) la bóveda la pinta
    // su propio lienzo DETRÁS del mapa, y el cielo de MapLibre la taparía.
    if (map.__cieloPropio) {
        // Transparente y no `null`: esta versión de MapLibre valida el `null`
        // y lo rechaza ("sky: object expected, null found"), aunque por
        // dentro lo convierte justo en esto.
        map.setSky({
            'sky-color': 'transparent', 'horizon-color': 'transparent', 'fog-color': 'transparent',
            'fog-ground-blend': 1, 'atmosphere-blend': 0,
        });
    } else map.setSky({
        'sky-color': c.sky,
        'horizon-color': c.horizon,
        'fog-color': c.fog,
        // Dónde empieza la niebla a pegarse al suelo. Alto a propósito: en
        // una planicie el horizonte queda lejísimos y sin esto el terreno
        // termina en un canto duro contra el cielo.
        'fog-ground-blend': 0.8,
        'horizon-fog-blend': 0.5,
        'sky-horizon-blend': 0.8,
        'atmosphere-blend': 0.8,
    });

    if (!map.getLayer('hillshade')) return;
    const paint = PINTADO_HILLSHADE[calidad] ?? PINTADO_HILLSHADE.plano;
    Object.entries(paint).forEach(([k, v]) => map.setPaintProperty('hillshade', k, v));
};

// Satélite keyless (Esri, sin API key ni cuenta — política del proyecto:
// nada de servicios que dependan de una key para funcionar). Hasta nivel 19
// donde lo hay, el de arriba ampliado donde no, y guardado en el dispositivo
// para verse sin conexión: ver utils/sateliteTeselas.js. Estaba topado en 18
// para todo el estado por el mosaico de relleno de Esri.
const satelliteSource = fuenteSatelite;
// El sombreado de relieve (hillshade), APAGADO (2026-10-07, pedido: "la malla
// de relieve cuesta mucho, quítala; solo quiero lo plano"). Medido en el
// arnés: al cargar zonas nuevas, el tiempo con la página trabada bajaba de
// 3.3–5.8 s a 2.9 s sin él (CPU ×4), y Yucatán es casi plano: no se ve lo que
// cuesta. La fuente de elevación sigue para quien la necesita (la altura del
// punto, los árboles); solo se deja de pintar la sombra. Para volver a
// tenerlo: `true` (todo lo demás lo comprueba con `getLayer('hillshade')`).
const SOMBREADO_RELIEVE = false;

// Relieve SOLO para las sombras (hillshade): el terreno 3D está apagado en
// todas partes y el relieve ya no se descarga. DEM propio (INEGI CEM 4.0 a
// 15 m, backend/scripts/inegi_cem.py) dentro de Yucatán y Terrarium fuera, por
// el protocolo híbrido (utils/relieveHybrid.js): así el sombreado no se corta
// en la frontera del estado. `minzoom`/`maxzoom`: hasta donde hay datos (ver
// ZOOM_DEM); con 0 se pedían teselas de relieve del mundo entero.
const FUENTE_SOMBRAS = {
    type: 'raster-dem',
    tiles: HYBRID_DEM_TILES,
    minzoom: ZOOM_DEM.min,
    maxzoom: ZOOM_DEM.max,
    encoding: 'mapbox',
    tileSize: 256,
};

// Rango de zoom COMPARTIDO por las dos capas que dibujan vegetación: el
// relieve fusionado (geometría) y el color del dosel (que ilumina esa misma
// geometría, ver utils/dosel.js). Tienen que pedir exactamente los mismos
// tiles o la sombra pintada se quedaría a menor resolución que las facetas
// del relieve, y se vería desalineada al acercarse.
//
// ── Nota histórica, para que no se vuelva a intentar ────────────────────────
//
// Aquí decía que el maxzoom era 15 A PROPÓSITO —por encima del 13 real de los
// datos— para que `doselSuperficie.js` reutilizara el tile ancestro y ganara
// textura evaluando las facetas con la coordenada del tile fino. Ese overzoom
// se quitó en su momento porque MapLibre no puede calcular elevación cuando
// `elevation maxzoom > source.maxzoom` (lo dice en consola) y sin elevación
// los árboles no se colocan.
//
// El comentario se quedó contradiciendo al valor durante un tiempo. Se deja
// dicho aquí para que quien lo lea sepa que la textura extra se cambió a
// conciencia por tener elevación, no por descuido: son incompatibles mientras
// los PMTiles terminen en 13.
// ── Desde z10, no desde z6 ──────────────────────────────────────────────────
//
// Yucatán es PLANO: la cota máxima del estado ronda los 200 m en la sierrita
// de Ticul, y casi todo el territorio está por debajo de 30. Entre z6 y z9 una
// tesela cubre de 600 a 80 km, así que ese desnivel no se aprecia en absoluto
// — pero se pedían y se procesaban decenas de teselas de relieve y de dosel
// para no enseñar nada.
//
// Costaba de verdad: al abrir el mapa alejado eran ~40 teselas de dosel por
// el trabajador (con su descompresión y su realce) más las de relieve, y esas
// últimas son las que devolvían 502 del proveedor. Con el mapa esperando al
// terreno para desbloquearse, eso son minutos de "Cargando terreno…" para
// dibujar un relieve que no se ve.
//
// Desde z10 (una tesela ~38 km) es cuando el modelado empieza a notarse, y es
// también el zoom al que se trabaja de verdad: una parcela se marca entre z16
// y z19.
// ── `maxzoom: 13`, que es hasta donde llegan los datos ──────────────────────
//
// Estaba en 15 y los PMTiles del estado terminan en 13 — comprobado leyendo
// su cabecera: `min_zoom: 6, max_zoom: 13`, tanto el del relieve como el del
// dosel. Declarar más de lo que hay no da más detalle: hace que MapLibre pida
// teselas que no existen, use una de nivel menor sobre-escalada y no sepa
// calcular la elevación en ese punto. Lo dice él mismo en la consola —
// "cannot calculate elevation if elevation maxzoom > source.maxzoom"— y sin
// elevación los árboles no se colocan: el terreno sale PELADO.
//
// Se notaba sobre todo en la miniatura, que encuadra a zoom 18 y pasa de
// largo el 13; el mapa grande se mira más de lejos y tropezaba menos.
//
// El número no se elige: es el de los datos. Si algún día se regenera el
// relieve a más detalle, hay que subirlo aquí y no antes.
// El rango sale de `ZOOM_DEM` (utils/relieveHybrid.js) y no de dos números
// escritos aquí: es el MISMO dato, y tenerlo en un solo sitio es lo que
// permite que MapPage sepa a qué zoom puede esperar elevación y a cuál no.
const RANGO_DOSEL = { minzoom: ZOOM_DEM.min, maxzoom: ZOOM_DEM.max };

// ── El COLOR del dosel NO es relieve, y necesita su propio rango ─────────────
//
// El `minzoom: 10` de arriba subió desde 6 con un argumento correcto, pero
// solo para UNA de las dos cosas a las que se aplicaba: «Yucatán es plano,
// entre z6 y z9 ese DESNIVEL no se aprecia». Cierto para la geometría del
// relieve. Falso para el color: el verde de la vegetación se ve a cualquier
// distancia — de hecho, mirando el estado entero es lo ÚNICO que se ve.
//
// El efecto era que por debajo de z10 no se pedía una sola tesela de color y
// la península salía BEIGE PELONA, con el manglar encima —otra fuente,
// vectorial, que sí llega a z6— flotando sobre el vacío. Al cruzar z10
// aparecía el verde de golpe. Reportado tal cual: «deja pelón… es un problema
// de distancia… si hago zoom sí carga».
//
// Se descartó que fuera memoria o pérdida de contexto WebGL: ocurre igual en
// un iPhone 13 y en una portátil gamer, y una pérdida de contexto mataría el
// mapa ENTERO, no solo el color.
//
// `minzoom: 6` no es una preferencia, es el `min_zoom` de los propios PMTiles
// del dosel. El coste que preocupaba —decenas de teselas al abrir de lejos—
// es real, pero ahora se paga por ENSEÑAR algo, que era justo la condición que
// aquel comentario ponía para no pedirlas.
const RANGO_DOSEL_COLOR = { minzoom: 6, maxzoom: RANGO_DOSEL.maxzoom };

// Capas de la base "ciudad 3D" — se prenden/apagan juntas al alternar
// BASE_LAYERS (ver el useEffect([baseLayer]) más abajo).
// Capas de POI que vienen de OSM. Se apagan cuando DENUE ya trajo negocios
// para la zona: es el MISMO comercio en dos fuentes y salía por duplicado —
// "Super Pizza" (OSM, capitalizado) junto a "SUPER PIZZA" (DENUE, en
// mayúsculas), uno encima del otro.
//
// Gana DENUE porque es el registro oficial del INEGI y es muchísimo más
// completo aquí: 2000+ negocios en 1.5 km de Tekax contra 7469 POI de OSM
// en TODO Yucatán. Si DENUE no trae nada (falló, o esa zona no tiene), los
// de OSM vuelven a encenderse — así nunca se queda sin referencias.
const CAPAS_POI_OSM = ['ciudad3d-poi-iconos', 'ciudad3d-poi-rotulos'];

function aplicarPoiOsm(map, visible) {
    CAPAS_POI_OSM.forEach((id) => {
        if (map.getLayer(id)) {
            map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
        }
    });
}

// OJO: aquí NO van las capas de POI de OSM — las gobierna `aplicarPoiOsm`
// entera, porque su visibilidad depende de DOS cosas (la base activa y si
// DENUE trajo negocios) y tenerlas en dos sitios hacía que el último en
// correr pisara al otro.
//
// De paso: esta lista decía 'ciudad3d-poi-puntos', un id que NO EXISTE (la
// capa real se llama 'ciudad3d-poi-iconos'). Como `getLayer` devolvía null,
// esa línea no hacía nada y los íconos de POI de OSM nunca se apagaban al
// cambiar de base — se quedaban encima de la vista satélite o del relieve.
const CAPAS_CIUDAD3D = [
    'ciudad3d-fondo', 'ciudad3d-mundo-tierra', 'ciudad3d-oceano', 'ciudad3d-humedal-wc',
    'ciudad3d-humedal-osm', 'ciudad3d-agua',
    // Cada capa de vía va partida por clase (utils/anchoVias.js::capasPorClase).
    ...idsPorClase(['ciudad3d-calles-tunel', 'ciudad3d-calles-filo', 'ciudad3d-calles',
        'ciudad3d-calles-puente-filo', 'ciudad3d-calles-puente-plano']),
    'sonda-puentes-3d', 'ciudad3d-plazas', 'ciudad3d-peatonales-filo', 'ciudad3d-peatonales', 'ciudad3d-muelles',
    'ciudad3d-edificios-huella', 'ciudad3d-edificios', 'ciudad3d-rotulos',
    'ciudad3d-historicos-huella', 'ciudad3d-historicos-volumen', 'ciudad3d-historicos-iconos', 'ciudad3d-historicos-rotulos',
    'ciudad3d-infraestructura-iconos', 'ciudad3d-infraestructura-rotulos',
];

// ── Puentes y túneles ───────────────────────────────────────────────────────
//
// El dato YA venía en el PMTiles propio de calles y nadie lo leía:
// `backend/scripts/osm_calles.py` reenvía los tags de OSM en crudo, así que
// `bridge`, `tunnel` y `layer` están en el archivo que ya sirve producción
// (comprobado con `pmtiles show --metadata` sobre 31_calles.pmtiles). No hace
// falta volver a consultar Overpass ni re-tilear nada para calles/túneles.
//
// El túnel es un signo cartográfico (línea punteada a ras de suelo, ver
// 'ciudad3d-calles-tunel' abajo) — lo que hay que comunicar ahí es "va
// oculto", no una altura. El puente es otra historia: pedido explícito
// "quiero ver literalmente el puente 3D", así que ese SÍ es estructura real
// (tablero, trabes, pilas, rampas, torres del peatonal) — ver
// utils/puentesCapa3d.js y backend/scripts/puentes3d.py.
//
// OSM etiqueta `bridge`/`tunnel` solo cuando el tramo LO ES; el `!= 'no'`
// cubre el caso raro del que sí escribe el negativo explícito.
const esTunel = ['all', ['has', 'tunnel'], ['!=', ['get', 'tunnel'], 'no']];
const esPuente = ['all', ['has', 'bridge'], ['!=', ['get', 'bridge'], 'no']];
const aRasDeSuelo = ['all',
    ['any', ['!', ['has', 'bridge']], ['==', ['get', 'bridge'], 'no']],
    ['any', ['!', ['has', 'tunnel']], ['==', ['get', 'tunnel'], 'no']],
];

// El ancho de vía, en METROS reales desde z14, compartido con el tablero del
// puente 3D: ver utils/anchoVias.js. Cada capa de vía va partida por clase
// (`capasPorClase`) para que el ancho dependa solo del zoom. El filo (la
// orilla) es la calle más un borde fijo en píxeles, más ancho de cerca.
const BORDE_FILO = (z) => (z < 14 ? 0.8 : z < 18 ? 2 : 3);

// Fuente de EDIFICIOS de 'ciudad3d' (calles/agua/rótulos/poi ya no dependen
// de esto — desde que se reemplazó OpenFreeMap por PMTiles propio, ver el
// comentario grande junto a las fuentes 'ciudad3d-*' en buildStyle). Cambiar
// esta constante y recargar vuelve a la versión anterior sin tocar nada
// más — NINGUNA de las dos rutas se borra nunca, las dos quedan escritas
// más abajo.
//   · 'overture'    → PMTiles propio (backend/scripts/overture_edificios.py):
//                      fusiona OSM + Microsoft ML Buildings + Google Open
//                      Buildings — mucha mejor cobertura en poblados chicos
//                      de Yucatán, donde OSM solo casi no tiene nada
//                      (verificado con Overpass: 0 edificios en un poblado
//                      de prueba vs. 72 en un área comparable de Mérida).
//   · 'openfreemap' → source-layer 'building' de la extinta fuente
//                      'ciudad3d' (OpenFreeMap) — YA NO FUNCIONA, esa
//                      fuente se quitó del estilo entero; se deja la rama
//                      solo por si algún día se vuelve a agregar.
const FUENTE_EDIFICIOS = 'overture';
// Desde aquí los edificios tienen volumen; por debajo, solo su huella.
const ZOOM_VOLUMEN = 17;
// Opacidad de las marcas del suelo (rayas y puntos). Se ven a todo zoom: las teselas
// llegan a z19 y las marcas conservan su tamaño (utils/sueloFisico.js).
const OPACIDAD_SUELO = 0.95;

// Clases de la capa 'poi' (esquema OpenMapTiles, mismo vocabulario que
// osm_calles.py normaliza al generar 'ciudad3d-poi-fuente') que sirven de
// REFERENCIA real de un pueblo — ver 'ciudad3d-poi-*' más abajo.
// Esa capa también trae bancas, botes de basura, bocas de riego... esas se
// dejan fuera a propósito: no ayudan a nadie a ubicarse, solo ensucian.
//
// La lista misma vive en utils/poiIconos.js (agrupada ahí por categoría
// visual, para el ícono de cada una) — se usa DE ALLÍ y no una copia propia
// aquí, para que una clase no pueda quedar filtrada pero sin ícono (o
// viceversa).
const CLASES_POI = CLASES_CON_ICONO_POI;

// Fuentes vectoriales que pueden salir de un archivo DESCARGADO (Descargas →
// estado completo) o de la red, con su capa de relieveOffline.js. Una sola
// tabla para `buildStyle` y para el efecto que las cambia en caliente: el
// estilo se arma al montar, antes de que termine de leerse del disco lo
// descargado, así que sin ese efecto se quedaban en la red toda la sesión.
const FUENTES_DESCARGABLES = {
    'ciudad3d-calles': 'calles',
    'ciudad3d-puentes3d-fuente': 'puentes3d',
    'ciudad3d-agua': 'agua',
    'ciudad3d-humedal': 'humedal',
    'ciudad3d-oceano': 'oceano',
    'ciudad3d-rotulos-fuente': 'rotulos',
    'ciudad3d-poi-fuente': 'poi',
    'ciudad3d-historicos-fuente': 'historicos',
    'ciudad3d-infraestructura-fuente': 'infraestructura',
    'ciudad3d-edificios-overture': 'edificios',
    'denue-poi': 'negocios',
};
const fuenteDescargable = (id, usarLocal) => ({ type: 'vector', url: fuenteCapaSegunConexion(FUENTES_DESCARGABLES[id], usarLocal) });

// Zoom a partir del cual se muestran negocios, de OSM y del DENUE. Una sola
// constante para los dos: con umbrales distintos el usuario ve media
// referencia y no hay forma de saber por qué.
const ZOOM_MIN_NEGOCIOS = 12.5;

// Expresión de MapLibre "clase → id de imagen registrada" para
// 'ciudad3d-poi-iconos' más abajo — se arma una sola vez a partir del mismo
// mapeo de utils/poiIconos.js, no a mano aquí (mismo motivo que CLASES_POI
// de arriba: una sola fuente de verdad para clase→ícono).
const ICONO_POI_EXPR = [
    'match',
    ['get', 'class'],
    ...Object.entries(CLASE_A_ICONO_POI).flat(),
    'poi-servicios', // fallback — no debería alcanzarse: el filtro ya deja pasar solo clases con ícono
];

// Ícono de un negocio de DENUE. Su `categoria` YA es el grupo (la calcula
// gis/denue.py::_grupo_icono), así que bastaría con pegarle el prefijo…
// pero NO se usa ['concat', 'poi-', ['get','categoria']], y el motivo es un
// bug real: con `concat` el id de la imagen solo se conoce DENTRO del worker
// al maquetar el símbolo, y si en ese instante la insignia todavía no está
// registrada (`map.addImage` es asíncrono, ver utils/poiIconos.js) el
// negocio se dibuja SIN ícono. Se veía justo así: los nombres de los
// comercios salían y las insignias no, ninguna.
//
// Con un `match` de salidas LITERALES —el mismo patrón de ICONO_POI_EXPR,
// que sí funciona— MapLibre conoce de antemano el conjunto de imágenes
// posibles y las resuelve bien.
//
// Primero el GIRO (el ícono fino: tortillería, veterinaria, taller…, ver
// gis/denue.py::GIROS_DENUE) y, si no trae, el grupo — que es lo que hay en
// teselas generadas antes de que existiera el giro.
const ICONO_DENUE_EXPR = [
    'match',
    ['get', 'giro'],
    ...GIROS_POI.flatMap((g) => [g, `poi-${g}`]),
    [
        'match',
        ['get', 'categoria'],
        ...GRUPOS_CON_ICONO.flatMap((g) => [g, `poi-${GIRO_POR_CATEGORIA[g]}`]),
        'poi-servicios',
    ],
];

// Colores de las familias de insignias (utils/poiIconos.js).
const paletaPoi = (c = mapColors()) => ({
    familias: {
        comida: c.poiComida, tienda: c.poiTienda, salud: c.poiSalud, agro: c.poiAgro, auto: c.poiAuto,
        servicios: c.poiServicios, gobierno: c.poiGobierno, educacion: c.poiEducacion, transporte: c.poiTransporte,
    },
    borde: c.ciudadCalle,
    sombra: c.shade,
});

// Color del RÓTULO de un negocio: el de la familia de su insignia.
const colorFamiliaDenue = (c) => {
    const familias = paletaPoi(c).familias;
    return [
        'match', ['get', 'giro'],
        ...GIROS_POI.flatMap((g) => [g, familias[FAMILIA_DE_GIRO[g]]]),
        ['match', ['get', 'categoria'],
            ...GRUPOS_CON_ICONO.flatMap((g) => [g, familias[FAMILIA_DE_GIRO[GIRO_POR_CATEGORIA[g]]]]),
            c.ciudadPoi],
    ];
};

// Zonas arqueológicas, ruinas y monumentos — ver 'ciudad3d-historicos' más
// abajo y utils/poiIconos.js::GRUPOS_HISTORICOS. Mismo patrón que
// CLASES_POI/ICONO_POI_EXPR de arriba: la lista y el `match` salen del
// mismo mapeo, no de una copia propia aquí.
const CLASES_HISTORICOS = CLASES_CON_ICONO_HISTORICO;
// Ninguna se extruye como volumen — pedido explícito: "solo deja puentes,
// lo demás pura insignia". Los puentes tienen su PROPIA capa 3D
// (utils/puentesCapa3d.js) — no salen de aquí. Toda zona arqueológica/ruina/castillo/
// monumento/puerta se queda solo con su ícono + rótulo.
const CLASES_HISTORICOS_CON_VOLUMEN = [];
const ICONO_HISTORICO_EXPR = [
    'match',
    ['get', 'class'],
    ...Object.entries(CLASE_A_ICONO_HISTORICO).flat(),
    'historico-ruinas', // fallback — no debería alcanzarse: el filtro ya deja pasar solo clases con ícono
];

// Infraestructura vertical (torres de agua, silos, tanques, antenas) — ver
// 'ciudad3d-infraestructura' más abajo y utils/poiIconos.js::
// GRUPOS_INFRAESTRUCTURA. Mismo patrón que los dos bloques de arriba.
const CLASES_INFRAESTRUCTURA = CLASES_CON_ICONO_INFRAESTRUCTURA;
const ICONO_INFRAESTRUCTURA_EXPR = [
    'match',
    ['get', 'class'],
    ...Object.entries(CLASE_A_ICONO_INFRAESTRUCTURA).flat(),
    'infraestructura-almacenamiento', // fallback — no debería alcanzarse
];


// Capa de datos GIS forzada a apagada — para los MapView `interactive: false`
// (miniaturas, ver el comentario junto al `useState(rasterCapa)` más abajo),
// que nunca deben heredar la preferencia GLOBAL de la capa GIS. `dimension`
// no importa mientras `activo` sea false (la capa no llega a pedir teselas),
// pero tiene que ser una cadena válida para que `rasterColorTiles` no truene.
const RASTER_CAPA_APAGADA = { activo: false, dimension: 'aptitud', dimensiones: ['aptitud'], opacidad: 0, pinta: false };

// Estilo con tres bases que se alternan por visibilidad:
//   · 'satelite' → imagen satelital Esri + capa de etiquetas aparte
//   · 'topo'     → OpenTopoMap (curvas de nivel + altitudes), keyless
//   · 'ciudad3d' → vectorial (OpenFreeMap), edificios extruidos por altura real
// Más (opcional) DEM para el relieve 3D y el hillshade.
// Capas de ÍCONOS que se sueltan a lo lejos con la cámara al ras (ver
// utils/simbolosCercanos.js). Los nombres de pueblos no: orientan justo ahí.
// Id → niveles de margen. Los VOLÚMENES de edificio, igual que los árboles:
// 3D cerca, y lejos solo su huella plana (que sigue dibujándose), en vez de
// extruir hasta el horizonte. Los nombres de calle, que ahora van encima de
// todo volumen, tampoco deben asomar a kilómetros.
const CAPAS_CERCANIA = new Map([
    ['ciudad3d-poi-iconos', 0], ['ciudad3d-poi-rotulos', 0],
    ['ciudad3d-historicos-iconos', 0], ['ciudad3d-historicos-rotulos', 0],
    ['ciudad3d-infraestructura-iconos', 0], ['ciudad3d-infraestructura-rotulos', 0],
    ['denue-poi-iconos', 0], ['denue-poi-rotulos', 0],
    ['ciudad3d-calles-rotulos', 0],
    // Edificios: el mismo alcance que los rótulos (0, era 1 nivel más):
    // pedido "reduce la distancia de dibujado de los edificios".
    ['ciudad3d-edificios', 0], ['ciudad3d-historicos-volumen', 0],
]);
const conCercaniaEnCapas = (capas) => capas.map((c) => (CAPAS_CERCANIA.has(c.id)
    ? { ...c, filter: conCercania(c.filter, CAPAS_CERCANIA.get(c.id)) } : c));

const buildStyle = (
    withTerrain, baseLayer = BASE_LAYERS.SATELITE, mostrarDosel = false,
    estiloDosel = 'natural', rasterCapa = obtenerRasterCapa(), usarLocalCiudad3D = false,
) => {
    const vis = (layer) => (baseLayer === layer ? 'visible' : 'none');
    const colors = mapColors();
    return {
        version: 8,
        // Solo lo usan los rótulos de 'ciudad3d' (symbol/text-field) — las
        // otras dos bases son raster y no llevan texto propio del estilo.
        // Inofensivo tenerlo siempre presente aunque esa base no esté activa.
        glyphs: `${ENTORNO.GLIFOS}/{fontstack}/{range}.pbf`,
        sources: {
            satelite: satelliteSource(),
            // Etiquetas (nombres de pueblos/carreteras) aparte de la imagen
            // satelital: Esri las sirve en una fuente propia sin key.
            etiquetas: {
                type: 'raster',
                tiles: [
                    `${ENTORNO.TESELAS_ROTULOS}/{z}/{y}/{x}`,
                ],
                tileSize: 256,
                maxzoom: 19,
                attribution: 'Etiquetas &copy; Esri',
            },
            topo: {
                type: 'raster',
                tiles: [
                    ...['a', 'b', 'c'].map((s) => ENTORNO.TESELAS_TOPO.replace('{s}', s) + '/{z}/{x}/{y}.png'),
                ],
                tileSize: 256,
                maxzoom: 17,
                attribution: 'Topografía &copy; OpenTopoMap (CC-BY-SA), OSM, SRTM',
            },
            // Relieve para el sombreado — ver FUENTE_SOMBRAS.
            ...(withTerrain && SOMBREADO_RELIEVE && { 'terrain-hillshade': { ...FUENTE_SOMBRAS } }),
            // Altura de dosel (vegetación) recoloreada al vuelo — ver
            // utils/dosel.js. Fuente aparte del DEM de terreno: es
            // informativa (tinte semitransparente), no eleva el relieve 3D.
            // `RANGO_DOSEL_COLOR`, no `RANGO_DOSEL`: esta capa es el TINTE, y
            // el color se ve de lejos aunque el relieve no. Ver la nota de esa
            // constante.
            dosel: { type: 'raster', tiles: doselColorTiles(paletaDeEstilo(estiloDosel)), tileSize: 256, ...RANGO_DOSEL_COLOR },
            // Uso de suelo (ESA WorldCover 10 m). El `minzoom`/`maxzoom` son
            // los REALES del archivo (`--zoom 6..14` en uso_suelo.py) y se
            // declaran a propósito: sin ellos MapLibre sobrezooma y pide
            // teselas por encima de z14 que el protocolo solo puede contestar
            // con un PNG transparente — trabajo y peticiones para nada.
            // Lo mismo FUERA de Yucatán, de un servicio mundial: praderas,
            // cultivo y selva más allá de la frontera (utils/coberturaGlobal.js).
            'cobertura-global': fuenteCoberturaGlobal(paletaDeEstilo(estiloDosel)),
            usosuelo: {
                type: 'raster',
                tiles: usoSueloTiles(),
                tileSize: 256,
                minzoom: ZOOM_MIN_USO_SUELO,
                maxzoom: ZOOM_MAX_USO_SUELO,
            },
            // Tinte de color de la capa de datos GIS (irradiación/
            // precipitación/ET0/evaporación/nivel freático/aptitud) — 2D
            // plana, no toca el terreno (ver utils/rasterCapaColor.js).
            'raster-capa-color': { type: 'raster', tiles: rasterColorTiles(rasterCapa.dimension), tileSize: 256 },
            // El suelo (arcilla/arena) pintado en el propio mapa, en Ciudad 3D y
            // topográfico (utils/sueloFisico.js). Una sola tesela de datos
            // (~1 MB) y se tiñe por tesela.
            'suelo-fisico': { type: 'raster', tiles: sueloFisicoTiles(), tileSize: 512, minzoom: 6, maxzoom: ZOOM_MAX_SUELO },
            // Tercera base ("Ciudad 3D"): calles/agua/rótulos/POI, PMTiles
            // PROPIO (OSM vía Overpass, ver backend/scripts/osm_calles.py) —
            // reemplaza al vector tile remoto de OpenFreeMap
            // (tiles.openfreemap.org) que se usaba antes: medido en vivo,
            // ~900-970ms por tile contra ese servidor de terceros, sin
            // ningún control sobre esa latencia — el mayor contribuyente
            // medido a los picos de 2-5s reportados navegando el mapa. Un
            // PMTiles se sirve con range-requests desde este mismo backend,
            // mismo patrón que 'ciudad3d-edificios-overture' de abajo.
            // Se pierde a propósito la capa de relleno de suelo
            // (bosque/pastizal/parque/cultivo, antes 'ciudad3d-verde',
            // esquema OpenMapTiles 'landcover') — no se generó un dataset
            // propio para eso en esta primera pasada (haría falta otra
            // consulta a Overpass, natural=wood/scrub + landuse=farmland,
            // etc.); el fondo llano (`ciudad3d-fondo`) se queda como base.
            // `fuenteCapaSegunConexion`: local (pmtiles://estado/<capa>) si
            // no hay red (o "Usar solo lo descargado") Y ya se bajó el
            // paquete de Ciudad 3D — ver utils/relieveOffline.js. Remota de
            // siempre en cualquier otro caso, IDÉNTICO a como era antes.
            'ciudad3d-calles': fuenteDescargable('ciudad3d-calles', usarLocalCiudad3D),
            // Ejes 3D de puente (rasante, pilas, rampas) — ver
            // backend/scripts/puentes3d.py y utils/puentesCapa3d.js.
            'ciudad3d-puentes3d-fuente': fuenteDescargable('ciudad3d-puentes3d-fuente', usarLocalCiudad3D),
            'ciudad3d-agua': fuenteDescargable('ciudad3d-agua', usarLocalCiudad3D),
            // Humedales de ESA WorldCover, fuente APARTE de `agua` porque no
            // salen de OSM: OSM no tiene mapeada la ciénaga de la costa
            // norte (comprobado contra los tiles de openstreetmap.org, ahí
            // también sale vacía). Ver backend/scripts/humedal_worldcover.py.
            'ciudad3d-humedal': fuenteDescargable('ciudad3d-humedal', usarLocalCiudad3D),
            // Mar abierto, fuente aparte del agua interior: llega solo a z10
            // (relleno plano de un área enorme — a z15 serían cientos de
            // miles de teselas idénticas). MapLibre reescala la tesela del
            // maxzoom al acercarse, así que el color liso se ve igual.
            'ciudad3d-oceano': fuenteDescargable('ciudad3d-oceano', usarLocalCiudad3D),
            'ciudad3d-rotulos-fuente': fuenteDescargable('ciudad3d-rotulos-fuente', usarLocalCiudad3D),
            'ciudad3d-poi-fuente': fuenteDescargable('ciudad3d-poi-fuente', usarLocalCiudad3D),
            // Zonas arqueológicas, ruinas y monumentos — ver
            // backend/scripts/osm_calles.py::CAPAS['historicos'].
            'ciudad3d-historicos-fuente': fuenteDescargable('ciudad3d-historicos-fuente', usarLocalCiudad3D),
            // Torres de agua, silos, tanques, antenas — ver
            // backend/scripts/infraestructura_overture.py.
            'ciudad3d-infraestructura-fuente': fuenteDescargable('ciudad3d-infraestructura-fuente', usarLocalCiudad3D),
            // Edificios alternativos (Overture, auto-hospedado) — ver
            // FUENTE_EDIFICIOS más arriba. Se declara SIEMPRE (no solo
            // cuando está activa esa rama): así cambiar la constante y
            // recargar basta, sin tener que reconstruir el estilo desde
            // cero por faltar la fuente.
            'ciudad3d-edificios-overture': fuenteDescargable('ciudad3d-edificios-overture', usarLocalCiudad3D),
            // Negocios reales de DENUE/INEGI — complemento a los POI de OSM de
            // arriba — en TESELAS VECTORIALES (backend/scripts/denue_pmtiles.py).
            // Antes era un GeoJSON que se pedía por celdas, se acumulaba (hasta
            // 180 mil puntos) y se reenviaba entero con `setData` en cada
            // movimiento, además de guardarse en localStorage con un
            // JSON.stringify síncrono. Así MapLibre solo carga y decodifica en
            // su worker lo que se ve, y el archivo se descarga para usarlo sin
            // conexión como cualquier otra capa.
            'denue-poi': fuenteDescargable('denue-poi', usarLocalCiudad3D),
            // Límites municipales (Marco Geoestadístico 2020 de INEGI, ya
            // cargado también en gis.municipio.geom — ver
            // backend/scripts/cargar_limites_municipales.py y su hermana
            // generar_limites_pmtiles.py, que arma este mismo archivo para
            // el mapa). Pedido explícito: "límites geográficos en ver
            // mapa" — es del mapa base, no de ninguna parcela en concreto.
            'municipios': { type: 'vector', url: fuentePmtilesRemota(limitesMunicipalesUrl()) },
            // Nombres a zoom de estado (`capasRotulosEstado`). Con lo último
            // que se trajo: si el estilo se rehace, no se quedan en blanco.
            'rotulos-estado': { type: 'geojson', data: rotulosEstadoActuales().lugares },
            'municipios-nombres': { type: 'geojson', data: rotulosEstadoActuales().municipios },
            'estados-nombres': { type: 'geojson', data: ESTADOS },
            // La tierra del mundo, para que de lejos nunca se vea vacío (ver
            // 'fondo-mundo'). maxzoom 12: más cerca ya mandan las capas propias.
            'mundo-tierra': { type: 'geojson', data: `${import.meta.env.BASE_URL}mundo-tierra.geojson`, maxzoom: 12 },
        },
        // Los íconos lejanos se sueltan con la cámara al ras: ver
        // utils/simbolosCercanos.js ("flotan en la nada").
        layers: conCercaniaEnCapas([
            // ── Capas de CONSULTA: invisibles, pero siempre presentes ───────
            //
            // Existen para poder preguntar "¿este punto cae en agua o en
            // humedal?" con el dato vectorial exacto, a cualquier zoom y con
            // cualquier base activa. Ver utils/aguaEnMapa.js, que es quien
            // las interroga, y la nota de MapPage.jsx sobre por qué la
            // elevación ya no decide eso.
            //
            // Tres detalles que NO son arbitrarios:
            //
            // 1. `fill-opacity: 0` y no `visibility: 'none'`. MapLibre solo
            //    devuelve en `queryRenderedFeatures` las capas que están en
            //    la lista de pintado, y una capa oculta no lo está. Con
            //    opacidad cero sí se consulta y no se ve — es la forma
            //    estándar de tener una capa "solo para preguntar".
            //
            // 2. Sin `vis()`. Justamente lo que las hace útiles es que no
            //    dependen de la base elegida: antes estos polígonos solo
            //    existían en Ciudad 3D, así que en Satélite ni siquiera se
            //    descargaban sus teselas y no había nada que preguntar.
            //
            // 3. Van LAS PRIMERAS, debajo de todo. No pintan nada, pero así
            //    ninguna decisión de orden de dibujo depende de ellas.
            {
                id: 'consulta-oceano',
                type: 'fill',
                source: 'ciudad3d-oceano',
                'source-layer': 'oceano',
                paint: { 'fill-opacity': 0 },
            },
            {
                id: 'consulta-agua',
                type: 'fill',
                source: 'ciudad3d-agua',
                'source-layer': 'agua',
                paint: { 'fill-opacity': 0 },
            },
            {
                id: 'consulta-humedal',
                type: 'fill',
                source: 'ciudad3d-humedal',
                'source-layer': 'humedal',
                paint: { 'fill-opacity': 0 },
            },
            // ── El mundo de lejos, en todas las bases ──────────────────────
            //
            // Reportado dos veces: inclinando la cámara hacia el Golfo o el
            // Caribe el mar "desaparecía" y quedaba el color de fondo. Nuestro
            // mar (31_oceano.pmtiles) cubre solo de 97° a 82° O y de 14.5° a
            // 27° N, y además empieza en z6: mirando lejos, el mapa pide
            // teselas de zoom más bajo y ahí no había nada.
            //
            // Al revés, entonces: el FONDO es agua en todas partes y la TIERRA
            // se pinta (public/mundo-tierra.geojson): Yucatán con el límite de
            // INEGI (costa exacta), el Golfo y el Caribe con Natural Earth
            // 1:10 M y el resto del mundo a 1:110 M. Sin ninguna capa encima,
            // se sigue viendo tierra y mar con su color, nunca el vacío; el mar
            // propio, encima, afina la costa. Aquí van DEBAJO de los rásters
            // (respaldo si una tesela de satélite o topográfico no llega);
            // Ciudad 3D los repite sobre su fondo (`ciudad3d-mundo-tierra`).
            { id: 'fondo-mundo', type: 'background', paint: { 'background-color': colors.ciudadAgua } },
            { id: 'mundo-tierra', type: 'fill', source: 'mundo-tierra', paint: { 'fill-color': colors.ciudadFondo } },
            { id: 'satelite', type: 'raster', source: 'satelite', layout: { visibility: vis(BASE_LAYERS.SATELITE) } },
            { id: 'topo', type: 'raster', source: 'topo', layout: { visibility: vis(BASE_LAYERS.TOPO) } },
            // "Suelo" de la base vectorial: al MISMO nivel que satélite/topo
            // (antes del hillshade), para que el relieve 3D la sombree igual
            // que a las otras dos — es la base, no un tinte por encima.
            //
            // Sólida a propósito, NO satélite de fondo: se probó híbrida
            // (satélite real + vectorial encima, ver historial) a partir de
            // un mensaje que resultó ser para otro tema — con eso Ciudad 3D
            // dejó de leerse como el mapa esquemático tipo iOS que se pidió
            // desde el principio y volvió a verse "foto realista"
            // (reportado: "sigue viéndose foto realista, ¿por qué?"). El
            // relieve/vegetación reales se sienten igual sin la foto: el
            // hillshade (ver más abajo) y el dosel siguen activos encima de
            // esta base también, sombreando y tiñendo el terreno vectorial.
            // El fondo es AGUA y la tierra se pinta encima (ver 'fondo-mundo').
            { id: 'ciudad3d-fondo', type: 'background', paint: { 'background-color': colors.ciudadAgua }, layout: { visibility: vis(BASE_LAYERS.CIUDAD3D) } },
            { id: 'ciudad3d-mundo-tierra', type: 'fill', source: 'mundo-tierra', paint: { 'fill-color': colors.ciudadFondo }, layout: { visibility: vis(BASE_LAYERS.CIUDAD3D) } },
            // 'ciudad3d-verde' (relleno de bosque/pastizal/parque/cultivo,
            // esquema OpenMapTiles 'landcover') se quitó junto con
            // OpenFreeMap — no se generó un dataset propio para eso en esta
            // primera pasada (ver el comentario grande junto a las fuentes
            // 'ciudad3d-*' de arriba). El fondo llano de 'ciudad3d-fondo'
            // queda como única base de color de suelo por ahora.
            // El mar va ANTES del agua interior (se dibuja debajo): son dos
            // fuentes distintas y en la costa se solapan un poco, así que el
            // orden decide cuál gana ahí. Mismo color, así que la costura no
            // se nota.
            {
                id: 'ciudad3d-oceano',
                type: 'fill',
                source: 'ciudad3d-oceano',
                'source-layer': 'oceano',
                paint: { 'fill-color': colors.ciudadAgua },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D) },
            },
            {
                // HUMEDAL de WorldCover — el más abajo de los tres, porque es
                // el de contorno más grueso (raster de 10 m reagrupado a 40).
                // Donde OSM o el agua tienen el dato, mandan ellos; esta capa
                // rellena lo que a los dos les falta, que en la costa norte
                // es casi todo.
                id: 'ciudad3d-humedal-wc',
                type: 'fill',
                source: 'ciudad3d-humedal',
                'source-layer': 'humedal',
                paint: {
                    'fill-color': [
                        'match', ['get', 'clase'],
                        'manglar', colors.ciudadManglar,
                        colors.ciudadCienaga,
                    ],
                    'fill-opacity': 0.85,
                },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D) },
            },
            {
                // HUMEDAL, debajo del agua abierta: donde una laguna se
                // solapa con el manglar que la rodea, manda el agua.
                //
                // Va en su propia capa y no como un `case` dentro de la de
                // agua porque necesita orden de dibujo propio y opacidad
                // propia; meterlo en la misma obligaría a elegir una sola
                // para las dos cosas.
                id: 'ciudad3d-humedal-osm',
                type: 'fill',
                source: 'ciudad3d-agua',
                'source-layer': 'agua',
                filter: ['==', ['get', 'natural'], 'wetland'],
                paint: {
                    // `match` sobre el subtipo de OSM. El valor por defecto
                    // es el de ciénaga y no el de agua: un humedal sin
                    // subtipo sigue siendo humedal, y pintarlo azul es el
                    // error que había.
                    'fill-color': [
                        'match', ['get', 'wetland'],
                        'mangrove', colors.ciudadManglar,
                        'swamp', colors.ciudadCienaga,
                        ['marsh', 'saltmarsh', 'tidalflat'], colors.ciudadMarisma,
                        colors.ciudadCienaga,
                    ],
                    // Ligeramente translúcido: deja pasar el relieve de
                    // abajo, que es lo que da la textura irregular de una
                    // ciénaga frente al plano liso de una laguna.
                    'fill-opacity': 0.85,
                },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D) },
            },
            {
                id: 'ciudad3d-agua',
                type: 'fill',
                source: 'ciudad3d-agua',
                'source-layer': 'agua',
                // Solo agua abierta. Antes esta capa no filtraba y se comía
                // también los humedales, pintando de azul de laguna un
                // manglar por el que no navega nadie.
                //
                // Sigue siendo solo polígonos: el GeoJSON fuente también
                // trae ríos/arroyos como LineString (waterway=*), que un
                // layer 'fill' ignora por diseño de MapLibre.
                filter: ['!=', ['get', 'natural'], 'wetland'],
                paint: { 'fill-color': colors.ciudadAgua },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D) },
            },
            // ── Relieve y vegetación DEBAJO de las calles ─────────────────
            //
            // Iban después de las vías, así que el tinte de vegetación y el de
            // praderas se pintaban ENCIMA de las calles de Ciudad 3D: reportado,
            // "las capas de vegetación y praderas se comen las carreteras". El
            // suelo (sombreado, uso de suelo, dosel) va primero; las vías, sus
            // rótulos y los edificios, encima.
            ...(withTerrain && SOMBREADO_RELIEVE
                ? [{
                      id: 'hillshade',
                      type: 'hillshade',
                      // Ver FUENTE_SOMBRAS.
                      source: 'terrain-hillshade',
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
            // Uso de suelo ENTRE el hillshade y el dosel, a propósito: el
            // dosel debe pintar ENCIMA, y su clase 10 (Tree cover) va en
            // `color: null` justo para dejarle ese hueco sin dos tintes
            // peleándose por el mismo píxel (ver CLASES_USO_SUELO en
            // utils/usoSuelo.js).
            //
            // Responde a lo mismo que el tinte del dosel y con el mismo
            // interruptor: el dato contesta "qué hay en el suelo" donde el
            // dosel solo sabe "cuánto mide", así que un pastizal —una quinta
            // parte de la ventana medida en Sierra Papacal— dejaba de leerse
            // como "aquí faltan datos" y pasa a leerse como potrero.
            // Debajo de las propias: donde el dato de Yucatán pinta, manda.
            {
                id: 'cobertura-global',
                type: 'raster',
                source: 'cobertura-global',
                layout: { visibility: mostrarDosel ? 'visible' : 'none' },
            },
            {
                id: 'usosuelo',
                type: 'raster',
                source: 'usosuelo',
                layout: { visibility: mostrarDosel ? 'visible' : 'none' },
            },
            {
                id: 'dosel',
                type: 'raster',
                source: 'dosel',
                layout: { visibility: mostrarDosel ? 'visible' : 'none' },
            },
            // El SUELO, como textura (rayas de arcilla, puntos de arena) ENCIMA
            // de la vegetación pero como marcas finas: no le cambia el color y
            // se ven las dos a la vez. Debajo de las calles y los rótulos. Sin
            // satélite, que ya es la foto del suelo (utils/sueloFisico.js).
            {
                id: 'suelo-fisico',
                type: 'raster',
                source: 'suelo-fisico',
                layout: { visibility: baseLayer === BASE_LAYERS.SATELITE ? 'none' : 'visible' },
                paint: { 'raster-opacity': OPACIDAD_SUELO },
            },
            // En la base TOPOGRÁFICA las calles vienen dentro del ráster y no se
            // pueden reordenar: el tinte las taparía igual. Se redibujan encima
            // con la misma fuente vectorial de Ciudad 3D, SOLO en esa base y solo
            // con la vegetación encendida (ver el efecto de `doselVisible`).
            ...capasPorClase({
                id: 'topo-calles-filo',
                type: 'line',
                source: 'ciudad3d-calles',
                'source-layer': 'calles',
                // Puentes incluidos: en Topográfica no hay puentes 3D, y el
                // ráster los trae pintados como cualquier otra calle.
                filter: ['!', esTunel],
                paint: { 'line-color': colors.ciudadCalleFilo, 'line-opacity': 0.5 },
                layout: { visibility: baseLayer === BASE_LAYERS.TOPO && mostrarDosel ? 'visible' : 'none', 'line-cap': 'round', 'line-join': 'round' },
            }, BORDE_FILO),
            ...capasPorClase({
                id: 'topo-calles',
                type: 'line',
                source: 'ciudad3d-calles',
                'source-layer': 'calles',
                // Puentes incluidos: en Topográfica no hay puentes 3D, y el
                // ráster los trae pintados como cualquier otra calle.
                filter: ['!', esTunel],
                paint: { 'line-color': colors.ciudadCalle, 'line-opacity': 0.9 },
                layout: { visibility: baseLayer === BASE_LAYERS.TOPO && mostrarDosel ? 'visible' : 'none', 'line-cap': 'round', 'line-join': 'round' },
            }),
            // ── El FILO de las calles ───────────────────────────────
            //
            // Va ANTES que la calle para pintarse DEBAJO: el orden del array
            // es el orden de dibujo, y un filo encima taparía la calle.
            //
            // Existe porque la calle es casi blanca y el suelo también: 1.17:1
            // de contraste contra el fondo de ciudad, 1.48:1 contra el dosel.
            // Eso no se ve, por ancha que se dibuje — se reportó que "se
            // pierden mucho a cierta altura e incluso con mucho zoom", y
            // ensanchar sólo hacía la mancha invisible más grande.
            //
            // No se arregla cambiando el color de la calle, porque el fondo
            // CAMBIA: suelo claro, verde de vegetación, techos, sombras de
            // árbol. Un filo oscuro funciona contra todos, y por eso lo lleva
            // cualquier mapa del mundo.
            //
            // El ancho es el de la calle más un par de píxeles, no un
            // porcentaje: un contorno se lee por su grosor EN PANTALLA, y a
            // z20 un 10 % de una calle de 96 px sería una banda absurda.
            // Túneles: PRIMERO de las tres capas de vía, o sea el más abajo.
            //
            // Punteado y a media tinta, sin filo propio. Un túnel no compite
            // por la superficie —está por debajo de ella—, así que dibujarlo
            // con el mismo trazo macizo que una calle era decir lo contrario
            // de lo que pasa: en el periférico de Mérida y en los pasos bajo
            // vía quedaban dos calles cruzándose a nivel.
            //
            // El guion es fijo en píxeles y no en metros a propósito: es un
            // signo cartográfico ("aquí no ves la vía"), no una medida del
            // terreno, y tiene que leerse igual de cerca que de lejos.
            ...capasPorClase({
                id: 'ciudad3d-calles-tunel',
                type: 'line',
                source: 'ciudad3d-calles',
                'source-layer': 'calles',
                filter: esTunel,
                paint: {
                    'line-color': colors.ciudadCalleFilo,
                    
                    'line-opacity': 0.45,
                    'line-dasharray': [2, 2],
                },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D), 'line-cap': 'butt', 'line-join': 'round' },
            }),
            ...capasPorClase({
                id: 'ciudad3d-calles-filo',
                type: 'line',
                source: 'ciudad3d-calles',
                'source-layer': 'calles',
                // Solo lo que va a ras de suelo: puentes y túneles tienen sus
                // propias capas, ver la nota junto a `esTunel` (arriba) y a
                // 'ciudad3d-calles-puente-plano' (abajo).
                filter: aRasDeSuelo,
                paint: {
                    'line-color': colors.ciudadCalleFilo,
                    
                    // Translúcido: a plena tinta el pardo compite con los
                    // rótulos y con los edificios altos, que son del mismo
                    // color. Al 55 % marca el borde sin volverse otro trazo.
                    'line-opacity': 0.55,
                },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D), 'line-cap': 'round', 'line-join': 'round' },
            }, BORDE_FILO),
            ...capasPorClase({
                id: 'ciudad3d-calles',
                type: 'line',
                source: 'ciudad3d-calles',
                'source-layer': 'calles',
                // Ancho por clase de vía — mismo criterio que antes, pero
                // leyendo la etiqueta OSM cruda `highway` (el dato que trae
                // este PMTiles propio) en vez de la `class` que resolvía
                // OpenMapTiles a partir de ella.
                //
                // ── Y que SIGAN creciendo pasado z16 ────────────────────
                //
                // La interpolación acababa ahí, así que de z17 en adelante
                // las calles se quedaban clavadas en 6 y 2.5 px mientras los
                // edificios y los árboles —que son 3D y crecen con el zoom—
                // seguían engordando. De cerca quedaban como hilos entre
                // casas enormes. Reportado: "se ven muy pequeñas".
                //
                // Los dos valores de z16 ya eran los REALES: a la latitud de
                // Yucatán, 2.5 px son los 7 m de una calle vecinal y 6 px los
                // 14 m de una principal. Lo que faltaba era dejarlos seguir.
                //
                // `exponential` con base 2 es justo eso: el ancho se dobla
                // por cada nivel de zoom, que es lo mismo que hace el terreno
                // debajo, así que la calle mantiene su anchura EN METROS en
                // vez de una anchura fija en píxeles. Con `linear` habría que
                // apuntar un valor por nivel y cualquiera que faltara saldría
                // torcido.
                //
                // Entre z12 y z16 la curva va por debajo de la recta anterior,
                // y está bien: de lejos una calle a su anchura real sería
                // invisible, y ahí manda que se vea, no que mida.
                filter: aRasDeSuelo,
                paint: {
                    'line-color': colors.ciudadCalle,
                    
                },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D), 'line-cap': 'round', 'line-join': 'round' },
            }),
            // Puentes de lejos: la misma calle, plana. De z14 en adelante los
            // dibuja la capa 3D (utils/puentesCapa3d.js) con su estructura, y
            // estas se apagan para no asomar debajo del tablero.
            ...capasPorClase({
                id: 'ciudad3d-calles-puente-filo',
                type: 'line',
                source: 'ciudad3d-calles',
                'source-layer': 'calles',
                maxzoom: ZOOM_PUENTES_3D,
                filter: esPuente,
                paint: { 'line-color': colors.ciudadCalleFilo, 'line-opacity': 0.55 },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D), 'line-cap': 'round', 'line-join': 'round' },
            }, BORDE_FILO),
            ...capasPorClase({
                id: 'ciudad3d-calles-puente-plano',
                type: 'line',
                source: 'ciudad3d-calles',
                'source-layer': 'calles',
                maxzoom: ZOOM_PUENTES_3D,
                filter: esPuente,
                paint: { 'line-color': colors.ciudadCalle },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D), 'line-cap': 'round', 'line-join': 'round' },
            }),
            // Sonda de la capa 3D de puentes: la lee con `querySourceFeatures`,
            // y MapLibre solo baja teselas de una fuente con una capa visible
            // que la use. Filtro imposible: no pinta nada.
            {
                id: 'sonda-puentes-3d',
                type: 'line',
                source: 'ciudad3d-puentes3d-fuente',
                'source-layer': 'puentes3d',
                minzoom: ZOOM_PUENTES_3D - 1,
                filter: ['==', ['get', '__sonda_nunca'], 1],
                paint: { 'line-opacity': 0 },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D) },
            },
            // ── Lo peatonal: plazas, malecones y andadores ─────────────
            // Ciudad 3D solo traía calles de coches; el Malecón de Progreso y
            // el Andador Turístico junto al puerto no salían, y el
            // topográfico sí los enseña (reportado con capturas). Mismo
            // pavimento que las calles, más angosto (4 m, utils/anchoVias.js).
            // Del archivo de estructuras: backend/scripts/puentes3d.py::peatonales.
            {
                id: 'ciudad3d-plazas',
                type: 'fill',
                source: 'ciudad3d-puentes3d-fuente',
                'source-layer': 'puentes3d',
                minzoom: 13,
                filter: ['==', ['get', 'tipo'], 'plaza'],
                paint: { 'fill-color': colors.ciudadCalle, 'fill-outline-color': colors.ciudadCalleFilo },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D) },
            },
            {
                id: 'ciudad3d-peatonales-filo',
                type: 'line',
                source: 'ciudad3d-puentes3d-fuente',
                'source-layer': 'puentes3d',
                minzoom: 13,
                filter: ['==', ['get', 'tipo'], 'peatonal'],
                paint: { 'line-color': colors.ciudadCalleFilo, 'line-opacity': 0.35,
                         'line-width': expresionAnchoVia('peatonal', BORDE_FILO) },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D), 'line-cap': 'round', 'line-join': 'round' },
            },
            {
                id: 'ciudad3d-peatonales',
                type: 'line',
                source: 'ciudad3d-puentes3d-fuente',
                'source-layer': 'puentes3d',
                minzoom: 13,
                filter: ['==', ['get', 'tipo'], 'peatonal'],
                paint: { 'line-color': colors.ciudadCalle, 'line-width': expresionAnchoVia('peatonal') },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D), 'line-cap': 'round', 'line-join': 'round' },
            },
            // ── Muelles, a escala ────────────────────────────────────────
            // El tablero de cada `man_made=pier` de OSM, con su forma real
            // (o la línea con su ancho) y a su cota sobre el agua: lo arma
            // backend/scripts/puentes3d.py::muelles. No salían: el muelle
            // largo de Progreso y los de la marina se tiraban al generar
            // (reportado con capturas). Los colores, los de los puentes.
            {
                id: 'ciudad3d-muelles',
                type: 'fill-extrusion',
                source: 'ciudad3d-puentes3d-fuente',
                'source-layer': 'puentes3d',
                minzoom: 13,
                filter: ['==', ['get', 'tipo'], 'muelle'],
                paint: {
                    'fill-extrusion-color': ['match', ['get', 'material'],
                        'madera', colors.ciudadPuenteMadera, colors.ciudadPuenteConcreto],
                    'fill-extrusion-base': ['coalesce', ['get', 'base_m'], 0.85],
                    'fill-extrusion-height': ['coalesce', ['get', 'cota_m'], 1.2],
                    'fill-extrusion-opacity': 1,
                },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D) },
            },
            // Nombres de calle. Faltaban por completo: al reemplazar
            // OpenFreeMap por el PMTiles propio se trajeron las geometrías
            // de las vías pero ninguna capa dibujaba su `name`, y el dato
            // SÍ venía (72,470 vías, 1000+ nombres distintos en el archivo).
            // Sin esto el mapa se queda sin la referencia más básica para
            // ubicarse en un pueblo, y había que acercarse hasta z14 —
            // donde recién aparecen los POI— para reconocer dónde estás.
            {
                id: 'ciudad3d-calles-rotulos',
                type: 'symbol',
                source: 'ciudad3d-calles',
                'source-layer': 'calles',
                minzoom: 13,
                filter: ['has', 'name'],
                layout: {
                    visibility: vis(BASE_LAYERS.CIUDAD3D),
                    'text-field': ['get', 'name'],
                    'text-font': ['Noto Sans Regular'],
                    // El rótulo va SOBRE la línea y se repite cada tanto:
                    // en una retícula como la de los pueblos yucatecos, una
                    // sola etiqueta por calle deja media cuadrícula sin
                    // identificar.
                    'symbol-placement': 'line',
                    'symbol-spacing': 250,
                    'text-size': ['interpolate', ['linear'], ['zoom'], 13, 9, 17, 12],
                    'text-rotation-alignment': 'map',
                    'text-pitch-alignment': 'viewport',
                    'text-max-angle': 35,
                },
                paint: {
                    'text-color': colors.ciudadRotulo,
                    // Halo del color del FONDO (no de la calle): el texto va
                    // encima de la propia vía, y con el halo del color de la
                    // calle se perdía justo donde más falta hace.
                    'text-halo-color': colors.ciudadFondo,
                    'text-halo-width': 1.4,
                },
            },
            // Encima del tinte de dosel (para que se lea con claridad) pero
            // debajo de las etiquetas (nombres de pueblo/carretera siguen
            // legibles siempre). Plana en 2D a propósito — no toca `terrain`
            // ni hillshade en absoluto (ver utils/rasterCapaColor.js):
            // transparente fuera de Yucatán, con la opacidad del slider de
            // Preferencias.
            {
                id: 'raster-capa-color',
                type: 'raster',
                source: 'raster-capa-color',
                // Se PINTA solo con una capa elegida (`pinta`); con varias,
                // sirven para las banderitas (utils/rasterCapaEstilo.js).
                layout: { visibility: rasterCapa.pinta ? 'visible' : 'none' },
                paint: { 'raster-opacity': rasterCapa.opacidad },
            },
            // Desde z10: más lejos los nombres los ponen `capasRotulosEstado`
            // (los de Esri eran pocos y salían duplicados con los nuestros).
            { id: 'etiquetas', type: 'raster', source: 'etiquetas', minzoom: ZOOM_RELEVO_ROTULOS, layout: { visibility: vis(BASE_LAYERS.SATELITE) } },
            // Edificios y rótulos de 'ciudad3d': AL FINAL del array a
            // propósito — por encima de hillshade/dosel/raster-capa-color,
            // igual que CapaArboles3D queda por encima de todo al añadirse
            // tras 'load' (más abajo). Son volúmenes/objetos reales sobre el
            // suelo, no un tinte: tienen que pintarse último.
            // Altura del edificio, una expresión por fuente (los nombres de
            // campo NO coinciden entre las dos — ver FUENTE_EDIFICIOS):
            //   · overture:    height (m) → si falta, estima por num_floors
            //                  (~3.2m/piso) → si tampoco, 4m (una vivienda
            //                  de un piso, lo típico en zona rural).
            //   · openfreemap: render_height (m), con su propio 5m de
            //                  respaldo si el campo falta del todo.
            // Da la variación real pedida, nunca una altura pareja inventada
            // salvo como último recurso sin ningún dato.
            // ── La HUELLA plana, debajo del volumen ─────────────────────
            //
            // Mirando en picado el edificio se aplasta hasta altura cero, y
            // una extrusión de altura cero no dibuja NADA: el sitio quedaba
            // vacío y la transición no se veía por ningún lado. Reportado
            // tal cual: "si lo hace, es tan rápido que no se ve".
            //
            // Esta capa es el nivel de detalle bajo: la planta del edificio
            // pintada en el suelo, del mismo tono. Es lo que se ve desde
            // arriba —que es exactamente lo que se ve de un edificio real
            // desde un avión— y de ella BROTA el volumen al inclinar, en vez
            // de aparecer de la nada.
            //
            // Debajo de la extrusión en el orden de capas: cuando el
            // edificio está levantado, su propio cuerpo la tapa y no se
            // nota; cuando está aplastado, es lo único que queda.
            {
                id: 'ciudad3d-edificios-huella',
                type: 'fill',
                source: FUENTE_EDIFICIOS === 'overture' ? 'ciudad3d-edificios-overture' : 'ciudad3d',
                'source-layer': FUENTE_EDIFICIOS === 'overture' ? 'edificios' : 'building',
                minzoom: FUENTE_EDIFICIOS === 'overture' ? 12 : 13,
                paint: {
                    // El tono BAJO de la misma rampa: es la planta, no una
                    // torre. Usar la rampa entera aquí pintaría de taupe
                    // oscuro la huella de un rascacielos, que en plano se
                    // leería como una mancha sin motivo.
                    'fill-color': colors.ciudadEdificioBajo,
                    'fill-opacity': 0.85,
                },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D) },
            },
            {
                id: 'ciudad3d-edificios',
                type: 'fill-extrusion',
                source: FUENTE_EDIFICIOS === 'overture' ? 'ciudad3d-edificios-overture' : 'ciudad3d',
                'source-layer': FUENTE_EDIFICIOS === 'overture' ? 'edificios' : 'building',
                // Volumen desde z 16 (pedido: "que solo se dibujen los que
                // se ven"); antes, desde 13, se extruían pueblos enteros. Por
                // debajo queda la huella plana. El worker arma la capa con el
                // zoom DE LA TESELA: con la cámara inclinada, las teselas
                // lejanas (de menor zoom) ni siquiera llevan volumen, y las
                // que caen fuera de la vista MapLibre no las dibuja.
                //
                // Sin animación por tanda al aparecer: se probó con
                // `feature-state` y costaba 50-150 ms por paso con ~10 000
                // edificios (MapLibre rehace la pintura de cada uno). Lo que
                // queda es que brotan al acercarse, de 16 a 16.5.
                minzoom: ZOOM_VOLUMEN,
                paint: {
                    'fill-extrusion-height': FUENTE_EDIFICIOS === 'overture'
                        ? ['interpolate', ['linear'], ['zoom'],
                            ZOOM_VOLUMEN, 0,
                            ZOOM_VOLUMEN + 0.5, ['coalesce', ['get', 'height'], ['*', ['coalesce', ['get', 'num_floors'], 1], 3.2], 4]]
                        : ['interpolate', ['linear'], ['zoom'],
                            13, 0,
                            14, ['coalesce', ['get', 'render_height'], 5]],
                    'fill-extrusion-base': FUENTE_EDIFICIOS === 'overture'
                        ? ['coalesce', ['get', 'min_height'], 0]
                        : ['coalesce', ['get', 'render_min_height'], 0],
                    // Rampa secuencial de UN tono (§ dataviz): piedra clara
                    // baja → taupe oscuro alta. La altura es la única
                    // variable que codifica color aquí, nunca la categoría.
                    'fill-extrusion-color': [
                        'interpolate', ['linear'],
                        FUENTE_EDIFICIOS === 'overture'
                            ? ['coalesce', ['get', 'height'], ['*', ['coalesce', ['get', 'num_floors'], 1], 3.2], 4]
                            : ['coalesce', ['get', 'render_height'], 5],
                        0, colors.ciudadEdificioBajo,
                        40, colors.ciudadEdificioAlto,
                    ],
                    // Sólidos: con 0.92 se veía a través de ellos y se leían
                    // "algo translúcidos" (reportado). La transparencia solo
                    // al pintar mecates encima (`edificiosTenues`, abajo).
                    'fill-extrusion-opacity': 1,
                },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D) },
            },
            {
                id: 'ciudad3d-rotulos',
                type: 'symbol',
                source: 'ciudad3d-rotulos-fuente',
                'source-layer': 'rotulos',
                // `place`, no `class`: este PMTiles propio trae la etiqueta
                // OSM cruda (osm_calles.py), no la reclasificación de
                // OpenMapTiles — mismo vocabulario (city/town/village), solo
                // cambia el nombre de la propiedad.
                filter: ['in', ['get', 'place'], ['literal', ['city', 'town', 'village']]],
                layout: {
                    visibility: vis(BASE_LAYERS.CIUDAD3D),
                    'text-field': ['get', 'name'],
                    'text-font': ['Noto Sans Regular'],
                    'text-size': ['interpolate', ['linear'], ['zoom'], 8, 11, 14, 15],
                },
                paint: {
                    'text-color': colors.ciudadRotulo,
                    'text-halo-color': colors.ciudadCalle,
                    'text-halo-width': 1.2,
                },
            },
            // ── Puntos de interés: tiendas, negocios, servicios ─────────────
            //
            // Pedido explícito: al agricultor le sirve ubicarse por
            // referencias del pueblo —"cerca de la tienda", "junto a la
            // iglesia"— no solo por coordenadas. `ciudad3d-rotulos` de arriba
            // ya rotula pueblos/ciudades; esto rotula lo de ADENTRO de un
            // pueblo. Misma fuente vectorial ('ciudad3d', capa 'poi' del
            // esquema OpenMapTiles que ya trae OpenFreeMap) — no hace falta
            // ninguna fuente ni pipeline nuevo, es prender otra capa de la
            // que ya se descarga.
            //
            // Filtro por CLASE, no por toda la capa 'poi' sin filtrar: esa
            // capa también trae bancas, botes de basura, bocas de riego...
            // ruido que no ayuda a ubicarse. Se listan las clases del propio
            // esquema OpenMapTiles que sí son una referencia real del pueblo.
            //
            // Reportado con capturas reales: a media ciudad esto se llenaba
            // de insignias amontonadas encima unas de otras ("creo que
            // chocan demasiado"). Antes eran DOS capas — un 'circle' de
            // fondo y un 'symbol' con el glifo encima, con
            // `icon-allow-overlap: true` puesto a propósito para que el
            // glifo "nunca cediera su lugar" — y ESE fue el error: un
            // 'circle' de MapLibre NUNCA participa en el sistema de
            // colisión (se dibuja siempre, por diseño de la librería) y con
            // `allow-overlap` el símbolo tampoco, así que con cientos de POI
            // por ciudad no había NADA deteniendo el amontonamiento.
            //
            // Lo que describiste (Google/Apple Maps: pocos de lejos, más al
            // acercarte, sin pisarse) es EXACTAMENTE el sistema de colisión
            // que MapLibre ya trae integrado — allow-overlap:false (el
            // valor por defecto, ver abajo) — solo había que dejarlo
            // prender en vez de apagarlo a mano. Por eso
            // ahora es UNA sola capa 'symbol' con círculo+glifo horneados en
            // una sola imagen (utils/poiIconos.js): la insignia entera es
            // una unidad para la colisión, se muestra completa o no se
            // muestra, nunca el círculo huérfano sin su ícono.
            {
                id: 'ciudad3d-poi-iconos',
                type: 'symbol',
                source: 'ciudad3d-poi-fuente',
                'source-layer': 'poi',
                // 12.5 y no 14: a z14 ya estás casi encima de una manzana,
                // así que el mapa llegaba sin una sola referencia de
                // negocio hasta que te acercabas muchísimo (reportado
                // desde el teléfono). La colisión de símbolos que ya trae
                // esta capa (sin icon-allow-overlap) evita que a zoom bajo
                // se amontonen: MapLibre esconde las que chocarían.
                minzoom: ZOOM_MIN_NEGOCIOS,
                filter: ['in', ['get', 'class'], ['literal', CLASES_POI]],
                layout: {
                    visibility: vis(BASE_LAYERS.CIUDAD3D),
                    'icon-image': ICONO_POI_EXPR,
                    // La insignia (círculo+glifo) se rasteriza completa a
                    // 128×128px (LADO_ICONO_PX en utils/poiIconos.js);
                    // 0.17-0.26 la deja de 22-33px reales en pantalla —
                    // subido de 14-22px: reportado "los íconos son muy
                    // pequeños", y a ese tamaño el aro del borde
                    // (poiIconos.js) también se perdía por completo.
                    'icon-size': ['interpolate', ['linear'], ['zoom'], 14, 0.17, 18, 0.26],
                    // SIN 'icon-allow-overlap'/'icon-ignore-placement' — el
                    // valor por defecto (false) es justo el que arregla
                    // esto: MapLibre esconde las insignias que chocarían
                    // entre sí, mostrando de vuelta las que ya no chocan al
                    // acercarte (zoom) o alejar la cámara — el mismo
                    // comportamiento de Google/Apple Maps que se pidió.
                    //
                    // SIN 'symbol-sort-key' — se probó con ['get','rank']
                    // (y luego con un `coalesce` de respaldo) para que la
                    // insignia más importante gane cuando dos chocan, pero
                    // reportado en vivo: CERO insignias visibles después de
                    // eso, no solo "pocas por colisión" — señal de que el
                    // tipo real de 'rank' en el esquema (nunca confirmado
                    // contra el tile real, la red no dio para probarlo) no
                    // es el que se asumió, y una `symbol-sort-key` con tipo
                    // incompatible puede tumbar la capa ENTERA en vez de
                    // solo fallar esa propiedad. La colisión en sí NO
                    // depende de esto — solo decidía CUÁL insignia gana el
                    // empate, no si colisionan — así que se quita entero:
                    // sin orden explícito, MapLibre cae a su propio criterio
                    // (orden del tile), sin este riesgo.
                },
            },
            {
                id: 'ciudad3d-poi-rotulos',
                type: 'symbol',
                source: 'ciudad3d-poi-fuente',
                'source-layer': 'poi',
                // Un zoom más que los puntos: con las dos cosas a la vez desde
                // 14, el pueblo se llenaba de texto encimado apenas se
                // entraba a esa distancia. Los puntos solos ya orientan;
                // el nombre se gana acercándose un poco más.
                minzoom: 15.5,
                filter: ['in', ['get', 'class'], ['literal', CLASES_POI]],
                layout: {
                    visibility: vis(BASE_LAYERS.CIUDAD3D),
                    'text-field': ['get', 'name'],
                    'text-font': ['Noto Sans Regular'],
                    'text-size': 11,
                    'text-offset': [0, 0.9],
                    'text-anchor': 'top',
                    // No compite por espacio con los rótulos de calle/pueblo:
                    // sin esto un nombre largo de negocio tapaba el nombre
                    // de la calle debajo.
                    'text-optional': true,
                },
                paint: {
                    'text-color': colors.ciudadPoi,
                    'text-halo-color': colors.ciudadCalle,
                    'text-halo-width': 1.2,
                },
            },
            // Zonas arqueológicas, ruinas y monumentos — ver
            // backend/scripts/osm_calles.py::CAPAS['historicos'] y la nota
            // junto a GRUPOS_HISTORICOS en utils/poiIconos.js.
            //
            // `minzoom` más bajo que los negocios (9, no 12.5): son 209 en
            // toda la península —no cientos por pueblo— así que no hay
            // amontonamiento que evitar, y al contrario, es justo el tipo de
            // referencia que interesa ver de LEJOS antes de acercarse (una
            // zona arqueológica orienta a escala regional, un abarrote no).
            //
            // ── Volumen real, no solo insignia ──────────────────────────
            //
            // Pedido explícito: "infraestructura 3D... que la ciudad se
            // vea más viva, no solo edificones". El dato YA es polígono
            // (backend/scripts/osm_calles.py::normalizar_historicos_a_
            // poligono — un octágono pequeño alrededor del punto, radio y
            // altura por clase, OSM no trae ninguna de las dos), así que se
            // extruye igual que 'ciudad3d-edificios': un pedazo de volumen
            // de verdad en la escena, no un pin plano flotando encima.
            // La huella, plana, DEBAJO del volumen — mismo par de capas que
            // ya usan los edificios ('ciudad3d-edificios-huella' +
            // 'ciudad3d-edificios') y por el mismo motivo: sin ella, un
            // volumen aislado se ve flotando sobre el suelo en vez de
            // apoyado en él. Reportado con capturas: "no están correctamente
            // integrados, sigue saliendo como este cilindro".
            {
                id: 'ciudad3d-historicos-huella',
                type: 'fill',
                source: 'ciudad3d-historicos-fuente',
                'source-layer': 'historicos',
                minzoom: 12,
                filter: ['in', ['get', 'class'], ['literal', CLASES_HISTORICOS_CON_VOLUMEN]],
                paint: { 'fill-color': colors.ciudadEdificioBajo, 'fill-opacity': 0.85 },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D) },
            },
            {
                id: 'ciudad3d-historicos-volumen',
                type: 'fill-extrusion',
                source: 'ciudad3d-historicos-fuente',
                'source-layer': 'historicos',
                minzoom: 12,
                filter: ['in', ['get', 'class'], ['literal', CLASES_HISTORICOS_CON_VOLUMEN]],
                paint: {
                    'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'],
                        12, 0,
                        13, ['match', ['get', 'class'],
                            'archaeological_site', 3, 'ruins', 3,
                            'castle', 9,
                            3]],
                    // El mismo tono de piedra que un edificio bajo
                    // ('ciudad3d-edificios', el extremo claro de su rampa) —
                    // no el teal/acero de la insignia. El color de
                    // IDENTIFICACIÓN va en el ícono y el rótulo (ver más
                    // abajo); el volumen tiene que leerse como parte del
                    // mismo material de la ciudad, no como un objeto ajeno
                    // de un color que no existe en ningún otro lado del
                    // mapa — que es justo lo reportado ("no está integrado").
                    'fill-extrusion-color': colors.ciudadEdificioBajo,
                    // Sólidos: con 0.92 se veía a través de ellos y se leían
                    // "algo translúcidos" (reportado). La transparencia solo
                    // al pintar mecates encima (`edificiosTenues`, abajo).
                    'fill-extrusion-opacity': 1,
                },
                layout: { visibility: vis(BASE_LAYERS.CIUDAD3D) },
            },
            {
                id: 'ciudad3d-historicos-iconos',
                type: 'symbol',
                source: 'ciudad3d-historicos-fuente',
                'source-layer': 'historicos',
                minzoom: 9,
                filter: ['in', ['get', 'class'], ['literal', CLASES_HISTORICOS]],
                layout: {
                    visibility: vis(BASE_LAYERS.CIUDAD3D),
                    'icon-image': ICONO_HISTORICO_EXPR,
                    'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.14, 14, 0.24],
                    // Mismo criterio que 'ciudad3d-poi-iconos': SIN
                    // allow-overlap, para que el sistema de colisión de
                    // MapLibre (no un `circle` aparte, ver la nota grande de
                    // utils/poiIconos.js) decida solo qué insignia mostrar.
                },
            },
            {
                id: 'ciudad3d-historicos-rotulos',
                type: 'symbol',
                source: 'ciudad3d-historicos-fuente',
                'source-layer': 'historicos',
                minzoom: 10,
                filter: ['in', ['get', 'class'], ['literal', CLASES_HISTORICOS]],
                layout: {
                    visibility: vis(BASE_LAYERS.CIUDAD3D),
                    'text-field': ['get', 'name'],
                    'text-font': ['Noto Sans Regular'],
                    'text-size': 11,
                    'text-offset': [0, 0.9],
                    'text-anchor': 'top',
                    'text-optional': true,
                },
                paint: {
                    'text-color': colors.ciudadHistorico,
                    'text-halo-color': colors.ciudadCalle,
                    'text-halo-width': 1.2,
                },
            },
            // Infraestructura vertical: torres de agua, silos, tanques,
            // antenas — ver backend/scripts/infraestructura_overture.py.
            //
            // Igual de disperso que 'ciudad3d-historicos' (413 en toda la
            // península, no cientos por pueblo), mismo `minzoom` bajo. Solo
            // 22 de los 413 traen `name` en el dato de Overture (sobre todo
            // antenas de telefonía) — el rótulo se pone igual, con
            // 'text-optional' y el propio dato vacío simplemente no dibuja
            // nada para el resto, no hace falta un filtro aparte.
            //
            // Sin volumen extruido: una antena, un tanque o un silo NO son
            // una caja sólida — el dato de Overture es solo su huella (o un
            // octágono) + una altura, y extruir eso da un pilar gris que no
            // se parece a la estructura real. Reportado: "la antena 3d... no
            // son los modelos exactos, se ve muy maqueta". Queda el ícono
            // 3D + rótulo, que sí ubica QUÉ hay y DÓNDE sin fingir un modelo.
            {
                id: 'ciudad3d-infraestructura-iconos',
                type: 'symbol',
                source: 'ciudad3d-infraestructura-fuente',
                'source-layer': 'infraestructura',
                minzoom: 9,
                filter: ['in', ['get', 'class'], ['literal', CLASES_INFRAESTRUCTURA]],
                layout: {
                    visibility: vis(BASE_LAYERS.CIUDAD3D),
                    'icon-image': ICONO_INFRAESTRUCTURA_EXPR,
                    'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.14, 14, 0.24],
                },
            },
            {
                id: 'ciudad3d-infraestructura-rotulos',
                type: 'symbol',
                source: 'ciudad3d-infraestructura-fuente',
                'source-layer': 'infraestructura',
                minzoom: 12,
                filter: ['all',
                    ['in', ['get', 'class'], ['literal', CLASES_INFRAESTRUCTURA]],
                    ['has', 'name'],
                ],
                layout: {
                    visibility: vis(BASE_LAYERS.CIUDAD3D),
                    'text-field': ['get', 'name'],
                    'text-font': ['Noto Sans Regular'],
                    'text-size': 11,
                    'text-offset': [0, 0.9],
                    'text-anchor': 'top',
                    'text-optional': true,
                },
                paint: {
                    'text-color': colors.ciudadInfraestructura,
                    'text-halo-color': colors.ciudadCalle,
                    'text-halo-width': 1.2,
                },
            },
            // Negocios de DENUE/INEGI — mismas insignias que arriba (la
            // `categoria` que ya trae cada feature, de backend/app/gis/denue.py,
            // es directamente uno de los 6 grupos de utils/poiIconos.js, así
            // que 'poi-' + categoria da el mismo id de ícono que ya está
            // registrado). Capas APARTE de las de OSM (no una sola capa con
            // dos fuentes — MapLibre no lo permite), pero comparten el
            // MISMO sistema de colisión: al estar ambos pares de capas
            // activos en la misma vista, MapLibre las coloca juntas, así
            // que un negocio de DENUE puede tapar a uno de OSM si están
            // pegados (y viceversa) — es lo correcto, evita duplicar el
            // mismo lugar dos veces si por casualidad está en ambas fuentes.
            {
                id: 'denue-poi-iconos',
                type: 'symbol',
                source: 'denue-poi',
                'source-layer': 'negocios',
                // MISMO umbral con el que se PIDEN los negocios. Estaba en 14
                // mientras la petición ya se hacía desde 12.5: entre esos dos
                // zooms la app descargaba los negocios y no los dibujaba —
                // trabajo tirado y, sobre todo, un tramo donde parecía que
                // "no cargan". Una sola constante para pedir y para pintar.
                minzoom: ZOOM_MIN_NEGOCIOS,
                layout: {
                    // SIEMPRE visible, en las tres bases — a diferencia de
                    // las capas de OSM (`ciudad3d-*`, `aplicarPoiOsm`), esta
                    // NO está atada a la base Ciudad 3D: su propio PMTiles
                    // (31_negocios.pmtiles, del registro real de DENUE/INEGI)
                    // se ve igual sobre satélite o topográfico. Reportado tal cual: "la
                    // capa de negocios [...] ahora solo Ciudad 3D tiene para
                    // ver los negocios y referencias" — era una limitación
                    // de estilo, no de datos.
                    visibility: 'visible',
                    'icon-image': ICONO_DENUE_EXPR,
                    'icon-size': ['interpolate', ['linear'], ['zoom'], 14, 0.17, 18, 0.26],
                    // SIN 'symbol-sort-key'. Se probó uno por categoría
                    // (salud > servicios > … > tienda) para que al colisionar
                    // ganara siempre el mismo ícono y dejaran de "bailar".
                    // Resultado reportado en vivo: los rótulos de texto
                    // seguían saliendo pero las insignias DESAPARECIERON.
                    //
                    // Es exactamente el mismo desenlace que ya documenta la
                    // capa de POI de OSM más arriba con ['get','rank']: una
                    // `symbol-sort-key` que MapLibre no digiere no falla
                    // "solo esa propiedad", tumba el dibujado de la capa. Que
                    // la expresión se vea válida —un `match` con valor por
                    // defecto, que siempre resuelve a número— no bastó, así
                    // que se quita y punto: no vale perder los íconos por
                    // ordenar mejor un empate.
                    //
                    // El problema real que se quería atacar (a lo lejos se
                    // ven pocos negocios de los miles que hay) NO se
                    // resuelve por aquí: es colisión de símbolos, y la
                    // salida sería agrupar en racimos (`cluster` en la
                    // fuente GeoJSON), que es otra tarea.
                },
            },
            {
                id: 'denue-poi-rotulos',
                type: 'symbol',
                source: 'denue-poi',
                'source-layer': 'negocios',
                // Los NOMBRES sí siguen pidiendo más acercamiento que los
                // íconos: a 12.5 serían miles de textos encimados.
                //
                // Desde z16 y no 15.5: MapLibre maqueta TODOS los rótulos de
                // una tesela aunque luego solo coloque los que no chocan, con
                // un tope de 65 535 glifos por tesela. Medido en los datos:
                // la tesela más densa del centro de Mérida trae ~154 000 a
                // z14 y ~113 000 a z15 ("Too many glyphs being rendered in a
                // tile" en el log, y nombres que faltaban); a z16, ~54 000
                // (scripts/denue_pmtiles.py genera ya hasta z16).
                minzoom: 16,
                layout: {
                    // Ver el comentario de 'denue-poi-iconos': siempre
                    // visible, no atada a la base activa.
                    visibility: 'visible',
                    'text-field': ['get', 'nombre'],
                    'text-font': ['Noto Sans Regular'],
                    'text-size': 11,
                    'text-offset': [0, 0.9],
                    'text-anchor': 'top',
                    'text-optional': true,
                },
                paint: {
                    // El nombre, del color de la familia de su insignia.
                    'text-color': colorFamiliaDenue(colors),
                    'text-halo-color': colors.ciudadCalle,
                    'text-halo-width': 1.2,
                },
            },
            // ── Límites municipales ──────────────────────────────────────
            //
            // SIEMPRE visibles (sin `vis(BASE_LAYERS...)`): a diferencia de
            // calles/edificios/rótulos de 'ciudad3d', que son parte de ESA
            // base, un límite administrativo orienta igual sobre la foto de
            // satélite, sobre topográfico o sobre Ciudad 3D — es la misma
            // pregunta ("¿de qué municipio es esto?") en cualquier vista.
            //
            // Halo claro debajo y línea de color encima, MISMO recurso que
            // ya usa 'ciudad3d-calles-filo'/'ciudad3d-calles': sin el halo,
            // un trazo violeta se pierde contra la selva oscura de una foto
            // satelital tanto como contra el fondo claro de Ciudad 3D — un
            // solo color no lee bien contra los dos a la vez.
            //
            // Punteada y no sólida: es la convención de cualquier atlas
            // para "esto es una línea administrativa", y así no se confunde
            // con el trazo SÓLIDO azul de una parcela dibujándose
            // (--map-dibujo) ni con las calles.
            {
                id: 'municipios-limite-halo',
                type: 'line',
                source: 'municipios',
                'source-layer': 'municipios',
                minzoom: 5,
                paint: {
                    'line-color': '#ffffff',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.2, 14, 3],
                    'line-opacity': 0.55,
                },
                layout: { visibility: 'visible', 'line-join': 'round' },
            },
            {
                id: 'municipios-limite',
                type: 'line',
                source: 'municipios',
                'source-layer': 'municipios',
                minzoom: 5,
                paint: {
                    'line-color': colors.limiteMunicipal,
                    'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.7, 14, 1.6],
                    'line-dasharray': [3, 2],
                },
                layout: { visibility: 'visible', 'line-join': 'round' },
            },
            // Nombres a zoom de estado, en las tres bases (ver arriba).
            ...capasRotulosEstado(colors, baseLayer),
        ]),
        // SIN `terrain: {...}` aquí a propósito — ese campo del ESTILO es lo
        // que activa el mesh 3D en cuanto MapLibre lo carga. El relieve solo
        // alimenta el sombreado ('terrain-hillshade', arriba).
    };
};

// SVG inline (no dependen de que el custom element <ion-icon> esté registrado,
// a diferencia de usarlo como HTML crudo fuera del árbol de React de Ionic).
const SVG_GLOBE =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>';
const SVG_MAP =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"></polygon><line x1="8" y1="2" x2="8" y2="18"></line><line x1="16" y1="6" x2="16" y2="22"></line></svg>';
const SVG_CIUDAD3D =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"><line x1="2" y1="21" x2="22" y2="21"></line><rect x="4" y="10" width="5" height="11"></rect><rect x="11" y="4" width="6" height="17"></rect><rect x="19" y="13" width="3" height="8"></rect></svg>';
const SVG_LAYERS =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg>';
const SVG_HOJA =
    '<svg viewBox="0 0 512 512" width="18" height="18" fill="none" stroke="currentColor" stroke-width="34" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"><path d="M321.89 171.42C233 114 141 155.22 56 65.22c-19.8-21-8.3 235.5 98.1 332.7 77.79 71 197.9 63.08 238.4-5.92s18.28-163.17-70.61-220.58"></path><path d="M173 253c86 81 175 129 292 147"></path></svg>';
// "Llévame a mis parcelas": una chincheta con su punto. Va en la columna
// DERECHA, con los controles que mueven la vista (ubicación, capa base,
// vegetación): el hub de abajo a la izquierda es SOLO para los créditos, que
// informan y no hacen nada (ver MapView.css, cabecera). Reportado: "abajo a
// la izquierda únicamente va el botón de créditos".
const SVG_PARCELAS =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"><path d="M12 21s-6-5.33-6-10a6 6 0 0 1 12 0c0 4.67-6 10-6 10z"></path><circle cx="12" cy="11" r="2.2"></circle></svg>';
class ParcelasControl {
    constructor(alPulsar) { this._alPulsar = alPulsar; }
    onAdd() {
        this._container = document.createElement('div');
        this._container.className = 'maplibregl-ctrl maplibregl-ctrl-group parcelas-ctrl';
        this._btn = document.createElement('button');
        this._btn.type = 'button';
        this._btn.innerHTML = SVG_PARCELAS;
        this._btn.title = 'Mis parcelas';
        this._btn.setAttribute('aria-label', 'Ir a mis parcelas');
        this._btn.addEventListener('click', (e) => { e.stopPropagation(); this._alPulsar?.(); });
        this._container.appendChild(this._btn);
        return this._container;
    }
    /** Cambiar el manejador sin volver a montar el botón. */
    establecer(alPulsar) { this._alPulsar = alPulsar; }
    onRemove() { this._container?.remove(); }
}

// ── La malla de "aquí no se puede" ──────────────────────────────────────
// Rayas diagonales rojas sobre un velo rojo tenue: la trama de obra/peligro,
// que se lee como PROHIBIDO sin depender solo del color (daltonismo, sol de
// mediodía en el campo). Se dibuja una vez en un canvas y MapLibre la repite.
const MALLA_PROHIBIDA = 'malla-prohibida';
function mallaProhibida(rojo) {
    const lado = 24;
    const lienzo = document.createElement('canvas');
    lienzo.width = lado;
    lienzo.height = lado;
    const g = lienzo.getContext('2d');
    g.fillStyle = rojo;
    g.globalAlpha = 0.28;
    g.fillRect(0, 0, lado, lado);
    g.globalAlpha = 0.95;
    g.strokeStyle = rojo;
    g.lineWidth = 4;
    g.lineCap = 'square';
    // Tres trazos para que la raya siga sin cortes al repetirse la loseta.
    for (const d of [-lado, 0, lado]) {
        g.beginPath();
        g.moveTo(d, lado);
        g.lineTo(d + lado, 0);
        g.stroke();
    }
    const { data } = g.getImageData(0, 0, lado, lado);
    return { width: lado, height: lado, data: new Uint8Array(data.buffer) };
}

// "Reducir movimiento" de la app (AccessibilityContext) o del sistema.
function movimientoReducido() {
    return document.body.classList.contains('ax-reduce-motion')
        || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

// ── Brújula ─────────────────────────────────────────────────────────────────
// El `NavigationControl` de MapLibre tal cual (arrastrar gira e inclina, tocar
// vuelve al norte y a plano); solo cambia el dibujo. El de fábrica era un SVG
// negro y gris sin norte marcado, y visualizaba la inclinación con
// `scale(1/√cos) rotateX(inclinación)`: con la cámara a 70-85° la aguja
// quedaba aplastada en una raya más ancha que la celda (reportado con foto:
// "no indica cómo estamos posicionados").
//
// Aquí: aguja con el NORTE en rojo del tema sobre un disco que es el suelo;
// el disco gira con el rumbo y se inclina con perspectiva, TOPADO a 50°
// (a 85° ya no se leería). Colores por tokens en MapView.css.
const INCLINACION_MAX_BRUJULA = 50;
const SVG_BRUJULA =
    '<svg class="brujula" viewBox="0 0 24 24" aria-hidden="true">'
    + '<circle class="brujula__suelo" cx="12" cy="12" r="10"></circle>'
    + '<path class="brujula__norte" d="M12 2.4 15.8 12H8.2z"></path>'
    + '<path class="brujula__sur" d="M12 21.6 8.2 12h7.6z"></path>'
    + '<circle class="brujula__eje" cx="12" cy="12" r="1.6"></circle>'
    + '</svg>';

class NavegacionControl extends maplibregl.NavigationControl {
    constructor() {
        super({ visualizePitch: true });
        this._compassIcon.innerHTML = SVG_BRUJULA;
        // MapLibre engancha esta función a 'rotate' y 'pitch' en onAdd.
        this._rotateCompassArrow = () => {
            const { bearing, pitch } = this._map.transform;
            const icono = this._compassIcon;
            icono.style.setProperty('--brujula-rumbo', `${-bearing}deg`);
            icono.style.setProperty('--brujula-inclinacion', `${Math.min(pitch, INCLINACION_MAX_BRUJULA)}deg`);
        };
        // Una sola vez, en el constructor: el control se quita y se vuelve a
        // poner al cambiar de esquina (`onAdd` corre otra vez), y enganchado
        // ahí se acumulaban bucles — el zoom sostenido corría 4× (medido).
        this._zoomSostenido(this._zoomInButton, 1);
        this._zoomSostenido(this._zoomOutButton, -1);
    }

    // MANTENER + o − acerca/aleja seguido mientras el dedo (o el botón del
    // ratón) siga abajo, sin tener que tocar una y otra vez (pedido). Un
    // toque corto sigue siendo un paso. Al soltar se detiene, y el clic de
    // soltar no añade otro salto.
    _zoomSostenido(boton, sentido) {
        if (!boton) return;
        const NIVELES_POR_SEGUNDO = 1.6;
        let espera = 0;
        let cuadro = 0;
        let ultimo = 0;
        let sostenido = false;
        let evento = null;
        const parar = () => {
            clearTimeout(espera);
            cancelAnimationFrame(cuadro);
            espera = 0;
            cuadro = 0;
            boton.classList.remove('maplibregl-ctrl--sostenido');
        };
        const avanzar = (ahora) => {
            const map = this._map;
            if (!map?.style) { parar(); return; }
            const dt = ultimo ? (ahora - ultimo) / 1000 : 0;
            ultimo = ahora;
            const z = Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), map.getZoom() + sentido * NIVELES_POR_SEGUNDO * dt));
            // Con `originalEvent`: es una mano moviendo la cámara (los
            // asistentes no la "corrigen" de vuelta).
            map.setZoom(z, { originalEvent: evento });
            cuadro = requestAnimationFrame(avanzar);
        };
        boton.addEventListener('pointerdown', (ev) => {
            if (ev.button > 0) return;
            parar();
            sostenido = false;
            evento = ev;
            espera = setTimeout(() => {
                sostenido = true;
                ultimo = 0;
                boton.classList.add('maplibregl-ctrl--sostenido');
                navigator.vibrate?.(8);
                cuadro = requestAnimationFrame(avanzar);
            }, 350);
        });
        for (const tipo of ['pointerup', 'pointercancel', 'pointerleave']) boton.addEventListener(tipo, parar);
        boton.addEventListener('click', (ev) => {
            if (!sostenido) return;
            sostenido = false;
            ev.stopImmediatePropagation();
            ev.preventDefault();
        }, true);
    }
}

const SVG_FILTRO =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"><path d="M3 5h18l-7 8.5V19l-4 2v-7.5z"></path></svg>';

// El filtro de capas de la parcela ("solo tubería", "solo frijol"): una celda
// más de la columna, igual que "Capas de datos". El menú lo pinta React
// (components/FiltroCapasMenu.jsx) anclado a este botón; aquí solo se avisa
// del toque con el evento, que es lo que `IonPopover` necesita para anclarse.
class FiltroCapasControl {
    constructor(alPulsar) { this._alPulsar = alPulsar; }
    onAdd() {
        this._container = document.createElement('div');
        this._container.className = 'maplibregl-ctrl maplibregl-ctrl-group filtro-capas-ctrl';
        this._btn = document.createElement('button');
        this._btn.type = 'button';
        this._btn.innerHTML = SVG_FILTRO;
        this._btn.title = 'Qué ver de la parcela';
        this._btn.setAttribute('aria-label', 'Filtrar lo que se ve de la parcela');
        this._btn.setAttribute('aria-haspopup', 'true');
        this._btn.addEventListener('click', (e) => { e.stopPropagation(); this._alPulsar?.(e); });
        this._container.appendChild(this._btn);
        this.marcar(false);
        // MapLibre lo inserta en la columna justo al volver de aquí; antes de
        // pintar, entra.
        queueMicrotask(() => this._animar(true));
        return this._container;
    }
    establecer(alPulsar) { this._alPulsar = alPulsar; }
    /**
     * Aparece y se va con la receta de "Marcar parcela" (MapPage.css,
     * `map-modo-entra`): sube 8 px y cuaja con un pelo de sobrepaso. Y su
     * HUECO se abre y se cierra con él (alto y márgenes desde 0): sale solo
     * cerca de una parcela, y sin esto la columna de abajo saltaba de golpe
     * (reportado: "sale de forma muy repentina"). La salida, la misma al
     * revés, más corta (tokens --lq-dur-out/--lq-out).
     */
    _animar(entra) {
        const el = this._container;
        if (!el?.isConnected || !animacionesActivas()) return null;
        const cs = getComputedStyle(el);
        const lleno = { height: `${el.offsetHeight}px`, marginTop: cs.marginTop, marginBottom: cs.marginBottom };
        const vacio = { height: '0px', marginTop: '0px', marginBottom: '0px' };
        const cuadros = [
            { ...vacio, opacity: 0, transform: 'translateY(8px) scale(0.98)' },
            { ...lleno, opacity: 1, transform: 'scale(1.005)', offset: 0.6 },
            { ...lleno, opacity: 1, transform: 'none' },
        ];
        el.style.transformOrigin = 'right center';
        if (!entra) {
            return el.animate([cuadros[2], cuadros[0]], { duration: 300, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
        }
        // Parada en su primer cuadro (oculto) y en marcha dos cuadros
        // después: aparece justo cuando el mapa rehace sus capas (al salir
        // del trazo, al acercarse a una parcela), y el alto se anima en el
        // hilo principal. Arrancada al momento, esos ~150 ms de trabajo se
        // comían la animación entera y el botón saltaba de golpe (medido).
        const anim = el.animate(cuadros, { duration: 500, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)', fill: 'backwards' });
        anim.pause();
        requestAnimationFrame(() => requestAnimationFrame(() => anim.play()));
        return anim;
    }
    /** Color de acento mientras haya algo oculto, como el resto de la columna:
     *  un mapa al que le faltan cosas tiene que decir por qué. */
    marcar(activo) {
        if (!this._btn) return;
        const c = mapColors();
        this._btn.style.color = activo ? c.ctrlActive : c.ctrlInactive;
        this._btn.setAttribute('aria-pressed', String(Boolean(activo)));
    }
    /** Con el filtro abierto, el botón se ve pulsado: dice de dónde salió. */
    abierto(si) {
        this._container?.classList.toggle('filtro-capas-ctrl--abierto', Boolean(si));
        this._btn?.setAttribute('aria-expanded', String(Boolean(si)));
    }
    onRemove() {
        // MapLibre deja al control quitar su propio elemento: se va animado
        // y sin atender toques mientras tanto.
        const el = this._container;
        if (!el) return;
        el.style.pointerEvents = 'none';
        const salida = this._animar(false);
        if (salida) salida.finished.then(() => el.remove(), () => el.remove());
        else el.remove();
    }
}

const SVG_SEARCH =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>';

// Buscador de municipios/pueblos (utils/buscarLugar.js): mismo patrón que
// RasterCapaControl más abajo — el BOTÓN es un IControl real de MapLibre (se
// apila con zoom/terreno/capa base/capas de datos, en la misma columna,
// mismo estilo), y el PANEL lo abre React con un IonModal (components/
// MapaBuscadorModal.jsx), no un <div> a mano — mismo motivo que
// RasterCapaControl: un overlay propio se corta cuando no hay hueco encima,
// el de Ionic no.
class BuscadorControl {
    constructor(alAbrir) {
        this._alAbrir = alAbrir;
    }
    onAdd() {
        this._container = document.createElement('div');
        // `buscador-ctrl`: para poder ocultarlo en modo dibujo (ver
        // ocultarControlesExtra más abajo) sin tocar los demás controles
        // que comparten la misma clase genérica de MapLibre.
        this._container.className = 'maplibregl-ctrl maplibregl-ctrl-group buscador-ctrl';
        this._btn = document.createElement('button');
        this._btn.type = 'button';
        this._btn.title = 'Buscar lugar';
        this._btn.setAttribute('aria-label', 'Buscar lugar');
        this._btn.setAttribute('aria-haspopup', 'true');
        this._btn.innerHTML = SVG_SEARCH;
        this._btn.addEventListener('click', (e) => {
            e.stopPropagation();
            this._alAbrir?.();
        });
        this._container.appendChild(this._btn);
        return this._container;
    }
    onRemove() {
        this._container?.remove();
    }
}

// Control nativo de MapLibre con tres botones (satélite / topográfico /
// ciudad 3D). Al ser un IControl real, se apila con los demás controles
// (zoom, terreno) y hereda su mismo estilo blanco redondeado, en la misma
// esquina.
class BaseLayerControl {
    constructor(getBase, onSelect) {
        this._getBase = getBase;
        this._onSelect = onSelect;
    }
    onAdd() {
        this._container = document.createElement('div');
        // `base-layer-ctrl`: mismo motivo que `buscador-ctrl` en
        // BuscadorControl — poder ocultarlo en modo dibujo sin afectar a los
        // demás controles.
        this._container.className = 'maplibregl-ctrl maplibregl-ctrl-group base-layer-ctrl';
        this._satBtn = this._makeButton(SVG_GLOBE, 'Ver satélite', BASE_LAYERS.SATELITE);
        this._topoBtn = this._makeButton(SVG_MAP, 'Ver topográfico', BASE_LAYERS.TOPO);
        this._ciudadBtn = this._makeButton(SVG_CIUDAD3D, 'Ver ciudad 3D', BASE_LAYERS.CIUDAD3D);
        this._container.appendChild(this._satBtn);
        this._container.appendChild(this._topoBtn);
        this._container.appendChild(this._ciudadBtn);
        // Si Ciudad 3D ya estaba caída ANTES de que este control se montara
        // (se volvió a entrar al mapa tras un fallo reciente, sin recargar
        // la pestaña), se refleja de entrada — no solo ante un fallo nuevo.
        this._actualizarDisponibilidad();
        this._unsubCaida = onCapaCaida(() => this._actualizarDisponibilidad());
        this.update();
        return this._container;
    }
    _makeButton(svg, title, value) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.title = title;
        btn.setAttribute('aria-label', title);
        btn.innerHTML = svg;
        btn.addEventListener('click', () => {
            // No solo un estilo apagado: si Ciudad 3D no tiene datos, el
            // clic no hace nada — ni forzando el atributo `disabled` a mano
            // desde las herramientas de desarrollador, porque la
            // comprobación real vive aquí, no en el HTML. Reportado: "que
            // no se pueda forzar mediante herramientas dev".
            if (value === BASE_LAYERS.CIUDAD3D && ciudad3DEstaCaida()) return;
            this._onSelect(value);
        });
        return btn;
    }
    _actualizarDisponibilidad() {
        const caida = ciudad3DEstaCaida();
        this._ciudadBtn.disabled = caida;
        this._ciudadBtn.setAttribute('aria-disabled', String(caida));
        this._ciudadBtn.title = caida
            ? 'Ver ciudad 3D (no disponible: el servidor no tiene estos datos ahora mismo)'
            : 'Ver ciudad 3D';
        this._ciudadBtn.classList.toggle('base-layer-btn--caido', caida);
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
        setActive(this._ciudadBtn, active === BASE_LAYERS.CIUDAD3D);
    }
    onRemove() {
        this._unsubCaida?.();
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
 * Encender y apagar la VEGETACIÓN, en todos los mapas.
 *
 * Era un `IonFab` de MapPage, así que solo existía en el mapa grande: las
 * miniaturas y el mapa del detalle heredaban el estado pero no tenían con
 * qué cambiarlo. Como control de MapLibre viaja con el mapa, y aparece
 * donde aparezca el mapa.
 *
 * Lee y escribe la preferencia COMPARTIDA (`utils/preferenciasMapa.js`), no
 * un estado propio: cambiarlo aquí lo cambia en todas partes, que es lo que
 * se pidió.
 *
 * En satélite se deshabilita con su motivo (`motivoDoselApagado`) en vez de
 * esconderse: un botón que desaparece se lee como un fallo. Y el color
 * activo sale de la INTENCIÓN del usuario, no de lo que se dibuja — en
 * satélite la preferencia sigue puesta y va a reaparecer al cambiar de capa.
 */
class DoselControl {
    onAdd() {
        this._container = document.createElement('div');
        // `dosel-ctrl`: su lugar fijo en la columna (MapView.css, `order`).
        this._container.className = 'maplibregl-ctrl maplibregl-ctrl-group dosel-ctrl';
        this._btn = document.createElement('button');
        this._btn.type = 'button';
        this._btn.innerHTML = SVG_HOJA;
        this._btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const p = preferenciasMapa();
            if (motivoDoselApagado(p)) return;
            guardarPreferenciaMapa({ dosel: !p.dosel });
        });
        this._container.appendChild(this._btn);
        this._unsub = onCambioPreferenciasMapa((p) => this._render(p));
        return this._container;
    }
    _render(prefs) {
        const c = mapColors();
        const motivo = motivoDoselApagado(prefs);
        const texto = motivo
            ?? (prefs.dosel ? 'Ocultar vegetación' : 'Mostrar vegetación');
        this._btn.title = texto;
        this._btn.setAttribute('aria-label', texto);
        this._btn.disabled = Boolean(motivo);
        this._btn.setAttribute('aria-pressed', String(Boolean(prefs.dosel)));
        this._btn.style.color = (prefs.dosel && !motivo) ? c.ctrlActive : c.ctrlInactive;
        this._btn.style.opacity = motivo ? '0.45' : '';
    }
    onRemove() {
        this._unsub?.();
        this._container?.remove();
    }
}

/**
 * Ejecuta `fn` en cuanto el estilo del mapa se puede MANIPULAR.
 *
 * NO usa `map.isStyleLoaded()`, y es importante: ese método devuelve `true`
 * solo cuando TODAS las fuentes han terminado de cargar, y en este mapa —con
 * los protocolos propios de dosel, relieve híbrido y rasters GIS— se queda en
 * `false` de forma indefinida. Medido: `false` tras 19 s con el mapa en reposo.
 *
 * Como todos los cambios de capa estaban escritos así:
 *
 *     if (map.isStyleLoaded()) swap(); else map.once('idle', swap);
 *
 * ...la rama `idle` no llegaba nunca y el cambio se perdía en silencio. Ese es
 * el motivo real de que cambiar de variable GIS o de paleta de dosel "no
 * hiciera nada" o "tardara muchísimo": no tardaba, no ocurría.
 *
 * La condición correcta es más débil y suficiente: que el estilo esté MONTADO,
 * o sea que sus capas ya existan. Con eso `addSource`/`addLayer`/`removeLayer`
 * funcionan, esperar a que además no quede ni un tile en vuelo no aporta nada.
 * Se sondea con una capa que el estilo siempre trae (`satelite`).
 */
// Cómo se llama cada pieza para quien la mira. `tipo` es la clave interna
// del trazado; esto es lo que se lee en el mapa.
const NOMBRE_PIEZA = {
    // "Tu pozo y tu bomba", no solo "Bomba": el punto marcado es EL POZO, y
    // la bomba va ahí —dentro si es sumergible, al lado si es de superficie.
    // Nombrar solo la bomba dejaba la duda de si el pozo estaba en otro
    // sitio, que es de donde salen los metros de tubería que se cobran.
    bomba: 'Tu pozo y tu bomba',
    controlador: 'Controlador',
    panel: 'Panel solar',
    estructura: 'Estructura',
    cinta: 'Gotero',
    gotero: 'Gotero',
    aspersor: 'Aspersor',
    cable_cc: 'Cable de los paneles al controlador',
    cable_bomba: 'Cable del controlador a la bomba',
    tuberia: 'Tubería: del pozo a la orilla',
    manguera_red: 'Manguera entre los mecates',
    zona_equipo: 'Zona del equipo',
};

// Rasgos que son RÓTULOS, no piezas. Van en el mismo GeoJSON que la bomba y
// los paneles porque comparten fuente, pero no son cosas que se compren ni
// se instalen: son el metraje escrito sobre la zanja y el nombre del cultivo
// sobre su mancha.
//
// Sin esta lista se colaban en la fila de chips del resumen, y encima con su
// clave interna cruda: "tuberia_total", "tuberia_ramal x4", "cultivo x2".
// Reportado con captura. Nombrarlos no arreglaba nada — el problema no es
// cómo se llaman, es que no pintan nada en una lista de equipo.
const RASGOS_ROTULO = new Set(['tuberia_total', 'tuberia_ramal', 'cultivo']);

// Qué pieza gana cuando el cursor cae sobre varias a la vez (ver `piezaBajo`):
// la más grande primero. Lo que no está aquí (tubería, cables, cintas) va al
// final.
// El dibujo y el tono del globo de cada pieza: agua (bomba, tubería,
// emisores) en el primario; energía (paneles, controlador, cables) en el
// tinte de advertencia, el mismo reparto que la leyenda del riego.
const ICONO_PIEZA = {
    bomba: waterOutline, tuberia: gitCommitOutline, manguera_red: gitCommitOutline, aspersor: rainyOutline,
    cinta: waterOutline, gotero: waterOutline,
    panel: sunnyOutline, estructura: gridOutline, controlador: hardwareChipOutline,
    cable_cc: flashOutline, cable_bomba: flashOutline, zona_equipo: cubeOutline,
};
const PIEZA_DE_ENERGIA = new Set(['panel', 'estructura', 'controlador', 'cable_cc', 'cable_bomba']);

const PRIORIDAD_PIEZA = {
    bomba: 0, controlador: 0, estructura: 0, panel: 0,
    aspersor: 1,
    gotero: 2,
};

// ── Los iconos del riego, cuando un árbol se les pone delante ────────────
//
// Reportado dos veces: "hay problemas de perspectiva por las capas; ciertos
// objetos, por estar detrás, no tapan árboles, o los árboles no los tapan
// según el contexto". La primera vez se movieron las TUBERÍAS a una capa de
// Three.js que sí se prueba contra la profundidad (utils/riegoCapa3d.js).
// Los ICONOS —la bomba, el controlador, los aspersores— no se podían mover
// ahí: son sprites animados de MapLibre, con su colisión y sus toques.
//
// Y MapLibre dibuja las capas `symbol` con la prueba de profundidad
// DESACTIVADA, así que un aspersor de la fila del fondo se pinta entero
// encima del árbol que tiene delante, mire la cámara desde donde mire
// (comprobado con capturas del arnés a cámara rasante). Lo que sí se puede
// es decirle QUÉ rasgo está tapado y que lo atenúe: el cálculo lo hace
// `capaArboles.tapados()` (utils/oclusionArboles.js) y esto lo pinta.
//
// 0.38, el mismo valor que la pasada de rayos X de las tuberías: lo tapado
// se ve, atenuado, sin mentir sobre qué está delante.
const OPACIDAD_SI_TAPADO = [
    'case', ['boolean', ['feature-state', 'tapado'], false], 0.38, 1,
];
/** Cada cuánto se rehace el cálculo mientras la cámara se mueve. */
const MS_OCLUSION = 120;

// ── Con relieve, las piezas las dibuja el 3D; el sprite plano se apaga ──
//
// Bomba, controlador, estructura, aspersores y goteros los dibuja `riego-3d`
// como geometría en metros (utils/equipoModelos3d.js), con un MÍNIMO en
// píxeles para que a cualquier zoom se vean — así que el sprite plano no
// hace falta a ninguna escala, y se apaga del todo.
//
// Hubo antes un RELEVO por zoom (sprite hasta z20, modelo desde z21). Se
// quitó porque el sprite es lo que "no se ajusta al zoom de forma continua
// sino que espera a que termine": `icon-size` es una propiedad de LAYOUT y
// MapLibre la evalúa al maquetar la tesela. Mientras el sprite estuviera en
// pantalla a algún zoom, ese defecto seguía ahí. La geometría no lo tiene.
//
// La capa se queda con opacidad 0 y NO en `visibility: none`: sigue siendo
// lo que responde al toque y al hover (ver `queryRenderedFeatures`), igual
// que las conducciones planas bajo `riego-3d`.
const opacidadIcono = (hay3d) => (hay3d ? 0 : OPACIDAD_SI_TAPADO);

/**
 * La misma expresión de altura, con las SALIDAS multiplicadas por `factor`.
 *
 * No vale envolverla entera en `['*', expr, factor]`: MapLibre lo rechaza con
 * «"zoom" expression may only be used as input to a top-level "step" or
 * "interpolate" expression», y la propiedad se queda como estaba —el edificio
 * no se aplasta y nada lo dice salvo un error en consola—. Comprobado en el
 * navegador; fue lo que hizo que esto no funcionara varias veces seguidas.
 *
 * La altura de los edificios es una rampa por zoom
 * (`['interpolate', ['linear'], ['zoom'], z1, alto1, z2, alto2]`, ver
 * `ciudad3d-edificios` en buildStyle). Así que se conserva la rampa tal cual
 * —con `zoom` en su sitio, arriba del todo— y se multiplica cada ALTURA de
 * salida. El resultado es válido y hace exactamente lo mismo.
 *
 * Genérica a propósito: no sabe qué rampa es ni cuántas paradas tiene, así
 * que si mañana cambia el estilo esto sigue funcionando sin tocarse.
 */
const escalarAltura = (expr, factor) => {
    // Un número suelto se multiplica y ya.
    if (typeof expr === 'number') return expr * factor;
    if (!Array.isArray(expr)) return expr;
    const [op, interp, entrada, ...resto] = expr;
    if (op !== 'interpolate' && op !== 'step') return ['*', expr, factor];
    // Las paradas van en pares (valor de entrada, salida): se toca la salida.
    const paradas = resto.map((v, i) => (i % 2 === 1 ? ['*', v, factor] : v));
    return [op, interp, entrada, ...paradas];
};

// Táctil: teléfono o tableta (Ionic) o puntero principal grueso (un portátil
// con pantalla táctil usado con el dedo sigue siendo `fine`, y está bien).
const esTactil = () => isMobile() || isPlatform('tablet')
    || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
const relacionPixeles = () => {
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    return esTactil() ? topeTactil(dpr, perdidasLienzo()) : dpr;
};

const cuandoEstiloUsable = (map, fn) => {
    if (!mapaVivo(map)) return;
    if (map.getLayer('satelite')) return fn();
    const reintentar = () => {
        if (!mapaVivo(map)) return;
        if (!map.getLayer('satelite')) return;
        map.off('styledata', reintentar);
        fn();
    };
    map.on('styledata', reintentar);
};

/**
 * Mapa MapLibre reutilizable.
 *
 * - MapPage lo usa interactivo, con terreno 3D y controles.
 * - Las cards de mecates lo usan como preview estático con un marcador.
 *
 * onReady(map) y onClick(e, map) entregan la instancia del mapa para que
 * el consumidor haga consultas (elevación, etc.) o gestione marcadores.
 */
// `mapaVivo` (¿sigue el mapa como para tocarle capas tras perder el
// contexto WebGL?) vive en utils/mapaVivo.js — lo necesitan también
// MapPage.jsx y CuadriculaPozo.jsx, y una segunda definición aquí es
// justo el riesgo de que las dos copias se desincronicen. Ver ese
// archivo para el porqué completo.

/**
 * El punto sobre el BORDE del polígono de la parcela más cercano a
 * `(lng, lat)` — para que arrastrar el equipo lo deje siempre pegado al
 * trazo real (`Parcela.geom`, el mismo `dibujo` que ya pinta el
 * contorno), no suelto en cualquier parte del mapa.
 *
 * En metros locales (no en grados tal cual): un grado de longitud mide
 * menos que uno de latitud a esta latitud, así que comparar distancias
 * en grados sesgaría hacia el eje este-oeste. Aproximado (111 320 m/°,
 * ajustado por `cos(lat)` para la longitud) — de sobra para "a qué
 * punto del perímetro se pegó el dedo", no para facturar terreno.
 */
function puntoMasCercanoEnBorde(lng, lat, vertices) {
    if (!vertices || vertices.length < 2) return [lng, lat];
    const primero = vertices[0];
    const ultimo = vertices[vertices.length - 1];
    const anillo = (primero[0] === ultimo[0] && primero[1] === ultimo[1])
        ? vertices : [...vertices, primero];

    const mLat = 111320;
    const mLng = 111320 * Math.cos((lat * Math.PI) / 180);
    const px = lng * mLng;
    const py = lat * mLat;

    let mejor = null;
    for (let i = 0; i < anillo.length - 1; i += 1) {
        const [axG, ayG] = anillo[i];
        const [bxG, byG] = anillo[i + 1];
        const ax = axG * mLng; const ay = ayG * mLat;
        const bx = bxG * mLng; const by = byG * mLat;
        const ex = bx - ax; const ey = by - ay;
        const largo2 = (ex * ex) + (ey * ey);
        let t = largo2 > 1e-9 ? (((px - ax) * ex) + ((py - ay) * ey)) / largo2 : 0;
        t = Math.max(0, Math.min(1, t));
        const cx = ax + (t * ex); const cy = ay + (t * ey);
        const d2 = ((px - cx) ** 2) + ((py - cy) ** 2);
        if (!mejor || d2 < mejor.d2) {
            mejor = { d2, lng: cx / mLng, lat: cy / mLat };
        }
    }
    return mejor ? [mejor.lng, mejor.lat] : [lng, lat];
}

// Dos latidos del anillo de «Mis parcelas» (capa 'mis-parcelas-latido').
let ultimoLatido = 0;
function latirParcelas(map) {
    if (!animacionesActivas() || !map.getLayer('mis-parcelas-latido')) return;
    const ahora = performance.now();
    if (ahora - ultimoLatido < 20000) return;
    const visibles = map.queryRenderedFeatures({ layers: ['mis-parcelas-racimo', 'mis-parcelas-uno'].filter((l) => map.getLayer(l)) });
    if (!visibles.length) return;
    ultimoLatido = ahora;
    const DURA = 1300;
    const VECES = 2;
    const t0 = ahora;
    const cuadro = (t) => {
        if (!map.getLayer('mis-parcelas-latido')) return;
        const p = (t - t0) / DURA;
        if (p >= VECES) { map.setPaintProperty('mis-parcelas-latido', 'circle-stroke-opacity', 0); return; }
        const f = p % 1;
        const suave = 1 - (1 - f) ** 3;
        map.setPaintProperty('mis-parcelas-latido', 'circle-radius', 16 + suave * 16);
        map.setPaintProperty('mis-parcelas-latido', 'circle-stroke-opacity', 0.7 * (1 - f));
        requestAnimationFrame(cuadro);
    };
    requestAnimationFrame(cuadro);
}

const MapView = ({
    center,
    zoom = 8,
    minZoom,
    maxZoom,
    pitch = 0,
    bearing = 0,
    interactive = true,
    maxBounds,
    terrain = false,
    // Sin conexión Y ya se leyó del disco lo descargado (Ciudad 3D, negocios)
    // — ver utils/relieveOffline.js::fuenteCapaSegunConexion. Se aplica al
    // armar el estilo y, en caliente, en el efecto de FUENTES_DESCARGABLES.
    // false por defecto: los mini-mapas no pasan esta prop.
    usarLocalCiudad3D = false,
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
    // Qué juego de controles monta este mapa:
    //
    //   'completos' — el mapa grande: capa base, zoom y ángulo, ubicación,
    //                 relieve y capas de datos.
    //   'basicos'   — un mini-mapa: capa base, zoom y ángulo. Nada más.
    //   'ninguno'   — sin controles (miniaturas, lienzo prestado).
    //
    // Era un booleano `navControl` que traía todo o nada. Ver la nota junto a
    // los `addControl`.
    controles = 'ninguno',
    marker = null,
    // Precipitación climatológica del sitio (mm/mes) para la lluvia
    // decorativa (utils/lluviaCapa3d.js) — null/undefined = sin dato, no
    // llueve. Independiente de `terrain`/`mostrarDosel`: se pidió que se vea
    // también en los mini-mapas planos de Mis Parcelas (MecateCard.jsx),
    // que no llevan terreno 3D encendido. El interruptor de PRENDER/APAGAR
    // la lluvia es global (utils/lluviaEstilo.js, "en el dimensionamiento");
    // este prop solo dice CUÁNTO le corresponde a este mapa en concreto.
    precipitacionMm = null,
    // Polígono que se está trazando (o ya trazado): array de vértices
    // [lng, lat]. null = no hay nada que dibujar. Lo conduce entero el
    // consumidor (ver pages/MapPage.jsx): MapView solo lo pinta.
    dibujo = null,
    // true cuando el polígono ya está cerrado. Cambia el aspecto —relleno
    // sólido en vez de trazo abierto— y es lo que distingue "estoy marcando
    // las esquinas" de "esta es la parcela".
    dibujoCerrado = false,
    // El anillo se cruza a sí mismo: se pinta en rojo para que se vea CUÁL es
    // el problema. Sin esto, el usuario solo veía un botón deshabilitado.
    dibujoInvalido = false,
    // Enseñar el ÁREA, no el trazo: relleno y contorno sí, esquinas y sus
    // rótulos ("1 Aquí empecé") no. Los vértices son andamio de CAPTURA —
    // dicen por dónde se fue tocando— y en una vista previa de una parcela
    // ya guardada solo estorban: lo que ahí importa es la forma, el reparto
    // de mecates y el riego encima.
    dibujoSoloArea = false,
    // Ni siquiera los largos de lado: dentro del asistente de alta la
    // rejilla, el equipo y la regla ya dicen todo, y en el mapa chico del
    // móvil los largos se encimaban con los números de zona del pozo.
    dibujoSinRotulos = false,
    // Callar tiendas, negocios y servicios (opacidad 0, no visibilidad: esa
    // la gobiernan `aplicarPoiOsm` y DENUE, y dos dueños se pisan). Mientras
    // se reparte o se marca el pozo solo estorban (reportado en móvil).
    callarPuntosDeInteres = false,
    // Encuadrar la cámara a un polígono en vez de fijar `center`/`zoom` a
    // ojo. Un zoom fijo no puede servir a la vez para un mecate de 137 m² y
    // para una parcela de 10 ha: en la tarjeta de Mis Parcelas se usaba 11
    // —zoom de municipio— y por eso la parcela no se veía, solo el pueblo.
    //
    // Se aplica UNA vez, cuando la caja tiene tamaño de verdad. Ver
    // `dibujoSoloArea` para el porqué de no dibujar las esquinas.
    encuadrarA = null,
    // Rótulos de las piezas del equipo (bomba, paneles, controlador…) sobre
    // el mapa. Recibe `{piezas: [{tipo, n, nombre, etiqueta}], supuesto}`
    // o `null` cuando no hay equipo que enseñar.
    //
    // Es un CALLBACK y no una bandera de "escribe los nombres" porque el
    // mapa ya no escribe nada encima de sí mismo: hacerlo tapaba justo la
    // esquina donde va el equipo. Quien monta el mapa decide dónde poner
    // esa lista —en el detalle son chips debajo—, que es una decisión de
    // pantalla y no del mapa.
    onResumenEquipo = null,
    // Mientras es `true`, se muestra un marcador ARRASTRABLE sobre la
    // posición actual del equipo (bomba) — el usuario lo mueve a donde
    // sabe que va de verdad el pozo. Al soltarlo se llama `onMoverEquipo`
    // con `[lng, lat]` y quien montó el mapa decide qué hacer con eso
    // (guardar `punto_equipo`, recalcular). El mapa no guarda nada por su
    // cuenta. Reportado: "se ve muy diagonal y artificial [...] podría
    // generarse un área que puedo mover por todo el mapa".
    moviendoEquipo = false,
    onMoverEquipo = null,
    // Qué hacer cuando el navegador se lleva el lienzo y NO lo devuelve.
    //
    // Tiene que venir de fuera: recuperarse de verdad es volver a montar
    // este componente entero (con `key`), y eso solo lo puede hacer quien lo
    // pone. Rehacer el mapa DESDE DENTRO no serviría — las capas de datos
    // (mecates, trazado, celdas) las agregan efectos que ya corrieron y que
    // no volverían a correr, así que quedaría un mapa nuevo y vacío, que es
    // peor que uno roto porque parece bueno. Sin esta prop se recarga la
    // página, que es tosco pero nunca miente.
    onReintentar = null,
    // El mapa sigue VIVO pero deja de trabajar: no anima, no remuestrea y no
    // pide teselas nuevas. Para un mapa que está fuera de la vista —el del
    // detalle con el modal cerrado— y al que se quiere volver al instante.
    //
    // Destruirlo y volver a crearlo cuesta el estilo entero, el terreno, el
    // dosel y las teselas otra vez; dejarlo animando cuesta GPU por algo que
    // nadie mira. En pausa no cuesta ninguna de las dos cosas.
    enPausa = false,
    // Cuánto aire dejar alrededor del polígono al encuadrar, como fracción
    // de su propio tamaño: 0.4 = un 40 % más de caja por cada lado. Ver la
    // nota en el efecto de encuadre.
    encuadreMargen = 0,
    // Se llama cuando la cámara ya está sobre `encuadrarA`. Lo usa quien
    // captura el lienzo: antes de esto, lo que se ve no es la parcela.
    onEncuadrado = null,
    // Fuerza a reencuadrar aunque el polígono sea el mismo.
    //
    // El encuadre se salta cuando la firma no ha cambiado, y eso es lo
    // correcto en un mapa que el usuario mueve: si no, la cámara se le
    // volvería sola a su sitio. Pero la fábrica de miniaturas REUTILIZA una
    // instancia para todos los encargos, así que capturar dos veces la misma
    // parcela daba la misma firma, el encuadre se saltaba y la segunda foto
    // salía con la cámara donde hubiera quedado — a kilómetros de la
    // parcela. Cambiando esta clave por encargo, cada captura encuadra.
    encuadreClave = '',
    // Insignias flotando sobre cada mecate: qué se siembra y con qué se
    // riega. GeoJSON de puntos con
    // `properties: {color, metodo, sinUsar}` — el icono se hornea de eso.
    //
    // Van como capa `symbol` del MAPA y no como marcadores HTML porque la
    // miniatura se captura con `toDataURL`, que lee el LIENZO: cualquier
    // cosa dibujada en HTML encima —un chip, un marcador de MapLibre— se ve
    // en pantalla y desaparece en la imagen.
    etiquetasCeldas = null,
    // Se llama cuando la vegetación 3D termina de sembrarse para la vista
    // actual. Lo usa la fábrica de miniaturas: capturar en 'idle' sale sin
    // árboles, porque el remuestreo arranca 200 ms DESPUÉS de 'moveend' y
    // encima baja teselas de dosel — para cuando siembra, la foto ya se
    // tomó.
    onVegetacionLista = null,
    // `false` = los árboles aparecen de una, sin animación de nacer ni de
    // morir. Para la fábrica de miniaturas: su captura espera a que nada se
    // esté animando, y en una foto fija la animación solo retrasa. Ver
    // `CapaArboles3D({ sinAnimacion })`.
    animarArboles = true,
    // Cuánto aire dejar alrededor del polígono al encuadrar, en píxeles.
    encuadrePadding = 24,
    encuadreZoomMax = 19,
    // Deja el mapa ATADO a la parcela tras encuadrarla: no se puede alejar
    // hasta perderla ni irse a otro sitio.
    //
    // Mismo criterio que ya usa PintorMecates, y por el mismo motivo: una
    // vista que existe para mirar UNA parcela y deja pasear por el estado
    // entero no es una vista de esa parcela, es el mapa general abierto por
    // casualidad ahí — y volver es trabajo que nadie pidió.
    acotarAlEncuadre = false,
    // Permite leer el lienzo con `toDataURL`. Solo la fábrica de miniaturas
    // lo enciende — ver el porqué en `canvasContextAttributes`.
    capturable = false,
    // El trazo ya tiene esquinas suficientes para cerrarse. Marca el primer
    // vértice como diana de cierre y activa el resalte al pasar el puntero.
    dibujoCerrable = false,
    // Lo que el trazo pisa de la ciudad (GeoJSON de gis/suelo_urbano.py): se
    // pinta en rojo encima de todo mientras se traza. Ver utils/sueloParcela.js.
    zonasConflicto = null,
    // Mecates ya asignados a un cultivo: [{ clave, esquinas, color }]. Se
    // pintan como relleno por celda — es la vista previa del reparto.
    celdasPintadas = null,
    // GeoJSON que devuelve el dimensionamiento: dónde va cada cinta, cada
    // aspersor y cada pieza del equipo. `null` mientras no se ha
    // dimensionado o si la parcela no tiene mecates pintados.
    trazadoRiego = null,
    // ── MIS parcelas, como chinchetas en el mapa grande ─────────────────
    //
    // Reportado: "no veo ningún icono especial para ubicar mis parcelas que
    // están en el mapa grande". El mapa solo sabía pintar UNA —la que pedía
    // `pedirVerEnMapa` desde el menú de una tarjeta—, así que las demás no
    // existían ahí y no había nada que tocar.
    //
    // Colección de puntos ya armada por `utils/misParcelasEnMapa.js`
    // (`null` = no enseñarlas; es lo que hace MapPage en modo dibujo, donde
    // las chinchetas competirían con los vértices que se están poniendo).
    // `onParcelaTocada(id)` recibe el id numérico del backend.
    misParcelas = null,
    onParcelaTocada = null,
    // Los CONTORNOS de todas mis parcelas (polígonos), siempre visibles. La
    // que se está mirando va aparte con todo lo suyo; aquí llegan las demás.
    // Ver `contornosDeParcelas` en utils/misParcelasEnMapa.js.
    contornosParcelas = null,
    // El id de la parcela que se está MIRANDO (la tocada, ver MapPage). Al
    // cambiar, su contorno se cubre con un esqueleto hasta que sus mecates y
    // su riego aparecen (ver `esqueleto` más abajo). Su trazo es `dibujo`.
    parcelaVistaId = null,
    // Nombre de la parcela elegida, para la etiqueta de la selección
    // (utils/seleccionMapa.js).
    parcelaVistaNombre = '',
    // "Llévame a mis parcelas" (ver `ParcelasControl`): con un manejador se
    // monta el botón en la columna derecha; con null no hay botón.
    onIrAMisParcelas = null,
    // Segmentos de la rejilla de mecates: [[[lng,lat],[lng,lat]], …]. La
    // calcula quien llama (utils/rejillaMecates.js) — MapView solo la pinta.
    // En mapas CON relieve la dibuja la capa 3D; esto es para los planos.
    rejilla = null,
    // Giro de la rejilla en radianes (ver "Rotar el trazo",
    // utils/rejillaMecates.js::fabricarConversion) — solo hace falta
    // cuando NO llega `rejilla` ya calculada: es lo que usa el respaldo
    // `segmentosRejilla` de CapaTrazado3D mientras se está trazando, antes
    // de llegar al reparto (ver trazadoCapa3d.js).
    anguloRejilla = 0,
    // Verdadero mientras pages/MapPage.jsx tiene un arrastre de Mover/Rotar/
    // Ajustar rejilla en curso — se lo pasa tal cual a
    // trazadoCapa3d.js::actualizar() como señal EXPLÍCITA (no inferida) de
    // que el gesto no debe animarse (nunca por el camino de
    // `_animarElevacion`). Ver el comentario junto al estado
    // `arrastrandoTrazo` en MapPage.jsx.
    arrastrandoTrazo = false,
    // Verdadero SOLO durante el arrastre de "Ajustar rejilla" — a
    // diferencia de Mover/Rotar (que ocultan la rejilla mientras arrastran,
    // porque solo cambia de POSICIÓN y verla a medio camino no aporta),
    // aquí lo que cambia es el propio ÁNGULO, que es justo lo que el
    // usuario necesita ver en vivo para saber cuándo soltar — ocultarla
    // dejaría el gesto a ciegas (reportado: "ni siquiera puedo verla").
    mostrarRejillaEnGesto = false,
    // Esquinas del mecate señalado (puntero encima o recién tocado). Se dibuja
    // con un contorno marcado — es el "estás apuntando a este" del reparto.
    celdaResaltada = null,
    // Atenúa los edificios 3D para que lo pintado sobre el suelo se vea a
    // través de ellos. Lo usa el reparto de mecates (PintorMecates.jsx).
    edificiosTenues = false,
    baseLayer = BASE_LAYERS.SATELITE,
    onBaseLayerChange,
    // Se llama al tocar el botón de "Capas de datos". El menú lo pinta el
    // consumidor con un overlay de Ionic (ver pages/MapPage.jsx): aquí solo
    // vive el botón, que es una celda de la columna de controles.
    onAbrirCapas,
    // [lng, lat] cada vez que el botón de ubicación del mapa encuentra al
    // usuario (MapPage la guarda en su cuenta: tocar ese botón es consentir).
    onGeolocalizado,
    // Igual patrón: botón aquí, panel (IonModal) en pages/MapPage.jsx.
    onAbrirBuscador,
    // Modo "marcar parcela" (ver pages/MapPage.jsx): mientras está activo se
    // ocultan la capa base, las capas de datos, el terreno 3D y el buscador
    // de la columna de controles — solo quedan zoom y compás (reportado:
    // "dejamos limpia la pantalla únicamente con el botón de zoom y mover en
    // ángulo"). Trazar una parcela ya ocupa las manos del usuario; el resto
    // de opciones solo estorban mientras tanto, y vuelven en cuanto sale.
    ocultarControlesExtra = false,
    // Modo "marcar parcela" activo. Distinto de `ocultarControlesExtra`, que
    // solo limpia la pantalla en móvil por falta de sitio: esto oculta el
    // BUSCADOR en cualquier tamaño, porque buscar un lugar mientras trazas te
    // llevaría el mapa lejos de lo que estás marcando. No es cuestión de
    // espacio, es que la acción no tiene sentido ahí.
    enDibujo = false,
    // Trazando pero sin esquinas: el buscador sí se deja (llegar al terreno).
    buscadorEnDibujo = false,
    // Y de viewport del borde superior del panel de trazado (o null si no
    // aplica) — lo mide pages/MapPage.jsx con ResizeObserver sobre el panel
    // real. Con esto zoom+compás se suben lo justo para no quedar tapados
    // por él; ver utils/elevarSobrePanel.js para el porqué de medir la
    // posición en vez de sumar alto+márgenes a mano (probado y falló dos
    // veces: hueco enorme primero, solape después).
    topeTrazado = null,
    // Nodo DOM donde debe aparecer el LIENZO del mapa (vía React Portal),
    // en vez de su posición normal dentro de este componente — pensado para
    // PintorMecates.jsx: antes montaba su PROPIO <MapView> completo (terreno,
    // dosel, árboles 3D, edificios) cada vez que se abría el paso "Qué
    // siembras", así que había DOS motores de mapa corriendo a la vez.
    // Reportado explícito: "se siente mega lento... como si cargara dos
    // instancias en vez de reflejar lo que ya se dimensionó". Con
    // `portalDestino`, el MISMO nodo `containerRef` (con el <canvas> y su
    // contexto WebGL ya vivo) se teletransporta al recuadro del pintor sin
    // destruirse ni recrearse — `createPortal` no desmonta el hijo, solo
    // cambia su padre en el DOM. El resto de este componente (todos los
    // efectos de abajo) no se entera del cambio: siguen usando `mapRef`
    // exactamente igual.
    portalDestino = null,
    // Las CHINCHETAS del mapa grande: quien lee el punto (MapPage) las planta
    // con `chinchetasRef.current.plantar(lngLat, punto)`; sin capa dicen
    // "Punto N" (N, su lugar entre las que HAY: quitar una renumera). `puntoActual` ([lng, lat])
    // es el que enseña su tarjeta (esa chincheta va tintada) y tocar otra
    // avisa con `onElegirPunto(lngLat)`. Sin `chinchetasRef`, las banderitas
    // salen solas con un clic con dato de capa, como siempre.
    chinchetasRef = null,
    puntoActual = null,
    onElegirPunto,
    onReady,
    // En cuanto EXISTE el mapa (sus esquinas de controles ya están), sin
    // esperar a 'load' — que espera estilo y teselas, segundos en un
    // teléfono. Para lo que solo necesita colgarse de la columna.
    onCreado,
    onClick,
    style,
}) => {
    const containerRef = useRef(null);
    // Nodo "ancla" del lienzo — creado A MANO (no vía JSX), UNA sola vez,
    // para toda la vida de este componente. Es el ÚNICO argumento que
    // `createPortal` recibirá jamás como destino (ver más abajo) — a
    // propósito, tras dos intentos fallidos:
    //
    //   1º intento: alternar entre lienzo INLINE (sin portal) y envuelto en
    //   `createPortal` según hubiera o no `portalDestino`. React ve eso como
    //   un CAMBIO DE TIPO en esa posición del árbol (de "elemento normal" a
    //   "objeto portal") y por eso destruía/recreaba el div viejo — con el
    //   <canvas> de MapLibre vivo adentro.
    //
    //   2º intento: SIEMPRE `createPortal`, pero variando el destino
    //   (`portalDestino ?? destinoPorDefecto`) entre renders. Parecía
    //   correcto — pero confirmado en vivo con un espía en
    //   `Node.prototype.removeChild` capturando el stack real: React
    //   reconcilia un Portal comparando el CONTENEDOR por identidad
    //   (`child.stateNode.containerInfo === element.containerInfo`, en su
    //   código fuente) — si el contenedor cambia, para React es un Portal
    //   DISTINTO, así que borra el árbol viejo entero y monta uno nuevo en
    //   el contenedor nuevo. Mismo síntoma que el 1º intento, solo que
    //   disparado por la prop en vez de por la rama inline/portal.
    //
    // La solución real: el argumento de `createPortal` NUNCA cambia (siempre
    // este mismo nodo). Cuando hay que "mover" el lienzo de la página normal
    // al recuadro del pintor (o viceversa), se hace con DOM puro
    // (`appendChild`, ver el efecto de abajo) — el navegador REUBICA el nodo
    // sin destruirlo (mismo <canvas>, mismo contexto WebGL), y React ni se
    // entera: para su modelo, el Portal siempre apuntó al mismo contenedor.
    const anclaRef = useRef(null);
    if (anclaRef.current === null) {
        anclaRef.current = document.createElement('div');
        anclaRef.current.style.position = 'absolute';
        anclaRef.current.style.inset = '0';
    }
    const buscadorCtrlRef = useRef(null);
    const esquinaBuscadorRef = useRef(null);
    const outerRef = useRef(null);
    // Reubica el ancla (con el lienzo ya adentro) hacia `portalDestino`, o de
    // vuelta a su lugar normal de página completa cuando es null — con
    // `appendChild` nativo, nunca cambiando el contenedor que ve `createPortal`
    // (ver el comentario grande de `anclaRef`). `useLayoutEffect`, no
    // `useEffect`: tiene que quedar en su sitio ANTES de que el navegador
    // pinte, y ANTES del efecto de montaje del mapa más abajo (que necesita
    // `containerRef.current` ya conectado al documento en su primera pasada).
    useLayoutEffect(() => {
        const destino = portalDestino ?? outerRef.current;
        // Con el lienzo PRESTADO, los controles del mapa grande se reducen a
        // los de un mini-mapa.
        //
        // Van dentro del contenedor del mapa, así que viajan con él: al
        // prestarlo, el pintor heredaba el buscador, las capas de datos, el
        // relieve y la ubicación — herramientas del mapa grande que en un
        // recuadro donde se reparte UNA parcela no pintan nada. Y no se
        // pueden quitar y volver a poner sin rehacer su estado, así que se
        // ocultan con una clase en el contenedor: es reversible y no toca el
        // ciclo de vida de ningún control.
        anclaRef.current.classList.toggle('mapa--prestado', Boolean(portalDestino));

        if (destino && anclaRef.current.parentElement !== destino) {
            destino.appendChild(anclaRef.current);
        }
    }, [portalDestino]);
    const mapRef = useRef(null);
    const markerRef = useRef(null);
    const baseCtrlRef = useRef(null);
    // Las insignias de cultivo que flotan sobre cada mancha sembrada.
    const insigniasCultivoRef = useRef([]);
    // El control de zoom y compás. Se guarda porque no se queda quieto: cuando
    // el lienzo se presta a un mini-mapa hay que llevarlo a otra esquina y
    // traerlo de vuelta al devolverlo. Ver `esquinaDelNav` justo abajo.
    const navCtrlRef = useRef(null);
    // Se lee desde el efecto de montaje, que corre una sola vez y no puede
    // depender de la prop sin volver a crear el mapa entero.
    const portalDestinoRef = useRef(portalDestino);
    portalDestinoRef.current = portalDestino;

    // ── Dónde va el zoom y el compás ────────────────────────────────────────
    //
    // Tres sitios, y cada uno por lo que hay alrededor:
    //
    //   · mapa grande        → abajo a la derecha. Es su columna de
    //                          herramientas de siempre y ahí se queda.
    //   · mini-mapa          → ARRIBA a la derecha. Un mini-mapa vive dentro
    //                          de otra pantalla cuyo borde inferior está
    //                          ocupado (chips, listas, el pie de guardar), así
    //                          que abajo no cabe.
    //   · lienzo PRESTADO    → arriba a la derecha también, y este es el caso
    //                          que no se estaba resolviendo. El pintor hereda
    //                          los controles del mapa grande porque viven
    //                          dentro de su contenedor, pero los hereda en la
    //                          esquina de abajo, que su CSS aparta junto con
    //                          las demás herramientas del mapa grande. El
    //                          resultado era un mini-mapa sin forma de acercar
    //                          ni inclinar.
    //
    // Se MUEVE el que ya existe en vez de añadir uno propio en el pintor: dos
    // controles sobre el mismo mapa son dos hubs, y el usuario los ve como lo
    // que son. Enfrente, a la izquierda, va la capa base — así los dos
    // arrancan a la misma altura y no hay ningún hueco que medir a mano.
    // ── SIEMPRE abajo a la derecha ──────────────────────────────────────
    //
    // Antes esta esquina dependía del juego de controles: el mapa grande
    // abajo y todos los demás (mini-mapa del pintor, "Marca tu pozo", el
    // mapa del detalle de la parcela) arriba. Arriba es justo donde viven
    // la regla graduada del paso del pozo y los rótulos de las esquinas del
    // trazo, así que el hub se les encimaba — reportado con capturas varias
    // veces, y con razón: "todo debe ir abajo, esquina inferior derecha".
    //
    // Se deja UNA sola respuesta en vez de tres casos: la posición del hub
    // no es una decisión por pantalla, es una convención de la app. Y abajo
    // queda además en la zona del pulgar (§10.1).
    const esquinaDelNav = () => 'bottom-right';

    // ── Y las CAPAS, enfrente ───────────────────────────────────────────
    //
    // En el lienzo prestado el hub se parte en dos columnas, una por
    // esquina de abajo: a la izquierda lo que cambia LO QUE SE VE (foto,
    // relieve, ciudad 3D, capas de datos) y a la derecha lo que mueve la
    // CÁMARA (acercar, girar, mi ubicación). Son dos preguntas distintas y
    // ahora se ven como dos cosas distintas.
    //
    // El motivo de fondo no es de orden, es de sitio: apiladas en una sola
    // esquina, seis celdas no caben en un mapa de 46vh sobre una pantalla
    // apaisada. La columna crecía hacia arriba, se salía del mapa y la
    // regla graduada se la comía — reportado con capturas a 780×360 y
    // 1120×325. Partida en dos, cada lado mide la mitad y cabe.
    //
    // En el mapa GRANDE no se toca nada: ahí la columna cabe de sobra, es
    // la que el usuario ya conoce, y a la izquierda vive el toggle de
    // dosel. Un cambio de sitio sin motivo es un cambio a peor.
    const esquinaDeCapas = () => (portalDestinoRef.current ? 'bottom-left' : 'bottom-right');

    // Las de capas, para poder mudarlas igual que el navegador.
    const ctrlsCapaRef = useRef([]);

    // Y la mudanza, cuando el lienzo cambia de casa. `removeControl` +
    // `addControl` sobre la MISMA instancia: MapLibre la desengancha y la
    // vuelve a enganchar en la otra esquina sin perder nada (el compás sigue
    // marcando el ángulo que marcaba).
    useEffect(() => {
        const map = mapRef.current;
        const nav = navCtrlRef.current;
        if (!map || !nav || !mapaVivo(map)) return;
        if (map.hasControl?.(nav)) {
            map.removeControl(nav);
            map.addControl(nav, esquinaDelNav());
        }
        // Y las de capas a la suya, que en el lienzo prestado es la otra.
        //
        // `hasControl` antes de tocar nada, y no es defensa de más: este
        // ref sobrevive a la MUERTE del mapa. Cuando se pierde el contexto
        // WebGL —pasa de verdad, y este proyecto ya lo trata en varios
        // sitios— MapLibre construye un mapa nuevo, y los controles que
        // quedaban apuntados aquí son de la instancia anterior. Quitarlos
        // del mapa nuevo reventaba dentro de la propia librería
        // (`this._map is undefined`) y se llevaba por delante el mapa
        // entero hasta el LimiteDeError. Reportado con la traza.
        for (const ctrl of ctrlsCapaRef.current) {
            if (!map.hasControl?.(ctrl)) continue;
            map.removeControl(ctrl);
            map.addControl(ctrl, esquinaDeCapas());
        }
        // `esquinaDelNav` lee refs, no estado: no hace falta en las
        // dependencias y meterla obligaría a memorizarla para nada.
    }, [portalDestino]);

    // Refs para que el handler registrado una sola vez use siempre la última versión.
    const onClickRef = useRef(onClick);
    // Qué pieza del riego hay bajo un punto (la pone el efecto del globo).
    // El `click` del mapa la anota en el evento ANTES de pasárselo a
    // `onClick`: un toque en una pieza abre su globo y nada más, no abre
    // ni cierra además la tarjeta de la parcela (MapPage.jsx).
    const piezaEnRef = useRef(null);
    onClickRef.current = onClick;
    const onVegetacionListaRef = useRef(onVegetacionLista);
    onVegetacionListaRef.current = onVegetacionLista;
    const onReadyRef = useRef(onReady);
    onReadyRef.current = onReady;
    const onCreadoRef = useRef(onCreado);
    onCreadoRef.current = onCreado;
    const onBaseLayerChangeRef = useRef(onBaseLayerChange);
    onBaseLayerChangeRef.current = onBaseLayerChange;
    const onAbrirCapasRef = useRef(onAbrirCapas);
    onAbrirCapasRef.current = onAbrirCapas;
    const onGeolocalizadoRef = useRef(onGeolocalizado);
    onGeolocalizadoRef.current = onGeolocalizado;
    const onAbrirBuscadorRef = useRef(onAbrirBuscador);
    onAbrirBuscadorRef.current = onAbrirBuscador;
    const onReintentarRef = useRef(onReintentar);
    onReintentarRef.current = onReintentar;
    const baseLayerRef = useRef(baseLayer);
    baseLayerRef.current = baseLayer;
    const bloqueadoRef = useRef(bloqueado);
    bloqueadoRef.current = bloqueado;
    // ── En satélite NUNCA hay vegetación, decida lo que decida quien llama ──
    //
    // La regla ya existía en las preferencias (`doselEfectivo`), pero este mapa
    // recibe `baseLayer` y `mostrarDosel` por separado: un llamador que los saca
    // de fuentes distintas, o el selector de base del propio mapa cambiando la
    // base antes de que llegue la prop, podían dejar el tinte, el uso de suelo o
    // los árboles 3D encendidos sobre la foto. Aquí se calcula con la base que
    // el mapa DE VERDAD tiene, y todo lo de vegetación lee de esto: visibilidad
    // de capas, cambio de paleta, remuestreo de árboles y fuente del terreno.
    const doselVisible = Boolean(mostrarDosel) && baseLayer !== BASE_LAYERS.SATELITE;
    const mostrarDoselRef = useRef(doselVisible);
    mostrarDoselRef.current = doselVisible;

    // El estilo de vegetación vive fuera de React (utils/doselEstilo.js, es
    // preferencia persistida) pero aquí sí se necesita como ESTADO.
    const [estiloDosel, setEstiloDosel] = useState(obtenerEstiloDosel);
    // Cuenta de mapas creados. Los efectos de LAYOUT (el del trazo) corren
    // antes que el efecto que crea el mapa, así que en el montaje veían
    // `mapRef` vacío y no volvían a correr hasta que cambiara una prop: un
    // detalle de parcela que no se re-renderizaba se quedaba sin contorno,
    // malla ni vértices.
    const [mapaMontado, setMapaMontado] = useState(0);

    // ── El filtro de capas de la parcela ───────────────────────────────
    //
    // `ocultos` = { clave: true } de utils/filtroCapas.js; {} = todo a la
    // vista. Mientras se TRAZA no se aplica: esconder los linderos a media
    // edición dejaría al usuario dibujando a ciegas.
    const [ocultos, setOcultos] = useState({});
    // El mecate trae el ID del cultivo (lo guardado) o su NOMBRE (el pintor
    // trabaja con nombres, ver utils/cultivos.js); los dos se nombran igual.
    const nombreDeCultivo = (id) => cultivoPorId(id)?.nombre ?? (typeof id === 'string' ? id : undefined);
    const [eventoFiltro, setEventoFiltro] = useState(null);
    const ocultosEfectivos = enDibujo ? null : ocultos;
    const gruposFiltro = useMemo(() => gruposDisponibles({
        celdas: celdasPintadas,
        rejilla,
        trazado: trazadoRiego,
        hayLinderos: Boolean((dibujoCerrado && dibujo?.length >= 3) || contornosParcelas?.features?.length),
        nombreCultivo: nombreDeCultivo,
    }), [celdasPintadas, rejilla, trazadoRiego, dibujo, dibujoCerrado, contornosParcelas]);
    const celdasFiltradas = useMemo(
        () => celdasVisibles(celdasPintadas, ocultosEfectivos),
        [celdasPintadas, ocultosEfectivos],
    );
    useEffect(() => onCambioEstiloDosel(setEstiloDosel), []);
    // Estilo visual del equipo y la parcela (utils/estiloVisual.js): cambia
    // el color del lindero y de la retícula, y las casillas de mecate.
    const [estiloVis, setEstiloVis] = useState(estiloVisual);
    // La rampa del tema industrial para las capas de datos (null = la de cada
    // variable). Cambia con el tema y con claro/oscuro: pide teselas nuevas.
    const [rampaInd, setRampaInd] = useState(null);
    const rampaIndRef = useRef(null);
    // La paleta del suelo pintado en el tema industrial (null = la natural).
    const [paletaSuelo, setPaletaSuelo] = useState(null);
    useEffect(() => { rampaIndRef.current = rampaInd; }, [rampaInd]);
    useEffect(() => onCambioEstiloVisual(setEstiloVis), []);

    const estiloDoselRef = useRef(estiloDosel);
    estiloDoselRef.current = estiloDosel;
    // ¿Falló la fuente de negocios del DENUE? Solo entonces se encienden los
    // POI de OSM como respaldo (con los dos a la vez el mismo negocio salía
    // DOS veces). Lo leen el efecto de cambio de base y el aviso de error.
    const denueFalloRef = useRef(false);
    const capaArbolesRef = useRef(null);
    // Lo último que se mandó aplastar, para poder reaplicarlo si la capa de
    // árboles se monta después. Ver `agregarCapaArboles`.
    const anilloAplastarRef = useRef(null);
    // El claro del EQUIPO (bomba, controlador, paneles), que casi siempre
    // cae fuera del anillo de la parcela — ver el efecto de aplastado más
    // abajo y `aplastarDentroDe` en utils/arbolesCapa3d.js.
    const claroEquipoRef = useRef(null);
    const capaCultivosRef = useRef(null);
    const soltarCargaRef = useRef(null);
    const capaRiegoRef = useRef(null);
    const capaTrazadoRef = useRef(null);

    // ── Lluvia — deliberadamente aparte de los árboles de arriba ────────────
    // Todo lo que sigue hasta el siguiente separador es exclusivo del
    // sistema de lluvia (utils/lluviaCapa3d.js + utils/lluviaModo.js +
    // utils/lluviaEstilo.js + LluviaOverlay.jsx): sus propios refs, su
    // propio estado, sus propios efectos. No comparte nada con
    // capaArbolesRef/capaTrazadoRef de arriba salvo el mapa donde ambos se
    // montan — ver agregarCapaArboles/agregarCapaLluvia3D más abajo, ya
    // separadas en dos funciones independientes por el mismo motivo.
    const capaLluviaRef = useRef(null);
    const capaPuentesRef = useRef(null);

    // ── Tema industrial: el MAPA entero (utils/temaIndustrial.js) ───────────
    // Con el tema «Industrial» (antes «Endfield», solo el equipo) el mapa
    // completo cambia: curvas de nivel, retícula de puntos, foto en gris,
    // maqueta monocroma, rótulos en mayúsculas, parcelas como placas ámbar y
    // árboles en monocromo. Se deshace entero al apagarlo.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return undefined;
        const activo = estiloVis === 'endfield';
        // En <html>: el cielo (cieloCapa) lee sus colores de tokens, y la
        // clase los cambia (theme/variables.css, `html.mapa-industrial`).
        document.documentElement.classList.toggle('mapa-industrial', activo);
        const arboles = () => {
            const p = paletaIndustrial();
            map.getLayer?.('arboles-3d')?.implementation?.fijarIndustrial?.(activo, p.arbolBajo, p.arbolAlto);
            // Los puentes 3D llevan el color horneado: se rehacen solo si
            // cambió la paleta (esto se llama en cada `styledata`).
            const c = mapColors();
            const colores = activo
                ? { concreto: p.edificioBajo, peatonal: p.edificioAlto, madera: p.edificioBajo, rodamiento: p.calle }
                : { concreto: c.ciudadPuenteConcreto, peatonal: c.ciudadPuentePeatonal, madera: c.ciudadPuenteMadera, rodamiento: c.ciudadCalle };
            const firma = JSON.stringify(colores);
            const puentes = capaPuentesRef.current;
            if (puentes && puentes._firmaColores !== firma && (activo || puentes._firmaColores)) {
                puentes._firmaColores = firma;
                puentes.recolorear?.(colores);
            }
        };
        const aplicar = () => {
            if (!mapaVivo(map)) return;
            if (activo) aplicarTemaIndustrial(map); else quitarTemaIndustrial(map);
            arboles();
            setRampaInd(activo ? claveDeRampa(rampaIndustrial()) : null);
            setPaletaSuelo(activo ? claveDePaleta(paletaSueloIndustrial()) : null);
        };
        cuandoEstiloUsable(map, aplicar);
        if (!activo) return undefined;
        // Capas que llegan DESPUÉS (las parcelas al cargarse, los árboles):
        // se reaplica, sin efecto donde ya está (MapLibre ignora el mismo valor).
        let espera = null;
        const reaplicar = () => { clearTimeout(espera); espera = setTimeout(aplicar, 180); };
        map.on('styledata', reaplicar);
        // Claro ↔ oscuro: otra paleta, y las curvas se pintan de nuevo.
        let oscuro = document.documentElement.classList.contains('ion-palette-dark');
        const vigia = new MutationObserver(() => {
            const ahora = document.documentElement.classList.contains('ion-palette-dark');
            if (ahora === oscuro) return;
            oscuro = ahora;
            renovarCurvas(map);
            aplicar();
        });
        vigia.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        return () => {
            clearTimeout(espera);
            vigia.disconnect();
            if (mapaVivo(map)) map.off('styledata', reaplicar);
        };
    }, [estiloVis, mapaMontado]);
    // `precipitacionMm` puede cambiar (p. ej. si el padre todavía no tenía
    // el dato al montar) y el efecto de montaje solo corre una vez — ver el
    // mismo patrón de ref para mostrarDosel/estiloDosel más abajo.
    const precipitacionMmRef = useRef(precipitacionMm);
    useEffect(() => { precipitacionMmRef.current = precipitacionMm; }, [precipitacionMm]);
    useEffect(() => {
        capaLluviaRef.current?.establecerPrecipitacion(precipitacionMm);
    }, [precipitacionMm]);

    // Preferencia GLOBAL de lluvia (utils/lluviaEstilo.js) — ver el prop
    // `precipitacionMm` de arriba para por qué es independiente de
    // `interactive`/`terrain` (a diferencia de rasterCapa, aquí SÍ se quiere
    // que llegue a los mini-mapas de las tarjetas).
    const [lluviaActiva, setLluviaActiva] = useState(obtenerLluviaActiva);
    // Este navegador no puede dibujar mapas. Ver utils/webglDisponible.js.
    //
    // Se resuelve YA, en el estado inicial: si hay WebGL o no es una
    // propiedad del navegador, no cambia mientras la página está abierta, y
    // saberlo antes del primer render evita montar un lienzo que no va a
    // servir para nada. Sigue siendo un estado —y no una constante— porque
    // la creación del mapa puede fallar igual cuando otro se llevó el último
    // contexto disponible.
    const [sinWebgl, setSinWebgl] = useState(() => !webglDisponible());

    // ── Cuando el navegador se lleva el lienzo ────────────────────────────
    //
    // Un contexto WebGL no es propiedad de la página: el navegador puede
    // quitarlo cuando le hace falta —la tarjeta se recupera de un cuelgue, o
    // hay más contextos vivos de los que admite y sacrifica el más viejo—. Y
    // con la aceleración por hardware apagada el cupo es MUCHO más corto, así
    // que basta con tener el mapa grande, el del detalle y las miniaturas a
    // la vez para que empiece a tirar contextos.
    //
    // Eso ya se veía en consola ("WebGL context was lost." repetido) pero no
    // en pantalla: el mapa se quedaba gris y el velo de "Cargando terreno…"
    // encima, con un 0 % clavado, esperando un `onReady` que no iba a llegar
    // NUNCA. La aplicación decía "espera" ante algo que ya había terminado
    // —mal, pero terminado—. Tres estados, y ninguno es esperar en falso:
    //
    //   'bien'        — hay lienzo.
    //   'recuperando' — se perdió y se le da al navegador su oportunidad de
    //                   devolverlo (suele hacerlo; MapLibre pide el rescate
    //                   con preventDefault y aquí se rehacen las capas
    //                   custom, ver 'webglcontextrestored' más abajo).
    //   'perdido'     — pasó el plazo y no volvió. Se dice, con el botón.
    const [estadoLienzo, setEstadoLienzo] = useState('bien');
    // El plazo que se le da al navegador antes de dar el lienzo por perdido.
    // Generoso a propósito: una restauración tardía que llega sola es mucho
    // mejor que un botón que el usuario tiene que pulsar.
    const esperaLienzoRef = useRef(null);

    // La pausa se lee desde manejadores que viven fuera de React (eventos de
    // MapLibre, temporizadores), así que hace falta el valor de AHORA y no el
    // que hubiera cuando se registraron.
    // Para poder remuestrear la vegetación desde fuera de su efecto. Lo usa
    // el despertar de la pausa.
    const remuestrearRef = useRef(null);
    const enPausaRef = useRef(enPausa);
    useEffect(() => { enPausaRef.current = enPausa; }, [enPausa]);

    useEffect(() => onCambioLluviaActiva(setLluviaActiva), []);

    // Qué SISTEMA de lluvia dibujar cuando está activa — ver
    // utils/lluviaModo.js. La capa 3D (ondas sobre el terreno) solo cuenta
    // como "activa" de verdad si el modo la incluye ('3d' o 'ambas'); en
    // modo 'pantalla' se apaga aunque la preferencia general esté prendida
    // — el overlay de tsParticles de más abajo es quien manda ahí.
    const [lluviaModo, setLluviaModo] = useState(obtenerLluviaModo);
    useEffect(() => onCambioLluviaModo(setLluviaModo), []);
    const lluvia3dActiva = lluviaActiva && lluviaModo !== 'pantalla';
    const lluvia3dActivaRef = useRef(lluvia3dActiva);
    useEffect(() => { lluvia3dActivaRef.current = lluvia3dActiva; }, [lluvia3dActiva]);
    useEffect(() => {
        capaLluviaRef.current?.establecerActivo(lluvia3dActiva);
    }, [lluvia3dActiva]);
    // ── Fin lluvia ────────────────────────────────────────────────────────

    // ── Cielo, nubes y lluvia (utils/cieloCapa.js) ─────────────────────
    //
    // Capa EXTRA de ambiente, apagable en Ajustes avanzados. Solo en mapas
    // que se manejan (no en miniaturas): es para quien inclina la cámara.
    // La lluvia la decide la precipitación del mes en lo que se mira: la de
    // la parcela si el padre la trae, si no la de la capa 'Precipitación'
    // (la misma del menú de capas, pública y con copia sin conexión).
    // ── Callar los puntos de interés (ver la prop) ──────────────────────
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return undefined;
        const CAPAS = ['ciudad3d-poi-iconos', 'ciudad3d-poi-rotulos', 'denue-poi-iconos', 'denue-poi-rotulos'];
        const valor = callarPuntosDeInteres ? 0 : 1;
        const aplicar = () => {
            for (const id of CAPAS) {
                if (!map.getLayer(id)) continue;
                if (map.getPaintProperty(id, 'icon-opacity') !== valor) map.setPaintProperty(id, 'icon-opacity', valor);
                if (map.getPaintProperty(id, 'text-opacity') !== valor) map.setPaintProperty(id, 'text-opacity', valor);
            }
        };
        cuandoEstiloUsable(map, aplicar);
        // Cambiar de base rehace las capas con su opacidad de fábrica.
        if (callarPuntosDeInteres) map.on('styledata', aplicar);
        return () => map.off('styledata', aplicar);
    }, [callarPuntosDeInteres, mapaMontado]);

    const cieloRef = useRef(null);
    const resolucionRef = useRef(null);
    useEffect(() => {
        const map = mapRef.current;
        // Sin cielo solo en un teléfono ANTIGUO (`EQUIPO_ANTIGUO`): son tres
        // lienzos más. Antes también tras CUALQUIER pérdida de lienzo en 3
        // días, y como la fábrica de miniaturas también las anotaba, en un
        // iPhone 13 las nubes no salían nunca (reportado; pedido: "te permito
        // que sí estén").
        //
        // Y solo en el mapa GRANDE (`controles="completos"`): el cielo son
        // tres lienzos WebGL propios, creados al montarse aunque no se vean, y
        // el mapa chico del detalle los creaba también (medido: 6 contextos de
        // cielo en una vuelta mapa → detalle → mapa).
        if (!map || controles !== 'completos' || EQUIPO_ANTIGUO) return undefined;
        // La lluvia no se dibuja dentro de edificios ni puentes (al ras).
        const cielo = crearCielo(map, mapColors, {
            columnas: (lng, lat, lado, n) => columnasEnSuelo(map, lng, lat, lado, n),
            firmaSuelo: () => firmaMundoSuelo(map),
            // Con lluvia sobre el equipo, el riego se pone en pausa (y
            // vuelve al escampar): utils/riegoCapa3d.js::fijarLluvia.
            alLatir: (lluviaEn) => {
                const capa = capaRiegoRef.current;
                const c = capa?.centro?.();
                if (c) capa.fijarLluvia(lluviaEn(c.lng, c.lat));
            },
            alCambiarFondo: (propio) => {
                map.__cieloPropio = propio;
                cuandoEstiloUsable(map, () => aplicarCalidad(map, calidadEfectiva()));
            },
        });
        cieloRef.current = cielo;
        let grilla = null;
        const medir = () => {
            if (precipitacionMmRef.current != null) { cielo.fijarPrecipitacion(precipitacionMmRef.current); return; }
            if (!grilla) return;
            const c = map.getCenter();
            cielo.fijarPrecipitacion(muestraGrilla(grilla, c.lng, c.lat));
        };
        let vivo = true;
        // Con el tema industrial el cielo NO se dibuja (ni sus lienzos WebGL
        // trabajan): no casaba ni en claro ni en oscuro (reportado), y el
        // suelo negro con curvas ya es el fondo. Ajustes avanzados lo dice.
        const aplicarCielo = (p = preferenciasMapa()) => {
            cielo.fijarNubes(p.nubes);
            cielo.fijarActivo(p.cielo && estiloVisual() !== 'endfield');
        };
        const quitarEstilo = onCambioEstiloVisual(() => aplicarCielo());
        const quitarPref = onCambioPreferenciasMapa((p) => {
            aplicarCielo(p);
            // El raster de precipitación SIEMPRE: el cielo lo usa como textura
            // (tormentas donde el mes es lluvioso, casi nada donde es seco).
            if (p.cielo && !grilla) {
                obtenerCapaRaster('precipitacion').then((capa) => {
                    if (!vivo || !capa?.grid) return;
                    grilla = capa.grid;
                    cielo.fijarGrilla(grilla);
                    medir();
                }).catch(() => { /* sin dato: el cielo usa una lluvia media */ });
            }
            medir();
        });
        map.on('moveend', medir);
        return () => {
            vivo = false;
            quitarPref();
            quitarEstilo();
            map.off('moveend', medir);
            cielo.destruir();
            map.__cieloPropio = false;
            cieloRef.current = null;
        };
    }, [mapaMontado, controles]);
    useEffect(() => {
        if (precipitacionMm != null) cieloRef.current?.fijarPrecipitacion(precipitacionMm);
    }, [precipitacionMm]);
    // Cuántas esquinas había en el pintado anterior, para saber si esta vez se
    // AÑADIÓ una (y entonces pulsar) o fue un repintado por otra causa.
    const verticesPreviosRef = useRef(0);
    // Rótulos de las esquinas del trazado. Son marcadores DOM y no una capa
    // `symbol`, por el motivo largo que está junto a `pintarRotulosVertices`.
    const rotulosVerticeRef = useRef([]);
    // Rótulos de los LADOS del trazado (cuánto mide cada uno) — mismo
    // mecanismo que `rotulosVerticeRef`, ver `pintarRotulosAristas`.
    const rotulosAristaRef = useRef([]);
    // Qué polígono se encuadró ya, para no repetirlo en cada render.
    const encuadradoRef = useRef(null);

    // Capa de datos GIS (rasters): igual que estiloDosel, es una preferencia
    // que vive fuera de React (rasterCapaEstilo.js) pero aquí se necesita
    // como estado para disparar los efectos de más abajo cuando cambia.
    //
    // `interactive: false` la deja SIEMPRE apagada, sin suscribirse siquiera:
    // es la preferencia GLOBAL de la app (un solo interruptor, compartido por
    // el mapa principal, la leyenda y el menú de preferencias — mismo patrón
    // pub-sub que estiloDosel), así que CUALQUIER MapView montado la hereda
    // por igual. Un mini-mapa no interactivo (la miniatura de una tarjeta en
    // Mis Parcelas, MecateCard.jsx; el mapa de MecateDetalleModal.jsx) no
    // tiene ningún control para apagarla — reportado con captura: "al
    // aplicar el raster, el raster también se aplica en mis mecates". Esos
    // mini-mapas no son el lugar donde el usuario decidió ver esa capa.
    const [rasterCapa, setRasterCapa] = useState(() => (interactive ? obtenerRasterCapa() : RASTER_CAPA_APAGADA));
    useEffect(() => {
        if (!interactive) return undefined;
        return onCambioRasterCapa(setRasterCapa);
    }, [interactive]);
    // Para el `mousemove` del valor bajo el cursor (más abajo): ese listener
    // se registra UNA vez al montar, así que necesita leer el valor MÁS
    // RECIENTE de `rasterCapa` sin volver a suscribirse cada vez que cambia.
    // En un `useEffect`, no directo en el cuerpo del componente (a
    // diferencia de `onClickRef`/`baseLayerRef` de más abajo, que sí lo
    // hacen así): ese patrón dispara "Cannot access refs during render" —
    // aquí se evita a propósito, no hace falta repetirlo.
    const rasterCapaRef = useRef(rasterCapa);
    useEffect(() => { rasterCapaRef.current = rasterCapa; }, [rasterCapa]);
    // Al cambiar de capa (o llegar su grilla): la flotante se esconde (si no,
    // se quedaba con el valor de la anterior con el cursor quieto) y cada
    // banderita enseña el valor nuevo en su punto. La pone el efecto de las
    // banderitas, más abajo.
    const refrescarBanderasRef = useRef(null);
    // El valor bajo el cursor es un componente (ValorCapaCursor) que se
    // cuelga dentro del mapa con un portal: su ranura se crea una vez.
    const valorCursorRef = useRef(null);
    // Las "banderitas": valores fijados con clic o toque (ValorCapaCursor
    // fija); puede haber varias. `banderas` es lo que se pinta; `banderasVivas`
    // guarda el punto del mapa y la API de cada una (para seguir al mapa).
    const [banderas, setBanderas] = useState([]);
    const banderasVivas = useRef(new Map());
    // "Quitar todas las banderitas" de un toque (pedido): un control más de la
    // columna, solo con dos o más. Cada una se cierra con su animación.
    const [ranuraQuitarBanderas] = useState(() => {
        const div = document.createElement('div');
        div.className = 'maplibregl-ctrl maplibregl-ctrl-group banderas-ctrl';
        return div;
    });
    const variasBanderas = banderas.length >= 2;
    useLayoutEffect(() => {
        const esquina = mapRef.current?.getContainer().querySelector('.maplibregl-ctrl-bottom-right');
        if (!variasBanderas || !esquina) return undefined;
        esquina.prepend(ranuraQuitarBanderas);
        return () => ranuraQuitarBanderas.remove();
    }, [variasBanderas, ranuraQuitarBanderas]);
    const quitarBanderas = () => {
        for (const b of banderasVivas.current.values()) b.api?.ocultar();
    };
    const [ranuraValorCursor] = useState(() => document.createElement('div'));

    useEffect(() => {
        if (!containerRef.current) return;

        // Instrumentación de rendimiento, apagada salvo que se pida
        // (`localStorage.simdes_perf = '1'`). Ver utils/perfLog.js.
        const tPerfMontaje = performance.now();
        const tPerfBuildStyle0 = performance.now();
        const estiloInicial = buildStyle(
            terrain, baseLayer, doselVisible, obtenerEstiloDosel(),
            interactive ? obtenerRasterCapa() : RASTER_CAPA_APAGADA, usarLocalCiudad3D,
        );
        perf(`[perf][montaje] buildStyle=${(performance.now() - tPerfBuildStyle0).toFixed(1)}ms`);

        // SIN WebGL no hay mapa que crear, y sobre todo no hay que
        // intentarlo: `new maplibregl.Map(...)` lanza, y al lanzar durante el
        // montaje de un componente el error sube a React y se lleva la
        // pantalla entera —en bucle, porque el límite de error reintenta y
        // vuelve a fallar—. Ver utils/webglDisponible.js.
        if (sinWebgl) return undefined;

        let map;
        try {
            map = crearMapa();
        } catch (e) {
            // El contexto puede fallar aunque la comprobación dijera que sí:
            // otro mapa se llevó el último disponible, el controlador se cayó.
            // Se degrada igual que arriba en vez de tumbar la pantalla.
            console.warn('[mapa] no se pudo crear:', e);
            // Al servidor también: es justo lo que pasa cuando el navegador
            // deja de dar contextos (tope por página tras soltar mapas), y en
            // un teléfono no queda otro rastro.
            reportarFallo(interactive ? 'mapa: no se pudo crear' : 'miniatura: no se pudo crear', e,
                `${resumenCapacidad()} · pérdidas ${perdidasLienzo()}`);
            // Y que lo sepan los demás: la fábrica de miniaturas y el mapa del
            // detalle no tienen por qué repetir un intento que ya se sabe
            // perdido. Ver utils/webglDisponible.js.
            marcarSinWebgl();
            // Marcar el fallo es justo para lo que sirve el estado, y aquí no
            // hay cascada: pasa una vez, en la rama de error, y lo único que
            // provoca es pintar el aviso en lugar del lienzo.
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setSinWebgl(true);
            return undefined;
        }

        function crearMapa() {
        return new maplibregl.Map({
            container: containerRef.current,
            style: estiloInicial,
            center,
            zoom,
            minZoom,
            maxZoom,
            pitch,
            // Hasta 85° (MapLibre deja 60 por omisión): pedido, "inclinar la
            // cámara casi a nivel de suelo, que se deforme en el horizonte".
            // El cielo y la niebla de `aplicarCalidad` cierran el horizonte, y
            // los árboles eligen sus teselas por lo que ocupan en PANTALLA
            // (quadtree de utils/arbolesDatos.js), así que mirar lejos no
            // multiplica el trabajo.
            maxPitch: 85,
            bearing,
            // Los rótulos de los botones de MapLibre, en español.
            locale: {
                'NavigationControl.ResetBearing': 'Arrastra para girar el mapa; tócalo para volver al norte',
                'NavigationControl.ZoomIn': 'Acercar',
                'NavigationControl.ZoomOut': 'Alejar',
            },
            maxBounds,
            interactive,
            // Teselas fuera de vista: ver NIVELES_CACHE_TESELAS.
            maxTileCacheZoomLevels: NIVELES_CACHE_TESELAS,
            // Sin esto el relieve 3D se ve dentado en los bordes (silueta del
            // terreno, sombra del hillshade) al inclinar la cámara. Cuesta algo
            // de GPU, pero en un mapa centrado en terreno vale la pena. En
            // MapLibre GL v5 va anidado en canvasContextAttributes, no como
            // opción de nivel superior (ahí se ignora silenciosamente).
            // En táctiles, el lienzo a DPR 2 como mucho (lo que hacen Mapbox y
            // Google Maps): un teléfono a DPR 3 dibujaba 2.25 veces los
            // píxeles de DPR 2 con MSAA encima, con edificios, árboles y
            // puentes 3D. Reportado: "siento un poco de lentitud". A esa
            // densidad el suavizado ya no se distingue y se apaga (arriba).
            pixelRatio: relacionPixeles(),
            canvasContextAttributes: {
                // Sin suavizado cuando el navegador solo concede el contexto
                // básico. Pedir el bueno ahí es que no te den ninguno: un
                // mapa con los bordes dentados se usa, uno que no existe no.
                antialias: !webglSoloBasico() && !(esTactil() && relacionPixeles() >= 2),
                // Leer el lienzo con `toDataURL` exige que el navegador NO
                // deseche el buffer tras pintar. Cuesta rendimiento, así que
                // solo lo pide quien de verdad va a capturar: la fábrica de
                // miniaturas (utils/miniaturasParcela.js). El mapa normal
                // sigue igual.
                // Y sin conservar el buffer: es lo más caro de la lista y en
                // un renderizador por software se nota. Se pierden las
                // miniaturas de las tarjetas, que ya no se podrían capturar
                // de todos modos con esta configuración.
                preserveDrawingBuffer: capturable && !webglSoloBasico(),
            },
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
        }

        mapRef.current = map;
        onCreadoRef.current?.(map);
        // Hasta ~60-72 cuadros por segundo al moverse, no uno por refresco de
        // una pantalla de 120-144 Hz. Ver utils/topeCuadros.js.
        toparCuadros(map);
        // Sin cascadas de cuadros en reposo (utils/topeCuadros.js).
        colocarCompletoEnReposo(map);
        // Resolución dinámica en los mapas que se manejan (no en miniaturas):
        // menos píxeles cuando la GPU no da (utils/resolucionDinamica.js).
        // Con la calidad "Detallada" elegida a mano, siempre la nativa.
        if (controles !== 'ninguno') {
            resolucionRef.current = seguirResolucion(map, {
                gpu: gpuEfectiva(),
                tactil: esTactil(),
                perdidas: perdidasLienzo,
                fija: () => obtenerCalidadVisual() === 'detallado',
                alCambiar: (r) => perf(`[perf][resolución] ${r}x (${Math.round(map.getContainer().clientWidth * r)}×${Math.round(map.getContainer().clientHeight * r)} px)`),
            });
        }
        // Íconos lejanos fuera con la cámara al ras (utils/simbolosCercanos.js).
        seguirCercania(map);
        // Orden de capas: toda capa que se añade (árboles, riego, mecates,
        // malla, rótulos…) va al final por defecto, así que lo que tapaba a
        // qué dependía del orden en que corrían los efectos — los árboles
        // quedaban encima de las bombas. Tras cada alta se reacomoda, una vez
        // por tanda. Ver utils/ordenCapas.js.
        {
            const altaOriginal = map.addLayer.bind(map);
            let pendiente = false;
            map.addLayer = (capa, antesDe) => {
                const r = altaOriginal(capa, antesDe);
                if (!pendiente) {
                    pendiente = true;
                    queueMicrotask(() => { pendiente = false; if (mapaVivo(map)) acomodarCapas(map); });
                }
                return r;
            };
            map.on('style.load', () => acomodarCapas(map));
        }
        // Qué está trayendo el mapa, en una línea en la esquina de abajo a la
        // izquierda (ver utils/cargaMapa.js: la única esquina libre, y solo
        // cuando el trabajo tarda de verdad).
        soltarCargaRef.current = seguirCargaDelMapa(map);
        setMapaMontado((n) => n + 1);
        // Traza (perfLog).
        perf(`[perf][montaje] new maplibregl.Map=${(performance.now() - tPerfMontaje).toFixed(1)}ms`);

        // ── El pulso ────────────────────────────────────────────────────
        //
        // Las trazas de arriba cuentan SUCESOS ("este chunk tardó 244 ms").
        // El pulso cuenta el ESTADO: fotogramas por segundo, resolución real
        // del lienzo, bloqueos del hilo principal, cuántos workers de
        // vegetación hay y cuántos chunks llevan en vuelo, memoria y red.
        // Un renglón cada cinco segundos, que es lo que se puede leer.
        //
        // Sólo el mapa GRANDE lo arranca: con las miniaturas montadas habría
        // cuatro pulsos midiendo el mismo aparato y contándose los cuadros
        // unos a otros. `interactive` es la señal de "este es el mapa de
        // verdad" que ya usan otras decisiones de este archivo.
        // Cuánto tarda cada cuadro de MapLibre en el hilo principal (subir
        // teselas y búferes, dibujar capas): con él, el pulso reparte cada
        // tirón entre el mapa y nuestras capas (ver `atribuir` en perfLog.js).
        // `_render` es interno de MapLibre, por eso solo con la
        // instrumentación encendida y comprobando que exista.
        //
        // Y POR DENTRO: en los logs del usuario `mapa` llegaba a p50 91 ms y los
        // tirones decían "sin atribuir". Se desglosa el cuadro en colocación de
        // rótulos (`_updatePlacement`), actualización de teselas
        // (`_updateSources`) y dibujo por capa (`painter.renderLayer`, en
        // `mapa·capas`, las más caras primero); y aparte `mapa·mensajes`, lo
        // que cuesta en el hilo principal deserializar lo que devuelven los
        // workers de MapLibre (fuera del cuadro: era parte del "sin atribuir").
        // El pintor y el estilo se vuelven a envolver si MapLibre los rehace
        // (contexto WebGL restaurado, `setStyle`).
        if (interactive && PERF_ACTIVO && typeof map._render === 'function') {
            const renderOriginal = map._render.bind(map);
            const porCapa = new Map();
            let msColocacion = 0;
            let msFuentes = 0;
            const cronometrar = (obj, metodo, anotar) => {
                const original = obj[metodo];
                if (typeof original !== 'function') return;
                obj[metodo] = function medido(...args) {
                    const t0 = performance.now();
                    try { return original.apply(this, args); } finally { anotar(performance.now() - t0, args); }
                };
            };
            const instrumentar = () => {
                const { painter, style } = map;
                if (painter && !painter.__simdesMedido) {
                    painter.__simdesMedido = true;
                    cronometrar(painter, 'renderLayer', (ms, [, , capa]) => {
                        if (capa?.id) porCapa.set(capa.id, (porCapa.get(capa.id) ?? 0) + ms);
                    });
                }
                if (style && !style.__simdesMedido) {
                    style.__simdesMedido = true;
                    cronometrar(style, '_updatePlacement', (ms) => { msColocacion += ms; });
                    cronometrar(style, '_updateSources', (ms) => { msFuentes += ms; });
                    for (const actor of style.dispatcher?.actors ?? []) {
                        cronometrar(actor, 'receive', (ms) => { if (ms > 0.2) perfEvento('mapa·mensajes', ms); });
                    }
                }
            };
            map._render = (t) => {
                instrumentar();
                const t0 = performance.now();
                const r = renderOriginal(t);
                const total = performance.now() - t0;
                let msCapas = 0;
                for (const v of porCapa.values()) msCapas += v;
                perfEvento('mapa', total, {
                    'ms capas': msCapas, 'ms colocación': msColocacion, 'ms fuentes': msFuentes,
                });
                if (porCapa.size) perfEvento('mapa·capas', null, Object.fromEntries(porCapa));
                porCapa.clear();
                msColocacion = 0;
                msFuentes = 0;
                return r;
            };
        }
        const pararPulso = interactive
            ? iniciarPulso(() => {
                const lienzo = mapaVivo(map) ? map.getCanvas() : null;
                return {
                    ancho: lienzo?.width ?? null,
                    alto: lienzo?.height ?? null,
                    pool: estadoDelPool(),
                    usosuelo: resumenUsoSuelo(),
                    memoria: resumenMemoriaArboles(),
                    capacidad: resumenCapacidad(),
                    arboles: capaArbolesRef.current?.cuantosArboles?.() ?? null,
                    contextosPerdidos: capaArbolesRef.current?.contextosPerdidos?.() ?? null,
                };
            }, map.painter?.context?.gl ?? null, async () => {
                // Cada 30 s: dónde están guardados los datos y cuánto ocupan.
                const [descargas, arboles] = await Promise.all([resumenDescargas(), estadoCachePersistente()]);
                return [
                    descargas,
                    `árboles precargados (IndexedDB) ${arboles.entradas}/${arboles.tope} chunks · ${formatoBytes(arboles.bytes)}`,
                    `memoria hilo principal: ${resumenMemoriaArboles()}, ${resumenMemoriaRelieve()}`,
                    `MapLibre: ${mapaVivo(map) ? resumenTeselasMapLibre(map) : 'mapa retirado'}`,
                    `workers: ${resumenMemoriaWorkers() || 'sin crear'}`,
                ].join('\n  ');
            })
            : null;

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

        // ── Qué controles monta cada mapa ──────────────────────────────
        //
        // `navControl` los traía TODOS o ninguno, y eso está mal en los
        // mini-mapas: el buscador de lugares y las capas de datos GIS son
        // herramientas del mapa grande —donde se busca un sitio y se estudia
        // el territorio—, no del recuadro donde se mira UNA parcela que ya
        // está encuadrada. Se reportó: "en el hub del mapa de ver detalles
        // hay más herramientas como el buscador o las capas, lo cual no tiene
        // sentido porque eso pertenece al mapa".
        //
        // En un mini-mapa hacen falta tres cosas y solo tres: mover el
        // ángulo, acercar y alejar, y cambiar entre foto, relieve y edificios.
        // Las tres primeras son un `NavigationControl`; la última, el
        // selector de capa base.
        const juegoCompleto = controles === 'completos';
        // Mapa nuevo, lista nueva. Sin esto, cada remonte (un cambio de
        // pantalla, o el contexto WebGL perdido) apilaba aquí los controles
        // del mapa anterior, que ya no son de nadie.
        ctrlsCapaRef.current = [];
        if (controles !== 'ninguno') {
            if (onBaseLayerChangeRef.current) {
                baseCtrlRef.current = new BaseLayerControl(
                    () => baseLayerRef.current,
                    (value) => onBaseLayerChangeRef.current?.(value),
                );
                map.addControl(baseCtrlRef.current, esquinaDeCapas());
                ctrlsCapaRef.current.push(baseCtrlRef.current);
            }
            navCtrlRef.current = new NavegacionControl();
            map.addControl(navCtrlRef.current, esquinaDelNav());

            // ── Vegetación: en TODOS los mapas ──────────────────────────
            //
            // Estaba dentro de `if (juegoCompleto)`, o sea solo en el mapa
            // grande. El del detalle de parcela (`controles="basicos"`)
            // heredaba el estado pero no tenía con qué cambiarlo, y eso es
            // lo que hacía sentir el ajuste inconsistente.
            //
            // Fuera del juego completo se quedan las herramientas que SÍ son
            // del mapa grande: buscar un lugar, las capas de datos GIS y la
            // ubicación. Esas no se heredan, como se pidió.
            //
            // El botón de relieve 3D (`maplibregl.TerrainControl`) se quitó
            // de aquí por completo — pedido explícito: el relieve 3D real
            // (`map.setTerrain()`) queda desactivado en todas partes, así
            // que un botón para encenderlo ya no tiene nada que hacer. El
            // hillshade (el sombreado que sigue dando la impresión de
            // relieve) no se controla con un botón, siempre está.

            // La vegetación, en TODOS los mapas con controles —no solo en
            // el grande—. Va con los de capa: cambia lo que se VE, no la
            // cámara.
            const ctrlDosel = new DoselControl();
            map.addControl(ctrlDosel, esquinaDeCapas());
            ctrlsCapaRef.current.push(ctrlDosel);

            // ── DÓNDE ESTOY, y un botón para ir ahí ────────────────────
            //
            // Era lo que faltaba: el mapa podía abrir cerca de tu municipio,
            // pero una vez dentro no había forma de volver a tu posición ni
            // nada que dijera dónde estás. Encuadrar bien una parcela es
            // mucho más fácil viendo tu propio punto que a ciegas.
            //
            // El control de MapLibre hace las dos cosas: pinta el punto con
            // su círculo de precisión y centra al pulsarlo. Se usa el suyo y
            // no uno propio porque el punto tiene que moverse con la cámara
            // en el mismo cuadro que el resto del mapa — un marcador de HTML
            // encima va siempre un fotograma por detrás y se nota al girar.
            //
            // `trackUserLocation` deja el punto vivo mientras se camina, que
            // es como se marca una parcela: andando por el lindero.
            if (juegoCompleto) {
            const geolocalizar = new maplibregl.GeolocateControl({
                positionOptions: {
                    // Sin precisión alta, igual que en utils/permisoUbicacion.js
                    // y por lo mismo: un escritorio no tiene GPS y pedirla lo
                    // deja esperando un arreglo que no llega.
                    enableHighAccuracy: false,
                    timeout: 10_000,
                    maximumAge: 60_000,
                },
                trackUserLocation: true,
                showUserLocation: true,
                showAccuracyCircle: true,
            });
            map.addControl(geolocalizar, 'bottom-right');
            geolocalizar.on('geolocate', (e) => {
                const c = e?.coords;
                if (c) onGeolocalizadoRef.current?.([c.longitude, c.latitude]);
            });
            // ── Deshabilitado DE ENTRADA si la ubicación está denegada ──
            //
            // Reportado: "sale accesible, lo presiono y se deshabilita
            // porque en mi dispositivo no tengo permitido usar ubicación;
            // la app ya debe detectar esos permisos y deshabilitarse sola".
            // MapLibre solo se entera al fallar el primer intento. Con la
            // Permissions API (la misma que usa `consultarPermiso`, sin
            // abrir ningún diálogo) se sabe antes de pintar el botón — y
            // se sigue el cambio, por si el usuario lo concede después
            // desde los ajustes del navegador.
            const reflejarPermiso = (estado) => {
                const btn = geolocalizar._geolocateButton;
                if (!btn) return;
                const denegado = estado === ESTADO_UBICACION.DENEGADO || estado === ESTADO_UBICACION.NO_DISPONIBLE;
                btn.disabled = denegado;
                btn.setAttribute('aria-disabled', String(denegado));
                btn.title = denegado
                    ? 'Ubicación no permitida en este dispositivo'
                    : 'Encontrar mi ubicación';
                btn.setAttribute('aria-label', btn.title);
            };
            consultarPermiso().then(reflejarPermiso).catch(() => {});
            if (navigator.permissions?.query) {
                navigator.permissions.query({ name: 'geolocation' })
                    .then((p) => { p.onchange = () => consultarPermiso().then(reflejarPermiso); })
                    .catch(() => {});
            }
            // Se agrega AL FINAL a propósito: MapLibre apila cada control
            // nuevo ARRIBA de los anteriores en una esquina (por eso
            // `ctrlDosel`, aunque se agrega después de NavigationControl,
            // ya aparece por encima de él) — así este queda el más visible
            // de la columna, tal como se pidió.

            const ctrlCapas = new RasterCapaControl(() => onAbrirCapasRef.current?.());
            map.addControl(ctrlCapas, esquinaDeCapas());
            ctrlsCapaRef.current.push(ctrlCapas);

            // El buscador, DENTRO del juego completo.
            //
            // Estaba fuera del `if`, así que se añadía también a los
            // mini-mapas: buscar un lugar no tiene sentido en un recuadro
            // que ya enseña UNA parcela encuadrada. Se pidió explícitamente
            // que ahí solo hubiera zoom, ángulo y capa base, y aun así
            // seguía saliendo — porque el `if` cerraba una línea antes.
            //
            // El buscador se agrega ÚLTIMO de todos: es la acción nueva y la
            // que más se va a usar de entrada, así que queda arriba del todo
            // de la columna — mismo razonamiento que el comentario de arriba.
            // En pantalla ancha va ARRIBA A LA IZQUIERDA, a la altura de
            // "Marcar parcela" (que vive al final de esa misma franja): buscar
            // dónde estás y marcar la parcela son las dos entradas al mapa y se
            // leen como un par en los extremos de la misma línea.
            //
            // Se decide en la ESQUINA de MapLibre y no con CSS: el control
            // acaba dentro del contenedor de su esquina, que ya está
            // posicionado, así que un `position: absolute` desde fuera lo
            // reposiciona contra ese contenedor y no contra el mapa (probado:
            // se quedaba abajo a la derecha).
            //
            // En móvil se queda en la columna de la derecha: arriba competiría
            // con los chips de coordenadas, que ahí ocupan todo el ancho.
            // MISMA condición que el armazón (utils/armazon.js), no una media
            // query aparte: con el zoom de página el viewport encoge, aquella
            // dejaba de cumplirse y el buscador se bajaba solo a la esquina
            // inferior mientras el raíl seguía arriba.
            //
            // Se guarda la instancia porque esto NO es una decisión de una vez:
            // la esquina hay que rehacerla al girar (ver el efecto de más
            // abajo). Sin eso, un mapa creado en vertical se quedaba con el
            // buscador abajo a la derecha para siempre, apilado bajo el botón
            // de dosel — que es como se veía tumbado.
            buscadorCtrlRef.current = new BuscadorControl(() => onAbrirBuscadorRef.current?.());
            esquinaBuscadorRef.current = esArmazonAncho() ? 'top-left' : 'bottom-right';
            map.addControl(buscadorCtrlRef.current, esquinaBuscadorRef.current);
            }
        }

        // Agrega (o vuelve a agregar) las capas custom de Three.js. Aparte
        // de la función porque hace falta DOS veces: al montar y al
        // recuperar el contexto WebGL perdido (ver el 'webglcontextrestored'
        // más abajo) — MapLibre NO las restaura solo. Lo dice tal cual en su
        // propia consola: "Custom layer with id '...' cannot be restored
        // after WebGL context loss. You will need to re-add it manually
        // after context restoration." Cada capa (arbolesCapa3d.js,
        // lluviaCapa3d.js) tenía su PROPIO manejador de
        // 'webglcontextlost'/'webglcontextrestored' sobre el lienzo —
        // pensado para reconstruir sus recursos de GL— pero MapLibre quita
        // la capa (y llama a su onRemove, que desengancha esos mismos
        // manejadores) ANTES de que el evento de recuperación llegue a
        // dispararlos: nunca llegaban a correr (verificado: la lluvia se
        // quedaba con la posición de las gotas bien calculada pero sin
        // volver a pintar ni una sola vez tras perder el contexto, aunque el
        // código de recuperación de la propia capa estuviera bien). Por eso
        // el reintento tiene que vivir AQUÍ, un nivel arriba, donde sí se
        // sabe cuándo la capa desapareció de verdad.
        // Separadas a propósito (dos funciones, no una) — árboles y lluvia
        // son features independientes que solo comparten el momento en que
        // se enganchan (montaje / recuperación de contexto WebGL), no
        // lógica ni estado entre sí. Cada una se puede leer, tocar o quitar
        // sin pasar por la otra.
        const agregarCapaArboles = () => {
            if (!terrain) return;
            // Capa de copas 3D: presente desde el montaje pero VACÍA
            // (0 instancias) mientras no toque poblarla. Es más simple y
            // más robusto que añadirla y quitarla según el modo — el
            // efecto de más abajo decide cuándo tiene árboles y cuándo no.
            capaArbolesRef.current = crearCapaArboles(map, { sinAnimacion: !animarArboles });
            // El anillo a aplastar puede haberse decidido ANTES de que la
            // capa exista —en el detalle de la parcela el polígono llega
            // con el primer render y la capa solo cuando carga el estilo—,
            // y entonces la orden se perdía y los árboles se quedaban de
            // pie encima de la parcela. Se reaplica al montarla.
            if (anilloAplastarRef.current || claroEquipoRef.current) {
                capaArbolesRef.current.aplastarDentroDe(
                    anilloAplastarRef.current, claroEquipoRef.current);
            }
            // Mismo motivo: el volumen (tronco/sombra/sprite, ver
            // ajustarDetallePorInclinacion) también depende de que la capa
            // YA exista, y esto se crea DENTRO de un handler de 'load' —
            // el otro handler de 'load' que llama a ajustarDetallePorInclinacion
            // (más abajo, `alInclinar`) puede correr antes o después de este
            // según el orden de registro, y confiar en eso es frágil. Se
            // aplica aquí, de una vez, con el pitch que YA tenga la cámara en
            // este instante — si no, la capa nace "de pie" (volumen sin
            // inicializar) y se queda así hasta el primer gesto de cámara,
            // reportado tal cual: "sí sigue la cámara [en bearing] pero no se
            // inclina para mirar hacia arriba, está incompleto".
            // `?.()` sobre el MÉTODO, no solo sobre la capa: el motor de
            // árboles de producción no trae `ajustarDetallePorInclinacion`
            // (su detalle por inclinación va por otro camino), así que un
            // `capa?.metodo(...)` seguiría lanzando TypeError — el `?.` de
            // ahí solo cubre que la capa sea nula, no que le falte el método.
            capaArbolesRef.current.ajustarDetallePorInclinacion?.(map.getPitch());

            // ── Y AHORA sí, a colocar los árboles ──────────────────────
            //
            // Esta es la carrera que dejaba el terreno pelado, y explica
            // todos los síntomas que se venían reportando por separado.
            //
            // El efecto que coloca la vegetación corre al MONTAR el
            // componente. Esta capa se crea en el 'load' del mapa, que llega
            // después. Así que aquel efecto encontraba `capaArbolesRef` en
            // nulo, salía por su primera guarda —avisando de que no habrá
            // vegetación— y NADIE volvía a llamarlo: ni al crearse la capa,
            // porque no se avisaba, ni por su cuenta.
            //
            // Con la cámara quieta eso es definitivo: el terreno se queda
            // pelado hasta que el usuario mueve el mapa, que es lo que
            // dispara el siguiente remuestreo. De ahí "no cargan hasta que
            // interactúo", y de ahí que apareciera y desapareciera según por
            // dónde se entrara — llegar por una redirección deja el mapa
            // quieto, y entrar navegando a mano suele moverlo.
            //
            // Los arreglos anteriores tapaban vías concretas —el reintento
            // cuando llega el terreno, el remuestreo al despertar de una
            // pausa— y ninguno cubría esta, que es la de siempre.
            remuestrearRef.current?.();
        };

        const agregarCapaLluvia3D = () => {
            // Descartada — ver LLUVIA_HABILITADA en utils/lluviaEstilo.js.
            // Ninguna línea de abajo corre mientras esté en `false`: ni se
            // construye `CapaLluvia3D` (Three.js, geometría compartida,
            // manejadores de WebGL) ni se añade al mapa.
            if (!LLUVIA_HABILITADA) return;
            // Lluvia decorativa (mitad "en el suelo" — ver utils/lluviaCapa3d.js
            // y utils/lluviaModo.js para la otra mitad, en pantalla).
            // SIEMPRE se agrega, a diferencia de la de árboles: no depende de
            // `terrain`. Empieza sin llover (`establecerActivo`/
            // `establecerPrecipitacion` deciden si de verdad hay algo que
            // animar) y el efecto de más arriba la actualiza si el prop llega
            // después del montaje.
            capaLluviaRef.current = crearCapaLluvia(map);
            capaLluviaRef.current.establecerPrecipitacion(precipitacionMmRef.current);
            capaLluviaRef.current.establecerActivo(lluvia3dActivaRef.current);
        };

        const agregarCapaPuentes = () => {
            // Puentes 3D (utils/puentesCapa3d.js). Nace oculta; el efecto
            // [baseLayer] la enciende solo en Ciudad 3D, y le pasa el pitch
            // actual para que no arranque "de pie" en vista de pájaro.
            const c = mapColors();
            capaPuentesRef.current = crearCapaPuentes(map, {
                concreto: c.ciudadPuenteConcreto, peatonal: c.ciudadPuentePeatonal,
                madera: c.ciudadPuenteMadera, rodamiento: c.ciudadCalle,
            });
            capaPuentesRef.current.setVisible(baseLayerRef.current === BASE_LAYERS.CIUDAD3D);
            capaPuentesRef.current.ajustarVolumen(map.getPitch());
        };

        const agregarCapasCustom = () => {
            agregarCapaArboles();
            agregarCapaLluvia3D();
            agregarCapaPuentes();
        };

        map.on('load', () => {
            // Traza (perfLog): desde que se creó `new maplibregl.Map` hasta que
            // dispara 'load' (estilo + fuentes iniciales resueltos) — si el
            // atasco reportado está aquí, es carga de red/estilo, no dibujo.
            perf(`[perf][montaje] evento 'load'=${(performance.now() - tPerfMontaje).toFixed(1)}ms desde new Map`);
            // El relieve se ENCIENDE aquí solo si la preferencia lo pide.
            //
            // El relieve 3D real (`map.setTerrain()`, el mesh que inclina el
            // terreno) queda DESACTIVADO en todas partes — pedido explícito.
            // `terrain` (la prop) solo decide si el estilo trae la FUENTE
            // del DEM (para el hillshade, ver 'hillshade' más abajo y
            // buildStyle) — eso sí se mantiene: el sombreado por pendiente
            // sigue dando la impresión de relieve sobre el mapa PLANO, sin
            // que el terreno esté literalmente inclinado. `setTerrain(null)`
            // explícito y no solo "no llamarlo": con la fuente en el estilo,
            // MapLibre puede dar el terreno por activo solo, así que decir
            // lo que se quiere sale más barato que confiar en la ausencia.
            if (terrain) map.setTerrain(null);
            agregarCapasCustom();
            registrarIconosPoi(map, paletaPoi()); // ver utils/poiIconos.js — idempotente, seguro llamar de nuevo abajo
            registrarIconosHistoricos(map, mapColors().ciudadHistorico, mapColors().ciudadCalle, mapColors().shade);
            registrarIconosInfraestructura(map, mapColors().ciudadInfraestructura, mapColors().ciudadCalle, mapColors().shade);
            onReadyRef.current?.(map);
        });

        // Respaldo contra la condición de carrera real de las insignias de
        // POI — ver el comentario grande de manejarIconoPoiFaltante en
        // utils/poiIconos.js. Sin esto, el registro anticipado de arriba
        // (registrarIconosPoi en 'load') puede llegar tarde para tiles que
        // el worker de MapLibre ya procesó, dejándolos sin ícono para
        // siempre. Con este manejador, ESE tile en particular sí se
        // corrige — MapLibre reintenta el layout del símbolo apenas la
        // imagen queda disponible por esta vía. Una sola suscripción para
        // toda la vida del mapa (no dentro de 'load'/'webglcontextrestored'
        // — MapLibre ya deduplica el propio evento por id, así que
        // suscribirse una vez basta).
        map.on('styleimagemissing', (e) => {
            manejarIconoPoiFaltante(map, e.id, paletaPoi());
            manejarIconoHistoricoFaltante(map, e.id, mapColors().ciudadHistorico, mapColors().ciudadCalle, mapColors().shade);
            manejarIconoInfraestructuraFaltante(map, e.id, mapColors().ciudadInfraestructura, mapColors().ciudadCalle, mapColors().shade);
        });

        // Ver el comentario de `estadoLienzo`. Se registra aquí y no en la
        // capa: MapLibre quita las capas custom ANTES de que el evento llegue
        // a dispararse en ellas, así que este nivel es el único que se entera.
        // ── Y si fue A PROPÓSITO, que lo diga ───────────────────────────
        //
        // "WebGL context was lost" aparece en la consola por DOS motivos que
        // no tienen nada que ver, y la línea es idéntica en los dos:
        //
        //   · `map.remove()` llama adrede a `WEBGL_lose_context.loseContext()`
        //     para soltar la memoria de la tarjeta. Pasa al desmontar una
        //     miniatura, al cerrar un modal con mapa, con StrictMode en
        //     desarrollo y en cada cambio de página. Es limpieza, no un fallo.
        //   · La tarjeta lo perdió de verdad (presión de memoria de GPU, el
        //     controlador reiniciando). Eso SÍ importa.
        //
        // Sin distinguirlos, cada vez que aparece hay que volver a
        // investigarlo desde cero — ya ha pasado tres veces. `map.__desmontando`
        // lo pone el propio desmontaje justo antes de `map.remove()`, así que
        // aquí se sabe de cuál de los dos se trata y se dice en el registro.
        map.on('webglcontextlost', () => {
            if (map.__desmontando) {
                perf('[perf][lienzo] contexto WebGL soltado a propósito por map.remove() — limpieza, no un fallo');
                return;
            }
            perf('[perf][lienzo] ⚠ contexto WebGL PERDIDO de verdad (no fue map.remove): la tarjeta lo soltó sola');
            // Se anota (las cargas siguientes dibujan con menos: ver
            // `anotarPerdidaLienzo`) y se cuenta al servidor con lo que hace
            // falta para entenderlo, porque en el teléfono no queda rastro.
            //
            // SOLO si es un mapa que se maneja. La fábrica de miniaturas
            // (interactive=false) pierde el suyo cuando hay presión y se
            // rehace sola; anotarla castigaba durante 3 días al mapa grande
            // (resolución ×0.6, sin nubes) por algo que no le pasó a él
            // (registrado en producción 2026-10-06: lienzo 400×300 en /Parcelas).
            if (interactive) anotarPerdidaLienzo();
            const lienzoGl = map.getCanvas();
            reportarFallo(interactive ? 'mapa: lienzo WebGL perdido' : 'miniatura: lienzo WebGL perdido', new Error(
                `lienzo ${lienzoGl.width}×${lienzoGl.height} a ${map.getPixelRatio?.() ?? '?'}x`
                + ` (dpr ${window.devicePixelRatio}), zoom ${map.getZoom().toFixed(1)} pitch ${Math.round(map.getPitch())}`,
            ), resumenCapacidad());
            setEstadoLienzo('recuperando');
            clearTimeout(esperaLienzoRef.current);
            esperaLienzoRef.current = setTimeout(() => {
                // Si el navegador no lo devolvió, se rehace el mapa SOLO —ya
                // con la resolución rebajada por la pérdida anotada— antes de
                // pedirle al usuario que toque un botón. Dos veces por sesión
                // como mucho: si sigue cayéndose, que lo decida él.
                if (onReintentarRef.current && reintentosLienzo < 2) {
                    reintentosLienzo += 1;
                    perf(`[perf][lienzo] rehaciendo el mapa solo (intento ${reintentosLienzo})`);
                    onReintentarRef.current();
                    return;
                }
                setEstadoLienzo('perdido');
            }, MS_ESPERA_LIENZO);
        });

        // Ver el comentario de `agregarCapasCustom` de arriba. La capa de
        // trazado (trazadoCapa3d.js) NO se recrea aquí: es de alta perezosa
        // (el propio efecto de trazado, más abajo, la crea la primera vez
        // que hay algo que pintar) — basta con soltar la referencia vieja
        // (ya inútil, MapLibre la quitó) para que ese efecto la note
        // ausente y la vuelva a crear en su próximo pintado.
        const alRestaurarEstilo = () => {
            agregarCapasCustom();
            // Las imágenes de estilo (sprite/addImage, incluidos los íconos
            // de POI) SÍ suele restaurarlas MapLibre solo tras perder el
            // contexto WebGL — a diferencia de las capas custom de arriba,
            // que la propia consola de MapLibre avisa que NO restaura. Se
            // llama de todos modos, por las dudas: es idempotente
            // (`hasImage`), así que si ya estaban no hace nada de más.
            registrarIconosPoi(map, paletaPoi());
            registrarIconosHistoricos(map, mapColors().ciudadHistorico, mapColors().ciudadCalle, mapColors().shade);
            registrarIconosInfraestructura(map, mapColors().ciudadInfraestructura, mapColors().ciudadCalle, mapColors().shade);
            capaTrazadoRef.current = null;
        };

        map.on('webglcontextrestored', () => {
            perf('[perf][montaje] webglcontextrestored: reagregando capas custom');
            clearTimeout(esperaLienzoRef.current);
            setEstadoLienzo('bien');
            // Al restaurar, MapLibre rehace el estilo con `setStyle` y dispara
            // este evento ANTES de que termine de cargar: `addLayer` ahí lanza
            // "Style is not done loading" y árboles, lluvia y puentes no
            // volvían nunca (reproducido en el arnés de puentes con
            // WEBGL_lose_context). Se espera a que el estilo tenga sus capas.
            cuandoEstiloUsable(map, alRestaurarEstilo);
        });

        // El listener de 'zoomend' que reajustaba la exageración por tramo
        // de zoom se quitó de aquí: existía solo para el relieve 3D real
        // (`map.setTerrain()`), que ahora está desactivado en todas
        // partes — nada que reajustar.

        // ── El VOLUMEN de la ciudad, según la inclinación ───────────────
        //
        // AQUÍ, en el efecto de montaje, y no en uno propio: un efecto con
        // `[]` corre antes de que exista el mapa (`mapRef.current` todavía
        // es null) y no se vuelve a ejecutar nunca — comprobado con trazas,
        // cero llamadas. Antes de eso estuvo dentro del efecto de árboles,
        // que tiene sus propias salidas tempranas y tampoco lo registraba.
        // Dos sitios equivocados por el mismo motivo: colgarlo de algo que
        // podía no estar.
        //
        // Qué hace: mirando en picado, de un edificio solo se ve su planta,
        // y esa ya la pinta `ciudad3d-edificios-huella`. Así que el volumen
        // se aplasta contra el suelo y crece al inclinar, con la curva del
        // documento de liquid glass (entrada larga, salida corta, sin
        // overshoot) y respetando `prefers-reduced-motion`.
        let alturaOriginal = null;
        let volAplicado = null;
        let volAnim = 0;
        let volDestino = null;
        const aplicarVolumenCiudad = (v) => {
            if (!mapaVivo(map) || !map.getLayer('ciudad3d-edificios')) return;
            const val = Math.round(v * 100) / 100;
            if (val === volAplicado) return;
            volAplicado = val;
            // La expresión original se lee UNA vez del estilo: es una rampa
            // por zoom con varios `coalesce`, y reescribirla aquí serían dos
            // copias que se separan a la primera de cambio.
            if (alturaOriginal === null) {
                alturaOriginal = map.getPaintProperty(
                    'ciudad3d-edificios', 'fill-extrusion-height') ?? 0;
            }
            map.setPaintProperty('ciudad3d-edificios', 'fill-extrusion-height',
                val >= 0.999 ? alturaOriginal : escalarAltura(alturaOriginal, val));
        };
        const alInclinar = () => {
            if (!mapaVivo(map)) return;
            // Los ÁRBOLES tienen su propio `ajustarDetallePorInclinacion`
            // (arbolesCapa3d.js), con la MISMA fórmula/constantes/curva que
            // el volumen de edificios de aquí abajo — pero nadie lo llamaba:
            // se quedó huérfano al escribir esta versión para edificios, así
            // que tronco y sombra nunca se ajustaban con el pitch (bug real,
            // reportado). Se llama aparte (no comparte el `paso()` de abajo)
            // porque la capa ya trae su propia animación interna completa;
            // duplicar la lógica de easing aquí no aporta nada, y las dos
            // usan la misma fórmula así que no se notan como "dos cosas
            // separadas" pese a animar en paralelo.
            capaArbolesRef.current?.ajustarDetallePorInclinacion?.(map.getPitch());
            capaPuentesRef.current?.ajustarVolumen(map.getPitch());
            const meta = Math.min(1, Math.max(0,
                (map.getPitch() - PITCH_SIN_VOLUMEN)
                / (PITCH_VOLUMEN_PLENO - PITCH_SIN_VOLUMEN)));
            if (meta === volDestino) return;
            volDestino = meta;
            const sinMovimiento = typeof matchMedia === 'function'
                && matchMedia('(prefers-reduced-motion: reduce)').matches;
            if (sinMovimiento) { aplicarVolumenCiudad(meta); return; }
            const desde = volAplicado ?? meta;
            const dur = meta > desde ? 550 : 300;
            const t0 = performance.now();
            cancelAnimationFrame(volAnim);
            const paso = () => {
                const q = Math.min(1, (performance.now() - t0) / dur);
                aplicarVolumenCiudad(desde + (meta - desde) * (1 - (1 - q) ** 3));
                if (q < 1) volAnim = requestAnimationFrame(paso);
            };
            paso();
        };
        // Al montar también: si nadie mueve la cámara, el estado inicial
        // tiene que quedar puesto igual.
        map.on('load', alInclinar);
        map.on('move', alInclinar);

        map.on('click', (e) => {
            e.pieza = piezaEnRef.current?.(e.point) ?? null;
            onClickRef.current?.(e, map);
        });

        // La columna de controles se acomoda con animación (utils/hubAnimado.js).
        const soltarHub = animarHub(map.getContainer());
        // Y nunca se sale de su sitio: lo que no cabe, al botón de tres
        // rayas (utils/hubDesborde.js).
        const soltarDesborde = vigilarDesborde(map);

        return () => {
            soltarDesborde();
            soltarHub();
            cancelAnimationFrame(volAnim);
            pararPulso?.();
            clearTimeout(esperaLienzoRef.current);
            // Antes de `map.remove()`: sus `off` piden un mapa vivo, y lo
            // que quede marcado se da por terminado (si no, el mapa se va
            // con la etiqueta de "Trayendo…" puesta para siempre).
            soltarCargaRef.current?.();
            soltarCargaRef.current = null;
            // ANTES de `map.remove()`: lo que sigue suelta el contexto WebGL
            // a propósito, y el manejador de 'webglcontextlost' necesita
            // saber que fue esto y no la tarjeta rindiéndose.
            // En la INSTANCIA, no en un ref: el ref sobrevivía al mapa
            // siguiente (StrictMode, o rehacerlo dentro del mismo
            // componente) y entonces toda pérdida de verdad se tomaba por
            // limpieza — ni aviso ni recuperación (reproducido en el arnés).
            map.__desmontando = true;
            map.remove();
            mapRef.current = null;
            markerRef.current = null;
            capaArbolesRef.current = null;
            capaLluviaRef.current = null;
            capaPuentesRef.current = null;
            navCtrlRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Ocultar/mostrar la columna de controles "extra" en modo dibujo (ver el
    // comentario junto a la prop). Se buscan por clase en el DOM en vez de
    // guardar referencias a cada control al crearlos: son estáticos una vez
    // añadidos (ni se destruyen ni se recrean), así que consultarlos de
    // nuevo cada vez que cambia `ocultarControlesExtra` es tan barato como
    // guardar refs y no exige tocar el código que los añade en el montaje.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        const cont = map.getContainer();
        // Marca el modo trazado en el propio contenedor. Lo usa el CSS: mientras
        // se dibuja, los controles NO se reacomodan en pantalla baja (ver el
        // bloque de pantalla baja en MapView.css). Ahí quedan cuatro botones
        // contados y el panel de trazado manda en la composición, así que
        // acostarlos los movía de donde ya estaban bien puestos.
        cont.classList.toggle('mapa-en-dibujo', Boolean(enDibujo));
        // ── Nada de esto con el lienzo PRESTADO ─────────────────────────
        //
        // Son ajustes del mapa GRANDE mientras se traza (librar el panel de
        // trazado, esconder lo que sobra), escritos EN LÍNEA sobre los
        // controles — y los controles viajan con el lienzo. Al prestarlo al
        // asistente («Cómo riegas», «Marca tu pozo») se llevaban el
        // `margin-bottom` medido contra el panel del mapa grande (136 px
        // medidos en un recuadro de 307: el zoom flotando a media altura) y
        // el selector de capa base oculto. Como el margen depende de lo que
        // midiera el panel en ese instante, unas veces pasaba y otras no.
        // Reportado: "ese hub no está pegado; a veces pasa, luego no,
        // desaparecen elementos". Prestado, el CSS del mini-mapa manda solo;
        // al devolverlo, este efecto vuelve a correr (depende de
        // `portalDestino`) y lo reaplica.
        const limpiar = Boolean(ocultarControlesExtra) && !portalDestino;
        const visibilidad = limpiar ? 'none' : '';
        cont.querySelectorAll('.base-layer-ctrl, .raster-ctrl').forEach((el) => {
            el.style.display = visibilidad;
        });
        // El buscador se oculta SIEMPRE que se esté trazando, no solo cuando
        // hay que limpiar la pantalla por espacio (ver la prop `enDibujo`).
        cont.querySelectorAll('.buscador-ctrl').forEach((el) => {
            el.style.display = (limpiar || (enDibujo && !buscadorEnDibujo)) ? 'none' : '';
        });
        // Zoom + compás (lo único que queda) tenían el mismo anclaje fijo al
        // borde inferior que traían YA CON los demás controles encima —
        // ocultar esos otros no los reacomoda solo (cada `.maplibregl-ctrl-
        // group` es un bloque independiente, no una pila que se comprima).
        // Sin este empujón quedaban tapados por el panel de trazado
        // (TrazadoPanel: "Salir/Deshacer/Guardar") — ver utils/
        // elevarSobrePanel.js para el porqué de medir en vez de calcular.
        const columnaEsquina = cont.querySelector('.maplibregl-ctrl-bottom-right');
        elevarSobrePanel(columnaEsquina, limpiar ? topeTrazado : null);
    }, [ocultarControlesExtra, topeTrazado, enDibujo, buscadorEnDibujo, portalDestino]);

    // ── Valor de la capa de datos bajo el cursor, en vivo ────────────────
    //
    // Pedido explícito: "una especie de elemento flotante siguiendo el
    // mouse indicando el valor actual" — el mismo dato que ya se pinta como
    // color (utils/rasterCapaColor.js), leído en el punto exacto del
    // cursor en vez de mirado en el mapa.
    //
    // La grilla se cachea AQUÍ (un ref, no en cada `mousemove`):
    // `obtenerCapaRaster` ya cachea en memoria por su cuenta, pero seguiría
    // siendo una promesa que resolver, y un `mousemove` dispara docenas de
    // veces por segundo — nada de async en ese camino. Se resuelve UNA vez
    // por cambio de dimensión y se guarda ya lista.
    // Las grillas de TODAS las capas elegidas (las banderitas enseñan el
    // valor de cada una), por dimensión.
    const capaRasterActualRef = useRef(new Map());
    const clavesCapas = rasterCapa.activo ? rasterCapa.dimensiones.join(',') : '';
    useEffect(() => {
        const listas = new Map();
        capaRasterActualRef.current = listas;
        refrescarBanderasRef.current?.();
        if (!clavesCapas) return undefined;
        let cancelado = false;
        for (const dim of clavesCapas.split(',')) {
            obtenerCapaRaster(dim).then((capa) => {
                if (cancelado || !capa?.grid) return;
                listas.set(dim, capa);
                refrescarBanderasRef.current?.();
            });
        }
        return () => { cancelado = true; };
    }, [clavesCapas]);

    // Los elementos son dos ValorCapaCursor (su comentario dice cómo se
    // colocan, abren y cierran): la FLOTANTE sigue al ratón; la FIJA (la
    // banderita) se planta con clic o con el dedo y se quita con su ×. Aquí
    // solo se les pasa el valor del punto. Su ranura cuelga del mapa (debajo
    // de los controles); `e.point` es relativo a él.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return undefined;
        const cont = map.getContainer();
        // Dentro del mapa, debajo de sus controles y de todo lo que flota
        // encima (ValorCapaCursor.css).
        cont.appendChild(ranuraValorCursor);
        const tactil = () => window.matchMedia?.('(hover: none)').matches ?? false;

        // El punto del MAPA de cada una (no el de la pantalla): al moverse el
        // mapa se quedan pegadas a él (`alMoverMapa`).
        let anclaFlotante = null;
        let siguiente = 0;
        const ocultarFlotante = () => { anclaFlotante = null; valorCursorRef.current?.ocultar(); };

        // Los valores de las capas elegidas en un punto (uno por capa, en su
        // orden), o null si no hay ninguno (sin capa, grillas en camino, fuera
        // de Yucatán o celda sin dato).
        const datoEn = (lngLat) => {
            const estadoCapa = rasterCapaRef.current;
            if (!estadoCapa.activo || !dentroDeYucatan(lngLat.lng, lngLat.lat)) return null;
            const valores = [];
            for (const dim of estadoCapa.dimensiones) {
                const capa = capaRasterActualRef.current.get(dim);
                if (!capa) continue;
                const valor = muestraGrilla(capa.grid, lngLat.lng, lngLat.lat);
                if (valor == null) continue;
                const t = capa.max > capa.min ? (valor - capa.min) / (capa.max - capa.min) : 0.5;
                const [r, g, b] = colorEnRampa(dim, t, rampaIndRef.current);
                const d = dimensionPorId(dim);
                valores.push({
                    id: dim,
                    etiqueta: d.label,
                    valor: Math.round(valor * 10) / 10,
                    unidad: d.unidad,
                    color: `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`,
                });
            }
            return valores.length ? { valores } : null;
        };

        // Ratón encima: la flotante. Encima de la banderita se esconde (serían
        // dos iguales una sobre otra).
        const alMover = (e) => {
            if (tactil()) return;
            if (!rasterCapaRef.current.activo) { ocultarFlotante(); return; }
            const dato = datoEn(e.lngLat);
            if (!dato) { anclaFlotante = null; valorCursorRef.current?.sinDato(); return; }
            for (const b of banderasVivas.current.values()) {
                if (!b.api?.abierta()) continue;
                const q = map.project(b.lngLat);
                if (Math.hypot(q.x - e.point.x, q.y - e.point.y) < 24) { ocultarFlotante(); return; }
            }
            valorCursorRef.current?.mover(e.point, dato, cont);
            anclaFlotante = e.lngLat;
        };
        // Lo que enseña la banderita: los valores de las capas, o nada (solo
        // "Punto N").
        const datoBandera = (lngLat) => ({ valores: datoEn(lngLat)?.valores ?? [] });
        const plantar = (lngLat, punto) => {
            ocultarFlotante();
            siguiente += 1;
            const id = siguiente;
            banderasVivas.current.set(id, { lngLat, api: null });
            setBanderas((bs) => [...bs, { id, lngLat, inicio: { p: punto, dato: datoBandera(lngLat), cont } }]);
        };
        // Otra capa (o ninguna): cada banderita enseña lo de AHORA en su punto
        // (antes se quitaban todas, y con ellas las chinchetas).
        refrescarBanderasRef.current = () => {
            ocultarFlotante();
            for (const b of banderasVivas.current.values()) b.api?.cambiarDato(datoBandera(b.lngLat));
        };
        if (chinchetasRef) chinchetasRef.current = { plantar };
        // Clic o toque con dato: una banderita NUEVA en ese punto (las de
        // antes se quedan; cada una se quita con su ×). Con chinchetas, las
        // planta quien lee el punto (ya validado: dentro de Yucatán, no en
        // una parcela…).
        const alClic = (e) => {
            // Trazando, tocar el mapa pone ESQUINAS: nada de banderitas hasta
            // salir del trazo (cada esquina plantaba una; reportado). La clase
            // la pone el efecto del modo trazado, en este mismo contenedor.
            if (chinchetasRef || cont.classList.contains('mapa-en-dibujo')) return;
            if (!datoEn(e.lngLat)) return;
            plantar(e.lngLat, e.point);
        };
        // Con ratón, pasar a un marcador o a la cruceta (están DENTRO del
        // mapa) no es salir. Con el dedo no hay "salir" (el `mouseout` que
        // llega tras un toque la cerraba en el acto; medido).
        const alSalir = (e) => {
            const a = e.originalEvent?.relatedTarget;
            if (tactil() || (a && cont.contains(a))) return;
            ocultarFlotante();
        };
        // Pegadas al punto, EXACTAS y continuas: en cada cuadro que el mapa se
        // mueve (arrastre, zoom, giro, o la cámara que se recoloca) se vuelve a
        // proyectar el punto (reportado: "debe ser exacto y continuo"). Con el
        // tamaño que MapLibre ya sabe: nada de leer el DOM por cuadro.
        const alMoverMapa = () => {
            const W = map.transform.width;
            const H = map.transform.height;
            const fuera = (p) => p.x < 0 || p.y < 0 || p.x > W || p.y > H;
            if (anclaFlotante) {
                const p = map.project(anclaFlotante);
                valorCursorRef.current?.seguir(p, cont, fuera(p));
            }
            for (const b of banderasVivas.current.values()) {
                const p = map.project(b.lngLat);
                b.api?.seguir(p, cont, fuera(p));
            }
        };

        map.on('mousemove', alMover);
        map.on('click', alClic);
        map.on('mouseout', alSalir);
        map.on('move', alMoverMapa);

        return () => {
            map.off('mousemove', alMover);
            map.off('click', alClic);
            map.off('mouseout', alSalir);
            map.off('move', alMoverMapa);
            refrescarBanderasRef.current = null;
            if (chinchetasRef) chinchetasRef.current = null;
            ranuraValorCursor.remove();
        };
    }, [ranuraValorCursor, chinchetasRef]);

    // Los nombres de zoom de estado (utils/rotulosEstado.js): se piden una
    // vez por sesión y se ponen en sus fuentes en cuanto llegan.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return undefined;
        let vivo = true;
        rotulosEstado().then((d) => {
            if (!vivo) return;
            cuandoEstiloUsable(map, () => {
                map.getSource('rotulos-estado')?.setData(d.lugares);
                map.getSource('municipios-nombres')?.setData(d.municipios);
            });
        });
        return () => { vivo = false; };
    }, []);

    // Alterna la base visible (satélite ↔ topográfico ↔ ciudad 3D) sin
    // recrear el mapa ni perder el terreno 3D: solo cambia la visibilidad de
    // las capas de cada base.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        const apply = () => {
            const sat = baseLayer === BASE_LAYERS.SATELITE;
            const ciudad = baseLayer === BASE_LAYERS.CIUDAD3D;
            // Lo que se dibuja ENCIMA del mapa (la línea de las chinchetas)
            // ajusta su contraste al fondo: la foto satelital es oscura.
            map.getContainer().classList.toggle('mapa-base--satelite', sat);
            map.setLayoutProperty('satelite', 'visibility', sat ? 'visible' : 'none');
            if (map.getLayer('etiquetas')) map.setLayoutProperty('etiquetas', 'visibility', sat ? 'visible' : 'none');
            map.setLayoutProperty('topo', 'visibility', baseLayer === BASE_LAYERS.TOPO ? 'visible' : 'none');
            // Los nombres de zoom de estado cambian de tinta con la base. En la
            // TOPOGRÁFICA los pueblos ya vienen dibujados en el ráster
            // (OpenTopoMap): con los nuestros salían dos veces (medido con
            // captura), así que ahí solo se ponen estados y municipios.
            const { texto, halo } = tintaRotulos(mapColors(), baseLayer);
            IDS_ROTULOS_ESTADO.forEach((id) => {
                if (!map.getLayer(id)) return;
                map.setPaintProperty(id, 'text-color', texto);
                map.setPaintProperty(id, 'text-halo-color', halo);
                const delRaster = baseLayer === BASE_LAYERS.TOPO && id.startsWith('rotulos-');
                map.setLayoutProperty(id, 'visibility', delRaster ? 'none' : 'visible');
            });
            CAPAS_CIUDAD3D.forEach((id) => {
                if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', ciudad ? 'visible' : 'none');
            });
            // Los puentes 3D son capa custom (Three.js), no de estilo: no la
            // alcanza el `setLayoutProperty` de arriba, se enciende aparte.
            capaPuentesRef.current?.setVisible(ciudad);
            if (ciudad) capaPuentesRef.current?.ajustarVolumen(map.getPitch());
            // Los POI de OSM solo como respaldo si falló la fuente del DENUE
            // (ver `denueFalloRef`): con los dos, el mismo negocio salía DOS veces.
            aplicarPoiOsm(map, ciudad && denueFalloRef.current);
            // Toque "tipo iOS": al entrar a ciudad 3D, inclina la cámara si
            // no lo estaba ya (sin forzarla si el usuario ya tenía más
            // inclinación) — los edificios extruidos no se leen en plano.
            if (ciudad && map.getPitch() < 45) {
                map.easeTo({ pitch: 45, duration: 600 });
            }
            if (!mantenerMapaOculto()) soltarFuentesOcultas(map);

            // Traza (perfLog): cuánto tarda en asentarse Ciudad 3D — para comparar
            // con los logs de dosel/árboles (que son de OTRO sistema,
            // independiente de la base activa, y no sirven para esto).
            // Cuenta peticiones por fuente y mide desde que se pide el
            // cambio hasta que el mapa vuelve a quedar 'idle' con todo
            // cargado. Antes contaba 'ciudad3d' (OpenFreeMap, remoto) vs
            // 'ciudad3d-edificios-overture' (PMTiles propio) — ahora TODAS
            // son PMTiles propios (calles/agua/rótulos/poi, ver
            // backend/scripts/osm_calles.py), así que este mismo log sirve
            // para confirmar en la consola del navegador que el tiempo bajó
            // vs. lo medido antes con OpenFreeMap (~900-970ms por tile).
            // Apagada salvo que se pida, como el resto de la
            // instrumentación de este archivo. Ver utils/perfLog.js.
            if (ciudad) {
                const tPerfCiudad0 = performance.now();
                const conteo = {
                    'ciudad3d-calles': 0,
                    'ciudad3d-agua': 0,
                    'ciudad3d-oceano': 0,
                    'ciudad3d-rotulos-fuente': 0,
                    'ciudad3d-poi-fuente': 0,
                    'ciudad3d-edificios-overture': 0,
                };
                const alCargarFuente = (e) => {
                    if (e.dataType === 'source' && conteo[e.sourceId] !== undefined) conteo[e.sourceId] += 1;
                };
                map.on('sourcedataloading', alCargarFuente);
                map.once('idle', () => {
                    map.off('sourcedataloading', alCargarFuente);
                    perf(
                        `[perf][ciudad3d] listo tras ${(performance.now() - tPerfCiudad0).toFixed(1)}ms | `
                        + `peticiones: ${JSON.stringify(conteo)}`,
                    );
                });
            }
        };
        cuandoEstiloUsable(map, apply);
        baseCtrlRef.current?.update();
    }, [baseLayer]);

    // Toggle de la capa de dosel: solo visibilidad, la fuente ya está en el
    // estilo desde el montaje. NO se espera 'load' si el estilo no está listo
    // (patrón que sí usa baseLayer arriba): 'load' es un
    // evento de UNA sola vez que ya se disparó al montar el mapa — si el
    // usuario alterna este botón mientras el mapa está "ocupado" (tiles de
    // la capa recién prendida todavía cargando, isStyleLoaded()===false),
    // ese 'load' nunca vuelve a disparar y el cambio de visibilidad se
    // pierde en silencio (el estado de React sí cambia, el mapa no se
    // entera). setLayoutProperty no necesita el estilo "cargado" en ese
    // sentido — solo que la capa exista, que ya es cierto desde el montaje.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        // Con `cuandoEstiloUsable`: si el estilo todavía se está rehaciendo
        // (cambio de base, recarga), esto se aplica en cuanto las capas
        // existan, en vez de salir sin hacer nada y dejar la vegetación como
        // estaba.
        const aplicar = () => {
            if (!map.getLayer('dosel')) return;
            map.setLayoutProperty('dosel', 'visibility', doselVisible ? 'visible' : 'none');
        // El uso de suelo es la otra mitad de la misma respuesta ("qué hay en
        // el suelo"), así que sigue al mismo interruptor. Con uno propio, un
        // usuario que apaga la vegetación se quedaría con el tinte de
        // pastizal encendido y sin manera evidente de relacionarlos.
            for (const id of ['usosuelo', 'cobertura-global']) {
                if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', doselVisible ? 'visible' : 'none');
            }
            // Calles redibujadas sobre la vegetación, solo en la topográfica.
            const callesTopo = doselVisible && baseLayer === BASE_LAYERS.TOPO ? 'visible' : 'none';
            idsPorClase(['topo-calles-filo', 'topo-calles']).forEach((id) => {
                if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', callesTopo);
            });
        };
        cuandoEstiloUsable(map, aplicar);
    }, [doselVisible, baseLayer]);

    // Tinte de color de la capa de datos GIS: cambia de URL de tile con la
    // DIMENSIÓN (como el dosel cambia con la paleta) — hay que quitar y
    // volver a poner fuente + capa para pedir tiles frescos, los ya
    // cacheados son de la variable anterior. 2D plana: no toca el relieve.
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !map.getLayer('raster-capa-color')) return;
        const swap = () => {
            const visibilidad = rasterCapa.pinta ? 'visible' : 'none';
            map.removeLayer('raster-capa-color');
            map.removeSource('raster-capa-color');
            map.addSource('raster-capa-color', { type: 'raster', tiles: rasterColorTiles(rasterCapa.dimension, rampaIndRef.current), tileSize: 256 });
            // beforeId: sin él, addLayer la pone al FINAL (encima de todo) y
            // las etiquetas de pueblos quedarían tapadas — igual criterio
            // que el swap de dosel.
            map.addLayer(
                {
                    id: 'raster-capa-color',
                    type: 'raster',
                    source: 'raster-capa-color',
                    layout: { visibility: visibilidad },
                    paint: { 'raster-opacity': rasterCapa.opacidad },
                },
                map.getLayer('etiquetas') ? 'etiquetas' : undefined,
            );
        };
        cuandoEstiloUsable(map, swap);
        // rasterCapa.activo/opacidad se LEEN aquí (estado inicial de la capa
        // recién creada) pero no deben disparar este swap — ya tienen sus
        // propios efectos, más baratos (visibilidad/paint sin pedir tiles
        // nuevos). Solo un cambio de DIMENSIÓN justifica quitar y volver a
        // poner la fuente.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rasterCapa.dimension, rampaInd]);

    // El suelo pintado: otra paleta (tema industrial, claro/oscuro) pide teselas
    // nuevas: se cambian las URL de la fuente, sin rehacer la capa.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        cuandoEstiloUsable(map, () => map.getSource('suelo-fisico')?.setTiles?.(sueloFisicoTiles(paletaSuelo)));
    }, [paletaSuelo]);
    // Visible en toda base menos el satélite (la foto ya es el suelo); es
    // independiente de la vegetación.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        cuandoEstiloUsable(map, () => {
            if (map.getLayer('suelo-fisico')) {
                map.setLayoutProperty('suelo-fisico', 'visibility', baseLayer !== BASE_LAYERS.SATELITE ? 'visible' : 'none');
            }
        });
    }, [baseLayer]);

    // Encender/apagar sin tocar la fuente: la dimensión no cambió, no hace
    // falta pedir tiles nuevos, solo mostrar/ocultar los ya pedidos.
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !map.getLayer('raster-capa-color')) return;
        map.setLayoutProperty('raster-capa-color', 'visibility', rasterCapa.pinta ? 'visible' : 'none');
    }, [rasterCapa.pinta]);

    // Opacidad aparte, más liviana: mover el slider no debe repetir ninguna
    // petición, solo el paint de opacidad.
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !map.getLayer('raster-capa-color')) return;
        map.setPaintProperty('raster-capa-color', 'raster-opacity', rasterCapa.opacidad);
    }, [rasterCapa.opacidad]);

    // Calidad visual (utils/calidadVisual.js): cielo, niebla y sombreado.
    // Se suscribe una vez al montar; `onCambioCalidadVisual` llama de entrada
    // con el valor actual, así que esto también hace la aplicación inicial.
    // Pasa por `cuandoEstiloUsable` porque al montar la capa `hillshade` aún
    // no existe.
    useEffect(() => {
        if (!terrain) return; // sin relieve no hay hillshade ni cielo que valga
        return onCambioCalidadVisual((calidad) => {
            const map = mapRef.current;
            if (!map) return;
            cuandoEstiloUsable(map, () => aplicarCalidad(map, calidad));
            resolucionRef.current?.reaplicar?.();
        });
    }, [terrain]);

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
                // Mismo rango de COLOR que en buildStyle: al cambiar de paleta
                // la fuente se rehace, y si aquí volviera a nacer con el rango
                // del relieve el mapa se quedaría pelón otra vez de lejos.
                map.addSource('dosel', { type: 'raster', tiles: doselColorTiles(paletaDeEstilo(estilo)), tileSize: 256, ...RANGO_DOSEL_COLOR });
                // beforeId: sin él, addLayer la pone al FINAL (encima de
                // todo) y taparía calles, rótulos y edificios. Se reinserta en
                // su sitio del orden de buildStyle: sobre el uso de suelo y
                // DEBAJO de la primera capa de calles.
                const debajoDe = ['topo-calles-filo', 'ciudad3d-calles-tunel', 'etiquetas'].find((id) => map.getLayer(id));
                map.addLayer(
                    { id: 'dosel', type: 'raster', source: 'dosel', layout: { visibility: visibilidad } },
                    debajoDe,
                );
                // La selva de fuera del estado lleva el tono de la misma paleta.
                if (map.getLayer('cobertura-global')) {
                    map.removeLayer('cobertura-global');
                    map.removeSource('cobertura-global');
                    map.addSource('cobertura-global', fuenteCoberturaGlobal(paletaDeEstilo(estilo)));
                    map.addLayer(
                        { id: 'cobertura-global', type: 'raster', source: 'cobertura-global', layout: { visibility: visibilidad } },
                        map.getLayer('usosuelo') ? 'usosuelo' : 'dosel',
                    );
                }
            };
            cuandoEstiloUsable(map, swap);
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
        let reintento = null;
        let rebote = null;
        // Cada llamada se numera: si mientras una está en vuelo llega otra
        // (un pan seguido de otro), la vieja se descarta al volver en vez de
        // pisar el resultado de la nueva. Antes solo existía `cancelado`, que
        // se activaba al DESMONTAR, así que dos remuestreos solapados se
        // machacaban entre sí según cuál terminara último.
        let generacion = 0;

        // Tope al reintento de `elevacionCompleta` — ver el comentario junto
        // a `reintento` más abajo. Bug real, reportado con un volcado de
        // consola: si el tile de terreno que falta nunca llega a cargar de
        // verdad (visto en vivo: un fallo CORS intermitente contra el
        // respaldo Terrarium de AWS, utils/relieveHybrid.js — ese tile
        // queda marcado como fallido y MapLibre no lo reintenta solo),
        // `elevacionCompleta` se queda en `false` PARA SIEMPRE, y este
        // temporizador se repetía sin ningún límite — cada vuelta rehace el
        // remuestreo COMPLETO (fetch+decode de dosel, miles de instancias
        // 3D). Sostenido varios minutos, es carga de GPU más que suficiente
        // para perder el contexto WebGL (visto también en el mismo volcado:
        // "WebGL context was lost"), no una coincidencia aparte.
        //
        // Con tope: unos pocos reintentos SÍ tienen sentido (el terreno
        // llega en 1-2 vueltas la mayoría de las veces, que es justo para lo
        // que se diseñó esto), pero pasado el tope se deja de insistir y se
        // pinta con lo que sí llegó — algunos árboles de menos en esa zona
        // es mejor que quemar la GPU sin parar.
        const MAX_REINTENTOS_ELEVACION = 5;
        let intentosElevacion = 0;

        const remuestrear = async (esReintento = false, enMovimiento = false) => {
            // En pausa no se remuestrea. Es lo más caro que hace este mapa
            // —recorre los trozos de vegetación, los pasa por el trabajador
            // y rehace las instancias— y no tiene sentido pagarlo por una
            // vista que nadie está mirando. Al despertar se remuestrea con
            // la cámara que haya entonces, que es la que importa.
            if (enPausaRef.current) return;
            // Cámara EN VUELO (flyTo del buscador/"ubícame", easeTo, inercia
            // del arrastre, o simplemente el usuario todavía moviendo/
            // haciendo zoom): no vale la pena calcular para un encuadre que
            // se va a abandonar en el siguiente frame. Bug real, reportado:
            // un escucha de 'sourcedata' del terreno (ya retirado)
            // disparaba esto sin comprobar esto, así que un `flyTo` de 900ms
            // podía lanzar varios remuestreos completos a mitad de vuelo,
            // cada uno pidiendo su propia ráfaga de teselas para una
            // posición que ya no existía cuando terminaban. No hace falta
            // reencolar nada explícito: en cuanto el vuelo/arrastre termina
            // de verdad, `moveend` (`alMoveend` más abajo) dispara un
            // remuestreo fresco con la posición FINAL, que es la única que
            // importa.
            // ── Salvo el remuestreo que se pide A PROPÓSITO en movimiento ──
            //
            // Reportado: "no prepara escenario, simplemente tiene delay". Con
            // esta guarda a secas, durante un paneo de tres segundos no se
            // calculaba NADA: los árboles de lo que iba entrando esperaban al
            // `moveend` + 200 ms de rebote. `alMover` (más abajo) pide uno cada
            // medio segundo mientras la cámara se mueve, con el rebote y la
            // guarda de "uno a la vez" que evitan el problema de arriba.
            if (!enMovimiento && (map.isMoving() || map.isZooming() || map.isRotating())) return;
            // Sin guarda de "uno a la vez" durante el gesto. La había porque
            // cada remuestreo invalida al anterior (`generacion`), pero eso ya
            // no tira nada: cada uno PINTA al arrancar con lo que hay en
            // memoria, y los chunks que el anterior dejó en vuelo siguen
            // llegando a la caché (la promesa es la misma). Con la guarda, un
            // remuestreo esperaba a su chunk más lento (hasta 2 s en el log)
            // y durante ese tiempo lo que entraba en pantalla no se pintaba:
            // "zonas que entran dentro del view y no se renderiza la capa".
            // El ritmo lo sigue acotando `alMover` (uno cada 500 ms).
            // CUÁNDO empezó este muestreo, para quien espera la señal de
            // vegetación: la fábrica de miniaturas descarta la que empezó
            // antes de encuadrar la parcela nueva (la de la ANTERIOR, que
            // llegaba ya con el encargo cambiado).
            const desde = performance.now();
            const capa = capaArbolesRef.current;
            if (!capa) {
                // Sin capa de árboles NO hay vegetación que esperar, y hay
                // que decirlo: la capa solo se crea con `terrain`, así que
                // con el relieve apagado esto salía en silencio y quien
                // esperaba la señal —la fábrica de miniaturas— se quedaba
                // colgado hasta agotar su techo de nueve segundos por cada
                // tarjeta. Una espera sin fin es peor que no haber
                // esperado.
                //
                // Pero SOLO sin relieve. Con relieve la capa se crea en el
                // 'load', un instante después, y remuestrea al crearse (ver
                // `agregarCapaArboles`): avisar aquí de "no habrá vegetación"
                // hacía que la fábrica de miniaturas tomara la foto SIN
                // árboles y la guardara como completa (medido con el dosel
                // lento: arboles=0 a los 2 s, guardada en disco).
                if (!terrain) onVegetacionListaRef.current?.({ arboles: 0, elevacionCompleta: true, desde });
                return;
            }
            if (!esReintento) intentosElevacion = 0; // vista nueva de verdad (moveend/montaje), no un reintento — arranca de cero
            const mia = ++generacion;

            // El relieve 3D real está desactivado en todas partes (ver la
            // nota junto a `map.setTerrain(null)` en el 'load' del
            // componente) — `map.getTerrain()` nunca vuelve a ser distinto
            // de null, así que esta rama es la única que corre.
            //
            // Sin terreno NO se salta el remuestreo — se pidió explícito:
            // sin terreno el mapa se ve realmente PLANO (los edificios se
            // extruden de su huella 2D sin depender de esto), así que un
            // árbol a altura 0 encaja con lo que se ve. `puntosArbolesEnVista`
            // (utils/arbolesDatos.js) ya decide esto solo mirando
            // `map.getTerrain()` — no hace falta repetir el chequeo aquí.
            // El corte real es ZOOM_DESVANECE_ARBOLES (el piso donde la
            // vegetación ya llegó a cero, ver arbolesAjustes.js), NO
            // ZOOM_MINIMO_ARBOLES (donde solo EMPIEZA el desvanecido
            // continuo) — vaciar la escena en ese punto anterior repetiría
            // el corte de golpe que se acaba de quitar, solo que un
            // escalón más arriba.
            if (!modo3D || !mostrarDoselRef.current || map.getZoom() < ZOOM_DESVANECE_ARBOLES) {
                capa.actualizarArboles([]);
                // También aquí: quien espera vegetación tiene que enterarse
                // de que no va a haber ninguna, o se queda esperando hasta
                // agotar su propio techo de tiempo.
                onVegetacionListaRef.current?.({ arboles: 0, elevacionCompleta: true, desde });
                return;
            }
            // `alProgresar`: pinta lo que ya llegó SIN esperar a los chunks
            // que todavía están en vuelo (ver el comentario grande junto a
            // INTERVALO_PROGRESO_MS en puntosArbolesEnVista) — mismo
            // chequeo de vigencia (`cancelado`/`mia !== generacion`) que la
            // llamada final de abajo, porque un progreso a medias de un
            // remuestreo YA OBSOLETO no debe pintarse tampoco.
            // Al CUADRO siguiente y no en la misma tarea: `emitir` (5-15 ms) y
            // `actualizarArboles` (1-9 ms) seguidos eran una sola tarea larga
            // justo al soltar la cámara — el micro-tirón. Separados, cada uno
            // cabe en su cuadro. Si llegan varios progresos en un cuadro, solo
            // se aplica el último.
            let progresoPendiente = null;
            const alProgresar = (puntosHastaAhora) => {
                if (cancelado || mia !== generacion) return;
                const yaProgramado = progresoPendiente !== null;
                progresoPendiente = puntosHastaAhora;
                if (yaProgramado) return;
                requestAnimationFrame(() => {
                    const p = progresoPendiente;
                    progresoPendiente = null;
                    if (cancelado || mia !== generacion || !p) return;
                    capa.actualizarArboles(p);
                });
            };
            // Los chunks de árboles no son una fuente de MapLibre (los
            // resuelven los workers), así que se marcan a mano — y son
            // justo los que el usuario ve tardar.
            const finArboles = marcarCarga('arboles', 'Trayendo los árboles…', PRIORIDAD.vegetacion);
            let puntos, elevacionCompleta;
            try {
                ({ puntos, elevacionCompleta } = await puntosArbolesEnVista(map, alProgresar));
            } finally {
                finArboles();
            }
            if (cancelado || mia !== generacion) return;
            // Mismo motivo que en `alProgresar`: su propio cuadro. Y el último
            // progreso pendiente ya no hace falta, lo sustituye este.
            progresoPendiente = null;
            await new Promise((r) => { requestAnimationFrame(r); });
            if (cancelado || mia !== generacion) return;
            capa.actualizarArboles(puntos);
            // La vegetación de ESTA vista ya está sembrada. Lo usa la
            // fábrica de miniaturas para saber cuándo tiene sentido
            // capturar: en 'idle' todavía no hay un solo árbol.
            //
            // ── Y "sembrada" espera a que TERMINEN de crecer, no solo a que
            //    existan ────────────────────────────────────────────────
            //
            // `capa.actualizarArboles` arranca la animación de nacimiento
            // de los árboles nuevos (`DURACION_CRECER`, 450ms) — no los deja
            // ya a su tamaño final. Antes se avisaba en el mismo instante, y
            // quien esperaba esta señal (la fábrica de miniaturas) tenía que
            // adivinar cuánto más aguantar con un número fijo. Cualquier
            // número fijo es o de más (espera sin necesidad cuando ya
            // terminaron antes) o de menos (como pasó: medido en vivo,
            // `arboles=797` con `creciendo=397` en el instante exacto de la
            // captura — el dato ya estaba, la animación no había terminado
            // ni de lejos).
            //
            // La cura: preguntarle a la CAPA, no adivinar un tiempo. Se
            // sondea (mismo patrón que su propio bucle de animación interno,
            // `_animarCrecimiento`) hasta que no quede nada `creciendoOMuriendo`,
            // y AHÍ se avisa. Sin tope de intentos a propósito: si de verdad
            // se queda algo animando para siempre sería un bug de la propia
            // animación, no algo que este sondeo deba silenciar con un
            // timeout — y el techo de la fábrica de miniaturas (MS_MAXIMO)
            // ya cubre el caso de que esta señal tarde más de la cuenta.
            //
            // Sin `await`: no debe retrasar nada de lo que sigue en
            // `remuestrear` (el reintento de elevación, sobre todo) — es una
            // notificación aparte, de fondo.
            (async () => {
                while (capa.creciendoOMuriendo?.()) {
                    await new Promise((r) => requestAnimationFrame(r));
                    // La vista pudo cambiar mientras se esperaba — avisar de
                    // una vegetación que ya no es la actual sería peor que
                    // no avisar.
                    if (cancelado || mia !== generacion) return;
                }
                onVegetacionListaRef.current?.({
                    arboles: puntos.length, elevacionCompleta, desde,
                });
            })();

            // Si el terreno de parte del recuadro aún no había cargado, la
            // altura del suelo de esos árboles es una estimación y quedarían
            // mal apoyados (ver utils/arbolesDatos.js). Hay que rehacerlo
            // cuando lleguen esos tiles.
            //
            // NO se encola a `map.once('idle')`, que es lo que había: con los
            // protocolos propios de este mapa ese evento puede tardar
            // muchísimo o no llegar (lo mismo que hacía inútil el
            // `isStyleLoaded()` de cuandoEstiloUsable). El síntoma era que la
            // vista se quedaba SIN ÁRBOLES hasta que el usuario movía la
            // cámara otra vez — reproducido: hicieron falta tres empujones
            // para que aparecieran.
            //
            // Un reintento con temporizador es tosco pero fiable, y se corta
            // solo en cuanto la elevación llega completa — o al llegar al
            // tope (MAX_REINTENTOS_ELEVACION arriba), si el tile que falta
            // resultó no ser una carga lenta sino una que nunca va a llegar.
            if (!elevacionCompleta && intentosElevacion < MAX_REINTENTOS_ELEVACION) {
                intentosElevacion++;
                clearTimeout(reintento);
                // 2500ms, no 1200 — medido en vivo por qué 1200 se quedaba
                // corto: cada llamada a `remuestrear` (esta incluida) hace
                // `mia = ++generacion` ANTES de esperar nada, y
                // `chunkCacheado` descarta el resultado de cualquier chunk
                // cuya generación ya no sea la actual cuando por fin
                // resuelve. Una tesela lenta de bajar (medido:
                // `fetch(dosel+img)=1121.0ms`, otras hasta 1816ms) casi
                // siempre pierde esa carrera contra un reintento a 1200ms —
                // el worker SÍ encuentra árboles reales
                // (`candidatosCrudos=1556 elegidos=400`), pero llega tarde y
                // se tira: `[perf][chunk] descartado (resultado obsoleto: la
                // vista cambió mientras esperaba el worker)`. Reportado tal
                // cual: una parcela concreta, con selva real confirmada
                // (dosel e imagen de satélite comprobados directamente, no
                // "tierra pelada"), salía SIEMPRE sin un solo árbol en su
                // miniatura, sin importar en qué posición de la cola
                // estuviera — porque su tesela en particular es de las más
                // lentas en bajar, y CUALQUIER intervalo de reintento más
                // corto que ese tiempo de bajada la condena a perder
                // siempre. Con margen de sobra sobre el peor caso medido, la
                // tesela tiene una vuelta real para llegar antes de que el
                // siguiente reintento la invalide.
                reintento = setTimeout(() => { if (!cancelado) remuestrear(true); }, 2500);
            }
        };

        // Cada notch de scroll/pellizco dispara su propio 'moveend', así que
        // una ráfaga de zoom lanzaba un remuestreo COMPLETO por cada paso —
        // casi todos descartados por `generacion` antes de terminar, pero ya
        // habían disparado la descarga+decode (reportado: "carga demasiado
        // lento" durante una ráfaga de zoom). Un rebote corto colapsa la
        // ráfaga en un solo remuestreo, el de cuando la cámara de verdad se
        // asienta.
        const alMoveend = () => {
            clearTimeout(rebote);
            rebote = setTimeout(remuestrear, 200);
        };

        // Durante el gesto: medir la velocidad (sin eso la precarga no sabe a
        // dónde vas) y remuestrear como mucho cada MS_REMUESTREO_EN_MOVIMIENTO.
        const MS_REMUESTREO_EN_MOVIMIENTO = 500;
        let ultimoEnMovimiento = 0;
        const alMover = () => {
            registrarMovimiento(map);
            const ahora = performance.now();
            if (ahora - ultimoEnMovimiento < MS_REMUESTREO_EN_MOVIMIENTO) return;
            // Al ras (utils/camaraSuelo.js, y el modo a pie desactivado de
            // utils/modoSuelo.js) la cámara se mueve en cada cuadro del gesto:
            // se remuestrea por metros recorridos y grados girados, no por
            // reloj. El anillo cargado alrededor cubre el resto.
            if (!remuestreoPermitidoEnSuelo(map) || !remuestreoPermitidoAPie(map)) return;
            ultimoEnMovimiento = ahora;
            remuestrear(false, true);
        };

        // Se guarda DESPUÉS de declararla, para poder pedirla desde fuera de
        // este efecto —al despertar de una pausa, sin esperar a que la cámara
        // se mueva—. Antes de la declaración funcionaría por cierre, pero es
        // el patrón que ya se ha colado dos veces en este proyecto.
        remuestrearRef.current = () => remuestrear();

        remuestrear();
        // ── Detalle según la inclinación, NO encendido/apagado ──────────
        //
        // Mirando en picado de un árbol solo se ve la copa: el tronco y la
        // sombra proyectada no aportan nada a esa vista, y son MÁS
        // instancias que las copas (medido en las trazas: 1189 troncos y
        // 1310 sombras contra 916 copas). Al inclinar sí se ven, y entonces
        // se pagan.
        //
        // Lo que NO se hace es quitar los árboles: se probó y estaba mal —
        // el mapa se quedaba pelado y volvían de golpe al inclinar. Los
        // árboles se quedan siempre; lo que cambia es cuánto volumen
        // llevan, y cambia con una transición.

        map.on('moveend', alMoveend);
        map.on('move', alMover);
        return () => {
            cancelado = true;
            clearTimeout(reintento);
            clearTimeout(rebote);
            map.off('moveend', alMoveend);
            map.off('move', alMover);
            remuestrearRef.current = null;
        };
    }, [modo3D, doselVisible, terrain]);



    // Lo descargado se lee del disco DESPUÉS de montar el mapa (MapPage.jsx,
    // `municipioLocalListo`), y la red puede irse o volver a media sesión: se
    // cambia la URL de cada fuente descargable en caliente. `setUrl` recarga
    // solo esa fuente, sin rehacer el estilo.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return undefined;
        const aplicar = () => {
            if (!mapaVivo(map)) return;
            for (const id of Object.keys(FUENTES_DESCARGABLES)) {
                const fuente = map.getSource(id);
                const { url } = fuenteDescargable(id, usarLocalCiudad3D);
                if (fuente?.setUrl && fuente.url !== url) fuente.setUrl(url);
            }
        };
        // Si llegó antes que el estilo, las fuentes aún no existen. No con
        // `isStyleLoaded()`: da false mientras CUALQUIER fuente siga cargando, y
        // sin red las remotas no terminan nunca — se esperaba un `style.load`
        // que ya había pasado (visto en la prueba sin conexión).
        if (mapaVivo(map) && map.getSource('denue-poi')) aplicar(); else map.once('style.load', aplicar);
        return () => map.off('style.load', aplicar);
    }, [usarLocalCiudad3D]);

    // Respaldo de POI de OSM si la fuente de negocios del DENUE no carga
    // (archivo ausente, sin red y sin descarga): sin esto Ciudad 3D quedaría
    // sin ninguna referencia de negocios.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return undefined;
        const alFallar = (e) => {
            if (e?.sourceId !== 'denue-poi' || denueFalloRef.current) return;
            denueFalloRef.current = true;
            aplicarPoiOsm(map, baseLayerRef.current === BASE_LAYERS.CIUDAD3D);
        };
        map.on('error', alFallar);
        return () => { map.off('error', alFallar); };
    }, []);



    // Marcador: se crea/actualiza cuando cambia `marker`, y se elimina si es null.
    // El alfiler NATIVO de MapLibre: en el mapa grande es solo para lo que se
    // busca (MapPage); tocar el mapa ya no pone marca.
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

    // ── Trazado de parcela ──────────────────────────────────────────────────
    //
    // Tres capas sobre una sola fuente GeoJSON: relleno, contorno y vértices.
    // Van en una fuente propia y NO en el estilo base (buildStyle) a propósito:
    // el estilo se reconstruye entero en cada swap de terreno, y el trazado en
    // curso del usuario no puede desaparecer porque haya cambiado una capa de
    // datos.
    //
    // Por eso mismo se re-crea dentro de `cuandoEstiloUsable`: tras un swap,
    // las capas del trazado ya no existen y hay que volver a ponerlas.
    //
    // `useLayoutEffect` y NO `useEffect`: "Mover"/"Rotar el trazo"
    // (MapPage.jsx) cambian `dibujo` una vez por fotograma de
    // `requestAnimationFrame`, arrastrando el trazo a mano. Un `useEffect`
    // corre DESPUÉS de que el navegador ya pintó ese fotograma —es pasivo a
    // propósito, para no bloquear pintura— así que el relleno/contorno/
    // vértices que arma este efecto siempre llegaban un fotograma (o más,
    // bajo carga) por detrás del dedo/puntero: el fondo satelital lo mueve
    // MapLibre por su cuenta sin pasar por React, pero el trazo sí, y el
    // desfase entre los dos es justo el delay reportado ("se mueve con
    // demasiado delay... no se mueve con el objeto"). `useLayoutEffect`
    // corre SÍNCRONO justo después de confirmar el cambio y ANTES de que el
    // navegador pinte, así que el trazo llega al mismo fotograma que el
    // resto. Es seguro aquí: todo lo que hace este efecto son llamadas
    // síncronas a la API de MapLibre/Three (setData, setLngLat,
    // setPaintProperty, addLayer) — nada async que bloquear.
    useLayoutEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        const tEfectoTrazo0 = performance.now();

        // El CONTORNO ya no es una capa `line`: se dibuja en 3D siguiendo el
        // relieve (utils/trazadoCapa3d.js). Una `line` con terreno se plancha
        // sobre el suelo y las lomas se la comen — ver la cabecera de ese
        // módulo. Aquí quedan el relleno (que sí es una superficie del suelo y
        // que el relieve tape es lo natural) y los vértices, que MapLibre
        // dibuja como círculos y nunca oculta.
        const IDS = ['dibujo-relleno', 'dibujo-linea-filo', 'dibujo-linea-plana', 'dibujo-vertices', 'dibujo-vertice-nuevo', 'dibujo-vertice-alta', 'dibujo-vertice-cierre'];
        const quitar = () => {
            // El mapa puede haberse ido ya (contexto WebGL perdido, desmontaje):
            // tocarle capas entonces lanza y tumba el componente. Ver `mapaVivo`.
            if (!mapaVivo(map)) return;
            for (const m of rotulosVerticeRef.current) m.remove();
            rotulosVerticeRef.current = [];
            for (const m of rotulosAristaRef.current) m.remove();
            rotulosAristaRef.current = [];
            for (const id of IDS) if (map.getLayer(id)) map.removeLayer(id);
            if (map.getSource('dibujo')) map.removeSource('dibujo');
            if (capaTrazadoRef.current) {
                quitarCapaTrazado(map, capaTrazadoRef.current);
                capaTrazadoRef.current = null;
            }
        };

        if (!dibujo || dibujo.length === 0) {
            quitar();
            return;
        }

        const cerrable = dibujoCerrable && !dibujoCerrado;

        // Reintento del contorno 3D mientras falte terreno. Vive en el ámbito
        // del EFECTO —no dentro de `pintar`, que se llama muchas veces— para
        // que haya UNA sola cadena viva y la limpieza de abajo pueda
        // cancelarla. Ver el comentario largo en `pintarTrazado`.
        let reintentoTrazado = null;

        // Animación del vértice recién puesto en curso (ver `pulsar`).
        let rafPulso = null;
        const pintar = () => {
            // GUARDA propia, no solo en el llamador de arriba.
            //
            // `pintar` se dispara también desde eventos del mapa ('zoomend'
            // y compañía), y CUALQUIER movimiento de cámara los emite —
            // incluido un `fitBounds` de encuadre que ocurra antes de que
            // el estilo esté montado. Ahí `addSource` lanza "Style is not
            // done loading", y como es un throw dentro de un handler de
            // MapLibre, sube hasta React y tumba el <MapView> entero: el
            // mapa se desmonta, se vuelve a montar, pierde su contexto
            // WebGL y el ciclo se repite.
            //
            // Protegerlo en el llamador no basta: son varios y basta con
            // que uno se olvide. Aquí es donde la condición se puede
            // garantizar. Sobre por qué NO se usa `isStyleLoaded`, ver
            // `cuandoEstiloUsable`.
            if (!map.getLayer('satelite')) return;

            const c = mapColors();
            // En Endfield el lindero va en el amarillo ácido del juego. El
            // rojo de "trazo inválido" no se toca: es un aviso, no un estilo.
            const color = dibujoInvalido ? c.dibujoInvalido : (estiloVis === 'endfield' ? '#FFE600' : c.dibujo);

            // El polígono (el relleno) solo es geometría válida con 3 vértices
            // y el anillo cerrado. Solo se manda cuando está cerrado, que es
            // además cuando se quiere ver el relleno. La unión punto a punto
            // sin diagonal supuesta la resuelve la capa 3D del contorno.
            const hayArea = dibujoCerrado && dibujo.length >= 3;
            const anillo = hayArea ? [...dibujo, dibujo[0]] : dibujo;
            // Sin relieve el contorno es una capa `line`, así que la geometría
            // tiene que ir en la fuente. Con relieve la dibuja la capa 3D y
            // mandarla aquí sería duplicarla.
            const lineaPlana = !terrain && anillo.length >= 2
                ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: anillo } }]
                : [];

            const datos = {
                type: 'FeatureCollection',
                features: [
                    ...(hayArea ? [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [anillo] } }] : []),
                    ...lineaPlana,
                    // El primer vértice se marca aparte cuando ya se puede
                    // cerrar: es el único que hace algo distinto al tocarlo, y
                    // sin distintivo no había forma de saberlo. En móvil no hay
                    // hover, así que la pista tiene que ser PERMANENTE, no solo
                    // al pasar por encima.
                    ...dibujo.map((p, i) => ({
                        type: 'Feature',
                        properties: {
                            cierre: i === 0 && cerrable ? 1 : 0,
                            // El ÚLTIMO marcado se identifica para poder darle
                            // el pulso de aterrizaje (ver más abajo).
                            nuevo: i === dibujo.length - 1 ? 1 : 0,
                        },
                        geometry: { type: 'Point', coordinates: p },
                    })),
                ],
            };

            // ── Rótulos de las esquinas ─────────────────────────────────
            //
            // El ORDEN en que se marcaron, con palabra en la primera y la
            // última: sobre selva cerrada y girando la cámara todos los
            // vértices se ven iguales, y con el número la referencia es
            // inmediata —cuál cierra el contorno y cuál quita "Deshacer"—.
            // "Aquí empecé" y "última" en vez de "inicio"/"fin": se habla como
            // en el campo, no como en un editor de mapas.
            //
            // ── Por qué marcadores DOM y no una capa `symbol` ────────────
            // Antes era una capa `symbol` y se reportó con capturas: diminutos,
            // sin contraste contra el verde olivo del terreno y —lo peor— por
            // DEBAJO de los árboles, que se los comían. Lo último no se
            // arreglaba subiendo la capa: con terreno activo MapLibre somete
            // los símbolos a la prueba de profundidad, y la capa 3D de árboles
            // escribe profundidad, así que un árbol delante los oculta pase lo
            // que pase con el orden de capas.
            //
            // Un marcador es un elemento HTML sobre el lienzo: nunca lo tapa
            // nada que se dibuje DENTRO del lienzo, y de paso el texto se
            // controla con CSS —tamaño, píldora, sombra— en vez de con tres
            // propiedades de pintura. `opacityWhenCovered: '1'` desactiva el
            // atenuado que MapLibre aplica por su cuenta a lo que el relieve
            // deja detrás: aquí el rótulo tiene que leerse SIEMPRE, es una
            // marca de interfaz, no un objeto del paisaje.
            //
            // Es el mismo criterio que ya sigue el contorno en 3D
            // (`utils/trazadoCapa3d.js`, `depthTest: false`).
            const pintarRotulosVertices = () => {
                // Se rehacen enteros SOLO cuando cambia la CANTIDAD de
                // esquinas (se añade o se quita una, que es también cuando
                // cambia el texto/número de cada pastilla y cuál lleva la
                // entrada liquid glass). Si la cantidad es la MISMA que la
                // pasada anterior —eso es un MOVIMIENTO ("Mover" en
                // MapPage.jsx: traslada las esquinas, nunca añade ni quita—,
                // se reposicionan los marcadores que YA existen con
                // `setLngLat` en vez de destruirlos y crearlos de nuevo:
                // recrear reconstruye el elemento DOM entero, y a un
                // arrastre de 60 cuadros por segundo eso se nota rezagado
                // frente al relleno/contorno, que son geometría WebGL y no
                // DOM (reportado: "se mueven las líneas pero no los
                // vértices junto con ellas").
                const habia = rotulosVerticeRef.current.length;
                if (habia === dibujo.length) {
                    rotulosVerticeRef.current.forEach((m, i) => m.setLngLat(dibujo[i]));
                    return;
                }
                for (const m of rotulosVerticeRef.current) m.remove();
                rotulosVerticeRef.current = dibujo.map((p, i) => {
                    const esPrimero = i === 0;
                    const esUltimo = i === dibujo.length - 1 && dibujo.length > 1;

                    // DOS elementos y no uno: MapLibre coloca el marcador
                    // escribiendo `transform: translate(...)` en el elemento
                    // que se le pasa, así que cualquier `transform` propio ahí
                    // —el `scale` de la entrada— le pisaría la posición y el
                    // rótulo saltaría a la esquina del mapa. El de fuera es
                    // suyo para colocar; el de dentro es nuestro para animar.
                    const el = document.createElement('div');
                    el.className = 'vertice-rotulo-ancla';

                    const pastilla = document.createElement('div');
                    pastilla.className = 'vertice-rotulo'
                        + (esPrimero ? ' vertice-rotulo--primero' : '')
                        + (esUltimo ? ' vertice-rotulo--ultimo' : '')
                        + (i >= habia ? ' vertice-rotulo--entra' : '');
                    el.appendChild(pastilla);

                    const num = document.createElement('span');
                    num.className = 'vertice-rotulo__n';
                    num.textContent = String(i + 1);
                    pastilla.appendChild(num);

                    if (esPrimero || esUltimo) {
                        const pie = document.createElement('span');
                        pie.className = 'vertice-rotulo__pie';
                        // "Aquí terminé" y no "Última": se reportó que aquella
                        // no se entendía del todo. Como pareja de "Aquí
                        // empecé" no hay nada que interpretar —las dos dicen
                        // lo mismo de la misma forma, una al principio y otra
                        // al final— y es como se diría en el campo.
                        pie.textContent = esPrimero ? 'Aquí empecé' : 'Aquí terminé';
                        pastilla.appendChild(pie);
                    }

                    return new maplibregl.Marker({
                        element: el,
                        // Ancla abajo: el rótulo se apoya SOBRE el punto y no
                        // encima de él, que es lo que tapaba el vértice.
                        anchor: 'bottom',
                        offset: [0, -10],
                        opacityWhenCovered: '1',
                        // No debe robarle el toque al mapa: por encima de un
                        // rótulo se sigue pudiendo marcar una esquina.
                        pitchAlignment: 'viewport',
                    }).setLngLat(p).addTo(map);
                });
            };

            // ── Rótulos de los LADOS ─────────────────────────────────────
            //
            // Cuánto mide cada lado, a escala real — pedido explícito: "que
            // las aristas digan metros a escala", en TODOS los sitios donde
            // aparece este polígono (aquí es donde aparece: MapPage.jsx,
            // los pasos de NuevaParcelaModal.jsx y el mapa de
            // MecateDetalleModal.jsx comparten este mismo componente). SÍ
            // se pintan en modo "solo área" (`dibujoSoloArea`) a propósito
            // —a diferencia de los números de esquina de arriba—: ahí es
            // justo donde vive "Ver más información", y es información, no una
            // manija de edición que no aplica en modo ver.
            //
            // No salen en la miniatura de la tarjeta (FabricaMiniaturas.jsx):
            // esa se genera con `canvas.toDataURL()` (ver ese archivo), que
            // captura solo el lienzo WebGL — un marcador DOM, como este o
            // los de arriba, nunca queda en esa foto. No hace falta
            // apagarlos a mano para esa pantalla.
            const pintarRotulosAristas = () => {
                const pares = [];
                for (let i = 0; i < dibujo.length - 1; i++) pares.push([dibujo[i], dibujo[i + 1]]);
                // El lado que cierra el anillo, solo cuando el trazo ya
                // cerró — mientras se van tocando esquinas ese lado todavía
                // no existe.
                if (dibujoCerrado && dibujo.length >= 3) pares.push([dibujo[dibujo.length - 1], dibujo[0]]);

                if (pares.length === 0 || dibujoSinRotulos) {
                    for (const m of rotulosAristaRef.current) m.remove();
                    rotulosAristaRef.current = [];
                    return;
                }

                // Centro de las esquinas ya puestas — sirve de "adentro" del
                // trazo incluso mientras todavía no cierra, no hace falta
                // esperar a tener un polígono de verdad.
                const centro = centroDe(dibujo);

                // Dónde poner el rótulo y qué decir. En METROS y no en
                // lng/lat crudos, mismo motivo de siempre (cabecera de
                // utils/mecates.js): a esta latitud un grado de longitud no
                // mide lo mismo que uno de latitud, y sin convertir el
                // empuje hacia afuera saldría torcido.
                const NUDGE_M = 2.5; // qué tan lejos de la línea, a escala real
                const posicionYTexto = ([a, b]) => {
                    const medioLng = (a[0] + b[0]) / 2;
                    const medioLat = (a[1] + b[1]) / 2;
                    const mLat = metrosPorGradoLat(medioLat);
                    const mLng = metrosPorGradoLng(medioLat);
                    const dxM = (b[0] - a[0]) * mLng;
                    const dyM = (b[1] - a[1]) * mLat;
                    const largoM = Math.hypot(dxM, dyM) || 1;
                    // Las dos normales del lado; se queda con la que se
                    // aleja del centro, para no montarse sobre la rejilla,
                    // los distintivos de riego o el equipo — todo eso vive
                    // ADENTRO del trazo.
                    let nx = -dyM / largoM;
                    let ny = dxM / largoM;
                    const haciaFueraM = [(medioLng - centro[0]) * mLng, (medioLat - centro[1]) * mLat];
                    if (nx * haciaFueraM[0] + ny * haciaFueraM[1] < 0) { nx = -nx; ny = -ny; }
                    const lng = medioLng + (nx * NUDGE_M) / mLng;
                    const lat = medioLat + (ny * NUDGE_M) / mLat;
                    const metros = distanciaM(a, b);
                    const texto = `${Number.isInteger(metros) ? metros : metros.toFixed(1)} m`;
                    return { lngLat: [lng, lat], texto };
                };

                // MISMA optimización que `pintarRotulosVertices`: con la
                // MISMA cantidad de lados que la pasada anterior —un
                // arrastre de "Mover"/"Rotar el trazo" traslada o gira,
                // nunca añade ni quita esquinas— se reposicionan los
                // marcadores que YA existen; solo se recrean cuando cambia
                // la cantidad (se cierra el trazo, se añade o se quita una
                // esquina). Recrear el elemento DOM entero a 60 cuadros por
                // segundo es el mismo rezago que ya se reportó una vez con
                // los números de esquina.
                if (rotulosAristaRef.current.length === pares.length) {
                    rotulosAristaRef.current.forEach((m, i) => {
                        const { lngLat, texto } = posicionYTexto(pares[i]);
                        m.setLngLat(lngLat);
                        if (m.getElement().textContent !== texto) m.getElement().textContent = texto;
                    });
                    return;
                }
                for (const m of rotulosAristaRef.current) m.remove();
                rotulosAristaRef.current = pares.map((par) => {
                    const { lngLat, texto } = posicionYTexto(par);
                    const el = document.createElement('div');
                    el.className = 'arista-rotulo';
                    el.textContent = texto;
                    return new maplibregl.Marker({
                        element: el,
                        anchor: 'center',
                        opacityWhenCovered: '1',
                        // No roba el toque, igual que el rótulo de esquina.
                        pitchAlignment: 'viewport',
                    }).setLngLat(lngLat).addTo(map);
                });
            };

            // En modo "solo área" no hay NÚMEROS de esquina —son una
            // manija de edición que no aplica en modo ver—: se limpian los
            // que hubiera (el mapa se reutiliza entre modos) y no se pinta
            // ninguno. Los rótulos de LADO sí se pintan en los dos modos,
            // ver el porqué junto a `pintarRotulosAristas`.
            if (dibujoSoloArea) {
                for (const m of rotulosVerticeRef.current) m.remove();
                rotulosVerticeRef.current = [];
            } else {
                pintarRotulosVertices();
            }
            pintarRotulosAristas();

            const fuente = map.getSource('dibujo');
            if (fuente) {
                fuente.setData(datos);
                // `setData` marca la fuente como sucia, pero si el mapa está
                // QUIETO —cámara sin moverse, solo el TRAZO cambiando de
                // sitio, que es justo lo que pasa arrastrando con "Mover"/
                // "Rotar el trazo"— MapLibre puede no llegar a repintar ese
                // cuadro. Mismo fallo, mismo arreglo que ya lleva
                // `rejilla-mecates` unas líneas más abajo en este archivo
                // ("parece ser que sí se actualiza, pero cuando muevo el
                // zoom"): sin esto, con terreno activo el contorno se veía
                // fluido —lo dibuja la capa 3D propia (trazadoCapa3d.js),
                // que se repinta sola en cada fotograma de MapLibre— pero
                // los círculos de vértice y el relleno, que viven en ESTA
                // fuente GeoJSON, se quedaban rezagados detrás del trazo
                // real hasta que algo MÁS forzaba un repintado. Reportado
                // con captura: "todo se mueve fluido menos los vértices y
                // el área de la geometría".
                map.triggerRepaint();
            } else {
                map.addSource('dibujo', { type: 'geojson', data: datos });
                map.addLayer({
                    id: 'dibujo-relleno',
                    type: 'fill',
                    source: 'dibujo',
                    filter: ['==', ['geometry-type'], 'Polygon'],
                    paint: { 'fill-color': color, 'fill-opacity': 0.22 },
                });
                map.addLayer({
                    id: 'dibujo-vertices',
                    type: 'circle',
                    source: 'dibujo',
                    // El recién puesto queda FUERA de esta capa: lo dibuja
                    // `dibujo-vertice-alta`, que es la que lo hace cuajar (ver
                    // `pulsar`). Si lo pintaran las dos, esta lo enseñaría ya
                    // a tamaño completo y taparía la entrada de la otra.
                    filter: ['all', ['==', ['geometry-type'], 'Point'], ['!=', ['get', 'cierre'], 1], ['!=', ['get', 'nuevo'], 1]],
                    paint: {
                        'circle-radius': 6,
                        // Centro oscuro y aro del color del lindero: con el
                        // lindero claro, un centro claro dejaba el punto
                        // entero blanco sobre la foto.
                        'circle-color': c.dibujoFilo,
                        'circle-stroke-width': 3,
                        'circle-stroke-color': color,
                    },
                });
                // Halo del vértice recién colocado. Capa aparte y no un
                // cambio de radio sobre la de todos: el pulso tiene que
                // afectar SOLO al que acabas de poner, no hacer parpadear los
                // anteriores.
                map.addLayer({
                    id: 'dibujo-vertice-nuevo',
                    type: 'circle',
                    source: 'dibujo',
                    filter: ['all', ['==', ['geometry-type'], 'Point'], ['==', ['get', 'nuevo'], 1]],
                    paint: {
                        'circle-radius': 6,
                        'circle-color': 'transparent',
                        'circle-stroke-width': 2,
                        'circle-stroke-color': color,
                        'circle-stroke-opacity': 0,
                    },
                });
                // El vértice recién puesto, con su propia capa para poder
                // hacerlo CUAJAR al aparecer. Se reportó que los puntos salían
                // secos, sin la entrada liquid glass del resto de la app.
                // `pulsar` le anima el radio desde cero con sobrepaso, que es
                // el equivalente de la escala de §11 en una capa de círculos —
                // el desenfoque no existe aquí, así que la sensación de materia
                // la tienen que dar el sobrepaso y la opacidad.
                map.addLayer({
                    id: 'dibujo-vertice-alta',
                    type: 'circle',
                    source: 'dibujo',
                    filter: ['all', ['==', ['geometry-type'], 'Point'], ['!=', ['get', 'cierre'], 1], ['==', ['get', 'nuevo'], 1]],
                    paint: {
                        'circle-radius': 6,
                        // Centro oscuro y aro del color del lindero: con el
                        // lindero claro, un centro claro dejaba el punto
                        // entero blanco sobre la foto.
                        'circle-color': c.dibujoFilo,
                        'circle-stroke-width': 3,
                        'circle-stroke-color': color,
                    },
                });
                // Vértice de cierre: más grande y con anillo, y crece todavía
                // más al acercarse el puntero. En una pantalla táctil no hay
                // puntero, pero el tamaño mayor ya lo distingue sin depender
                // del hover.
                map.addLayer({
                    id: 'dibujo-vertice-cierre',
                    type: 'circle',
                    source: 'dibujo',
                    filter: ['all', ['==', ['geometry-type'], 'Point'], ['==', ['get', 'cierre'], 1]],
                    paint: {
                        'circle-radius': 9,
                        'circle-color': color,
                        'circle-stroke-width': 4,
                        'circle-stroke-color': c.dibujoFilo,
                    },
                });
            }

            // El color puede cambiar sin que se añada un vértice (el anillo
            // pasa a cruzarse, o el usuario cambia de tema), así que se
            // reaplica en cada pasada y no solo al crear las capas.
            if (map.getLayer('dibujo-relleno')) {
                map.setPaintProperty('dibujo-relleno', 'fill-color', color);
                // El relleno solo aparece con el polígono CERRADO: mientras se
                // marcan esquinas, una mancha que crece a cada toque tapa la
                // foto justo donde el usuario está mirando para decidir dónde
                // poner la siguiente.
                // Con relieve (capa 3D del trazo) el relleno lo pinta esa capa
                // en el mismo cuadro que el contorno: en esta fuente GeoJSON
                // llegaba varios cuadros tarde al mover el trazo.
                map.setPaintProperty('dibujo-relleno', 'fill-opacity', dibujoCerrado && !terrain ? 0.08 : 0);
            }
            // Las esquinas se APAGAN con opacidad, no se dejan de crear: el
            // resto del efecto (y varios de más abajo) dan por hecho que las
            // capas existen —les cambian el color, las filtran, mueven el
            // vértice de cierre—. Quitarlas obligaría a poner una guarda en
            // cada uno de esos sitios, y una guarda olvidada sería un fallo
            // silencioso. Con la opacidad, el trazo se ve y las esquinas no.
            // Con relieve, TODOS los vértices (normal, recién puesto con su
            // halo, cierre) los pinta la capa 3D del trazo en el mismo cuadro
            // que el contorno: estas capas GeoJSON llegaban tarde al mover.
            for (const id of ['dibujo-vertices', 'dibujo-vertice-alta', 'dibujo-vertice-cierre']) {
                if (!map.getLayer(id)) continue;
                map.setPaintProperty(id, 'circle-opacity', dibujoSoloArea || terrain ? 0 : 1);
                map.setPaintProperty(id, 'circle-stroke-opacity', dibujoSoloArea || terrain ? 0 : 1);
            }
            // El ARO del último vértice ("Aquí terminé") es fijo: 22 px. Con
            // relieve lo pinta la capa 3D (llegaba a destiempo al mover el
            // trazo); sin relieve, esta capa. `pulsar` lo hace crecer hasta su
            // sitio al poner un vértice.
            if (map.getLayer('dibujo-vertice-nuevo') && rafPulso == null) {
                const aro = !(dibujoSoloArea || terrain);
                map.setPaintProperty('dibujo-vertice-nuevo', 'circle-radius', 22);
                map.setPaintProperty('dibujo-vertice-nuevo', 'circle-stroke-opacity', aro ? 0.9 : 0);
            }

            if (map.getLayer('dibujo-vertices')) map.setPaintProperty('dibujo-vertices', 'circle-stroke-color', color);
            if (map.getLayer('dibujo-vertice-alta')) map.setPaintProperty('dibujo-vertice-alta', 'circle-stroke-color', color);
            if (map.getLayer('dibujo-vertice-cierre')) map.setPaintProperty('dibujo-vertice-cierre', 'circle-color', color);

            // ── Contorno ────────────────────────────────────────────────────
            //
            // SIN relieve (el mini-mapa del alta de parcela) basta una capa
            // `line` normal: el problema del drapeado —que las lomas se coman
            // el trazo— solo existe cuando hay terreno 3D que drapear. Así el
            // modal no arrastra la capa Three.js ni las consultas de elevación,
            // que ahí serían trabajo tirado.
            if (!terrain) {
                if (!map.getLayer('dibujo-linea-plana')) {
                    map.addLayer({
                        id: 'dibujo-linea-plana',
                        type: 'line',
                        source: 'dibujo',
                        filter: ['==', ['geometry-type'], 'LineString'],
                        layout: { 'line-join': 'round', 'line-cap': 'round' },
                        paint: { 'line-color': color, 'line-width': 3 },
                    });
                    // El filo oscuro, DEBAJO del lindero claro (ver
                    // --map-dibujo-filo en variables.css).
                    map.addLayer({
                        id: 'dibujo-linea-filo',
                        type: 'line',
                        source: 'dibujo',
                        filter: ['==', ['geometry-type'], 'LineString'],
                        layout: { 'line-join': 'round', 'line-cap': 'round' },
                        paint: { 'line-color': c.dibujoFilo, 'line-width': 6 },
                    }, 'dibujo-linea-plana');
                } else {
                    map.setPaintProperty('dibujo-linea-plana', 'line-color', color);
                }
                // Simétrico al `if (terrain) { quitar(); ... }` de la rejilla
                // plana más abajo, pero para el caso inverso: si el trazo
                // arrancó CON terreno, `capaTrazadoRef` (CapaTrazado3D, el
                // contorno+malla 3D) ya existe sobre el mapa. Apagar el
                // terreno solo hacía que este bloque dejara de LLAMAR a su
                // `actualizar()` — la capa Three.js se quedaba puesta,
                // pintando cada fotograma con el último contorno/altura que
                // conoce, mientras esta capa PLANA nueva dibuja el mismo
                // trazo encima a ras de suelo. Dos geometrías del mismo
                // trazo, una viva y otra congelada, compitiendo por el mismo
                // sitio en cada fotograma: eso es el parpadeo/glitch
                // reportado ("empieza a parpadear y buguearse") al apagar el
                // relieve. Se quita igual que hace `quitar()` al vaciar el
                // trazo.
                if (capaTrazadoRef.current) {
                    quitarCapaTrazado(map, capaTrazadoRef.current);
                    capaTrazadoRef.current = null;
                }
                return;
            }

            // ── Contorno 3D, el que sigue el relieve ────────────────────────
            //
            // Se reintenta si el terreno de la zona todavía no había cargado:
            // sin elevación, el cordón se colocaría a cota 0 y se vería hundido
            // bajo el suelo. Mismo criterio que la colocación de los árboles.
            if (!capaTrazadoRef.current) {
                capaTrazadoRef.current = crearCapaTrazado(map);
            }
            const colorHex = Number.parseInt(color.replace('#', ''), 16);
            const filoHex = Number.parseInt(c.dibujoFilo.replace('#', ''), 16);
            const pintarTrazado = () => {
                const tActualizar0 = performance.now();
                const listo = capaTrazadoRef.current?.actualizar({
                    vertices: dibujo,
                    cerrado: dibujoCerrado,
                    color: Number.isNaN(colorHex) ? 0xf1f2ec : colorHex,
                    filo: Number.isNaN(filoHex) ? 0x1e2a2e : filoHex,
                    estilo: estiloVis,
                    // La rejilla YA calculada por quien nos usa, subdivisiones
                    // incluidas. Si no viene, la capa la calcula sola con la
                    // malla base (ver trazadoCapa3d.js).
                    rejilla,
                    angulo: anguloRejilla,
                    enGesto: arrastrandoTrazo,
                    mostrarRejillaEnGesto,
                    // Velo muy tenue: con el lindero claro, más opacidad
                    // lavaba de blanco los cultivos de dentro.
                    relleno: dibujoCerrado ? 0.08 : 0,
                    cerrable,
                    mostrarVertices: !dibujoSoloArea,
                });
                // ── El reintento, con su temporizador GUARDADO ──────────
                //
                // `actualizar` devuelve `false` mientras falte terreno en la
                // zona (sin elevación el cordón se colocaría a cota 0), así
                // que se reintenta hasta que la tesela llegue.
                //
                // El id del temporizador SE GUARDA, y esto no es puntillismo:
                // antes era un `setTimeout` suelto, sin cancelar ni aquí ni en
                // la limpieza del efecto. Como este efecto se vuelve a ejecutar
                // con CADA esquina que se coloca (`dibujo` está en sus
                // dependencias), cada esquina arrancaba una cadena de
                // reintentos NUEVA E INMORTAL, y cada una tenía capturado su
                // propio `dibujo` — el de cuando se creó.
                //
                // Con cuatro esquinas eso son cuatro cadenas vivas llamando a
                // `actualizar()` cada 400 ms, cada una con un prefijo distinto
                // del trazo: la capa recibía 1, 2, 3, 4, 1, 2, 3, 4… lados en
                // bucle, para siempre. Se veía como un contorno al que le
                // faltan lados (en realidad parpadea entre estados), y quedaba
                // llamando a la capa incluso después de salir del modo dibujo.
                // Confirmado con las trazas `[perf][trazadoDeck]` del usuario:
                //
                //     lados=1 → 2 → 3 → 1 → 2 → 3 → 1 …  (nudos idénticos)
                //
                // Cancelar antes de cada reintento Y en la limpieza deja UNA
                // sola cadena viva, la del trazo actual.
                clearTimeout(reintentoTrazado);
                if (listo === false) reintentoTrazado = setTimeout(pintarTrazado, 400);
                perf(`[perf][trazoEfecto] capaTrazadoRef.actualizar=${(performance.now() - tActualizar0).toFixed(1)}ms`
                    + ` nudos=${dibujo.length} listo=${listo}`);
            };
            pintarTrazado();
        };

        // ── Pulso al colocar una esquina ────────────────────────────────────
        //
        // Un anillo que se expande y se desvanece sobre el vértice recién
        // puesto, unos 320 ms. No es decoración: sin él, tocar el mapa y ver
        // aparecer un punto seco no confirmaba que el toque hubiera sido
        // registrado en ESE sitio y no unos píxeles más allá — y sobre foto
        // satelital, con el dedo tapando la zona, esa duda es real.
        //
        // Se anima por rAF con `setPaintProperty` y no con CSS porque el
        // vértice lo dibuja MapLibre dentro del lienzo WebGL: no hay ningún
        // elemento del DOM al que aplicarle una transición.
        const pulsar = () => {
            // Con relieve lo anima la capa 3D (VERT_VERTICES, trazadoCapa3d.js).
            if (terrain || !map.getLayer('dibujo-vertice-nuevo')) return;
            // Se pone a cero ANTES del primer fotograma: la capa conserva el
            // radio con que terminó la animación anterior, y sin esto el
            // vértice nuevo asomaba un fotograma a tamaño completo antes de
            // encogerse para crecer.
            if (map.getLayer('dibujo-vertice-alta') && !terrain) {
                map.setPaintProperty('dibujo-vertice-alta', 'circle-radius', 0);
                map.setPaintProperty('dibujo-vertice-alta', 'circle-opacity', 0);
                map.setPaintProperty('dibujo-vertice-alta', 'circle-stroke-opacity', 0);
            }
            const INICIO = performance.now();
            const DURACION = 320;
            const paso = (ahora) => {
                // Acotado por los DOS lados. `Math.min` solo cerraba por
                // arriba, y el timestamp que entrega `requestAnimationFrame`
                // puede ser ANTERIOR a la marca de `performance.now()` con
                // que se abrió la animación —el navegador entrega el del
                // cuadro que ya estaba en cola—. Con `t` negativo la curva
                // de salida se dispara fuera de [0,1] y MapLibre RECHAZA los
                // valores:
                //
                //     circle-stroke-opacity: 1.0915... is greater than 1
                //     circle-radius: -1.6402... is less than 0
                //
                // Y no es un aviso: `setPaintProperty` lanza, el throw sube
                // desde el rAF y se lleva por delante lo que quedara del
                // montaje del mapa. De ahí el "ahora ni carga".
                const t = Math.min(1, Math.max(0, (ahora - INICIO) / DURACION));
                if (!map.getLayer('dibujo-vertice-nuevo')) return;
                // Salida desacelerada: rápido al principio, frenando al final.
                const e = 1 - Math.pow(1 - t, 3);
                map.setPaintProperty('dibujo-vertice-nuevo', 'circle-radius', 6 + e * 16);
                map.setPaintProperty('dibujo-vertice-nuevo', 'circle-stroke-opacity', 0.9 * Math.min(1, e * 1.6));

                // Y el punto en sí CUAJA: crece desde cero, se pasa un pelo y
                // vuelve a su tamaño. Mismo gesto que la entrada liquid glass
                // del resto de la app, traducido a lo único que una capa de
                // círculos sabe animar. `1.12` es el sobrepaso; sin él la
                // aparición se lee plana por rápida que sea.
                // Con relieve la aparición la anima la capa 3D (ver
                // VERT_VERTICES en trazadoCapa3d.js).
                if (map.getLayer('dibujo-vertice-alta') && !terrain) {
                    const sobrepaso = 1 + 0.12 * Math.sin(Math.PI * Math.min(1, t / 0.85));
                    map.setPaintProperty('dibujo-vertice-alta', 'circle-radius', 6 * e * sobrepaso);
                    map.setPaintProperty('dibujo-vertice-alta', 'circle-opacity', e);
                    map.setPaintProperty('dibujo-vertice-alta', 'circle-stroke-opacity', e);
                }
                if (t < 1) rafPulso = requestAnimationFrame(paso);
                else rafPulso = null;
            };
            rafPulso = requestAnimationFrame(paso);
        };

        // ── Resalte al acercar el puntero al vértice de cierre ──────────────
        //
        // Solo tiene sentido con puntero: en táctil no hay "acercarse" sin
        // tocar, y ahí la pista es el tamaño permanente del vértice.
        //
        // Se mide en PÍXELES contra la posición proyectada, no con
        // `queryRenderedFeatures`: la diana efectiva del toque son 18 px (ver
        // pages/MapPage.jsx) y el resalte tiene que coincidir exactamente con
        // ella, no con el radio pintado del círculo. Si no coincidieran, el
        // vértice se encendería sin que el clic cerrara, o al revés.
        const alMover = (e) => {
            if (!cerrable || !map.getLayer('dibujo-vertice-cierre')) return;
            const primero = map.project(dibujo[0]);
            const cerca = Math.hypot(primero.x - e.point.x, primero.y - e.point.y) <= 18;
            map.getCanvas().style.cursor = cerca ? 'pointer' : '';
            map.setPaintProperty('dibujo-vertice-cierre', 'circle-radius', cerca ? 13 : 9);
            capaTrazadoRef.current?.resaltarCierre?.(cerca);
        };

        cuandoEstiloUsable(map, () => {
            pintar();
            perf(`[perf][trazoEfecto] TOTAL (pintar+contorno)=${(performance.now() - tEfectoTrazo0).toFixed(1)}ms`);
            // Solo al AÑADIR una esquina: deshacer, cerrar o un repintado por
            // otra causa (cambio de color, de estilo) no deben pulsar nada.
            //
            // Y nunca en modo VER (`dibujoSoloArea`): ahí los vértices están
            // apagados a propósito y la animación los volvía a encender un
            // instante, peleándose con la opacidad que se les acaba de
            // poner. Animar algo que nadie mira es, además, trabajo tirado.
            if (!dibujoSoloArea && dibujo.length > verticesPreviosRef.current) {
                pulsar();
            }
            verticesPreviosRef.current = dibujo.length;
        });

        // La elevación del contorno/rejilla se muestreaba UNA sola vez y se
        // quedaba fija para siempre, así que al acercar el zoom —donde
        // MapLibre carga teselas de terreno más finas y el relieve real
        // cambia— la rejilla se quedaba con la altura vieja y se veía
        // rota/hundida contra el suelo nuevo (reportado con capturas: "hago
        // zoom... se rompe malla"). `pintar` ya sabe recalcular todo desde
        // cero, así que basta con volver a llamarlo cuando haga falta.
        //
        // 'zoomend' y NO 'moveend': el contorno/rejilla están anclados a los
        // VÉRTICES de la parcela, que no cambian de sitio al desplazar la
        // cámara — solo se benefician de más ZOOM (mejor resolución del
        // DEM), nunca de puro paneo. Escuchar 'moveend' volvía a muestrear
        // TODO en cada arrastre sin ganar nada a cambio, y con varios
        // arrastres seguidos (o el zoom in/out repetido) se sentía lento de
        // más (reportado: "se pone mega lento... no renderizar todo").
        map.on('zoomend', pintar);


        if (cerrable) map.on('mousemove', alMover);
        return () => {
            // El pulso puede quedar a medias si se sale del modo dibujo justo
            // al colocar una esquina; sin cancelarlo seguiría tocando una capa
            // que ya no existe.
            if (rafPulso != null) cancelAnimationFrame(rafPulso);
            // Sin esto, la cadena de reintentos del contorno sobrevivía al
            // efecto y seguía llamando a la capa después de salir del modo
            // dibujo — ver el comentario largo en `pintarTrazado`.
            clearTimeout(reintentoTrazado);
            map.off('zoomend', pintar);
            map.off('mousemove', alMover);
            // El cursor es del canvas, no de la capa: si no se restaura al
            // salir del modo, la mano se queda pegada por todo el mapa.
            if (map.getCanvas()) map.getCanvas().style.cursor = '';
        };
    }, [dibujo, dibujoCerrado, dibujoInvalido, dibujoCerrable, dibujoSoloArea, dibujoSinRotulos, terrain, rejilla, anguloRejilla, arrastrandoTrazo, mostrarRejillaEnGesto, mapaMontado, estiloVis]);

    // ── Rejilla de mecates (mapas SIN relieve) ──────────────────────────────
    //
    // Con terreno la dibuja CapaTrazado3D, que la amolda al relieve. Sin
    // terreno no hay nada que amoldar y basta una capa `line`, que además es
    // mucho más barata — importa porque esto vive dentro de un modal.
    //
    // El `if (terrain) { quitar(); return; }` de abajo es justo lo que decía
    // este comentario desde siempre pero nunca se llegó a escribir: con
    // terreno encendido, esta capa PLANA se seguía dibujando IGUAL, a la vez
    // que CapaTrazado3D pintaba su propia rejilla ya amoldada al relieve —
    // dos rejillas superpuestas, una plana y otra siguiendo el terreno, que
    // con la cámara inclinada se ven como una malla rota/doblada (reportado
    // con captura: "la malla se renderiza mal"). No se notaba antes porque
    // el único sitio que usa `rejilla` (PintorMecates.jsx) vivía siempre con
    // `terrain={false}` — al encenderlo ahí, quedó expuesto este hueco.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;

        const quitar = () => {
            // El mapa puede haberse ido ya (contexto WebGL perdido, desmontaje):
            // tocarle capas entonces lanza y tumba el componente. Ver `mapaVivo`.
            if (!mapaVivo(map)) return;
            if (map.getLayer('rejilla-mecates')) map.removeLayer('rejilla-mecates');
            if (map.getSource('rejilla-mecates')) map.removeSource('rejilla-mecates');
        };

        if (terrain) { quitar(); return; }
        if (!rejilla || rejilla.length === 0) { quitar(); return; }

        const pintar = () => {
            const datos = {
                type: 'FeatureCollection',
                features: rejilla.map((seg) => ({
                    type: 'Feature', properties: {},
                    geometry: { type: 'LineString', coordinates: seg },
                })),
            };
            const fuente = map.getSource('rejilla-mecates');
            if (fuente) {
                fuente.setData(datos);
                // `setData` marca la fuente como sucia, pero si el mapa está
                // QUIETO puede no llegar a repintar: los cambios se veían solo
                // al mover o hacer zoom, que es lo que forzaba un cuadro nuevo
                // (reportado: "parece ser que sí se actualiza, pero cuando
                // muevo el zoom"). Con esto el cambio se ve en el acto.
                map.triggerRepaint();
                return;
            }
            map.addSource('rejilla-mecates', { type: 'geojson', data: datos });
            map.addLayer({
                id: 'rejilla-mecates',
                type: 'line',
                source: 'rejilla-mecates',
                paint: {
                    // Blanca translúcida, igual que en el mapa grande: va sobre
                    // el relleno de la parcela, que ya es un fondo intermedio.
                    //
                    // 1.4 px y 0.8 de opacidad, no 1 px y 0.55: con el valor
                    // anterior la rejilla se leía sobre foto satelital lisa,
                    // pero desaparecía sobre la vista 3D de un pueblo —tejados,
                    // calles y sombras compitiendo—, y al partir un mecate no
                    // se apreciaba ninguna línea nueva. El dato SÍ llegaba
                    // (medido: la rejilla pasa de 85 a 117 segmentos al
                    // partir); lo que fallaba era verlo.
                    'line-color': '#ffffff',
                    'line-width': 1.4,
                    'line-opacity': 0.8,
                },
            });
        };

        cuandoEstiloUsable(map, pintar);
    }, [rejilla, terrain]);

    // ── Edificios translúcidos cuando hay algo pintado debajo ───────────────
    //
    // Los edificios son `fill-extrusion`: geometría 3D que escribe PROFUNDIDAD.
    // Un relleno plano sobre el suelo —los mecates pintados, la rejilla— queda
    // detrás de ellos y desaparece donde haya una manzana construida. En el
    // mapa general da igual; en el reparto de cultivos NO, porque el usuario
    // pinta un mecate, se lo come un edificio y no tiene forma de saber si
    // quedó pintado o no (reportado: "no se pinta por encima de los edificios,
    // se los come y no me indica qué pasó").
    //
    // No se reordenan capas: con `fill-extrusion` el orden no basta, manda el
    // buffer de profundidad. Lo que sí funciona es bajarles la opacidad — al
    // ser translúcidos, lo del suelo se mezcla y se ve a través.
    //
    // 0.35 y no menos: por debajo los edificios dejan de leerse como volumen y
    // se pierde la referencia urbana, que es justo para lo que están ahí.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        const aplicar = () => {
            if (!map.getLayer('ciudad3d-edificios')) return;
            map.setPaintProperty('ciudad3d-edificios', 'fill-extrusion-opacity', edificiosTenues ? 0.35 : 1);
        };
        cuandoEstiloUsable(map, aplicar);
    }, [edificiosTenues]);

    // ── Mecate señalado ─────────────────────────────────────────────────────
    //
    // Contorno grueso sobre el cuadro al que apunta el puntero (o el último
    // tocado). Sin esto, la ficha de medidas flotante decía "20 × 20 m" sin que
    // nada indicara DE CUÁL de los cuadros hablaba.
    //
    // Capa aparte y no un cambio sobre `celdas-borde`: el resaltado cambia con
    // cada movimiento del ratón, y reconstruir el GeoJSON de todos los mecates
    // pintados a esa frecuencia sería tirar trabajo.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;

        const quitar = () => {
            // El mapa puede haberse ido ya (contexto WebGL perdido, desmontaje):
            // tocarle capas entonces lanza y tumba el componente. Ver `mapaVivo`.
            if (!mapaVivo(map)) return;
            if (map.getLayer('celda-foco')) map.removeLayer('celda-foco');
            if (map.getLayer('celda-foco-relleno')) map.removeLayer('celda-foco-relleno');
            if (map.getSource('celda-foco')) map.removeSource('celda-foco');
        };

        if (!celdaResaltada) { quitar(); return; }

        const pintar = () => {
            const datos = {
                type: 'Feature',
                properties: {},
                geometry: { type: 'Polygon', coordinates: [[...celdaResaltada, celdaResaltada[0]]] },
            };
            const fuente = map.getSource('celda-foco');
            if (fuente) {
                fuente.setData(datos);
                // `setData` marca la fuente como sucia, pero si el mapa está
                // QUIETO puede no llegar a repintar: los cambios se veían solo
                // al mover o hacer zoom, que es lo que forzaba un cuadro nuevo
                // (reportado: "parece ser que sí se actualiza, pero cuando
                // muevo el zoom"). Con esto el cambio se ve en el acto.
                map.triggerRepaint();
                return;
            }

            map.addSource('celda-foco', { type: 'geojson', data: datos });
            // Un velo claro además del contorno: sobre foto satelital un
            // contorno solo se pierde entre la rejilla blanca.
            map.addLayer({
                id: 'celda-foco-relleno',
                type: 'fill',
                source: 'celda-foco',
                paint: {
                    'fill-color': '#ffffff',
                    'fill-opacity': 0.22,
                    'fill-opacity-transition': { duration: 160 },
                },
            });
            map.addLayer({
                id: 'celda-foco',
                type: 'line',
                source: 'celda-foco',
                paint: {
                    'line-color': '#ffffff',
                    'line-width': 2.5,
                    // Transiciones sobre el resaltado: al pasar de un mecate a
                    // otro, el contorno y el velo se funden en vez de saltar.
                    // Sin esto, señalar cuadros seguidos con el ratón era un
                    // parpadeo duro (reportado: "no hay animaciones entre
                    // mecates al seleccionar, deseleccionar o focusear").
                    //
                    // Son `*-transition` de MapLibre, no CSS: la capa vive
                    // dentro del lienzo WebGL y no hay elemento del DOM al que
                    // aplicarle una transición.
                    'line-opacity-transition': { duration: 160 },
                    'line-width-transition': { duration: 160 },
                },
            });
        };

        cuandoEstiloUsable(map, pintar);
    }, [celdaResaltada]);

    // ── Mecates pintados ────────────────────────────────────────────────────
    //
    // Fuente y capa aparte del trazado: el reparto de cultivos cambia mucho más
    // a menudo que el contorno (una celda por toque, y arrastrando van muchas
    // seguidas), y mezclarlos obligaría a reconstruir el GeoJSON del contorno en
    // cada pincelada.
    //
    // El color va POR RASGO (`['get', 'color']`) en vez de una capa por cultivo:
    // así añadir cultivos a la paleta no añade capas al estilo.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;

        const quitar = () => {
            // El mapa puede haberse ido ya (contexto WebGL perdido, desmontaje):
            // tocarle capas entonces lanza y tumba el componente. Ver `mapaVivo`.
            if (!mapaVivo(map)) return;
            if (map.getLayer('cultivos-3d')) map.removeLayer('cultivos-3d');
            capaCultivosRef.current = null;
            if (map.getLayer('celdas-relleno')) map.removeLayer('celdas-relleno');
            if (map.getLayer('celdas-borde')) map.removeLayer('celdas-borde');
            if (map.getSource('celdas')) map.removeSource('celdas');
        };

        if (!celdasFiltradas || celdasFiltradas.length === 0) {
            quitar();
            return;
        }

        const pintar = () => {
            // Los surcos a escala encima del color del mecate (ver
            // utils/cultivosCapa3d.js). La capa se crea al primer mecate y se
            // vuelve a crear si MapLibre la quitó (cambio de estilo).
            if (!capaCultivosRef.current || !map.getLayer('cultivos-3d')) {
                capaCultivosRef.current = crearCapaCultivos(map);
            }
            capaCultivosRef.current.actualizar(celdasFiltradas);
            const datos = {
                type: 'FeatureCollection',
                features: celdasFiltradas.map((c) => ({
                    type: 'Feature',
                    properties: { color: c.color, sinUsar: Boolean(c.sinUsar) },
                    geometry: { type: 'Polygon', coordinates: [[...c.esquinas, c.esquinas[0]]] },
                })),
            };
            const fuente = map.getSource('celdas');
            if (fuente) {
                fuente.setData(datos);
                // `setData` marca la fuente como sucia, pero si el mapa está
                // QUIETO puede no llegar a repintar: los cambios se veían solo
                // al mover o hacer zoom, que es lo que forzaba un cuadro nuevo
                // (reportado: "parece ser que sí se actualiza, pero cuando
                // muevo el zoom"). Con esto el cambio se ve en el acto.
                map.triggerRepaint();
                return;
            }

            map.addSource('celdas', { type: 'geojson', data: datos });
            map.addLayer({
                id: 'celdas-relleno',
                type: 'fill',
                source: 'celdas',
                // Translúcido a propósito: el usuario tiene que seguir viendo la
                // foto para decidir qué sembrar en cada cuadro.
                paint: {
                    'fill-color': ['get', 'color'],
                    // Un mecate SIN USAR no lleva color: se queda la foto y
                    // la división blanca. Pintado de gris verdoso parecía
                    // otro cultivo más.
                    'fill-opacity': ['case', ['boolean', ['get', 'sinUsar'], false], 0, 0.5],
                    // El color se funde al repintar un mecate con otro cultivo,
                    // en vez de cambiar de golpe.
                    'fill-color-transition': { duration: 180 },
                },
            });
            // Borde BLANCO, no del color del cultivo. La división entre mecates
            // es la misma rejilla siempre —dice dónde acaba un cuadro y empieza
            // el siguiente—, así que pintarla del color del cultivo hacía que
            // pareciera parte del dato en vez de la cuadrícula, y dos mecates
            // del mismo cultivo se fundían en una sola mancha sin separación
            // visible. En blanco se sigue viendo la división aunque todo el
            // bloque sea del mismo color.
            map.addLayer({
                id: 'celdas-borde',
                type: 'line',
                source: 'celdas',
                paint: { 'line-color': '#ffffff', 'line-width': 1, 'line-opacity': 0.75 },
            });
        };

        cuandoEstiloUsable(map, pintar);
    }, [celdasFiltradas]);

    // Casillas de despliegue (Endfield): el mecate con borde amarillo ácido y
    // relleno algo más tenue, como las casillas del Arknights original. Va
    // aparte del efecto de arriba (que crea las capas) para no rehacer
    // fuentes por un cambio de estilo.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        const aplicar = () => {
            if (!mapaVivo(map) || !map.getLayer('celdas-borde')) return;
            const e = estiloVis === 'endfield';
            map.setPaintProperty('celdas-borde', 'line-color', e ? '#FFE600' : '#ffffff');
            map.setPaintProperty('celdas-borde', 'line-width', e ? 1.6 : 1);
            map.setPaintProperty('celdas-borde', 'line-opacity', e ? 0.6 : 0.75);
            map.setPaintProperty('celdas-relleno', 'fill-opacity',
                ['case', ['boolean', ['get', 'sinUsar'], false], 0, e ? 0.34 : 0.5]);
        };
        cuandoEstiloUsable(map, aplicar);
    }, [estiloVis, celdasFiltradas]);


    // ── El trazado del riego: dónde va cada cinta, cada aspersor y el
    //    equipo, con sprites que siempre encaran la cámara ────────────────
    //
    // El backend lo calcula sobre la geometría real de los mecates
    // (backend/app/calculos/trazado.py) y aquí solo se pinta. Dos capas de
    // símbolos y una de líneas:
    //
    //   · las CINTAS son LineString y se dibujan como línea, con un sprite
    //     de gota repetido encima (`symbol-placement: line`) — una cinta no
    //     es un punto, y ponerle un solo icono al centro no diría por dónde
    //     pasa;
    //   · los ASPERSORES y el EQUIPO son puntos, un sprite cada uno.
    //
    // El COLOR lo pone el sector, no el cultivo: lo que hay que leer de un
    // vistazo es qué se riega junto, y el cultivo ya se ve en los mecates
    // de abajo.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;

        const IDS = ['riego-lineas-halo', 'riego-lineas',
                     'riego-zona-equipo', 'riego-zona-equipo-filo',
                     'riego-cableado-halo', 'riego-cableado', 'riego-tuberia',
                     'riego-manguera',
                     // Las tres etiquetas nuevas TIENEN que estar aquí:
                     // esta lista es la que las quita antes de volver a
                     // pintar, y una capa que no se quita hace que el
                     // siguiente `addLayer` lance por id repetido y tumbe
                     // el mapa entero.
                     'riego-tuberia-etiqueta', 'riego-tuberia-ramal',
                     'riego-tuberia-ejemplo',
                     // El flujo de agua sobre la conducción (línea de
                     // guiones que camina, ver `_latidoFlujoRef`).
                     'riego-tuberia-flujo',
                     'riego-gotas-lejos', 'riego-gotas', 'riego-emisores-lejos',
                     'riego-emisores', 'riego-emisores-alzado', 'riego-equipo'];
        const quitar = () => {
            // El mapa puede haberse ido ya (contexto WebGL perdido, desmontaje):
            // tocarle capas entonces lanza y tumba el componente. Ver `mapaVivo`.
            if (!mapaVivo(map)) return;
            IDS.forEach((id) => { if (map.getLayer(id)) map.removeLayer(id); });
            // `riego-goteros-src`: los goteros son geometría de PUNTOS
            // propia, no un punteado sobre las cintas — ver
            // utils/goterosAlineados.js para el porqué.
            ['riego-trazado', 'riego-equipo-src', 'riego-goteros-src'].forEach((id) => {
                if (map.getSource(id)) map.removeSource(id);
            });
            if (map.getLayer('riego-3d')) map.removeLayer('riego-3d');
            capaRiegoRef.current = null;
        };

        if (!trazadoRiego) { quitar(); return; }

        const pintar = () => {
            registrarSpritesRiego(map);

            const emisores = trazadoRiego.emisores
                ?? { type: 'FeatureCollection', features: [] };
            const equipo = trazadoRiego.equipo
                ?? { type: 'FeatureCollection', features: [] };

            const refrescar = (idFuente, datos) => {
                const f = map.getSource(idFuente);
                if (f) { f.setData(datos); return true; }
                // `generateId`: le pone a cada rasgo un id (su índice en la
                // colección), que es lo que `setFeatureState` necesita para
                // poder atenuar los iconos que un árbol tapa — ver el efecto
                // "iconos del riego tapados por un árbol" más abajo.
                map.addSource(idFuente, { type: 'geojson', data: datos, generateId: true });
                return false;
            };
            const yaEstaba = refrescar('riego-trazado', emisores);
            refrescar('riego-equipo-src', equipo);
            // Los goteros, como puntos con la fase compartida. Se recalculan
            // con el trazado (no con el zoom): la rejilla va en METROS, así
            // que una vez puesta ya no se mueve por acercarse — que era
            // justamente lo que hacía bailar la fase y salir las diagonales.
            // La separación REAL de goteros, del backend (cada cinta trae
            // `separacion_goteros_m`, resuelta con la regla del sistema:
            // lo que puso el agricultor, o su preset). Sin ella, el respaldo
            // de siempre. Reportado: "cuántos goteros y a qué separación,
            // tráelo del backend".
            const sepGoteros = emisores?.features?.find((f) => f?.properties?.separacion_goteros_m > 0)
                ?.properties.separacion_goteros_m;
            refrescar('riego-goteros-src', goterosAlineados(emisores, { separacionM: sepGoteros }));
            // Con relieve, tuberías, cintas y cables van en 3D contra la
            // profundidad de árboles y cultivos (utils/riegoCapa3d.js); las
            // capas `line` planas quedaban tapadas por los cultivos a escala.
            if (terrain) {
                if (!capaRiegoRef.current || !map.getLayer('riego-3d')) capaRiegoRef.current = crearCapaRiego(map);
                capaRiegoRef.current.actualizar({ emisores, equipo });
                acomodarCapas(map);
            }
            if (yaEstaba) { map.triggerRepaint(); return; }

            // Un color por sector, ciclando: "estos van juntos". Los tonos
            // salen de la paleta validada del proyecto y no de una lista
            // escrita aquí a mano — es una serie categórica como cualquier
            // otra, y tenerla en dos sitios garantizaba que se separaran.
            const COLOR_SECTOR = [
                'match', ['%', ['get', 'sector'], COLORES_SECTOR.length],
                ...COLORES_SECTOR.flatMap((c, i) => [i, c]).slice(0, -2),
                COLORES_SECTOR[COLORES_SECTOR.length - 1],
            ];

            // El HALO de las mangueras, debajo de ellas. Misma razón que el
            // de los sprites: sobre foto aérea una línea de color se pierde
            // en cuanto pasa por encima de un tono parecido, y las de goteo
            // pasan por toda la parcela. Una línea clara más ancha por
            // debajo las despega del suelo sea cual sea el suelo.
            map.addLayer({
                id: 'riego-lineas-halo', type: 'line', source: 'riego-trazado',
                // Desde z18, igual que los goteros de cerca. La vista lejana
                // enseña UNA gota por tira y nada más: con las cintas
                // dibujadas debajo se veía un rayado que se comía la única
                // marca que ahí importa. Dos vistas, cada una con lo suyo.
                minzoom: 18,
                filter: ['==', ['geometry-type'], 'LineString'],
                paint: {
                    'line-color': RIEGO_HALO,
                    'line-width': ['interpolate', ['linear'], ['zoom'],
                                   14, 3.0, 18, 5.4],
                    'line-opacity': 0.55,
                    'line-blur': 0.5,
                },
            });
            map.addLayer({
                id: 'riego-lineas', type: 'line', source: 'riego-trazado',
                // Desde z18, igual que los goteros de cerca. La vista lejana
                // enseña UNA gota por tira y nada más: con las cintas
                // dibujadas debajo se veía un rayado que se comía la única
                // marca que ahí importa. Dos vistas, cada una con lo suyo.
                minzoom: 18,
                filter: ['==', ['geometry-type'], 'LineString'],
                paint: {
                    // El azul del agua, no el color del sector.
                    //
                    // Iban del color de su turno de riego, y con eso una
                    // manguera podía salir naranja, morada o verde: nada en
                    // el mapa decía "esto es una conducción de agua". El
                    // sector se sigue leyendo en los goteros, que son los
                    // que se cuentan por turno.
                    'line-color': RIEGO_AGUA,
                    // Más gruesa al acercarse: a 1.5 fijo, una parcela con
                    // 54 cintas se veía como un rayado gris sin forma.
                    'line-width': ['interpolate', ['linear'], ['zoom'],
                                   14, 1.2, 18, 2.6],
                    'line-opacity': 0.92,
                },
            });
            // ── Los goteros, en DOS estados ────────────────────────────
            //
            // Igual que los aspersores, y por lo mismo. Antes era UNA capa
            // con las gotas repartidas cada 58 px de pantalla: de lejos
            // salían decenas amontonadas sobre cada cinta —"superpuestos a
            // varias capas"— y de cerca seguían a una separación de
            // pantalla que no tiene nada que ver con dónde están los
            // goteros de verdad.
            //
            //   LEJOS  hasta z18: UNA gota por cinta, en el centro de la
            //          línea (`line-center`). Lo que se lee ahí es "esta
            //          tira se riega por goteo", no cuántos emisores hay.
            //   CERCA  desde z18: TODOS los goteros, a su DISTANCIA REAL.
            //
            // La distancia real se consigue haciendo que `symbol-spacing`
            // —que va en píxeles— siga la escala del mapa: a cada zoom se
            // pone los píxeles que mide sobre el terreno la separación
            // entre goteros. Así al acercarse se separan como se separan
            // en el campo, en vez de quedarse a un punteado fijo.
            map.addLayer({
                // Goteros vistos desde ARRIBA y pegados al suelo (esta capa
                // y la de abajo). Parados de frente a la cámara (`viewport`
                // con ancla abajo), los de las cintas que se alejan se
                // apilaban en columnas que se leían como tubos cruzando la
                // parcela en diagonal.
                id: 'riego-gotas-lejos', type: 'symbol', source: 'riego-trazado',
                maxzoom: UMBRAL_ZOOM_GOTEROS,
                filter: ['==', ['geometry-type'], 'LineString'],
                layout: {
                    'icon-image': 'riego-gotero',
                    // UNA por línea, en su centro, y GRANDE: es la única
                    // marca que dice "esta tira se riega por goteo", así que
                    // tiene que verse. A 0.7 quedaba como una mota.
                    // (`TAMANO_ICONO_GOTEROS_LEJOS`, data/riegoAjustes.js).
                    'symbol-placement': 'line-center',
                    'icon-size': ['interpolate', ['linear'], ['zoom'], ...TAMANO_ICONO_GOTEROS_LEJOS],
                    'icon-allow-overlap': false,
                    'icon-padding': 12,
                    'icon-pitch-alignment': 'map',
                    'icon-rotation-alignment': 'map',
                    'icon-anchor': 'center',
                },
                paint: { 'icon-color': COLOR_SECTOR, 'icon-opacity': terrain ? 0 : 1 },
            });
            map.addLayer({
                // ── Los goteros de CERCA: PUNTOS, no punteado sobre la línea
                //
                // Iba con `symbol-placement: 'line'` y `symbol-spacing` en
                // píxeles sobre las propias cintas. MapLibre cuenta ese
                // espaciado desde el PRIMER VÉRTICE DE CADA LÍNEA, así que
                // cada cinta tenía su propia fase; y como el borde de la
                // parcela por donde arrancan es oblicuo a los mecates, el
                // gotero k de cada cinta quedaba escalonado respecto al de
                // la vecina y la vista los unía en una RAYA DIAGONAL.
                //
                // Reportado dos veces. La primera se cambió el sprite (de
                // un dibujo de pie a una mancha vista desde arriba) y la
                // diagonal siguió, porque nunca fue el sprite: era el
                // reparto. "Después de un tiempo extrañamente se arreglan y
                // se ven bien, o sea en vertical en paralelo" encaja con lo
                // mismo — al cambiar el zoom cambia el espaciado en
                // píxeles, con él la fase de cada cinta, y a veces caía una
                // combinación en la que las filas sí se leían rectas.
                //
                // Ahora los goteros son geometría de puntos propia, puestos
                // sobre una rejilla en METROS común a toda la parcela
                // (utils/goterosAlineados.js). Las filas salen
                // perpendiculares a las cintas a cualquier zoom, porque la
                // fase ya no depende de píxeles.
                id: 'riego-gotas', type: 'symbol', source: 'riego-goteros-src',
                minzoom: UMBRAL_ZOOM_GOTEROS,
                layout: {
                    'icon-image': 'riego-gotero',
                    // (`TAMANO_ICONO_GOTEROS_CERCA`, data/riegoAjustes.js).
                    'icon-size': ['interpolate', ['linear'], ['zoom'], ...TAMANO_ICONO_GOTEROS_CERCA],
                    // Sin colisión: aquí se está mirando dónde cae cada
                    // gotero, y esconder unos cuantos rompería la rejilla
                    // que es justo lo que hay que poder leer.
                    'icon-allow-overlap': true,
                    'icon-ignore-placement': true,
                    // Pegados al suelo y sin girar con la cámara: es una
                    // mancha de riego vista desde arriba, no una pieza de
                    // pie. Con `viewport` volvían las columnas.
                    'icon-pitch-alignment': 'map',
                    'icon-rotation-alignment': 'map',
                    'icon-anchor': 'center',
                },
                paint: { 'icon-color': COLOR_SECTOR, 'icon-opacity': terrain ? 0 : 1 },
            });
            // ── Los aspersores, en DOS estados ─────────────────────────
            //
            // De lejos y de cerca no hace falta lo mismo, y mezclarlo daba
            // lo peor de ambos: unos cuantos aspersores diminutos que
            // aparecían y desaparecían según el encuadre, como si el mapa
            // no acabara de cargar.
            //
            // Ahora son dos capas con su franja de zoom, sin solaparse:
            //
            //   LEJOS  hasta z17: se dejan colisionar, así que MapLibre
            //          esconde los que se pisan y queda uno por zona. Lo
            //          que se lee ahí es "por aquí va aspersión", no
            //          cuántos hay.
            //   CERCA  desde z17: TODOS, grandes y sin ocultarse. Ahí sí se
            //          está mirando la posición final de cada pieza.
            map.addLayer({
                id: 'riego-emisores-lejos', type: 'symbol', source: 'riego-trazado',
                maxzoom: UMBRAL_ZOOM_ASPERSORES,
                filter: ['==', ['geometry-type'], 'Point'],
                layout: {
                    'icon-image': 'riego-aspersor',
                    // (`TAMANO_ICONO_ASPERSORES_LEJOS`, data/riegoAjustes.js).
                    'icon-size': ['interpolate', ['linear'], ['zoom'], ...TAMANO_ICONO_ASPERSORES_LEJOS],
                    // Que se pisen y se escondan: eso ES el nivel de
                    // detalle de lejos.
                    'icon-allow-overlap': false,
                    'icon-padding': 14,
                    // Pegado al suelo, como el gotero. Iba en `viewport`
                    // con ancla abajo (dibujo de perfil encarando la
                    // cámara) y eso es lo que apilaba los de las filas que
                    // se alejan en columnas leídas como diagonales — el
                    // mismo defecto que ya se corrigió en los goteros. Ver
                    // `abanico` en utils/spritesRiego.js.
                    'icon-pitch-alignment': 'map',
                    'icon-rotation-alignment': 'map',
                    'icon-anchor': 'center',
                },
                paint: { 'icon-color': COLOR_SECTOR, 'icon-opacity': terrain ? 0 : 1 },
            });
            map.addLayer({
                id: 'riego-emisores', type: 'symbol', source: 'riego-trazado',
                minzoom: UMBRAL_ZOOM_ASPERSORES,
                filter: ['==', ['geometry-type'], 'Point'],
                layout: {
                    'icon-image': 'riego-aspersor',
                    // Grandes: un aspersor es UNA pieza que hay que poder
                    // señalar con el dedo, no un punto.
                    // (`TAMANO_ICONO_ASPERSORES_CERCA`, data/riegoAjustes.js).
                    // Exponencial de base 2, como el equipo: los dos
                    // últimos tramos duplican por nivel, que es lo que hace
                    // que el disco conserve sus metros al acercarse.
                    'icon-size': ['interpolate', ['exponential', 2], ['zoom'], ...TAMANO_ICONO_ASPERSORES_CERCA],
                    'icon-allow-overlap': true,
                    'icon-ignore-placement': true,
                    // Desde arriba y pegado al suelo: lo que interesa de un
                    // aspersor en un plano es DÓNDE cae su agua, y así
                    // además no se apilan en columnas al inclinar la
                    // cámara (ver la capa de lejos, justo arriba).
                    'icon-pitch-alignment': 'map',
                    'icon-rotation-alignment': 'map',
                    'icon-anchor': 'center',
                },
                paint: {
                    'icon-color': COLOR_SECTOR,
                    // Atenuado cuando un árbol se interpone: el MISMO
                    // lenguaje de los rayos X de las tuberías 3D
                    // (utils/riegoCapa3d.js, 0.38). Ver `tapado` más abajo.
                    // Con relieve lo dibuja el 3D: el aspersor de pie, a
                    // escala, y su disco de riego con el `alcance_m` de la
                    // ficha del producto (utils/equipoModelos3d.js). Se
                    // pierde la animación del abanico a cambio de que el
                    // tamaño sea real y continuo con el zoom, que es lo que
                    // se reportó dos veces.
                    'icon-opacity': opacidadIcono(terrain),
                },
            });
            // ── Y la CABEZA de pie, solo de cerca ──────────────────────
            //
            // Reportado: "el aspersor actual parece más vista aérea que un
            // aspersor sprite 3D". El disco de arriba se queda —pegado al
            // suelo es lo que evita que cientos de figuras se apilen en
            // columnas al inclinar la cámara, que es por lo que se cambió en
            // su día— y encima se planta la pieza, de pie.
            //
            // Desde z19: ahí caben unas pocas en pantalla, así que las
            // columnas no pueden volver. Ver `alzadoAspersor` en
            // utils/spritesRiego.js.
            map.addLayer({
                id: 'riego-emisores-alzado', type: 'symbol', source: 'riego-trazado',
                minzoom: 19,
                filter: ['==', ['geometry-type'], 'Point'],
                layout: {
                    'icon-image': 'riego-aspersor-alzado',
                    // Mismo techo real que el resto (data/riegoAjustes.js):
                    // una cabeza de aspersor mide medio metro largo, y de
                    // z21 en adelante eso es lo que se dibuja.
                    'icon-size': ['interpolate', ['exponential', 2], ['zoom'],
                                  19, 0.5, 21, 0.62, 22, 1.24],
                    'icon-allow-overlap': true,
                    'icon-ignore-placement': true,
                    // De pie y encarando la cámara: es una PIEZA, no una
                    // mancha de agua en el suelo.
                    'icon-pitch-alignment': 'viewport',
                    'icon-rotation-alignment': 'viewport',
                    'icon-anchor': 'bottom',
                },
                paint: { 'icon-opacity': opacidadIcono(terrain) },
            });
            // ── El circuito, no cuatro dibujos sueltos ─────────────────
            //
            // Un sistema de bombeo solar es una cadena: los módulos
            // alimentan al controlador, el controlador manda a la bomba y
            // la bomba empuja el agua al terreno. Sin estas líneas había
            // cuatro figuras junto a una esquina y nada que dijera cómo se
            // relacionan.
            //
            // Las posiciones las manda el backend con la geometría (ver
            // calculos/trazado.py::sprites_equipo): dibujarlas aquí sería
            // repetir el reparto de las piezas y que las dos copias se
            // separaran con el primer cambio.
            // ── La ZONA del equipo, debajo de todo ─────────────────────
            //
            // Un recinto que envuelve la bomba, el controlador y los
            // paneles. En el mapa, la instalación queda junto a los mecates
            // y no había nada que dijera cuál es cuál: se pidió que la
            // distinción fuera evidente para el agricultor, y en un plano de
            // verdad esa distinción se dibuja.
            //
            // Discontinuo y sin relleno fuerte: marca un área reservada, no
            // una superficie de cultivo — que es justo lo contrario de lo
            // que dicen los rellenos de los mecates.
            map.addLayer({
                id: 'riego-zona-equipo', type: 'fill', source: 'riego-equipo-src',
                filter: ['==', ['get', 'tipo'], 'zona_equipo'],
                paint: {
                    // Terracota (`--map-equipo`) y no el gris metal del
                    // diagrama: sobre foto satelital el gris y el azul se
                    // apagan contra el verde de selva y el pardo de milpa,
                    // y el recinto se perdía — reportado: "se ve un grid
                    // demasiado pálido [...] en el azul no contrasta, se
                    // opaca o se pierde con el fondo". Mismo criterio que
                    // §10 ya fija para el marcador, y el MISMO color que la
                    // vista previa de CuadriculaPozo.jsx, para que marcar
                    // el pozo y ver el resultado hablen el mismo idioma.
                    'fill-color': token('--map-equipo', '#a33c1f'),
                    'fill-opacity': 0.3,
                },
            });
            map.addLayer({
                id: 'riego-zona-equipo-filo', type: 'line', source: 'riego-equipo-src',
                filter: ['==', ['get', 'tipo'], 'zona_equipo'],
                paint: {
                    'line-color': token('--map-equipo', '#a33c1f'),
                    'line-width': 2.2,
                    'line-dasharray': [3, 2.5],
                    'line-opacity': 0.95,
                },
            });

            // El halo va DEBAJO: un trazo oscuro sobre la foto del terreno se
            // pierde, y con el filo claro se lee sobre cualquier fondo. Es el
            // mismo recurso que usan las líneas de riego.
            map.addLayer({
                id: 'riego-cableado-halo', type: 'line', source: 'riego-equipo-src',
                filter: ['in', ['get', 'tipo'],
                         ['literal', ['cable_cc', 'cable_bomba', 'tuberia', 'manguera_red']]],
                paint: {
                    // La tubería (PVC claro) lleva FILO oscuro; lo demás, el
                    // halo claro de siempre.
                    'line-color': ['match', ['get', 'tipo'], 'tuberia', RIEGO_PVC_FILO, RIEGO_HALO],
                    // Acompaña el engrosado de la tubería de abajo: un halo
                    // más estrecho que su línea deja de ser halo. La
                    // manguera, más delgada, con su halo a la medida.
                    'line-width': ['interpolate', ['linear'], ['zoom'],
                                   14, ['match', ['get', 'tipo'], 'manguera_red', 3.6, 6.0],
                                   19, ['match', ['get', 'tipo'], 'manguera_red', 7.4, 11.0]],
                    'line-opacity': 0.85,
                },
            });
            map.addLayer({
                id: 'riego-tuberia', type: 'line', source: 'riego-equipo-src',
                filter: ['==', ['get', 'tipo'], 'tuberia'],
                paint: {
                    // El agua: más gruesa que el cable, porque es lo que
                    // hay que enterrar y lo que se compra por metro.
                    //
                    // Y más gruesa que antes (iba 2.0 → 5.0). Pedido:
                    // "estaría cool que hagas más visibles las tuberías".
                    // Sobre foto aérea, con el recinto del equipo en
                    // terracota al lado y los mecates de color debajo, una
                    // línea de 2 px a z14 se perdía — y es la pieza que
                    // explica por dónde llega el agua.
                    //
                    // OJO: con relieve encendido esta capa va a opacidad 0
                    // (más abajo) y dibuja `riego-3d`, así que el ancho que
                    // de verdad se ve sale de `ESTILOS_RIEGO` en
                    // utils/riegoLineas.js. Los dos tienen que ir a la par:
                    // subir solo este no cambiaba nada en pantalla.
                    'line-color': RIEGO_PVC,
                    'line-width': ['interpolate', ['linear'], ['zoom'],
                                   14, 3.2, 19, 7.5],
                    'line-opacity': 0.97,
                },
            });
            // ── Por dónde VA el agua ───────────────────────────────────
            //
            // Una línea azul dice "aquí hay un tubo", no dice hacia dónde
            // corre el agua. Pedido: "anexar una animación de dónde va el
            // flujo de agua".
            //
            // Se hace con guiones que caminan sobre la tubería
            // (`line-dasharray` cambiando de fase, ver `PASOS_FLUJO` y el
            // latido más abajo) y NO con un patrón de imagen animada:
            // `line-dasharray` es una propiedad de pintado normal, así que
            // basta con `setPaintProperty` en el latido que este efecto ya
            // tiene para los sprites. Un patrón animado habría que
            // resubirlo al atlas en cada cuadro.
            //
            // El sentido sale del orden de los vértices, que el backend
            // tiende SIEMPRE desde el pozo hacia el terreno
            // (calculos/trazado.py::_red_conduccion: el tronco con
            // `bloque: None` va primero, y luego cada ramal del más cercano
            // al más lejano). O sea que los guiones corren en la dirección
            // en la que de verdad empuja la bomba.
            // ── La MANGUERA entre los mecates ───────────────────────────
            //
            // El tramo de la red que corre entre mecates del mismo bloque no
            // es tubería: dentro de la siembra el agua va por manguera, y se
            // cotiza con los laterales (calculos/trazado.py::partir_red).
            // Más delgada que la tubería, como en el campo. Ancho a la par
            // de `ESTILOS_RIEGO.manguera` (utils/riegoLineas.js).
            map.addLayer({
                id: 'riego-manguera', type: 'line', source: 'riego-equipo-src',
                filter: ['==', ['get', 'tipo'], 'manguera_red'],
                paint: {
                    'line-color': RIEGO_TUBO,
                    'line-width': ['interpolate', ['linear'], ['zoom'],
                                   14, 1.8, 19, 4.2],
                    'line-opacity': 0.97,
                },
            });
            map.addLayer({
                id: 'riego-tuberia-flujo', type: 'line', source: 'riego-equipo-src',
                filter: ['in', ['get', 'tipo'], ['literal', ['tuberia', 'manguera_red']]],
                paint: {
                    // Claro sobre el azul de la tubería: es el reflejo del
                    // agua moviéndose, no otra conducción. Con otro azul
                    // encima del azul no se veía nada.
                    'line-color': ['match', ['get', 'tipo'], 'tuberia', RIEGO_AGUA, RIEGO_HALO],
                    'line-width': ['interpolate', ['linear'], ['zoom'],
                                   14, 1.4, 19, 3.4],
                    'line-opacity': 0.85,
                    'line-dasharray': PASOS_FLUJO[0],
                },
            });
            // El metraje sobre la propia zanja: es lo que se compra por
            // metro, y hasta ahora había que abrir el detalle de la
            // parcela para verlo. `symbol-placement: line-center` lo
            // centra en el trazo aunque el codo lo quiebre en dos tramos.
            map.addLayer({
                id: 'riego-tuberia-etiqueta', type: 'symbol', source: 'riego-equipo-src',
                // Del PUNTO `tuberia_total`, no de la línea: la conducción
                // es una red ramificada (ver `ruta_de_conduccion`), y
                // `line-center` repetiría el total sobre cada ramal — cuatro
                // veces "101.5 m" se lee como cuatro tuberías de 101 m.
                filter: ['==', ['get', 'tipo'], 'tuberia_total'],
                layout: {
                    // "(ejemplo)" cuando el pozo NO está marcado: el
                    // recorrido está bien calculado —sale del mismo
                    // algoritmo, desde una esquina propuesta del terreno—
                    // pero parte de un supuesto, y un número medido y uno
                    // supuesto no pueden verse igual.
                    // "39.5 m de tubería" y, debajo, lo que sigue por
                    // manguera dentro de los mecates: los dos se compran, y
                    // por separado (ver `partir_red` en el backend).
                    'text-field': ['concat',
                        ['get', 'longitud_m'], ' m de tubería',
                        ['case', ['==', ['get', 'origen_punto'], 'supuesto'], ' (ejemplo)', ''],
                        ['case', ['>', ['coalesce', ['get', 'manguera_m'], 0], 0],
                         ['concat', '\n+ ', ['get', 'manguera_m'], ' m de manguera'], '']],
                    'text-size': 12,
                    'text-font': ['Noto Sans Regular'],
                    'text-pitch-alignment': 'viewport',
                    'text-rotation-alignment': 'viewport',
                    'text-offset': [0, -0.9],
                    'text-allow-overlap': false,
                },
                paint: {
                    // El color de la INSTALACIÓN (`--map-equipo`, terracota),
                    // el mismo con el que el paso "Marca tu pozo" rotula esta
                    // misma medida. Estaba en el azul del agua y se perdía
                    // sobre el satélite y contra las líneas de riego, que
                    // también son azules — reportado: "siguen sin salir los
                    // metros de la tubería en rojo como en la etapa 4".
                    // Que el mismo dato se vea igual en las dos pantallas es
                    // lo que permite reconocerlo sin leer la leyenda.
                    'text-color': token('--map-equipo', '#a33c1f'),
                    'text-halo-color': token('--map-equipo-halo', '#ffffff'),
                    'text-halo-width': 2,
                },
            });
            // La tubería de EJEMPLO, punteada y por encima de la sólida.
            //
            // Capa aparte y no un `case` dentro de la de arriba porque
            // `line-dasharray` no admite expresiones por dato en MapLibre.
            // Línea continua lo definido, punteada lo propuesto: es la
            // convención de cualquier plano, y sin ella una zanja supuesta
            // se lee igual que una medida.
            map.addLayer({
                id: 'riego-tuberia-ejemplo', type: 'line', source: 'riego-equipo-src',
                filter: ['all',
                    ['==', ['get', 'tipo'], 'tuberia'],
                    ['==', ['get', 'origen_punto'], 'supuesto']],
                paint: {
                    'line-color': RIEGO_PVC,
                    'line-width': ['interpolate', ['linear'], ['zoom'], 14, 2.4, 19, 4.5],
                    'line-dasharray': [2, 2],
                },
            });

            // ── Cuánto mide CADA RAMAL, sobre su propio tramo ──────────
            //
            // El total dice cuánta manguera comprar; esto dice cuánta va a
            // cada sitio, que es lo que hace falta para abrir la zanja. Con
            // la red ramificada no se deduce uno del otro.
            //
            // Es lo mismo que ya enseña el paso "Marca tu pozo" mientras se
            // coloca el pozo, y no había motivo para que el mapa de la
            // propuesta dijera menos que el asistente. Reportado así.
            //
            // Un poco más chico y en dos líneas: son varios rótulos a la
            // vez y compiten con el total. `text-allow-overlap: false` deja
            // que MapLibre esconda los que no caben en vez de amontonarlos.
            map.addLayer({
                id: 'riego-tuberia-ramal', type: 'symbol', source: 'riego-equipo-src',
                filter: ['==', ['get', 'tipo'], 'tuberia_ramal'],
                layout: {
                    'text-field': ['case',
                        ['==', ['get', 'origen_punto'], 'supuesto'],
                        ['concat', ['get', 'etiqueta'], '\n',
                         ['get', 'longitud_m'], ' m (ejemplo)'],
                        ['concat', ['get', 'etiqueta'], '\n',
                         ['get', 'longitud_m'], ' m']],
                    'text-size': 10.5,
                    'text-font': ['Noto Sans Regular'],
                    'text-pitch-alignment': 'viewport',
                    'text-rotation-alignment': 'viewport',
                    'text-offset': [0, -1.1],
                    'text-allow-overlap': false,
                    'text-justify': 'center',
                },
                paint: {
                    // Mismo color que el total, por lo mismo: es la misma
                    // magnitud, contada por trozos.
                    // La manguera, en su azul: "Manguera 20 m" y "Tubería al
                    // bloque 1 · 23 m" no pueden verse igual (reportado).
                    'text-color': ['case', ['==', ['get', 'manguera'], true], '#1F5F8B',
                        token('--map-equipo', '#a33c1f')],
                    'text-halo-color': token('--map-equipo-halo', '#ffffff'),
                    'text-halo-width': 2,
                },
            });
            // ── Qué hay sembrado en cada parte ─────────────────────────
            //
            // El color de cada mecate solo se entiende con la leyenda al
            // lado; sobre el terreno, el nombre. Un rótulo por MANCHA de
            // cultivo (los cuadros que se tocan), no por mecate — el
            // backend ya las separa con `ST_Dump` sobre la unión, así que
            // veinte cuadros de maíz dicen "Maíz" una vez.
            //
            // En tinta y no en el azul del agua: habla de la siembra, no de
            // la instalación, y compartir color los mezclaría.
            // El nombre del cultivo NO va como capa de texto: se pinta con
            // marcadores HTML (ver el efecto de `insigniasCultivoRef`). El
            // motivo es concreto: la insignia lleva el emoji del cultivo, y
            // `text-field` se dibuja con las fuentes del estilo (Noto Sans),
            // que no traen emoji — saldrían cuadros vacíos. En HTML se ve
            // igual que la insignia del paso de pintar, que es lo que se
            // pidió, y de paso es el mismo mecanismo que ya usan los
            // rótulos de arista.
            map.addLayer({
                id: 'riego-cableado', type: 'line', source: 'riego-equipo-src',
                filter: ['in', ['get', 'tipo'],
                         ['literal', ['cable_cc', 'cable_bomba']]],
                paint: {
                    // Más grueso y con halo: a 1.2 px sobre terreno satelital
                    // el cable no se veía —"apenas se ve"—, y es lo que dice
                    // que las piezas están conectadas.
                    'line-color': RIEGO_TINTA,
                    'line-width': ['interpolate', ['linear'], ['zoom'],
                                   14, 2.2, 19, 4.0],
                    // Discontinua: es corriente, no agua. Que se
                    // distingan de un vistazo importa — una se entierra en
                    // zanja y la otra va por bandeja.
                    'line-dasharray': [2, 1.6],
                    'line-opacity': 1,
                },
            });
            map.addLayer({
                id: 'riego-equipo', type: 'symbol', source: 'riego-equipo-src',
                // Solo las PIEZAS: las conexiones son líneas y ya las
                // pintan las dos capas de arriba. Sin este filtro, cada
                // cable pedía una imagen 'riego-cable_cc' que no existe.
                //
                // Y tampoco los RÓTULOS. Son puntos, así que el filtro de
                // geometría los dejaba pasar y pedían sprites que no
                // existen: medido en consola, `Image "riego-tuberia_ramal"
                // could not be loaded`. Es el mismo fallo que el del cable
                // —un tipo sin sprite colándose en la capa de iconos— con
                // los tipos que ya están declarados como rótulo arriba
                // (`RASGOS_ROTULO`), en vez de una lista nueva que pueda
                // divergir de esa.
                //
                // Tampoco los PANELES sueltos: cada fila se dibuja entera en
                // el sprite de su `estructura` (N módulos sobre su riel).
                // Doce paneles con su ícono cada uno, encima de sus rieles,
                // eran la maraña de piezas encimadas que se reportó.
                filter: ['all',
                    ['==', ['geometry-type'], 'Point'],
                    ['!=', ['get', 'tipo'], 'panel'],
                    ['!', ['in', ['get', 'tipo'],
                           ['literal', [...RASGOS_ROTULO]]]]],
                layout: {
                    // `estructura` no es UN sprite, son cuatro
                    // (`riego-estructura-1` a `-4`, ver spritesRiego.js):
                    // el que le toca según cuántos paneles carga esa fila
                    // (`properties.n`, puesto en trazado.py). El resto de
                    // piezas sigue resolviendo su sprite tal cual, por
                    // `tipo`.
                    'icon-image': [
                        'case',
                        ['==', ['get', 'tipo'], 'estructura'],
                        ['concat', 'riego-estructura-', ['to-string', ['get', 'n']]],
                        ['concat', 'riego-', ['get', 'tipo']],
                    ],
                    // Detrás los rieles, delante los módulos: sin esto el
                    // orden de dibujo de dos íconos superpuestos
                    // (`icon-allow-overlap`, más abajo) no está
                    // garantizado, y un panel pintado DEBAJO de su propio
                    // riel se ve como si el riel lo tapara en vez de
                    // sostenerlo.
                    // Sin `symbol-sort-key`: así MapLibre ordena por altura en
                    // pantalla (`symbol-z-order: auto`) y la pieza más cercana
                    // a la cámara queda delante de la de atrás.
                    // El equipo es lo MÁS grande del mapa: son las piezas
                    // que hay que comprar y colocar, y hasta ahora se
                    // perdían entre los emisores. Con esto la bomba y los
                    // paneles se ven antes que nada.
                    // CLARAMENTE más grande que un emisor. Iba de 1.0 a 2.0
                    // y los aspersores de 1.0 a 1.9: prácticamente el mismo
                    // tamaño, así que la bomba no se distinguía de un emisor
                    // y todo se leía como un montón de figuritas iguales. Lo
                    // que hay que comprar tiene que pesar más en pantalla.
                    // (`TAMANO_ICONO_EQUIPO`, data/riegoAjustes.js).
                    // Exponencial de base 2 desde z18: crece al mismo ritmo
                    // que el terreno, así una fila de paneles guarda su
                    // proporción frente a los mecates en vez de ocupar tres.
                    'icon-size': ['interpolate', ['exponential', 2], ['zoom'], ...TAMANO_ICONO_EQUIPO],
                    'icon-pitch-alignment': 'viewport',
                    'icon-rotation-alignment': 'viewport',
                    'icon-anchor': 'bottom',
                    // El equipo NO se oculta al chocar: es una pieza sola de
                    // cada tipo y esconderla dejaría el sistema incompleto en
                    // pantalla sin que nada lo dijera.
                    'icon-allow-overlap': true,
                    // SIN texto. El nombre de cada pieza se dice fuera
                    // del mapa (ver `onResumenEquipo`): encima del
                    // terreno tapaba justo lo que hay que mirar. De
                    // paso desaparecen los glifos, que eran treinta
                    // peticiones 404 antes de poder dibujar.
                },
                paint: {
                    'text-color': '#171A19',
                    'text-halo-color': '#ffffff',
                    'text-halo-width': 1.5,
                    'icon-opacity': opacidadIcono(terrain),
                },
            });
            // Con relieve las conducciones las dibuja `riego-3d` (arriba). Las
            // capas planas se quedan con opacidad 0 y no ocultas: el globo al
            // pasar por encima de la tubería o el cable las consulta
            // (`CAPAS_PIEZA`), y una capa con `visibility: none` no responde.
            if (terrain) {
                for (const id of ['riego-lineas-halo', 'riego-lineas', 'riego-cableado-halo',
                    'riego-cableado', 'riego-tuberia', 'riego-manguera', 'riego-tuberia-ejemplo']) {
                    if (map.getLayer(id)) map.setPaintProperty(id, 'line-opacity', 0);
                }
            }
            map.triggerRepaint();
        };

        // (el efecto de oclusión de los iconos vive justo debajo de este)
        // ── Qué es esto: al pasar por encima y al tocar ────────────────
        //
        // Los sprites dicen dónde va cada pieza y qué forma tiene, pero no
        // cómo se llama. Con la leyenda debajo ya se puede deducir; poder
        // preguntárselo a una pieza concreta es más directo, sobre todo con
        // varias juntas en la esquina del equipo.
        //
        // Se pone en un `Popup` de MapLibre y no en un `title` del HTML
        // porque el mapa es un LIENZO: no hay un elemento por sprite al que
        // colgarle nada.
        //
        // Y con soporte táctil, que es donde más falta hace: en un teléfono
        // no hay "pasar por encima", así que el toque sirve de pregunta. Se
        // usa `click` en vez de `touchstart` para no disparar el globo
        // mientras se arrastra el mapa.
        // ── Precisión: se pregunta a LO QUE SE VE, con una sola escucha ──
        //
        // Reportado: "al pasar el mouse o tocar, a veces salen y a veces no".
        // Tres causas, las tres de esta misma función:
        //
        //   1. Con relieve las piezas las dibuja `riego-3d` y los iconos
        //      planos quedan a opacidad 0, en el SUELO y a su tamaño de
        //      icono — el modelo sube desde ahí, crece hasta su mínimo en
        //      píxeles y el aspersor asoma sobre el dosel. Se pasaba el
        //      ratón por encima de lo que se veía y la capa invisible
        //      estaba en otro sitio. Ahora primero se pregunta a la capa 3D
        //      (`piezaEn`, la caja proyectada de cada modelo).
        //   2. Un icono tapado por colisión no está "colocado" y no
        //      responde a `queryRenderedFeatures`.
        //   3. Había un `mouseenter`/`mouseleave` POR CAPA: pasar de una
        //      pieza a otra de otra capa disparaba el `mouseleave` de la
        //      primera DESPUÉS del `mouseenter` de la segunda y cerraba el
        //      globo recién abierto. Y las escuchas se enganchaban solo a
        //      las capas que ya existían en ese momento.
        //
        // Una sola escucha en el mapa, con un margen en píxeles (más ancho
        // al tocar: un dedo no es un puntero), y el globo anclado a la
        // PIEZA y no al cursor, para que no baile.
        // `riego-emisores-alzado` es la cabeza DE PIE desde z19, dibujada
        // por encima de su punto (ancla abajo): sin ella, pasar por la
        // cabeza que se ve no encontraba nada.
        const CAPAS_PIEZA = ['riego-equipo', 'riego-emisores', 'riego-emisores-alzado',
                             'riego-emisores-lejos', 'riego-gotas',
                             'riego-gotas-lejos', 'riego-tuberia', 'riego-manguera',
                             'riego-cableado'];
        // Con relieve, de las capas planas solo valen las que coinciden con
        // lo que se ve: las conducciones (van a ras de suelo en los dos
        // sitios) y los goteros (puntos en el suelo).
        const CAPAS_PLANAS_EN_3D = ['riego-gotas', 'riego-gotas-lejos', 'riego-tuberia', 'riego-manguera', 'riego-cableado'];
        const globo = new maplibregl.Popup({
            closeButton: false,
            closeOnClick: false,
            offset: 14,
            className: 'globo-pieza',
            // Acotado: sin esto el globo crece con el texto sin límite y se
            // sale del mapa por el borde — reportado tal cual, con
            // captura, con una tubería cuyo nombre y etiqueta juntos no
            // cabían. MapLibre reacomoda el globo dentro de este ancho en
            // vez de dejarlo correr.
            // 260 y no 220: con los números de la pieza el globo lleva
            // varios renglones y a 220 cada uno partía en dos.
            maxWidth: '260px',
        });

        // Lo que se sabe de un emisor sin `detalle` del backend: el aspersor
        // dice hasta dónde moja y de dónde sale ese número; la cinta, cada
        // cuánto va un gotero. Son los datos que el agricultor verifica en
        // el terreno.
        const detalleEmisor = (p) => {
            const r = [];
            if (p.tipo === 'aspersor') {
                // Qué aspersor es y a qué presión sale su alcance: el mismo
                // modelo llega más lejos con más presión, y sin decirlo se
                // leía como "la app pone aspersores chicos" (reportado por un
                // instalador). Viene del trazado (`modelos_texto`).
                // Sin marca: los cálculos guardados antes de 2026-10-06 traen
                // "Aspersor agricola Truper ASP-3/4BR: llega…"; nombrar un
                // producto desde aquí es recomendarlo (ver trazado.py).
                for (const m of new Set(String(p.modelos_texto ?? '').split('\n').filter(Boolean)
                    .map((l) => (/^Aspersor (de |del catálogo)/.test(l) || !l.includes(':')
                        ? l : `Aspersor del catálogo:${l.slice(l.indexOf(':') + 1)}`)))) r.push(m);
                const radio = Number(p.radio_mojado_m);
                const marco = Number(p.marco_m);
                if (radio > 0) {
                    r.push(`Moja ${radio.toFixed(1)} m alrededor`
                        + (p.origen_radio === 'catalogo' ? '' : ' (estimado)'));
                }
                if (marco > 0) {
                    const rango = Number(p.marco_min_m) > 0 && Number(p.marco_max_m) > 0
                        ? ` (de ${Number(p.marco_min_m).toFixed(0)} a ${Number(p.marco_max_m).toFixed(0)} m según el modelo)` : '';
                    r.push(`Uno cada ${marco.toFixed(1)} m${rango}: el chorro de uno alcanza al de al lado y no quedan huecos secos`);
                }
                if (Number(p.aspersores_total) > 0) {
                    r.push(`${p.aspersores_total} aspersores en esta parte`
                        + (Number(p.por_hectarea) > 0 ? `, unos ${Math.round(Number(p.por_hectarea))} por hectárea` : ''));
                }
                // La alternativa a más presión, solo cuando el cálculo la
                // ofrece: los umbrales viven en `calculos.parametro` y los
                // aplica el backend (desde_parcela.py::alternativa_aspersion).
                if (p.usando_alta) {
                    r.push('Esta zona riega a más presión: aspersores más separados y una bomba mayor (elegido en «Otra forma de regar»)');
                } else if (Number(p.alternativa_piezas) > 0) {
                    r.push(`A más presión irían ${p.alternativa_piezas} en toda la zona, pero cada uno pide más agua y una bomba mayor: compáralo en «Otra forma de regar»`);
                }
            }
            const deCinta = p.tipo === 'cinta' || p.tipo === 'gotero';
            // La cinta y su gotero, COMPACTOS: dos renglones y no cuatro
            // frases (reportado: "un poco redundante"). La explicación larga
            // de cada término está en el glosario («?» de Ver detalles).
            if (deCinta) {
                const sg = Number(p.separacion_goteros_m);
                const goteros = sg > 0
                    ? `Goteros cada ${Math.round(sg * 100)} cm`
                      + (p.origen_separacion_goteros === 'medida' ? ' (medido)'
                          : p.origen_separacion_goteros === 'preset' ? ', los que elegiste' : '')
                    : 'Goteros cada 30 cm (supuesto: no elegiste)';
                const sc = Number(p.separacion_cintas_m);
                r.push(sc > 0 ? `${goteros} · cintas cada ${sc.toFixed(2)} m` : goteros);
            }
            const hayTurno = Number.isFinite(Number(p.sector)) && p.sector != null;
            const total = Number(p.turnos_total);
            const turno = hayTurno ? `turno ${Number(p.sector)}${total > 0 ? ` de ${total}` : ''}` : null;
            if (deCinta) {
                const linea = [p.cultivo && `Riega ${p.cultivo}`, turno].filter(Boolean).join(' · ');
                if (linea) r.push(linea.charAt(0).toUpperCase() + linea.slice(1));
            } else {
                if (p.cultivo) r.push(`Riega ${p.cultivo}`);
                // El turno YA viene contado desde 1 (trazado.py): se le sumaba
                // otro y el primero salía como "Turno 2". Y se explica: un
                // "Turno 3" suelto no se entendía (reportado). En el aspersor
                // sí cuenta cuántos abre la bomba a la vez.
                if (hayTurno) {
                    const juntos = Number(p.por_turno) > 0 ? ` La bomba abre ${p.por_turno} a la vez` : ' La bomba no alcanza para todos a la vez';
                    r.push(`T${turno.slice(1)}.${total > 1 ? `${juntos}; los demás esperan cerrados su turno.` : ''}`);
                }
            }
            return r;
        };

        let abierto = null; // clave del rasgo cuyo globo está abierto
        let cierreHover = null; // el cierre diferido del globo de paso (ver `atender`)
        // ── Pasar por encima enseña; tocar FIJA ────────────────────────
        //
        // Reportado en el teléfono: el globo "se abre y se cierra solo" y
        // "no tiene cómo cerrarse". Un toque trae detrás los eventos de
        // ratón de compatibilidad (`mousemove`, y tras el `click` un
        // `mouseout`, medido en el arnés): el `mouseout` lo cerraba en el
        // mismo instante en que se abría, y arrastrar el mapa también lo
        // cerraba. Ahora el que se abre al tocar o al hacer clic se queda
        // quieto sobre su pieza (el globo va anclado a ella y la sigue al
        // mover la cámara) hasta que se cierra con su botón, con Escape,
        // tocando otra cosa del mapa o tocando la misma pieza otra vez. El
        // de pasar el ratón por encima sigue siendo de paso: sin botón y
        // sin atrapar el puntero.
        let fijo = false;
        const alTecla = (e) => { if (e.key === 'Escape') soltar(); };

        const contenido = (tipo, nombre, etiqueta, detalle) => {
            const caja = document.createElement('div');
            caja.className = 'globo-pieza__caja';
            const cabecera = document.createElement('div');
            cabecera.className = 'globo-pieza__cabecera';
            const icono = document.createElement('span');
            icono.className = `globo-pieza__icono globo-pieza__icono--${PIEZA_DE_ENERGIA.has(tipo) ? 'energia' : 'agua'}`;
            const glifo = document.createElement('ion-icon');
            glifo.icon = ICONO_PIEZA[tipo] ?? cubeOutline;
            glifo.setAttribute('aria-hidden', 'true');
            icono.append(glifo);
            const textos = document.createElement('div');
            textos.className = 'globo-pieza__textos';
            const n = document.createElement('strong');
            n.className = 'globo-pieza__nombre';
            n.textContent = nombre;
            textos.append(n);
            // El modelo concreto cuando lo hay, en su propio renglón y más
            // claro: por TIPOGRAFÍA, no con "·" (§3.1 del sistema de diseño).
            if (etiqueta && etiqueta !== nombre) {
                const et = document.createElement('span');
                et.className = 'globo-pieza__etiqueta';
                et.textContent = etiqueta;
                textos.append(et);
            }
            cabecera.append(icono, textos);
            if (fijo) {
                const cerrar = document.createElement('button');
                cerrar.type = 'button';
                cerrar.className = 'globo-pieza__cerrar';
                cerrar.setAttribute('aria-label', 'Cerrar');
                const x = document.createElement('ion-icon');
                x.icon = closeOutline;
                x.setAttribute('aria-hidden', 'true');
                cerrar.append(x);
                cerrar.addEventListener('click', soltar);
                cabecera.append(cerrar);
            }
            caja.append(cabecera);
            // Los NÚMEROS del cálculo que le tocan a esta pieza, uno por
            // renglón, en tabulares para que se lean en columna.
            if (detalle.length) {
                const datos = document.createElement('ul');
                datos.className = 'globo-pieza__datos';
                // Tope según el ALTO DEL MAPA, no de la pantalla: en el mapa
                // bajo del detalle de una parcela el globo largo se salía
                // por abajo y se cortaba (medido). Desplaza por dentro.
                // 0.6 y no 0.3: el globo de PASO (ratón) no atrapa el puntero,
                // así que no se puede desplazar por dentro; con 0.3 la bomba
                // se cortaba a media frase (reportado). Así cabe entero.
                // Lo que cabe ARRIBA o ABAJO del punto (MapLibre lo pone del
                // lado con sitio): con 0.6 se salía del mapa y lo tapaban los
                // elementos de abajo (reportado). Y se desplaza por dentro:
                // el globo ya se deja alcanzar con el ratón.
                datos.style.maxHeight = `${Math.max(110, Math.round(map.getContainer().clientHeight * 0.4))}px`;
                for (const r of detalle) {
                    const li = document.createElement('li');
                    li.className = 'globo-pieza__dato';
                    li.textContent = r;
                    datos.append(li);
                }
                caja.append(datos);
            }
            // Lo que se toca DENTRO del globo fijo no llega al mapa: sin
            // esto, pulsar su botón contaba también como tocar el mapa.
            if (fijo) {
                for (const tipoEv of ['click', 'dblclick', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'wheel']) {
                    caja.addEventListener(tipoEv, (e) => e.stopPropagation());
                }
            }
            return caja;
        };

        // ── Que el globo QUEPA en el mapa ───────────────────────────────
        // Con un alto fijo (proporción del mapa) se salía por el borde
        // cuando la pieza estaba cerca de él y los chips de abajo lo tapaban
        // (reportado dos veces). Se mide el sitio que de verdad hay arriba y
        // abajo del punto, se da a la lista el del lado más holgado (menos la
        // cabecera del globo) y MapLibre lo coloca de ese lado.
        // Lo que FLOTA encima del mapa (la franja de arriba con "Marcar
        // parcela", la barra de navegación de abajo, la columna de
        // controles): el globo no debe quedar debajo de eso (reportado: el
        // botón "se come" la etiqueta). Se mide en cada apertura y se le da
        // a MapLibre como `padding`, que es lo que usa para elegir de qué
        // lado poner el globo.
        const zonasOcupadas = () => {
            const caja = map.getContainer().getBoundingClientRect();
            const pad = { top: 8, bottom: 8, left: 8, right: 8 };
            const solapa = (r) => r.width > 0 && r.height > 0 && r.bottom > caja.top && r.top < caja.bottom
                && r.right > caja.left && r.left < caja.right;
            for (const el of document.querySelectorAll('.map-hud-arriba > *, .bits-dock')) {
                const r = el.getBoundingClientRect();
                if (!solapa(r)) continue;
                if (r.top < caja.top + caja.height / 2) pad.top = Math.max(pad.top, r.bottom - caja.top + 8);
                else pad.bottom = Math.max(pad.bottom, caja.bottom - r.top + 8);
            }
            for (const el of map.getContainer().querySelectorAll('.maplibregl-ctrl-top-right, .maplibregl-ctrl-bottom-right')) {
                const r = el.getBoundingClientRect();
                if (solapa(r)) pad.right = Math.max(pad.right, caja.right - r.left + 8);
            }
            return pad;
        };
        const ajustarAltoGlobo = (lngLat) => {
            const el = globo.getElement?.();
            const datos = el?.querySelector('.globo-pieza__datos');
            if (!datos || !mapaVivo(map)) return;
            const pad = zonasOcupadas();
            globo.options.padding = pad;
            const alto = map.getContainer().clientHeight;
            const y = map.project(lngLat).y;
            const cabecera = (el.querySelector('.globo-pieza__caja')?.offsetHeight ?? 0) - datos.offsetHeight;
            const libre = Math.max(y - pad.top, alto - pad.bottom - y) - 14 - cabecera - 8;
            datos.style.maxHeight = `${Math.max(64, Math.floor(libre))}px`;
            globo.setLngLat(lngLat);
        };
        // Una LÍNEA (tubería, cable) no tiene un punto propio: el globo se
        // ancla donde se tocó. Su clave NO lleva ese punto —llevaba el del
        // cursor, cambiaba en cada movimiento y el globo se rehacía (con su
        // animación) cuarenta veces por segundo: el parpadeo reportado—.
        const claveDePieza = (props, lngLat, esLinea) => (esLinea
            ? `${props?.tipo}|linea|${props?.etiqueta ?? ''}|${props?.longitud_m ?? ''}`
            : `${props?.tipo}|${lngLat[0].toFixed(7)}|${lngLat[1].toFixed(7)}|${props?.etiqueta ?? ''}`);
        const mostrar = (props, lngLat, fijar = false, esLinea = false) => {
            const tipo = props?.tipo;
            const nombre = NOMBRE_PIEZA[tipo] ?? tipo;
            if (!nombre) return false;
            const etiqueta = props.etiqueta;
            // Los pone el backend (`por_zona.detallar_equipo`); los emisores
            // los completan aquí (`detalleEmisor`).
            const detalle = typeof props.detalle === 'string'
                ? props.detalle.split('\n').filter(Boolean) : detalleEmisor(props);
            const clave = claveDePieza(props, lngLat, esLinea);
            if (clave !== abierto || fijar !== fijo) {
                // Solo se anima al ABRIR de cero; pasar de una pieza a otra
                // con el globo abierto cambia el contenido sin repetir la
                // entrada.
                const deCero = abierto === null;
                fijo = fijar;
                globo.setLngLat(lngLat).setDOMContent(contenido(tipo, nombre, etiqueta, detalle)).addTo(map);
                ajustarAltoGlobo(lngLat);
                // ── Entrada: se DESPLIEGA desde la pieza hacia donde cae ──────
                // Pedido: "una animación de expansión del punto de origen al
                // destino: si el contenido está a la izquierda, se abre hacia
                // la derecha". La tarjeta entera (`.maplibregl-popup-content`,
                // fondo y borde) se revela con un recorte que arranca en el
                // lado que mira a la pieza —según dónde la puso MapLibre— y
                // corre hasta el lado opuesto. Sutil, sin desenfoque (caro) y
                // sin rebote. La capa de fuera no se toca: ahí MapLibre pone su
                // propio `transform` para colocarla.
                const elPopup = globo.getElement();
                const caja = elPopup?.querySelector('.maplibregl-popup-content');
                if (caja && deCero && animacionesActivas()) {
                    const ancla = [...elPopup.classList].find((c) => c.startsWith('maplibregl-popup-anchor-'))
                        ?.slice('maplibregl-popup-anchor-'.length) ?? 'bottom';
                    // Arranca en la PUNTA (el punto que toca la pieza) y se
                    // expande hacia todo el globo: hacia abajo y a los lados si
                    // quedó debajo, hacia la derecha si quedó a la derecha…
                    const x = ancla.includes('left') ? 0 : ancla.includes('right') ? 100 : 50;
                    const y = ancla.includes('top') ? 0 : ancla.includes('bottom') ? 100 : 50;
                    const inset = (f) => `inset(${y * f}% ${(100 - x) * f}% ${(100 - y) * f}% ${x * f}% round 14px)`;
                    animarMotion(caja, { clipPath: [inset(1), inset(0)], opacity: [0.4, 1] },
                        { duration: 0.28, ease: [0.22, 0.61, 0.36, 1] });
                }
                const elGlobo = globo.getElement();
                if (elGlobo && !elGlobo.__conSalida) {
                    elGlobo.__conSalida = true;
                    elGlobo.addEventListener('mouseleave', alSalirDelGlobo);
                }
                if (fijo) {
                    globo.addClassName('globo-pieza--fijo');
                    window.addEventListener('keydown', alTecla);
                } else {
                    globo.removeClassName('globo-pieza--fijo');
                    window.removeEventListener('keydown', alTecla);
                }
                abierto = clave;
            }
            if (!fijo) map.getCanvas().style.cursor = 'pointer';
            return true;
        };
        function soltar() {
            clearTimeout(cierreHover);
            cierreHover = null;
            if (abierto === null) return;
            globo.remove();
            abierto = null;
            fijo = false;
            window.removeEventListener('keydown', alTecla);
            map.getCanvas().style.cursor = '';
        }

        // Lo que hay bajo un punto de la pantalla: primero lo 3D (lo que se
        // ve), luego las capas planas con un margen de `holgura` px.
        // ¿El último gesto fue con el DEDO? El `click` de un toque llega como
        // evento de ratón de compatibilidad; esto lo distingue para darle
        // margen de dedo (un dedo cubre ~44 px; la mitad, 22-26) en vez del
        // de un puntero.
        const MARGEN_DEDO = 26;
        let ultimoToque = -Infinity;
        const alToque = () => { ultimoToque = performance.now(); };
        const esToque = () => performance.now() - ultimoToque < 1200;
        const piezaBajo = (punto, holgura) => {
            if (terrain) {
                // Al modelo 3D, con TODO el margen al tacto: es lo que se ve, y
                // de cerca un aspersor es un tubo delgado. Con la mitad (7 px)
                // un dedo que caía al lado pasaba a los iconos planos del suelo
                // (un gotero, la tubería) o a "nada" — reportado: "a zoom alto
                // se vuelve impreciso".
                const p3d = capaRiegoRef.current?.piezaEn?.(punto, esToque() ? holgura : holgura / 2);
                if (p3d?.props) return { props: p3d.props, lngLat: p3d.lngLat };
            }
            const capas = (terrain ? CAPAS_PLANAS_EN_3D : CAPAS_PIEZA).filter((id) => map.getLayer(id));
            if (!capas.length) return null;
            const hallados = map.queryRenderedFeatures(
                [[punto.x - holgura, punto.y - holgura], [punto.x + holgura, punto.y + holgura]],
                { layers: capas },
            );
            if (!hallados.length) return null;
            // El que se SEÑALA, no el primero de la lista. `queryRenderedFeatures`
            // ordena por capa, y con un gotero a 5 px y un aspersor bajo el
            // cursor salía el gotero (medido en el arnés: aspersores
            // nombrados como "gotero"). Primero la pieza más grande (equipo,
            // luego aspersor, luego gotero, luego conducciones) y, entre
            // iguales, la más cercana al cursor.
            const distancia = (g) => {
                if (g.geometry?.type !== 'Point') return 0;
                const q = map.project(g.geometry.coordinates);
                return Math.hypot(q.x - punto.x, q.y - punto.y);
            };
            let f = null;
            let mejor = Infinity;
            for (const g of hallados) {
                const orden = PRIORIDAD_PIEZA[g.properties?.tipo] ?? 3;
                const d = orden * 1000 + distancia(g);
                if (d < mejor) { mejor = d; f = g; }
            }
            // Anclado a la pieza si es un punto; a lo tocado si es una línea.
            const lngLat = f.geometry?.type === 'Point' ? f.geometry.coordinates : null;
            return { props: f.properties ?? {}, lngLat };
        };

        // Una pregunta cada `MS_GLOBO` como mucho, y siempre la del ÚLTIMO
        // movimiento: `mousemove` llega más rápido de lo que hace falta y
        // cada pregunta proyecta decenas de cajas.
        //
        // Con temporizador y NO con `requestAnimationFrame`: con el cuadro
        // atado al repintado, un mapa pesado (árboles 3D, una GPU vieja)
        // tardaba cientos de ms por cuadro y el globo iba detrás del cursor
        // —enseñaba la pieza de ANTES o ninguna—, que es el "a veces sale y
        // a veces no". Medido en el arnés con SwiftShader: 6 de 16 aspersores
        // sin globo o con el del gotero anterior.
        const MS_GLOBO = 40;
        let pendiente = null;
        let reloj = null;
        let ultima = 0;
        const atender = () => {
            reloj = null;
            ultima = performance.now();
            const ev = pendiente;
            pendiente = null;
            if (!ev || !mapaVivo(map) || fijo) return;
            // 12 px de holgura con el ratón (era 6): había que atinar al
            // píxel para que saliera el globo (reportado).
            const hallada = piezaBajo(ev.point, 12);
            if (hallada && mostrar(hallada.props, hallada.lngLat ?? [ev.lngLat.lng, ev.lngLat.lat], false, !hallada.lngLat)) {
                clearTimeout(cierreHover);
                cierreHover = null;
                return;
            }
            // Un respiro antes de cerrar: sobre una tubería de pocos píxeles
            // el cursor sale y entra sin querer, y cada salida cerraba y
            // reabría el globo (parpadeo reportado). Si vuelve a la pieza en
            // ese rato, no se cierra.
            if (!cierreHover && abierto !== null) {
                cierreHover = setTimeout(() => { cierreHover = null; if (!fijo) soltar(); }, 220);
            }
        };
        // ¿El puntero está DENTRO del globo? Entonces no se cierra: se puede
        // pasar del objeto al globo para leerlo y desplazarlo (pedido: "si
        // paso el hover y me voy al contenido, que no se desaparezca hasta
        // que salga de él").
        const dentroDelGlobo = (ev) => {
            const el = globo.getElement?.();
            const t = ev?.originalEvent?.target ?? ev?.relatedTarget ?? ev?.target;
            return Boolean(el && t instanceof Node && el.contains(t));
        };
        const alMover = (e) => {
            if (abierto !== null && dentroDelGlobo(e)) return;
            // El `mousemove` de compatibilidad de un TOQUE abría primero el
            // globo "de paso" (sin botón) y el `click` lo rehacía fijo, con
            // botón: dos tamaños seguidos, el parpadeo reportado al tocar
            // «Tu pozo y tu bomba». En táctil solo abre el toque.
            if (esToque()) return;
            pendiente = e;
            if (reloj !== null) return;
            reloj = setTimeout(atender, Math.max(0, MS_GLOBO - (performance.now() - ultima)));
        };
        // ── Tocar ────────────────────────────────────────────────────────
        //
        // Margen de dedo (ya medido en el `click` del mapa, ver `piezaEnRef`).
        // Reportado: "si presiono se abre y se cierra", sobre todo a zoom
        // alto. Medido en el arnés (Chromium y WebKit): el primer toque abre
        // bien; lo que lo cerraba era el SEGUNDO —repetir el toque por si no
        // había entrado, o un dedo que cae unos píxeles fuera del tubo—, que
        // contaba como "la misma pieza otra vez" (y la cerraba) o como
        // "nada". Ahora la misma pieza lo deja abierto, y un toque CASI encima
        // de la pieza abierta (a ≤ 48 px) se entiende como un intento de
        // tocarla. Se cierra con su botón, con Escape o tocando lejos.
        const claveDe = (h, e) => claveDePieza(h.props, h.lngLat ?? [e.lngLat.lng, e.lngLat.lat], !h.lngLat);
        const alTocar = (e) => {
            const hallada = e.pieza !== undefined ? e.pieza : piezaBajo(e.point, MARGEN_DEDO);
            if (hallada) {
                if (fijo && claveDe(hallada, e) === abierto) return;
                if (!mostrar(hallada.props, hallada.lngLat ?? [e.lngLat.lng, e.lngLat.lat], true, !hallada.lngLat)) soltar();
                return;
            }
            if (fijo) {
                const cerca = piezaBajo(e.point, 48);
                if (cerca && claveDe(cerca, e) === abierto) return;
            }
            soltar();
        };
        // Moverse o girar la cámara con el globo abierto lo dejaba colgado
        // en su sitio mientras la pieza se iba; con el ratón se reabre solo
        // al volver a pasar por encima. `movestart` y no solo `dragstart`:
        // una rueda, un botón de zoom o un encuadre por programa también
        // cambian lo que hay bajo el cursor (visto en el arnés: el globo de
        // un gotero seguía abierto tras inclinar la cámara a 85°).
        const alArrastrar = () => { if (!fijo) soltar(); };
        // Fijo o no, a escala de chincheta ya no hay pieza que mirar: el globo
        // de un aspersor seguía abierto sobre medio estado (reportado).
        // El globo FIJO sigue a su pieza al mover la cámara: su sitio cambia.
        let cuadroAlto = 0;
        const alMoverCamara = () => {
            if (!fijo || abierto === null || cuadroAlto) return;
            cuadroAlto = requestAnimationFrame(() => { cuadroAlto = 0; if (fijo) ajustarAltoGlobo(globo.getLngLat()); });
        };
        const alTerminarZoom = () => { if (map.getZoom() < ZOOM_SOLTAR_VISTA) soltar(); };
        // Salir del lienzo cancela también la pregunta en cola: si no, el
        // temporizador reabría el globo con el cursor ya fuera del mapa.
        const alSalir = (e) => {
            clearTimeout(reloj);
            reloj = null;
            pendiente = null;
            // Salir del lienzo HACIA el globo no lo cierra.
            const destino = e?.originalEvent?.relatedTarget;
            const el = globo.getElement?.();
            if (el && destino instanceof Node && el.contains(destino)) return;
            if (!fijo) soltar();
        };
        // Y del globo hacia fuera (que no sea de vuelta al mapa, que ya decide
        // por su cuenta con el siguiente movimiento), se cierra.
        const alSalirDelGlobo = (ev) => {
            if (fijo) return;
            if (ev.relatedTarget instanceof Node && map.getCanvasContainer().contains(ev.relatedTarget)) return;
            soltar();
        };

        const conCapas = () => {
            piezaEnRef.current = (punto) => piezaBajo(punto, esToque() ? MARGEN_DEDO : 14);
            map.on('touchstart', alToque);
            map.on('mousemove', alMover);
            map.on('mouseout', alSalir);
            map.on('click', alTocar);
            map.on('movestart', alArrastrar);
            map.on('zoomend', alTerminarZoom);
            map.on('move', alMoverCamara);
        };
        const sinCapas = () => {
            clearTimeout(reloj);
            reloj = null;
            map.off('mousemove', alMover);
            map.off('mouseout', alSalir);
            map.off('click', alTocar);
            map.off('movestart', alArrastrar);
            map.off('zoomend', alTerminarZoom);
            map.off('move', alMoverCamara);
            cancelAnimationFrame(cuadroAlto);
            map.off('touchstart', alToque);
            if (piezaEnRef.current) piezaEnRef.current = null;
            soltar();
        };

        conCapas();
        cuandoEstiloUsable(map, () => { pintar(); });

        // ── Que la animación NO se pare ────────────────────────────────
        //
        // Los sprites animados devuelven `true` desde `render()`, y con eso
        // MapLibre repinta y los vuelve a llamar: la animación se sostiene
        // a sí misma. Pero solo llama a `render()` de una imagen que se
        // esté USANDO en ese fotograma, y al mover la cámara o cambiar el
        // zoom hay fotogramas en los que el emplazamiento de símbolos se
        // rehace y ninguna la pide. Ahí se rompe la cadena: nadie devuelve
        // `true`, nadie pide otro fotograma, y las gotas y los aspersores
        // se quedan congelados hasta que otro evento fuerce un repintado —
        // que es exactamente lo que se veía, "se detiene si muevo ángulo o
        // zoom y luego vuelve".
        //
        // ── El latido, ACOTADO ─────────────────────────────────────────
        //
        // Esto era `requestAnimationFrame` encadenado: un repintado por
        // fotograma, sesenta por segundo, mientras hubiera riego en el mapa.
        // Y con la vegetación encima —mil quinientas copas y ochocientos
        // troncos— eso es la GPU al máximo sin parar. El registro lo enseña
        // sin lugar a dudas: cientos de `[perf][render]` seguidos con la
        // cámara quieta y nadie mirando.
        //
        // De ahí "me salí un rato y al volver se queda cargando
        // infinitamente": el bucle sigue corriendo con la pestaña de fondo,
        // agota el contexto y el mapa acaba perdiéndolo.
        //
        // Tres límites, y ninguno se nota:
        //
        //   · a 12 repintados por segundo, que es la cadencia a la que
        //     animan los sprites (`CUADROS_POR_SEGUNDO`, importada de
        //     utils/spritesRiego.js — el número vive en un solo sitio).
        //     Pedir sesenta para dibujar doce es tirar cinco de cada seis;
        //   · nada con la pestaña oculta — no hay nada que animar para
        //     nadie, y es justo el caso que rompía;
        //   · nada en pausa ni con `prefers-reduced-motion`.
        //   · y en REPOSO, nada. Reportado: "el CPU pasa de 5 % a 20 % para
        //     una web de geometría básica". Medido con la cámara quieta y una
        //     parcela con riego: el mapa ENTERO (árboles, relieve, símbolos)
        //     se redibujaba sin parar, a 12 cuadros por segundo por este
        //     latido y a 24 por los chorros, aunque nadie mirara. Ahora anima
        //     `MS_ANIMAR_TRAS_ACTIVIDAD` desde el último gesto sobre el mapa
        //     (mover, tocar, rueda, pasar el ratón) y se queda en el último
        //     cuadro; el siguiente gesto lo despierta.
        let vivo = true;
        let latido = 0;
        const MS_LATIDO = 1000 / CUADROS_POR_SEGUNDO;
        const MS_ANIMAR_TRAS_ACTIVIDAD = 8000;
        let ultimaActividad = performance.now();

        const debeLatir = () => !enPausa
            && !document.hidden
            && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

        // La fase de los guiones de la tubería. Va colgada de ESTE latido y
        // no de un temporizador propio: así hereda de una sola vez el
        // respeto a `prefers-reduced-motion`, la pausa con la pestaña
        // oculta y la de `enPausa`, que es lo que `debeLatir()` ya decide
        // para los sprites.
        let faseFlujo = 0;
        // El latido SE DETIENE (no sigue despertándose en vacío) cuando no
        // toca animar; `despertar` lo vuelve a poner en marcha.
        const tic = () => {
            latido = 0;
            if (!vivo || !mapaVivo(map) || !debeLatir()) return;
            if (performance.now() - ultimaActividad > MS_ANIMAR_TRAS_ACTIVIDAD) return;
            // `setPaintProperty` ensucia el estilo entero; si el filtro de
            // capas apagó la tubería no hay flujo que mover.
            if (map.getLayer('riego-tuberia-flujo')
                && map.getLayoutProperty('riego-tuberia-flujo', 'visibility') !== 'none') {
                faseFlujo = (faseFlujo + 1) % PASOS_FLUJO.length;
                map.setPaintProperty('riego-tuberia-flujo', 'line-dasharray',
                                     PASOS_FLUJO[faseFlujo]);
            }
            // Con relieve los sprites planos van a opacidad 0 (los dibuja el
            // 3D): avanzarlos sería redibujarlos para nadie.
            if (!terrain) avanzarSprites();
            map.triggerRepaint();
            latido = setTimeout(tic, MS_LATIDO);
        };
        const despertar = () => {
            ultimaActividad = performance.now();
            if (!latido && vivo && debeLatir()) latido = setTimeout(tic, MS_LATIDO);
        };
        despertar();
        const GESTOS = ['movestart', 'mousemove', 'mousedown', 'touchstart', 'wheel'];
        GESTOS.forEach((ev) => map.on(ev, despertar));

        // Al volver a la pestaña, retomar en el acto en vez de esperar al
        // siguiente gesto.
        const alCambiarVisibilidad = () => {
            if (!document.hidden && mapaVivo(map)) { despertar(); map.triggerRepaint(); }
        };
        document.addEventListener('visibilitychange', alCambiarVisibilidad);

        // SIN limpieza de sprites aquí. La había, y era la causa de que la
        // bomba y los paneles no salieran:
        //
        //   1. este efecto depende de `trazadoRiego`, que cambia en cuanto
        //      llega la propuesta;
        //   2. React corre la limpieza del render anterior ANTES del efecto
        //      nuevo, así que las imágenes se borraban;
        //   3. `pintar` no las repone en el acto — va dentro de
        //      `cuandoEstiloUsable`, que espera al estilo.
        //
        // Entre 2 y 3 quedaban las capas apuntando a imágenes inexistentes,
        // y una capa `symbol` sin su imagen no dibuja NADA ni se queja. Los
        // sprites se registran por estilo y solo se retiran al desmontar,
        // que es lo que hace el efecto de abajo.
        return () => {
            vivo = false;
            clearTimeout(latido);
            document.removeEventListener('visibilitychange', alCambiarVisibilidad);
            if (mapaVivo(map)) {
                GESTOS.forEach((ev) => map.off(ev, despertar));
                sinCapas();
            }
        };
    }, [trazadoRiego, enPausa, terrain]);

    // ── MIS parcelas: una chincheta por cada una ────────────────────────
    //
    // Ver la prop `misParcelas` arriba para el porqué. Aquí solo se monta la
    // fuente y sus dos capas, y se atiende el toque.
    //
    // El ESTADO va en el color del icono y se refresca solo: la colección la
    // rearma MapPage desde `onCambioParcelasTrazadas`, que ya escucha al hub
    // — así "calculada" aparece en el momento en que termina el cálculo, sin
    // recargar ni volver a entrar ("no estoy seguro de si reflejan en tiempo
    // real su estado", reportado).
    const onParcelaTocadaRef = useRef(onParcelaTocada);
    onParcelaTocadaRef.current = onParcelaTocada;
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return undefined;
        const ID_FUENTE = 'mis-parcelas';
        // TODAS las capas de la fuente, el latido incluido: sin él, `quitar` no
        // lograba soltar la fuente (MapLibre no deja quitar una fuente en uso), las
        // chinchetas se iban al vaciarse la lista (trazar, dimensionar…) y al volver
        // `pintar` veía la fuente viva, solo le ponía datos y NUNCA recreaba las
        // capas: el mapa se quedaba sin indicadores de parcelas hasta recargar.
        const IDS = ['mis-parcelas-latido', 'mis-parcelas-icono', 'mis-parcelas-uno', 'mis-parcelas-uno-n', 'mis-parcelas-rotulo', 'mis-parcelas-racimo', 'mis-parcelas-racimo-n'];
        // El latido al terminar de mover el mapa: una sola suscripción, que se suelta.
        let alMoverFin = null;
        // Por debajo de este zoom TODA chincheta es un círculo con número,
        // también la de una sola parcela ("1"); desde aquí, la gota. Es el
        // zoom al que se suelta la parcela a la vista (ZOOM_SOLTAR_VISTA):
        // donde hay número no hay ninguna parcela cargada (pedido).
const Z_GOTA = ZOOM_SOLTAR_VISTA;

        const quitar = () => {
            if (!mapaVivo(map)) return;
            if (alMoverFin) { map.off('moveend', alMoverFin); alMoverFin = null; }
            IDS.forEach((id) => { if (map.getLayer(id)) map.removeLayer(id); });
            if (map.getSource(ID_FUENTE)) map.removeSource(ID_FUENTE);
            // Las imágenes también: al cambiar de estilo MapLibre tira las
            // suyas, y un `addImage` con un id que ya existe lanza. Mismo
            // tratamiento que las insignias de mecate, más abajo.
            quitarIconosParcela(map);
        };
        if (!misParcelas?.features?.length) { quitar(); return undefined; }

        const pintar = () => {
            if (!mapaVivo(map)) return;
            const c = mapColors();
            const colorDe = {
                calculada: c.parcelaCalculada, revision: c.parcelaRevision,
                borrador: c.parcelaBorrador, inactiva: c.parcelaInactiva,
            };
            // Solo los grupos que de verdad hay: registrar los cuatro
            // siempre sería hornear lienzos que nadie va a pedir.
            const grupos = new Set(misParcelas.features.map((f) => f.properties.grupo));
            for (const g of grupos) registrarIconoParcela(map, g, colorDe[g] ?? c.parcelaBorrador, () => map.triggerRepaint());

            const fuente = map.getSource(ID_FUENTE);
            if (fuente && map.getLayer('mis-parcelas-racimo')) { fuente.setData(misParcelas); return; }
            // La fuente sigue pero sus capas ya no (otro estilo, una limpieza a
            // medias): se rehace todo, no solo los datos.
            if (fuente) {
                // Sin `quitar()`: ese también suelta los iconos, que acaban de registrarse arriba.
                IDS.forEach((id) => { if (map.getLayer(id)) map.removeLayer(id); });
                map.removeSource(ID_FUENTE);
            }
            // EN RACIMOS: dos parcelas vecinas vistas desde lejos son un solo
            // punto con un "2" encima, no dos gotas encimadas de las que
            // MapLibre esconde una. Reportado: "si hay dos parcelas juntas se
            // juntan y el icono dice 2". Desde z15 se separan solas — es el
            // zoom al que la parcela pasa a dibujarse entera.
            map.addSource(ID_FUENTE, {
                type: 'geojson', data: misParcelas,
                cluster: true, clusterRadius: 44, clusterMaxZoom: 14,
            });
            // El LATIDO: un anillo que se abre desde el círculo y se apaga —
            // dice "tócame" (pedido: "el botón no tiene animación, darle
            // vida"). Solo un par de latidos al aparecer y al volver a la
            // vista tras mover el mapa (máx. cada 20 s): un latido continuo
            // haría redibujar el mapa sin parar, y quieto no debe dibujar
            // nada (utils/topeCuadros.js).
            map.addLayer({
                id: 'mis-parcelas-latido', type: 'circle', source: ID_FUENTE,
                filter: conCercania(['any', ['has', 'point_count'], ['!', ['has', 'point_count']]], 1),
                maxzoom: Z_GOTA,
                paint: {
                    'circle-color': 'rgba(0,0,0,0)',
                    'circle-radius': 18,
                    'circle-stroke-width': 2,
                    'circle-stroke-color': c.parcelaCalculada,
                    'circle-stroke-opacity': 0,
                    'circle-pitch-alignment': 'viewport',
                },
            });
            latirParcelas(map);
            if (!alMoverFin) { alMoverFin = () => latirParcelas(map); map.on('moveend', alMoverFin); }
            map.addLayer({
                id: 'mis-parcelas-racimo', type: 'circle', source: ID_FUENTE,
                filter: conCercania(['has', 'point_count'], 1),
                paint: {
                    'circle-color': c.parcelaCalculada,
                    // Grande de lejos, como la chincheta: a nivel estatal es
                    // lo único que se ve de esas parcelas.
                    'circle-radius': ['interpolate', ['linear'], ['zoom'],
                        5, ['step', ['get', 'point_count'], 18, 5, 21, 20, 25],
                        14, ['step', ['get', 'point_count'], 13, 5, 16, 20, 20]],
                    'circle-stroke-width': 2,
                    'circle-stroke-color': mapColors().highlight,
                    'circle-pitch-alignment': 'viewport',
                },
            });
            map.addLayer({
                id: 'mis-parcelas-racimo-n', type: 'symbol', source: ID_FUENTE,
                filter: conCercania(['has', 'point_count'], 1),
                layout: {
                    'text-field': ['get', 'point_count_abbreviated'],
                    'text-font': ['Noto Sans Regular'],
                    'text-size': 12,
                    'text-allow-overlap': true,
                    'text-pitch-alignment': 'viewport',
                },
                paint: { 'text-color': mapColors().highlight },
            });
            // La parcela SOLA, de lejos: el mismo círculo que un racimo, con
            // un "1" (pedido: "siempre debe decir un número").
            map.addLayer({
                id: 'mis-parcelas-uno', type: 'circle', source: ID_FUENTE,
                filter: conCercania(['!', ['has', 'point_count']], 1),
                maxzoom: Z_GOTA,
                paint: {
                    'circle-color': c.parcelaCalculada,
                    'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 18, 14, 13],
                    'circle-stroke-width': 2,
                    'circle-stroke-color': mapColors().highlight,
                    'circle-pitch-alignment': 'viewport',
                },
            });
            map.addLayer({
                id: 'mis-parcelas-uno-n', type: 'symbol', source: ID_FUENTE,
                filter: conCercania(['!', ['has', 'point_count']], 1),
                maxzoom: Z_GOTA,
                layout: {
                    'text-field': '1',
                    'text-font': ['Noto Sans Regular'],
                    'text-size': 12,
                    'text-allow-overlap': true,
                    'text-pitch-alignment': 'viewport',
                },
                paint: { 'text-color': mapColors().highlight },
            });
            map.addLayer({
                id: 'mis-parcelas-icono', type: 'symbol', source: ID_FUENTE,
                minzoom: Z_GOTA,
                // Un nivel más lejos que los negocios: la gota es para
                // encontrar la parcela. Ver utils/simbolosCercanos.js.
                filter: conCercania(['!', ['has', 'point_count']], 1),
                // A TODO zoom. Se apagaba en z16.5 ("de cerca la parcela se
                // dibuja entera"), pero solo se dibuja entera la que la cámara
                // abre; las demás quedaban en un contorno fino que en la
                // ciudad no se distingue. Reportado en Mérida: "sale en lo
                // grande, pero al acercarme simplemente no sale nada".
                layout: {
                    'icon-image': ['concat', 'parcela-', ['get', 'grupo']],
                    // AL REVÉS que una pieza: GRANDE de lejos, discreta de
                    // cerca. Reportado: "si estoy en un zoom a nivel estatal
                    // el popover debe verse claramente; y de cerca ya se ve
                    // el trazo". Una chincheta no tiene tamaño real, es la
                    // marca para encontrar la parcela desde lejos — a nivel
                    // península es lo ÚNICO que se ve de ella, así que ahí
                    // tiene que leerse sola; de cerca la parcela se dibuja
                    // entera y la marca se apaga (`maxzoom` abajo).
                    // Sin bajar de 0.6: entre cientos de negocios (centro de
                    // Mérida, z14-z16) una gota de 0.42 no se encontraba.
                    'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.95, 9, 0.75, 13, 0.62, 16, 0.6],
                    // La punta de la gota marca el punto, así que el ancla va
                    // abajo; y encara siempre a la cámara, como los demás
                    // marcadores de interfaz.
                    'icon-anchor': 'bottom',
                    'icon-pitch-alignment': 'viewport',
                    'icon-rotation-alignment': 'viewport',
                    // Siempre se dibuja y NUNCA la esconde un choque: en la
                    // ciudad chocaba con los iconos de negocios y se perdía.
                    // Sigue ocupando su sitio en la colocación
                    // (`icon-ignore-placement` falso), así que los negocios
                    // que caigan encima se apartan ellos, no la parcela. Las
                    // parcelas vecinas ya se agrupan en racimos hasta z14.
                    'icon-allow-overlap': true,
                },
            });
            map.addLayer({
                id: 'mis-parcelas-rotulo', type: 'symbol', source: ID_FUENTE,
                filter: conCercania(['!', ['has', 'point_count']], 1),
                // Solo de cerca: el nombre de veinte parcelas a la vez en la
                // vista de un municipio es ruido. La gota ya dice dónde. Y de
                // cerca, a todo zoom, igual que la gota.
                minzoom: 13,
                layout: {
                    'text-field': ['get', 'nombre'],
                    'text-font': ['Noto Sans Regular'],
                    'text-size': 11,
                    'text-anchor': 'top',
                    'text-offset': [0, 0.4],
                    'text-optional': true,
                    'text-max-width': 9,
                },
                paint: {
                    'text-color': mapColors().shade,
                    'text-halo-color': mapColors().highlight,
                    'text-halo-width': 1.4,
                },
            });
        };

        cuandoEstiloUsable(map, pintar);

        // Tocar una chincheta abre SU parcela. El cursor cambia al pasar por
        // encima: sin eso nada dice que se pueda tocar.
        const alTocar = (e) => {
            const id = e.features?.[0]?.properties?.parcelaId;
            if (id != null) onParcelaTocadaRef.current?.(Number(id));
        };
        // Tocar un racimo lo abre: se acerca justo hasta el zoom en que sus
        // parcelas se separan.
        const alTocarRacimo = async (e) => {
            const f = e.features?.[0];
            if (!f) return;
            try {
                const z = await map.getSource(ID_FUENTE).getClusterExpansionZoom(f.properties.cluster_id);
                map.easeTo({ center: f.geometry.coordinates, zoom: Math.min(z + 0.3, 16), duration: 600 });
            } catch { /* la fuente cambió a mitad del toque: no pasa nada */ }
        };
        const alEntrar = () => { map.getCanvas().style.cursor = 'pointer'; };
        const alSalir = () => { map.getCanvas().style.cursor = ''; };
        map.on('click', 'mis-parcelas-icono', alTocar);
        map.on('click', 'mis-parcelas-uno', alTocar);
        map.on('mouseenter', 'mis-parcelas-uno', alEntrar);
        map.on('mouseleave', 'mis-parcelas-uno', alSalir);
        map.on('click', 'mis-parcelas-racimo', alTocarRacimo);
        map.on('mouseenter', 'mis-parcelas-icono', alEntrar);
        map.on('mouseenter', 'mis-parcelas-racimo', alEntrar);
        map.on('mouseleave', 'mis-parcelas-icono', alSalir);
        map.on('mouseleave', 'mis-parcelas-racimo', alSalir);
        return () => {
            if (!mapaVivo(map)) return;
            map.off('click', 'mis-parcelas-icono', alTocar);
            map.off('click', 'mis-parcelas-uno', alTocar);
            map.off('mouseenter', 'mis-parcelas-uno', alEntrar);
            map.off('mouseleave', 'mis-parcelas-uno', alSalir);
            map.off('click', 'mis-parcelas-racimo', alTocarRacimo);
            map.off('mouseenter', 'mis-parcelas-icono', alEntrar);
            map.off('mouseenter', 'mis-parcelas-racimo', alEntrar);
            map.off('mouseleave', 'mis-parcelas-icono', alSalir);
            map.off('mouseleave', 'mis-parcelas-racimo', alSalir);
            quitar();
        };
    }, [misParcelas, mapaMontado]);

    // ── El botón "Mis parcelas", en la columna derecha ───────────────────
    const parcelasCtrlRef = useRef(null);
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapaVivo(map)) return undefined;
        // `hasControl` y no solo la referencia: al soltarse y recrearse el
        // mapa (al volver de otra pantalla, ver `mantenerMapaOculto`) la
        // referencia seguía apuntando al botón del mapa VIEJO, aquí solo se
        // le cambiaba el manejador y el mapa nuevo se quedaba sin botón
        // hasta recargar la página (reportado). Mismo criterio que el filtro.
        const puesto = Boolean(parcelasCtrlRef.current && map.hasControl?.(parcelasCtrlRef.current));
        if (!onIrAMisParcelas) {
            if (puesto) map.removeControl(parcelasCtrlRef.current);
            parcelasCtrlRef.current = null;
            return undefined;
        }
        if (puesto) { parcelasCtrlRef.current.establecer(onIrAMisParcelas); return undefined; }
        const ctrl = new ParcelasControl(onIrAMisParcelas);
        map.addControl(ctrl, 'bottom-right');
        parcelasCtrlRef.current = ctrl;
        return undefined;
    }, [onIrAMisParcelas, mapaMontado]);

    // ── Los contornos de TODAS mis parcelas, siempre ─────────────────────
    //
    // ── Lo que el trazo pisa de la ciudad ───────────────────────────────
    //
    // El panel dice QUÉ ("cruza Calle 21 y pisa 3 edificios"); esto enseña
    // DÓNDE, con TODAS las piezas que devuelve el validador del backend
    // (gis/suelo_urbano.py), en el rojo de "aquí no se puede":
    //   · lo que va a ras de suelo (calzada, zona histórica, mancha urbana):
    //     una MALLA rayada que parpadea;
    //   · edificios e infraestructura: levantados en rojo a su altura. En la
    //     Ciudad 3D el volumen del propio edificio tapaba el rojo pintado en
    //     el suelo debajo, y parecía que no se detectaban (reportado).
    // El parpadeo es a saltos (un cambio cada ~0.55 s con una transición
    // corta), no una animación continua: el mapa no repinta sin parar
    // mientras dura el aviso. Con "reducir movimiento", quieto.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return undefined;
        const ID = 'dibujo-conflicto';
        const CAPAS = [`${ID}-relleno`, `${ID}-volumen`, `${ID}-linea`];
        let reloj = 0;
        const quitar = () => {
            clearInterval(reloj);
            reloj = 0;
            if (!mapaVivo(map)) return;
            for (const id of CAPAS) if (map.getLayer(id)) map.removeLayer(id);
            if (map.getSource(ID)) map.removeSource(ID);
        };
        if (!zonasConflicto) { quitar(); return undefined; }
        const datos = zonasConflicto.type === 'FeatureCollection'
            ? zonasConflicto
            : { type: 'Feature', properties: {}, geometry: zonasConflicto };
        const alSuelo = ['<=', ['coalesce', ['get', 'altura_m'], 0], 0];
        const pintar = () => {
            if (!mapaVivo(map)) return;
            const fuente = map.getSource(ID);
            if (fuente) { fuente.setData(datos); return; }
            const rojo = mapColors().dibujoInvalido;
            if (!map.hasImage(MALLA_PROHIBIDA)) map.addImage(MALLA_PROHIBIDA, mallaProhibida(rojo), { pixelRatio: 2 });
            map.addSource(ID, { type: 'geojson', data: datos });
            map.addLayer({
                id: `${ID}-relleno`, type: 'fill', source: ID, filter: alSuelo,
                paint: { 'fill-pattern': MALLA_PROHIBIDA, 'fill-opacity': 1, 'fill-opacity-transition': { duration: 320 } },
            });
            map.addLayer({
                id: `${ID}-volumen`, type: 'fill-extrusion', source: ID, filter: ['!', alSuelo],
                paint: {
                    'fill-extrusion-color': rojo,
                    // Un poco más alto que el edificio real (y la huella ya
                    // viene 0.4 m más ancha): así no comparten caras.
                    'fill-extrusion-height': ['+', ['get', 'altura_m'], 0.6],
                    'fill-extrusion-base': 0,
                    'fill-extrusion-opacity': 0.85,
                    'fill-extrusion-opacity-transition': { duration: 320 },
                },
            });
            map.addLayer({
                id: `${ID}-linea`, type: 'line', source: ID,
                layout: { 'line-join': 'round' },
                paint: { 'line-color': rojo, 'line-width': 2.5, 'line-opacity-transition': { duration: 320 } },
            });
            if (movimientoReducido()) return;
            let fuerte = true;
            reloj = setInterval(() => {
                if (!mapaVivo(map) || !map.getLayer(`${ID}-relleno`)) return;
                fuerte = !fuerte;
                map.setPaintProperty(`${ID}-relleno`, 'fill-opacity', fuerte ? 1 : 0.35);
                map.setPaintProperty(`${ID}-volumen`, 'fill-extrusion-opacity', fuerte ? 0.85 : 0.3);
                map.setPaintProperty(`${ID}-linea`, 'line-opacity', fuerte ? 1 : 0.45);
            }, 550);
        };
        cuandoEstiloUsable(map, pintar);
        return quitar;
    }, [zonasConflicto, mapaMontado]);

    // Reportado: "la parcela sí o sí debe mostrarse en el mapa". La que se
    // está mirando llega entera por `celdasPintadas`/`trazadoRiego`; estas
    // son las DEMÁS, con su trazo y el color de su estado, para que dos
    // vecinas se vean las dos aunque solo una tenga los mecates puestos.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return undefined;
        const ID = 'contornos-parcelas';
        const quitar = () => {
            if (!mapaVivo(map)) return;
            for (const id of [`${ID}-relleno`, `${ID}-linea`]) if (map.getLayer(id)) map.removeLayer(id);
            if (map.getSource(ID)) map.removeSource(ID);
        };
        if (!contornosParcelas?.features?.length) { quitar(); return undefined; }
        const lienzo = () => map.getCanvasContainer?.();
        const manoSobre = () => { const l = lienzo(); if (l) l.style.cursor = 'pointer'; };
        const manoFuera = () => { const l = lienzo(); if (l) l.style.cursor = ''; };
        const pintar = () => {
            if (!mapaVivo(map)) return;
            const c = mapColors();
            const color = ['match', ['get', 'grupo'],
                'calculada', c.parcelaCalculada, 'revision', c.parcelaRevision,
                'inactiva', c.parcelaInactiva, c.parcelaBorrador];
            const fuente = map.getSource(ID);
            if (fuente) { fuente.setData(contornosParcelas); return; }
            map.addSource(ID, { type: 'geojson', data: contornosParcelas });
            map.addLayer({
                id: `${ID}-relleno`, type: 'fill', source: ID, minzoom: 12,
                paint: { 'fill-color': color, 'fill-opacity': 0.12 },
            });
            map.addLayer({
                id: `${ID}-linea`, type: 'line', source: ID, minzoom: 12,
                paint: { 'line-color': color, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1, 17, 2.5], 'line-opacity': 0.9 },
            });
            // Se cargan al TOCARLAS (MapPage.jsx::handleClick): la mano al
            // pasar por encima lo dice en escritorio.
            map.on('mouseenter', `${ID}-relleno`, manoSobre);
            map.on('mouseleave', `${ID}-relleno`, manoFuera);
        };
        cuandoEstiloUsable(map, pintar);
        return () => {
            if (mapaVivo(map)) {
                map.off('mouseenter', `${ID}-relleno`, manoSobre);
                map.off('mouseleave', `${ID}-relleno`, manoFuera);
                manoFuera();
            }
            quitar();
        };
    }, [contornosParcelas, mapaMontado]);

    // ── Esqueleto de la parcela que se acaba de tocar ────────────────────
    //
    // Pedido: cargar la parcela al PRESIONARLA (ya no la elige la cámara) y,
    // mientras aparecen sus mecates y su equipo, "un esqueleto dinámico que
    // se vea bonito y no interrumpa los flujos". Sobre su propio trazo: un
    // velo con un brillo que la recorre en diagonal y el borde latiendo, como
    // los esqueletos de la app, pero en el mapa y en su sitio.
    //
    // Se va cuando los árboles terminaron de aplanarse (las capas de cultivo
    // y riego esperan a eso para dibujarse, ver `_animandoAplastado`), con un
    // mínimo para que no sea un parpadeo y un tope por si algo se atasca, y
    // con un fundido que DESCUBRE lo cargado debajo. Encima de todo mientras
    // dura, y sin atender toques: la cámara sigue libre.
    const dibujoVistaRef = useRef(null);
    dibujoVistaRef.current = dibujoSoloArea ? dibujo : null;
    useEffect(() => {
        const map = mapRef.current;
        const anillo = dibujoVistaRef.current;
        if (!map || parcelaVistaId == null || !(anillo?.length >= 3)) return undefined;
        const ID = 'parcela-esqueleto';
        const MINIMO_MS = 700;
        const TOPE_MS = 4000;
        // Lo que la cámara tiene que llevar quieta (los árboles empiezan a
        // aplanarse al llegar sus teselas), y un tope por si nunca se queda.
        const ASIENTO_MS = 350;
        const TOPE_TOTAL_MS = 9000;
        const LADO = 96;
        const animar = animacionesActivas();
        // Desde el PRIMER CUADRO en que se ve, no desde que se pidió. Tocar
        // la parcela arma sus capas en una sola tarea de 0.8 s (arnés) a 2 s
        // (Android): el esqueleto llegaba a la pantalla con su mínimo ya
        // gastado, en el mismo cuadro que el contenido, y se iba al instante.
        // Reportado: "se muestra cargado, de la nada su esqueleto y vuelve a
        // mostrarse" — el orden tiene que ser nada → esqueleto → parcela.
        let t0 = 0;
        let quietoDesde = 0;
        let raf = 0;
        let fin = 0;
        const quitar = () => {
            cancelAnimationFrame(raf);
            clearTimeout(fin);
            if (!mapaVivo(map)) return;
            for (const id of [`${ID}-brillo`, `${ID}-velo`, `${ID}-linea`]) if (map.getLayer(id)) map.removeLayer(id);
            if (map.getSource(ID)) map.removeSource(ID);
            if (map.hasImage(`${ID}-brillo`)) map.removeImage(`${ID}-brillo`);
        };
        // Una banda de luz diagonal, suave, que se desplaza con la fase.
        const lienzo = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(LADO, LADO) : null;
        const ctx = lienzo?.getContext('2d');
        const brillo = (fase) => {
            ctx.clearRect(0, 0, LADO, LADO);
            const x = -LADO + fase * 2 * LADO;
            const g = ctx.createLinearGradient(x, 0, x + LADO, LADO);
            g.addColorStop(0, 'rgba(255,255,255,0)');
            g.addColorStop(0.5, 'rgba(255,255,255,0.55)');
            g.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, LADO, LADO);
            const { data } = ctx.getImageData(0, 0, LADO, LADO);
            return { width: LADO, height: LADO, data: new Uint8Array(data.buffer) };
        };
        const listo = () => !map.getLayer('arboles-3d')?.implementation?._animandoAplastado?.();
        const pintar = () => {
            if (!mapaVivo(map) || map.getSource(ID)) return;
            const c = mapColors();
            map.addSource(ID, {
                type: 'geojson',
                data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...anillo, anillo[0]]] } },
            });
            map.addLayer({
                id: `${ID}-velo`, type: 'fill', source: ID,
                // El bloque claro de los esqueletos, casi opaco: tapa el brote
                // de mecates y equipo mientras se asientan y lo descubre de
                // una al irse. Translúcido no se leía como "cargando".
                // 0.97 y no 0.86: a través del 14 % se veía aparecer cada capa
                // de mecates debajo, y se leía como un parpadeo (reportado:
                // "los mecates parpadean y luego muestra el esqueleto").
                paint: { 'fill-color': c.dibujo, 'fill-opacity': 0.97, 'fill-opacity-transition': { duration: 320 } },
            });
            if (animar && ctx) {
                map.addImage(`${ID}-brillo`, brillo(0));
                map.addLayer({
                    id: `${ID}-brillo`, type: 'fill', source: ID,
                    paint: { 'fill-pattern': `${ID}-brillo`, 'fill-opacity': 1, 'fill-opacity-transition': { duration: 320 } },
                });
            }
            map.addLayer({
                id: `${ID}-linea`, type: 'line', source: ID, layout: { 'line-join': 'round' },
                paint: { 'line-color': c.dibujoFilo, 'line-width': 2.5, 'line-opacity': 0.9, 'line-opacity-transition': { duration: 320 } },
            });
            const cuadro = () => {
                if (!mapaVivo(map) || !map.getSource(ID)) return;
                // `performance.now()` y no la marca del rAF: tras una tarea
                // larga Chrome la entrega VIEJA (de antes de la tarea).
                const ahora = performance.now();
                if (!t0) t0 = ahora;
                const t = ahora - t0;
                // Con la cámara QUIETA, y un rato: tocar la parcela desde
                // lejos o desde "Mis parcelas" la encuadra volando, y en pleno
                // vuelo los árboles aún no empiezan a aplanarse — `listo()`
                // daba que sí y el velo se iba antes de que el equipo y los
                // emisores se dibujaran (reportado: "primero muestra por
                // milisegundos la estructura y luego la infraestructura").
                if (map.isMoving()) quietoDesde = 0;
                else if (!quietoDesde) quietoDesde = ahora;
                const quieto = quietoDesde ? ahora - quietoDesde : 0;
                if ((t >= MINIMO_MS && quieto >= ASIENTO_MS && listo())
                    || (quietoDesde && quieto >= TOPE_MS) || t >= TOPE_TOTAL_MS) {
                    // Fundido de salida y fuera.
                    for (const [id, prop] of [[`${ID}-velo`, 'fill-opacity'], [`${ID}-brillo`, 'fill-opacity'], [`${ID}-linea`, 'line-opacity']]) {
                        if (map.getLayer(id)) map.setPaintProperty(id, prop, 0);
                    }
                    fin = setTimeout(quitar, 360);
                    return;
                }
                // Siempre ENCIMA: las capas de mecates y riego se crean
                // después (al llegar la parcela) y quedaban por encima del
                // velo, que así no tapaba nada (visto en captura).
                const orden = map.getLayersOrder?.() ?? [];
                if (orden[orden.length - 1] !== `${ID}-linea`) {
                    for (const id of [`${ID}-velo`, `${ID}-brillo`, `${ID}-linea`]) if (map.getLayer(id)) map.moveLayer(id);
                }
                if (animar && ctx) {
                    map.updateImage(`${ID}-brillo`, brillo((t % 1100) / 1100));
                    map.setPaintProperty(`${ID}-linea`, 'line-opacity', 0.55 + 0.4 * Math.abs(Math.sin(t / 380)));
                }
                raf = requestAnimationFrame(cuadro);
            };
            raf = requestAnimationFrame(cuadro);
        };
        cuandoEstiloUsable(map, pintar);
        return quitar;
    }, [parcelaVistaId, mapaMontado]);

    // ── La selección: encuadre, trazo, escaneo y etiqueta ─────────────────
    // utils/seleccionMapa.js. Encima del esqueleto y de lo que se carga: dice
    // «esta es la que elegiste» con el lenguaje del tema (en el industrial,
    // además, anillos polares en el suelo).
    const seleccionRef = useRef(null);
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapaVivo(map)) return;
        if (seleccionRef.current?.map !== map) {
            seleccionRef.current?.sel.destruir();
            seleccionRef.current = { map, sel: crearSeleccion(map) };
        }
        const anillo = dibujoVistaRef.current;
        const { sel } = seleccionRef.current;
        if (parcelaVistaId == null || !(anillo?.length >= 3)) { sel.ocultar(); return; }
        cuandoEstiloUsable(map, () => {
            if (mapaVivo(map)) sel.mostrar(anillo, { nombre: parcelaVistaNombre, industrial: estiloVis === 'endfield' });
        });
    }, [parcelaVistaId, mapaMontado, estiloVis, parcelaVistaNombre]);
    useEffect(() => () => seleccionRef.current?.sel.destruir(), []);

    // ── El botón del filtro de capas, en la columna de capas ──────────────
    //
    // Solo cuando hay algo que filtrar (dos filas o más), en un mapa que se
    // puede tocar y fuera del trazado. Con el lienzo prestado al asistente
    // tampoco: ahí el recuadro es chico y enseña un solo paso.
    const filtroCtrlRef = useRef(null);
    const hayFiltro = interactive && !enDibujo && !portalDestino && gruposFiltro.length > 1;
    // Si el botón se va con el menú abierto (empezar a trazar), el menú se
    // cierra con él: si no, reaparecería abierto al volver el botón.
    const [hayFiltroAntes, setHayFiltroAntes] = useState(hayFiltro);
    if (hayFiltroAntes !== hayFiltro) {
        setHayFiltroAntes(hayFiltro);
        if (!hayFiltro) setEventoFiltro(null);
    }
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapaVivo(map)) return;
        const ctrl = filtroCtrlRef.current;
        // `hasControl`: el ref sobrevive a un mapa nuevo tras perder el
        // contexto WebGL (ver la mudanza de controles de arriba).
        const puesto = ctrl && map.hasControl?.(ctrl);
        if (!hayFiltro) {
            if (puesto) map.removeControl(ctrl);
            filtroCtrlRef.current = null;
            return;
        }
        if (puesto) return;
        // Tocarlo con el filtro ya abierto lo CIERRA, como un interruptor.
        const nuevo = new FiltroCapasControl((e) => setEventoFiltro((actual) => (actual ? null : e)));
        map.addControl(nuevo, esquinaDeCapas());
        filtroCtrlRef.current = nuevo;
        // `esquinaDeCapas` lee refs; ver la mudanza de controles.
    }, [hayFiltro, mapaMontado]);
    useEffect(() => { filtroCtrlRef.current?.abierto(Boolean(eventoFiltro)); }, [eventoFiltro, hayFiltro]);
    useEffect(() => () => {
        const map = mapRef.current;
        const ctrl = filtroCtrlRef.current;
        if (ctrl && mapaVivo(map) && map.hasControl?.(ctrl)) map.removeControl(ctrl);
    }, []);



    // ── Los iconos del riego que un árbol tapa, atenuados ───────────────
    //
    // Ver `OPACIDAD_SI_TAPADO` arriba para el porqué. Aquí solo se recalcula
    // qué rasgo está tapado y se apunta con `setFeatureState`.
    //
    // Se recalcula al MOVER la cámara y no en cada cuadro: lo que decide la
    // oclusión es desde dónde se mira, y con 30 iconos contra 600 copas son
    // 18 000 vueltas de aritmética — barato, pero no sesenta veces por
    // segundo para nada. Con la cámara quieta no hay nada que rehacer.
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !trazadoRiego || !terrain) return undefined;
        // Los mismos rasgos que dibujan las capas de iconos, con el id que
        // `generateId` les dio: su índice en la colección.
        const deFuente = (col, quedarse) => (col?.features ?? [])
            .map((f, id) => ({ id, f }))
            .filter(({ f }) => f.geometry?.type === 'Point' && quedarse(f))
            .map(({ id, f }) => ({ id, lngLat: f.geometry.coordinates }));
        const grupos = [
            { fuente: 'riego-trazado', rasgos: deFuente(trazadoRiego.emisores, () => true) },
            { fuente: 'riego-equipo-src',
              rasgos: deFuente(trazadoRiego.equipo, (f) => f.properties?.tipo !== 'panel'
                  && !RASGOS_ROTULO.has(f.properties?.tipo)) },
        ].filter((g) => g.rasgos.length);
        if (!grupos.length) return undefined;

        const puestos = new Map(); // "fuente#id" → si está marcado
        let reloj = null;
        let firma = null;
        const recalcular = () => {
            reloj = null;
            const capa = capaArbolesRef.current;
            if (!mapaVivo(map)) return;
            // Con la cámara y los árboles igual que en la vuelta anterior, el
            // resultado es el mismo. Hace falta la guarda porque los sprites
            // del riego están animados y repintan el mapa CADA cuadro: sin
            // ella esto recorría 4 700 copas ocho veces por segundo con el
            // mapa completamente quieto.
            const c = map.getCenter();
            const ahora = `${c.lng},${c.lat},${map.getZoom()},${map.getBearing()},${map.getPitch()},${capa?.cuantosArboles?.() ?? 0}`;
            if (ahora === firma) return;
            for (const g of grupos) {
                if (!map.getSource(g.fuente)) continue;
                // `null` = la capa todavía no sabe (aún no hubo un cuadro).
                // Se deja `firma` sin tocar para volver a preguntar, en vez de
                // guardar un "nada tapado" que ya no se revisaría nunca.
                const tapados = capa?.tapados(g.rasgos.map((r) => r.lngLat));
                if (!tapados) return;
                firma = ahora;
                g.rasgos.forEach((r, i) => {
                    const clave = `${g.fuente}#${r.id}`;
                    if (puestos.get(clave) === tapados[i]) return;
                    puestos.set(clave, tapados[i]);
                    map.setFeatureState({ source: g.fuente, id: r.id }, { tapado: tapados[i] });
                });
            }
        };
        const alMover = () => { if (reloj == null) reloj = setTimeout(recalcular, MS_OCLUSION); };
        // `render` y no `move`: los árboles también se mueven (nacen, se
        // aplastan bajo la parcela, cambian de banda), y con la cámara
        // quieta `move` no vuelve a dispararse nunca. El temporizador es
        // quien pone el techo de trabajo.
        map.on('render', alMover);
        recalcular();
        return () => {
            clearTimeout(reloj);
            map.off('render', alMover);
            // Al soltar, todo vuelve a verse entero: si no, un rasgo se
            // quedaría atenuado sin que nada vaya a corregirlo.
            if (!mapaVivo(map)) return;
            for (const g of grupos) {
                if (!map.getSource(g.fuente)) continue;
                g.rasgos.forEach((r) => map.setFeatureState({ source: g.fuente, id: r.id }, { tapado: false }));
            }
        };
    }, [trazadoRiego, terrain, mapaMontado]);


    // ── Al despertar, ponerse al día ───────────────────────────────────────
    //
    // Mientras estuvo en pausa no se remuestreó la vegetación ni se repintó,
    // así que lo que hay en pantalla es de la última vez. Un `resize` basta:
    // el contenedor pudo cambiar de tamaño mientras no se veía, y remedirlo
    // dispara el repintado y el remuestreo por el camino normal.
    useEffect(() => {
        if (enPausa) return;
        const map = mapRef.current;
        if (!mapaVivo(map)) return;
        map.resize();
        map.triggerRepaint();
        // Y se REMUESTREA a mano.
        //
        // `resize()` solo dispara el camino normal si el contenedor cambió
        // de tamaño, y al abrir un modal que ya estaba montado normalmente
        // no cambia: nadie volvía a colocar la vegetación y el terreno salía
        // pelado hasta que el usuario movía la cámara. Se reportó como "los
        // árboles no cargan hasta que interactúo".
        remuestrearRef.current?.();
    }, [enPausa]);

    // Los sprites viven mientras viva el mapa. Ver la nota de arriba.
    useEffect(() => () => {
        const map = mapRef.current;
        if (mapaVivo(map)) quitarSpritesRiego(map);
    }, []);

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

        // `dragRotate` entra en la lista, y con eso basta para mover el
        // ángulo: MapLibre lo asigna al BOTÓN DERECHO —"clicking and dragging
        // the cursor while holding the right mouse button or ctrl key", su
        // propia documentación—, que es el reparto de siempre: el izquierdo
        // desplaza el mapa, el derecho lo gira e inclina.
        //
        // Hubo aquí un gesto propio con Mayúsculas, escrito creyendo que el
        // botón derecho no bastaba. Sí basta, así que sobra: un atajo de más
        // para algo que ya se puede hacer solo estorba, porque hay que
        // aprenderlo y porque es una pieza más que mantener.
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
            // Misma razón que en cuandoEstiloUsable: `isStyleLoaded()` se queda
            // en false para siempre en este mapa, así que usarlo aquí hacía que
            // cambiar de tema NO repintara el relieve ni los controles. Basta
            // con que el estilo esté montado; cada `setPaintProperty` de abajo
            // ya comprueba su propia capa.
            if (!map || !map.getLayer('satelite')) return;
            const c = mapColors();
            if (map.getLayer('hillshade')) {
                map.setPaintProperty('hillshade', 'hillshade-shadow-color', c.shade);
                map.setPaintProperty('hillshade', 'hillshade-highlight-color', c.highlight);
                map.setPaintProperty('hillshade', 'hillshade-accent-color', c.shade);
            }
            baseCtrlRef.current?.update();
            cieloRef.current?.recolorear();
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
    // El valor de la capa va fijo sobre la página (ValorCapaCursor): al irse
    // a otra pestaña no debe quedarse flotando encima de ella.
    // Las banderitas no: cuelgan de la página y se esconden con ella.
    useIonViewWillLeave(() => valorCursorRef.current?.ocultar());

    useIonViewDidEnter(() => {
        mapRef.current?.resize();
    });

    // Cuando `portalDestino` entra o sale, el lienzo cambia de tamaño REAL
    // (página completa ↔ recuadro del pintor, o viceversa) — MapLibre no se
    // entera solo, hay que decírselo, EN LOS DOS SENTIDOS: reportado que al
    // volver del pintor el mapa PRINCIPAL también se quedaba en blanco, no
    // solo el recuadro chico al entrar — el mismo problema de raíz de los
    // dos lados, el lienzo se reacomoda de padre pero MapLibre se queda con
    // las medidas viejas.
    //
    // UN SOLO `requestAnimationFrame` no bastaba (reportado, en vivo): un
    // solo cuadro de margen alcanza para que el DOM mueva el nodo, pero no
    // siempre para que el navegador termine de resolver el layout nuevo
    // completo (más aún saliendo de un modal de Ionic, que sigue con su
    // propia transición un rato). Varios intentos escalonados —dos cuadros
    // seguidos y dos temporizadores cortos— cubren el caso lento sin
    // esperar a ciegas un tiempo fijo largo: el primero que encuentre ya el
    // tamaño correcto no cambia nada al repetir un resize() de más, así que
    // no hay riesgo en llamarlo varias veces.
    // ── El buscador cambia de esquina con el armazón ────────────────────────
    //
    // Arriba a la izquierda con armazón ancho; abajo a la derecha en móvil,
    // donde arriba lo ocuparían los chips de coordenadas. La esquina se elige
    // al REGISTRAR el control, así que sin esto queda congelada la del momento
    // en que se creó el mapa: abrir la app en vertical y girar dejaba el
    // buscador abajo, debajo del botón de dosel.
    //
    // MapLibre no sabe mover un control de esquina: se quita y se vuelve a
    // poner, que es barato y conserva la misma instancia (y con ella el estado
    // de si está oculto por modo dibujo).
    useEffect(() => onCambioArmazon((ancho) => {
        const map = mapRef.current;
        const ctrl = buscadorCtrlRef.current;
        // `mapaVivo` y no solo `!map`: si el navegador se llevó el contexto
        // WebGL, el mapa sigue siendo un objeto pero ya no tiene `style`, y
        // `removeControl` llama por dentro al `onRemove` del control, que hace
        // `this._map.off(...)`. Eso lanza «can't access property "off",
        // this._map is undefined», LimiteDeError lo atrapa y sustituye la
        // PÁGINA ENTERA del mapa por el banner rojo — de modo que la
        // recuperación del lienzo (ver `estadoLienzo`) no llega a intentarlo.
        //
        // Mismo criterio que ya usaba el control de navegación al mudarse de
        // esquina; este se había quedado sin la guarda.
        if (!mapaVivo(map) || !ctrl) return;
        const esquina = ancho ? 'top-left' : 'bottom-right';
        if (esquina === esquinaBuscadorRef.current) return;
        map.removeControl(ctrl);
        map.addControl(ctrl, esquina);
        esquinaBuscadorRef.current = esquina;
    }), []);

    // ── Insignias sobre cada mecate ────────────────────────────────────────
    //
    // Qué se siembra y con qué se riega, encima de su mecate. ICONOS y no
    // texto: la primera versión pintaba "Maíz / Milpa\naspersión" con
    // `text-field`, y a la escala a la que se ve una parcela eso son cuatro
    // líneas diminutas amontonadas y pisándose. Ver utils/iconosMecate.js.
    //
    // Capa `symbol` del mapa y no marcadores HTML: la miniatura se captura
    // con `toDataURL`, que lee el LIENZO, así que un chip en HTML se vería
    // en pantalla y desaparecería de la imagen.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return undefined;

        const ID_FUENTE = 'etiquetas-celdas';
        const ID_CAPA = 'etiquetas-celdas-icono';

        const quitar = () => {
            if (!mapaVivo(map)) return;
            if (map.getLayer(ID_CAPA)) map.removeLayer(ID_CAPA);
            if (map.getSource(ID_FUENTE)) map.removeSource(ID_FUENTE);
            quitarIconosMecate(map);
        };

        const pintar = () => {
            if (!mapaVivo(map)) return;
            // Misma guarda que el resto de capas: sin estilo montado,
            // `addSource` lanza y el throw sube hasta React.
            if (!map.getLayer('satelite')) return;
            if (!etiquetasCeldas?.features?.length) { quitar(); return; }

            // Hornear ANTES de pintar: si la capa se añade con un
            // `icon-image` que todavía no existe, MapLibre no lo dibuja y
            // TAMPOCO reintenta cuando aparece.
            //
            // Y el horneado es asíncrono —el SVG tiene que cargar— así que
            // no basta con llamarlo antes: hay que volver a poner los datos
            // cuando cada icono llegue. Un `setData` con el mismo contenido
            // es lo que obliga a MapLibre a mirar otra vez sus imágenes.
            // Sin esto, el primer pintado de una parcela salía sin
            // insignias y solo aparecían al mover la cámara.
            const refrescar = () => {
                if (!mapaVivo(map)) return;
                const src = map.getSource(ID_FUENTE);
                if (src) src.setData(map.__datosEtiquetas ?? datos);
            };

            const datos = {
                ...etiquetasCeldas,
                features: etiquetasCeldas.features.map((f) => ({
                    ...f,
                    properties: {
                        ...f.properties,
                        icono: registrarIconoMecate(
                            map, f.properties.color,
                            f.properties.sinUsar ? 'sinusar' : (f.properties.metodo ?? 'ninguno'),
                            refrescar),
                    },
                })),
            };
            map.__datosEtiquetas = datos;

            const fuente = map.getSource(ID_FUENTE);
            if (fuente) { fuente.setData(datos); return; }

            map.addSource(ID_FUENTE, { type: 'geojson', data: datos });
            map.addLayer({
                id: ID_CAPA,
                type: 'symbol',
                source: ID_FUENTE,
                layout: {
                    'icon-image': ['get', 'icono'],
                    // (`TAMANO_ICONO_MECATE`, data/riegoAjustes.js).
                    'icon-size': ['interpolate', ['linear'], ['zoom'], ...TAMANO_ICONO_MECATE],
                    'icon-anchor': 'center',
                    // De frente aunque la cámara esté inclinada — que es
                    // como se ve la miniatura, con pitch.
                    'icon-pitch-alignment': 'viewport',
                    'icon-rotation-alignment': 'viewport',
                    // NO se ocultan por colisión: en una parcela chica los
                    // mecates quedan pegados y MapLibre escondería casi
                    // todos. Cada insignia dice algo distinto del SUYO, así
                    // que perder una es perder el dato.
                    'icon-allow-overlap': true,
                    'icon-ignore-placement': true,
                },
            });
        };

        cuandoEstiloUsable(map, pintar);
        return quitar;
    }, [etiquetasCeldas]);

    // ── Qué piezas hay y dónde — pero FUERA del mapa ───────────────────────
    //
    // Esto era una tarjeta HTML anclada al equipo, encima del terreno. Y
    // estorbaba: tapaba justo la esquina donde va el equipo, que es lo que
    // se quiere mirar. Se reportó dos veces.
    //
    // El mapa ya no escribe nada encima de sí mismo. Calcula el resumen y
    // lo ENTREGA al consumidor (`onResumenEquipo`), que lo enseña donde no
    // molesta —en el detalle de la parcela, como chips debajo del mapa—.
    // El mapa sabe qué piezas hay; dónde ponerlas en la pantalla es
    // decisión de quien lo monta, no suya.
    //
    // `useLayoutEffect`, no `useEffect`: el dato (`trazadoRiego`) ya está
    // disponible en el primer render, así que el cálculo también lo está.
    // Con `useEffect` normal, `onResumenEquipo` se dispara DESPUÉS de que
    // el navegador pinta ese primer render —con `resumenEquipo` aún en
    // `null` en quien lo monta— y solo en el segundo repintado llegan las
    // piezas: la leyenda de abajo crece de golpe (2 renglones → 5) y eso
    // se ve como un parpadeo. `useLayoutEffect` corre antes de pintar, así
    // que el estado del padre ya está actualizado en el primer pintado.
    useLayoutEffect(() => {
        const avisar = onResumenEquipo;
        if (!avisar) return;

        const piezas = trazadoRiego?.equipo?.features ?? [];
        // Solo el EQUIPO: hay ochenta cintas y no son piezas que comprar
        // una a una.
        const conNombre = piezas.filter(
            (f) => f?.properties?.tipo && f.properties.tipo !== 'cinta'
                && f.properties.tipo !== 'aspersor');
        if (conNombre.length === 0) { avisar(null); return; }

        const ORDEN = ['bomba', 'controlador', 'panel', 'estructura'];
        const ordenadas = [...conNombre].sort(
            (a, b) => ORDEN.indexOf(a.properties.tipo) - ORDEN.indexOf(b.properties.tipo));

        // Agrupadas por tipo: dos paneles no son dos renglones, son
        // "Paneles solares x2".
        const porTipo = new Map();
        for (const f of ordenadas) {
            const t = f.properties.tipo;
            if (RASGOS_ROTULO.has(t)) continue; // rótulos, no piezas
            const previo = porTipo.get(t);
            if (previo) previo.n += 1;
            else porTipo.set(t, { n: 1, etiqueta: f.properties.etiqueta ?? null });
        }

        avisar({
            piezas: [...porTipo].map(([tipo, { n, etiqueta }]) => ({
                tipo, n, etiqueta, nombre: NOMBRE_PIEZA[tipo] ?? tipo,
            })),
            // Que la posición es una PROPUESTA se dice UNA vez.
            supuesto: ordenadas[0]?.properties?.origen_punto === 'supuesto',
        });
    }, [trazadoRiego, onResumenEquipo]);

    // ── La insignia de cultivo, flotando sobre su mancha ────────────────
    //
    // Emoji + nombre, igual que la que sale al repartir los mecates
    // (PintorMecates.jsx). Se pidió tal cual: "se ve cool, pero una vez
    // salgo del dimensionamiento ya nunca más vuelve a salir".
    //
    // Con marcadores HTML y no con una capa `symbol` porque el emoji se
    // dibujaría con las fuentes del estilo (Noto Sans), que no lo traen:
    // saldrían cuadros vacíos. Es además el mismo mecanismo que ya usan los
    // rótulos de arista, así que no se inventa una tercera forma de poner
    // texto sobre el mapa.
    //
    // Los puntos vienen del backend (`sprites_equipo` emite un rasgo
    // `cultivo` por mancha, con `ST_PointOnSurface` para que caiga DENTRO
    // aunque la mancha tenga forma de L).
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapaVivo(map)) return undefined;
        // Las insignias NO se enciman (utils/rotulosSinChoque.js): al
        // terminar cada movimiento, la que choca se corre arriba o abajo, y
        // si no cabe —o repite el mismo cultivo al lado— se oculta. Reportado
        // con captura en el detalle de una parcela grande ("Maíz / Milpa"
        // tapando a "Calabaza").
        const acomodar = () => {
            const ms = insigniasCultivoRef.current;
            if (!ms.length || !mapaVivo(map)) return;
            const items = ms.map((m, i) => {
                const p = map.project(m.getLngLat());
                const el = m.getElement();
                return { texto: el.lastChild?.textContent ?? '', x: p.x, y: p.y, i, w: el.offsetWidth, h: el.offsetHeight };
            });
            const alto = Math.max(20, ...items.map((it) => it.h));
            const puestos = new Map(colocarRotulos(items, (_t, r) => r.w - 10, { alto, repetidoPx: 140, pasos: 1 })
                .map((r) => [r.i, r]));
            items.forEach((it) => {
                const el = ms[it.i].getElement();
                const r = puestos.get(it.i);
                el.dataset.choca = r ? '' : '1';
                el.style.visibility = r && !el.dataset.lejos ? '' : 'hidden';
                ms[it.i].setOffset([0, r ? r.y - it.y : 0]);
            });
        };
        // Al hacer zoom, la que estaba CORRIDA (offset en píxeles) se quedaba
        // a esa distancia mientras la parcela se encogía: flotaba lejos de su
        // mecate (reportado con captura). Se esconde al empezar el zoom y
        // `acomodar` la vuelve a poner al terminar.
        const alEmpezarZoom = () => {
            for (const m of insigniasCultivoRef.current) {
                if (m.getOffset().y !== 0) { m.setOffset([0, 0]); m.getElement().style.visibility = 'hidden'; }
            }
        };
        map.on('zoomstart', alEmpezarZoom);
        const limpiar = () => {
            for (const m of insigniasCultivoRef.current) m.remove();
            insigniasCultivoRef.current = [];
        };
        // La limpieza del EFECTO suelta además el oyente; `limpiar` a secas
        // se usa también antes de recrear las insignias.
        const soltar = () => { map.off('moveend', acomodar); map.off('zoomstart', alEmpezarZoom); limpiar(); };
        map.on('moveend', acomodar);
        requestAnimationFrame(acomodar);
        const rasgos = (trazadoRiego?.equipo?.features ?? [])
            .filter((f) => f.properties?.tipo === 'cultivo');

        // MISMO criterio que los rótulos de arista: con la misma cantidad de
        // manchas se REPOSICIONAN los marcadores que ya existen, y solo se
        // recrean cuando cambia el número. Destruir y rehacer el DOM en cada
        // render hace parpadear las insignias por cosas que no tienen nada
        // que ver con ellas —tocar una casilla de "qué documentos generar",
        // por ejemplo—, y eso ya se reportó una vez con los números de
        // esquina.
        if (insigniasCultivoRef.current.length === rasgos.length) {
            insigniasCultivoRef.current.forEach((m, i) => {
                m.setLngLat(rasgos[i].geometry.coordinates);
                const texto = rasgos[i].properties.etiqueta ?? '';
                const el = m.getElement();
                if (el.lastChild && el.lastChild.textContent !== texto) {
                    el.lastChild.textContent = texto;
                    // El EMOJI también, no solo el nombre. Reutilizar por
                    // cantidad da por hecho que el rasgo `i` sigue siendo el
                    // mismo cultivo, y al cambiar de pestaña de zona (mismo
                    // número de manchas, otro reparto) el nombre se
                    // actualizaba y el emoji se quedaba del cultivo
                    // anterior: "🌽 Calabaza". Va dentro del `if` a
                    // propósito — si el nombre no cambió, el emoji tampoco.
                    if (el.firstChild) {
                        el.firstChild.innerHTML = svgDeCultivo(texto, 18) ?? '';
                    }
                }
            });
            // `limpiar` y no `undefined`: si esta rama no devolviera la
            // limpieza, al desmontar el mapa los marcadores se quedarían
            // colgados del DOM. Reutilizarlos no exime de tirarlos al final.
            return soltar;
        }

        limpiar();
        insigniasCultivoRef.current = rasgos.map((f) => {
            const el = document.createElement('div');
            el.className = 'insignia-cultivo';
            const emoji = document.createElement('span');
            emoji.className = 'insignia-cultivo__emoji';
            // SVG propio y no emoji (ver utils/iconosCultivo.js): el marcado
            // es constante del módulo, el nombre solo elige cuál dibujo.
            emoji.innerHTML = svgDeCultivo(f.properties.etiqueta, 18) ?? '';
            const nombre = document.createElement('span');
            nombre.textContent = f.properties.etiqueta ?? '';
            el.append(emoji, nombre);
            return new maplibregl.Marker({
                element: el,
                anchor: 'center',
                opacityWhenCovered: '1',
                // Plana respecto a la pantalla y sin robar el toque, igual
                // que el rótulo de arista: es una etiqueta, no un control.
                pitchAlignment: 'viewport',
            }).setLngLat(f.geometry.coordinates).addTo(map);
        });
        return soltar;
    }, [trazadoRiego]);

    // ── Los rótulos de LADO ("100.4 m"), solo cuando la parcela se ve ────
    // Son marcadores HTML: al alejarse seguían a su tamaño sobre medio
    // estado (reportado con captura, "100.4 m" sobre la costa). Mismo
    // criterio que las insignias de cultivo: la escala EN SU SITIO.
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapaVivo(map)) return undefined;
        let raf = 0;
        const actualizar = () => {
            raf = 0;
            if (!mapaVivo(map)) return;
            for (const m of rotulosAristaRef.current) {
                const ll = m.getLngLat();
                const a = map.project(ll);
                const b = map.project([ll.lng + 10 / (111_320 * Math.cos((ll.lat * Math.PI) / 180)), ll.lat]);
                const px = Math.hypot(b.x - a.x, b.y - a.y);
                m.getElement().style.visibility = Number.isFinite(px) && px >= 2 ? '' : 'hidden';
            }
        };
        const pedir = () => { if (!raf) raf = requestAnimationFrame(actualizar); };
        map.on('move', pedir);
        pedir();
        return () => { cancelAnimationFrame(raf); if (mapaVivo(map)) map.off('move', pedir); };
    }, [dibujo, mapaMontado]);

    // ── …y solo cuando se lee ───────────────────────────────────────────
    //
    // Un marcador HTML no se esconde solo: al alejarse, al inclinar hacia el
    // horizonte o al saltar a otro sitio con el buscador, la insignia seguía
    // flotando sobre la ciudad a su tamaño de siempre. Reportado con
    // capturas: "cuando me muevo rápidamente los popovers que dicen tipos de
    // cultivo no desaparecen". Se muestra mientras 10 m de terreno junto a
    // ella midan al menos PX_POR_10M_INSIGNIA en pantalla — la escala EN SU
    // SITIO, no el zoom del mapa, así que vale igual con la cámara inclinada
    // (de cerca sí, en el horizonte no). Una vez por cuadro de movimiento,
    // para las pocas insignias que haya.
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !trazadoRiego) return undefined;
        const PX_POR_10M_INSIGNIA = 3;
        let raf = 0;
        const actualizar = () => {
            raf = 0;
            if (!mapaVivo(map)) return;
            for (const m of insigniasCultivoRef.current) {
                const ll = m.getLngLat();
                const a = map.project(ll);
                const b = map.project([ll.lng + 10 / (111_320 * Math.cos((ll.lat * Math.PI) / 180)), ll.lat]);
                const px = Math.hypot(b.x - a.x, b.y - a.y);
                const el = m.getElement();
                el.dataset.lejos = Number.isFinite(px) && px >= PX_POR_10M_INSIGNIA ? '' : '1';
                // Ni lejos ni tapando a otra (`acomodar` marca `choca`).
                el.style.visibility = !el.dataset.lejos && !el.dataset.choca ? '' : 'hidden';
            }
        };
        const pedir = () => { if (!raf) raf = requestAnimationFrame(actualizar); };
        map.on('move', pedir);
        pedir();
        return () => { map.off('move', pedir); cancelAnimationFrame(raf); };
    }, [trazadoRiego]);

    // ── Arrastrar el equipo para reubicarlo ─────────────────────────────
    //
    // Un `maplibregl.Marker` de verdad (no un feature de la capa
    // `riego-equipo`): su arrastre —mousedown/mousemove/mouseup y los
    // equivalentes táctiles— ya está resuelto por la librería, así que
    // esto no reinventa esa parte. Se posiciona sobre la bomba actual
    // (marcada o supuesta, lo que `trazadoRiego` ya esté usando) y, al
    // soltar, entrega la coordenada nueva — no mueve nada por su cuenta:
    // quien montó el mapa decide si la guarda (`punto_equipo`) y cuándo
    // recalcular. El arreglo completo (paneles, controlador) se redibuja
    // solo cuando llega un `trazadoRiego` nuevo con la posición ya
    // guardada, ángulo recto incluido — ver `_direccion_hacia_fuera`
    // (backend/app/calculos/trazado.py), no aquí.
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !moviendoEquipo) return undefined;

        const bomba = (trazadoRiego?.equipo?.features ?? [])
            .find((f) => f?.properties?.tipo === 'bomba');
        if (!bomba?.geometry?.coordinates) return undefined;

        const marcador = new maplibregl.Marker({ draggable: true, color: '#e63946' })
            .setLngLat(bomba.geometry.coordinates)
            .addTo(map);

        // Pegado al borde del trazo (`dibujo` = `Parcela.geom`, NO los
        // mecates) mientras se arrastra — el equipo no puede quedar
        // suelto en mitad del campo ni fuera de cualquier lado real.
        // `'drag'` dispara en cada cuadro del gesto; `setLngLat` aquí
        // hace que el marcador "resbale" sobre el perímetro en vez de
        // seguir al dedo/cursor tal cual. Reportado: "poder moverlo
        // siempre pegado a dicho polígono".
        const alArrastrar = () => {
            if (!dibujo || dibujo.length < 2) return;
            const { lng, lat } = marcador.getLngLat();
            const [pLng, pLat] = puntoMasCercanoEnBorde(lng, lat, dibujo);
            marcador.setLngLat([pLng, pLat]);
        };
        marcador.on('drag', alArrastrar);

        const alSoltar = () => {
            const { lng, lat } = marcador.getLngLat();
            onMoverEquipo?.([lng, lat]);
        };
        marcador.on('dragend', alSoltar);

        return () => {
            marcador.off('drag', alArrastrar);
            marcador.off('dragend', alSoltar);
            marcador.remove();
        };
    }, [moviendoEquipo, trazadoRiego, onMoverEquipo, dibujo]);

    // ── Encuadrar a un polígono ────────────────────────────────────────────
    //
    // `fitBounds` calcula el zoom con el tamaño ACTUAL del contenedor, así
    // que llamarlo antes de que la caja tenga medidas da -Infinity y deja el
    // mapa inservible — es el mismo fallo que se corrigió en
    // PintorMecates.jsx, y por eso aquí se espera igual: se intenta, y si la
    // caja todavía no mide nada, el ResizeObserver vuelve a intentarlo.
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !Array.isArray(encuadrarA) || encuadrarA.length < 3) {
            return undefined;
        }
        // La firma del polígono, no su identidad: `encuadrarA` es un array
        // nuevo en cada render del consumidor, y sin esto el efecto volvería
        // a encuadrar en cada uno — el usuario no podría mover el mapa
        // porque la cámara se le devolvería sola.
        const firma = `${JSON.stringify(encuadrarA)}|${encuadreMargen}|${encuadreClave}`;
        if (encuadradoRef.current === firma) return undefined;
        const encuadrar = () => {
            if (encuadradoRef.current === firma) return;
            const caja = map.getContainer();
            if (!caja || caja.clientWidth <= 0 || caja.clientHeight <= 0) return;
            const lngs = encuadrarA.map((v) => v[0]);
            const lats = encuadrarA.map((v) => v[1]);
            if (!lngs.every(Number.isFinite) || !lats.every(Number.isFinite)) return;
            let caja2 = [[Math.min(...lngs), Math.min(...lats)],
                         [Math.max(...lngs), Math.max(...lats)]];

            // AIRE alrededor de la parcela, en proporción a la parcela.
            //
            // El encuadre se apretaba contra el trazo y la parcela llenaba
            // el cuadro de borde a borde, sin nada que dijera dónde cae:
            // ni el camino de al lado, ni el lindero, ni por dónde se
            // entra. Se reportó en la miniatura y en el detalle.
            //
            // Es un margen RELATIVO y no un tope de zoom ni más píxeles de
            // padding, porque esos dos dependen del tamaño del recuadro y
            // de lo grande que sea la parcela: un tope bueno para 0.12 ha
            // deja una de 10 ha fuera de cuadro, y un padding bueno para el
            // detalle se come la miniatura entera. Un porcentaje de la
            // propia caja da el mismo aire en los dos sitios y con
            // cualquier parcela.
            if (encuadreMargen > 0) {
                const anchoLng = (caja2[1][0] - caja2[0][0]) * encuadreMargen;
                const altoLat = (caja2[1][1] - caja2[0][1]) * encuadreMargen;
                caja2 = [[caja2[0][0] - anchoLng, caja2[0][1] - altoLat],
                         [caja2[1][0] + anchoLng, caja2[1][1] + altoLat]];
            }
            // ── El encuadre se calcula EN PLANTA, no en perspectiva ────
            //
            // Esta era la causa real del "zoom out excesivo", y no el margen
            // ni el tope: con el mapa inclinado —50° por omisión, y es la
            // preferencia del usuario— `fitBounds` tiene que alejarse
            // muchísimo para que la caja entre entera en el trapecio de la
            // vista, porque la mitad de arriba de la pantalla queda a mucha
            // más distancia. Una parcela de 44 m acababa como un sello en
            // medio del monte por mucho margen que se le quitara.
            //
            // Se encuadra con la cámara a plomo, se lee el resultado y se
            // devuelve la inclinación. La parcela llena el recuadro y sigue
            // viéndose en 3D, que es lo que se quería de las dos cosas.
            // El lienzo de MapLibre puede ir un paso detrás de la caja: en
            // el detalle el modal crece al abrirse y `cameraForBounds`
            // encuadraba con el alto VIEJO (medido: zoom 14.4 en un
            // recuadro de 1100×520 que pide 15.3). Se le avisa del tamaño
            // real antes de calcular.
            map.resize();
            const pitchPrevio = map.getPitch();
            if (pitchPrevio > 0) map.setPitch(0);
            map.fitBounds(caja2, {
                padding: encuadrePadding, duration: 0, maxZoom: encuadreZoomMax,
            });
            if (pitchPrevio > 0) map.setPitch(pitchPrevio);

            if (acotarAlEncuadre) {
                // El rango se calcula DESDE el encuadre, no con números
                // fijos: una parcela de 137 m² y una de 10 ha necesitan
                // topes distintos. `duration: 0` deja la cámara ya en su
                // sitio, así que `getZoom()` da el que esta parcela pide.
                const z = map.getZoom();
                if (Number.isFinite(z)) {
                    // Menos margen hacia afuera que hacia adentro: alejarse
                    // pierde la parcela entre las vecinas, acercarse solo la
                    // agranda. Misma asimetría que en PintorMecates, que se
                    // ajustó con capturas hasta dar con ella.
                    map.setMinZoom(Math.max(3, z - 1.5));
                    map.setMaxZoom(Math.min(22, z + 4));
                }
                // Y un cinturón de paseo alrededor del trazo: se puede mirar
                // el borde y lo que hay al lado, no irse a otro municipio.
                const margenLng = (caja2[1][0] - caja2[0][0]) || 0.001;
                const margenLat = (caja2[1][1] - caja2[0][1]) || 0.001;
                map.setMaxBounds([
                    [caja2[0][0] - margenLng * 2, caja2[0][1] - margenLat * 2],
                    [caja2[1][0] + margenLng * 2, caja2[1][1] + margenLat * 2],
                ]);
            }
            encuadradoRef.current = firma;
            // Y se avisa. La fábrica de miniaturas lo necesita: sin saber que
            // la cámara YA está sobre la parcela, capturaba la vista de
            // arranque —el mapa entero desde lejos— porque el resto de
            // señales que esperaba ('idle', vegetación) se cumplen igual
            // antes de encuadrar.
            onEncuadrado?.();
        };
        // Con el estilo montado, no antes: `fitBounds` mueve la cámara y
        // eso emite 'moveend'/'zoomend', que es de donde salían las
        // llamadas prematuras a `pintar`.
        cuandoEstiloUsable(map, encuadrar);
        // ── Reencuadrar si el recuadro cambia de tamaño ───────────────
        //
        // En el detalle el mapa vive en un modal que ENTRA animándose: el
        // primer encuadre se hacía con el recuadro todavía chico y, al
        // crecer a su tamaño final, la firma ya coincidía y no se volvía a
        // encuadrar. Una parcela de 450 m quedaba como un sello en medio
        // del monte. Mientras la persona no haya movido el mapa, cada
        // cambio de tamaño vuelve a encuadrar; en cuanto lo mueve, se
        // respeta su cámara.
        let movioLaPersona = false;
        const alMover = (e) => { if (e?.originalEvent) movioLaPersona = true; };
        map.on('movestart', alMover);
        const caja = map.getContainer();
        let ancho = caja?.clientWidth ?? 0;
        let alto = caja?.clientHeight ?? 0;
        // Solo mientras quede algo que encuadrar: `cuandoEstiloUsable`
        // engancha un listener de 'styledata' cuando el estilo aún no está
        // montado, y llamarlo en cada resize los iría acumulando.
        const ro = caja ? new ResizeObserver(() => {
            const cambio = caja.clientWidth !== ancho || caja.clientHeight !== alto;
            ancho = caja.clientWidth;
            alto = caja.clientHeight;
            if (cambio && !movioLaPersona && encuadradoRef.current === firma) {
                encuadradoRef.current = null;
            }
            if (encuadradoRef.current !== firma) cuandoEstiloUsable(map, encuadrar);
        }) : null;
        if (caja && ro) ro.observe(caja);

        // ── Y un reintento por reloj, además del observador ─────────────
        //
        // El ResizeObserver cubre "la caja cambió de tamaño". No cubre que el
        // estilo tarde, ni que el contenedor entre al DOM sin cambiar de
        // medidas, ni cualquier otra razón por la que el encuadre no llegue
        // a correr. Y en la fábrica de miniaturas eso ocurre: su mapa NUNCA
        // aparecía en el registro de encuadres, mientras el del detalle sí.
        //
        // Diez intentos cada 300 ms: tres segundos de cola, que es de sobra
        // para lo que tarda un estilo en montarse, y se corta en cuanto el
        // encuadre se hace. Es tosco y es fiable, que es lo que hace falta
        // después de cinco arreglos que no llegaron a ejecutarse.
        let vueltas = 0;
        const insistir = setInterval(() => {
            if (encuadradoRef.current === firma || vueltas >= 10) {
                clearInterval(insistir);
                return;
            }
            vueltas += 1;
            cuandoEstiloUsable(map, encuadrar);
        }, 300);

        return () => {
            ro?.disconnect();
            clearInterval(insistir);
            if (mapaVivo(map)) map.off('movestart', alMover);
        };
    }, [encuadrarA, encuadrePadding, encuadreZoomMax, encuadreMargen,
        encuadreClave, acotarAlEncuadre, onEncuadrado]);

    // ── Los árboles se apartan de lo que se está marcando ───────────────────
    //
    // Al repartir cultivos, la vegetación se interpone: el relleno de cada
    // mecate queda por debajo de las copas y no se ve, por muy claro que sea el
    // color. Reportado: "los árboles entorpecen al momento de dimensionar".
    //
    // No se apagan —dejaría un agujero pelado justo donde hay que entender el
    // terreno— ni se hacen translúcidos, porque el problema es que ESTORBAN en
    // el espacio, no que sean opacos. Se APLASTAN, como el césped de un
    // videojuego cuando algo se posa encima: la vegetación sigue ahí, apartada.
    //
    // Solo con el trazo CERRADO: mientras se colocan los vértices no hay
    // parcela todavía, y aplastar por adelantado sería adivinar.
    //
    // Y en TODA vista de una parcela cerrada, no solo mientras se dibuja.
    // Esto llevaba `&& enDibujo`, y era la causa de que el riego no se
    // viera: en el detalle y en la miniatura los árboles seguían de pie
    // encima de la parcela y se tragaban los aspersores, las mangueras y el
    // equipo entero. El mismo estorbo que ya se había resuelto para el
    // pintor, en las dos pantallas donde no se había aplicado.
    //
    // Además es lo cierto: una parcela de milpa está desmontada. Poner
    // selva encima de la superficie sembrada era el dibujo equivocado, no
    // solo uno incómodo.
    // `useLayoutEffect`, como el del contorno (capa del trazo): al mover el
    // trazo los dos reciben el polígono antes del mismo cuadro. Con
    // `useEffect` el aplastado corría tras pintar y llegaba un cuadro tarde
    // (medido en la Fase 8 del arnés: el anillo iba 3 m atrás, un paso).
    // Es barato: la capa solo guarda el polígono; lo aplica el shader.
    useLayoutEffect(() => {
        const cerrado = dibujoCerrado && Array.isArray(dibujo) && dibujo.length >= 3;

        // ── Solo cuando hay ALGO DEBAJO que mirar ──────────────────────────
        //
        // Se aplastaba en toda parcela cerrada, y eso dejaba peladas las
        // vistas donde la parcela llena el recuadro: en la miniatura de una
        // tarjeta casi todo lo que se ve ES la parcela, así que salía un
        // claro liso en medio del monte. Se reportó como "los árboles en
        // ocasiones no se renderizan, como en la vista previa de la parcela".
        //
        // Los árboles estorban cuando tapan algo: el reparto de mecates que
        // se está pintando, o el trazado de riego con su equipo. Sin nada de
        // eso, la parcela es un terreno más y su vegetación es parte de lo
        // que hay que ver — quien mira la miniatura está reconociendo SU
        // pedazo de monte, y el monte tiene árboles.
        //
        // La MINIATURA sigue la MISMA regla que el detalle. Hubo un tiempo en
        // que no despejaba nunca ("es un retrato del terreno"), y el resultado
        // fue el reportado con captura: en la tarjeta de una parcela con riego,
        // los árboles de pie encima de la malla y del goteo, justo lo que la
        // miniatura tiene que dejar ver. La animación de aplastado ya no
        // compite con la captura: `creciendoOMuriendo()` la espera.
        //
        // `celdasPintadas` y `rejilla` son ARRAYS (mecatesPintados,
        // segmentosRejilla). Aquí se miraba `celdasPintadas?.features?.length`,
        // que en un array es siempre `undefined`: con mecates pintados y sin
        // riego calculado los árboles no se aplastaban nunca, y con la malla
        // sola tampoco (reportado: "cuando pongo malla no detecta bien para
        // aplanar los árboles"). La malla también es algo que mirar debajo.
        const hayQueDespejar = Boolean(
            enDibujo || trazadoRiego || celdasPintadas?.length || rejilla?.length,
        );
        const anillo = cerrado && hayQueDespejar ? dibujo : null;
        anilloAplastarRef.current = anillo;
        // ── Y el claro del EQUIPO ───────────────────────────────────────
        //
        // El anillo de arriba es el contorno de la PARCELA. El equipo
        // (bomba, controlador, filas de paneles) se planta en el hueco de
        // al lado del pozo, que normalmente está FUERA de ese contorno —es
        // justo la gracia de buscarle un sitio despejado— así que ahí el
        // aplastado no llegaba y el monte se quedaba de pie encima de los
        // paneles. Reportado con captura: "el área donde están los paneles
        // no deforma en shader los árboles como lo hace la geometría del
        // cultivo, básicamente el bosque se lo traga".
        //
        // El backend ya manda el recinto dibujado (`tipo: 'zona_equipo'`,
        // ver calculos/trazado.py::sprites_equipo), que es el MISMO
        // polígono que se pinta en terracota: se despeja exactamente lo que
        // se ve reservado, no un área inventada aquí.
        // El recinto del equipo lo manda el backend (`tipo: 'zona_equipo'`,
        // calculos/trazado.py::sprites_equipo) y es el MISMO polígono que se
        // pinta en terracota más abajo, así que se despeja exactamente lo
        // que se ve reservado. La aritmética (caja → disco, con margen y
        // suelo de radio) vive en utils/claroEquipo.js, con prueba de mesa.
        const claro = trazadoRiego ? claroDelEquipo(trazadoRiego.equipo) : null;
        claroEquipoRef.current = claro;
        capaArbolesRef.current?.aplastarDentroDe?.(anillo, claro);
    }, [dibujo, dibujoCerrado, enDibujo, trazadoRiego, celdasPintadas, rejilla]);

    // ── Remedir SIEMPRE que el contenedor cambie de tamaño ──────────────────
    //
    // Lo de abajo cubre un caso concreto (volver al mapa desde otra pantalla) a
    // base de reintentos escalonados. Esto cubre TODOS, y sin adivinar cuándo.
    //
    // El que faltaba era girar el aparato. MapLibre trae `trackResize` y escucha
    // el `resize` de la ventana, pero en iOS ese evento llega ANTES de que el
    // layout termine de acomodarse: mide un tamaño intermedio, se queda con él y
    // ya no vuelve a mirar. El lienzo queda más corto que su caja y aparece una
    // franja muerta abajo — reportado como "hay una zona muerta en blanco, no
    // ocupa todo el espacio".
    //
    // Un ResizeObserver no depende de la puntería: se dispara cuando la CAJA ha
    // cambiado de verdad, que es justo la condición que hay que atender. Es el
    // mismo remedio que ya lleva el mini-mapa del pincel (PintorMecates.jsx), y
    // por eso ahí este fallo no se daba.
    useEffect(() => {
        const caja = containerRef.current;
        if (!caja) return undefined;
        const ro = new ResizeObserver(() => reajustarMapa(mapRef.current));
        ro.observe(caja);
        return () => ro.disconnect();
    }, []);

    useEffect(() => {
        if (!mapRef.current) return undefined;
        const rafId1 = requestAnimationFrame(() => {
            reajustarMapa(mapRef.current);
            requestAnimationFrame(() => reajustarMapa(mapRef.current));
        });
        const t1 = setTimeout(() => reajustarMapa(mapRef.current), 120);
        const t2 = setTimeout(() => reajustarMapa(mapRef.current), 350);
        return () => {
            cancelAnimationFrame(rafId1);
            clearTimeout(t1);
            clearTimeout(t2);
        };
    }, [portalDestino]);

    // ── Y el filtro aplicado a lo que ya está pintado ─────────────────────
    //
    // Por visibilidad y no quitando capas: apagar y encender es inmediato y
    // no rehace fuentes. Los mecates por cultivo van aparte, filtrando los
    // datos (`celdasFiltradas`), porque comparten capa todos los cultivos.
    //
    // Va DESPUÉS de todos los efectos que crean capas y marcadores (corren
    // en orden de declaración), para filtrar lo que acaban de poner. Y se
    // reaplica en cada `styledata`: las capas del riego y del trazado se
    // crean perezosas (y otra vez tras perder el contexto WebGL), y una capa
    // recién creada nace visible.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return undefined;
        const ocu = ocultosEfectivos ?? {};
        // Los cultivos apagados, sacados de las filas (que guardan el id tal
        // cual venga) y no de la clave, que es texto.
        const cultivosFuera = gruposFiltro
            .filter((g) => 'cultivoId' in g && ocu[g.clave])
            .map((g) => g.cultivoId);
        const nombresFuera = new Set(cultivosFuera.map(nombreDeCultivo).filter(Boolean));
        const aplicar = () => {
            if (!mapaVivo(map)) return;
            for (const [grupo, ids] of Object.entries(CAPAS_DE_GRUPO)) {
                const vis = ocu[grupo] ? 'none' : 'visible';
                for (const id of ids) {
                    if (map.getLayer(id) && (map.getLayoutProperty(id, 'visibility') ?? 'visible') !== vis) {
                        map.setLayoutProperty(id, 'visibility', vis);
                    }
                }
            }
            capaRiegoRef.current?.setVisibles?.(visiblesRiego3D(ocu));
            capaTrazadoRef.current?.setVisibles?.(visiblesTrazado3D(ocu));
            if (map.getLayer('etiquetas-celdas-icono')) {
                map.setFilter('etiquetas-celdas-icono', cultivosFuera.length
                    ? ['!', ['in', ['coalesce', ['get', 'cultivoId'], -1], ['literal', cultivosFuera.map((id) => id ?? -1)]]]
                    : null);
            }
            // Los rótulos de medida y de esquina del lindero son marcadores
            // HTML que se rehacen al mover la cámara: se esconden por CSS
            // (MapView.css, `.mapa-sin-linderos`) y no uno a uno, o volverían
            // a salir con el siguiente movimiento.
            map.getContainer().classList.toggle('mapa-sin-linderos', Boolean(ocu.linderos));
            // Las insignias con nombre son marcadores HTML: se esconden por
            // su nombre, que es lo que el backend manda (`etiqueta`).
            for (const m of insigniasCultivoRef.current) {
                const nombre = m.getElement().lastChild?.textContent;
                m.getElement().style.display = nombresFuera.has(nombre) ? 'none' : '';
            }
            // La capa 3D del riego no pasa por el estilo: hay que pedirle
            // el cuadro. Sin esto el cambio se veía al mover la cámara.
            map.triggerRepaint();
        };
        cuandoEstiloUsable(map, aplicar);
        // Solo las capas (no el repintado) en cada `styledata`: el repintado
        // de `aplicar` dispararía otro cuadro por cada evento del estilo.
        const reaplicar = () => {
            if (!mapaVivo(map)) return;
            for (const [grupo, ids] of Object.entries(CAPAS_DE_GRUPO)) {
                if (!ocu[grupo]) continue;
                for (const id of ids) {
                    if (map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none') {
                        map.setLayoutProperty(id, 'visibility', 'none');
                    }
                }
            }
            capaRiegoRef.current?.setVisibles?.(visiblesRiego3D(ocu));
            capaTrazadoRef.current?.setVisibles?.(visiblesTrazado3D(ocu));
        };
        map.on('styledata', reaplicar);
        filtroCtrlRef.current?.marcar(Object.keys(ocu).length > 0);
        return () => map.off('styledata', reaplicar);
        // Además del filtro, todo lo que hace nacer capas nuevas que filtrar.
    }, [ocultosEfectivos, gruposFiltro, trazadoRiego, celdasFiltradas, etiquetasCeldas, rejilla, dibujo, terrain, contornosParcelas, mapaMontado, hayFiltro]);

    // El overlay de pantalla (LluviaOverlay.jsx, tsParticles) es un hijo
    // ABSOLUTO dentro del mismo recuadro que el mapa — por eso `style` (que
    // trae `position: absolute` de todos los consumidores actuales, ver el
    // comentario del prop `precipitacionMm`) se mueve al contenedor de
    // afuera, y el lienzo del mapa pasa a llenarlo con `inset: 0` en vez de
    // heredar `style` directo.
    //
    // El lienzo (`containerRef`) se renderiza vía `createPortal` hacia
    // `anclaRef.current` — SIEMPRE el mismo nodo, nunca `portalDestino`
    // directo. Mover el lienzo entre la página normal y el recuadro del
    // pintor es cosa del efecto de arriba (DOM puro), no de este `createPortal`
    // — ver el comentario grande junto a `anclaRef` para por qué darle un
    // destino CAMBIANTE a `createPortal` (lo que había antes) rompía esto
    // igual que alternar portal/no-portal.
    const lienzo = <div ref={containerRef} style={ESTILO_LIENZO} />;

    // Va DENTRO del portal, junto al lienzo: cuando el mapa está prestado al
    // pintor, el aviso tiene que viajar con él o saldría sobre un recuadro
    // vacío en la otra punta de la pantalla.
    const avisoLienzo = estadoLienzo === 'bien' ? null : (
        <div
            className={`mapa-lienzo-perdido mapa-lienzo-perdido--${estadoLienzo}`}
            role="status"
        >
            {estadoLienzo === 'recuperando' ? (
                <>
                    <LatticeLoader label="Cargando" />
                    <p>Recuperando el mapa…</p>
                </>
            ) : (
                <>
                    <IonIcon icon={alertCircleOutline} aria-hidden="true" />
                    <p>
                        {MOTIVO_LIENZO_PERDIDO} Suele pasar cuando hay varios
                        mapas abiertos a la vez o la tarjeta de video se
                        reinicia. Los datos de tus parcelas están intactos.
                    </p>
                    <Boton variante="secundario" tam="sm" icono={refreshOutline} onClick={() => (onReintentar
                            ? onReintentar()
                            : window.location.reload())}>
                        
                        Volver a cargar el mapa
                    </Boton>
                </>
            )}
        </div>
    );

    // ── Sin WebGL: se dice, no se rompe ────────────────────────────────────
    //
    // Antes esto tumbaba la pantalla entera y en bucle. Un mapa que no se
    // puede dibujar es una función menos, no una aplicación rota: las
    // parcelas se siguen viendo, con sus datos y su propuesta, y aquí se
    // explica qué pasa y cómo arreglarlo.
    if (sinWebgl) {
        return (
            <div ref={outerRef} style={style}>
                <div className="mapa-sin-webgl">
                    <IonIcon icon={alertCircleOutline} aria-hidden="true" />
                    <p>{MOTIVO_SIN_MAPA}</p>
                </div>
            </div>
        );
    }

    return (
        <div ref={outerRef} style={style}>
            {createPortal(<>{lienzo}{avisoLienzo}</>, anclaRef.current)}
            {variasBanderas && createPortal(
                <button type="button" title="Quitar las banderitas" aria-label={`Quitar las ${banderas.length} banderitas`} onClick={quitarBanderas}>
                    <IonIcon icon={trashOutline} aria-hidden="true" />
                    <span className="banderas-ctrl__n mono" aria-hidden="true">{banderas.length}</span>
                </button>,
                ranuraQuitarBanderas,
            )}
            {createPortal(
                <>
                    <ValorCapaCursor ref={valorCursorRef} />
                    {banderas.map((b, i) => (
                        <ValorCapaCursor
                            key={b.id}
                            fija
                            numero={i + 1}
                            inicio={b.inicio}
                            elegida={Boolean(puntoActual) && b.lngLat.lng === puntoActual[0] && b.lngLat.lat === puntoActual[1]}
                            onElegir={onElegirPunto ? () => onElegirPunto(b.lngLat) : undefined}
                            ref={(api) => { const viva = banderasVivas.current.get(b.id); if (viva) viva.api = api; }}
                            onCerrar={() => { banderasVivas.current.delete(b.id); setBanderas((bs) => bs.filter((x) => x.id !== b.id)); }}
                            onIr={() => { const viva = banderasVivas.current.get(b.id); if (viva) mapRef.current?.easeTo({ center: viva.lngLat, duration: 700 }); }}
                        />
                    ))}
                </>,
                ranuraValorCursor,
            )}
            {hayFiltro && (
                <FiltroCapasMenu
                    evento={eventoFiltro}
                    grupos={gruposFiltro}
                    ocultos={ocultos}
                    onCambiar={setOcultos}
                    onCerrar={() => setEventoFiltro(null)}
                />
            )}
            {/* Descartada — LLUVIA_HABILITADA en utils/lluviaEstilo.js. Con la
                bandera explícita aquí, ni siquiera queda la duda de si
                `lluviaActiva` pudiera colarse en `true` por algún resquicio
                (p. ej. localStorage con un valor viejo de antes de apagarla):
                este componente NUNCA se monta mientras esté descartada. */}
            {LLUVIA_HABILITADA && lluviaActiva && lluviaModo !== '3d' && (
                <LluviaOverlay intensidad={precipitacionMm != null ? Math.min(1, Math.max(0.15, precipitacionMm / 200)) : 0.6} />
            )}
        </div>
    );
};

export default MapView;
