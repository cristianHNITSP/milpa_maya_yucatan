import { GAMA } from './gama'
import { SIN_GRIS } from './fotoEsri'
import frontera from './yucatan-frontera.json'
import { colorDe } from './motor'
import { capasPorClase, expresionAnchoVia, idsPorClase } from './anchoVias'
import { conCercania, lejano } from './cercania'
import { pozosDeParcela } from '@/lib/zonaColor'
import { GIROS_POI, GIRO_POR_CATEGORIA, GRUPOS_CON_ICONO, FAMILIA_DE_GIRO } from './viejo/utils/poiIconos'

// El SOL de todo lo 3D (x este, y arriba, z sur; mapa/estilo3d.js lo usa en árboles, cultivos, equipo,
// tubería y puentes): desde el noroeste, como el sombreado del relieve. Aquí, sin three, para que los
// edificios y muelles (`fill-extrusion` de MapLibre) tengan la misma luz.
export const SOL_XYZ = [-0.45, 0.8, -0.4]
const _l = Math.hypot(...SOL_XYZ)
const LUZ_MAPLIBRE = {
  anchor: 'map',
  position: [1.15, ((Math.atan2(SOL_XYZ[0], -SOL_XYZ[2]) * 180) / Math.PI + 360) % 360, (Math.acos(SOL_XYZ[1] / _l) * 180) / Math.PI],
  color: '#fff0d8',
  intensity: 0.42,
}

/**
 * El estilo base, armado UNA vez. Cambiar de capa (Satélite, Relieve, Clima) solo prende y
 * apaga capas con `visibility`: nunca se rehace el estilo (eso vuelve a bajar y decodificar
 * todo). Fuentes sin llave: Esri (satélite y rótulos), OpenTopoMap y el relieve de AWS
 * Terrain Tiles por el proxy /teselas/relieve (sin CORS directo).
 */
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services'
// La base «Calles»: los .pmtiles propios (OSM y Natural Earth, backend/scripts) por rangos.
// Las vías van partidas por clase (`<id>` y `<id>-principal`, ver anchoVias.js); los puentes, planos
// de lejos y en 3D de cerca (puentesCapa3d.js, capa aparte que no es de estilo).
const CIUDAD = ['mundo-tierra', 'usosuelo', 'orilla', 'c-oceano', 'c-agua', 'c-humedal', 'c-humedal-osm', ...idsPorClase(['c-calles-filo', 'c-calles', 'c-puente-filo', 'c-puente']),
  'c-plazas', 'c-peatonales-filo', 'c-peatonales', 'c-muelles', 'c-sonda-puentes', 'c-calles-nombre', 'c-poi', 'c-historicos', 'c-rotulos']
// Íconos y textos que una copa tiene DELANTE, atenuados (como la app anterior: MapLibre dibuja las
// capas `symbol` sin prueba de profundidad, así que ningún orden los esconde tras un árbol). El cálculo
// lo hace la capa de árboles (`tapados`, oclusionArboles.js) y MapaVivo marca `tapado` por rasgo.
// 0.38: el mismo «rayos X» de lo tapado del riego.
const SI_TAPADO = ['case', ['boolean', ['feature-state', 'tapado'], false], 0.38, 1]

export const CAPAS_BASE = {
  satelite: ['satelite', 'etiquetas'],
  relieve: ['topo', 'sombras'],
  clima: ['satelite', 'etiquetas'], // (de antes: hoy los datos van sobre cualquier base)
  ciudad: CIUDAD,
}
const ROTULOS = ['etiquetas', 'c-calles-nombre', 'c-poi', 'c-historicos', 'c-rotulos']
// La insignia de cada negocio: por su giro y, si no trae, por su categoría (como el mapa viejo).
const ICONO_NEGOCIO = ['match', ['get', 'giro'], ...GIROS_POI.flatMap((g) => [g, `poi-${g}`]),
  ['match', ['get', 'categoria'], ...GRUPOS_CON_ICONO.flatMap((g) => [g, `poi-${GIRO_POR_CATEGORIA[g]}`]), 'poi-servicios']]
/** Los colores de las familias de negocios (los del mapa viejo, --map-poi-*). */
export const paletaNegocios = () => ({
  familias: Object.fromEntries(['comida', 'tienda', 'salud', 'agro', 'auto', 'servicios', 'gobierno', 'educacion', 'transporte'].map((f) => [f, colorDe(`var(--map-poi-${f})`)])),
  borde: colorDe('var(--card)'), sombra: colorDe('var(--map-shade)'),
})
const colorNegocio = () => {
  const f = paletaNegocios().familias
  return ['match', ['get', 'giro'], ...GIROS_POI.flatMap((g) => [g, f[FAMILIA_DE_GIRO[g]]]),
    ['match', ['get', 'categoria'], ...GRUPOS_CON_ICONO.flatMap((g) => [g, f[FAMILIA_DE_GIRO[GIRO_POR_CATEGORIA[g]]]]), f.servicios]]
}
// ── Que nada aparezca de golpe ─────────────────────────────────────────────
// Lo que empieza a cierto zoom (calles, rótulos, negocios, edificios, el riego) entra con una rampa
// de opacidad de su zoom mínimo al de abajo, en vez de saltar: el mapa no se siente cortado ni
// incompleto al acercarse (pedido). [desde, hasta] por id (o prefijo de id, terminado en «*»).
const ENTRA = {
  'c-calles*': [10, 10.8], 'c-puente*': [10, 10.8], 'c-rotulos': [10, 10.7], 'c-historicos': [12, 12.6],
  'c-plazas': [13, 13.6], 'c-peatonales*': [13, 13.6], 'c-muelles': [13, 13.6],
  'c-calles-nombre': [16, 16.5], 'c-poi': [16.5, 17], 'negocios-iconos': [15.5, 16], 'negocios-rotulos': [17, 17.4],
  'edificios-3d': [15, 15.6], 'edificios-lejos': [15, 15.6], 'etiquetas': [10, 10.6],
  'riego-celdas': [15, 15.6], 'riego-rejilla': [15, 15.6], 'riego-zonas*': [15, 15.6], 'riego-cintas': [15, 15.6],
  'riego-aspersores': [15, 15.6], 'riego-tuberia': [15, 15.6], 'riego-cables': [15, 15.6], 'riego-equipo': [16, 16.5],
  'pozos': [12, 12.6],
}
const OPACIDAD_DE = { line: ['line-opacity'], fill: ['fill-opacity'], 'fill-extrusion': ['fill-extrusion-opacity'], symbol: ['text-opacity', 'icon-opacity'], raster: ['raster-opacity'], circle: ['circle-opacity', 'circle-stroke-opacity'] }
function conEntrada(capas) {
  return capas.map((capa) => {
    const regla = ENTRA[capa.id] ?? Object.entries(ENTRA).find(([k]) => k.endsWith('*') && capa.id.startsWith(k.slice(0, -1)))?.[1]
    if (!regla) return capa
    const paint = { ...capa.paint }
    for (const prop of OPACIDAD_DE[capa.type] ?? []) {
      const v = paint[prop] ?? 1
      if (typeof v !== 'number') continue // ya trae su propia rampa: se respeta
      paint[prop] = ['interpolate', ['linear'], ['zoom'], regla[0], 0, regla[1], v]
    }
    return { ...capa, paint }
  })
}
export const USO = { matorral: 'rgb(128, 140, 70)', pastizal: 'rgb(222, 196, 92)', agricola: 'rgb(196, 142, 84)', desnudo: 'rgb(206, 170, 120)' }
// La orilla de los datos (dosel y uso de suelo acaban en un rectángulo: −91.4…−86.5, 18.7…22.6):
// UNA imagen del color del fondo cuya transparencia sube suave (smoothstep) hacia el borde, más una
// cortina opaca afuera. Sin bandas, un solo raster. Se vuelve a pintar al cambiar de tema.
const CAJA_DATOS = [-91.45, 18.65, -86.45, 22.65]
export function orillaUrl(color) {
  // La transparencia sale de la DISTANCIA al estado (frontera de INEGI): cero dentro y en un
  // margen corto, y sube suave (smoothstep) hasta ~0.9° afuera. Rasterizado chico + distancia por
  // chaflán (dos pasadas): unos ms, una vez.
  const [x0, y0, x1, y1] = CAJA_DATOS
  const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
  const W = 200, H = Math.round((W * (merc(y1) - merc(y0))) / (((x1 - x0) * Math.PI) / 180))
  const X = (lon) => ((lon - x0) / (x1 - x0)) * W, Y = (lat) => ((merc(y1) - merc(lat)) / (merc(y1) - merc(y0))) * H
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#000'; ctx.beginPath()
  for (const pol of frontera.geometry.coordinates) for (const anillo of pol) { anillo.forEach(([lo, la], k) => (k ? ctx.lineTo(X(lo), Y(la)) : ctx.moveTo(X(lo), Y(la)))); ctx.closePath() }
  ctx.fill('evenodd')
  const dentro = ctx.getImageData(0, 0, W, H).data
  const d = new Float32Array(W * H)
  for (let k = 0; k < W * H; k++) d[k] = dentro[k * 4 + 3] > 127 ? 0 : 1e9
  const r2 = Math.SQRT2
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x; if (x) d[k] = Math.min(d[k], d[k - 1] + 1); if (y) { d[k] = Math.min(d[k], d[k - W] + 1); if (x) d[k] = Math.min(d[k], d[k - W - 1] + r2); if (x < W - 1) d[k] = Math.min(d[k], d[k - W + 1] + r2) } }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const k = y * W + x; if (x < W - 1) d[k] = Math.min(d[k], d[k + 1] + 1); if (y < H - 1) { d[k] = Math.min(d[k], d[k + W] + 1); if (x < W - 1) d[k] = Math.min(d[k], d[k + W + 1] + r2); if (x) d[k] = Math.min(d[k], d[k + W - 1] + r2) } }
  const pxGrado = W / (x1 - x0), d0 = 0.06 * pxGrado, d1 = 0.9 * pxGrado
  const [r, g, b] = color.match(/\d+/g).map(Number)
  const img = ctx.createImageData(W, H)
  for (let k = 0; k < W * H; k++) {
    // También hacia la orilla de la caja (para empalmar con la cortina de afuera).
    const x = k % W, y = (k / W) | 0, borde = Math.min(x, W - 1 - x, y, H - 1 - y)
    const t = Math.min(1, Math.max(0, (d[k] - d0) / (d1 - d0)))
    let a = t * t * (3 - 2 * t)
    if (borde < 6) a = Math.max(a, 1 - borde / 6)
    img.data[k * 4] = r; img.data[k * 4 + 1] = g; img.data[k * 4 + 2] = b; img.data[k * 4 + 3] = Math.round(a * 255)
  }
  ctx.putImageData(img, 0, 0)
  return c.toDataURL()
}
const FUERA_DATOS = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[-100, 10], [-80, 10], [-80, 30], [-100, 30], [-100, 10]], [[CAJA_DATOS[0], CAJA_DATOS[1]], [CAJA_DATOS[0], CAJA_DATOS[3]], [CAJA_DATOS[2], CAJA_DATOS[3]], [CAJA_DATOS[2], CAJA_DATOS[1]], [CAJA_DATOS[0], CAJA_DATOS[1]]]] } }
const alfa = (rgb, a) => rgb.replace('rgb(', 'rgba(').replace(')', `, ${a})`)
const pm = (nombre) => ({ type: 'vector', url: `pmtiles://${location.origin}/api/relieve/31_${nombre}.pmtiles` })
// Puentes y túneles no van a ras de suelo: los puentes tienen sus capas; los túneles no se pintan.
const esPuente = ['all', ['has', 'bridge'], ['!=', ['get', 'bridge'], 'no']]
const aRasDeSuelo = ['all', ['any', ['!', ['has', 'bridge']], ['==', ['get', 'bridge'], 'no']], ['any', ['!', ['has', 'tunnel']], ['==', ['get', 'tunnel'], 'no']]]
// Píxeles que el filo (la orilla oscura) le suma a la calle a cada zoom.
const BORDE_FILO = (z) => (z < 14 ? 0.8 : z < 18 ? 2 : 3)
/** Desde aquí los puentes los dibuja la capa 3D; antes, la misma calle plana. */
export const ZOOM_PUENTES_3D = 14
const TODAS = [...new Set(Object.values(CAPAS_BASE).flat())]

/** «Qué ver»: los grupos que se prenden y apagan encima de la base. */
export const GRUPOS = [
  { id: 'parcelas', label: 'Mis parcelas', capas: ['parcelas-relleno', 'parcelas-borde', 'parcelas-punto', 'parcelas-marca', 'pozos'] },
  { id: 'mecates', label: 'Mecates y cultivos', capas: ['riego-celdas', 'riego-rejilla', 'riego-cultivos'] },
  { id: 'riego', label: 'Goteo, aspersores y tubería', capas: ['riego-cintas', 'riego-aspersores', 'riego-tuberia'] },
  { id: 'equipo', label: 'Bomba, paneles y cables', capas: ['riego-zonas', 'riego-zonas-borde', 'riego-cables', 'riego-equipo'] },
  // Cenotes, lagunas y humedales sobre la foto o el relieve (en «Calles» ya son parte de la base).
  // La altura de la vegetación (dosel de ETH Zürich, 10 m): sobre la foto ya se ve, así que no ahí.
  { id: 'vegetacion', label: 'Vegetación (altura de los árboles)', capas: ['vegetacion'], soloEn: ['ciudad', 'relieve'], nota: 'en la foto ya se ve' },
  // El tipo de suelo como en el mapa viejo: rayas donde hay arcilla (tierra roja), puntos donde hay
  // arena (tierra clara). Sobre la foto no (estorba).
  // El dato es de ~500 m: de cerca se desvanece (a 0.9 tapaba todo de rayas; reportado «se puso feo»).
  { id: 'suelo', label: 'Tipo de suelo (rayas: arcilla, puntos: arena)', capas: ['suelo-textura'], soloEn: ['ciudad', 'relieve'], nota: 'no sobre la foto' },
  { id: 'agua', label: 'Agua: cenotes, lagunas y humedales', capas: ['agua-humedal', 'agua-relleno', 'agua-borde'], soloEn: ['relieve'], nota: 'solo en Relieve; en Calles ya va' },
  { id: 'rotulos', label: 'Nombres de lugares', capas: ROTULOS },
  // Negocios y tiendas del DENUE (INEGI), con la insignia de su giro (la del mapa viejo).
  { id: 'negocios', label: 'Negocios y tiendas', capas: ['negocios-iconos', 'negocios-rotulos'] },
  // Nubes que pasan, chubascos donde el mes es lluvioso y rayos (el cielo del mapa viejo): no son
  // capas del estilo, lo monta MapaVivo. Se ve con el mapa inclinado.
  { id: 'cielo', label: 'Cielo con nubes y lluvia', capas: [] },
  { id: 'limites', label: 'Municipios', capas: ['municipios-halo', 'municipios-limite', 'municipios-nombres'], noEn: ['satelite'], nota: 'no sobre la foto' },
  // Sobre la foto no hay estructuras en 3D (la foto ya trae los techos): solo en «Calles».
  { id: 'edificios', label: 'Edificios en 3D', capas: ['edificios-3d', 'edificios-lejos'], soloEn: ['ciudad'], nota: 'solo en Calles' },
  // La sombra de lomas y hondonadas (2D) sobre cualquier base. En «Relieve» ya va siempre. Nace apagada:
  // pide las teselas de relieve también sobre la foto, y en el equipo viejo eso se nota. El 3D sigue solo en «Relieve».
  { id: 'relieve', label: 'Relieve (sombra de lomas y hondonadas)', capas: ['sombras', 'relieve-color'], noEn: ['relieve'], nota: 'en Relieve ya va', apagado: true },
  // El relieve en 3D al inclinar, en las tres bases. No es capa del estilo: lo pone motor.js (`permitirRelieve`).
  // NUNCA se prende solo (pedido del usuario): solo con el interruptor, en cualquier aparato y base. En un iPhone X
  // costaba ~26 de los 30 ms de cada cuadro; en Satélite y Calles el gobernador lo quita si el aparato no llega.
  // En gama baja (GAMA.relieve falso: sin tarjeta de video, táctil, o gráfica integrada o desconocida) queda apagado y
  // sin poder prenderse, diciendo por qué (pedido del usuario).
  { id: 'relieve3d', label: 'Relieve en 3D (al inclinar el mapa)', capas: [], apagado: true, soloSi: GAMA.relieve, nota: GAMA.relieve ? undefined : motivoSinRelieve() },
]
/** Por qué este aparato no puede con el relieve 3D, con lo que se midió. */
function motivoSinRelieve() {
  if (GAMA.sinGpu) return 'tu equipo dibuja el mapa sin tarjeta de video; con relieve 3D se quedaría casi congelado'
  if (GAMA.tactil) return 'en teléfonos y tabletas se come casi todo el tiempo de cada cuadro (medido en un iPhone X): el mapa se trabaría y calentaría el aparato'
  return 'la tarjeta de video de este equipo no alcanza: con relieve 3D el mapa bajaba a 2 a 11 cuadros por segundo (medido en una gráfica integrada)'
}
export const GRUPOS_POR_DEFECTO = GRUPOS.filter((g) => !g.apagado).map((g) => g.id)
/** Todos los grupos que existen (los apagados por defecto también se recuerdan). */
export const GRUPOS_IDS = GRUPOS.map((g) => g.id)
/** ¿Se puede ver este grupo sobre esta base? (si no, su interruptor queda deshabilitado con `nota`) */
export const grupoEnBase = (g, base) => g.soloSi !== false && (!g.soloEn || g.soloEn.includes(base)) && !g.noEn?.includes(base)
// De cerca: la rejilla y el riego solo cuando una parcela ya se ve como parcela.
const CERCA = 15
// Metros → píxeles a cualquier zoom (Yucatán, ~21° N; teselas de 512): el radio mojado de un aspersor.
const enMetros = (prop) => ['interpolate', ['exponential', 2], ['zoom'], 10, ['*', ['get', prop], 0.014], 22, ['*', ['get', prop], 57.3]]

/** colorDe pierde el alfa: se lo pone después. */
const conAlfa = (css, a) => colorDe(css).replace('rgb(', 'rgba(').replace(')', `, ${a})`)

/** ¿Esta capa se ve con esta base y estos grupos? (la misma regla al armar el estilo y en ponerVista) */
function visibleEn(id, base, grupos) {
  if (id === 'sombras') return base === 'relieve' || grupos.includes('relieve') // de la base Relieve, o encima de otra
  if (id === 'relieve-color') return base !== 'relieve' && grupos.includes('relieve') // el color solo encima de otra base
  if (TODAS.includes(id)) return CAPAS_BASE[base].includes(id) && (!ROTULOS.includes(id) || grupos.includes('rotulos'))
  const g = GRUPOS.find((x) => x.id !== 'rotulos' && x.capas.includes(id))
  return g ? grupos.includes(g.id) && grupoEnBase(g, base) : null
}

// El estilo nace YA con lo que la persona dejó elegido (base y «Qué ver»): antes nacía con todo
// prendido y ponerVista lo apagaba al cargar, y se veían capas aparecer y desaparecer.
export function estiloBase(base = 'satelite', grupos = GRUPOS_POR_DEFECTO) {
  const ve = (id) => (CAPAS_BASE[base].includes(id) ? 'visible' : 'none')
  const c = {
    fondo: colorDe('var(--background)'),
    propuesta: colorDe('var(--chart-1)'),
    borrador: colorDe('var(--chart-3)'),
    agua: colorDe('var(--agua)'),
    blanco: colorDe('var(--card)'),
    tuberia: colorDe('color-mix(in srgb, var(--foreground) 70%, var(--agua))'),
    cable: colorDe('var(--oro)'),
    panel: colorDe('color-mix(in srgb, var(--agua) 70%, black)'),
    metal: colorDe('color-mix(in srgb, var(--foreground) 35%, var(--card))'),
    bomba: colorDe('var(--primary)'),
    tierra: colorDe('color-mix(in srgb, var(--background) 92%, var(--tierra))'),
    calle: colorDe('var(--card)'),
    filo: colorDe('color-mix(in srgb, var(--foreground) 22%, var(--background))'),
    texto: colorDe('color-mix(in srgb, var(--foreground) 80%, transparent)'),
    mar: colorDe('color-mix(in srgb, var(--agua) 35%, var(--background))'),
    humedal: colorDe('color-mix(in srgb, var(--agua) 18%, var(--success))'),
    limite: colorDe('color-mix(in srgb, var(--foreground) 55%, transparent)'),
    edificio: colorDe('var(--map-ciudad-edificio-bajo)'), edificioAlto: colorDe('var(--map-ciudad-edificio-alto)'),
    alturaCero: conAlfa('var(--tierra)', 0),
    altura1: conAlfa('var(--tierra)', 0.25),
    altura2: conAlfa('var(--tierra)', 0.5),
    altura3: conAlfa('var(--tierra)', 0.75),
    altura4: colorDe('color-mix(in srgb, var(--oro) 85%, var(--tierra))'),
    altura5: colorDe('color-mix(in srgb, var(--foreground) 30%, var(--oro))'),
    concreto: colorDe('color-mix(in srgb, var(--card) 72%, var(--foreground))'),
    manglar: colorDe('var(--map-ciudad-manglar)'), cienaga: colorDe('var(--map-ciudad-cienaga)'), marisma: colorDe('var(--map-ciudad-marisma)'),
    hoja1: colorDe('color-mix(in srgb, var(--success) 40%, var(--card))'),
    hoja2: colorDe('color-mix(in srgb, var(--success) 65%, var(--card))'),
    hoja3: colorDe('color-mix(in srgb, var(--success) 85%, black)'),
    hoja4: colorDe('color-mix(in srgb, var(--success) 65%, black)'),
    madera: colorDe('color-mix(in srgb, var(--tierra) 80%, black)'),
  }
  const sinFundido = { 'raster-fade-duration': 0 }
  const redondo = { 'line-cap': 'round', 'line-join': 'round' }
  const texto = { 'text-color': c.texto, 'text-halo-color': c.calle, 'text-halo-width': 1.3 }
  return {
    version: 8,
    // Sin transiciones de pintura: al cambiar de tema el mapa tiene que quedar con sus colores
    // nuevos en el MISMO cuadro, para que la gota del tema (View Transition) ya lo revele.
    transition: { duration: 0, delay: 0 },
    // El sol de todo lo 3D (mapa/estilo3d.js) también en edificios y muelles: misma dirección y tono.
    light: LUZ_MAPLIBRE,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      // Edificios de OpenFreeMap (OSM, sin llave, desde su CDN: no cargan al servidor de SIMDES).
      // Edificios: el archivo propio (Overture: OSM + Microsoft + Google, con altura), una sola capa
      // y nada más. Las teselas del planeta de OpenFreeMap traían el mapa mundial entero en cada una
      // y MapLibre las desarmaba en el hilo principal (medido: era lo que más costaba al moverse).
      edificios: pm('edificios'),
      municipios: pm('municipios'), puentes3d: pm('puentes3d'), negocios: pm('negocios'),
      // El contorno del estado (INEGI), siempre: de lejos es lo que dice «aquí está Yucatán».
      frontera: { type: 'geojson', data: frontera },
      'suelo-textura': { type: 'raster', tiles: ['suelo-fisico://{z}/{x}/{y}'], tileSize: 512, minzoom: 6, maxzoom: 19 },
      orilla: { type: 'image', url: orillaUrl(c.tierra), coordinates: [[CAJA_DATOS[0], CAJA_DATOS[3]], [CAJA_DATOS[2], CAJA_DATOS[3]], [CAJA_DATOS[2], CAJA_DATOS[1]], [CAJA_DATOS[0], CAJA_DATOS[1]]] },
      'orilla-fuera': { type: 'geojson', data: FUERA_DATOS },
      // La tierra del mundo (Natural Earth; Yucatán con su límite de INEGI), como en el mapa viejo:
      // 31_oceano solo llega a 27° N y desde z6, así que de lejos e inclinado «Calles» se acababa en
      // Alacranes (reportado: en satélite se ve hasta Estados Unidos). Fondo = mar + esta tierra.
      'mundo-tierra': { type: 'geojson', data: `${import.meta.env.BASE_URL}mundo-tierra.geojson`, maxzoom: 12 },
      // El dosel: la altura va en el color de cada píxel (base −65792, intervalo 1, como lo escribió
      // rio-rgbify en backend/scripts/dosel_canopy.py). MapLibre lo lee como relieve y lo pinta por
      // altura en la GPU (color-relief): sin decodificar teselas en el hilo principal.
      // OJO: MapLibre RESTA `baseShift` (medido: con −65792 salían 131 584 m de más), así que va +65792.
      // Uso de suelo (ESA WorldCover 10 m): el código de clase va en el color, como el dosel.
      usosuelo: { ...pm('usosuelo'), type: 'raster-dem', tileSize: 256, encoding: 'custom', redFactor: 65536, greenFactor: 256, blueFactor: 1, baseShift: 65792 },
      dosel: { ...pm('dosel'), type: 'raster-dem', tileSize: 256, encoding: 'custom', redFactor: 65536, greenFactor: 256, blueFactor: 1, baseShift: 65792 },
      // Un punto por municipio (su centro, del catálogo /api/gis/municipios) para su nombre.
      'municipios-nombres': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      'c-calles': pm('calles'), 'c-agua': pm('agua'), 'c-oceano': pm('oceano'), 'c-humedal': pm('humedal'),
      'c-rotulos': pm('rotulos'), 'c-poi': pm('poi'), 'c-historicos': pm('historicos'),
      satelite: { type: 'raster', tiles: [`guardado://${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}${SIN_GRIS}`], tileSize: 256, maxzoom: GAMA.satMax, attribution: 'Imagen © Esri, Maxar, Earthstar' },
      etiquetas: { type: 'raster', tiles: [`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 17 },
      topo: { type: 'raster', tiles: ['a', 'b', 'c'].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`), tileSize: 256, maxzoom: 16, attribution: '© OpenTopoMap (CC-BY-SA), © OpenStreetMap' },
      // El modelo de elevación: lo comparten el sombreado (Relieve) y el 3D al inclinar.
      // El modelo de elevación, en dos fuentes (mismas teselas, la caché HTTP las comparte): MapLibre
      // pide una para el sombreado y otra para el 3D; compartirla baja la calidad de las dos.
      dem: { type: 'raster-dem', tiles: [`guardado://${location.origin}/teselas/relieve/{z}/{x}/{y}.png`], encoding: 'terrarium', tileSize: 256, maxzoom: 14, attribution: 'Relieve: AWS Terrain Tiles' },
      'dem-3d': { type: 'raster-dem', tiles: [`guardado://${location.origin}/teselas/relieve/{z}/{x}/{y}.png`], encoding: 'terrarium', tileSize: 256, maxzoom: 14 },
      parcelas: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId: 'id' },
      pozos: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, generateId: true },
      ...Object.fromEntries(['cultivos', 'celdas', 'rejilla', 'tuberia', 'cables', 'cintas', 'aspersores', 'equipo', 'zonas'].map((k) => [`riego-${k}`, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, generateId: true }])),
      // Un punto por parcela para verlas de lejos (a z10 una parcela de 1 ha mide menos de un píxel).
      // Agrupadas: las chinchetas que se enciman se juntan en UNA con la cuenta (pedido: «cuando están
      // juntas, una sola; separadas, cada una por su cultivo»). Tocarla acerca hasta separarlas.
      'parcelas-punto': { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId: 'id', cluster: true, clusterRadius: 46, clusterMaxZoom: 14 },
    },
    layers: alSuelo(conVisibilidad(base, grupos, conEntrada([
      { id: 'fondo', type: 'background', paint: { 'background-color': base === 'relieve' ? c.fondo : base === 'ciudad' ? c.mar : 'rgb(38, 52, 36)' } },
      { id: 'mundo-tierra', type: 'fill', source: 'mundo-tierra', layout: { visibility: ve('mundo-tierra') }, paint: { 'fill-color': c.tierra, 'fill-antialias': false } },
      { id: 'satelite', type: 'raster', source: 'satelite', layout: { visibility: ve('satelite') }, paint: sinFundido },
      { id: 'topo', type: 'raster', source: 'topo', layout: { visibility: ve('topo') }, paint: sinFundido },
      { id: 'sombras', type: 'hillshade', source: 'dem', layout: { visibility: visibleEn('sombras', base, grupos) ? 'visible' : 'none' }, paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': 'rgba(60, 45, 30, 0.55)' } },
      // Color por altura sobre la foto (Yucatán es casi plano: la sombra sola no se nota). Tinte de tierra que crece con los metros.
      { id: 'relieve-color', type: 'color-relief', source: 'dem', layout: { visibility: visibleEn('relieve-color', base, grupos) ? 'visible' : 'none' }, paint: { 'color-relief-opacity': 0.4, 'color-relief-color': ['interpolate', ['linear'], ['elevation'], 0, c.alturaCero, 5, c.alturaCero, 15, c.altura1, 40, c.altura2, 80, c.altura3, 150, c.altura4, 250, c.altura5] } },
      // ── Base «Calles» (propia) ──
      // Humedales como en el mapa viejo: manglar y ciénaga (ESA WorldCover), y los de OSM (manglar,
      // ciénaga, marisma), cada uno con su color.
      { id: 'c-humedal', type: 'fill', source: 'c-humedal', 'source-layer': 'humedal', layout: { visibility: ve('c-humedal') }, paint: { 'fill-color': ['match', ['get', 'clase'], 'manglar', c.manglar, c.cienaga], 'fill-opacity': 0.85 } },
      { id: 'c-humedal-osm', type: 'fill', source: 'c-agua', 'source-layer': 'agua', filter: ['==', ['get', 'natural'], 'wetland'], layout: { visibility: ve('c-humedal-osm') },
        paint: { 'fill-color': ['match', ['get', 'wetland'], 'mangrove', c.manglar, 'swamp', c.cienaga, ['marsh', 'saltmarsh', 'tidalflat'], c.marisma, c.cienaga], 'fill-opacity': 0.85 } },
      // Vegetación: transparente bajo 1.5 m (pasto, calle, techo miden 0) y de verde claro (matorral) a
      // oscuro (selva alta) según su altura.
      // Uso de suelo en «Calles»: matorral, pastizal, agrícola y suelo desnudo (selva, agua y
      // construido ya los dicen otras capas). Colores del mapa viejo (tintesRaster.js).
      {
        // maxzoom: de cerca ya es invisible y así ni se piden sus teselas.
        id: 'usosuelo', type: 'color-relief', source: 'usosuelo', layout: { visibility: ve('usosuelo') },
        // De cerca se apaga: los códigos de clase se interpolan entre píxeles y en cada orilla
        // (selva↔construido) salían anillos amarillos y naranjas que no son ningún suelo.
        // SIMDES (client): de cerca SÍ se ve (pedido: «no hay capa verde de maleza, pradera, pastizal
        // cuando estoy cerca»). Los anillos falsos venían de INTERPOLAR los códigos de clase: con
        // 'nearest' cada píxel es su clase y no hay mezcla.
        paint: { resampling: 'nearest', 'color-relief-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0.55, 13, 0.34, 16, 0.28], 'color-relief-color': ['interpolate', ['linear'], ['elevation'],
          0, 'rgba(0,0,0,0)', 15, 'rgba(0,0,0,0)', 19, USO.matorral, 21, USO.matorral, 29, USO.pastizal, 31, USO.pastizal, 39, USO.agricola, 41, USO.agricola,
          45, 'rgba(0,0,0,0)', 55, 'rgba(0,0,0,0)', 59, USO.desnudo, 61, USO.desnudo, 65, 'rgba(0,0,0,0)', 120, 'rgba(0,0,0,0)'] },
      },
      {
        id: 'vegetacion', type: 'color-relief', source: 'dosel', layout: { visibility: 'none' },
        // Más de 45 m no es selva de Yucatán: es el «sin dato» del archivo (fuera del estado, el mar),
        // que se pintaba como un rectángulo verde oscuro. Transparente.
        // De cerca cede a los árboles 3D: el tinte plano queda tenue debajo (si no, manchas verdes con árboles encima).
        paint: { 'color-relief-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0.4, 9.5, 0.8, 14, 0.7, 16, 0.22], 'color-relief-color': ['interpolate', ['linear'], ['elevation'], 0, 'rgba(0,0,0,0)', 1.5, alfa(c.hoja1, 0), 3, alfa(c.hoja1, 0.55), 8, alfa(c.hoja2, 0.8), 15, alfa(c.hoja3, 0.9), 25, alfa(c.hoja4, 0.95), 45, alfa(c.hoja4, 0.95), 46, 'rgba(0,0,0,0)'] },
      },
      // La orilla de los datos (dosel y uso de suelo acaban en un rectángulo): anillos del color del
      // fondo, cada vez más opacos hacia fuera, y el mar encima. Se desvanece en vez de cortarse.
      // Encima de la vegetación y el uso de suelo (marcas finas, no les cambia el color), debajo de calles.
      { id: 'suelo-textura', type: 'raster', source: 'suelo-textura', paint: { 'raster-fade-duration': 0, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0.7, 12, 0.9, 14, 0.5, 16, 0.12] } },
      { id: 'c-agua', type: 'fill', source: 'c-agua', 'source-layer': 'agua', filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['!=', ['get', 'natural'], 'wetland']], layout: { visibility: ve('c-agua') }, paint: { 'fill-color': c.mar } },
      // Las vías miden sus METROS reales desde z14 (6 m las calles, 9 m las principales); de lejos, un
      // mínimo en píxeles para que se lean. Ancho SOLO de zoom, partido por clase: ver anchoVias.js.
      ...capasPorClase({ id: 'c-calles-filo', type: 'line', source: 'c-calles', 'source-layer': 'calles', filter: aRasDeSuelo, layout: { visibility: ve('c-calles-filo'), ...redondo }, paint: { 'line-color': c.filo, 'line-opacity': 0.55 } }, BORDE_FILO),
      ...capasPorClase({ id: 'c-calles', type: 'line', source: 'c-calles', 'source-layer': 'calles', filter: aRasDeSuelo, layout: { visibility: ve('c-calles'), ...redondo }, paint: { 'line-color': c.calle } }),
      // Puentes de lejos: la misma calle, plana; de z14 en adelante los dibuja la capa 3D.
      ...capasPorClase({ id: 'c-puente-filo', type: 'line', source: 'c-calles', 'source-layer': 'calles', maxzoom: ZOOM_PUENTES_3D, filter: esPuente, layout: { visibility: ve('c-puente-filo'), ...redondo }, paint: { 'line-color': c.filo, 'line-opacity': 0.55 } }, BORDE_FILO),
      ...capasPorClase({ id: 'c-puente', type: 'line', source: 'c-calles', 'source-layer': 'calles', maxzoom: ZOOM_PUENTES_3D, filter: esPuente, layout: { visibility: ve('c-puente'), ...redondo }, paint: { 'line-color': c.calle } }),
      // Del archivo de estructuras (backend/scripts/puentes3d.py): plazas, malecones y andadores
      // (4 m), y los muelles a escala, a su altura sobre el agua.
      { id: 'c-plazas', type: 'fill', source: 'puentes3d', 'source-layer': 'puentes3d', minzoom: 13, filter: ['==', ['get', 'tipo'], 'plaza'], layout: { visibility: ve('c-plazas') }, paint: { 'fill-color': c.calle, 'fill-outline-color': c.filo } },
      { id: 'c-peatonales-filo', type: 'line', source: 'puentes3d', 'source-layer': 'puentes3d', minzoom: 13, filter: ['==', ['get', 'tipo'], 'peatonal'], layout: { visibility: ve('c-peatonales-filo'), ...redondo }, paint: { 'line-color': c.filo, 'line-opacity': 0.35, 'line-width': expresionAnchoVia('peatonal', BORDE_FILO) } },
      { id: 'c-peatonales', type: 'line', source: 'puentes3d', 'source-layer': 'puentes3d', minzoom: 13, filter: ['==', ['get', 'tipo'], 'peatonal'], layout: { visibility: ve('c-peatonales'), ...redondo }, paint: { 'line-color': c.calle, 'line-width': expresionAnchoVia('peatonal') } },
      // La capa 3D de puentes lee la fuente con querySourceFeatures, y MapLibre solo baja teselas de
      // una fuente con alguna capa visible que la use. Filtro imposible: no pinta nada.
      { id: 'c-sonda-puentes', type: 'line', source: 'puentes3d', 'source-layer': 'puentes3d', minzoom: ZOOM_PUENTES_3D - 1, filter: ['==', ['get', '__sonda_nunca'], 1], layout: { visibility: ve('c-sonda-puentes') }, paint: { 'line-opacity': 0 } },
      // El agua sobre la foto o el relieve: tinte y filo (los mismos .pmtiles de «Calles»).
      { id: 'agua-humedal', type: 'fill', source: 'c-humedal', 'source-layer': 'humedal', paint: { 'fill-color': c.humedal, 'fill-opacity': 0.28 } },
      { id: 'agua-relleno', type: 'fill', source: 'c-agua', 'source-layer': 'agua', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': c.agua, 'fill-opacity': 0.42 } },
      { id: 'agua-borde', type: 'line', source: 'c-agua', 'source-layer': 'agua', filter: ['==', ['geometry-type'], 'Polygon'], minzoom: 11, paint: { 'line-color': c.blanco, 'line-opacity': 0.6, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.5, 16, 1.5] } },
      // 'clima' (fuente de lienzo) se agrega cuando su imagen está lista; va aquí, antes de los rótulos.
      // Desde z10: más lejos solo repetía los nombres de municipio (sus cabeceras se llaman igual).
      { id: 'etiquetas', type: 'raster', source: 'etiquetas', minzoom: 10, layout: { visibility: ve('etiquetas') }, paint: sinFundido },
      // Edificios en 3D: su altura real de OSM (o 3 m por piso, o una planta); solo de cerca. Con la
      // cámara plana se ven como huellas; al inclinar, levantan.
      // Lejos (inclinado), la misma regla que los árboles del mapa viejo: ya no se levantan; queda su
      // huella plana, que da la idea de ciudad sin pagar el volumen (ni dibujarlo bajo la bruma).
      { id: 'edificios-lejos', type: 'fill', source: 'edificios', 'source-layer': 'edificios', minzoom: 15, filter: lejano(-1),
        paint: { 'fill-color': c.edificio, 'fill-opacity': 0.55 } },
      // Lo de fuera del estado se va apagando con la distancia (la orilla de arriba); el mar, encima,
      // sigue siendo mar hasta la costa.
      { id: 'orilla', type: 'raster', source: 'orilla', layout: { visibility: ve('orilla') }, paint: { 'raster-fade-duration': 0, 'raster-resampling': 'linear' } },
      { id: 'orilla-fuera', type: 'fill', source: 'orilla-fuera', layout: { visibility: ve('orilla-fuera') }, paint: { 'fill-color': c.tierra, 'fill-antialias': false } },
      { id: 'c-oceano', type: 'fill', source: 'c-oceano', 'source-layer': 'oceano', layout: { visibility: ve('c-oceano') }, paint: { 'fill-color': c.mar } },
      // El contorno del estado, en todas las bases y a todo zoom (más marcado de lejos).
      { id: 'estado-halo', type: 'line', source: 'frontera', paint: { 'line-color': c.blanco, 'line-opacity': 0.55, 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 3.5, 12, 5] } },
      { id: 'estado-borde', type: 'line', source: 'frontera', paint: { 'line-color': c.limite, 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1.6, 12, 2.4] } },
      // Límites de municipio (INEGI), en todas las bases.
      { id: 'municipios-halo', type: 'line', source: 'municipios', 'source-layer': 'municipios', minzoom: 6, paint: { 'line-color': c.blanco, 'line-opacity': 0.45, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.2, 14, 3] } },
      { id: 'municipios-limite', type: 'line', source: 'municipios', 'source-layer': 'municipios', minzoom: 6, paint: { 'line-color': c.limite, 'line-dasharray': [3, 2], 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.6, 14, 1.5] } },
      // Lo que se LEVANTA (muelles, edificios) va DESPUÉS de todo lo plano del suelo, mar, orilla y
      // límites incluidos. MapLibre solo prueba profundidad en las capas planas que van ANTES de la
      // primera capa 3D (painter.opaquePassCutoff); las de después se pintan encima de todo lo 3D. Con
      // los muelles aquí arriba y el mar y las líneas abajo, el mar se comía con un borde recto los
      // edificios y los árboles de la costa al inclinar (reportado). Los árboles y demás capas de three
      // van justo después de estas (MapaVivo, antes del primer rótulo).
      { id: 'c-muelles', type: 'fill-extrusion', source: 'puentes3d', 'source-layer': 'puentes3d', minzoom: 13, filter: ['==', ['get', 'tipo'], 'muelle'], layout: { visibility: ve('c-muelles') },
        paint: { 'fill-extrusion-color': ['match', ['get', 'material'], 'madera', c.madera, c.concreto], 'fill-extrusion-base': ['coalesce', ['get', 'base_m'], 0.85], 'fill-extrusion-height': ['coalesce', ['get', 'cota_m'], 1.2] } },
      {
        id: 'edificios-3d', type: 'fill-extrusion', source: 'edificios', 'source-layer': 'edificios', minzoom: 15, filter: conCercania(null, -1),
        paint: {
          // Como el mapa viejo: la altura es lo único que cambia el color (bajo claro → alto oscuro).
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'height'], ['*', ['coalesce', ['get', 'num_floors'], 1], 3], 3], 0, c.edificio, 40, c.edificioAlto],
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 15, 0, 15.6, ['coalesce', ['get', 'height'], ['*', ['coalesce', ['get', 'num_floors'], 1], 3], 3]],
          'fill-extrusion-base': ['coalesce', ['get', 'min_height'], 0],
          // Sólidos (mapa viejo): con transparencia se leían «algo translúcidos».
          'fill-extrusion-opacity': 1,
          'fill-extrusion-vertical-gradient': true,
        },
      },
      // El nombre de cada municipio, tenue: nombra el área, no compite con los pueblos (y se va al
      // acercarse, cuando ya se leen las calles). Su tinta cambia con la base (ponerVista).
      {
        id: 'municipios-nombres', type: 'symbol', source: 'municipios-nombres', minzoom: 7, maxzoom: 12.5,
        layout: { 'text-field': ['upcase', ['get', 'nombre']], 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 7, 8.5, 12, 11.5], 'text-letter-spacing': 0.14, 'text-max-width': 7, 'text-padding': 6 },
        paint: { 'text-color': c.texto, 'text-halo-color': c.calle, 'text-halo-width': 1.3, 'text-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0.8, 11.5, 0.8, 12.5, 0] },
      },
      // Rótulos de la base «Calles»
      { id: 'c-calles-nombre', type: 'symbol', source: 'c-calles', 'source-layer': 'calles', minzoom: 16, filter: conCercania(['has', 'name']), layout: { visibility: ve('c-calles-nombre'), 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11 }, paint: texto },
      { id: 'c-poi', type: 'symbol', source: 'c-poi', 'source-layer': 'poi', minzoom: 16.5, filter: conCercania(['has', 'name']), layout: { visibility: ve('c-poi'), 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-max-width': 8 }, paint: { ...texto, 'text-color': c.tuberia } },
      { id: 'c-historicos', type: 'symbol', source: 'c-historicos', 'source-layer': 'historicos', minzoom: 12, filter: conCercania(['has', 'name']), layout: { visibility: ve('c-historicos'), 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5, 'text-max-width': 9 }, paint: { ...texto, 'text-color': colorDe('var(--tierra)') } },
      { id: 'c-rotulos', type: 'symbol', source: 'c-rotulos', 'source-layer': 'rotulos', filter: conCercania(['in', ['get', 'place'], ['literal', ['city', 'town', 'village', 'hamlet']]], 1), layout: { visibility: ve('c-rotulos'), 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 10, ['match', ['get', 'place'], 'city', 14, 'town', 12, 10.5], 15, ['match', ['get', 'place'], 'city', 18, 'town', 16, 13]] }, paint: texto },
      // Negocios (DENUE): la insignia de su giro desde z14, su nombre desde z16 (lo cercano, si se inclina).
      { id: 'negocios-iconos', type: 'symbol', source: 'negocios', 'source-layer': 'negocios', minzoom: 15.5, filter: conCercania(null),
        layout: { 'icon-image': ICONO_NEGOCIO, 'icon-size': ['interpolate', ['linear'], ['zoom'], 14, 0.17, 18, 0.26], 'icon-allow-overlap': false } },
      { id: 'negocios-rotulos', type: 'symbol', source: 'negocios', 'source-layer': 'negocios', minzoom: 17, filter: conCercania(null),
        layout: { 'text-field': ['get', 'nombre'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 0.9], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 9 },
        paint: { 'text-color': colorNegocio(c), 'text-halo-color': c.calle, 'text-halo-width': 1.2 } },
      {
        id: 'parcelas-relleno', type: 'fill', source: 'parcelas',
        paint: {
          'fill-color': ['match', ['get', 'estado'], 'propuesta', c.propuesta, c.borrador],
          'fill-opacity': ['case', ['boolean', ['feature-state', 'sel'], false], 0.5, 0.28],
        },
      },
      // ── El riego de cada parcela, de cerca ──
      { id: 'riego-celdas', type: 'fill', source: 'riego-celdas', minzoom: CERCA, paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.42 } },
      { id: 'riego-rejilla', type: 'line', source: 'riego-rejilla', minzoom: CERCA, paint: { 'line-color': c.blanco, 'line-opacity': 0.55, 'line-width': ['interpolate', ['linear'], ['zoom'], 15, 0.5, 19, 1.2] } },
      { id: 'riego-zonas', type: 'fill', source: 'riego-zonas', minzoom: CERCA, paint: { 'fill-color': c.blanco, 'fill-opacity': 0.16 } },
      { id: 'riego-zonas-borde', type: 'line', source: 'riego-zonas', minzoom: CERCA, paint: { 'line-color': c.blanco, 'line-opacity': 0.7, 'line-width': 1, 'line-dasharray': [2, 2] } },
      { id: 'riego-cintas', type: 'line', source: 'riego-cintas', minzoom: CERCA, paint: { 'line-color': c.agua, 'line-opacity': 0.85, 'line-width': ['interpolate', ['linear'], ['zoom'], 15, 0.6, 20, 2] } },
      {
        id: 'riego-aspersores', type: 'circle', source: 'riego-aspersores', minzoom: CERCA,
        paint: { 'circle-radius': enMetros('radio'), 'circle-color': c.agua, 'circle-opacity': 0.16, 'circle-stroke-color': c.agua, 'circle-stroke-width': 1, 'circle-stroke-opacity': 0.7, 'circle-pitch-alignment': 'map', 'circle-pitch-scale': 'map' },
      },
      { id: 'riego-tuberia', type: 'line', source: 'riego-tuberia', minzoom: CERCA, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.tuberia, 'line-width': ['interpolate', ['linear'], ['zoom'], 15, 1.5, 20, 4.5] } },
      { id: 'riego-cables', type: 'line', source: 'riego-cables', minzoom: CERCA, paint: { 'line-color': c.cable, 'line-width': ['interpolate', ['linear'], ['zoom'], 15, 1, 20, 2.5], 'line-dasharray': [1.5, 1] } },
      {
        id: 'parcelas-borde', type: 'line', source: 'parcelas',
        paint: {
          'line-color': ['match', ['get', 'estado'], 'propuesta', c.propuesta, c.borrador],
          'line-width': ['case', ['boolean', ['feature-state', 'sel'], false], 3.2, 1.8],
        },
      },
      // El equipo a su medida y altura (en plano se ve desde arriba; inclinado, con bulto).
      {
        id: 'riego-equipo', type: 'fill-extrusion', source: 'riego-equipo', minzoom: 16,
        paint: {
          'fill-extrusion-color': ['match', ['get', 'tipo'], 'panel', c.panel, 'bomba', c.bomba, 'controlador', c.tuberia, c.metal],
          'fill-extrusion-base': ['get', 'base'], 'fill-extrusion-height': ['get', 'alto'], 'fill-extrusion-opacity': 0.95,
        },
      },
      // De cerca, una chincheta por mancha de cultivo: la planta en flor con el anillo de SU color
      // (las mismas imágenes `marca-<etapa>-<cultivo>` de las parcelas) y su nombre encima.
      {
        id: 'riego-cultivos', type: 'symbol', source: 'riego-cultivos', minzoom: CERCA,
        layout: {
          'icon-image': ['concat', 'cultivo-', ['to-string', ['get', 'cultivo_id']]], 'icon-anchor': 'bottom',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 15, 0.62, 18, 0.85],
          'text-field': ['get', 'nombre'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-anchor': 'bottom', 'text-offset': [0, -3.9],
          // Sin encimarse: si dos manchas quedan pegadas, una chincheta espera a que se acerque más.
          'text-optional': true, 'icon-padding': 4, 'symbol-sort-key': ['-', ['get', 'mecates']],
        },
        // Blanco de verdad (no `c.blanco`, que es --card y en oscuro sale casi negro): va sobre el
        // cultivo o la foto, que son oscuros en los dos temas.
        paint: { 'text-color': 'rgb(255, 255, 255)', 'text-halo-color': 'rgba(0,0,0,0.78)', 'text-halo-width': 1.6, 'icon-opacity': SI_TAPADO, 'text-opacity': SI_TAPADO },
      },
      {
        // Bajo la chincheta: un halo en su punta, solo en la elegida.
        id: 'parcelas-punto', type: 'circle', source: 'parcelas-punto', maxzoom: 14.5, filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-radius': 9, 'circle-color': c.propuesta, 'circle-blur': 0.4,
          // El zoom arriba y la elección dentro de cada parada (MapLibre no deja el zoom dentro de un case).
          'circle-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, ['case', ['boolean', ['feature-state', 'sel'], false], 0.55, 0], 14.5, 0],
          'circle-stroke-color': c.blanco, 'circle-stroke-width': 2,
          'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, ['case', ['boolean', ['feature-state', 'sel'], false], 1, 0], 14.5, 0],
        },
      },
      // Cada parcela de lejos: una chincheta con su planta, que crece con la etapa (marcaParcela.js).
      {
        id: 'parcelas-marca', type: 'symbol', source: 'parcelas-punto', maxzoom: 14.5, filter: ['!', ['has', 'point_count']],
        layout: {
          // La planta dice la ETAPA; el disco y su anillo, el COLOR DE SU CULTIVO (marcaParcela.js).
          'icon-image': ['concat', 'marca-', ['to-string', ['get', 'etapa']], '-', ['coalesce', ['to-string', ['get', 'cultivo_id']], 'x']], 'icon-anchor': 'bottom',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.72, 11, 0.9, 14, 1],
          'icon-allow-overlap': true, 'icon-ignore-placement': true,
        },
        paint: { 'icon-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 1, 14.5, 0] },
      },
      // Varias parcelas juntas: una chincheta con la cuenta encima de su disco.
      {
        id: 'parcelas-grupo', type: 'symbol', source: 'parcelas-punto', maxzoom: 14.5, filter: ['has', 'point_count'],
        layout: {
          'icon-image': 'marca-grupo', 'icon-anchor': 'bottom', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
          'text-field': ['to-string', ['get', 'point_count']], 'text-font': ['Noto Sans Regular'], 'text-size': 14,
          'text-anchor': 'center', 'text-offset': [0, -2.55], 'text-allow-overlap': true, 'text-ignore-placement': true,
        },
        paint: { 'text-color': c.texto ?? '#1f2a1c', 'icon-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 1, 14.5, 0], 'text-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 1, 14.5, 0] },
      },
      {
        // La chincheta del pozo (marcaParcela.js, svgPozo), la misma gota que la de cada parcela.
        id: 'pozos', type: 'symbol', source: 'pozos', minzoom: 12,
        // Con varias zonas, uno por pozo y con su número encima (como en el croquis y el asistente).
        layout: { 'icon-image': 'marca-pozo', 'icon-anchor': 'bottom', 'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.55, 17, 0.85], 'icon-allow-overlap': true, 'icon-ignore-placement': true,
          'text-field': ['case', ['>', ['get', 'zonas'], 1], ['to-string', ['get', 'numero']], ''], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-anchor': 'bottom', 'text-offset': [0, -2.6], 'text-allow-overlap': true, 'text-ignore-placement': true },
        paint: { 'icon-opacity': SI_TAPADO, 'text-color': 'white', 'text-halo-color': c.agua, 'text-halo-width': 2.2, 'text-opacity': SI_TAPADO },
      },
    ]))),
  }
}

// Lo que va PEGADO AL SUELO de las parcelas (relleno, mecates, zonas, cintas, aspersores,
// tubería, cables, borde) iba encima de todo, rótulos y árboles incluidos. Se pasa justo antes de
// 'orilla', con lo plano del suelo y antes de la primera capa 3D: los árboles (MapaVivo, después de
// los edificios) se paran encima de la parcela en vez de quedar tapados por su relleno («no hay
// atrás ni adelante», reportado). La orilla solo pinta fuera del estado; las parcelas están dentro.
const AL_SUELO = new Set(['parcelas-relleno', 'riego-celdas', 'riego-rejilla', 'riego-zonas', 'riego-zonas-borde', 'riego-cintas', 'riego-aspersores', 'riego-tuberia', 'riego-cables', 'parcelas-borde'])
function alSuelo(capas) {
  const suelo = capas.filter((l) => AL_SUELO.has(l.id)), resto = capas.filter((l) => !AL_SUELO.has(l.id))
  const k = resto.findIndex((l) => l.id === 'orilla')
  return k < 0 ? capas : [...resto.slice(0, k), ...suelo, ...resto.slice(k)]
}
const conVisibilidad = (base, grupos, capas) => capas.map((c) => {
  const v = visibleEn(c.id, base, grupos)
  return v == null ? c : { ...c, layout: { ...c.layout, visibility: v ? 'visible' : 'none' } }
})

/** Base + «Qué ver», solo con visibilidades (nunca se rehace el estilo). */
export function ponerVista(map, base, grupos = GRUPOS_POR_DEFECTO) {
  // Lo de la base, y de eso los rótulos solo si «Nombres de lugares» está prendido.
  for (const id of [...TODAS, ...GRUPOS.flatMap((g) => g.capas)]) {
    const v = visibleEn(id, base, grupos)
    if (v != null && map.getLayer(id)) map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none')
  }
  // Mientras llega el satélite se ve un fondo de su tono (no un parpadeo de cuadros blancos).
  if (map.getLayer('fondo')) map.setPaintProperty('fondo', 'background-color', base === 'relieve' ? colorDe('var(--background)') : base === 'ciudad' ? colorDe('color-mix(in srgb, var(--agua) 35%, var(--background))') : 'rgb(38, 52, 36)') // Calles: el mar (la tierra va en 'mundo-tierra')
  // De noche la foto se atenúa un poco (si no, encandila junto a la interfaz oscura).
  const noche = esNoche()
  if (map.getLayer('satelite')) { map.setPaintProperty('satelite', 'raster-brightness-max', noche ? 0.74 : 1); map.setPaintProperty('satelite', 'raster-saturation', noche ? -0.15 : 0) }
  // Nombres de municipio: claros con sombra sobre la foto, oscuros sobre el mapa dibujado.
  if (map.getLayer('municipios-nombres')) {
    const foto = base === 'satelite' || base === 'clima'
    map.setPaintProperty('municipios-nombres', 'text-color', foto ? 'rgb(255, 255, 255)' : colorDe('color-mix(in srgb, var(--foreground) 80%, transparent)'))
    map.setPaintProperty('municipios-nombres', 'text-halo-color', foto ? 'rgba(0, 0, 0, 0.55)' : colorDe('var(--card)'))
  }
}

/** ¿El tema actual es oscuro? (por la luz del fondo, valga la paleta que valga) */
export function esNoche() {
  const [r, g, b] = colorDe('var(--background)').match(/\d+/g).map(Number)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128
}

/**
 * Otro tema: los colores de todas las capas, de nuevo desde los tokens (el estilo se arma una vez
 * y no se rehace). Solo propiedades de color; la visibilidad y lo demás no se tocan.
 */
export function recolorear(map, base, grupos) {
  for (const capa of estiloBase(base).layers) {
    if (!map.getLayer(capa.id)) continue
    for (const [k, v] of Object.entries(capa.paint ?? {})) if (/color/.test(k)) map.setPaintProperty(capa.id, k, v)
  }
  map.getSource('orilla')?.updateImage({ url: orillaUrl(colorDe('color-mix(in srgb, var(--background) 92%, var(--tierra))')) })
  ponerVista(map, base, grupos)
}

/** Las parcelas del usuario como GeoJSON (polígono y su pozo). */
export function geoParcelas(parcelas) {
  const pol = [], pozos = [], puntos = []
  for (const p of parcelas ?? []) {
    const v = (p.vertices ?? []).map((q) => (Array.isArray(q) ? q : [q.lng, q.lat]))
    if (v.length < 3) continue
    const anillo = [...v, v[0]]
    pol.push({ type: 'Feature', id: p.id, properties: { id: p.id, estado: p.conPropuesta || p.cifras ? 'propuesta' : 'borrador' }, geometry: { type: 'Polygon', coordinates: [anillo] } })
    const centro = Array.isArray(p.centroide) ? p.centroide : [v.reduce((s, q) => s + q[0], 0) / v.length, v.reduce((s, q) => s + q[1], 0) / v.length]
    puntos.push({ type: 'Feature', id: p.id, properties: { id: p.id, estado: p.conPropuesta || p.cifras ? 'propuesta' : 'borrador', etapa: p.etapa ?? (p.cifras ? 3 : p.punto_equipo ? 1 : 0), cultivo_id: p.cultivo_id ?? null }, geometry: { type: 'Point', coordinates: centro } })
    // Un pozo por ZONA (antes solo el de la zona 1: con dos infraestructuras, la segunda no salía).
    const zs = pozosDeParcela(p)
    for (const [numero, q] of zs) if (q) pozos.push({ type: 'Feature', properties: { id: p.id, numero, zonas: zs.length }, geometry: { type: 'Point', coordinates: q } })
  }
  return { parcelas: { type: 'FeatureCollection', features: pol }, pozos: { type: 'FeatureCollection', features: pozos }, puntos: { type: 'FeatureCollection', features: puntos } }
}

/** La caja que encierra unas parcelas, para encuadrarlas. */
export function cajaDe(parcelas) {
  let a = [180, 90], b = [-180, -90]
  for (const p of parcelas ?? []) for (const q of p.vertices ?? []) {
    const [x, y] = Array.isArray(q) ? q : [q.lng, q.lat]
    a = [Math.min(a[0], x), Math.min(a[1], y)]; b = [Math.max(b[0], x), Math.max(b[1], y)]
  }
  return a[0] <= b[0] ? [a, b] : null
}
