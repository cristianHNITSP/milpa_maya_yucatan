import { suavizarMapa } from './suavizadoMapa'
import * as maplibregl from 'maplibre-gl'
import { colorDe } from './colorDe'
import { obtenerPreferencias } from '@/lib/preferencias'
import 'maplibre-gl/dist/maplibre-gl.css'
// v6 es solo ESM y con bundler el worker se declara una vez (docs: maplibre.org/maplibre-gl-js/docs/#installation, pestaña Vite)
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { Protocol } from 'pmtiles'
import { registrarSueloTextura } from './sueloTextura'
import { conGuardado, teselaHttp } from './guardado'
import { GAMA } from './gama'
import { movimientoDeCamara } from './movimiento'
import { gobernarResolucion } from './gobernador'
import { holgura, huboPerdidas } from './recursos'
import { marcarNacimiento } from './transicion'

/**
 * El mapa con presupuesto. Todo lo que cuesta batería está medido contra la gama del aparato:
 *  - Píxeles: densidad topada (un iPhone pinta a 3× por defecto; aquí 1.25–2×) y, si al
 *    moverse los cuadros tardan, se baja sola de a 0.25 (resolución dinámica).
 *  - Cuadros: tope al moverse (30 por segundo en gama baja) y CERO en reposo (MapLibre solo
 *    pinta cuando algo cambia; aquí no hay nada que lo despierte solo).
 *  - Memoria: teselas en caché y niveles de zoom guardados según la gama; sin copias del mundo.
 *  - Hilos: los de MapLibre fijados una vez (1 en gama baja).
 *  - 3D: el relieve solo existe con la cámara inclinada; a 0° es un mapa plano y barato.
 */
let preparado = false
function preparar() {
  if (preparado) return
  preparado = true
  maplibregl.setWorkerUrl(workerUrl)
  maplibregl.setWorkerCount(GAMA.workers)
  maplibregl.setMaxParallelImageRequests(GAMA.peticiones)
  // Los .pmtiles propios (calles, agua, límites…) se leen por rangos del mismo archivo: sin servidor de teselas.
  // Lo que se ve se guarda en el aparato (guardado.js, IndexedDB): la próxima vez, al instante.
  maplibregl.addProtocol('pmtiles', conGuardado(new Protocol({ metadata: true }).tile))
  maplibregl.addProtocol('guardado', teselaHttp)
  registrarSueloTextura() // el tipo de suelo, pintado como rayas y puntos (sueloTextura.js)
}

/**
 * MapLibre 6 quitó `map.transform` (v5-to-v6-migration-guide.md, «map.transform was removed»). Medio mapa (bruma, cielo, árboles, riego,
 * cámara al ras) lee de él la cámara del cuadro: se le da aquí, una sola vez, con lo que sí existe: la cámara proyectada de
 * ESE cuadro (interna, solo lectura) más las dos cuentas que v5 traía como métodos. Mismos nombres y unidades que v5
 * (ángulos en grados, `fovInRadians`, `worldSize`, `modelViewProjectionMatrix`, `cameraToCenterDistance`…).
 */
function camaraComoTransform(map) {
  let pc = null, tr = null
  Object.defineProperty(map, 'transform', {
    configurable: true,
    get() {
      const c = map._camera?.projectedCamera
      if (c === pc) return tr
      pc = c
      tr = Object.create(c, {
        getCameraAltitude: { value: () => Math.cos(c.pitchInRadians) * c.cameraToCenterDistance / c.pixelsPerMeter + c.elevation },
        getCameraLngLat: { value: () => {
          // El ojo está detrás del centro, a la distancia horizontal sen(inclinación)·(ojo al centro), contraria al rumbo.
          const m = maplibregl.MercatorCoordinate.fromLngLat(c.center), d = Math.sin(c.pitchInRadians) * c.cameraToCenterDistance / c.pixelsPerMeter * m.meterInMercatorCoordinateUnits()
          return new maplibregl.MercatorCoordinate(m.x - Math.sin(c.bearingInRadians) * d, m.y + Math.cos(c.bearingInRadians) * d, 0).toLngLat()
        } },
      })
      return tr
    },
  })
  Object.defineProperty(map, '_moving', { configurable: true, get: () => map.isMoving() }) // v5 lo tenía como campo (gobernador.js)
}

const INCLINADO = 6 // grados: a partir de aquí se enciende el relieve 3D

export function crearMapa(contenedor, estilo, { centro, zoom, rumbo = 0, inclinacion = 0 } = {}) {
  soltarReservado() // nunca dos mapas vivos: el que esperaba oculto muere antes de que nazca otro
  preparar()
  const map = new maplibregl.Map({
    container: contenedor,
    style: estilo,
    center: centro ?? [-89.0, 20.85],
    zoom: zoom ?? 7.6,
    bearing: rumbo,
    pitch: inclinacion,
    // Los límites del mapa viejo (pages/MapPage.jsx: minZoom 7, YUCATAN_BOUNDS, maxZoom por defecto
    // de MapLibre), que eran los buenos: más lejos de z7 el mar y el agua no tienen teselas (empiezan
    // en z6 y el encuadre los dejaba asomar a medias) y el mapa se veía incompleto.
    minZoom: 6.8,
    // Con margen a los lados y arriba-abajo: con la caja justa del estado, en una pantalla ancha
    // MapLibre no dejaba alejarse lo suficiente y el sur de Yucatán quedaba cortado.
    // Sin pasar de donde hay datos (dosel y uso de suelo: −91.4…−86.5, 18.7…22.6): más allá
    // se veía el corte recto del archivo. El estado entero cabe incluso en pantallas anchas.
    maxBounds: [[-91.35, 18.8], [-86.55, 22.5]],
    maxZoom: 22,
    maxPitch: 72,
    pixelRatio: GAMA.dpr,
    // Un clic se pierde si el puntero se movió ≥ esta distancia entre presionar y soltar (MapLibre: 3 px).
    // Con 3, al marcar esquinas a buen ritmo se perdían puntos (reportado); el arrastre empieza igual.
    clickTolerance: GAMA.tactil ? 10 : 6,
    fadeDuration: 0, // los fundidos piden cuadros extra durante 300 ms por cada tesela
    maxTileCacheSize: GAMA.cache,
    maxTileCacheZoomLevels: GAMA.niveles,
    refreshExpiredTiles: false,
    zoomLevelsToOverscale: undefined, // v6 lo sube a 4 y cambia rótulos y queryRenderedFeatures; aquí queda como en v5
    renderWorldCopies: false,
    crossSourceCollisions: false,
    attributionControl: false, // los créditos van en la leyenda (no se encima con nada)
    canvasContextAttributes: { antialias: false, powerPreference: 'low-power' },
  })
  camaraComoTransform(map)
  marcarNacimiento(map) // botones de trazar en espera hasta que pinte (mapa/transicion.js)
  movimientoDeCamara(map) // resolución y desenfoque de movimiento (mapa/movimiento.js)
  if (!GAMA.tactil) suavizarMapa(map) // FXAA del mapa entero en la computadora (va a densidad 1)
  gobernarResolucion(map, () => fpsTope(map)) // resolución según cómo va el aparato (gobernador.js); va DENTRO del tope
  toparCuadros(map) // 60 o 120 cuadros por segundo al moverse (Preferencias → Mapa)
  demSinResubir(map)
  relieveAlInclinar(map)
  return map
}

/**
 * MapLibre 5.24, capa `color-relief` (el dosel de la vegetación, el uso de suelo): en CADA cuadro
 * vuelve a subir a la GPU los píxeles de altura de cada tesela visible (`demTexture.update(
 * dem.getPixels())` dentro del dibujo), aunque la tesela no haya cambiado. Medido paneando Calles a
 * z16.5: `texSubImage2D` era el 28-33 % de la CPU de cada cuadro (~1 MB por tesela por cuadro).
 * La sombra del relieve no lo hace (prepara su textura una vez). Aquí: una tesela de altura solo se
 * sube si sus datos cambiaron (rellenar su borde con la vecina, `backfillBorder`, cuenta como
 * cambio). Las demás texturas (iconos, letras, satélite) no se tocan: solo las marcadas como DEM.
 * Se engancha a las clases de la primera tesela de altura que aparezca (no se exportan).
 */
function demSinResubir(map) {
  const buscar = () => {
    for (const tm of Object.values(map.style?.tileManagers ?? {})) {
      for (const t of Object.values(tm._inViewTiles?._tiles ?? tm._tiles ?? {})) {
        if (t.dem && t.demTexture) { parcharDem(t.dem.constructor, t.demTexture.constructor); map.off('render', buscar); return }
      }
    }
  }
  map.on('render', buscar)
}
function parcharDem(DEM, Textura) {
  if (DEM.prototype.__sinResubir) return
  DEM.prototype.__sinResubir = true
  const pixeles = DEM.prototype.getPixels, rellenar = DEM.prototype.backfillBorder, subir = Textura.prototype.update
  // Siempre la MISMA imagen mientras los datos no cambien (antes, una nueva en cada llamada).
  DEM.prototype.getPixels = function () { return (this.__img ??= Object.assign(pixeles.call(this), { __dem: true })) }
  DEM.prototype.backfillBorder = function (...a) { this.__img = null; return rellenar.apply(this, a) }
  Textura.prototype.update = function (img, opciones, posicion) {
    if (img?.__dem && !posicion && this.__img === img) return // ya está en la GPU tal cual
    subir.call(this, img, opciones, posicion)
    this.__img = img?.__dem && !posicion ? img : null
  }
}

/**
 * Inclinado: el cielo y la bruma nativos de MapLibre (una pasada en la GPU), en todas las bases.
 * El relieve 3D (`setTerrain`) solo donde se pide con `permitirRelieve`: la base Relieve siempre y, en Satélite y
 * Calles, solo en gama con GPU (`GAMA.relieve`): medido en «Calles» inclinada en un iPhone X, se llevaba ~26 de los
 * 30 ms de cada cuadro (dibuja todo a una textura por tesela de terreno).
 */
function relieveAlInclinar(map) {
  let terreno = false, conCielo = false
  const revisar = () => {
    const inclinado = map.getPitch() > INCLINADO
    const quiere = inclinado && map.__conRelieve === true && !map.__relieveSoltado
    if (quiere !== terreno && map.getSource('dem-3d')) {
      terreno = quiere
      map.setTerrain(quiere ? { source: 'dem-3d', exaggeration: 1 } : null) // altura real, sin exagerar
    }
    // Con el cielo propio (nubes y lluvia, cieloCapa.js) el de MapLibre sobra: lo taparía.
    const quiereCielo = inclinado && !map.__cieloPropio
    if (quiereCielo !== conCielo) {
      conCielo = quiereCielo
      map.setSky(quiereCielo ? cieloDelTema() : {})
    }
  }
  map.__revisarRelieve = revisar
  // Otro tema: el cielo se vuelve a pintar con sus colores (de noche, oscuro).
  map.__recolorearCielo = () => { map.__brumaSucia = true; if (conCielo) map.setSky(cieloDelTema()) }
  map.on('pitchend', revisar)
  map.on('styledata', () => { terreno = Boolean(map.getTerrain()); revisar() })
}

/**
 * El color de la bruma del horizonte (mapa/bruma.js), UNO por tema: es el color del cielo en la línea del horizonte
 * (cieloCapa.js y el `sky` de MapLibre lo usan como `horizon-color` y `fog-color`), y el del suelo y lo 3D lejanos.
 * Mismo color por arriba y por abajo de la línea: no hay costura donde el suelo se acaba y empieza el cielo.
 */
export const BRUMA_CSS = 'color-mix(in srgb, var(--agua) 12%, var(--card))'
/** [r, g, b] 0..255 de la bruma: la niebla del cielo de MapLibre si es ese (tema industrial) o la del cielo propio. */
export function colorBruma(map) {
  const fog = map?.getSky?.()?.['fog-color']
  const css = !map?.__cieloPropio && typeof fog === 'string' ? fog : BRUMA_CSS
  return colorDe(css).match(/\d+/g).slice(0, 3).map(Number)
}

/** Los colores del cielo, del tema actual: de día claro; de noche, sobre el fondo oscuro. */
function cieloDelTema() {
  const bruma = colorDe(BRUMA_CSS)
  return {
    'sky-color': colorDe('color-mix(in srgb, var(--agua) 55%, var(--card))'),
    'horizon-color': bruma, 'fog-color': bruma,
    // La niebla nativa solo pinta sobre el relieve 3D: la de todo el mapa (suelo y three) es la de bruma.js,
    // así que la del suelo con relieve se apaga (`fog-ground-blend` 1 = ninguna) para no sumarse.
    'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.55, 'fog-ground-blend': 1,
    'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 12, 0],
  }
}

/** El relieve 3D al inclinar, sí o no: lo decide el interruptor «Relieve en 3D» (grupo `relieve3d`), en las tres bases. */
export function permitirRelieve(map, base, sin3d = true, grupos = null) {
  // `sin3d`: con riego y cultivos 3D de una parcela a la vista el relieve se quita (esas capas se pintan a nivel del
  // mar y el relieve las hundiría); en la base Relieve no, como antes. Sin `grupos` (llamadas viejas): lo de antes.
  const quiere = GAMA.relieve && Boolean(grupos?.includes('relieve3d')) // nunca solo; en gama baja, nunca
  map.__conRelieve = quiere && (base === 'relieve' || sin3d)
  // Con el 3D la inclinación máxima baja de 72 a 60: medido (render por software, cámara fija en la Sierrita de
  // Ticul), 60 dibuja 8 teselas de terreno en vez de 11 (14-15 en vez de 19-20 a la vista). 50 no baja más, y las
  // teselas de 512 no bajaron nada (descartado). Lo que se pierde es horizonte bajo la bruma.
  if (map.getMaxPitch() !== (map.__conRelieve ? 60 : 72)) map.setMaxPitch(map.__conRelieve ? 60 : 72)
  map.__relieveOpcional = base !== 'relieve' // en Satélite y Calles el gobernador puede quitarlo si el aparato no llega
  map.__revisarRelieve?.()
}

export { colorDe, maplibregl }

/**
 * Tope de cuadros al moverse (pedido: «de 60 a 120»). MapLibre pinta en CADA refresco de la pantalla
 * mientras la cámara se mueve: en una de 144 o 240 Hz eso es CPU de sobra (medido en la app anterior:
 * −71 % de CPU al panear con tope, utils/topeCuadros.js). Se salta el cuadro si el anterior fue hace
 * menos de lo que pide el tope, y se pide el siguiente; en reposo no cambia nada (0 cuadros). El tope se
 * lee en cada cuadro: cambiarlo en Preferencias aplica al instante.
 */
// `__fpsTope`: lo fija el panel de rendimiento (?rendimiento); Infinity = sin tope.
export const fpsTope = (map) => map.__fpsTope ?? (obtenerPreferencias().mapaFps === 60 ? 60 : 120)

export function toparCuadros(map) {
  const original = map?._render
  if (typeof original !== 'function') return
  let ultimo = -Infinity
  map._render = function conTope(ts) {
    const fps = fpsTope(this)
    // 0.8: margen al vaivén del refresco (si no, a 60 Hz justos se saltaría uno de cada dos).
    if (this.__pausado) return this // oculto en reserva: 0 cuadros (ver reservarMapa); sin pedir otro, el bucle se corta
    if (ts > 0 && ts - ultimo < (1000 / fps) * 0.8) { this.triggerRepaint(); return this }
    if (ts > 0) ultimo = ts
    return original.call(this, ts)
  }
}

// ── Reserva del mapa oculto ──────────────────────────────────────────────────
// Las pantallas visitadas quedan montadas y ocultas (<Activity> en App.jsx) y al ocultarse se corre la limpieza del
// mapa. Destruirlo y recrearlo en cada ida y vuelta gastaba un contexto WebGL nuevo cada vez (en WebKit, a las 3
// vueltas, «demasiados contextos activos»); no destruirlo nunca deja la memoria tomada (en un iPhone viejo se perdía el
// lienzo). Término medio: el mapa oculto queda EN PAUSA (0 cuadros) y si vuelves a tiempo es el mismo, sin contexto
// nuevo ni teselas que volver a bajar. Cuánto espera lo decide la HOLGURA medida del equipo (recursos.js), no su
// modelo (regla del usuario): de 15 s en el peor caso o sin información a 60 s si demostró que aguanta. En segundo
// plano, un tercio. Si el navegador ya le quitó un lienzo, no espera. Y nunca hay dos mapas vivos.
export const RESERVA_MIN_MS = 15_000
export const RESERVA_MAX_MS = 60_000
/** Cuánto espera vivo el mapa oculto, ahora. Pura salvo por la holgura. */
export const esperaReserva = (enFondo = false) => (huboPerdidas() ? 0 : (RESERVA_MIN_MS + (RESERVA_MAX_MS - RESERVA_MIN_MS) * holgura()) / (enFondo ? 3 : 1))

let reservado = null // { map, destruir, t }
const programar = () => {
  clearTimeout(reservado.t)
  const ms = esperaReserva(typeof document !== 'undefined' && document.hidden)
  reservado.t = setTimeout(soltarReservado, ms)
}
const alCambiarVisibilidad = () => { if (reservado) programar() }

/** Deja `map` en pausa y en reserva; `destruir()` lo suelta de verdad si nadie lo recupera a tiempo. */
export function reservarMapa(map, destruir) {
  soltarReservado()
  if (esperaReserva() <= 0) { destruir(); return } // lienzo perdido hace poco: sin espera
  map.__pausado = true
  reservado = { map, destruir, t: 0 }
  programar()
  document.addEventListener('visibilitychange', alCambiarVisibilidad)
}

/** ¿Seguía en reserva? Entonces vuelve a dibujar (true). Si ya murió o es otro, false. */
export function recuperarMapa(map) {
  if (!map || reservado?.map !== map) return false
  clearTimeout(reservado.t)
  reservado = null
  document.removeEventListener('visibilitychange', alCambiarVisibilidad)
  map.__pausado = false
  map.resize() // oculto (display: none) pudo cambiar el tamaño de la ventana
  map.triggerRepaint()
  return true
}

/** Suelta YA el mapa en reserva, si hay (nace otro, o la app suelta el mapa a propósito). */
export function soltarReservado() {
  const r = reservado
  if (!r) return
  reservado = null
  clearTimeout(r.t)
  document.removeEventListener('visibilitychange', alCambiarVisibilidad)
  r.destruir()
}
