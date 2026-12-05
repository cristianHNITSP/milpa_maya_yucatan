import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { DibujoTierra, IconoCultivo, hayDibujoTierra } from '@/simdes/dibujosCampo'
import { rotulosDeCultivos } from '@/mapa/rotulosCultivo'
import { useTierras } from '@/lib/tierras'
import { Recorrido, guiaVista, marcarGuiaVista } from '@/simdes/Recorrido'
import { Marcado } from '@/simdes/Marcado'
import { GestoGuia, GestoModo } from '@/simdes/GestoGuia'
import { useModoEntrada } from '@/lib/modoEntrada'
import { Ilustracion } from '@/simdes/Ilustracion'
import { rutaGenerica } from '@/lib/ilustraciones'
import { avisosDelCalculo, costosPorPartida } from '@/lib/propuesta'
import { cloneElement } from 'react'
import { AnimatePresence, animate, motion, useDragControls, useMotionValue, useTransform, useIsPresent, useReducedMotion, useVelocity } from 'motion/react'
import { CalendarRangeIcon, CloudRainIcon, DropletsIcon, Grid3x3Icon, SprayCanIcon, SunIcon } from 'lucide-react'
import { PanelRightCloseIcon, PanelRightOpenIcon } from 'lucide-react'
import { FlagIcon, WalletIcon, AlertTriangleIcon, ArrowLeftIcon, ArrowRightIcon, CheckIcon, ChevronDownIcon, ChevronUpIcon, CompassIcon, EraserIcon, InfoIcon, MapPinIcon, PaintRollerIcon, PanelLeftOpenIcon, PlusIcon, RotateCcwIcon, ScissorsIcon, SearchIcon, Trash2Icon, Undo2Icon, XIcon } from 'lucide-react'
import { DropletButton } from '@/components/devl/droplet-button'
import { LiquidProgress } from '@/components/devl/liquid-progress'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { Odometer } from '@/components/devl/odometer'
import { ConnectorSearch } from '@/components/devl/connector-search'
import { SkeletonSweep, SkeletonSweepBlock } from '@/components/devl/skeleton-sweep'
import { CajonMapa } from '@/mapa/CajonMapa'
import { useGestoCerrar } from '@/lib/gestoCerrar'
import { apiFetch } from '@/lib/apiCliente'
import { avisoError, avisoInfo, avisoOk, mensajeDeError } from '@/lib/avisos'
import { useAuth } from '@/lib/sesion'
import { EsperaCalculo } from '@/simdes/EsperaCalculo'
import { CreditGauge } from '@/components/devl/credit-gauge'
import { Energia } from '@/vistas/DetalleParcela'
import { confirmar } from '@/lib/confirmar'
import { avisarLocal } from '@/lib/hub'
import { calcularParcela, guardarPropuesta, useMisParcelas, verParcelasParaBorrar } from '@/lib/misParcelas'
import { useDatos } from '@/lib/panel'
import { cn } from '@/lib/utils'
import { useMotivo } from '@/lib/motivo'
import { buscarLugares } from '@/mapa/Buscador'
import { MapaVivo } from '@/mapa/MapaVivo'
import { HAY_WEBGL } from '@/mapa/webgl'
import { BotonMapa, ColumnaMapa, botonMapa, botonesMapa } from '@/mapa/Brujula'
import { APRIETA, BROTE, resortes } from '@/lib/resortes'
import { GrupoLiquido } from '@/simdes/GrupoLiquido'
import { AnilloMapa, LenteMapa } from '@/simdes/LenteMapa'
import { IndicadorGiro } from '@/mapa/IndicadorGiro'
import { crearMalla } from '@/mapa/mallaEscala'
import { PastillaCuadro } from '@/vistas/asistente/PastillaCuadro'
import { Leyenda, PESTANAS_NIVELES, deLugar, deParcela, grupoIdEnBase, usePestanasQueQuepan } from '@/vistas/Mapa'
import { LeyendaViva } from '@/simdes/LeyendaViva'
import { Creditos } from '@/mapa/Creditos'
import { mesDe } from '@/mapa/clima'
import { useVista } from '@/mapa/vista'
import { colorDeZona, pozosDeParcela, zonaDeCeldas } from '@/lib/zonaColor'
import { PanelCapas } from '@/mapa/PanelCapas'
import { usePreferencias } from '@/lib/preferencias'
import { pointInFeature, pointInRing, recortePoligono } from '@/mapa/geo'
import fronteraYucatan from '@/mapa/yucatan-frontera.json'
import { RUMBOS_POZO, equipoGeo, pozoADistancia } from '@/mapa/planPozo'
import { DropletRing } from '@/components/devl/droplet-ring'
import { asentar, reanimar, chinchetaCultivo, chinchetaEsquina, chinchetaPozo, pastillaMedida, soltarConDosDedos } from '@/mapa/marcaParcela'
import { redDeConduccion } from '@/mapa/redConduccion'
import { GRUPOS_TAMANO_PARCELA, MAX_MECATES_PARCELA, PRESETS_TAMANO_PARCELA, areaPoligonoM2, rectanguloDesdeCentro, rotarVertices, anguloDominante, centroDe, distanciaM, mecatesDe, metrosPorGradoLat, metrosPorGradoLng, perimetroM, seCruza, textoArea, mecatesHumano } from '@/mapa/mecates'
import { colorDe, maplibregl } from '@/mapa/motor'
import { CapaTrazo3D } from '@/mapa/trazoCapa3d'
import { PRESETS_PARTICION, celdasMecate, claveDeCelda, hojasVisibles, microceldasBorde, normalizarExpandidas, subdividirCelda } from '@/mapa/rejillaMecates'
import { Hojita } from '@/simdes/Hojita'

// Lo plano del asistente (rejilla, malla, trazo) va DEBAJO de la primera capa 3D del estilo: MapLibre pinta
// encima de todo lo 3D lo plano que va después de ella. Antes se anclaba a los árboles, que ahora van tras
// los puentes y edificios 3D (estilo.js): la cuadrícula salía encima de los puentes.
const CAPAS_3D = ['c-muelles', 'edificios-3d', 'ciudad3d-puentes-3d', 'arboles-3d']
function bajoLo3d(map) {
  const orden = (map.getStyle?.()?.layers ?? []).map((l) => l.id)
  const primera = CAPAS_3D.filter((id) => orden.includes(id)).sort((a, b) => orden.indexOf(a) - orden.indexOf(b))[0]
  return primera ?? (map.getLayer('orilla') ? 'orilla' : undefined)
}
import { PanelZonas, ResumenZonas, ZonasEnMapa, useReacomodoEquipo, useZonas } from '@/vistas/asistente/Zonas'

/**
 * Nueva parcela, DE VERDAD: los cinco pasos de NuevaParcelaModal.jsx sobre el
 * mapa real (la foto de satélite). 1) marcar las esquinas tocando el mapa
 * (arrastrarlas las mueve); 2) pintar los mecates de 20 × 20 m con cada
 * cultivo del catálogo (un dedo pinta, dos mueven); 3) cómo se riega cada
 * cultivo (y cada cuánto van los goteros, si hay goteo); 4) el pozo,
 * obligatorio: un toque en el mapa o qué tan lejos y hacia dónde; 5) nombre,
 * municipio y temporada. Guardar crea la parcela con POST /api/gis/parcelas
 * (mismo cuerpo que el asistente viejo, ver guardarDeVerdad ahí).
 */
const PASOS = ['Marca las esquinas', 'Qué siembras', 'Cómo riegas', 'Marca tu pozo', 'Datos de la parcela']
const DISTANCIAS = [
  [15, 'Pegado a la parcela', 'El pozo está en la orilla del terreno o a unos pasos.'],
  [30, 'Cerca', 'Se llega caminando en menos de un minuto, sin cruzar otro terreno.'],
  [60, 'A media distancia', 'Como una cuadra. Ya se nota el tendido de manguera.'],
  [120, 'Lejos', 'Más de una cuadra. Hace falta bastante manguera y se pierde presión.'],
  [250, 'Muy lejos', 'El pozo está en otro predio o al final del camino.'],
]
const ZOOM_TRAZO = 15 // más lejos, un toque no puede caer en la esquina de una milpa
const VACIO = { type: 'FeatureCollection', features: [] }
// El vidrio de lo que flota sobre el mapa: el mismo del Dock de devl (components/devl/magnify-dock.jsx).
// Lo que flota sobre el mapa es vidrio del tema (`np-vidrio`, index.css): deja ver la foto; en oscuro ya no es una losa negra.
const FLOTANTE = 'np-vidrio np-vidrio--desenfoque pointer-events-auto relative flex items-center gap-2 rounded-2xl p-1.5'

// ── Geometría en metros locales (x al este, y al norte) alrededor de un punto ──
const enLocal = ([lng0, lat0]) => {
  const mx = metrosPorGradoLng(lat0), my = metrosPorGradoLat(lat0)
  return { a: ([lng, lat]) => [(lng - lng0) * mx, (lat - lat0) * my], b: ([x, y]) => [lng0 + x / mx, lat0 + y / my] }
}
/** La orilla más cercana a un punto: dónde llega la tubería y cuánto mide. Dentro de la parcela, 0. */
function bordeMasCercano(vertices, punto) {
  if (pointInRing(punto[0], punto[1], vertices)) return { q: punto, d: 0 }
  const L = enLocal(punto), P = vertices.map(L.a)
  let mejor = null
  P.forEach((a, i) => {
    const b = P[(i + 1) % P.length], dx = b[0] - a[0], dy = b[1] - a[1]
    const t = Math.max(0, Math.min(1, (-a[0] * dx - a[1] * dy) / (dx * dx + dy * dy || 1)))
    const q = [a[0] + t * dx, a[1] + t * dy], d = Math.hypot(q[0], q[1])
    if (!mejor || d < mejor.d) mejor = { q: L.b(q), d, i }
  })
  return mejor
}
/** El hilo de la siguiente esquina: de la última al puntero y de vuelta a la 1; con la parcela cerrada, por la
 *  orilla donde entraría. `null` si el puntero está dentro. Lo usan el mapa completo y el básico (LienzoBasico). */
function hiloDeGuia(vs, p) {
  if (vs.length >= 3) {
    if (pointInRing(p[0], p[1], vs)) return null
    const { i } = bordeMasCercano(vs, p)
    return [vs[i], p, vs[(i + 1) % vs.length]]
  }
  return vs.length === 2 ? [vs[1], p, vs[0]] : [vs[0], p]
}
/** Tocar el mapa en el paso 1: las esquinas con la nueva, o null si el toque cayó dentro de la parcela ya
 *  cerrada (ahí tocar es agarrarla, no otra esquina). Ya cerrada, la nueva entra en la orilla más
 *  cercana (antes iba al final y la orilla de cierre cruzaba la parcela). Lo usan los dos lienzos. */
function esquinaNueva(vs, ll) {
  if (vs.length < 3) return [...vs, ll]
  if (pointInRing(ll[0], ll[1], vs)) return null
  const { i } = bordeMasCercano(vs, ll)
  return [...vs.slice(0, i + 1), ll, ...vs.slice(i + 1)]
}
// Sin WebGL, el trazado va sobre el mapa básico en 2D (Leaflet): solo lo descarga quien lo necesita.
const LienzoBasicoPerezoso = lazy(() => import('@/vistas/asistente/LienzoBasico'))
const LienzoBasico = (props) => <Suspense fallback={null}><LienzoBasicoPerezoso {...props} /></Suspense>
/** El pozo a `metros` de la orilla, hacia el rumbo dado (grados, 0 = norte). */
/** Los mecates de un trazo: los de 20 × 20 y los pedacitos del borde (igual que el asistente viejo). */
// La rejilla va ALINEADA a los lados de la parcela (`anguloDominante`, el «ajustar rejilla» del
// asistente viejo): al girar la parcela, sus mecates giran con ella. El servidor guarda el mismo
// ángulo (rejilla_meta.angulo), así que lo que se pinta aquí es lo que se calcula allá.
function rejillaDe(vertices, expandidas = {}, angulo = 0) {
  if (vertices.length < 3 || seCruza(vertices)) return []
  const completas = celdasMecate(vertices, vertices[0], angulo)
  const base = [...completas, ...microceldasBorde(vertices, vertices[0], new Set(completas.map((c) => c.clave)), angulo)]
  // Los mecates partidos a mano (`expandidas`, {clave: tipo}) se reemplazan por sus pedazos.
  return hojasVisibles(base, expandidas)
}
// El ángulo de la rejilla de un trazo nuevo o tocado (alineada a sus lados).
const anguloAuto = (vs) => { const a = vs.length >= 3 ? anguloDominante(vs) : 0; return Math.abs(a) < 1e-6 ? 0 : a }

// Lo que se dibuja del trazo, igual desde el estado que en vivo mientras se arrastra: el contorno
// (las esquinas son chinchetas del DOM) y los mecates. En el paso 1, ver pintarYa.
function geoTrazo(vs) {
  if (vs.length < 2) return VACIO
  const anillo = vs.length >= 3 ? [...vs, vs[0]] : vs
  return { type: 'Feature', properties: {}, geometry: vs.length >= 3 ? { type: 'Polygon', coordinates: [anillo] } : { type: 'LineString', coordinates: anillo } }
}
function geoCeldas(rejilla, vigentes, cultivoDe, sinTuberia) {
  return { type: 'FeatureCollection', features: rejilla.map((c) => {
    const v = vigentes[c.clave]
    // Sin tubería (quitada a mano): en gris; es una elección, no un error.
    const color = v && sinTuberia?.has(c.clave) ? colorDe('var(--muted-foreground)') : v ? cultivoDe(v)?.color ?? 'rgb(255,255,255)' : null
    return { type: 'Feature', properties: color ? { color, sinTubo: Boolean(v && sinTuberia?.has(c.clave)) } : {}, geometry: { type: 'Polygon', coordinates: [[...c.esquinas, c.esquinas[0]]] } }
  }) }
}

// Paneo de MapLibre solo con DOS dedos (con uno se pinta); `_touchPan` es interno de MapLibre 5,
// el mismo truco de PintorMecates.jsx. Sin él, dos dedos siguen acercando y girando.
function panearConDosDedos(map, si) {
  const tp = map?.dragPan?._touchPan
  if (!tp) return
  if (si) { tp._shouldBePrevented = (n) => n < 2; tp.enable() } else { delete tp._shouldBePrevented; tp.disable() }
}

// ¿Se encima con alguna parcela tuya? (la misma regla que el servidor, gis/traslape.py, para avisar
// antes de guardar): un vértice dentro de la otra, o dos orillas que se cruzan.
const cruzan = (a, b, c, d) => {
  const o = (p, q, r) => Math.sign((q[1] - p[1]) * (r[0] - q[0]) - (q[0] - p[0]) * (r[1] - q[1]))
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b)
}
function encimadaCon(vertices, parcelas) {
  if (vertices.length < 3) return null
  for (const p of parcelas ?? []) {
    const otra = (p.vertices ?? []).map((q) => (Array.isArray(q) ? q : [q.lng, q.lat]))
    if (otra.length < 3) continue
    if (vertices.some(([x, y]) => pointInRing(x, y, otra)) || otra.some(([x, y]) => pointInRing(x, y, vertices))) return p
    for (let i = 0; i < vertices.length; i++) for (let j = 0; j < otra.length; j++) {
      if (cruzan(vertices[i], vertices[(i + 1) % vertices.length], otra[j], otra[(j + 1) % otra.length])) return p
    }
  }
  return null
}

// El recorte (clip-path) con la forma y el lugar del botón «Nueva parcela» que se ve, para crecer
// desde él. null si no hay ninguno a la vista.
const origenVisible = () => [...document.querySelectorAll('[data-origen-nueva]')].find((e) => e.getBoundingClientRect().width > 0)
// Al terminar de volver, el botón recibe la pantalla: se aplasta un instante y rebota («aquí regresó»). `scale` suelto
// (no transform): no pelea con el prensado de motion. Con «reducir movimiento», nada.
function recibeElOrigen() {
  if (typeof document === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  origenVisible()?.animate?.([{ scale: '1 1' }, { scale: '1.12 0.88', offset: 0.3 }, { scale: '0.97 1.05', offset: 0.62 }, { scale: '1 1' }], { duration: 440, easing: 'ease-out' })
}
function recorteDelOrigen() {
  if (typeof document === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches) return null // reducir movimiento: un fundido
  const el = origenVisible()
  if (!el) return null
  const r = el.getBoundingClientRect(), cs = getComputedStyle(el)
  const radio = cs.borderTopLeftRadius.endsWith('%') ? (parseFloat(cs.borderTopLeftRadius) / 100) * r.width : Math.min(parseFloat(cs.borderTopLeftRadius) || 0, r.height / 2)
  return { clipPath: `inset(${r.top}px ${innerWidth - r.right}px ${innerHeight - r.bottom}px ${r.left}px round ${radio}px)`, opacity: 1 }
}

// La trama de «aquí no se puede» (de la versión anterior, components/MapView.jsx): rayas
// diagonales rojas sobre un velo rojo tenue; se lee como PROHIBIDO sin depender solo del color.
function mallaProhibida(rojo) {
  const lado = 24, lienzo = document.createElement('canvas')
  lienzo.width = lado; lienzo.height = lado
  const g = lienzo.getContext('2d')
  g.fillStyle = rojo; g.globalAlpha = 0.28; g.fillRect(0, 0, lado, lado)
  g.globalAlpha = 0.95; g.strokeStyle = rojo; g.lineWidth = 4; g.lineCap = 'square'
  for (const d of [-lado, 0, lado]) { g.beginPath(); g.moveTo(d, lado); g.lineTo(d + lado, 0); g.stroke() }
  const { data } = g.getImageData(0, 0, lado, lado)
  return { width: lado, height: lado, data: new Uint8Array(data.buffer) }
}

const traerCatalogos = async () => {
  const [c, m, g, t] = await Promise.all([
    apiFetch('/api/parcelas/cultivos'), apiFetch('/api/parcelas/metodos-riego'),
    apiFetch('/api/parcelas/separaciones-preset?eje=entre_goteros'), apiFetch('/api/parcelas/temporadas-siembra'),
  ])
  return { cultivos: c.cultivos ?? [], metodos: m.metodos_riego ?? [], goteros: g.separaciones ?? [], temporadas: t.temporadas ?? [] }
}

export default function NuevaParcela({ abierta, onCerrar, movil, verParcela, editar = null }) {
  const cat = useDatos(traerCatalogos, [])
  const { datos: mis } = useMisParcelas()
  const [paso, setPaso] = useState(1)
  const [dir, setDir] = useState(1)
  const [vertices, setVertices] = useState([])
  const [celdas, setCeldas] = useState({}) // {clave: cultivoId}, solo lo pintado
  const [expandidas, setExpandidas] = useState({}) // {clave: tipo}: mecates partidos a mano
  const [cultivo, setCultivo] = useState(null)
  const [riego, setRiego] = useState({}) // {cultivoId: metodoId}
  const [gotero, setGotero] = useState(null)
  const [tierra, setTierra] = useState('auto') // textura_suelo_id; «auto» = la estima el mapa de suelos
  // «Quitar tubería» (CuadriculaPozo de la app anterior): mecates sembrados a los que este pozo NO
  // les tiende tubo («este lo riego a mano»). Viven en la red de conducción (`sin_tuberia`).
  const [sinTuberia, setSinTuberia] = useState(() => new Set())
  const [quitandoTubo, setQuitandoTubo] = useState(false)
  const [pozo, setPozo] = useState(null)
  const [distancia, setDistancia] = useState(null)
  const [nombre, setNombre] = useState('')
  const [temporada, setTemporada] = useState(null)
  const [municipio, setMunicipio] = useState(undefined) // undefined = buscando; null = fuera de Yucatán
  const [guardando, setGuardando] = useState(false)
  const [guardada, setGuardada] = useState(null)
  const mapaRef = useRef(null)
  const raizRef = useRef(null)
  useApartarPanelRendimiento(raizRef, abierta)
  // Lo que se ve del mapa: la MISMA vista viva del mapa grande (mapa/vista.js), menos lo que estorba al
  // trazar. Cambiar la base o las capas aquí las cambia allá al instante, y al revés.
  const [vistaMapa] = useVista()
  const base = vistaMapa.capa
  const datosMapa = vistaMapa.datos
  const grupos = useMemo(() => vistaMapa.grupos.filter((g) => !NO_AL_TRAZAR.includes(g)), [vistaMapa.grupos])
  const [{ mapaIndustrial: industrial, consejos }] = usePreferencias()
  const [tapadoAbajo, setTapadoAbajo] = useState(16) // px que tapa la hoja del teléfono (para la regla)

  const cultivos = cat.datos?.cultivos ?? []
  const metodos = cat.datos?.metodos ?? []
  const cultivoDe = useMemo(() => { const m = new Map(cultivos.map((c) => [c.id, c])); return (id) => m.get(id) }, [cultivos])
  useEffect(() => { if (!cultivo && cultivos.length) setCultivo(cultivos[0].id) }, [cultivos, cultivo])
  useEffect(() => { if (gotero == null && cat.datos?.goteros?.length) setGotero((cat.datos.goteros.find((g) => g.clave === 'goteros_30') ?? cat.datos.goteros[0]).id) }, [cat.datos, gotero])

  // ── Lo que sale del trazo ──
  const cruza = vertices.length >= 4 && seCruza(vertices)
  const area = vertices.length >= 3 ? areaPoligonoM2(vertices) : 0
  const orilla = vertices.length >= 2 ? perimetroM([...vertices, vertices[0]]) : 0
  const enorme = mecatesDe(area) > MAX_MECATES_PARCELA
  // Editando: el ángulo GUARDADO de su rejilla mientras el trazo sea el mismo que se cargó (si no, las
  // claves de los mecates pintados no coincidirían); tocado el trazo, el automático.
  const cargada = useRef(null) // { vertices, firma } de la parcela que se editó
  const anguloRejilla = useMemo(() => {
    if (cargada.current && vertices === cargada.current.vertices) return cargada.current.angulo
    return anguloAuto(vertices)
  }, [vertices])
  const rejilla = useMemo(() => (enorme ? [] : rejillaDe(vertices, expandidas, anguloRejilla)), [vertices, enorme, expandidas, anguloRejilla])
  const porClave = useMemo(() => new Map(rejilla.map((c) => [c.clave, c])), [rejilla])
  // Lo pintado que sigue cayendo en la rejilla de AHORA (mover una esquina cambia los mecates).
  const vigentes = useMemo(() => Object.fromEntries(Object.entries(celdas).filter(([k]) => porClave.has(k))), [celdas, porClave])
  const usados = [...new Set(Object.values(vigentes))]
  // En mecates DE VERDAD (área / 400 m²): los pedacitos del borde suman lo que miden, no uno entero.
  const m2De = useMemo(() => new Map(rejilla.map((c) => [c.clave, areaPoligonoM2(c.esquinas)])), [rejilla])
  const cuantos = (id) => Math.round(Object.entries(vigentes).reduce((a, [k, v]) => a + (v === id ? m2De.get(k) : 0), 0) / 40) / 10
  const tubo = pozo && vertices.length >= 3 ? bordeMasCercano(vertices, pozo) : null
  // La vista previa del asistente viejo (CuadriculaPozo): la RED de tubería que llega a cada mecate
  // sembrado (gemela del motor, mapa/redConduccion.js) y el equipo: bomba en el pozo, controlador y
  // paneles a 20 m hacia fuera (mapa/planPozo.js). Los paneles se orientan arrastrándolos.
  const [orientacion, setOrientacion] = useState(null) // grados; null = hacia fuera de la orilla más cercana
  const sembradas = useMemo(() => new Set(rejilla.filter((c) => vigentes[c.clave] && vigentes[c.clave] !== 'sin-usar').map((c) => c.clave)), [rejilla, vigentes])
  // Las zonas de riego (vistas/asistente/Zonas.jsx): qué zona se edita y de qué zona es cada mecate.
  const zonas = useZonas({ abierta, editar, paso, rejilla, sembradas, pozo, setPozo, orientacion, setOrientacion, sinTuberia, setSinTuberia, setQuitandoTubo, setDistancia,
    redPara: (sem, pz) => { const b = vertices.length >= 3 ? bordeMasCercano(vertices, pz) : null; try { return redDeConduccion({ celdas: rejilla, sembradas: sem, pozo: pz, entrada: b?.d ? b.q : null }) } catch { return null } } })
  const { activa: zonaEd, zonaDeCelda } = zonas
  const regadas = useMemo(() => new Set([...sembradas].filter((k) => !sinTuberia.has(k) && (zonaDeCelda[k] ?? 1) === zonaEd)), [sembradas, sinTuberia, zonaDeCelda, zonaEd])
  const red = useMemo(() => {
    if (!pozo || !regadas.size) return null
    try { return redDeConduccion({ celdas: rejilla, sembradas: regadas, pozo, entrada: tubo?.d ? tubo.q : null }) } catch { return null }
  }, [rejilla, regadas, pozo, tubo])
  const alternarTubo = (ll) => {
    const celda = rejilla.find((c) => pointInRing(ll[0], ll[1], c.esquinas))
    if (!celda) { avisoInfo('Ahí no hay ningún mecate. Toca uno de los cuadros del trazo.'); return }
    if (!sembradas.has(celda.clave)) { avisoInfo('Ese mecate no está sembrado, así que no le llega tubería.'); return }
    const nombre = cultivoDe(vigentes[celda.clave])?.nombre ?? 'cultivo'
    const quitar = !sinTuberia.has(celda.clave)
    const cambiar = () => setSinTuberia((s) => { const n = new Set(s); if (n.has(celda.clave)) n.delete(celda.clave); else n.add(celda.clave); return n })
    cambiar()
    navigator.vibrate?.(8)
    avisoOk(quitar ? `Sin tubería: este mecate de ${nombre} ya no lo riega la bomba.` : `Tubería devuelta al mecate de ${nombre}.`, { accion: { label: 'Deshacer', onClick: cambiar } })
  }
  const equipo = useMemo(() => equipoGeo(vertices, pozo, orientacion), [vertices, pozo, orientacion])
  const metodoDe = (id) => metodos.find((m) => m.id === id)
  const hayGoteo = usados.some((u) => metodoDe(riego[u])?.clave === 'goteo')

  // El riego sugerido de cada cultivo que se va pintando (se puede cambiar en el paso 3).
  useEffect(() => {
    const faltan = usados.filter((u) => riego[u] == null && cultivoDe(u)?.metodo_riego_sugerido_id)
    if (faltan.length) setRiego((r) => ({ ...r, ...Object.fromEntries(faltan.map((u) => [u, cultivoDe(u).metodo_riego_sugerido_id])) }))
  }, [usados.join(','), cultivos]) // eslint-disable-line react-hooks/exhaustive-deps

  // ¿Cae sobre la ciudad? La misma regla que al guardar (gis/suelo_urbano.py), preguntada al marcar.
  // La respuesta lleva la CLAVE del trazo que se revisó: una respuesta vieja (o ninguna todavía) no
  // vale para el trazo de ahora, y mientras tanto «Continuar» espera (antes, un toque rápido tras
  // mover una esquina pasaba con la revisión del trazo anterior).
  const claveTrazo = vertices.length >= 3 && !cruza && !enorme ? JSON.stringify(vertices) : null
  const [sueloCrudo, setSuelo] = useState({ estado: 'nada' })
  const suelo = useMemo(() => (!claveTrazo ? { estado: 'nada' } : sueloCrudo.clave === claveTrazo ? sueloCrudo : { estado: 'revisando', avisos: sueloCrudo.avisos ?? [] }), [claveTrazo, sueloCrudo])
  useEffect(() => {
    if (!claveTrazo) return undefined
    let vivo = true
    const t = setTimeout(() => {
      apiFetch('/api/gis/parcelas/validar-suelo', { method: 'POST', body: JSON.stringify({ geometry: { type: 'Polygon', coordinates: [[...vertices, vertices[0]]] } }) })
        .then((r) => vivo && setSuelo(r.ok ? { clave: claveTrazo, estado: 'bien', avisos: r.avisos ?? [] } : { clave: claveTrazo, estado: 'mal', mensaje: r.error ?? 'Ese trazo cae sobre calles o casas.', texto: r.texto, motivo: r.motivo, zonas: r.zonas ?? null, avisos: r.avisos ?? [] }))
        // Sin respuesta (sin red) no se frena aquí: el servidor lo vuelve a revisar al guardar y
        // rechaza lo que no se puede, así que no hay forma de colarlo.
        .catch(() => vivo && setSuelo({ clave: claveTrazo, estado: 'sin-red' }))
    }, 600)
    return () => { vivo = false; clearTimeout(t) }
  }, [claveTrazo]) // eslint-disable-line react-hooks/exhaustive-deps

  // Lo que el sitio dice de donde irá el POZO (gis/sitio.py: agua cerca, casas, pendiente…), como lo
  // hacía la versión anterior. Hojita lo dice; no impide nada.
  const [avisosPozo, setAvisosPozo] = useState([])
  useEffect(() => {
    if (!pozo) { setAvisosPozo([]); return undefined }
    let vivo = true
    const t = setTimeout(() => apiFetch('/api/gis/pozo/avisos-sitio', { method: 'POST', body: JSON.stringify({ lng: pozo[0], lat: pozo[1] }) })
      .then((r) => vivo && setAvisosPozo(r?.avisos ?? [])).catch(() => vivo && setAvisosPozo([])), 400)
    return () => { vivo = false; clearTimeout(t) }
  }, [pozo])

  // Marcar el pozo con las MISMAS reglas que la versión anterior (CuadriculaPozo.jsx, evaluarYFijar):
  // fuera de Yucatán no; sobre un mecate sembrado se pregunta («si tu pozo está de verdad ahí, se
  // marca igual: es un hecho del terreno»); en agua o humedal no se puede seguir (lo dice el sitio,
  // abajo). Devuelve si quedó, para que el marcador arrastrado regrese si no.
  const [fueraPozo, setFueraPozo] = useState(null)
  const intentarPozo = async (pt) => {
    if (!pointInFeature(pt[0], pt[1], fronteraYucatan)) { setFueraPozo('Ahí ya no es Yucatán: toca un punto dentro del estado.'); return false }
    const celda = rejilla.find((c) => pointInRing(pt[0], pt[1], c.esquinas))
    const sembrado = celda && vigentes[celda.clave] && vigentes[celda.clave] !== 'sin-usar'
    if (sembrado && !(await confirmar({ titulo: 'Ahí ya sembraste', descripcion: `Ese punto cae sobre un mecate de ${cultivoDe(vigentes[celda.clave])?.nombre ?? 'cultivo'}. Si tu pozo está de verdad ahí, se marca igual: es un hecho del terreno.`, confirmar: 'Mi pozo sí está ahí', cancelar: 'Elegir otro punto' }))) return false
    setFueraPozo(null); setPozo(pt); setDistancia(null)
    return true
  }
  const pozoEnAgua = avisosPozo.some((a) => a.clave === 'agua')

  // El municipio, por dónde quedó el centro del trazo.
  useEffect(() => {
    if (paso !== 5 || vertices.length < 3) return undefined
    let vivo = true
    const [lng, lat] = centroDe(vertices)
    setMunicipio(undefined)
    apiFetch(`/api/gis/municipio-en?lat=${lat}&lng=${lng}`).then((r) => vivo && setMunicipio(r.municipio ?? null)).catch(() => vivo && setMunicipio(null))
    return () => { vivo = false }
  }, [paso, vertices])

  // EDITAR una parcela que ya existe (desde su detalle en Mis parcelas): se abre con todo lo suyo, en
  // el paso que se pidió (trazo, cultivos, riego o pozo) y al final se guarda con PATCH.
  useEffect(() => {
    if (!abierta || !editar?.p) return
    const p = editar.p
    const vs = (p.vertices ?? []).map((q) => (Array.isArray(q) ? q : [q.lng, q.lat]))
    const pintadas = Object.fromEntries(Object.entries(p.celdas ?? {}).filter(([, c]) => c?.cultivo_id != null).map(([k, c]) => [k, c.cultivo_id]))
    const exp = normalizarExpandidas(p.rejilla_meta?.expandidas)
    cargada.current = { vertices: vs, angulo: p.rejilla_meta?.angulo ?? 0, firma: JSON.stringify([vs, pintadas, exp]) }
    setVertices(vs); setCeldas(pintadas); setExpandidas(exp)
    setRiego(Object.fromEntries(Object.entries(p.overrides_cultivo ?? {}).filter(([, o]) => o?.metodo_riego_id).map(([cid, o]) => [Number(cid), o.metodo_riego_id])))
    setGotero(p.gotero_preset_id ?? null)
    // El pozo de la zona que se edita (la 1 es la parcela misma).
    const z = (p.zonas ?? []).find((x) => x.numero === (editar.zona ?? 1)) ?? { punto_equipo: p.punto_equipo, orientacion_equipo_grados: p.orientacion_equipo_grados, red_conduccion: p.red_conduccion }
    setPozo(Array.isArray(z.punto_equipo) ? z.punto_equipo : null); setOrientacion(z.orientacion_equipo_grados ?? null); setDistancia(null)
    const sinT = new Set(z.red_conduccion?.sin_tuberia ?? [])
    setSinTuberia(sinT); setQuitandoTubo(false); cargada.current.sinTuberia = JSON.stringify([...(((p.zonas ?? []).find((x) => x.numero === 1) ?? p).red_conduccion?.sin_tuberia ?? [])].sort())
    setTierra(p.textura_suelo_id ?? 'auto')
    setNombre(p.nombre ?? ''); setTemporada(p.temporada_siembra_id ?? null)
    setGuardada(null); setGuardando(false); setPaso(editar.paso ?? 1)
  }, [abierta, editar]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!editar) cargada.current = null }, [editar])
  // Después de editar, «Nueva parcela» abre VACÍO (no con la parcela que se editó).
  const veniaDeEditar = useRef(false)
  useEffect(() => {
    if (!abierta) return
    if (editar?.p) { veniaDeEditar.current = true; return }
    if (veniaDeEditar.current) { veniaDeEditar.current = false; reiniciar() }
  }, [abierta, editar]) // eslint-disable-line react-hooks/exhaustive-deps

  // Cerrado DESPUÉS de guardar: la próxima vez abre vacío (antes volvía a «Parcela guardada», reportado).
  useEffect(() => { if (!abierta && guardada && !editar?.p) reiniciar() }, [abierta]) // eslint-disable-line react-hooks/exhaustive-deps
  const reiniciar = () => { zonas.reiniciar(); setSinTuberia(new Set()); setQuitandoTubo(false); setTierra('auto'); setPaso(1); setVertices([]); setCeldas({}); setExpandidas({}); setRiego({}); setPozo(null); setOrientacion(null); setDistancia(null); setNombre(''); setTemporada(null); setGuardada(null); setGuardando(false); setGuiando(false) }
  const hayTrabajo = vertices.length > 0 && !guardada
  const salir = async () => {
    if (guardando) return
    if (hayTrabajo && !(await confirmar({ titulo: '¿Salir sin guardar?', descripcion: 'Se pierde lo que marcaste de esta parcela.', confirmar: 'Salir', peligro: true }))) return
    onCerrar()
  }
  // Abierto: la página de atrás NO se desplaza. En iOS, con dos contenedores con scroll a la vez,
  // el gesto se iba al de atrás al llegar a la orilla de la hoja y parecía que la hoja no respondía.
  useEffect(() => {
    if (!abierta) return undefined
    document.documentElement.classList.add('np-abierta')
    return () => document.documentElement.classList.remove('np-abierta')
  }, [abierta])
  useEffect(() => {
    if (!abierta) return undefined
    const k = (e) => { if (e.key === 'Escape' && !document.querySelector('[data-confirmar]')) salir() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  })

  // Sin contar a ELLA MISMA (la que se edita o la que se acaba de guardar): si no, la parcela entera
  // salía en rojo latiendo, «encimada» consigo misma (reportado: «para mí rojo significa que algo salió mal»).
  const propiaId = editar?.p?.id ?? guardada?.id ?? null
  const encimada = useMemo(() => encimadaCon(vertices, (mis?.parcelas ?? []).filter((q) => q.id !== propiaId)), [vertices, mis, propiaId])
  // En ROJO lo que se pisa con otra parcela tuya (pedido: «avisa pero no lo marca en rojo»), igual que
  // calles o agua: el recorte de las dos.
  // ── La zona del equipo, validada como el trazo (backend/app/gis/recinto_equipo.py) ──
  // El recinto de cada zona con pozo (el mismo que se dibuja: mapa/planPozo.js) no puede encimarse
  // con otra parcela tuya ni caer en calles, casas o agua, y su pozo no va en agua. Lo dice el
  // servidor, con la misma regla con la que rechaza al guardar; la respuesta vale solo para los
  // pozos y rumbos que se le preguntaron (`clave`), y mientras llega «Continuar» espera.
  const equipos = zonas.numeros.map((n) => ({ numero: n, ...zonas.datosDe(n) })).filter((z) => z.pozo)
    .map((z) => ({ numero: z.numero, punto_equipo: z.pozo, orientacion_equipo_grados: z.orientacion ?? null }))
  const claveEquipo = paso >= 4 && claveTrazo && equipos.length ? JSON.stringify([claveTrazo, propiaId, equipos]) : null
  const [equipoCrudo, setEquipoVal] = useState({ estado: 'nada' })
  const equipoVal = useMemo(() => (!claveEquipo ? { estado: 'nada' } : equipoCrudo.clave === claveEquipo ? equipoCrudo : { estado: 'revisando' }), [claveEquipo, equipoCrudo])
  useEffect(() => {
    if (!claveEquipo) return undefined
    let vivo = true
    const t = setTimeout(() => {
      apiFetch('/api/gis/parcelas/validar-equipo', { method: 'POST', body: JSON.stringify({ geometry: { type: 'Polygon', coordinates: [[...vertices, vertices[0]]] }, parcela_id: propiaId, equipos }) })
        .then((r) => vivo && setEquipoVal({ clave: claveEquipo, estado: r.ok ? 'bien' : 'mal', conflictos: r.conflictos ?? [] }))
        // Sin red no se frena aquí: el servidor vuelve a revisar al guardar y rechaza lo que no va.
        .catch(() => vivo && setEquipoVal({ clave: claveEquipo, estado: 'sin-red' }))
    }, 400)
    return () => { vivo = false; clearTimeout(t) }
  }, [claveEquipo]) // eslint-disable-line react-hooks/exhaustive-deps
  const conflictosEquipo = equipoVal.estado === 'mal' ? equipoVal.conflictos : []
  const conflictoEquipo = conflictosEquipo.find((c) => c.numero === zonaEd) ?? conflictosEquipo[0] ?? null
  // Si choca y el rumbo no lo eligió la persona, se gira solo y avisa (vistas/asistente/Zonas.jsx).
  const reacomodo = useReacomodoEquipo({ abierta, editar, paso, vertices, propiaId, zona: zonaEd, pozo, orientacion, setOrientacion, rumbo: equipo?.rumbo,
    conflicto: conflictosEquipo.find((c) => c.numero === zonaEd) ?? null, parcelas: mis?.parcelas })
  const zonasConflicto = useMemo(() => {
    // En el paso del pozo: lo que estorba a la zona del equipo de la zona que se edita.
    if (paso === 4) {
      const c = conflictosEquipo.find((x) => x.numero === zonaEd)
      if (!c) return null
      if (c.zonas) return c.zonas
      const otra = (mis?.parcelas ?? []).find((q) => q.id === c.parcela_id)
      const r = otra ? recortePoligono(c.recinto.coordinates[0].slice(0, -1), (otra.vertices ?? []).map((q) => (Array.isArray(q) ? q : [q.lng, q.lat]))) : []
      return r.length >= 3 ? { type: 'Polygon', coordinates: [[...r, r[0]]] } : c.recinto
    }
    if (suelo.estado === 'mal') return suelo.zonas
    if (!encimada) return null
    const otra = (encimada.vertices ?? []).map((q) => (Array.isArray(q) ? q : [q.lng, q.lat]))
    const r = recortePoligono(vertices, otra)
    return r.length >= 3 ? { type: 'Polygon', coordinates: [[...r, r[0]]] } : null
  }, [suelo, encimada, vertices, paso, equipoVal, zonaEd, mis]) // eslint-disable-line react-hooks/exhaustive-deps
  const errorTrazo = vertices.length < 3 ? null : encimada ? `Se encima con tu parcela «${encimada.nombre}»: mueve las esquinas.` : cruza ? 'Dos orillas se cruzan: mueve una esquina.' : enorme ? `Es demasiado grande: el máximo son ${MAX_MECATES_PARCELA.toLocaleString('es-MX')} mecates.` : !rejilla.length ? 'Es muy chica: no cabe ni un mecate.' : suelo.estado === 'mal' ? (suelo.motivo === 'agua' ? 'Aquí hay agua: mueve las esquinas.' : 'Aquí no se puede cultivar: mueve las esquinas.') : null
  // Qué paso está completo. «Continuar», el gesto del Stepper y Guardar (que revisa TODOS) leen de
  // aquí; las revisiones del servidor que aún no llegan cuentan como «todavía no».
  const listo = {
    1: vertices.length >= 3 && !errorTrazo && suelo.estado !== 'revisando',
    2: usados.length > 0,
    3: usados.every((u) => riego[u]) && (!hayGoteo || gotero),
    4: Boolean(pozo) && !pozoEnAgua && !zonas.falta && equipoVal.estado !== 'revisando' && equipoVal.estado !== 'mal',
    5: nombre.trim().length > 1,
  }
  const puede = Boolean(listo[paso])
  const faltaDe = {
    1: vertices.length < 3 ? `Marca ${3 - vertices.length === 1 ? 'una esquina más' : `${3 - vertices.length} esquinas más`}` : errorTrazo ?? 'Revisando el terreno…',
    2: 'Pinta al menos un mecate',
    3: 'Elige cómo vas a regar',
    4: zonas.falta ?? (conflictoEquipo ? (reacomodo.buscando ? 'Buscando hacia dónde girar el equipo…' : `${conflictoEquipo.numero > 1 ? `Zona ${conflictoEquipo.numero}: ` : ''}la zona del equipo no puede ir ahí`) : pozoEnAgua ? 'Tu pozo cae en agua: muévelo' : !pozo ? 'Falta marcar tu pozo' : 'Revisando dónde va el equipo…'),
    5: 'Ponle un nombre a la parcela',
  }
  const falta = faltaDe[paso]
  const ir = (n) => { setDir(n > paso ? 1 : -1); setPaso(n) }

  const partir = (clave, tipo) => {
    const celda = porClave.get(clave)
    if (!celda) return
    const lleva = celdas[clave]
    setExpandidas((e) => ({ ...e, [clave]: tipo }))
    setCeldas((c) => {
      const n = { ...c }
      delete n[clave]
      if (lleva != null) for (const h of subdividirCelda(celda, tipo)) n[h.clave] = lleva
      return n
    })
  }
  const unir = (clave) => {
    const padre = clave.slice(0, clave.lastIndexOf(':'))
    const lleva = celdas[clave]
    setExpandidas((e) => { const n = { ...e }; for (const k of Object.keys(n)) if (k === padre || k.startsWith(`${padre}:`)) delete n[k]; return n })
    setCeldas((c) => {
      const n = {}
      for (const [k, v] of Object.entries(c)) if (!k.startsWith(`${padre}:`)) n[k] = v
      if (lleva != null) n[padre] = lleva
      return n
    })
  }
  // Un tamaño ya conocido se COLOCA: se elige y luego se toca el mapa; el toque es el centro (pedido).
  // En el teléfono la hoja se pliega sola para que se vea dónde tocar.
  const [colocando, setColocando] = useState(null)
  const [plegar, setPlegar] = useState(0)
  const [subir, setSubir] = useState(0) // la guía sube la hoja del teléfono para lo que explica en ella
  const ponerTamano = (t) => {
    setColocando((c) => (c && c.cols === t.cols && c.filas === t.filas ? null : t))
    if (movil) setPlegar((n) => n + 1)
  }
  const colocarEn = (ll) => {
    const t = colocando
    if (!t) return
    setVertices(rectanguloDesdeCentro(ll, t.cols * 20, t.filas * 20)); setCeldas({}); setColocando(null)
    const m = mapaRef.current?.mapa()
    if (m && m.getZoom() < 16.5) m.easeTo({ center: ll, zoom: 17.5, duration: 700 })
    else if (!m) mapaRef.current?.centrar?.(ll, 17.5) // el mapa básico
  }
  useEffect(() => { if (paso !== 1) setColocando(null) }, [paso])
  const ponerPorDistancia = (metros, rumbo) => {
    // Como el asistente viejo (planTuberia.js::pozoADistancia): a `metros` de la ORILLA (por donde
    // entra la tubería), y sin lado elegido, el lado más cercano a lo sembrado.
    const sembrado = rejilla.filter((c) => sembradas.has(c.clave)).map((c) => centroDe(c.esquinas))
    const objetivo = sembrado.length ? centroDe(sembrado) : null
    const r = pozoADistancia(vertices, metros, rumbo === 'auto' ? null : rumbo, objetivo)
    if (!r) return
    const pt = r.punto
    if (!pointInFeature(pt[0], pt[1], fronteraYucatan)) { setFueraPozo('Para ese lado ya no es Yucatán: elige otro lado o menos distancia.'); return }
    setFueraPozo(null); setPozo(pt)
    setDistancia({ metros, rumbo, elegido: r.rumbo })
  }

  const guardarEnCurso = useRef(false)
  const guardar = async () => {
    // Un doble toque no crea dos parcelas: el candado es una ref (el estado tarda un render y dos
    // toques en el mismo cuadro lo veían libre).
    if (guardando || guardarEnCurso.current) return
    // TODOS los pasos, no solo el de ahora: nada se cuela por una carrera o un atajo. El trazo de una
    // parcela que se edita sin moverlo no se vuelve a juzgar (el servidor tampoco lo hace).
    const trazoIgual = editar?.p && cargada.current && JSON.stringify(vertices) === JSON.stringify(JSON.parse(cargada.current.firma ?? '[[]]')[0])
    const pendiente = [1, 2, 3, 4, 5].find((n) => !listo[n] && !(n === 1 && trazoIgual))
    if (pendiente) { if (pendiente !== paso) ir(pendiente); avisoInfo(faltaDe[pendiente]); return }
    guardarEnCurso.current = true
    setGuardando(true)
    const masPintado = usados.reduce((a, b) => (cuantos(b) > cuantos(a) ? b : a), usados[0])
    const cuerpo = {
      nombre: nombre.trim(),
      geometry: { type: 'Polygon', coordinates: [[...vertices, vertices[0]]] },
      // Todos los mecates: lo que no se pintó va como «sin usar» (cultivo_id null), no se olvida.
      celdas: Object.fromEntries(rejilla.map((c) => [c.clave, { cultivo_id: vigentes[c.clave] ?? null, esquinas: c.esquinas, ...zonas.deCelda(c.clave) }])),
      expandidas, // los mecates partidos a mano: el servidor los guarda en rejilla_meta
      angulo: anguloRejilla,
      punto_equipo: pozo,
      orientacion_equipo_grados: orientacion,
      longitud_tuberia_m: null, // con pozo marcado la tubería se mide del dibujo
      red_conduccion: null,
      cultivo_id: masPintado ?? null,
      overrides_cultivo: Object.fromEntries(usados.map((u) => [u, { metodo_riego_id: riego[u] }])),
      municipio_id: municipio?.id ?? null, // sin él, el servidor lo resuelve por el centro del trazo
      gotero_preset_id: hayGoteo ? gotero : null,
      temporada_siembra_id: temporada,
      textura_suelo_id: tierra === 'auto' ? null : tierra,
    }
    // Con mecates sin tubería, la red va dibujada (el servidor la valida: ningún tramo cruza lo sembrado).
    const sinT = [...sinTuberia].filter((k) => sembradas.has(k)).sort()
    const redCuerpo = sinT.length && red ? { tramos: red.tramos, ramales: red.ramales, bloque_de_celda: red.bloqueDeCelda, longitud_m: red.longitudM, codos: red.codos, bloques: red.bloques, sin_tuberia: sinT } : null
    if (redCuerpo) cuerpo.red_conduccion = redCuerpo
    try {
      if (editar?.p) {
        // Mandar el trazo cuando NO cambió haría que el servidor diera por vencido el cálculo guardado.
        const { municipio_id: _m, longitud_tuberia_m: _l, red_conduccion: _r, ...cambios } = cuerpo
        // La red solo si cambió lo quitado (null = se devolvió todo: el servidor vuelve a trazarla).
        const redCambio = JSON.stringify(sinT) !== (cargada.current?.sinTuberia ?? '[]')
        // La Zona 1 va con la parcela; de la 2 en adelante, después (zonas.sincronizar).
        if (redCambio) cambios.red_conduccion = redCuerpo
        // Solo lo que cambió: el trazo si se movió una esquina; los mecates (con sus particiones y
        // ángulo) si se repintaron. El servidor acepta mecates sin trazo.
        const [vsAntes, pintadasAntes, expAntes] = JSON.parse(cargada.current?.firma ?? '[[],{},{}]')
        if (JSON.stringify(vertices) === JSON.stringify(vsAntes)) delete cambios.geometry
        if (!cambios.geometry && JSON.stringify([vigentes, expandidas]) === JSON.stringify([pintadasAntes, expAntes]) && !zonas.cambioManual) { delete cambios.celdas; delete cambios.expandidas; delete cambios.angulo }
        const r = await apiFetch(`/api/gis/parcelas/${editar.p.id}`, { method: 'PATCH', body: JSON.stringify(cambios) })
        const sync = await zonas.sincronizar(editar.p.id)
        if (!sync) avisoInfo('Se guardó la parcela, pero no los otros pozos. Vuelve a abrirla y márcalos.')
        // La parcela como quedó DESPUÉS de las zonas (con sus pozos): la del PATCH aún no las traía.
        const final = typeof sync === 'object' ? sync : r.parcela
        avisarLocal('PARCELA_GUARDADA', final ?? { id: editar.p.id })
        avisoOk(`Guardaste los cambios de «${cuerpo.nombre}».`)
        setGuardada({ ...(final ?? {}), id: editar.p.id, nombre: cuerpo.nombre })
      } else {
        const r = await apiFetch('/api/gis/parcelas', { method: 'POST', body: JSON.stringify(cuerpo) })
        const sync = r.parcela?.id ? await zonas.sincronizar(r.parcela.id) : true
        if (!sync) avisoInfo('Se guardó la parcela, pero no los otros pozos. Ábrela y vuelve a marcarlos.')
        // La del alta solo traía la Zona 1; la del reparto, todas (reportado: «hice las zonas y no se guardó»).
        if (typeof sync === 'object') r.parcela = { ...r.parcela, ...sync }
        // El alta no recibe la tierra (solo el PATCH la valida): se guarda enseguida si se eligió.
        if (cuerpo.textura_suelo_id && r.parcela?.id) await apiFetch(`/api/gis/parcelas/${r.parcela.id}`, { method: 'PATCH', body: JSON.stringify({ textura_suelo_id: cuerpo.textura_suelo_id }) }).catch((err) => avisoError(err, 'La parcela quedó, pero no su tipo de tierra: cámbialo desde su detalle.'))
        avisarLocal('PARCELA_GUARDADA', r.parcela)
        avisoOk(`Guardaste «${cuerpo.nombre}».`, { descripcion: 'Ya está en Mis parcelas.' })
        setGuardada(r.parcela ?? { nombre: cuerpo.nombre })
      }
    } catch (err) {
      avisoError(err, 'No se pudo guardar la parcela. Intenta de nuevo.')
    } finally { guardarEnCurso.current = false; setGuardando(false) }
  }

  // Hojita DICE las advertencias (pedido: «en vez de mensajes que se pierdan, que Hojita las diga:
  // "en esta zona no se puede cultivar"»). Primero lo que impide seguir, luego lo importante del
  // sitio (prioridad alta de gis/sitio.py) y al final lo de siempre.
  const sobreCiudad = suelo.estado === 'mal' && !encimada && !cruza && !enorme && rejilla.length > 0
  const avisoAlto = (lista) => lista?.find((a) => a.prioridad === 'alta')
  const dichoDeAviso = (a, resto) => `**Ojo: ${a.titulo.toLowerCase()}**. ${a.texto}${resto > 0 ? ` Te dejo ${resto === 1 ? 'otro aviso' : `${resto} avisos más`} en el panel.` : ''}`
  const altoTrazo = !errorTrazo && vertices.length >= 3 ? avisoAlto(suelo.avisos) : null
  const altoPozo = avisoAlto(avisosPozo)
  const consejo = {
    1: colocando ? ['pensativo', `Toca el mapa donde quieres **el centro** de tus ${colocando.mecates.toLocaleString('es-MX')} ${colocando.mecates === 1 ? 'mecate' : 'mecates'}.`] : sobreCiudad ? ['preocupado', suelo.motivo === 'agua' || /agua/i.test(suelo.texto ?? '')
      ? `**Aquí no se puede cultivar**: ${suelo.texto ?? 'hay agua'}. Te marqué en ámbar lo que estorba; **mueve las esquinas** para dejarlo fuera.`
      : `**En esta zona no se puede cultivar**: ${suelo.texto ?? 'cae sobre calles o casas'}. Te marqué en ámbar lo que estorba; **mueve las esquinas** para dejarlo fuera.`, 'peligro']
      : errorTrazo ? ['preocupado', errorTrazo]
      : altoTrazo ? ['preocupado', dichoDeAviso(altoTrazo, (suelo.avisos?.length ?? 1) - 1)]
      : vertices.length >= 3 ? ['feliz', `Quedó de **${textoArea(area)}**, unos ${mecatesHumano(area)}. Arrastra una esquina para acomodarla, o sigue.`] : ['pensativo', 'Busca tu terreno, acércate y **toca el mapa en cada esquina** de la parcela, en orden. Si te equivocas, arrastra la esquina o deshaz.'],
    2: usados.length ? ['feliz', '¿Ya repartiste lo que siembras? Sigue cuando termines; lo que no pintes queda como **«sin usar»**.'] : ['pensativo', 'Elige un cultivo y **pinta sus mecates**: toca uno o arrastra sobre varios. Para moverte, arrastra desde fuera de la parcela o con dos dedos.'],
    3: puede ? ['feliz', 'El riego está listo. Sigue para marcar tu pozo.'] : ['pensativo', 'Dime **cómo riegas cada cultivo**: de eso salen la presión, los emisores y la mitad del presupuesto.'],
    4: fueraPozo ? ['preocupado', fueraPozo] : conflictoEquipo ? (reacomodo.buscando ? ['pensativo', `Tu equipo choca donde está: ${conflictoEquipo.texto}. Busco hacia dónde girarlo **sin mover tu pozo**…`] : ['preocupado', `${reacomodo.sinSalida ? 'Probé girar el equipo hacia todos lados y en ningún rumbo cabe. ' : ''}${conflictoEquipo.error}${conflictoEquipo.numero === zonaEd ? ' Te marqué en ámbar lo que estorba.' : ''}`, 'peligro']) : reacomodo.dicho ? ['feliz', `${reacomodo.dicho} **Tu pozo sigue donde lo marcaste.** Si prefieres acomodarlo tú, toca **Deshacer** en el aviso o usa **Orientar el equipo**.`] : pozoEnAgua ? ['preocupado', 'Ahí hay **agua o humedal**: el pozo y la bomba van en **suelo firme**. Arrástralo o toca otro punto.'] : pozo && altoPozo ? ['preocupado', dichoDeAviso(altoPozo, 0)] : pozo ? ['feliz', red ? `La tubería llega a tus ${regadas.size === 1 ? 'mecate sembrado' : `${regadas.size} mecates sembrados`}${zonas.numeros.length > 1 ? ` de la Zona ${zonaEd}` : ''}: unos ${Math.round(red.longitudM)} m${red.codos ? ` y ${red.codos} ${red.codos === 1 ? 'codo' : 'codos'}` : ''}. Los paneles van a 20 m: con **Orientar el equipo** (o manteniendo presionada su zona) eliges hacia dónde, para que no caigan sobre lo sembrado.` : tubo?.d ? `Pozo marcado: la tubería mide unos ${Math.round(tubo.d)} m hasta la orilla.${distancia ? ' Si sabes dónde está de verdad, toca el mapa y lo muevo.' : ''}` : 'El pozo queda dentro de la parcela: no hace falta tubería hasta la orilla.'] : ['preocupado', 'Falta tu pozo (**obligatorio**): toca el mapa donde está. Si no sabes, elige qué tan lejos y lo pongo ahí.'],
    5: nombre.trim().length > 1 ? ['feliz', 'Todo listo. **Guarda** para quedarte con tu parcela.'] : ['pensativo', '**Ponle un nombre** a tu parcela (por ejemplo, «Milpa del norte») para poder guardarla.'],
  }[paso]

  const ElLienzo = HAY_WEBGL ? Lienzo : LienzoBasico
  const mapa = (
    <ElLienzo esquinaNueva={esquinaNueva} hiloDeGuia={hiloDeGuia} mapaRef={mapaRef} paso={paso} vertices={vertices} setVertices={setVertices} rejilla={rejilla} porClave={porClave} vigentes={vigentes} setCeldas={setCeldas}
      cultivo={cultivo} cultivoDe={cultivoDe} pozo={pozo} tubo={tubo} onPozo={zonas.ajustando ? zonas.tocarMecate : quitandoTubo ? alternarTubo : intentarPozo} parcelas={mis?.parcelas} sinTuberia={paso === 4 ? sinTuberia : null}
      base={base} grupos={grupos} ocultar={NO_AL_TRAZAR} industrial={industrial} movil={movil} tapadoAbajo={tapadoAbajo} cultivos={cultivos}
      expandidas={expandidas} partir={partir} unir={unir} zonasConflicto={zonasConflicto}
      colocando={colocando} onColocar={colocarEn} onCancelarColocar={() => setColocando(null)} setCultivo={setCultivo} cuantos={cuantos} anguloRejilla={anguloRejilla} red={red} equipo={equipo} onOrientar={reacomodo.elegir} orientacion={orientacion} errorTrazo={paso === 1 ? errorTrazo : null} />
  )
  const [guiando, setGuiando] = useState(false)
  // La persona minimizó la guía: vuelve lo que la guía tapaba (la tarjeta de Hojita, la ilustración del paso 1).
  const [guiaMano, setGuiaMano] = useState(false)
  const guiaVisible = guiando && !guiaMano
  // Cerrado el asistente (o salir sin guardar), la guía no se queda armada para la próxima vez que abra.
  useEffect(() => { if (!abierta) setGuiando(false) }, [abierta])
  const mensajePie = !puede && falta
  const motivoContinuar = useMotivo(guardando ? 'Guardando…' : mensajePie || null)
  const contenido = guardada ? <Resultado p={guardada} area={area} usados={usados} cuantos={cuantos} cultivoDe={cultivoDe} tubo={tubo} vertices={vertices} rejilla={rejilla} vigentes={vigentes} pozo={pozo} otra={reiniciar} onCerrar={onCerrar} ver={() => { onCerrar(); guardada.id && verParcela?.(guardada.id) }} /> : (
    <>
      <Stepper paso={paso} ir={ir} puedeSeguir={puede && paso < 5 && !guardando} />
      <div data-desplaza="" className="relative min-h-0 flex-1 touch-pan-y overflow-y-auto overflow-x-hidden overscroll-contain px-5 pb-4 [-webkit-overflow-scrolling:touch] [scrollbar-width:none]">
        <AnimatePresence mode="popLayout" initial={false} custom={dir}>
          <motion.div key={paso} custom={dir} variants={{ e: (d) => ({ x: d * 40, opacity: 0 }), q: { x: 0, opacity: 1 }, s: (d) => ({ x: d * -40, opacity: 0 }) }}
            initial="e" animate="q" exit="s" transition={{ type: 'spring', stiffness: 380, damping: 36 }} className="grid gap-4" data-guia="panel-paso">
            <h2 className="font-semibold text-2xl tracking-tight">{PASOS[paso - 1]}</h2>
            {cat.error && !cat.datos ? (
              <div className="grid gap-2 rounded-2xl border bg-card p-4 text-sm">
                <p>No se pudo traer el catálogo de cultivos y riego.</p>
                <DropletButton tone="neutral" size="sm" className="justify-self-start" onClick={() => cat.recargar()}><RotateCcwIcon />Reintentar</DropletButton>
              </div>
            ) : (
              <>
                {paso === 1 && <Paso1 guiada={guiaVisible} tactil={movil} vertices={vertices} area={area} orilla={orilla} suelo={suelo} ponerTamano={ponerTamano} colocando={colocando} rejilla={rejilla} vigentes={vigentes} cultivoDe={cultivoDe} />}
                {paso === 2 && <Paso2 cultivos={cultivos} cultivo={cultivo} setCultivo={setCultivo} cuantos={cuantos} hayPintado={usados.length > 0}
                  todo={() => setCeldas(cultivo === SIN_USAR ? {} : Object.fromEntries(rejilla.map((c) => [c.clave, cultivo])))} limpiar={() => setCeldas({})} />}
                {paso === 3 && <Paso3 usados={usados} cultivoDe={cultivoDe} metodos={metodos} riego={riego} setRiego={setRiego} hayGoteo={hayGoteo} goteros={cat.datos?.goteros ?? []} gotero={gotero} setGotero={setGotero} tierra={tierra} setTierra={setTierra} estimada={editar?.p?.textura_efectiva} />}
                {paso === 4 && <PanelZonas z={zonas} />}
                {paso === 4 && <Paso4 key={zonaEd} distancia={distancia} poner={ponerPorDistancia} zona={zonas.numeros.length > 1 ? zonaEd : null}
                  tubo={pozo && sembradas.size ? { quitando: quitandoTubo, setQuitando: (v) => { setQuitandoTubo(v); if (v) zonas.setAjustando(false) }, cuantos: [...sinTuberia].filter((k) => sembradas.has(k)).length, devolver: () => { setSinTuberia(new Set()); setQuitandoTubo(false) } } : null} />}
                {paso === 5 && <Paso5 nombre={nombre} setNombre={setNombre} municipio={municipio} temporadas={cat.datos?.temporadas ?? []} temporada={temporada} setTemporada={setTemporada}
                  vertices={vertices} rejilla={rejilla} vigentes={vigentes} pozo={pozo}
                  usados={usados} cuantos={cuantos} cultivoDe={cultivoDe} metodoDe={metodoDe} riego={riego} tubo={tubo} area={area}  pozos={zonas.numeros.map((n) => [n, zonas.datosDe(n).pozo])} zonaDe={zonas.zonaDeCelda} />}
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
      <footer data-guia="pie-asistente" className="@container relative flex items-center gap-2 border-t bg-background/95 px-[min(1.25rem,5vw)] py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        {paso > 1 && <DropletButton tone="neutral" disabled={guardando} onClick={() => ir(paso - 1)} aria-label="Paso anterior" data-guia="atras"><ArrowLeftIcon /><span className="max-sm:hidden">Atrás</span></DropletButton>}
        {/* Las herramientas del trazo, a la mano junto a «Continuar» (antes rompían el panel). */}
        {paso === 1 && vertices.length > 0 && (
          <>
            <DropletButton tone="neutral" size="sm" onClick={() => setVertices((v) => v.slice(0, -1))} aria-label="Quitar la última esquina"><Undo2Icon /><span className="max-sm:hidden">Deshacer</span></DropletButton>
            <DropletButton tone="destructive" size="sm" onClick={() => { setVertices([]); setCeldas({}); setExpandidas({}); setPozo(null) }} aria-label="Borrar el trazo"><Trash2Icon /><span className="max-sm:hidden">Borrar</span></DropletButton>
          </>
        )}
        {/* Lo que falta para seguir lo dice Hojita (su tarjeta, su globito o la guía), en UN solo lugar. Aquí solo
            si la persona apagó los consejos de Hojita: si no, no habría quién dijera por qué «Continuar» no se puede. */}
        <span className="min-w-0 flex-1 truncate text-muted-foreground text-xs" role={consejos ? undefined : 'status'}>{!consejos && mensajePie}</span>
        {guardando && <LiquidProgress value={null} size="sm" className="w-24" aria-label="Guardando la parcela" />}
        <span {...motivoContinuar.envoltura}>
          <DropletButton data-guia="continuar" {...motivoContinuar.boton} disabled={!puede || guardando} onClick={() => (paso < 5 ? ir(paso + 1) : guardar())}>
            {guardando ? 'Guardando…' : paso < 5 ? <>Continuar <ArrowRightIcon className="@max-[17rem]:hidden" /></> : editar?.p ? <>Guardar cambios <CheckIcon /></> : <>Guardar <CheckIcon /></>}
          </DropletButton>
        </span>
        {motivoContinuar.aviso}
      </footer>
    </>
  )

  // Buscar como en el mapa grande: tus parcelas, pueblos y negocios; elegir uno vuela ahí.
  const buscar = async (q) => {
    const t = q.toLowerCase()
    const propias = (mis?.parcelas ?? []).map(deParcela).filter((i) => !t || `${i.name} ${i.category}`.toLowerCase().includes(t))
    return [...propias, ...(await buscarLugares(q)).map(deLugar)]
  }
  const alElegir = (item) => {
    if (!item) return
    if (item.tipo === 'parcela') mapaRef.current?.irA(item.datos)
    else if (mapaRef.current?.mapa()) mapaRef.current.mapa().flyTo({ center: [item.datos.lng, item.datos.lat], zoom: Math.max(item.datos.zoom ?? 15, 16.5), duration: 1100 })
    else mapaRef.current?.centrar?.([item.datos.lng, item.datos.lat], Math.max(item.datos.zoom ?? 15, 16.5)) // el mapa básico
    setCajon(false)
  }
  const [cajon, setCajon] = useState(false)
  // Computadora: la columna de los pasos, ocultable para trazar con el mapa entero.
  const [columna, setColumna] = useState(true)
  // La guía señala cosas de la columna: si se pide, la columna vuelve.
  useEffect(() => { if (guiando) setColumna(true) }, [guiando])
  const [pestana, setPestana] = useState('lugares')
  const barra = useBarraBuscador(abierta && !movil)
  const [creditos, setCreditos] = useState(false)
  const panel = { pestana, setPestana, base, grupos, datos: datosMapa, industrial, buscar, alElegir }
  // La guía paso a paso (GuiaAsistente de la app anterior): la 1a vez sin parcelas arranca sola; luego,
  // desde el consejo de Hojita. Cada paso del asistente trae los suyos y avanzan HACIENDO lo que piden.
  useEffect(() => { if (consejos && abierta && !editar && mis && !mis.parcelas?.length && !guiaVista('asistente')) setGuiando(true) }, [abierta, Boolean(mis)]) // eslint-disable-line react-hooks/exhaustive-deps
  // Antes, en los pasos 1 a 4, `onTerminar(true)` se ignoraba (la guía sigue en el paso siguiente del
  // asistente) y por eso «Saltar paso» y «Entendido» del último consejo de cada paso NO HACÍAN NADA.
  // Ahora la guía va por partes (`alFinal="minimizar"`): pasado su último consejo se minimiza y vuelve
  // sola al cambiar de paso; aquí solo llega el final de verdad (guardar) o «Salir».
  const terminarGuia = () => { setGuiando(false); marcarGuiaVista('asistente') }
  // En la computadora el buscador es la barra de arriba (como en el mapa grande): la guía la abre.
  const abrirBuscador = () => { setPestana('lugares'); barra.setAbierta(true) }
  const pasosGuia = guiaDelPaso(paso, { vertices, errorTrazo, usados, cultivo, puede, pozo, nombre, movil, abrirBuscador, falta: mensajePie || null, alerta: consejo[0] === 'preocupado' ? consejo : null, mapa: () => mapaRef.current?.mapa() })
    // En el teléfono: lo del mapa con la hoja abajo; lo de la hoja, con la hoja arriba (el pie con
    // «Continuar» se ve siempre). Los botones del mapa (la lupa, «Ir a donde estoy», orientar) también
    // son del mapa: con la hoja arriba quedaban tapados y la guía señalaba algo que no se veía.
    .map((g) => (!movil || g.objetivo === 'continuar' ? g : { ...g, alEntrar: () => (g.enMapa ? setPlegar((n) => n + 1) : setSubir((n) => n + 1)) }))
  const hojita = !guardada && <ConsejoFlotante key={paso} paso={paso} animo={consejo[0]} texto={consejo[1]} tono={consejo[2]} movil={movil} oculto={guiaVisible} sinConsejos={!consejos} onGuia={guiando ? null : () => setGuiando(true)} mensaje={mensajePie || null} />

  return (
    <AnimatePresence onExitComplete={recibeElOrigen}>
      {abierta && (
        // Crece desde el botón «Nueva parcela» (`data-origen-nueva`: el de la barra o el del Dock)
        // como un RECORTE que se abre desde su forma, y al cerrar se encoge de vuelta a ella. Antes
        // era un layoutId compartido con el botón, y motion le dejaba al botón sus estilos en línea:
        // al cerrar quedaba cuadrado y sin estilos (reportado). Sin botón visible, un fundido.
        <motion.div key="nueva" ref={raizRef} className="fixed inset-0 z-50 overflow-hidden bg-background"
          // El recorte que crece desde el «+» (el de siempre, el que gustaba). Lo que lo trababa era el
          // mapa: ahora se monta cuando la pantalla terminó de abrirse, y tocar rápido abrir y cerrar ya
          // no lo reabre a medio camino (candado en App.jsx).
          initial={recorteDelOrigen() ?? { opacity: 0 }} animate={{ clipPath: 'inset(0px 0px 0px 0px round 0px)', opacity: 1 }} exit={recorteDelOrigen() ?? { opacity: 0 }}
          transition={{ type: 'spring', stiffness: 260, damping: 32 }}
          role="dialog" aria-modal="true" aria-label="Nueva parcela">
          {/* Las zonas de riego en el mapa (capas propias; no pinta DOM aquí). Fuera de `mapa`: Movil lo clona. */}
          <ZonasEnMapa mapaRef={mapaRef} paso={paso} rejilla={rejilla} z={zonas} />
          {/* `reiniciar` en vez de `key`: al cambiar de paso vuelve a su primer consejo sin olvidar si la minimizaste. */}
          <Recorrido reiniciar={paso} alFinal={paso < 5 ? 'minimizar' : undefined} pasos={pasosGuia} activo={guiando && !guardada} onTerminar={terminarGuia} onMinimizada={setGuiaMano} etiqueta={`Guía del paso ${paso}`} />
          {movil ? <Movil mapa={mapa} panel={panel} hojita={hojita} cajon={cajon} setCajon={setCajon} onCerrar={salir} paso={paso} pantalla={guardada ? `guardada-${guardada.id ?? ""}` : "pasos"} plegar={plegar} subir={subir} onTapado={setTapadoAbajo}>{contenido}</Movil> : (
            // La columna de los pasos se puede OCULTAR para trazar con el mapa entero (pedido: «no hay
            // opción de cerrar el menú»). Se anima el ancho de la rejilla; el mapa sigue a su caja solo.
            <div className={cn('grid h-full transition-[grid-template-columns] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
              columna ? 'grid-cols-[minmax(0,1fr)_440px]' : 'grid-cols-[minmax(0,1fr)_0px]')}>
              <div data-vista-mapa="" className="relative min-w-0">
                {mapa}
                {/* Abajo a la izquierda, sobre las pastillas de la cuadrícula: la leyenda de lo que se ve (la del mapa grande) y,
                    encima, el hueco de la pastilla de rendimiento (sube con la leyenda al abrirla). Sin hueco caía encima de la leyenda. */}
                <div className="pointer-events-none absolute bottom-14 left-4 z-(--z-hud) flex flex-col items-start gap-2">
                  <div data-hueco-rendimiento="" className="pointer-events-auto shrink-0" />
                  <LeyendaViva mapa={() => mapaRef.current?.mapa()} vivo basico={!HAY_WEBGL} base={base} grupos={grupos} datos={datosMapa} clima={null} mes={mesDe({ mes: vistaMapa.mes })} parcelas={mis?.parcelas} enBase={grupoIdEnBase} onCreditos={() => setCreditos(true)} />
                </div>
                <Creditos abierta={creditos} onCerrar={() => setCreditos(false)} base={base} />
                {/* Arriba: salir (ícono), el buscador del mapa y, al final, Hojita con su consejo. La columna
                    de botones del mapa va ABAJO a la derecha, como en el mapa grande. */}
                <div className="pointer-events-none absolute inset-x-4 top-4 z-(--z-consejo) flex items-start gap-2">
                  <button type="button" onClick={salir} aria-label="Salir del trazado" title="Salir del trazado" className="pointer-events-auto grid size-12 shrink-0 place-items-center rounded-full border bg-card shadow-sm hover:bg-accent"><XIcon className="size-[18px]" /></button>
                  <div ref={barra.caja} data-guia="buscador" onKeyDown={barra.alTeclear} className="pointer-events-auto relative z-(--z-panel) w-[clamp(300px,28vw,420px)] shrink-0">
                    <ConnectorSearch sinLayout sinPie popover abierto={barra.abierta} onFocusBuscar={() => barra.setAbierta(true)} buscar={buscar}
                      alAbrir={(i) => { alElegir(i); barra.setAbierta(false) }} {...BUSQUEDA} textos={{ ...BUSQUEDA.textos, insignia: () => ATAJO }} />
                  </div>
                  <div className="ms-auto">{hojita}</div>
                  <button type="button" onClick={() => setColumna((c) => !c)} aria-expanded={columna} aria-controls="np-columna"
                    title={columna ? 'Ocultar los pasos (ver el mapa entero)' : 'Mostrar los pasos'}
                    className="pointer-events-auto flex h-12 shrink-0 items-center gap-2 rounded-full border bg-card px-3.5 text-sm shadow-sm outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
                    {columna ? <PanelRightCloseIcon className="size-5" /> : <PanelRightOpenIcon className="size-5" />}
                    <span className={cn(columna && 'sr-only')}>{columna ? 'Ocultar los pasos' : 'Mostrar los pasos'}</span>
                  </button>
                </div>
              </div>
              <aside id="np-columna" inert={!columna || undefined} className="flex min-h-0 min-w-0 flex-col overflow-hidden border-s bg-background pt-5">
                <div className="flex min-h-0 w-[440px] flex-1 flex-col">{contenido}</div>
              </aside>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/**
 * Teléfono: el mapa ocupa TODA la pantalla y el paso va en una hoja encima, con tres alturas como
 * el reproductor de YouTube: arriba gana el contenido (justo bajo la barra), en medio se comparten,
 * abajo gana el mapa y de la hoja solo queda su pie (con un botón para volver a abrirla). Se
 * arrastra de la manija o de la barra de pasos; la columna de botones del mapa la sigue y, si la
 * hoja sube tanto que no caben, se hace a un lado (no se aplasta). El panel del mapa (lugares,
 * capas y leyenda) es el cajón lateral del mapa grande: lo abren su botón o el buscador.
 */
function Movil({ mapa, panel, hojita, cajon, setCajon, children, onCerrar, paso, pantalla = '', plegar = 0, subir = 0, onTapado }) {
  // El alto de lo que DE VERDAD se ve (en el iPhone, la ventana incluye la barra del navegador y
  // la hoja plegada dejaba una franja vacía), y el del pie, para que plegada sea SOLO el pie.
  const caja = useRef(null), hoja = useRef(null)
  const [alto, setAlto] = useState(() => (typeof window === 'undefined' ? 700 : window.innerHeight))
  const [altoPie, setAltoPie] = useState(72)
  useEffect(() => {
    const medir = () => {
      if (caja.current) setAlto(caja.current.clientHeight)
      const pie = hoja.current?.querySelector('footer')
      if (pie) setAltoPie(pie.offsetHeight)
    }
    medir()
    const ro = new ResizeObserver(medir)
    if (caja.current) ro.observe(caja.current)
    return () => ro.disconnect()
  }, [])
  const ALTURAS = { arriba: 64, medio: Math.round(alto * 0.5), abajo: alto - altoPie }
  const y = useMotionValue(ALTURAS.arriba)
  const [nivel, setNivel] = useState('arriba')
  const controles = useDragControls()
  const altoHoja = useTransform(y, (v) => alto - v)
  // Plegada queda SOLO el pie: si lo que se enseña no tiene pie (el resumen de «Parcela guardada»), plegarla
  // escondía todo y la hoja quedaba en blanco (reportado con capturas). Ahí se queda a la mitad, y el alto del pie
  // se mide en el momento (el guardado era el del paso anterior).
  const ir = (pedido) => {
    const pie = hoja.current?.querySelector('footer')
    const n = pedido === 'abajo' && !pie ? 'medio' : pedido
    const altos = pie ? { ...ALTURAS, abajo: alto - pie.offsetHeight } : ALTURAS
    if (pie && pie.offsetHeight !== altoPie) setAltoPie(pie.offsetHeight)
    setNivel(n); animate(y, altos[n], { type: 'spring', stiffness: 380, damping: 38 }); onTapado?.(alto - altos[n] + 12)
  }
  // Cada paso abre la hoja COMPLETA (pedido: «al continuar me abre la sección a la mitad y no toda»), y también
  // cada pantalla nueva dentro del mismo paso (`pantalla`: el resumen al guardar).
  useEffect(() => { ir('arriba') }, [paso, pantalla]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (plegar) ir('abajo') }, [plegar]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (subir) ir('arriba') }, [subir]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { animate(y, ALTURAS[nivel], { type: 'spring', stiffness: 380, damping: 38 }) }, [alto, altoPie]) // eslint-disable-line react-hooks/exhaustive-deps
  // Al soltar: un deslizón rápido pasa UN nivel en su dirección (antes el impulso proyectado se
  // saltaba la mitad: de completa caía a plegada y «solo había abajo y medio», reportado); suelto
  // despacio, al nivel más cercano a donde quedó.
  const soltar = (_, i) => {
    const orden = ['arriba', 'medio', 'abajo'], v = y.get()
    if (Math.abs(i.velocity.y) > 450) {
      const sig = orden.filter((n) => (i.velocity.y > 0 ? ALTURAS[n] > v + 8 : ALTURAS[n] < v - 8))
      ir(i.velocity.y > 0 ? (sig[0] ?? 'abajo') : (sig[sig.length - 1] ?? 'arriba'))
      return
    }
    ir(orden.reduce((a, n) => (Math.abs(ALTURAS[n] - v) < Math.abs(ALTURAS[a] - v) ? n : a)))
  }
  const abrirEn = (t) => { panel.setPestana(t); setCajon(true) }
  return (
    <div ref={caja} className="relative h-full overflow-hidden [--alto-dock:0px]">
      <CajonMapa abierto={cajon} setAbierto={setCajon} titulo="Panel del mapa" cabecera={<PestanasPanel {...panel} />} panel={<CuerpoPanel {...panel} />}>
        <div className="absolute inset-0">{cloneElement(mapa, { yHoja: y, arribaHoja: ALTURAS.arriba, subirHoja: nivel === 'abajo' ? () => ir('arriba') : null })}</div>
        {/* Sin atrapar toques entre los botones: la fila cubría la pastilla del panel de rendimiento
            (que va en ella, ver index.css) y tocarla no hacía nada. */}
        <div className="pointer-events-none absolute inset-x-3 top-[max(12px,env(safe-area-inset-top))] z-30 flex items-start gap-2 *:pointer-events-auto">
          <button type="button" onClick={onCerrar} aria-label="Salir del trazado" className="np-vidrio grid size-10 shrink-0 place-items-center rounded-full"><XIcon className="size-5" /></button>
          <button type="button" aria-label="Abrir el panel del mapa: parcelas, capas y leyenda" aria-expanded={cajon} onClick={() => abrirEn(panel.pestana === 'lugares' ? 'capas' : panel.pestana)}
            className="np-vidrio grid size-10 shrink-0 place-items-center rounded-full [-webkit-tap-highlight-color:transparent]"><PanelLeftOpenIcon className="size-[18px]" /></button>
          <button type="button" onClick={() => abrirEn('lugares')} aria-label="Buscar una parcela o un lugar" className="np-vidrio grid size-10 shrink-0 place-items-center rounded-full"><SearchIcon className="size-[18px]" /></button>
          <div className="ms-auto">{hojita && cloneElement(hojita, { oculto: nivel === 'arriba' })}</div>
        </div>
        <motion.section ref={hoja} style={{ y, height: altoHoja }} drag="y" dragListener={false} dragControls={controles}
          dragConstraints={{ top: ALTURAS.arriba, bottom: ALTURAS.abajo }} dragElastic={0.06} onDragEnd={soltar}
          className={cn('absolute inset-x-0 top-0 z-20 flex flex-col bg-background', nivel === 'abajo' ? 'border-t' : 'rounded-t-[26px] border-t shadow-[0_-12px_40px_-20px_rgb(0_0_0/0.35)]')}>
          {/* Plegada no hay cuña: solo el pie y el botón que vuelve a abrir el paso. */}
          <div onPointerDown={(e) => controles.start(e)} className={cn('relative shrink-0 cursor-grab touch-none pt-2 active:cursor-grabbing', nivel === 'abajo' && 'hidden')}>
            <button type="button" aria-label={nivel === 'abajo' ? 'Abrir el paso' : 'Agrandar o achicar el panel'} onClick={() => ir(nivel === 'medio' ? 'arriba' : 'medio')}
              className="mx-auto mb-2 block h-5 w-16"><span className="mx-auto block h-1.5 w-10 rounded-full bg-foreground/20" /></button>
          </div>
          {/* Plegada: solo el pie, con su botón para volver a abrir el paso. */}
          {/* Se arrastra desde la barra de pasos, NUNCA desde lo que se desplaza: antes cualquier toque
              en el contenido movía la hoja entera y al deslizar para leer se iba de golpe («succión»). */}
          {/* La barra de pasos (`data-asa`) también arrastra, aunque se toque uno de sus botones: framer
              solo lo toma como arrastre pasados 3 px, así que un toque sigue siendo toque. Antes se
              ignoraba todo botón y el navegador se quedaba el gesto: desde ahí la hoja no subía
              (reportado: «solo hay abajo y medio»). */}
          <div onPointerDown={(e) => { if (e.target.closest('[data-asa]') || !e.target.closest('button, input, a, label, [data-desplaza]')) controles.start(e) }}
            onClick={(e) => { if (nivel === 'abajo' && !e.target.closest('button, a, input')) ir('arriba') }}
            className={cn('flex min-h-0 flex-1 flex-col', nivel === 'abajo' && '[&>:not(footer)]:hidden')}>{children}</div>
        </motion.section>
      </CajonMapa>
    </div>
  )
}

// Las del mapa grande, con «lugares» en vez de «buscar»; se compactan igual si no caben (ventana angosta, teléfono).
const PESTANAS_PANEL = PESTANAS_NIVELES.map((n) => n.map((o) => (o.value === 'buscar' ? { ...o, value: 'lugares' } : o)))
function PestanasPanel({ pestana, setPestana, onElegir }) {
  const [caja, opciones] = usePestanasQueQuepan(PESTANAS_PANEL)
  return <div ref={caja} className="min-w-0 flex-1"><LiquidSegments size="sm" fullWidth aria-label="Qué ver en el panel" value={pestana} onValueChange={(v) => { setPestana(v); onElegir?.() }} options={opciones} /></div>
}
/** Lo que el buscador del asistente muestra (el de la barra de la computadora y el del cajón del teléfono): sus grupos, su meta y su detalle. */
const BUSQUEDA = {
  renderMeta: (i) => (i.tipo === 'parcela' ? <span className="text-muted-foreground text-xs tabular-nums">{i.datos.cifras?.kwp != null ? `${i.datos.cifras.kwp.toLocaleString('es-MX', { maximumFractionDigits: 2 })} kWp` : 'Borrador'}</span> : <span className="text-primary text-xs">Ir</span>),
  grupos: (hits) => [{ label: 'Tus parcelas', items: hits.filter((i) => i.tipo === 'parcela') }, { label: 'Pueblos y lugares', items: hits.filter((i) => i.tipo === 'lugar') }, { label: 'Negocios', items: hits.filter((i) => i.tipo === 'negocio') }],
  renderDetalle: (item) => <p className="flex items-center gap-2 p-3 text-muted-foreground text-sm"><MapPinIcon className="size-4 shrink-0 text-primary" />Ya estás en {item.name}. Toca el mapa en las esquinas de tu terreno.</p>,
  textos: { raiz: 'Mapa', buscar: 'Buscar un pueblo, rancho o negocio', vacio: (q) => `No encontré «${q}»`, vacioNota: 'Escribe el pueblo o el rancho donde está tu terreno.', contador: (n) => `${n} ${n === 1 ? 'resultado' : 'resultados'}` },
}
const ATAJO = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'
/** Computadora: la barra del buscador del mapa grande. Abierta o no, Ctrl K (⌘K), Esc y tocar fuera; el atajo va en captura para ganarle al del mapa de atrás. */
function useBarraBuscador(activo) {
  const [abierta, setAbierta] = useState(false)
  const caja = useRef(null)
  useEffect(() => {
    if (!activo) return undefined
    const tecla = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k') return
      e.preventDefault(); e.stopImmediatePropagation()
      setAbierta(true)
      requestAnimationFrame(() => caja.current?.querySelector('input')?.focus())
    }
    window.addEventListener('keydown', tecla, true)
    return () => window.removeEventListener('keydown', tecla, true)
  }, [activo])
  useEffect(() => {
    if (!abierta) return undefined
    const fuera = (e) => { if (!caja.current?.contains(e.target)) setAbierta(false) }
    document.addEventListener('pointerdown', fuera)
    return () => document.removeEventListener('pointerdown', fuera)
  }, [abierta])
  const alTeclear = (e) => { if (e.key === 'Escape' && abierta) { e.stopPropagation(); setAbierta(false); e.target.blur?.() } } // Esc cierra SOLO la barra (el asistente se cierra con Esc a nivel de ventana)
  return { abierta, setAbierta, caja, alTeclear }
}
/** Lo de adentro del panel del mapa: lugares (el buscador de devl), capas y leyenda. */
function CuerpoPanel({ pestana, base, grupos, datos, industrial, buscar, alElegir }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={pestana} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16 }}>
        {pestana === 'lugares' && (
          <ConnectorSearch className="max-w-none rounded-none border-0 bg-transparent shadow-none" sinPie sinLayout buscar={buscar} alAbrir={alElegir} {...BUSQUEDA} />
        )}
        {pestana === 'capas' && <PanelCapas ocultar={NO_AL_TRAZAR} />}
        {pestana === 'leyenda' && <Leyenda capa={base} grupos={grupos} clima={null} datos={datos} industrial={industrial} onCreditos={() => {}} />}
      </motion.div>
    </AnimatePresence>
  )
}

/**
 * Hojita con su consejo, FLOTANDO sobre el mapa como en el mapa grande (no dentro del panel): el
 * consejo brota de ella; con × se guarda y tocar a Hojita lo vuelve a sacar. Cada paso lo abre.
 */
/** Los pasos de la guía para cada paso del asistente (`listo`: se cumple al hacerlo). */
// `enMapa`: la pieza está sobre el mapa (en el teléfono, la hoja se pliega para que se vea).
// Cada herramienta que se menciona se SEÑALA y se dice cómo se usa (reportado: «Busca tu terreno» no
// enseñaba ni el buscador ni el botón de ir a donde estás).
function guiaDelPaso(paso, { vertices, errorTrazo, usados, cultivo, puede, pozo, nombre, movil, abrirBuscador, falta, alerta, mapa }) {
  // El gesto sale del modo de entrada real (dedo, ratón, teclado), no del ancho: `tactil` no se pasa.
  const gesto = (tipo) => <GestoGuia tipo={tipo} className="mx-auto h-24 w-24" />
  // La tira compacta del teléfono lleva el dibujo en miniatura (≈3.5rem).
  const mini = (tipo) => <GestoModo gesto={tipo} mini />
  // Lo que la guía no ve en el estado de React (la cámara del mapa): se mira el mapa mismo. Sin mapa de WebGL nunca se cumple (queda «Saltar paso»).
  const cam = () => mapa?.() ?? null
  const respetaFila = movil ? ['[aria-label="Buscar una parcela o un lugar"]', '[data-hojita-consejo]'] : undefined
  const clicEn = (sel) => () => document.querySelector(sel)?.click()
  // Lo que se oscurece ENCIMA del mapa en el teléfono (la hoja plegada con sus botones): lo que el paso no pide usar
  // no debe parecer «el siguiente paso». «Deshacer» y «Borrar» sí se dejan: sirven al trazar.
  // En la computadora lo que flota sobre el mapa y estorba es el panel del buscador; en el teléfono, la lupa.
  const sinContinuar = movil ? ['continuar', 'atras', '[aria-label="Buscar una parcela o un lugar"]'] : ['buscador', '[aria-controls="np-columna"]']
  // Los pasos que señalan el panel (y en el teléfono la hoja se extiende bajo todo): el pie con «Continuar» queda oscuro y sin tocar.
  const sinPie = movil ? ['pie-asistente'] : undefined
  // Lo que falta para seguir lo dice Hojita aquí (no hay mensaje en el pie): solo mientras no se puede seguir.
  const aviso = puede || alerta ? undefined : falta ?? undefined // con un aviso de Hojita, el texto del paso ya lo dice
  // Un aviso de Hojita (algo impide seguir) lo dice la guía en el paso que espera lo que lo arregla.
  const avisa = (g) => (alerta ? { ...g, animo: 'preocupado', tono: alerta[2] ?? 'aviso', texto: alerta[1] } : g)
  // «Sigue» solo cuando «Continuar» se puede pulsar: un botón deshabilitado no se señala. Mientras no, la guía
  // dice qué falta y deja usar lo que lo arregla.
  const seguir = (n, donde) => (puede
    ? { objetivo: 'continuar', titulo: 'Sigue', animo: 'feliz', tono: 'bien', listo: false, texto: `Toca **Continuar** para pasar ${n}.` }
    : { objetivo: donde, enMapa: donde === 'lienzo', libre: true, listo: false, tapar: donde === 'lienzo' ? sinContinuar : sinPie, titulo: 'Todavía falta algo', animo: 'preocupado', tono: 'aviso', texto: `${falta ?? 'Falta un dato'}${/[.…!?]$/.test(falta ?? '') ? '' : '.'}`, aviso: 'En cuanto esté, te digo que sigas.' })
  return {
    1: [
      // «Encuentra tu terreno»: un solo paso con los dos caminos (buscar un lugar, o ir a donde se está). No bloquea nada.
      // La lupa abre el panel con el buscador: al elegir «Buscar» la guía se minimiza (si no, su globo tapaba los resultados).
      { objetivo: movil ? '[aria-label="Buscar una parcela o un lugar"]' : 'buscador', enMapa: true, bloquear: false, alTocar: 'minimizar', alEntrar: movil ? undefined : abrirBuscador, titulo: 'Encuentra tu terreno',
        texto: 'Busca **tu pueblo o comisaría** y elige uno de la lista, o ve **a donde estás** (el navegador te pedirá **permiso para ver tu ubicación**: elige **Permitir**).',
        acciones: [
          { texto: 'Buscar un lugar', onClick: movil ? clicEn('[aria-label="Buscar una parcela o un lugar"]') : abrirBuscador, despues: 'minimizar' },
          { texto: 'Ir a donde estoy', tono: 'neutral', onClick: clicEn('[aria-label="Ir a donde estoy"]'), despues: 'siguiente' },
        ] },
      // Estos dos avanzan SOLOS cuando la persona lo hace (la cámara del mapa), y el segundo se salta si ya estaba cerca.
      { objetivo: 'lienzo', enMapa: true, libre: true, tapar: sinContinuar, respetar: respetaFila, titulo: 'Muévete por el mapa',
        base: () => { const m = cam(); return m ? m.getCenter() : null },
        cumple: (c) => { const m = cam(); if (!m || !c) return false; const a = m.project(c), b = m.project(m.getCenter()); return Math.hypot(a.x - b.x, a.y - b.y) > 60 },
        dibujo: () => <GestoModo gesto="mover" />, mini: () => mini('mover'),
        texto: (m) => (m.tactil ? '**Arrastra el mapa con un dedo** hasta llegar a tu terreno.' : `**Arrastra el mapa con el ratón** (mantén el botón y mueve) hasta llegar a tu terreno.${m.teclado ? ' También puedes usar las **flechas** del teclado.' : ''}`) },
      { objetivo: 'lienzo', enMapa: true, libre: true, tapar: sinContinuar, respetar: respetaFila, titulo: 'Acércate a tu terreno',
        cumple: () => (cam()?.getZoom() ?? 0) >= ZOOM_TRAZO,
        dibujo: () => <GestoModo gesto="acercar" />, mini: () => mini('acercar'),
        texto: (m) => (m.tactil ? '**Pellizca el mapa**: abre **dos dedos** sobre él para acercarte hasta ver bien tu terreno.' : `Gira **la rueda del ratón** sobre el mapa (o usa los botones **+ y −**) hasta ver bien tu terreno.${m.teclado ? ' Con el teclado, **+ y −**.' : ''}`) },
      { objetivo: 'lienzo', enMapa: true, libre: true, tapar: sinContinuar, respetar: respetaFila, titulo: 'Gira e inclina el mapa', boton: 'Entendido',
        dibujo: () => <GestoModo gesto="girar" />, mini: () => mini('girar'),
        texto: (m) => (m.tactil ? 'Con **dos dedos**, gíralos para **girar** el mapa y deslízalos hacia arriba para **inclinarlo**. **Mantén presionado** un punto para abrir su menú.' : `Mantén el **clic derecho** (o **Ctrl** y arrastrar) y mueve para **girar e inclinar** el mapa.${m.teclado ? ' Con el teclado, **Shift** y las flechas.' : ''}`) },
      avisa({ objetivo: 'lienzo', enMapa: true, libre: true, tapar: sinContinuar, titulo: 'Marca las esquinas', listo: vertices.length >= 3 && !errorTrazo, aviso, respetar: respetaFila, dibujo: <GestoGuia tipo="marcar" className="mx-auto h-24 w-24" />, mini: mini('marcar'), texto: `${movil ? 'Toca' : 'Haz clic'} en **cada esquina** de tu parcela, en orden. Con tres ya se cierra; si te equivocas, **arrastra la esquina**.` }),
      { objetivo: 'panel-paso', tapar: sinPie, titulo: 'Así quedó', animo: 'feliz', tono: 'bien', texto: 'Aquí ves **cuánto mide** y a cuántos mecates equivale. Si algo cae en calles o agua, te lo marco **en ámbar**.' },
      seguir('a lo que siembras', 'lienzo'),
    ],
    2: [
      { objetivo: 'paleta', titulo: '¿Qué siembras?', listo: cultivo != null, texto: 'Toca **un cultivo** de esta lista. «Sin usar» sirve para borrar lo que pintaste.' },
      avisa({ objetivo: 'lienzo', enMapa: true, libre: true, tapar: sinContinuar, titulo: 'Pinta sus mecates', listo: usados.length > 0, aviso, respetar: respetaFila, mini: mini('pintar'), dibujo: gesto('pintar'), texto: `${movil ? 'Toca' : 'Haz clic en'} un mecate **o arrastra sobre varios**. Puedes mezclar cultivos.` }),
      seguir('al riego', 'lienzo'),
    ],
    3: [
      avisa({ objetivo: 'panel-paso', tapar: sinPie, titulo: '¿Cómo riegas?', listo: puede, aviso, texto: 'Elige **cómo riegas cada cultivo**: de eso salen la presión, los emisores y **la mitad del presupuesto**.' }),
      seguir('a tu pozo', 'panel-paso'),
    ],
    4: [
      avisa({ objetivo: 'lienzo', enMapa: true, libre: true, tapar: sinContinuar, titulo: 'Marca tu pozo', listo: Boolean(pozo), aviso, respetar: respetaFila, mini: mini('tocar'), dibujo: gesto('tocar'), texto: `${movil ? 'Toca' : 'Haz clic en'} el mapa **donde está tu pozo** (es obligatorio). Luego lo puedes arrastrar.` }),
      { objetivo: 'pozo-distancia', tapar: sinPie, titulo: '¿No sabes dónde está?', tono: 'info', texto: 'Elige aquí **qué tan lejos** de la orilla está y yo lo pongo.' },
      { objetivo: 'orientar', enMapa: true, titulo: 'Hacia dónde va el equipo', tono: 'info', dibujo: movil ? gesto('mantener') : undefined, texto: 'Toca **Orientar el equipo** (o mantén presionada su zona) y elige un rumbo: así los paneles **no caen sobre tus cultivos**.' },
      seguir('a ponerle nombre', 'lienzo'),
    ],
    5: [
      { objetivo: '#np-nombre', titulo: 'Ponle nombre', listo: nombre.trim().length > 1, texto: 'Un nombre que reconozcas, por ejemplo **«Milpa del norte»**.' },
      { objetivo: 'continuar', titulo: '¡Listo!', animo: 'festejando', tono: 'bien', alTocar: true, boton: 'Entendido', texto: 'Toca **Guardar** y calculo su riego: bomba, paneles y costo.' },
    ],
  }[paso] ?? []
}

// El panel de rendimiento (BETA, mapa/panelRendimiento.js) se monta arriba a la derecha del mapa,
// justo donde va Hojita con su consejo, y quedaban encimados. La regla de las piezas flotantes: si
// se enciman, una se acomoda junto a la otra. Aquí el panel BAJA hasta debajo de Hojita y de su
// tarjeta (abierta o no) y vuelve a subir cuando el consejo se cierra.
function useApartarPanelRendimiento(raiz, abierta) {
  useEffect(() => {
    const caja = raiz.current
    if (!abierta || !caja) return undefined
    let cuadro = 0
    const acomodar = () => {
      cancelAnimationFrame(cuadro)
      cuadro = requestAnimationFrame(() => {
        const panel = caja.querySelector('.lil-gui.root'), hojita = caja.querySelector('[data-hojita-consejo]')
        // En la computadora el panel vive abajo a la izquierda (panelRendimiento.js): no comparte nada con
        // Hojita y no se mueve. Esto queda para el teléfono, donde van uno sobre otro.
        if (!panel || !hojita || !panel.offsetParent || !panel.classList.contains('gui-telefono')) return
        const r = hojita.getBoundingClientRect(), p = panel.getBoundingClientRect()
        const tarjeta = hojita.querySelector('[data-tarjeta-hud]')
        // Medida de MAQUETA (offset*), no la caja girada/escalada de su animación de entrada.
        const t = tarjeta?.offsetParent ? tarjeta.offsetParent.getBoundingClientRect().top + tarjeta.offsetTop + tarjeta.offsetHeight : 0
        const tl = tarjeta?.offsetParent ? tarjeta.offsetParent.getBoundingClientRect().left + tarjeta.offsetLeft : Infinity
        // Solo si de verdad comparten columna (en el teléfono el panel va a la izquierda, bajo Hojita).
        const deLado = p.right > Math.min(r.left, tl) && p.left < r.right
        // Lo que puso el panel al montarse, para devolvérselo cuando ya no estorba.
        panel.dataset.topPropio ??= panel.style.top
        panel.dataset.altoPropio ??= panel.style.maxHeight
        const base = panel.offsetParent.getBoundingClientRect().top
        const arriba = deLado ? Math.round(Math.max(r.bottom, t) - base + 8) : null
        const propio = parseFloat(panel.dataset.topPropio) || 0
        panel.style.top = arriba == null || arriba <= propio ? panel.dataset.topPropio : `${arriba}px`
        // Bajado, su alto sigue dejando libre lo de abajo: en escritorio la columna de botones (antes llegaba
        // hasta 96 px del fondo y la tapaba); en el teléfono, acotado como al abrirse.
        panel.style.maxHeight = arriba == null || arriba <= propio ? panel.dataset.altoPropio : innerWidth < 640 ? `min(55%, calc(100% - ${arriba + 118}px))` : `max(120px, calc(100% - ${arriba + 338}px))`
      })
    }
    // Aparecen y se van por el DOM (el panel lo monta el mapa; la tarjeta abre y cierra).
    const mo = new MutationObserver(acomodar)
    mo.observe(caja, { childList: true, subtree: true })
    addEventListener('resize', acomodar)
    acomodar()
    return () => { mo.disconnect(); removeEventListener('resize', acomodar); cancelAnimationFrame(cuadro) }
  }, [raiz, abierta])
}

function ConsejoFlotante({ paso, animo, texto, tono, movil, oculto = false, sinConsejos = false, onGuia, mensaje = null }) {
  const { tactil } = useModoEntrada()
  // Con la guía abierta TODO lo dice ella (también los avisos, en el paso que espera lo que los arregla): Hojita
  // se queda quieta. Con los consejos apagados (Preferencias) nunca se abre sola; tocarla sí la abre.
  const [abierto, setAbierto] = useState(() => !oculto && !sinConsejos)
  // Computadora: la tarjeta se mueve LIBRE y se lanza hacia cualquier lado para cerrarla, igual que la del mapa grande (lib/gestoCerrar.js).
  const { gesto, salida, estilo } = useGestoCerrar(() => setAbierto(false), !movil)
  // Un AVISO (algo mal, algo que impide seguir) Hojita lo DICE: se abre sola aunque se haya cerrado
  // y aunque la hoja del teléfono esté arriba (reportado: «cuando sale un aviso Hojita no se abre,
  // se queda en silencio»; con cada paso abriendo la hoja completa, el globo vivía escondido).
  const alerta = animo === 'preocupado'
  useEffect(() => { if (alerta && !oculto && !sinConsejos) setAbierto(true) }, [alerta, texto]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (oculto) setAbierto(false) }, [oculto])
  // Lo que falta para seguir (antes en el pie, junto a «Continuar»): con la tarjeta guardada, un mensaje NUEVO lo
  // dice Hojita en un globito corto que se va solo (o al tocarlo, que abre la tarjeta); con la tarjeta abierta,
  // va dentro de ella. Lo pasajero («Revisando…») no se dice en el globito: solo parpadearía.
  const [dicho, setDicho] = useState(null)
  const ultimo = useRef(mensaje)
  useEffect(() => {
    if (mensaje === ultimo.current) return undefined
    ultimo.current = mensaje
    if (oculto || sinConsejos || abierto || !mensaje || mensaje.endsWith('…')) { setDicho(null); return undefined }
    setDicho(mensaje)
    const t = setTimeout(() => setDicho(null), Math.max(4500, mensaje.length * 75))
    return () => clearTimeout(t)
  }, [mensaje]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (abierto || oculto) setDicho(null) }, [abierto, oculto])
  // Lo mismo que ya dice la tarjeta (un aviso) no se repite debajo.
  const sinTags = (t) => (t ?? '').replace(/\*\*/g, '')
  const faltante = mensaje && !alerta && sinTags(texto) !== mensaje ? mensaje : null
  const tarjeta = (
    <AnimatePresence>
      {abierto && (
        // Entra y sale como los avisos (toast-deck): cae como gota y se va subiendo mientras se apaga. Antes se
        // encogía hacia un lado y se leía como «se va mega rápido hacia un lado» (reportado).
        <motion.div role="status" data-tarjeta-hud="" initial={{ opacity: 0, y: -30, scaleX: 0.86, scaleY: 1.18 }} animate={{ opacity: 1, y: 0, scaleX: 1, scaleY: 1 }} exit={(!movil && salida) || { opacity: 0, y: -16, scale: 0.94, transition: { duration: 0.2 } }}
          transition={{ type: 'spring', stiffness: 420, damping: 22, mass: 0.9 }} style={{ transformOrigin: '50% 0%' }}
          // Teléfono: se desliza hacia ARRIBA, hacia Hojita (de lado no: peleaba con el toque y en Safari la
          // deformaba). Sigue al dedo con resistencia; pasado el umbral se recoge en Hojita (su salida) y
          // si no, regresa con resorte. Un toque corto sigue siendo toque («Guíame», ×).
          // Computadora: el arrastre vive en la caja de adentro (la de afuera ya anima su `y`).
          {...(movil ? { drag: 'y', dragSnapToOrigin: true, whileDrag: { scale: 0.97 }, dragConstraints: { top: 0, bottom: 0 }, dragElastic: { top: 0.7, bottom: 0.08 },
            onDragEnd: (_, i) => { if (i.offset.y < -48 || i.velocity.y < -450) setAbierto(false) } } : {})}
          className={cn('absolute z-10', movil ? 'np-vidrio np-vidrio--desenfoque top-12 right-0 w-[calc(100vw-24px)] max-w-[420px] rounded-2xl p-2.5 text-sm' : 'top-1 right-[60px] w-[min(350px,calc(100vw-160px))]')}>
          <motion.div {...(movil ? {} : { ...gesto, style: estilo })} className={cn('relative', !movil && 'cursor-grab rounded-2xl border bg-popover p-2.5 text-sm shadow-lg/10 active:cursor-grabbing')}>
          {/* Una fila: el dibujo de lo que pide el paso, el texto (que se parte por palabras) y, en su propia columna, la × (2.75rem con el dedo). */}
          <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
            <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-[color-mix(in_srgb,var(--success)_8%,var(--background))]"><DibujoPaso paso={paso} tactil={tactil} /></span>
            <AnimatePresence mode="wait" initial={false}>
              <motion.p key={texto} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16 }} className="min-w-[min(7rem,100%)] flex-1 wrap-break-word"><Marcado texto={texto} tono={tono ?? (animo === 'preocupado' ? 'aviso' : 'bien')} /></motion.p>
            </AnimatePresence>
            <button type="button" onClick={() => setAbierto(false)} aria-label="Esconder el consejo de Hojita" className={cn('-me-1.5 -mt-1.5 ms-auto grid shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent', tactil ? 'size-11' : 'size-7')}><XIcon className="size-3.5" /></button>
          </div>
          {faltante && <p className="mt-1.5 ms-[4.25rem] text-muted-foreground text-xs">Para seguir: {faltante}</p>}
          {onGuia && <button type="button" onClick={() => { setAbierto(false); onGuia() }} className="mt-2 ms-[4.25rem] flex h-7 items-center gap-1 rounded-full px-2 font-medium text-primary text-xs hover:bg-accent">Guíame paso a paso<ArrowRightIcon className="size-3.5" /></button>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
  // Su cara dice cómo va el paso aunque la tarjeta esté guardada (preocupada si algo lo impide).
  const hoja = <Hojita tam={movil ? 40 : 48} animo={animo} onClick={() => setAbierto((a) => !a)} className="drop-shadow-sm" />
  // El globito brota de Hojita (arriba a la derecha) hacia abajo, bajo la fila de botones; el recorte
  // crece desde la esquina de Hojita y el texto no se escala. Angosto: no llega a la columna de la derecha.
  const globito = (
    <AnimatePresence>
      {dicho && !abierto && (
        <motion.button key="dicho" type="button" data-dicho-hojita="" role="status" aria-live="polite" onClick={() => { setDicho(null); setAbierto(true) }}
          initial={{ opacity: 0, clipPath: 'inset(0px 0px calc(100% - 16px) calc(100% - 16px) round 12px)' }} animate={{ opacity: 1, clipPath: 'inset(0px 0px 0px 0px round 16px)' }}
          exit={{ opacity: 0, clipPath: 'inset(0px 0px calc(100% - 16px) calc(100% - 16px) round 12px)' }} transition={{ clipPath: { type: 'spring', stiffness: 420, damping: 32 }, opacity: { duration: 0.14 } }}
          className="np-vidrio np-vidrio--desenfoque absolute top-[52px] right-0 z-10 flex w-max max-w-[min(17rem,calc(100vw-88px))] items-start gap-2 rounded-2xl rounded-tr-md px-3 py-2 text-left text-sm">
          {alerta ? <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning-foreground" /> : <InfoIcon className="mt-0.5 size-4 shrink-0 text-primary" />}
          <span className="min-w-0 text-pretty">{dicho}<span className="mt-0.5 block font-medium text-primary text-xs">Toca para ver mi consejo</span></span>
        </motion.button>
      )}
    </AnimatePresence>
  )
  if (movil) return <div data-hojita-consejo="" className="pointer-events-auto relative shrink-0">{hoja}{tarjeta}{globito}</div>
  return <div data-hojita-consejo="" className="pointer-events-auto relative">{hoja}{tarjeta}{globito}</div>
}

function Stepper({ paso, ir, puedeSeguir = false }) {
  // La barra líquida de devl: cada paso la empuja y su frente tiembla al asentarse.
  // `touch-none` + `data-asa`: en el teléfono, desde aquí se arrastra la hoja (ver Movil).
  // Deslizar DE LADO sobre ella cambia de paso (pedido: «gestos»): a la izquierda, el siguiente (solo
  // si «Continuar» ya se puede); a la derecha, el anterior. Lo vertical sigue siendo de la hoja.
  const inicio = useRef(null)
  const soltar = (e) => {
    const i = inicio.current
    inicio.current = null
    if (!i || e.pointerId !== i.id) return
    const dx = e.clientX - i.x, dy = e.clientY - i.y
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.6) return
    if (dx < 0 && puedeSeguir) ir(paso + 1)
    else if (dx > 0 && paso > 1) ir(paso - 1)
  }
  return (
    <div data-asa="" className="touch-none px-5 pb-3" onPointerDown={(e) => { inicio.current = { id: e.pointerId, x: e.clientX, y: e.clientY } }} onPointerUp={soltar} onPointerCancel={() => { inicio.current = null }}>
      <div className="mb-1.5 flex items-center justify-between text-muted-foreground text-xs">
        <span>{PASOS[paso - 1]}</span><span className="tabular-nums">{paso} de 5</span>
      </div>
      <LiquidProgress value={(paso / PASOS.length) * 100} size="sm" aria-label="Avance del trazado" />
      <ol className="mt-1.5 flex gap-1" aria-label="Pasos">
        {PASOS.map((p, k) => <BotonPaso key={p} k={k} p={p} paso={paso} ir={ir} />)}
      </ol>
    </div>
  )
}

// Un paso del indicador; los que vienen después del actual dicen qué falta (ver lib/motivo.jsx).
function BotonPaso({ k, p, paso, ir }) {
  const m = useMotivo(k + 1 > paso ? `Completa el paso ${paso} primero` : null, 'w-full')
  return (
    <li className="flex-1">
      <span {...m.envoltura}>
        <button type="button" {...m.boton} disabled={Boolean(m.motivo)} onClick={() => ir(k + 1)} aria-label={`Paso ${k + 1}: ${p}`} aria-current={k + 1 === paso ? 'step' : undefined}
          className="block h-6 w-full rounded-md text-[11px] text-muted-foreground transition-colors enabled:hover:bg-accent disabled:opacity-40">{k + 1}</button>
      </span>
      {m.aviso}
    </li>
  )
}

/**
 * El mapa del trazado (la foto de satélite de MapaVivo) con lo que se va marcando encima: las
 * esquinas (marcadores que se arrastran), las orillas con su medida, los mecates pintados, el
 * pozo y su tubería. Los toques dependen del paso: 1 marca esquinas, 2 pinta, 4 pone el pozo.
 */
// Del mapa grande se trae todo menos lo que estorba al trazar (negocios, nubes, el riego de otras parcelas).
const NO_AL_TRAZAR = ['negocios', 'cielo', 'riego', 'equipo', 'mecates']
// El pincel de «Sin usar»: borra lo pintado (lo que no se pinta se guarda como sin usar).
const SIN_USAR = 'sin-usar'
// La cifra viva del arrastre (np-cifra) va arriba en el teléfono, justo donde abre la tarjeta de Hojita:
// se encimaba (reportado). Al empezar cada arrastre se mide y, si la pisa (o al panel de rendimiento
// abierto), baja hasta debajo de ella. Una vez por arrastre, no por cuadro.
function apartarCifra(cifra) {
  const caja = cifra.parentElement
  caja.style.top = ''; caja.style.bottom = ''
  const estorban = [...(cifra.closest('[role=dialog]')?.querySelectorAll('[data-hojita-consejo] [data-tarjeta-hud], .lil-gui.root:not(.closed)') ?? [])]
    .map((e) => e.getBoundingClientRect()).sort((a, b) => a.top - b.top)
  // Recién mostrada está a media animación (escalada) y aún sin texto: se mide su sitio, con un ancho de pastilla llena.
  const r = cifra.getBoundingClientRect(), w = Math.max(cifra.offsetWidth, 240), izq = r.left + r.width / 2 - w / 2
  let dy = 0
  for (const b of estorban) if (izq < b.right && izq + w > b.left && r.top + dy < b.bottom && r.top + dy + cifra.offsetHeight > b.top) dy = b.bottom + 8 - r.top
  if (dy) { caja.style.top = `${caja.offsetTop + dy}px`; caja.style.bottom = 'auto' }
}

const BOTON = 'np-vidrio grid size-10 place-items-center rounded-full'

/**
 * El ^ que sube la hoja, dentro del conjunto líquido de la fila de abajo. NO entra ni sale por presencia: su `ancho`
 * (rem, un MotionValue) es lo único que anima, con el resorte `gota`, y de él salen TODAS las partes en el mismo cuadro:
 * el hueco que abre en la fila (la pastilla se acorta o se alarga), su posición (queda fija donde vive: nace DENTRO de
 * la pastilla y al irse se reabsorbe en ella), su tamaño (con el rebote del resorte) y su estirón (según la velocidad,
 * más largo hacia donde crece y se redondea al asentarse). Si la hoja cambia a mitad, el resorte sigue desde donde
 * está y con la velocidad que llevaba (animate recibe getVelocity()). Sin movimiento: aparece y desaparece seco.
 */
const ANCHO_SUBIR = 3 // rem: el botón (2.5) más el respiro hasta el siguiente
function SubirHoja({ activo, onSubir }) {
  const quieto = useReducedMotion()
  const ancho = useMotionValue(activo ? ANCHO_SUBIR : 0)
  const llevaba = useRef(null)
  useEffect(() => {
    llevaba.current?.stop()
    llevaba.current = animate(ancho, activo ? ANCHO_SUBIR : 0, quieto ? { duration: 0 } : { ...resortes.gota, velocity: ancho.getVelocity() })
  }, [activo, quieto, ancho])
  const vel = useVelocity(ancho)
  const estiron = useTransform(vel, (v) => Math.min(0.45, Math.abs(v) * 0.014))
  const crece = useTransform(ancho, (a) => Math.max(0, Math.min(1.25, a / ANCHO_SUBIR)))
  const scaleX = useTransform([crece, estiron], ([c, e]) => c * (1 + e))
  const scaleY = useTransform([crece, estiron], ([c, e]) => c * (1 - 0.6 * e))
  const w = useTransform(ancho, (a) => `${Math.max(0, a)}rem`)
  const x = useTransform(ancho, (a) => `${a - ANCHO_SUBIR}rem`)
  return (
    <motion.div style={{ width: w }} inert={!activo} className="shrink-0">
      <motion.span style={{ x, scaleX, scaleY }} className="block size-10">
        <motion.button data-liquido="" type="button" onClick={onSubir} aria-label="Subir la hoja del paso" whileTap={APRIETA} transition={resortes.vivo}
          className="np-pieza pointer-events-auto grid size-10 place-items-center rounded-full"><ChevronUpIcon className="size-5" /></motion.button>
      </motion.span>
    </motion.div>
  )
}

function Lienzo({ mapaRef, paso, vertices, setVertices, rejilla, porClave, vigentes, setCeldas, cultivo, cultivoDe, pozo, tubo, onPozo, parcelas, base, grupos, industrial, movil, tapadoAbajo, yHoja, arribaHoja = 64, cultivos = [], expandidas = {}, partir, unir, zonasConflicto = null, colocando = null, onColocar, onCancelarColocar, setCultivo, cuantos, subirHoja = null, anguloRejilla = 0, red = null, equipo = null, onOrientar, orientacion = null, sinTuberia = null, errorTrazo = null }) {
  // Los datos del estado (clima y suelo) de la vista compartida con el mapa grande (mapa/vista.js).
  const [{ datos: datosMapa }] = useVista()
  const [map, setMap] = useState(null)
  // El mapa se arma cuando el asistente TERMINÓ de crecer desde su botón (~0.4 s): armarlo en el
  // mismo cuadro trababa los primeros cuadros del crecimiento (medido: un salto de 160 ms).
  const [montarMapa, setMontarMapa] = useState(false)
  const presente = useIsPresent()
  // El mapa (WebGL) se monta cuando la pantalla YA terminó de crecer: a la mitad, su arranque trababa
  // la animación en el teléfono.
  useEffect(() => { const t = setTimeout(() => setMontarMapa(true), movil ? 600 : 420); return () => clearTimeout(t) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [menu, setMenu] = useState(null) // { clave, x, y }: el menú de UN mecate (mantener presionado)
  // La cuadrícula a escala (mapa/mallaEscala.js): se prende y se apaga; se recuerda en el aparato.
  const [conMalla, setConMalla] = useState(() => { try { return localStorage.getItem('simdes:np-malla') !== '0' } catch { return true } })
  const [pasoMalla, setPasoMalla] = useState(null)
  const malla = useRef(null)
  useEffect(() => { if (paso !== 2) setMenu(null) }, [paso])
  const yQuieto = useMotionValue(0)
  const yH = yHoja ?? yQuieto
  // Teléfono: lo de abajo del mapa (flotantes del paso, columna de botones y la fila pastilla + subir + cuadrícula) es
  // UNA pila anclada al borde de la hoja (`top: yH` y -translate-y-full): crece hacia arriba según su contenido real,
  // sin números en px. Cuando la hoja sube y ya no caben todos, los botones salen uno por uno hacia la derecha, los
  // MENOS importantes primero; acercar y alejar son los últimos en irse. Las medidas salen del font-size de <html>
  // (la letra va del 80 al 140 %) y de la fila ya dibujada.
  const filaRef = useRef(null)
  const cabenDe = (v) => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    const fila = filaRef.current?.offsetHeight ?? 2.5 * rem
    return Math.max(0, Math.min(6, Math.floor((v - arribaHoja - fila - 1 * rem + 0.375 * rem) / (2.875 * rem))))
  }
  const [caben, setCaben] = useState(() => cabenDe(yH.get()))
  const recontar = () => setCaben((c) => { const n = cabenDe(yH.get()); return n === c ? c : n })
  useEffect(() => yH.on('change', recontar), [yH]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!movil || !filaRef.current) return undefined
    const ro = new ResizeObserver(recontar); ro.observe(filaRef.current)
    return () => ro.disconnect()
  }, [movil]) // eslint-disable-line react-hooks/exhaustive-deps
  const hojaAltaDe = (v) => v < arribaHoja + 140
  const [hojaAlta, setHojaAlta] = useState(() => hojaAltaDe(yH.get()))
  useEffect(() => yH.on('change', (v) => setHojaAlta((a) => (hojaAltaDe(v) === a ? a : !a))), [yH]) // eslint-disable-line react-hooks/exhaustive-deps
  const rumbo = useMotionValue(0), inclinacion = useMotionValue(0)
  const [en3d, setEn3d] = useState(false)
  const dameMapa = useCallback(() => mapaRef.current?.mapa(), [mapaRef])
  const vivo = useRef({})
  vivo.current = { ...vivo.current, paso, vertices, porClave, vigentes, cultivo, onPozo, pozo, colocando, onColocar, angulo: anguloRejilla, centroPaneles: equipo?.centroPaneles, expandidas, cultivoDe, sinTuberia }
  const esquinas = useRef([])
  const marcaPozo = useRef(null)
  // El anillo de UNA esquina (DropletRing de devl): se abre al tocarla sin arrastrar.
  const [anilloEsq, setAnilloEsq] = useState(null) // { i, x, y } en px del mapa
  const ultimoAnillo = useRef({ x: -999, y: -999, i: 0 })
  if (anilloEsq) ultimoAnillo.current = anilloEsq
  const abrirAnillo = useRef(null)
  abrirAnillo.current = (i) => {
    const v = i == null || !map ? null : vivo.current.vertices[i]
    if (!v) { setAnilloEsq(null); return }
    const q = map.project(v), ancho = map.getContainer().clientWidth, medio = (movil ? 168 : 176) / 2
    // Centrado en la cabeza de la chincheta; sin meterse bajo la columna de botones de la derecha.
    setAnilloEsq({ i, x: Math.max(medio, Math.min(q.x, ancho - medio - 60)), y: q.y - 24 })
  }
  useEffect(() => { setAnilloEsq(null) }, [paso, vertices.length])
  useEffect(() => {
    if (!anilloEsq || !map) return undefined
    const cerrar = () => setAnilloEsq(null)
    const tecla = (e) => { if (e.key === 'Escape') cerrar() }
    map.on('movestart', cerrar); addEventListener('keydown', tecla)
    return () => { map.off('movestart', cerrar); removeEventListener('keydown', tecla) }
  }, [anilloEsq, map])

  // ── Arrastre EN VIVO (esquina, mover, girar) ──
  // Mientras se arrastra nada pasa por React. Lo que se VE pegado (contorno, cuadrícula, chinchetas,
  // medidas y asa) se escribe en el MISMO manejador del puntero (pintarYa): la capa three del trazo
  // (mapa/trazoCapa3d.js) toma los vértices de sus búferes y pide un cuadro, y las piezas DOM se mueven
  // con setLngLat; el `render` del mapa de ese cuadro y el DOM salen juntos. Antes el contorno iba por
  // `setData` (worker de MapLibre, 1 a 3 cuadros tarde) y se quedaba atrás de las chinchetas. Lo demás
  // (árboles aplastados, malla a escala, cifra) va en un rAF; al soltar, UN setVertices.
  const enVivo = useRef(null) // { vs, grados } mientras dura el arrastre
  const cuadroVivo = useRef(0)
  const cifraCaja = useRef(null)
  const colocarAsa = useRef(null)
  const trazo = useRef(null) // CapaTrazo3D, solo en el paso 1
  const medidas = useRef([]) // una pastilla DOM por orilla
  // Las medidas de cada orilla, en el DOM (antes símbolos de MapLibre: también llegaban tarde). Las de
  // orillas cortas en pantalla se esconden (como hacía el choque de símbolos).
  const esconderCortas = useCallback(() => {
    for (const mk of medidas.current) {
      if (!mk.__a) continue
      const a = map.project(mk.__a), b = map.project(mk.__b)
      mk.getElement().classList.toggle('np-medida--oculta', Math.hypot(a.x - b.x, a.y - b.y) < 64)
    }
  }, [map])
  const ponerMedidas = useCallback((vs) => {
    if (!map) return
    const lista = medidas.current, lados = vs.length >= 3 ? vs.length : Math.max(0, vs.length - 1)
    while (lista.length > lados) lista.pop().remove()
    while (lista.length < lados) {
      const el = document.createElement('div')
      el.className = 'np-medida'
      const mk = new maplibregl.Marker({ element: el, anchor: 'center', opacity: '1', opacityWhenCovered: '1' })
      mk._updateOpacity = () => {}
      lista.push(mk.setLngLat(vs[0]).addTo(map))
    }
    lista.forEach((mk, i) => {
      const a = vs[i], b = vs[(i + 1) % vs.length], t = `${Math.round(distanciaM(a, b))} m`, el = mk.getElement()
      mk.__a = a; mk.__b = b
      mk.setLngLat([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
      if (el.textContent !== t) el.textContent = t
    })
    esconderCortas()
  }, [map, esconderCortas])
  // Lo pegado, en el acto (ver arriba). `angulo` de la rejilla: el del estado en reposo, el automático
  // en vivo; `forma` falso al mover o girar (la triangulación no cambia).
  const pintarYa = useCallback((vs, { angulo = anguloAuto(vs), forma = true } = {}) => {
    if (!map || map._removed) return
    const area = vs.length >= 3 ? areaPoligonoM2(vs) : 0
    trazo.current?.actualizar(vs, { angulo, forma, malla: mecatesDe(area) <= MAX_MECATES_PARCELA, cruza: vs.length >= 4 && seCruza(vs) })
    esquinas.current.forEach((mk, i) => { if (vs[i] && !mk.__arrastrando) mk.setLngLat(vs[i]) })
    ponerMedidas(vs)
    colocarAsa.current?.()
  }, [map, ponerMedidas])
  const pintarVivo = useCallback(() => {
    cuadroVivo.current = 0
    const v = enVivo.current
    if (!v || !map || map._removed) return
    const { vs, grados } = v, { claro } = vivo.current
    const area = vs.length >= 3 ? areaPoligonoM2(vs) : 0
    malla.current?.huecos(vs.length >= 3 ? vs : null)
    mapaRef.current?.aplastarEn(vs.length >= 3 ? vs : null, claro)
    const c = cifraCaja.current?.children
    if (c) { c[0].textContent = mecatesHumano(area); c[1].textContent = `${Math.round(area).toLocaleString('es-MX')} m²`; c[2].textContent = grados == null ? '' : `${grados > 0 ? '+' : ''}${grados}°` }
  }, [map, mapaRef])
  // El contorno se aviva mientras se arrastra y vuelve suave al soltar (sus transiciones, en las capas).
  const latido = useCallback((vivo) => {
    trazo.current?.latir(vivo)
    if (!map || map._removed || !map.getLayer('np-borde')) return
    map.setPaintProperty('np-relleno', 'fill-opacity', vivo ? 0.2 : 0.1)
    map.setPaintProperty('np-borde-halo', 'line-opacity', vivo ? 0.45 : 0.22)
    map.setPaintProperty('np-borde-halo', 'line-width', vivo ? 14 : 9)
    map.setPaintProperty('np-borde', 'line-width', vivo ? 3.2 : 2.5)
  }, [map])
  const previa = useCallback((vs, grados = null, forma = true) => {
    if (!enVivo.current) { if (cifraCaja.current) { cifraCaja.current.hidden = false; apartarCifra(cifraCaja.current) } latido(true) }
    enVivo.current = { vs, grados }
    pintarYa(vs, { forma })
    if (!cuadroVivo.current) cuadroVivo.current = requestAnimationFrame(pintarVivo)
  }, [pintarVivo, pintarYa, latido])
  const soltarVivo = useCallback(() => {
    cancelAnimationFrame(cuadroVivo.current); cuadroVivo.current = 0
    const v = enVivo.current
    enVivo.current = null
    if (cifraCaja.current) cifraCaja.current.hidden = true
    if (v) { latido(false); setVertices(v.vs) }
  }, [setVertices, latido])
  useEffect(() => () => cancelAnimationFrame(cuadroVivo.current), [])
  // En el paso 1 el trazo lo dibuja la capa three (contorno, relleno y cuadrícula); sus capas 2D se
  // apagan y de los mecates solo quedan los ya sembrados (al editar). Los demás pasos siguen igual.
  useEffect(() => {
    if (!map || paso !== 1) return undefined
    const capa = new CapaTrazo3D()
    map.addLayer(capa, map.getLayer('np-medidas') ? 'np-medidas' : undefined)
    trazo.current = capa
    const apagadas = ['np-relleno', 'np-borde-halo', 'np-borde', 'np-rejilla'].filter((id) => map.getLayer(id))
    for (const id of apagadas) map.setLayoutProperty(id, 'visibility', 'none')
    if (map.getLayer('np-celdas')) map.setFilter('np-celdas', ['has', 'color'])
    map.on('move', esconderCortas)
    return () => {
      trazo.current = null
      medidas.current.forEach((mk) => mk.remove()); medidas.current = []
      map.off('move', esconderCortas)
      if (map._removed) return
      if (map.getLayer(capa.id)) map.removeLayer(capa.id)
      for (const id of apagadas) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible')
      if (map.getLayer('np-celdas')) map.setFilter('np-celdas', null)
    }
  }, [map, paso, esconderCortas])

  // Las fuentes y capas propias, una vez que el mapa está listo.
  useEffect(() => {
    if (!montarMapa) return undefined
    // El mapa llega TARDE (se arma tras el crecimiento): se espera a que exista y a que su estilo
    // esté listo, reintentando, en vez de depender del orden en que React monta las piezas.
    let m = null, vivo = true, reintento = 0
    // Se vuelve a pedir el mapa ACTUAL en cada intento: en desarrollo React monta dos veces y el
    // primero se destruye (su estilo nunca carga). Con el estilo listo basta para poner capas
    // (isStyleLoaded da falso mientras cargan teselas, y su «load» ya pudo haber pasado).
    const probar = () => {
      if (!vivo) return
      m = mapaRef.current?.mapa()
      if (m && !m._removed && m.style?._loaded) montar(); else reintento = setTimeout(probar, 80)
    }
    const montar = () => {
      if (!vivo) return
      // Si ESTE mapa se destruye (se rehace el lienzo, pérdida de contexto), se suelta y se busca el
      // nuevo: antes los efectos seguían usándolo y `getSource` de un mapa sin estilo tumbaba el
      // asistente («Esta parte no se pudo mostrar», visto en teléfono).
      m.once('remove', () => { if (vivo) { setMap(null); reintento = setTimeout(probar, 80) } })
      if (m.getSource('np-celdas')) { setMap(m); return }
      const agua = colorDe('var(--agua)'), borde = colorDe('var(--oro)')
      for (const id of ['np-celdas', 'np-trazo', 'np-medidas', 'np-tubo', 'np-red', 'np-equipo', 'np-guia']) m.addSource(id, { type: 'geojson', data: VACIO })
      // Debajo de los árboles 3D: el trazo va en el SUELO y los árboles se paran encima (antes el
      // relleno tapaba a los que estaban delante: «no hay atrás ni adelante», reportado). Si los
      // árboles todavía no existen, debajo de la orilla, que es donde ellos se meten después.
      const debajo = bajoLo3d(m)
      const addLayer = (capa) => m.addLayer(capa, capa.type === 'symbol' ? undefined : debajo)
      addLayer({ id: 'np-celdas', type: 'fill', source: 'np-celdas', paint: { 'fill-color': ['coalesce', ['get', 'color'], 'rgb(255,255,255)'], 'fill-opacity': ['case', ['boolean', ['get', 'sinTubo'], false], 0.88, ['has', 'color'], 0.62, 0.1] } })
      // Los mecates en el dorado del trazo: la cuadrícula a escala es blanca y fina, y se confundían (pedido).
      addLayer({ id: 'np-rejilla', type: 'line', source: 'np-celdas', paint: { 'line-color': colorDe('var(--oro)'), 'line-opacity': 0.9, 'line-width': 1.3 } })
      // El contorno: relleno tenue, una orilla ancha y suave del mismo oro (se lee como agua que moja el
      // borde) y la línea encima. Laten al arrastrar y al soltar (latido): transiciones de MapLibre que
      // solo pintan mientras duran; en reposo, 0 cuadros.
      const suave = { duration: 420, delay: 0 }
      addLayer({ id: 'np-relleno', type: 'fill', source: 'np-trazo', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': borde, 'fill-opacity': 0.1, 'fill-opacity-transition': suave, 'fill-color-transition': suave } })
      addLayer({ id: 'np-borde-halo', type: 'line', source: 'np-trazo', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': borde, 'line-width': 9, 'line-blur': 3, 'line-opacity': 0.22, 'line-opacity-transition': suave, 'line-width-transition': suave, 'line-color-transition': suave } })
      addLayer({ id: 'np-borde', type: 'line', source: 'np-trazo', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': borde, 'line-width': 2.5, 'line-width-transition': suave, 'line-color-transition': suave } })
      // El hilo que va de la última esquina al puntero (y de vuelta a la 1): dónde caería la siguiente.
      addLayer({ id: 'np-guia', type: 'line', source: 'np-guia', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': borde, 'line-width': 2, 'line-opacity': 0.9, 'line-dasharray': [1.2, 1.6] } })
      // Las esquinas ya no son capa: son chinchetas del DOM (abajo), que ni los árboles 3D ni el relieve
      // tapan (una capa `circle` quedaba bajo los árboles y «se perdía»).
      addLayer({ id: 'np-tubo', type: 'line', source: 'np-tubo', layout: { 'line-cap': 'round' }, paint: { 'line-color': agua, 'line-width': 3, 'line-dasharray': [2, 1.5] } })
      // La red de tubería (asistente viejo): con halo claro, que sobre la foto no se pierda.
      addLayer({ id: 'np-red-halo', type: 'line', source: 'np-red', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': 'rgb(255,255,255)', 'line-width': 5, 'line-opacity': 0.75 } })
      addLayer({ id: 'np-red', type: 'line', source: 'np-red', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': agua, 'line-width': 2.6 } })
      // El equipo: recinto punteado, la línea bomba → paneles y las piezas (terracota, como el viejo).
      const equipo = colorDe('color-mix(in srgb, var(--tierra) 70%, #a33c1f)')
      addLayer({ id: 'np-equipo-recinto', type: 'fill', source: 'np-equipo', filter: ['==', ['get', 'pieza'], 'recinto'], paint: { 'fill-color': equipo, 'fill-opacity': 0.1 } })
      addLayer({ id: 'np-equipo-filo', type: 'line', source: 'np-equipo', filter: ['==', ['get', 'pieza'], 'recinto'], paint: { 'line-color': equipo, 'line-width': 1.5, 'line-dasharray': [3, 2] } })
      addLayer({ id: 'np-equipo-linea', type: 'line', source: 'np-equipo', filter: ['==', ['get', 'pieza'], 'linea'], layout: { 'line-cap': 'round' }, paint: { 'line-color': equipo, 'line-width': 2, 'line-dasharray': [1, 1.6] } })
      addLayer({ id: 'np-equipo-piezas', type: 'fill', source: 'np-equipo', filter: ['in', ['get', 'pieza'], ['literal', ['paneles', 'controlador']]], paint: { 'fill-color': equipo, 'fill-opacity': 0.78 } })
      // La medida de cada orilla en una pastilla clara con filo de oro (antes, letra blanca con halo negro).
      const pastilla = pastillaMedida()
      if (!m.hasImage('np-pastilla')) m.addImage('np-pastilla', pastilla.imagen, pastilla.opciones)
      addLayer({ id: 'np-medidas', type: 'symbol', source: 'np-medidas', layout: { 'icon-image': 'np-pastilla', 'icon-text-fit': 'both', 'icon-text-fit-padding': [2, 6, 2, 6], 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5, 'symbol-placement': 'point', 'text-allow-overlap': false, 'icon-allow-overlap': false }, paint: { 'text-color': colorDe('color-mix(in srgb, var(--oro) 22%, black)') } })
      setMap(m)
    }
    probar()
    return () => { vivo = false; clearTimeout(reintento) }
  }, [mapaRef, montarMapa])
  // Tocar el mapa: una esquina (paso 1, ya de cerca) o el pozo (paso 4). Toque PROPIO por pointer:
  // el `click` de MapLibre se pierde si el dedo tiembla más de 3 px (clickTolerance), y en el
  // teléfono eso es casi siempre. Cuenta como toque: sin un segundo dedo, menos de 600 ms y a lo más
  // 12 px (dedo) o 5 px (ratón); el punto es donde BAJÓ el dedo, aunque el mapa se haya corrido.
  useEffect(() => {
    if (!map) return undefined
    const caja = map.getCanvasContainer(), lienzo = map.getCanvas()
    const toques = new Set()
    let t = null
    const bajar = (e) => {
      if (e.pointerType === 'touch') toques.add(e.pointerId)
      if (toques.size > 1 || (e.pointerType === 'mouse' && e.button !== 0) || e.target.closest?.('.maplibregl-marker')) { t = null; return }
      const r = lienzo.getBoundingClientRect(), ll = map.unproject([e.clientX - r.left, e.clientY - r.top])
      t = { id: e.pointerId, x: e.clientX, y: e.clientY, t0: e.timeStamp, tol: e.pointerType === 'mouse' ? 5 : 12, ll: [ll.lng, ll.lat] }
    }
    const subir = (e) => {
      toques.delete(e.pointerId)
      const g = t
      if (!g || g.id !== e.pointerId) return
      t = null
      // Después del `touchend`/`mouseup` (un turno): MapLibre procesa ese fin de gesto y DETIENE la
      // cámara en curso; con el toque en el mismo `pointerup`, el vuelo al ras de lejos (flyTo a z17.5)
      // nacía y moría en el teléfono («tocar el mapa ya no acerca», desde el toque propio).
      if (e.type === 'pointerup' && e.timeStamp - g.t0 < 600 && Math.hypot(e.clientX - g.x, e.clientY - g.y) <= g.tol) setTimeout(() => { if (!map._removed) toque(g.ll) })
    }
    const toque = (ll) => {
      const { paso: p, onPozo: poner } = vivo.current
      if (p === 1) {
        if (vivo.current.colocando) { vivo.current.onColocar?.(ll); return }
        if (map.getZoom() < ZOOM_TRAZO) { map.flyTo({ center: ll, zoom: 17.5, duration: 900 }); return }
        const n = esquinaNueva(vivo.current.vertices, ll)
        if (n) setVertices(n)
      } else if (p === 4) poner(ll)
    }
    caja.addEventListener('pointerdown', bajar, true)
    addEventListener('pointerup', subir, true); addEventListener('pointercancel', subir, true)
    return () => { caja.removeEventListener('pointerdown', bajar, true); removeEventListener('pointerup', subir, true); removeEventListener('pointercancel', subir, true) }
  }, [map, setVertices])
  useEffect(() => {
    if (!map) return
    map.getCanvas().style.cursor = paso === 1 || paso === 4 || paso === 2 ? 'crosshair' : ''
    // Donde tocar significa algo (esquinas, pintar, el pozo), el doble toque NO acerca: tocar un
    // mecate y enseguida mantenerlo presionado contaba como doble clic y el mapa se movía debajo.
    if ([1, 2, 4].includes(paso)) map.doubleClickZoom.disable(); else map.doubleClickZoom.enable()
  }, [map, paso])

  // La silueta del tamaño que se va a colocar sigue al puntero (con ratón; en el teléfono no hay
  // puntero sin tocar, así que ahí solo está la pastilla con la instrucción).
  useEffect(() => {
    if (!map || map._removed) return undefined
    const ID = 'np-fantasma'
    if (!map.getSource(ID)) {
      map.addSource(ID, { type: 'geojson', data: VACIO })
      const oro = colorDe('var(--oro)')
      map.addLayer({ id: `${ID}-relleno`, type: 'fill', source: ID, paint: { 'fill-color': oro, 'fill-opacity': 0.14 } }, map.getLayer('np-medidas') ? 'np-medidas' : undefined)
      map.addLayer({ id: `${ID}-borde`, type: 'line', source: ID, paint: { 'line-color': oro, 'line-width': 2, 'line-dasharray': [2, 1.4] } }, map.getLayer('np-medidas') ? 'np-medidas' : undefined)
    }
    const fuente = map.getSource(ID)
    if (!colocando || paso !== 1) { fuente.setData(VACIO); return undefined }
    const mover = (e) => {
      if (e.originalEvent?.pointerType === 'touch') return
      const a = rectanguloDesdeCentro([e.lngLat.lng, e.lngLat.lat], colocando.cols * 20, colocando.filas * 20)
      fuente.setData({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...a, a[0]]] } })
    }
    map.on('mousemove', mover)
    return () => { map.off('mousemove', mover); if (!map._removed) map.getSource(ID)?.setData(VACIO) }
  }, [map, colocando, paso])

  // MOVER la parcela: arrastrar desde DENTRO de ella la traslada entera (sin modos ni botones, como
  // pintar en el paso 2: empezar fuera mueve el mapa; dos dedos, siempre el mapa).
  useEffect(() => {
    if (!map || paso !== 1) return undefined
    const caja = map.getCanvasContainer(), lienzo = map.getCanvas()
    const tp = map.dragPan?._touchPan
    let bloqueo = false
    if (tp) tp._shouldBePrevented = (n) => bloqueo && n < 2
    const toques = new Set()
    let gesto = null
    const llDe = (x, y) => { const r = lienzo.getBoundingClientRect(), ll = map.unproject([x - r.left, y - r.top]); return [ll.lng, ll.lat] }
    const bajar = (e) => {
      if (e.pointerType === 'touch') { toques.add(e.pointerId); if (toques.size >= 2) { if (gesto?.movido) soltarVivo(); gesto = null; bloqueo = false; return } }
      else if (e.button !== 0) return
      const { vertices: vs, colocando: col } = vivo.current
      if (col || vs.length < 3 || e.target.closest?.('.maplibregl-marker')) return
      const p0 = llDe(e.clientX, e.clientY)
      if (!pointInRing(p0[0], p0[1], vs)) return
      e.preventDefault(); bloqueo = true
      gesto = { id: e.pointerId, p0, base: vs, x0: e.clientX, y0: e.clientY, movido: false }
    }
    const mover = (e) => {
      if (!gesto || e.pointerId !== gesto.id || toques.size >= 2) return
      if (!gesto.movido && Math.hypot(e.clientX - gesto.x0, e.clientY - gesto.y0) <= 5) return
      if (!gesto.movido) { gesto.movido = true; lienzo.style.cursor = 'grabbing' }
      const p = llDe(e.clientX, e.clientY), dx = p[0] - gesto.p0[0], dy = p[1] - gesto.p0[1]
      previa(gesto.base.map(([x, y]) => [x + dx, y + dy]), null, false)
    }
    const subir = (e) => {
      toques.delete(e.pointerId)
      if (gesto && e.pointerId === gesto.id) { if (gesto.movido) { lienzo.style.cursor = 'crosshair'; soltarVivo() } gesto = null; bloqueo = false }
    }
    caja.addEventListener('pointerdown', bajar, true)
    addEventListener('pointermove', mover)
    addEventListener('pointerup', subir)
    addEventListener('pointercancel', subir)
    return () => {
      caja.removeEventListener('pointerdown', bajar, true)
      removeEventListener('pointermove', mover); removeEventListener('pointerup', subir); removeEventListener('pointercancel', subir)
      if (tp) delete tp._shouldBePrevented
    }
  }, [map, paso, previa, soltarVivo])

  // GIRAR la parcela: una perilla junto a la esquina más alta EN PANTALLA, afuera de la parcela (en la
  // dirección centro → esquina, lo bastante lejos para no pisar su chincheta) y siempre dentro de la
  // vista. Se arrastra alrededor y la parcela gira en su centro; la perilla se queda pegada a ESA
  // esquina mientras gira (antes se iba con el dedo, lejos de la parcela). En METROS locales
  // (rotarVertices), así un cuadrado sigue cuadrado.
  const asa = useRef(null)
  useEffect(() => {
    if (!map || paso !== 1 || vertices.length < 3 || colocando) { asa.current?.remove(); asa.current = null; colocarAsa.current = null; return undefined }
    const radio = movil ? 70 : 64
    const colocar = () => {
      const mk = asa.current, vs = enVivo.current?.vs ?? vivo.current.vertices
      if (!mk || vs.length < 3) return
      const pts = vs.map((v) => map.project(v))
      let i = mk.__girando ? mk.__ancla : -1
      if (!(i >= 0 && i < pts.length)) { i = 0; for (let k = 1; k < pts.length; k++) if (pts[k].y < pts[i].y) i = k }
      mk.__ancla = i
      let cx = 0, cy = 0
      for (const q of pts) { cx += q.x; cy += q.y }
      const a = pts[i], l = Math.hypot(a.x - cx / pts.length, a.y - cy / pts.length)
      const ux = l > 1 ? (a.x - cx / pts.length) / l : 0, uy = l > 1 ? (a.y - cy / pts.length) / l : -1
      // Dentro de la vista, sin meterse bajo la barra de arriba ni la columna de botones de la derecha.
      const { clientWidth: W, clientHeight: H } = map.getContainer()
      const dx = Math.min(W - 72, Math.max(30, a.x + ux * radio)) - a.x, dy = Math.min(H - 30, Math.max(70, a.y + uy * radio)) - a.y
      mk.setLngLat(vs[i]).setOffset([dx, dy])
      // El hilo apunta de la perilla a su esquina (bajo la chincheta, que lo tapa al llegar).
      const el = mk.getElement()
      el.style.setProperty('--np-asa-ang', `${Math.atan2(dx, -dy).toFixed(3)}rad`)
      el.style.setProperty('--np-asa-largo', `${Math.max(0, Math.hypot(dx, dy) - 12).toFixed(0)}px`)
    }
    if (!asa.current) {
      const el = document.createElement('div')
      el.className = 'np-asa-giro'
      el.innerHTML = '<span class="np-asa-tallo" aria-hidden="true"></span><span class="np-asa-perilla" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/></svg></span>'
      el.setAttribute('role', 'slider'); el.setAttribute('aria-label', 'Girar la parcela (arrástralo alrededor)')
      const mk = soltarConDosDedos(new maplibregl.Marker({ element: el, anchor: 'center', draggable: true, clickTolerance: 6, opacity: '1', opacityWhenCovered: '1' }))
      mk._updateOpacity = () => {} // nunca se oculta bajo el relieve (y no lee la profundidad en cada cuadro)
      let base = null, centro = null, previo = 0, giro = 0, dedo = null
      // El ángulo se mide desde el centro de la parcela hasta el DEDO y se ACUMULA de a poco (sin salto al
      // cruzar ±180°). MapLibre mueve el marcador al dedo antes de avisar `drag`; previa → colocar lo
      // devuelve a su esquina en el mismo manejador, así que en pantalla nunca se despega.
      const seguir = (e) => { dedo = [e.clientX, e.clientY] }
      const dejar = () => { removeEventListener('pointermove', seguir); removeEventListener('pointerup', dejar); removeEventListener('pointercancel', dejar) }
      el.addEventListener('pointerdown', (e) => { seguir(e); addEventListener('pointermove', seguir); addEventListener('pointerup', dejar); addEventListener('pointercancel', dejar) })
      const angulo = () => { const r = map.getCanvas().getBoundingClientRect(), c = map.project(centro); return Math.atan2(dedo[1] - r.top - c.y, dedo[0] - r.left - c.x) }
      mk.on('dragstart', () => { mk.__girando = true; base = vivo.current.vertices; centro = centroDe(base); previo = angulo(); giro = 0; el.classList.add('girando') })
      mk.on('drag', () => {
        const a = angulo()
        let d = a - previo
        d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI
        giro += d; previo = a
        previa(rotarVertices(base, centro, -giro), Math.round((((giro * 180) / Math.PI) % 360 + 540) % 360 - 180), false)
      })
      mk.on('dragend', () => { mk.__girando = false; el.classList.remove('girando'); asentar(el); soltarVivo() })
      asa.current = mk.setLngLat(vertices[0]).addTo(map)
    }
    colocarAsa.current = colocar
    colocar()
    map.on('move', colocar)
    return () => map.off('move', colocar)
  }, [map, paso, vertices, colocando, previa, soltarVivo, movil])
  useEffect(() => () => asa.current?.remove(), [])

  // El HILO de la siguiente esquina (con ratón): de la última al puntero y de vuelta a la 1; con la
  // parcela cerrada, por la orilla donde entraría. Un cuadro por movimiento del ratón, nada en reposo.
  useEffect(() => {
    const fuente = map?.getSource('np-guia')
    if (!fuente) return undefined
    let cuadro = 0, ultimo = null, pastilla = null
    // La distancia del primer tramo del hilo, a la mitad de él (la misma pastilla DOM de las orillas).
    const ponerPastilla = (c) => {
      if (!c && !pastilla) return
      if (!pastilla) {
        const el = document.createElement('div')
        el.className = 'np-medida np-medida--oculta'
        pastilla = new maplibregl.Marker({ element: el, anchor: 'center', opacity: '1', opacityWhenCovered: '1' })
        pastilla._updateOpacity = () => {}
        pastilla.setLngLat(vertices[0]).addTo(map)
      }
      const el = pastilla.getElement()
      el.classList.toggle('np-medida--oculta', !c)
      if (!c) return
      const t = `${Math.round(distanciaM(c[0], c[1]))} m`
      if (el.textContent !== t) el.textContent = t
      pastilla.setLngLat([(c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2])
    }
    const limpiar = () => { cancelAnimationFrame(cuadro); cuadro = 0; ultimo = null; fuente.setData(VACIO); ponerPastilla(null) }
    if (paso !== 1 || colocando || !vertices.length) { limpiar(); return undefined }
    const linea = (c) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } })
    const pintar = () => {
      cuadro = 0
      const e = ultimo
      if (!e || map._removed) return
      const c = hiloDeGuia(vertices, [e.lngLat.lng, e.lngLat.lat])
      fuente.setData(c ? linea(c) : VACIO)
      ponerPastilla(c)
    }
    const mover = (e) => {
      const o = e.originalEvent
      if (o?.buttons || enVivo.current || o?.target?.closest?.('.maplibregl-marker') || map.getZoom() < ZOOM_TRAZO) { if (ultimo) limpiar(); return }
      ultimo = e
      if (!cuadro) cuadro = requestAnimationFrame(pintar)
    }
    map.on('mousemove', mover); map.on('mouseout', limpiar)
    return () => { map.off('mousemove', mover); map.off('mouseout', limpiar); if (!map._removed) limpiar(); pastilla?.remove() }
  }, [map, paso, colocando, vertices])
  // Si el trazo tiene un problema (se encima, se cruza, es enorme…), el contorno lo dice en rojo.
  const hayError = Boolean(errorTrazo)
  useEffect(() => {
    if (!map?.getLayer('np-borde')) return
    const c = colorDe(hayError ? 'var(--destructive)' : 'var(--oro)')
    for (const [id, prop] of [['np-borde', 'line-color'], ['np-borde-halo', 'line-color'], ['np-relleno', 'fill-color']]) map.setPaintProperty(id, prop, c)
    trazo.current?.color(c)
  }, [map, hayError, paso])
  // Deshacer con el teclado (Ctrl o Cmd + Z): la última esquina.
  useEffect(() => {
    if (paso !== 1) return undefined
    const k = (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.key.toLowerCase() !== 'z' || e.target.closest?.('input, textarea, [contenteditable]')) return
      e.preventDefault(); setVertices((v) => v.slice(0, -1))
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [paso, setVertices])

  // Las esquinas: CHINCHETAS numeradas (marcaParcela.js) que se arrastran, solo en el paso 1. Solo se
  // agregan o quitan las que cambian (tocar una esquina nueva no rehace las demás); arrastrar pinta en
  // vivo (previa) y suelta UNA vez al estado.
  const previas = useRef([])
  useEffect(() => {
    if (!map) return
    const n = paso === 1 ? vertices.length : 0, lista = esquinas.current
    const antes = previas.current
    previas.current = n ? vertices : []
    while (lista.length > n) lista.pop().remove()
    while (lista.length < n) {
      const i = lista.length, el = chinchetaEsquina(i + 1)
      // Tolerancia de 6 px antes de arrastrar: con 3 (la del mapa) el temblor del dedo al TOCARLA la corría
      // un poco y el anillo no abría. Un segundo dedo la suelta donde iba (soltarConDosDedos).
      const mk = soltarConDosDedos(new maplibregl.Marker({ element: el, anchor: 'bottom', draggable: true, clickTolerance: 6, opacity: '1', opacityWhenCovered: '1' }))
      mk._updateOpacity = () => {} // nunca bajo el relieve, y sin leer la profundidad en cada cuadro
      // Tocarla (sin arrastrar) abre su anillo: quitarla, poner otra en medio o empezar ahí.
      let abajo = null
      el.addEventListener('pointerdown', (e) => { abajo = { x: e.clientX, y: e.clientY, t: e.timeStamp } })
      // Con `click` (no pointerup): el clic sintético del toque ya se gastó aquí y no cae en el anillo recién abierto.
      el.addEventListener('click', (e) => {
        if (abajo && !mk.__arrastrando && Math.hypot(e.clientX - abajo.x, e.clientY - abajo.y) < 8 && e.timeStamp - abajo.t < 900) abrirAnillo.current?.(i)
        abajo = null
      })
      mk.on('dragstart', () => { mk.__arrastrando = true; abajo = null; el.classList.add('arrastrando'); abrirAnillo.current?.(null) })
      mk.on('drag', () => { const { lng, lat } = mk.getLngLat(), base = enVivo.current?.vs ?? vivo.current.vertices; previa(base.map((x, k) => (k === i ? [lng, lat] : x))) })
      mk.on('dragend', () => { mk.__arrastrando = false; el.classList.remove('arrastrando'); asentar(el); soltarVivo() })
      lista.push(mk.setLngLat(vertices[i]).addTo(map))
      // Una esquina nueva brota (CSS) y el contorno late una vez.
      if (lista.length === n && n >= 3) { latido(true); setTimeout(() => latido(false), 140) }
    }
    // Metida en una orilla: brota la que de verdad apareció, no la última (que solo cambió de lugar).
    if (n === antes.length + 1) {
      const k = vertices.findIndex((v, j) => v !== antes[j])
      if (k >= 0 && k < n - 1) { lista[n - 1].getElement().querySelector('svg').style.animation = 'none'; reanimar(lista[k].getElement(), 'brota') }
    }
    lista.forEach((mk, i) => { if (!mk.__arrastrando) mk.setLngLat(vertices[i]) })
  }, [map, paso, vertices, previa, soltarVivo, latido])
  useEffect(() => () => { esquinas.current.forEach((mk) => mk.remove()); esquinas.current = [] }, [])

  // El pozo: un marcador que también se arrastra en su paso.
  useEffect(() => {
    if (!map) return undefined
    if (!pozo) { marcaPozo.current?.remove(); marcaPozo.current = null; return undefined }
    if (!marcaPozo.current) {
      // La chincheta del pozo, la misma del mapa grande (marcaParcela.js): la punta cae en el pozo.
      marcaPozo.current = new maplibregl.Marker({ element: chinchetaPozo(), anchor: 'bottom', draggable: true }).setLngLat(pozo).addTo(map)
      marcaPozo.current.on('dragstart', () => { marcaPozo.current.__antes = vivo.current.pozo })
      marcaPozo.current.on('dragend', () => {
        const { lng, lat } = marcaPozo.current.getLngLat()
        Promise.resolve(vivo.current.onPozo([lng, lat])).then((ok) => { const a = marcaPozo.current?.__antes; if (ok === false && a) marcaPozo.current?.setLngLat(a) })
      })
    } else marcaPozo.current.setLngLat(pozo)
    marcaPozo.current.setDraggable(paso === 4)
    return undefined
  }, [map, pozo, paso])
  useEffect(() => () => marcaPozo.current?.remove(), [])

  useEffect(() => {
    if (!map) return undefined
    malla.current = crearMalla(map, { debajo: bajoLo3d(map) ?? 'orilla', alCambiar: setPasoMalla })
    return () => { malla.current?.quitar(); malla.current = null }
  }, [map])
  useEffect(() => { malla.current?.mostrar(conMalla) }, [conMalla, map])
  // Dentro de la parcela no va la cuadrícula a escala: ahí mandan los mecates (chocaban, reportado).
  useEffect(() => { malla.current?.huecos(vertices.length >= 3 ? vertices : null) }, [vertices, map])
  useEffect(() => { malla.current?.color(base === 'satelite' ? 'rgb(255,255,255)' : colorDe('var(--foreground)'), base !== 'satelite') }, [base, map])

  // Los árboles 3D dentro del trazo se aplastan (el shader de la parcela en 3D): se ve el suelo. Y
  // desde el paso del pozo, también donde va el EQUIPO (bomba, controlador y paneles): pedido, «al
  // poner la bomba que deforme los árboles como lo hace la zona de siembra, para que se vea».
  // Con pozo puesto, en CUALQUIER paso (al editar una parcela con pozo se entra al 1 o al 2). El
  // disco cubre el equipo Y el tramo de tubería hasta la orilla (pedido: «su camino debería verse»):
  // el círculo mínimo que envuelve el del equipo y ese punto. Hasta 80 m; más lejos, un hueco así
  // se comería el monte de alrededor y solo se aparta el del equipo.
  const claroEquipo = useMemo(() => {
    const c = equipo?.claro
    if (!c || !tubo?.d) return c ?? null
    const L = enLocal(c.centro), [x, y] = L.a(tubo.q), d = Math.hypot(x, y)
    if (d <= c.radioM || d > 80) return c
    const r = (d + c.radioM) / 2, k = (r - c.radioM) / d
    return { centro: L.b([x * k, y * k]), radioM: Math.ceil(r) }
  }, [equipo, tubo])
  vivo.current.claro = claroEquipo
  useEffect(() => {
    mapaRef.current?.aplastarEn(vertices.length >= 3 ? vertices : null, claroEquipo)
  }, [vertices, mapaRef, claroEquipo?.centro?.[0], claroEquipo?.centro?.[1], claroEquipo?.radioM]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => mapaRef.current?.aplastarEn(null), [mapaRef])

  // Lo dibujado: trazo, medidas de cada orilla, mecates y tubería.
  useEffect(() => {
    if (!map || enVivo.current) return
    map.getSource('np-trazo')?.setData(geoTrazo(vertices))
    // En el paso 1 el trazo y sus medidas los pinta pintarYa (capa three + pastillas DOM).
    if (paso === 1) pintarYa(vertices, { angulo: anguloRejilla })
  }, [map, vertices, paso, anguloRejilla, pintarYa])
  useEffect(() => {
    if (!map || enVivo.current) return
    map.getSource('np-celdas')?.setData(geoCeldas(rejilla, vigentes, cultivoDe, sinTuberia))
  }, [map, rejilla, vigentes, cultivoDe, sinTuberia])
  // Una chincheta por mancha de cultivo, con su nombre (pedido: «no hay chinchetas sobre los cultivos,
  // solo color»). Desde el paso 2; se rehacen solo si cambian las manchas.
  const chinchetas = useRef({ firma: '', marcas: [] })
  useEffect(() => {
    if (!map) return
    const rotulos = paso >= 2 ? rotulosDeCultivos(rejilla.map((c) => ({ clave: c.clave, esquinas: c.esquinas, cultivoId: vigentes[c.clave] && vigentes[c.clave] !== SIN_USAR ? vigentes[c.clave] : null }))) : []
    const firma = JSON.stringify(rotulos.map((r) => [r.cultivoId, r.punto]))
    if (firma === chinchetas.current.firma) return
    chinchetas.current.marcas.forEach((m) => m.remove())
    chinchetas.current = { firma, marcas: rotulos.map((r) => { const c = cultivoDe(r.cultivoId); return new maplibregl.Marker({ element: chinchetaCultivo(c?.color ?? null, c?.nombre ?? 'Cultivo'), anchor: 'bottom' }).setLngLat(r.punto).addTo(map) }) }
  }, [map, paso, rejilla, vigentes, cultivoDe])
  useEffect(() => () => chinchetas.current.marcas.forEach((m) => m.remove()), [])
  // Lo que impide trazar (calles, casas, agua: gis/suelo_urbano.py), en ÁMBAR (antes rojo, como en la versión
  // anterior): rayas de «prohibido» en el suelo, los edificios como volumen ámbar y la orilla
  // latiendo. Se lee sin depender solo del color (rayas) y encima de los árboles.
  useEffect(() => {
    if (!map || map._removed) return undefined
    const ID = 'np-conflicto', CAPAS = [`${ID}-relleno`, `${ID}-volumen`, `${ID}-linea`]
    let reloj = 0
    const quitar = () => {
      clearInterval(reloj)
      if (map._removed || !map.style) return
      for (const id of CAPAS) if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(ID)) map.removeSource(ID)
    }
    if (!zonasConflicto) { quitar(); return undefined }
    const datos = zonasConflicto.type === 'FeatureCollection' || zonasConflicto.type === 'Feature' ? zonasConflicto : { type: 'Feature', properties: {}, geometry: zonasConflicto }
    if (map.getSource(ID)) map.getSource(ID).setData(datos)
    else {
      // Ámbar de AVISO y no rojo de error (pedido: «para mí rojo significa que algo salió mal»): es algo
      // que se arregla moviendo las esquinas.
      const rojo = colorDe('var(--warning)')
      if (!map.hasImage('np-prohibido')) map.addImage('np-prohibido', mallaProhibida(rojo), { pixelRatio: 2 })
      const alSuelo = ['<=', ['coalesce', ['get', 'altura_m'], 0], 0]
      // En el SUELO, debajo de los árboles 3D como el resto del trazo (antes iba justo bajo las medidas,
      // encima de todo, y se pintaba sobre los árboles de la orilla).
      const antes = bajoLo3d(map) ?? (map.getLayer('np-medidas') ? 'np-medidas' : undefined)
      map.addSource(ID, { type: 'geojson', data: datos })
      map.addLayer({ id: `${ID}-relleno`, type: 'fill', source: ID, filter: alSuelo, paint: { 'fill-pattern': 'np-prohibido', 'fill-opacity': 1, 'fill-opacity-transition': { duration: 320 } } }, antes)
      map.addLayer({ id: `${ID}-volumen`, type: 'fill-extrusion', source: ID, filter: ['!', alSuelo], paint: { 'fill-extrusion-color': rojo, 'fill-extrusion-height': ['+', ['get', 'altura_m'], 0.6], 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 0.85, 'fill-extrusion-opacity-transition': { duration: 320 } } }, antes)
      map.addLayer({ id: `${ID}-linea`, type: 'line', source: ID, layout: { 'line-join': 'round' }, paint: { 'line-color': rojo, 'line-width': 2.5, 'line-opacity-transition': { duration: 320 } } }, antes)
    }
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // Late unas veces para llamar la atención y se queda FIJO: latiendo siempre, el mapa repintaba
      // cada medio segundo mientras durara el aviso.
      let fuerte = true, latidos = 0
      reloj = setInterval(() => {
        if (map._removed || !map.getLayer(`${ID}-relleno`)) return
        if (++latidos > 7) { clearInterval(reloj); fuerte = false }
        fuerte = !fuerte
        map.setPaintProperty(`${ID}-relleno`, 'fill-opacity', fuerte ? 1 : 0.35)
        map.setPaintProperty(`${ID}-volumen`, 'fill-extrusion-opacity', fuerte ? 0.85 : 0.3)
        map.setPaintProperty(`${ID}-linea`, 'line-opacity', fuerte ? 1 : 0.45)
      }, 550)
    }
    return () => clearInterval(reloj)
  }, [map, zonasConflicto])
  useEffect(() => () => { if (map && !map._removed && map.style) for (const id of ['np-conflicto-relleno', 'np-conflicto-volumen', 'np-conflicto-linea']) if (map.getLayer(id)) map.removeLayer(id) }, [map])
  useEffect(() => {
    if (!map) return
    // Con la red trazada, ella; sin nada sembrado todavía, la recta a la orilla.
    map.getSource('np-tubo')?.setData(pozo && tubo?.d && !red ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [pozo, tubo.q] } } : VACIO)
    map.getSource('np-red')?.setData(red?.tramos?.length ? { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: red.tramos } } : VACIO)
    map.getSource('np-equipo')?.setData(equipo ? equipo.geo : VACIO)
  }, [map, pozo, tubo, red, equipo])

  // ORIENTAR los paneles: su «sol» se arrastra alrededor del pozo (gesto; antes, ocho botones).
  const solPaneles = useRef(null)
  useEffect(() => {
    if (!map || paso !== 4 || !equipo) { solPaneles.current?.remove(); solPaneles.current = null; return }
    if (!solPaneles.current) {
      const el = document.createElement('div')
      el.className = 'np-sol-paneles'
      el.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
      el.setAttribute('role', 'slider'); el.setAttribute('aria-label', 'Orientar los paneles: arrástralo alrededor del pozo')
      const mk = new maplibregl.Marker({ element: el, draggable: true })
      mk.on('drag', () => {
        const { lng, lat } = mk.getLngLat(), [pl, pa] = vivo.current.pozo ?? [lng, lat]
        const x = (lng - pl) * Math.cos((pa * Math.PI) / 180), y = lat - pa
        onOrientar?.(Math.round(((Math.atan2(x, y) * 180) / Math.PI + 360) % 360 / 5) * 5)
      })
      mk.on('dragend', () => { if (vivo.current.centroPaneles) mk.setLngLat(vivo.current.centroPaneles) })
      solPaneles.current = mk.setLngLat(equipo.centroPaneles).addTo(map)
    } else if (!solPaneles.current.isDragging?.()) solPaneles.current.setLngLat(equipo.centroPaneles)
    return undefined
  }, [map, paso, equipo, onOrientar])
  useEffect(() => () => solPaneles.current?.remove(), [])

  // ORIENTAR el equipo con el anillo de gotas (Droplet Ring de devl): una pastilla flotante DEBAJO de la
  // zona de paneles e infraestructura (pedido) y, en el teléfono y la computadora, mantener presionada esa
  // zona. Elegir un rumbo gira paneles y controlador hacia ese lado: si la zona queda junto a la parcela,
  // así no se come lo sembrado. El centro (Hojita) vuelve a «hacia fuera de la orilla más cercana».
  const [anillo, setAnillo] = useState(false)
  const [capasAbiertas, setCapasAbiertas] = useState(false) // el anillo de bases y capas de la lente (computadora)
  const [enPantalla, setEnPantalla] = useState(null) // { centro: {x,y}, pastilla: {x,y}, rumbo }
  // La pastilla y el anillo SIGUEN al equipo en cada cuadro escribiendo su posición directo en el
  // DOM: con un setState por cuadro se volvía a pintar todo el asistente 60 veces por segundo
  // (reportado: «no es continuo para estar encima y tiene demasiado delay»). React solo se entera
  // cuando aparece o cuando el mapa gira (el anillo dibuja los rumbos según el giro).
  const pastillaRef = useRef(null), anilloRef = useRef(null), posEquipo = useRef(null)
  useEffect(() => {
    if (!map || paso !== 4 || !equipo) { posEquipo.current = null; setEnPantalla(null); setAnillo(false); return undefined }
    posEquipo.current = null
    const recinto = equipo.geo.features.find((f) => f.properties.pieza === 'recinto')?.geometry.coordinates[0] ?? []
    const medir = () => {
      const pts = recinto.map((c) => map.project(c))
      if (!pts.length) return
      const abajo = Math.max(...pts.map((q) => q.y)), cx = pts.reduce((a, q) => a + q.x, 0) / pts.length, cy = pts.reduce((a, q) => a + q.y, 0) / pts.length
      const ahora = { centro: { x: cx, y: cy }, pastilla: { x: cx, y: abajo + 14 }, rumbo: map.getBearing() }
      const antes = posEquipo.current
      posEquipo.current = ahora
      if (pastillaRef.current) Object.assign(pastillaRef.current.style, { left: `${cx}px`, top: `${abajo + 14}px` })
      if (anilloRef.current) Object.assign(anilloRef.current.style, { left: `${cx}px`, top: `${cy}px` })
      if (!antes || Math.abs(antes.rumbo - ahora.rumbo) > 0.5) setEnPantalla(ahora)
    }
    medir()
    map.on('move', medir)
    return () => map.off('move', medir)
  }, [map, paso, equipo])
  // Mantener presionada la zona del equipo (quieto ~0.45 s) abre el anillo ahí mismo.
  useEffect(() => {
    if (!map || paso !== 4 || !equipo) return undefined
    const caja = map.getCanvasContainer()
    let reloj = 0, inicio = null
    const soltar = () => { clearTimeout(reloj); inicio = null }
    const bajar = (e) => {
      const c = map.project(equipo.claro.centro), r = (equipo.claro.radioM / (40075016.686 * Math.cos((equipo.claro.centro[1] * Math.PI) / 180) / 2 ** (map.getZoom() + 9)))
      const caja2 = caja.getBoundingClientRect(), x = e.clientX - caja2.left, y = e.clientY - caja2.top
      if (Math.hypot(x - c.x, y - c.y) > Math.max(r, 28)) return
      inicio = { x: e.clientX, y: e.clientY }
      reloj = setTimeout(() => { navigator.vibrate?.(10); setAnillo(true) }, 450)
    }
    const mover = (e) => { if (inicio && Math.hypot(e.clientX - inicio.x, e.clientY - inicio.y) > 8) soltar() }
    caja.addEventListener('pointerdown', bajar, true)
    addEventListener('pointermove', mover); addEventListener('pointerup', soltar); addEventListener('pointercancel', soltar)
    return () => { soltar(); caja.removeEventListener('pointerdown', bajar, true); removeEventListener('pointermove', mover); removeEventListener('pointerup', soltar); removeEventListener('pointercancel', soltar) }
  }, [map, paso, equipo])
  // Al llegar al pozo, encuadrar la parcela con aire alrededor para tocar fuera de ella.
  useEffect(() => {
    if (!map || vertices.length < 3 || (paso !== 2 && paso !== 4)) return
    const xs = vertices.map((v) => v[0]), ys = vertices.map((v) => v[1])
    map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: paso === 4 ? 140 : 60, maxZoom: paso === 4 ? 17.5 : 19, duration: 700 })
  }, [map, paso]) // eslint-disable-line react-hooks/exhaustive-deps

  // Pintar (paso 2), sin botón de «mover» (pedido: bloquear con un botón molesta): un gesto que
  // EMPIEZA sobre un mecate pinta; uno que empieza fuera de la parcela mueve el mapa; dos dedos (o
  // el clic derecho) siempre mueven, acercan y giran. El primer mecate decide si pinta o borra.
  useEffect(() => {
    if (!map || paso !== 2) return undefined
    const caja = map.getCanvasContainer(), lienzo = map.getCanvas()
    const tp = map.dragPan?._touchPan
    let bloqueo = false // un dedo pintando: el paneo táctil de MapLibre no se lo lleva
    if (tp) tp._shouldBePrevented = (n) => bloqueo && n < 2
    const toques = new Set()
    let gesto = null
    const celdaEn = (x, y) => {
      const r = lienzo.getBoundingClientRect(), ll = map.unproject([x - r.left, y - r.top])
      const { vertices: vs, porClave: pc } = vivo.current
      const k = claveDeCelda([ll.lng, ll.lat], vs[0], vivo.current.angulo ?? 0)
      if (pc.has(k)) return k
      for (const [clave, c] of pc) if (clave.startsWith(`${k}:`) && pointInRing(ll.lng, ll.lat, c.esquinas)) return clave
      return null
    }
    const pintar = (x, y) => {
      const k = celdaEn(x, y)
      if (!k) return
      const { vigentes: vg, cultivo: cu } = vivo.current
      if (gesto.borra == null) gesto.borra = cu === SIN_USAR || vg[k] === cu
      if (gesto.borra ? vg[k] == null : vg[k] === cu) return
      setCeldas((s) => { const n = { ...s }; if (gesto?.borra) delete n[k]; else n[k] = cu; return n })
    }
    // Mantener presionado un mecate (quieto ~0.45 s) abre SU menú, como en el asistente viejo: por
    // eso el primer mecate ya no se pinta al bajar el dedo, sino al moverlo o al soltar rápido.
    const MANTENER_MS = 450, QUIETO_PX = 6
    const cerrarMenu = () => setMenu(null)
    const bajar = (e) => {
      if (e.pointerType === 'touch') { toques.add(e.pointerId); if (toques.size >= 2) { if (gesto) clearTimeout(gesto.reloj); gesto = null; bloqueo = false; return } }
      else if (e.button !== 0) return // el derecho gira, como en todo el mapa
      const k = celdaEn(e.clientX, e.clientY)
      if (!k) { cerrarMenu(); return } // fuera de la parcela: es mover el mapa
      e.preventDefault() // el ratón no arranca el paneo de MapLibre
      bloqueo = true
      cerrarMenu()
      const g = { id: e.pointerId, x0: e.clientX, y0: e.clientY, borra: null, pintando: false, k }
      g.reloj = setTimeout(() => {
        if (gesto !== g || g.pintando) return
        const r = caja.getBoundingClientRect()
        setMenu({ clave: k, x: g.x0 - r.left, y: g.y0 - r.top })
        gesto = null; bloqueo = false
      }, MANTENER_MS)
      gesto = g
    }
    const mover = (e) => {
      if (!gesto || e.pointerId !== gesto.id || toques.size >= 2) return
      if (!gesto.pintando) {
        if (Math.hypot(e.clientX - gesto.x0, e.clientY - gesto.y0) <= QUIETO_PX) return
        clearTimeout(gesto.reloj)
        gesto.pintando = true
        pintar(gesto.x0, gesto.y0)
      }
      pintar(e.clientX, e.clientY)
    }
    const subir = (e) => {
      toques.delete(e.pointerId)
      if (gesto && e.pointerId === gesto.id) {
        clearTimeout(gesto.reloj)
        if (!gesto.pintando) pintar(gesto.x0, gesto.y0) // un toque rápido pinta ese mecate
        gesto = null; bloqueo = false
      }
    }
    caja.addEventListener('pointerdown', bajar, true)
    addEventListener('pointermove', mover)
    addEventListener('pointerup', subir)
    addEventListener('pointercancel', subir)
    return () => {
      caja.removeEventListener('pointerdown', bajar, true)
      removeEventListener('pointermove', mover)
      removeEventListener('pointerup', subir)
      removeEventListener('pointercancel', subir)
      if (tp) delete tp._shouldBePrevented
    }
  }, [map, paso, setCeldas])

  return (
    // Al cerrar (el asistente sale encogiéndose al «+»), el mapa se desvanece primero: recortar el
    // WebGL vivo cuadro a cuadro era lo que trababa la salida en el teléfono.
    <div className="relative size-full overflow-hidden bg-muted transition-opacity duration-150" style={presente ? undefined : { opacity: 0 }} data-guia="lienzo">
      {enPantalla && (
        <>
          <AnimatePresence>
            {!anillo && (
              <motion.button ref={pastillaRef} key="pastilla" type="button" onClick={() => setAnillo(true)} initial={{ opacity: 0, y: -6, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }}
                style={{ left: (posEquipo.current ?? enPantalla).pastilla.x, top: (posEquipo.current ?? enPantalla).pastilla.y }} data-guia="orientar"
                className="absolute z-(--z-hud) flex h-9 -translate-x-1/2 items-center gap-1.5 rounded-full border bg-card/95 px-3 font-medium text-xs shadow-md shadow-black/10 hover:bg-accent">
                <CompassIcon className="size-4 text-primary" />Orientar el equipo
              </motion.button>
            )}
          </AnimatePresence>
          {anillo && <button type="button" aria-label="Cerrar el anillo" onClick={() => setAnillo(false)} className="absolute inset-0 z-(--z-hud) cursor-default" />}
          <div ref={anilloRef} className="pointer-events-none absolute z-(--z-hud) -translate-x-1/2 -translate-y-1/2" style={{ left: (posEquipo.current ?? enPantalla).centro.x, top: (posEquipo.current ?? enPantalla).centro.y }}>
            <DropletRing abierto={anillo} label="Hacia dónde van los paneles y el controlador" tam={movil ? 196 : 212}
              opciones={RUMBOS_POZO.map((r) => ({ clave: r.clave, etiqueta: r.clave, titulo: `Paneles hacia el ${r.nombre.toLowerCase()}`, angulo: r.grados - (enPantalla.rumbo ?? 0), activa: orientacion != null && Math.abs(((orientacion - r.grados + 540) % 360) - 180) < 22.5 }))}
              centro={<Hojita tam={movil ? 34 : 38} animo={orientacion == null ? 'feliz' : 'pensativo'} sombra={false} />} centroActivo={orientacion == null}
              onElegir={(o) => { onOrientar?.(RUMBOS_POZO.find((r) => r.clave === o.clave).grados); setAnillo(false) }}
              onCentro={() => { onOrientar?.(null); setAnillo(false) }} />
          </div>
        </>
      )}
      {/* `isolate`: lo que va DENTRO del mapa (chinchetas, asa) apila solo ahí y nunca sube sobre la hoja. */}
      {montarMapa && <MapaVivo ref={mapaRef} className="absolute inset-0 isolate" base={base} grupos={grupos} datos={datosMapa} parcelas={parcelas} industrial={industrial}
        onRumbo={(b) => rumbo.set(b)} onInclinacion={(x) => inclinacion.set(x)} onInclinado={setEn3d} />}
      {/* Computadora: abajo a la izquierda, cuánto mide cada cuadro (cambia sola con el zoom) y, al pintar, la nota
          del mecate. */}
      {!movil && (
        <div className="pointer-events-none absolute bottom-4 left-4 z-10 flex flex-wrap items-center gap-1.5">
          <AnimatePresence>
            {conMalla && pasoMalla && <PastillaCuadro key="malla" paso={pasoMalla} />}
            {paso === 2 && <motion.span key="nota" layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="np-vidrio np-vidrio--desenfoque flex h-8 items-center rounded-full px-3 text-xs">Mantén presionado un mecate para su menú</motion.span>}
          </AnimatePresence>
        </div>
      )}
      {/* La cifra viva del arrastre: la escribe pintarVivo directo al DOM (nunca React a medio gesto). En el
          teléfono va arriba, lejos del dedo (abajo tapaba la esquina que se arrastraba); por encima del
          consejo, que mientras arrastras no se lee. Sin puntero: el ratón pasa sin soltar la chincheta. */}
      <div className={cn('pointer-events-none absolute left-1/2 -translate-x-1/2', movil ? 'top-[calc(max(12px,env(safe-area-inset-top))+52px)] z-[35]' : 'bottom-16 z-20')}>
        <div ref={cifraCaja} hidden role="status" className="np-cifra">
          <b className="np-cifra__mecates" /><span className="np-cifra__m2" /><span className="np-cifra__grados" />
        </div>
      </div>
      <IndicadorGiro mapa={dameMapa} className={cn('absolute left-1/2 z-10 -translate-x-1/2', movil ? 'top-[calc(max(12px,env(safe-area-inset-top))+56px)]' : 'bottom-4')} />
      {/* Mover, girar e inclinar mueven la cámara (dos dedos, clic derecho o la brújula); aquí también los botones. */}
      {/* Los botones del mapa, los mismos y en el mismo orden que en el mapa grande (mapa/Brujula.jsx); aquí además la cuadrícula.
          Computadora: con la lente de capas al final. Teléfono: sin lente (el panel del mapa va en su botón de arriba). */}
      {(() => {
        const alternarMalla = () => setConMalla((v) => { try { localStorage.setItem('simdes:np-malla', v ? '0' : '1') } catch { /* solo esta visita */ } return !v })
        const etiquetaMalla = conMalla ? 'Quitar la cuadrícula a escala' : 'Poner la cuadrícula a escala'
        const botones = botonesMapa({
          mapaRef, rumbo, inclinacion, en3d, webgl: true, variants: movil ? undefined : BROTE, clase: movil ? () => BOTON : botonMapa, etiquetaUbicar: 'Ir a donde estoy',
          extra: movil ? [] : [['malla', <BotonMapa key="malla" variants={BROTE} aria-pressed={conMalla} aria-label={etiquetaMalla} title="Cuadrícula a escala" onClick={alternarMalla}
            className={botonMapa(conMalla)}><Grid3x3Icon className="size-4" /></BotonMapa>]],
          final: movil ? [] : [['lente', <LenteMapa key="lente" variants={BROTE} mapa={dameMapa} abierto={capasAbiertas} onClick={() => setCapasAbiertas((a) => !a)} />]],
        })
        if (!movil) return <div className="pointer-events-none absolute right-4 bottom-4 z-10"><ColumnaMapa>{botones.map(([, boton]) => boton)}</ColumnaMapa></div>
        return (
          // La pila entera cuelga del borde de la hoja y se esconde con la hoja alta (no hay mapa a la vista).
          <motion.div style={{ top: yH }} className={cn('pointer-events-none absolute inset-x-3 z-20 flex -translate-y-full flex-col gap-2 pb-2 transition-opacity duration-150', hojaAlta && 'invisible opacity-0')}>
            <div className="flex items-end gap-2">
              {/* Flotantes del paso (pedido: en el teléfono, no tener que bajar en la hoja para lo de cada paso). */}
              <div className="pointer-events-none relative flex min-w-0 flex-1 justify-center">
                <AnimatePresence mode="popLayout">
                  {colocando && paso === 1 && (
                    <motion.div key="colocar" role="status" initial={{ opacity: 0, y: 10, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.96 }} transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                      className={FLOTANTE}>
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><MiniMecates cols={colocando.cols} filas={colocando.filas} /></span>
                      <span className="min-w-0 px-1 text-sm leading-tight"><b className="block font-medium">Toca dónde va el centro</b><small className="text-muted-foreground">{colocando.mecates.toLocaleString('es-MX')} {colocando.mecates === 1 ? 'mecate' : 'mecates'} · {colocando.cols * 20} × {colocando.filas * 20} m</small></span>
                      <button type="button" onClick={onCancelarColocar} aria-label="Cancelar: no poner este tamaño" className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent"><XIcon className="size-4" /></button>
                    </motion.div>
                  )}
                  {paso === 2 && !hojaAlta && !menu && cultivos.length > 0 && (
                    <motion.div key="paleta" role="radiogroup" aria-label="Con qué pintas" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                      className={cn(FLOTANTE, 'max-w-full gap-1 overflow-x-auto p-1.5 [scrollbar-width:none]')}>
                      {[...cultivos, { id: SIN_USAR, nombre: 'Sin usar' }].map((c) => {
                        const elegido = cultivo === c.id
                        return (
                          <motion.button key={c.id} type="button" role="radio" aria-checked={elegido} onClick={() => setCultivo?.(c.id)} whileTap={{ scale: 0.94 }}
                            className={cn('flex h-10 shrink-0 items-center gap-2 rounded-xl px-2.5 text-sm transition-colors', elegido ? 'bg-background shadow-sm ring-2 ring-primary' : 'hover:bg-background/60')}>
                            {c.id === SIN_USAR
                              ? <EraserIcon className="size-4 text-muted-foreground" />
                              : <span className="size-4 shrink-0 rounded-[5px]" style={{ background: c.color }} />}
                            <span className="font-medium">{c.nombre.split(' / ')[0]}</span>
                            {c.id !== SIN_USAR && cuantos?.(c.id) > 0 && <small className="text-muted-foreground tabular-nums">{Math.round(cuantos(c.id) * 10) / 10}</small>}
                          </motion.button>
                        )
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
              {/* Brújula, acercar, alejar y ubicar: encima del botón de la cuadrícula, a la derecha. */}
              <div className="pointer-events-auto grid shrink-0 gap-1.5">
                <AnimatePresence initial={false}>
                  {botones.slice(0, caben).map(([id, boton]) => (
                    <motion.div key={id} layout initial={{ opacity: 0, x: 48 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 48 }} transition={{ type: 'spring', stiffness: 520, damping: 34 }}>{boton}</motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </div>
            {/* La fila de abajo es UN conjunto líquido: pastilla de la cuadrícula + subir la hoja + botón de la cuadrícula,
                con una sola superficie y cuellos entre ellos (simdes/GrupoLiquido.jsx). El ^ solo existe con la hoja plegada:
                se encoge hacia la pastilla (el cuello se retrae) y al volver brota con rebote. */}
            <GrupoLiquido ref={filaRef} className="flex items-center justify-end">
              <AnimatePresence>
                {conMalla && pasoMalla && <PastillaCuadro key="malla" paso={pasoMalla} unido className="me-2 min-w-0 flex-1" />}
              </AnimatePresence>
              <SubirHoja activo={Boolean(subirHoja)} onSubir={subirHoja} />
              <BotonMapa data-liquido="" aria-pressed={conMalla} aria-label={etiquetaMalla} title="Cuadrícula a escala" onClick={alternarMalla}
                className="np-pieza pointer-events-auto grid size-10 shrink-0 place-items-center rounded-full"><Grid3x3Icon className="size-4" /></BotonMapa>
            </GrupoLiquido>
          </motion.div>
        )
      })()}
      {!movil && <AnilloMapa abierto={capasAbiertas} onCerrar={() => setCapasAbiertas(false)} mapa={dameMapa} basico={!HAY_WEBGL} movil={false} ocultar={NO_AL_TRAZAR} />}
      {/* El anillo de una esquina: quitarla, poner otra entre esta y la siguiente, o que la cuadrícula
          empiece ahí (la 1). Tocar fuera o mover el mapa lo cierra. */}
      {/* Se cierra al BAJAR el dedo: con `click`, el clic sintético del mismo toque que lo abrió caía aquí y lo cerraba. */}
      {anilloEsq && <button type="button" aria-label="Cerrar el menú de la esquina" onPointerDown={() => setAnilloEsq(null)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setAnilloEsq(null) }} className="absolute inset-0 z-[18] cursor-default" />}
      {/* z 19: encima del mapa y sus botones, DEBAJO de la hoja (z 20); antes 25 y su disco cerrado quedaba sobre la hoja. */}
      <div className="pointer-events-none absolute z-[19] -translate-x-1/2 -translate-y-1/2" style={{ left: ultimoAnillo.current.x, top: ultimoAnillo.current.y }}>
        <DropletRing abierto={Boolean(anilloEsq)} label={`Esquina ${ultimoAnillo.current.i + 1}`} tam={movil ? 168 : 176}
          opciones={[
            { clave: 'quitar', etiqueta: <Trash2Icon className="size-4" />, titulo: 'Quitar esta esquina', angulo: -58 },
            ...(vertices.length >= 2 ? [{ clave: 'medio', etiqueta: <PlusIcon className="size-4" />, titulo: 'Poner otra esquina entre esta y la siguiente', angulo: 58 }] : []),
            ...(ultimoAnillo.current.i > 0 ? [{ clave: 'inicio', etiqueta: <FlagIcon className="size-4" />, titulo: 'Que la cuadrícula empiece en esta esquina', angulo: 180 }] : []),
          ]}
          centro={<b className="font-semibold text-lg text-primary-foreground tabular-nums">{ultimoAnillo.current.i + 1}</b>} centroActivo
          onElegir={(o) => {
            const i = ultimoAnillo.current.i
            setAnilloEsq(null)
            if (o.clave === 'quitar') setVertices((v) => v.filter((_, k) => k !== i))
            else if (o.clave === 'medio') setVertices((v) => { const a = v[i], b = v[(i + 1) % v.length]; return [...v.slice(0, i + 1), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ...v.slice(i + 1)] })
            else if (o.clave === 'inicio') setVertices((v) => [...v.slice(i), ...v.slice(0, i)])
          }}
          tituloCentro="Cerrar" onCentro={() => setAnilloEsq(null)} />
      </div>
      {/* El menú de UN mecate: qué lleva (cada cultivo o «Sin usar»), sin cambiar el pincel. */}
      <AnimatePresence>
        {menu && (
          <motion.div key={menu.clave} role="menu" aria-label="Este mecate" initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
            transition={{ type: 'spring', stiffness: 520, damping: 32 }} style={{ left: Math.min(menu.x, (map?.getContainer().clientWidth ?? 400) - 220), top: Math.max(8, menu.y - 12), transformOrigin: '0 0' }}
            className="absolute z-20 grid w-52 gap-0.5 rounded-2xl border bg-popover p-1.5 shadow-lg/15">
            <span className="px-2 pt-1 pb-1.5 text-muted-foreground text-xs">Este mecate lleva…</span>
            {[...cultivos, { id: SIN_USAR, nombre: 'Sin usar' }].map((c) => {
              const actual = (vigentes[menu.clave] ?? SIN_USAR) === c.id
              return (
                <button key={c.id} type="button" role="menuitemradio" aria-checked={actual}
                  onClick={() => { setCeldas((s) => { const n = { ...s }; if (c.id === SIN_USAR) delete n[menu.clave]; else n[menu.clave] = c.id; return n }); setMenu(null) }}
                  className={cn('flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent', actual && 'bg-primary/8 font-medium')}>
                  {c.id === SIN_USAR ? <EraserIcon className="size-4 text-muted-foreground" /> : <span className="size-4 rounded" style={{ background: c.color }} />}
                  <span className="flex-1">{c.nombre}</span>{actual && <CheckIcon className="size-3.5 text-primary" />}
                </button>
              )
            })}
            {/* Partir este mecate (como en el asistente viejo) o, si es un pedazo, volver a unirlo. */}
            <span className="mt-1 border-t px-2 pt-2 pb-1 text-muted-foreground text-xs">Partir este mecate</span>
            <div className="grid grid-cols-2 gap-1 px-1 pb-1">
              {PRESETS_PARTICION.map((t) => (
                <button key={t.tipo} type="button" role="menuitem" onClick={() => { partir(menu.clave, t.tipo); setMenu(null) }}
                  className="flex items-center gap-1.5 rounded-lg border px-1.5 py-1 text-left text-xs transition-colors hover:bg-accent">
                  <DibujoParticion tipo={t.tipo} />{NOMBRE_PARTICION[t.tipo] ?? t.etiqueta}
                </button>
              ))}
            </div>
            {menu.clave.includes(':') && (
              <button type="button" role="menuitem" onClick={() => { unir(menu.clave); setMenu(null) }}
                className="mx-1 mb-1 rounded-lg px-2 py-1.5 text-left text-primary text-sm transition-colors hover:bg-accent">Volver a unir el mecate</button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// Los tamaños, en DOS grupos (pedido: máximo dos segmentos), cada uno con su dibujo de mecates.
const GRUPOS_TAMANO = [
  { value: 'chicas', label: 'Hasta 16 mecates', grupos: ['chica', 'mediana'] },
  { value: 'grandes', label: 'Más grandes', grupos: ['grande', 'hectareas'] },
]
function Paso1({ guiada = false, tactil = true, vertices, area, orilla, suelo, ponerTamano, colocando, rejilla, vigentes, cultivoDe }) {
  const [grupo, setGrupo] = useState('chicas')
  const hay = vertices.length >= 3
  // Se puede MINIMIZAR (pedido): queda una línea con lo esencial. Se recuerda en el aparato.
  const [mini, setMini] = useState(() => { try { return localStorage.getItem('simdes:np-tarjeta-min') === '1' } catch { return false } })
  const minimizar = (v) => { setMini(v); try { localStorage.setItem('simdes:np-tarjeta-min', v ? '1' : '0') } catch { /* sin almacenamiento */ } }
  // Con la guía de Hojita abierta, cómo se marca lo dice ELLA (con su dibujo): la tarjeta ilustrada no se repite aquí.
  if (guiada && !hay) return <RestoPaso1 {...{ suelo, ponerTamano, colocando, grupo, setGrupo }} />
  if (mini) return (
    <>
      <motion.button type="button" layout onClick={() => minimizar(false)} aria-expanded={false} aria-label="Mostrar la tarjeta de la parcela"
        className="flex w-full items-center gap-2.5 rounded-2xl border bg-card px-3.5 py-2.5 text-start">
        <MapPinIcon className="size-4 shrink-0 text-primary" />
        <span className="min-w-0 flex-1 truncate text-sm">{hay ? <><b className="font-semibold tabular-nums">{mecatesHumano(area)}</b> <span className="text-muted-foreground">· {textoArea(area)}</span></> : <>Toca las esquinas de tu terreno <span className="text-muted-foreground tabular-nums">· {vertices.length} de 3</span></>}</span>
        <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
      </motion.button>
      <RestoPaso1 {...{ suelo, ponerTamano, colocando, grupo, setGrupo }} />
    </>
  )
  return (
    <>
      {/* Lo que manda, dibujado: tu parcela con sus mecates (o cómo se marca, mientras no hay). */}
      {/* Si la tarjeta mide menos de ~26rem (teléfono, o letra grande), el dibujo va ARRIBA a todo el ancho y el
          texto debajo: en dos columnas la del texto quedaba de una palabra por renglón. Cambia con resorte (layout). */}
      <div className="@container">
      <motion.section layout transition={resortes.gota} className="relative grid grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] overflow-hidden rounded-2xl border bg-card @max-[26rem]:grid-cols-1">
        <button type="button" onClick={() => minimizar(true)} aria-expanded aria-label="Minimizar la tarjeta"
          className="absolute end-1.5 top-1.5 z-10 grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-muted"><ChevronUpIcon className="size-4" /></button>
        <motion.div layout="position" transition={resortes.gota} className="relative aspect-square border-e bg-[color-mix(in_srgb,var(--success)_6%,var(--background))] p-2 @max-[26rem]:aspect-[2/1] @max-[26rem]:border-e-0 @max-[26rem]:border-b">
          {hay ? <CroquisTrazo vertices={vertices} rejilla={rejilla} vigentes={vigentes} cultivoDe={cultivoDe} className="size-full" /> : <IlustracionMarcar tactil={tactil} className="size-full" />}
        </motion.div>
        <div className="grid content-center gap-3 p-4">
          {hay ? (
            <>
              <div className="grid">
                <span className="text-muted-foreground text-xs">Tu parcela mide</span>
                <span className="font-semibold text-4xl tabular-nums tracking-tight"><Odometer value={Math.round(mecatesDe(area) * 10) / 10} locale="es-MX" format={{ maximumFractionDigits: 1 }} startOnView={false} /></span>
                <span className="text-sm">mecates <small className="text-muted-foreground">de 20 × 20 m</small></span>
              </div>
              <dl className="grid grid-cols-2 gap-2 border-t pt-3 text-sm">
                <div><dt className="text-[11px] text-muted-foreground">Área</dt><dd className="font-medium tabular-nums"><Odometer value={Math.round(area)} locale="es-MX" startOnView={false} /> m²</dd></div>
                <div><dt className="text-[11px] text-muted-foreground">Orilla</dt><dd className="font-medium tabular-nums"><Odometer value={Math.round(orilla)} locale="es-MX" startOnView={false} /> m</dd></div>
              </dl>
            </>
          ) : (
            <>
              <b className="font-semibold text-lg leading-tight">Toca las esquinas de tu terreno</b>
              <p className="text-muted-foreground text-sm">Una por una, en orden, dando la vuelta. Con tres ya ves cuánto mide.</p>
              <div className="flex items-center gap-1.5" aria-label={`${vertices.length} de 3 esquinas`}>
                {[0, 1, 2].map((k) => <motion.span key={k} animate={{ scale: k < vertices.length ? 1 : 0.8 }} className={cn('h-2 flex-1 rounded-full', k < vertices.length ? 'bg-primary' : 'bg-muted')} />)}
              </div>
            </>
          )}
        </div>
      </motion.section>
      </div>
      <RestoPaso1 {...{ suelo, ponerTamano, colocando, grupo, setGrupo }} />
    </>
  )
}

// Lo de abajo de la tarjeta del paso 1 (revisión del sitio, avisos y tamaños): igual con la tarjeta
// abierta o minimizada.
function RestoPaso1({ suelo, ponerTamano, colocando, grupo, setGrupo }) {
  const TIERRAS = useTierras()
  return (
    <>
      {/* El estado de la revisión del sitio en UN lugar que no salta: cambia con un fundido. */}
      <div className="relative h-5 overflow-hidden" role="status">
        <AnimatePresence mode="wait" initial={false}>
          {suelo.estado === 'revisando' && <motion.p key="r" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="flex items-center gap-2 text-muted-foreground text-xs"><span className="size-1.5 animate-pulse rounded-full bg-primary" />Revisando que no caiga sobre calles o casas…</motion.p>}
          {suelo.estado === 'sin-red' && <motion.p key="s" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="flex items-center gap-1.5 text-muted-foreground text-xs"><InfoIcon className="size-3.5" />Sin conexión: el terreno se revisa al guardar.</motion.p>}
          {suelo.estado === 'bien' && <motion.p key="b" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="flex items-center gap-1.5 text-success-foreground text-xs"><CheckIcon className="size-3.5" />El terreno está libre de calles y casas.</motion.p>}
        </AnimatePresence>
      </div>
      {/* Lo que el servidor ve del sitio (gis/sitio.py). Mientras revisa NO desaparece: queda lo de
          antes con un esqueleto encima (o el esqueleto solo, la primera vez). */}
      {suelo.estado === 'revisando' && !suelo.avisos?.length && (
        <SkeletonSweep className="grid gap-1.5"><SkeletonSweepBlock className="h-16 rounded-xl" /><SkeletonSweepBlock className="h-16 rounded-xl" /></SkeletonSweep>
      )}
      {suelo.avisos?.length > 0 && (
        <ul className={cn('relative grid gap-1.5 transition-opacity', suelo.estado === 'revisando' && 'opacity-55')} aria-label="Lo que se ve del terreno" aria-busy={suelo.estado === 'revisando'}>
          {suelo.avisos.map((a, k) => {
            const I = a.prioridad === 'alta' ? AlertTriangleIcon : InfoIcon
            // «Tu tierra, aproximada»: con su dibujo (pedido: «me gustaría ilustración para esto»).
            const tierraClave = a.clave === 'suelo' ? tierraDeTexto(a.texto) : null
            if (tierraClave && hayDibujoTierra(tierraClave)) return (
              <motion.li key={a.clave} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * k, type: 'spring', stiffness: 380, damping: 32 }}
                className="flex gap-3 rounded-xl border bg-card p-2.5 text-sm">
                <span className="block h-16 w-24 shrink-0 overflow-hidden rounded-xl"><DibujoTierra clave={tierraClave} activo /></span>
                <span className="min-w-0"><b className="block font-medium">{a.titulo}: {TIERRAS.find(([, , c]) => c === tierraClave)?.[1].toLowerCase()}</b>
                  <small className="text-muted-foreground text-xs"><Marcado texto={a.texto.replace(/(arcilla \d+ %|arena \d+ %)/gi, '**$1**')} tono="info" retraso={0.4} /> La confirmas en el paso 3.</small></span>
              </motion.li>
            )
            return (
              <motion.li key={a.clave} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * k, type: 'spring', stiffness: 380, damping: 32 }}
                className={cn('flex gap-2.5 rounded-xl border p-2.5 text-sm', a.prioridad === 'alta' ? 'border-warning/40 bg-warning/8' : 'bg-card')}>
                <I className={cn('mt-0.5 size-4 shrink-0', a.prioridad === 'alta' ? 'text-warning-foreground' : 'text-muted-foreground')} />
                <span className="min-w-0"><b className="block font-medium">{a.titulo}</b><small className="text-muted-foreground text-xs">{a.texto}</small></span>
              </motion.li>
            )
          })}
        </ul>
      )}
      {/* ¿Ya sabe cuánto mide? Cada tamaño con su dibujo: se reconoce sin leer números. */}
      <section className="@container grid gap-2.5 rounded-2xl border bg-card p-3">
        <b className="font-medium text-sm">¿Ya sabes cuántos mecates mide?</b>
        <LiquidSegments fullWidth size="sm" aria-label="Tamaño" value={grupo} onValueChange={setGrupo} options={GRUPOS_TAMANO.map(({ value, label }) => ({ value, label }))} />
        <div className="grid grid-cols-3 gap-1.5 @max-[25rem]:grid-cols-1">
          {PRESETS_TAMANO_PARCELA.filter((t) => GRUPOS_TAMANO.find((g) => g.value === grupo).grupos.includes(t.grupo)).map((t) => (
            <motion.button key={`${t.mecates}-${t.cols}`} type="button" onClick={() => ponerTamano(t)} whileTap={{ scale: 0.95 }}
              aria-pressed={colocando?.cols === t.cols && colocando?.filas === t.filas} layout transition={resortes.gota}
              className="grid justify-items-center gap-1 rounded-xl border bg-background p-2 text-center transition-colors @max-[25rem]:min-h-11 @max-[25rem]:grid-cols-[2.75rem_minmax(0,1fr)_auto] @max-[25rem]:items-center @max-[25rem]:gap-x-3 @max-[25rem]:justify-items-start @max-[25rem]:px-2 @max-[25rem]:py-1 @max-[25rem]:text-left focus-visible:outline-2 focus-visible:outline-primary hover:border-primary/40 hover:bg-primary/5 aria-pressed:border-primary aria-pressed:bg-primary/8 aria-pressed:ring-1 aria-pressed:ring-primary">
              <MiniMecates cols={t.cols} filas={t.filas} />
              <b className="font-semibold text-sm tabular-nums leading-none">{t.mecates.toLocaleString('es-MX')} <small className="font-normal text-muted-foreground">{t.mecates === 1 ? 'mecate' : 'mec.'}</small></b>
              <small className="text-[10.5px] text-muted-foreground tabular-nums">{t.cols * 20} × {t.filas * 20} m</small>
            </motion.button>
          ))}
        </div>
        <small className="text-muted-foreground text-xs">Sale en el centro del mapa: arrastra sus esquinas para acomodarlo a tu terreno.</small>
      </section>
    </>
  )
}

/** El dibujo de cada paso en el consejo de Hojita (pequeño y en bucle, sin texto). */
function DibujoPaso({ paso, tactil = true }) {
  if (paso === 1) return <IlustracionMarcar tactil={tactil} className="size-full" />
  if (paso === 3) return <span className="w-12"><Manguera separacion={0.25} /></span>
  const T = 3.2
  if (paso === 2) {
    const celdas = [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]]
    return (
      <svg viewBox="0 0 40 40" className="size-12" aria-hidden="true">
        {celdas.map(([c, f], i) => (
          <motion.rect key={i} x={5 + c * 10.5} y={10 + f * 10.5} width="10" height="10" rx="1.5" stroke="color-mix(in srgb, var(--success) 60%, transparent)" strokeWidth="0.6"
            animate={{ fill: ['var(--card)', 'var(--card)', 'var(--oro)', 'var(--oro)', 'var(--card)'] }} transition={{ duration: T, times: [0, 0.1 + i * 0.1, 0.16 + i * 0.1, 0.9, 1], repeat: Infinity }} />
        ))}
      </svg>
    )
  }
  if (paso === 4) {
    return (
      <svg viewBox="0 0 40 40" className="size-12" aria-hidden="true">
        <rect x="18" y="6" width="16" height="16" rx="2" fill="color-mix(in srgb, var(--success) 22%, var(--card))" stroke="var(--oro)" strokeWidth="1.2" />
        <motion.line x1="10" y1="32" x2="18" y2="22" stroke="var(--agua)" strokeWidth="1.6" strokeDasharray="2.5 2" animate={{ pathLength: [0, 1, 1] }} transition={{ duration: T, times: [0, 0.5, 1], repeat: Infinity }} />
        <circle cx="10" cy="32" r="3.2" fill="var(--agua)" stroke="var(--background)" strokeWidth="1" />
        <motion.circle cx="10" cy="32" r="3.2" fill="none" stroke="var(--agua)" strokeWidth="0.8" style={{ transformBox: 'fill-box', transformOrigin: 'center' }} animate={{ scale: [1, 2.6], opacity: [0.9, 0] }} transition={{ duration: 1.4, repeat: Infinity }} />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 40 40" className="size-12" aria-hidden="true">
      <circle cx="20" cy="20" r="13" fill="color-mix(in srgb, var(--success) 22%, var(--card))" />
      <motion.path d="M13.5 20.5 l4.5 4.5 l8.5 -9.5" fill="none" stroke="var(--success)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"
        animate={{ pathLength: [0, 1, 1, 0] }} transition={{ duration: T, times: [0, 0.35, 0.85, 1], repeat: Infinity }} />
    </svg>
  )
}

// Cómo se dice cada forma de partir, sin flechas (dos se veían iguales: «A la mitad»).
const NOMBRE_PARTICION = { cuadrantes: 'En 4 cuadros', mitadH: 'Arriba y abajo', mitadV: 'Izquierda y derecha', franjasH: '4 franjas acostadas', franjasV: '4 franjas de pie' }
/** Cómo queda un mecate al partirlo, en dibujo (para elegir sin leer). */
function DibujoParticion({ tipo }) {
  const lineas = {
    cuadrantes: [[8, 1, 8, 15], [1, 8, 15, 8]], mitadH: [[1, 8, 15, 8]], mitadV: [[8, 1, 8, 15]],
    franjasH: [[1, 4.5, 15, 4.5], [1, 8, 15, 8], [1, 11.5, 15, 11.5]], franjasV: [[4.5, 1, 4.5, 15], [8, 1, 8, 15], [11.5, 1, 11.5, 15]],
  }[tipo] ?? []
  return (
    <svg viewBox="0 0 16 16" className="size-4 shrink-0" aria-hidden="true">
      <rect x="1" y="1" width="14" height="14" rx="1.5" fill="color-mix(in srgb, var(--success) 20%, var(--card))" stroke="var(--success)" strokeWidth="1" />
      {lineas.map(([x1, y1, x2, y2], i) => <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--success)" strokeWidth="0.9" />)}
    </svg>
  )
}

/** Un tamaño, dibujado: un rectángulo de `cols` × `filas` mecates con su cuadrícula. */
function MiniMecates({ cols, filas }) {
  const u = 34 / Math.max(cols, filas, 1), w = cols * u, h = filas * u
  const x0 = (40 - w) / 2, y0 = (40 - h) / 2
  return (
    <svg viewBox="0 0 40 40" className="size-11" aria-hidden="true">
      <rect x={x0} y={y0} width={w} height={h} rx="1.5" fill="color-mix(in srgb, var(--success) 22%, var(--card))" stroke="var(--success)" strokeWidth="1" />
      {Array.from({ length: Math.ceil(cols) - 1 }, (_, i) => <line key={`c${i}`} x1={x0 + (i + 1) * u} x2={x0 + (i + 1) * u} y1={y0} y2={y0 + h} stroke="color-mix(in srgb, var(--success) 55%, transparent)" strokeWidth="0.5" />)}
      {Array.from({ length: Math.ceil(filas) - 1 }, (_, i) => <line key={`f${i}`} y1={y0 + (i + 1) * u} y2={y0 + (i + 1) * u} x1={x0} x2={x0 + w} stroke="color-mix(in srgb, var(--success) 55%, transparent)" strokeWidth="0.5" />)}
    </svg>
  )
}

// Proyección local (metros, norte arriba) de un anillo a una caja de 100 × 100 con margen.
function proyector(puntos, margen = 9) {
  const L = enLocal(centroDe(puntos)), P = puntos.map(L.a)
  const xs = P.map((q) => q[0]), ys = P.map((q) => q[1])
  const x0 = Math.min(...xs), y1 = Math.max(...ys), ancho = Math.max(...xs) - x0 || 1, alto = y1 - Math.min(...ys) || 1
  const k = (100 - margen * 2) / Math.max(ancho, alto)
  const dx = margen + ((100 - margen * 2) - ancho * k) / 2, dy = margen + ((100 - margen * 2) - alto * k) / 2
  return (ll) => { const [x, y] = L.a(ll); return [dx + (x - x0) * k, dy + (y1 - y) * k] }
}
/** El croquis de lo que se está trazando: su forma, sus mecates (pintados con su cultivo) y el pozo. */
function CroquisTrazo({ vertices, rejilla, vigentes, cultivoDe, pozo, tubo, className, pozos = null, zonaDe = null }) {
  // Con varias zonas: cada mecate bordeado del color de su zona y cada pozo con su número.
  const varias = pozos?.length > 1
  const todos = varias ? pozos.map(([, q]) => q).filter(Boolean) : pozo ? [pozo] : []
  const a = useMemo(() => proyector([...vertices, ...todos]), [vertices, JSON.stringify(todos)]) // eslint-disable-line react-hooks/exhaustive-deps
  const pts = (anillo) => anillo.map((q) => a(q).map((n) => n.toFixed(1)).join(',')).join(' ')
  const conRejilla = rejilla.length <= 900 // más que eso son puntitos: solo lo pintado
  return (
    <svg viewBox="0 0 100 100" className={className} role="img" aria-label={varias ? `Croquis de tu parcela con sus ${pozos.length} zonas de riego` : 'Croquis de tu parcela con sus mecates'}>
      <motion.polygon key={vertices.length} points={pts(vertices)} fill="color-mix(in srgb, var(--success) 14%, var(--card))" initial={{ opacity: 0 }} animate={{ opacity: 1 }} />
      {rejilla.map((c) => {
        const v = vigentes?.[c.clave]
        if (!v && !conRejilla) return null
        const zc = varias && v ? colorDeZona(zonaDe?.[c.clave] ?? 1) : null
        return <polygon key={c.clave} points={pts(c.esquinas)} fill={v ? cultivoDe(v)?.color ?? 'var(--success)' : 'none'} fillOpacity={v ? 0.85 : 0}
          stroke={zc ?? 'color-mix(in srgb, var(--foreground) 25%, transparent)'} strokeWidth={zc ? 1.6 : 0.3} strokeLinejoin="round" />
      })}
      <polygon points={pts(vertices)} fill="none" stroke="var(--oro)" strokeWidth="1.5" strokeLinejoin="round" />
      {vertices.map((q, i) => { const [x, y] = a(q); return <circle key={i} cx={x} cy={y} r="1.8" fill="var(--background)" stroke="var(--oro)" strokeWidth="1" /> })}
      {!varias && pozo && tubo?.d > 0 && (() => { const [x1, y1] = a(pozo), [x2, y2] = a(tubo.q); return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--agua)" strokeWidth="1.2" strokeDasharray="2.5 1.8" strokeLinecap="round" /> })()}
      {!varias && pozo && (() => { const [x, y] = a(pozo); return <><circle cx={x} cy={y} r="2.6" fill="var(--agua)" stroke="var(--background)" strokeWidth="1" /><circle cx={x} cy={y} r="2.6" fill="none" stroke="var(--agua)" strokeWidth="1" className="animate-ping motion-reduce:animate-none" style={{ transformOrigin: `${x}px ${y}px` }} /></> })()}
      {varias && pozos.map(([n, q]) => {
        if (!q) return null
        const [x, y] = a(q)
        return (
          <g key={n}>
            <circle cx={x} cy={y} r="4.4" fill={colorDeZona(n)} stroke="var(--background)" strokeWidth="1.2" />
            <text x={x} y={y + 1.9} textAnchor="middle" className="fill-[var(--background)] font-semibold text-[5.4px] tabular-nums">{n}</text>
          </g>
        )
      })}
    </svg>
  )
}
/** Mientras no hay trazo: cómo se marca, en dibujo (el dedo o el cursor toca cuatro esquinas y se cierra). */
function IlustracionMarcar({ className, tactil = true }) {
  return <GestoGuia tipo="marcar" tactil={tactil} className={className} />
}

function Paso2({ cultivos, cultivo, setCultivo, cuantos, hayPintado, todo, limpiar }) {
  const sinPintar = useMotivo(hayPintado ? null : 'Todavía no pintas ningún cultivo')
  return (
    <>
      <p className="text-muted-foreground text-sm">Elige un cultivo y pinta sus mecates: toca uno o arrastra sobre varios. Para mover el mapa, arrastra desde fuera de la parcela o con dos dedos.</p>
      <div className="grid gap-2" data-guia="paleta">
        {[...cultivos, { id: SIN_USAR, nombre: 'Sin usar', nota: 'Lo que no se siembra (o para borrar)' }].map((c) => (
          <motion.button key={c.id} type="button" onClick={() => setCultivo(c.id)} aria-pressed={cultivo === c.id} whileTap={{ scale: 0.98 }}
            className={cn('flex items-center gap-3 rounded-2xl border p-3 text-left transition-colors', cultivo === c.id ? 'border-primary bg-primary/6 ring-1 ring-primary' : 'bg-card hover:bg-accent')}>
            {c.id === SIN_USAR
              ? <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-dashed text-muted-foreground"><EraserIcon className="size-4" /></span>
              : <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-card ring-2" style={{ '--tw-ring-color': c.color }}><IconoCultivo nombre={c.nombre} className="size-8" /></span>}
            <span className="min-w-0 flex-1"><b className="block font-medium text-sm">{c.nombre}</b><small className="text-muted-foreground text-xs">{c.nota ?? `Ciclo de ${c.ciclo_dias} días`}</small></span>
            {c.id !== SIN_USAR && <span className="text-sm tabular-nums">{cuantos(c.id) > 0 ? mecatesHumano(cuantos(c.id) * 400) : <small className="text-muted-foreground">nada aún</small>}</span>}
          </motion.button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <DropletButton tone="neutral" size="sm" onClick={todo}><PaintRollerIcon />{cultivo === SIN_USAR ? 'Dejar toda sin usar' : 'Pintar toda la parcela'}</DropletButton>
        <span {...sinPintar.envoltura}><DropletButton tone="destructive" size="sm" {...sinPintar.boton} disabled={!hayPintado} onClick={limpiar}><Trash2Icon />Borrar lo pintado</DropletButton></span>
        {sinPintar.aviso}
      </div>
    </>
  )
}

/** La clave de la tierra del catálogo que más se parece a «Arcilla 40 %, arena 38 %…» (gis/suelo.py, textura_sugerida). */
function tierraDeTexto(texto) {
  const arcilla = Number(/arcilla (\d+)/i.exec(texto ?? '')?.[1]), arena = Number(/arena (\d+)/i.exec(texto ?? '')?.[1])
  if (Number.isNaN(arcilla) || Number.isNaN(arena)) return null
  return arcilla >= 40 ? 'arcilloso' : arcilla >= 27 ? 'franco_arcilloso' : arena >= 70 ? 'arenoso' : arena >= 50 ? 'franco_arenoso' : 'franco'
}
// Cada tierra (por `clave` del catálogo, no por id), con palabras del campo y lo que le pasa al agua (de eso depende qué tan juntas van
// las cintas de goteo: calculos/desde_parcela.py, ancho mojado por textura).
const TIERRA_DICE = {
  arenoso: { como: 'Se desmorona en la mano, como arena de playa.', agua: 'El agua **se va para abajo**: las cintas van **más juntas**.', bulbo: [5, 15], grano: 3.2, granos: 14 },
  franco_arenoso: { como: 'Suelta, con bastante arena.', agua: 'El agua baja rápido y **se abre poco**.', bulbo: [7, 13], grano: 2.4, granos: 22 },
  franco: { como: 'Ni pega ni se desmorona: la más común.', agua: 'El agua se abre **parejo** hacia abajo y a los lados.', bulbo: [9, 11], grano: 1.8, granos: 34 },
  franco_arcilloso: { como: 'Se pega un poco a los dedos.', agua: 'El agua **se abre a los lados**: las cintas pueden ir más separadas.', bulbo: [11.5, 9], grano: 1.3, granos: 48 },
  arcilloso: { como: 'Pega, hace bolita y se agrieta al secar.', agua: 'El agua **se extiende mucho** a los lados y baja despacio.', bulbo: [13.5, 7.5], grano: 1, granos: 62 },
}
const ANGOSTO_TEL = '(max-width: 640px)'
const suscribirAnchoTel = (cb) => { const m = matchMedia(ANGOSTO_TEL); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb) }
const useTelefonoAngosto = () => useSyncExternalStore(suscribirAnchoTel, () => matchMedia(ANGOSTO_TEL).matches, () => false)
function Paso3({ usados, cultivoDe, metodos, riego, setRiego, hayGoteo, goteros, gotero, setGotero, tierra, setTierra, estimada }) {
  const TIERRAS = useTierras()
  // Dos partes para no ahogar (pedido: «puedes dividir eso en un segment»): el riego y la tierra.
  const [parte, setParte] = useState('riego')
  const telefono = useTelefonoAngosto() // el riego en teléfono sale apilado (una columna), no en dos trozos lado a lado
  return (
    <>
      <LiquidSegments fullWidth size="sm" aria-label="Qué capturar en este paso" value={parte} onValueChange={setParte}
        options={[{ value: 'riego', label: 'Cómo riegas' }, { value: 'tierra', label: tierra === 'auto' ? 'Tu tierra' : `Tu tierra: ${TIERRAS.find(([i]) => i === tierra)?.[1] ?? ''}` }]} />
      {parte === 'riego' ? (
        <>
          {/* Primero la diferencia (antes iba hasta abajo, escondida): con su dibujo, lo importante marcado. */}
          <div className="@container"><div className="grid grid-cols-2 gap-2 @max-[25rem]:grid-cols-1">
            <motion.div layout transition={resortes.gota} className="grid gap-1 rounded-2xl border bg-card p-3 @max-[25rem]:grid-cols-[3rem_minmax(0,1fr)] @max-[25rem]:items-center @max-[25rem]:gap-x-3">
              <span className="w-12 @max-[25rem]:row-span-2"><Manguera separacion={0.3} /></span>
              <b className="font-medium text-sm @max-[25rem]:col-start-2">Goteo</b>
              <small className="text-muted-foreground text-xs @max-[25rem]:col-start-2"><Marcado texto="El agua al pie de la planta: **gasta menos** y pide menos presión, pero lleva manguera." tono="info" /></small>
            </motion.div>
            <motion.div layout transition={resortes.gota} className="grid gap-1 rounded-2xl border bg-card p-3 @max-[25rem]:grid-cols-[3rem_minmax(0,1fr)] @max-[25rem]:items-center @max-[25rem]:gap-x-3">
              <svg viewBox="0 0 48 28" className="h-7 w-12 @max-[25rem]:row-span-2" aria-hidden="true"><path d="M24 26 V14" stroke="color-mix(in srgb, var(--foreground) 55%, transparent)" strokeWidth="2.4" strokeLinecap="round" />{[-16, -8, 0, 8, 16].map((dx) => <circle key={dx} cx={24 + dx} cy={8 + Math.abs(dx) * 0.25} r="1.8" fill="var(--agua)" />)}</svg>
              <b className="font-medium text-sm @max-[25rem]:col-start-2">Aspersión</b>
              <small className="text-muted-foreground text-xs @max-[25rem]:col-start-2"><Marcado texto="Moja todo el mecate como lluvia: menos material, **más presión y más agua**." tono="aviso" /></small>
            </motion.div>
          </div></div>
          {/* La escena del PDF («Aspersión y goteo, a la misma escala»): la diferencia, antes de escoger. */}
          <div className="grid gap-1.5">
            <Ilustracion ruta={rutaGenerica('riego', telefono ? 'angosta' : undefined)} proporcion={telefono ? 250 / 284 : 527 / 140} titulo="Aspersión y goteo, a la misma escala"
              alt="Dos trozos de tierra cortados a la misma escala: con aspersión se moja toda; con goteo, un bulbo húmedo bajo cada cinta y tierra seca entre ellas" />
            <p className="text-muted-foreground text-xs">Así se moja la tierra con cada uno. Lo seco entre cintas es agua que no hay que bombear.</p>
          </div>
          <p className="text-muted-foreground text-sm">De cómo riegas cada cultivo salen la presión, los emisores y <Marcado texto="**la mitad del presupuesto**" tono="aviso" />.</p>
      {usados.map((u) => {
        const c = cultivoDe(u)
        if (!c) return null
        return (
          <div key={u} className="rounded-2xl border bg-card p-3">
            <b className="mb-2 flex items-center gap-2 font-medium text-sm"><span className="size-3 rounded" style={{ background: c.color }} />{c.nombre}</b>
            <LiquidSegments fullWidth size="sm" aria-label={`Cómo riegas ${c.nombre}`} value={riego[u] ?? null} onValueChange={(v) => setRiego((r) => ({ ...r, [u]: v }))}
              options={metodos.map((m) => ({ value: m.id, label: m.nombre }))} />
            {c.motivo_metodo_riego && riego[u] === c.metodo_riego_sugerido_id && <p className="mt-2 text-muted-foreground text-xs">Sugerido: {c.motivo_metodo_riego}</p>}
          </div>
        )
      })}
      <AnimatePresence>
        {hayGoteo && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <fieldset className="@container grid gap-1.5 rounded-2xl border bg-card p-3">
              <legend className="sr-only">Cada cuánto trae goteros la manguera</legend>
              <b className="font-medium text-sm">Cada cuánto trae goteros la manguera</b>
              <small className="text-muted-foreground text-xs">Cuenta cuántos goteros trae un metro de tu manguera y toca el que se parece.</small>
              {/* Cada uno con su dibujo: un metro de manguera con sus goteros a la separación real. */}
              <div className="grid grid-cols-2 gap-1.5 @max-[25rem]:grid-cols-1">
                {goteros.map((g) => {
                  const elegido = gotero === g.id
                  return (
                    <motion.button key={g.id} type="button" onClick={() => setGotero(g.id)} aria-pressed={elegido} whileTap={{ scale: 0.97 }} layout transition={resortes.gota}
                      className={cn('relative grid min-h-11 gap-1 rounded-xl border p-2.5 text-left transition-[border-color,box-shadow,background-color] @max-[25rem]:grid-cols-[6rem_minmax(0,1fr)] @max-[25rem]:items-center @max-[25rem]:gap-x-3 focus-visible:outline-2 focus-visible:outline-primary', elegido ? 'border-primary bg-primary/8 ring-2 ring-primary/30' : 'bg-background hover:border-primary/40')}>
                      <AnimatePresence>{elegido && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground"><CheckIcon className="size-3" /></motion.span>}</AnimatePresence>
                      <span className="@max-[25rem]:row-span-2"><Manguera separacion={g.separacion_m} /></span>
                      <b className="pe-5 font-medium text-sm leading-tight @max-[25rem]:col-start-2">{g.nombre}</b>
                      <small className="text-muted-foreground text-xs tabular-nums @max-[25rem]:col-start-2">≈ {Math.round(1 / g.separacion_m)} por metro · {Math.round(g.separacion_m * 100)} cm</small>
                    </motion.button>
                  )
                })}
              </div>
              {goteros.find((g) => g.id === gotero)?.como_se_reconoce && <p className="text-muted-foreground text-xs">{goteros.find((g) => g.id === gotero).como_se_reconoce}</p>}
            </fieldset>
          </motion.div>
        )}
      </AnimatePresence>
        </>
      ) : (
        <section className="@container grid gap-3">
          <p className="text-sm"><Marcado texto="Con goteo, la tierra decide **qué tan juntas van las cintas**: en arenosa el agua baja y casi no se abre; en barrosa se extiende a los lados." tono="info" /></p>
          <div className="grid grid-cols-2 gap-2 @md:grid-cols-3 @max-[25rem]:grid-cols-1" role="radiogroup" aria-label="Tipo de tierra">
            {[['auto', 'Que lo estime'], ...TIERRAS].map(([id, nombre, clave, reconoce]) => {
              const elegida = tierra === id, t = TIERRA_DICE[clave]
              return (
                <motion.button key={id} type="button" role="radio" aria-checked={elegida} onClick={() => setTierra(id)} whileTap={{ scale: 0.97 }} layout transition={resortes.gota}
                  className={cn('relative grid min-h-11 content-start gap-1.5 rounded-2xl border p-2.5 text-left transition-[border-color,box-shadow,background-color] @max-[25rem]:grid-cols-[6rem_minmax(0,1fr)] @max-[25rem]:content-center @max-[25rem]:gap-x-3 focus-visible:outline-2 focus-visible:outline-primary', elegida ? 'border-primary bg-primary/8 ring-2 ring-primary/30' : 'bg-card hover:border-primary/40')}>
                  <AnimatePresence>{elegida && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} className="absolute top-1.5 right-1.5 z-10 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground"><CheckIcon className="size-3" /></motion.span>}</AnimatePresence>
                  {(id === 'auto' || hayDibujoTierra(clave)) && <span className="grid h-16 place-items-center overflow-hidden rounded-xl @max-[25rem]:col-start-1 @max-[25rem]:row-span-2 bg-[color-mix(in_srgb,var(--success)_6%,var(--background))]">{id === 'auto' ? <Hojita tam={36} animo={elegida ? 'feliz' : 'pensativo'} sombra={false} /> : <DibujoTierra clave={clave} activo={elegida} />}</span>}
                  <b className="font-medium text-sm leading-tight @max-[25rem]:col-start-2 @max-[25rem]:self-end">{nombre}</b>
                  <small className="text-muted-foreground text-xs leading-snug @max-[25rem]:col-start-2 @max-[25rem]:self-start">{t ? t.como : id !== 'auto' ? reconoce ?? '' : estimada ? `Uso el mapa de suelos: ${estimada.nombre.toLowerCase()}.` : 'Uso el mapa de suelos de tu zona.'}</small>
                </motion.button>
              )
            })}
          </div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.p key={String(tierra)} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-xl bg-info/8 px-3 py-2 text-sm">
              <Marcado texto={TIERRA_DICE[TIERRAS.find(([i]) => i === tierra)?.[2]]?.agua ?? 'Si no sabes, déjalo así: **estimo tu tierra** con el mapa de suelos. Si la conoces, elígela: el cálculo sale más fino.'} tono="info" />
            </motion.p>
          </AnimatePresence>
        </section>
      )}
    </>
  )
}

/** Un metro de manguera con sus goteros a la separación dada, cada uno con su gota. */
function Manguera({ separacion }) {
  const n = Math.max(1, Math.round(1 / separacion)), paso = 92 / n
  return (
    <svg viewBox="0 0 100 26" className="h-7 w-full" aria-hidden="true">
      <line x1="4" x2="96" y1="8" y2="8" stroke="color-mix(in srgb, var(--foreground) 55%, transparent)" strokeWidth="3.2" strokeLinecap="round" />
      {Array.from({ length: n }, (_, i) => {
        const x = 4 + (i + 0.5) * paso
        return (
          <g key={i}>
            <circle cx={x} cy="8" r="1.8" fill="var(--agua)" />
            <path d={`M${x} 12.5 c-1.6 2.6 -1.6 4.2 0 4.8 c1.6 -0.6 1.6 -2.2 0 -4.8 z`} fill="var(--agua)" opacity="0.75" />
          </g>
        )
      })}
      <text x="50" y="25" textAnchor="middle" className="fill-muted-foreground text-[6px]">1 metro</text>
    </svg>
  )
}

function Paso4({ distancia, poner, zona = null, tubo = null }) {
  const [metros, setMetros] = useState(distancia?.metros ?? null)
  const rumbo = distancia?.rumbo ?? 'auto'
  const elegir = (m, r) => { setMetros(m); if (m && r) poner(m, r) }
  return (
    <>
      {zona && <p className="rounded-xl bg-info/10 px-3 py-2 font-medium text-info-foreground text-sm">Mueves la bomba de la Zona {zona}.</p>}
      <p className="text-muted-foreground text-sm">Toca el mapa donde está tu pozo (puedes arrastrarlo después). La tubería se mide desde ahí hasta la orilla más cercana.</p>
      {tubo && (
        // «Quitar tubería»: tocar un mecate deja de tenderle tubo (o se lo devuelve). La bomba se
        // calcula solo para lo que de verdad riega.
        <section className={cn('grid gap-2 rounded-2xl border p-3', tubo.quitando ? 'border-destructive/40 bg-destructive/5' : 'bg-card')}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1"><b className="block font-medium text-sm">Quitar tubería</b><small className="text-muted-foreground text-xs">{tubo.quitando ? 'Toca un mecate para quitarle la tubería o devolvérsela.' : 'Para los mecates que riegas a mano y no llevan tubo.'}</small></span>
            <DropletButton size="sm" tone={tubo.quitando ? 'destructive' : 'neutral'} aria-pressed={tubo.quitando} onClick={() => tubo.setQuitando(!tubo.quitando)}><ScissorsIcon />{tubo.quitando ? 'Listo' : 'Quitar'}</DropletButton>
          </div>
          {tubo.cuantos > 0 && (
            <p className="flex flex-wrap items-center gap-2 text-sm"><span className="flex-1">{tubo.cuantos === 1 ? 'Un mecate' : `${tubo.cuantos} mecates`} sin tubería, en gris en el mapa.</span>
              <button type="button" onClick={tubo.devolver} className="rounded-md px-2 py-1 font-medium text-primary text-xs hover:bg-primary/8">Devolver la tubería a todos</button></p>
          )}
        </section>
      )}
      <section className="rounded-2xl border bg-card p-3" data-guia="pozo-distancia">
        <b className="block font-medium text-sm">¿No sabes dónde marcarlo?</b>
        {/* Sin la rejilla de lados (pedido: la hoja flota sobre el mapa y ahí se marca): Hojita lo pone
            del lado más cercano a lo sembrado; si no es ahí, se arrastra en el mapa. */}
        <small className="text-muted-foreground text-xs">Elige qué tan lejos de la orilla y Hojita lo pone del lado más cercano a lo sembrado. Luego lo arrastras en el mapa si no es ahí.</small>
        <div className="mt-3 grid gap-1.5">
          {DISTANCIAS.map(([m, e, pista]) => (
            <button key={m} type="button" onClick={() => elegir(m, rumbo)} aria-pressed={metros === m}
              className={cn('flex items-start gap-3 rounded-xl border px-3 py-2 text-left transition-colors', metros === m ? 'border-primary bg-primary/6' : 'hover:bg-accent')}>
              <span className="num w-12 shrink-0 pt-0.5 text-muted-foreground text-xs">{m} m</span>
              <span className="min-w-0"><b className="block font-medium text-sm">{e}</b><small className="text-muted-foreground text-xs">{pista}</small></span>
            </button>
          ))}
        </div>
      </section>
    </>
  )
}

// Cuándo siembra, con su dibujo (el agricultor reconoce la lluvia y la seca antes que el nombre).
const ICONO_TEMPORADA = { temporal: CloudRainIcon, otono_invierno: SunIcon }
/**
 * El último paso es la FICHA de la parcela que se está creando: su croquis con lo sembrado y el
 * pozo, el nombre grande (se escribe ahí mismo), dónde queda, qué lleva y cuándo se siembra.
 */
function Paso5({ nombre, setNombre, municipio, temporadas, temporada, setTemporada, usados, cuantos, cultivoDe, metodoDe, riego, tubo, area, vertices, rejilla, vigentes, pozo, pozos = null, zonaDe = null }) {
  return (
    <>
      <section className="overflow-hidden rounded-2xl border bg-card">
        <div className="grid grid-cols-[112px_minmax(0,1fr)] items-center gap-3 p-3">
          <div className="aspect-square rounded-xl bg-[color-mix(in_srgb,var(--success)_6%,var(--background))] p-1">
            <CroquisTrazo vertices={vertices} rejilla={rejilla} vigentes={vigentes} cultivoDe={cultivoDe} pozo={pozo} tubo={tubo} pozos={pozos} zonaDe={zonaDe} className="size-full" />
          </div>
          <div className="grid min-w-0 gap-1">
            <label className="sr-only" htmlFor="np-nombre">Nombre de la parcela</label>
            <input id="np-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ponle nombre" autoFocus maxLength={120}
              className="h-10 min-w-0 rounded-lg border border-transparent bg-transparent px-1 font-semibold text-xl tracking-tight outline-none transition-colors placeholder:text-muted-foreground/70 hover:border-border focus-visible:border-ring focus-visible:bg-background" />
            <span className="flex min-w-0 items-center gap-1.5 px-1 text-muted-foreground text-sm">
              <MapPinIcon className="size-3.5 shrink-0 text-primary" />
              {municipio === undefined ? <SkeletonSweep><SkeletonSweepBlock className="h-4 w-28 rounded" /></SkeletonSweep> : <span className="truncate">{municipio ? municipio.nombre : 'Fuera de los municipios de Yucatán'}</span>}
            </span>
            <span className="px-1 text-muted-foreground text-xs tabular-nums">{textoArea(area)} · {mecatesHumano(area)}</span>
          </div>
        </div>
        {/* Lo que lleva: cada cultivo con su color, sus mecates y cómo se riega. */}
        <ul className="grid gap-1.5 border-t p-3" aria-label="Lo que siembras">
          {usados.map((u) => {
            const goteo = metodoDe(riego[u])?.clave === 'goteo'
            const R = goteo ? DropletsIcon : SprayCanIcon
            return (
              <li key={u} className="flex items-center gap-2.5 text-sm">
                <span className="size-4 shrink-0 rounded" style={{ background: cultivoDe(u)?.color }} />
                <b className="min-w-0 flex-1 truncate font-medium">{cultivoDe(u)?.nombre}</b>
                <span className="tabular-nums">{mecatesHumano(cuantos(u) * 400)}</span>
                <span className="flex items-center gap-1 rounded-full bg-[color-mix(in_srgb,var(--agua)_12%,transparent)] px-2 py-0.5 text-xs"><R className="size-3.5 text-[var(--agua)]" />{metodoDe(riego[u])?.nombre ?? '—'}</span>
              </li>
            )
          })}
          {tubo && <li className="flex items-center gap-2.5 text-muted-foreground text-sm"><span className="grid size-4 place-items-center"><span className="size-2.5 rounded-full bg-[var(--agua)]" /></span><span>{tubo.d ? <>Pozo a <b className="font-medium text-foreground tabular-nums">{Math.round(tubo.d)} m</b> de la orilla</> : 'Pozo dentro de la parcela'}</span></li>}
        </ul>
      </section>
      <fieldset className="grid gap-2">
        <legend className="mb-1 font-medium text-sm">¿Cuándo siembras?</legend>
        <div className="grid grid-cols-3 gap-1.5">
          {[...temporadas, { id: null, clave: 'todo', nombre: 'No sé, o todo el año', como_se_reconoce: 'Se calcula para la época más seca, la que más agua pide.' }].map((t) => {
            const I = ICONO_TEMPORADA[t.clave] ?? CalendarRangeIcon
            const elegida = temporada === t.id
            return (
              <motion.button key={t.id ?? 'todo'} type="button" onClick={() => setTemporada(t.id)} aria-pressed={elegida} whileTap={{ scale: 0.97 }} title={t.como_se_reconoce}
                className={cn('relative grid justify-items-center gap-1.5 rounded-xl border p-2.5 text-center transition-[border-color,box-shadow,background-color]', elegida ? 'border-primary bg-primary/8 ring-2 ring-primary/30' : 'bg-card hover:border-primary/40')}>
                <I className={cn('size-7', t.clave === 'temporal' ? 'text-[var(--agua)]' : t.clave === 'otono_invierno' ? 'text-[var(--oro)]' : 'text-muted-foreground')} strokeWidth={1.6} />
                <b className="font-medium text-xs leading-tight">{t.nombre}</b>
              </motion.button>
            )
          })}
        </div>
        <p className="text-muted-foreground text-xs">{[...temporadas, { id: null, como_se_reconoce: 'Se calcula para la época más seca, la que más agua pide.' }].find((t) => t.id === temporada)?.como_se_reconoce}</p>
      </fieldset>
    </>
  )
}

/** Guardada: lo que quedó y a dónde seguir. El cálculo del riego se hace desde su ficha. */
// Hojita dice lo más importante en su globo y deja lo demás en la lista de abajo.
function DichoDeHojita({ texto, resto = [] }) {
  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="grid gap-2" role="status" aria-live="polite">
      <div className="flex items-start gap-2.5">
        <Hojita animo="preocupado" tam={44} className="shrink-0" />
        <p className="relative rounded-2xl rounded-tl-md border border-warning/40 bg-warning/8 px-3.5 py-2.5 text-sm">{texto}</p>
      </div>
      {resto.length > 0 && (
        <ul className="grid gap-1.5 ps-[54px]">
          {resto.map((a, k) => (
            <motion.li key={a.texto} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.06 * k }} className={cn('flex gap-2 rounded-xl border p-2.5 text-sm', a.nivel === 'alta' ? 'border-warning/40 bg-warning/8' : 'bg-card')}>
              {a.nivel === 'alta' ? <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning-foreground" /> : <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
              <span>{a.texto}</span>
            </motion.li>
          ))}
        </ul>
      )}
    </motion.section>
  )
}

/**
 * Lo que dice el cálculo, para LEERSE de un vistazo (pedido: «aquí no hay mucha vida»): en qué se va
 * el dinero (Credit Gauge de devl, partido por pieza) y, mes por mes, lo que da el sol contra lo que
 * pide la bomba (la gráfica del detalle). Suma todas las zonas.
 */
export function VidaDelCalculo({ zonas }) {
  const costos = {}, meses = new Map()
  let bajo = 0, alto = 0
  for (const z of zonas ?? []) {
    for (const [k, v] of Object.entries(z.costos ?? {})) if (k !== 'total_mxn' && v > 0) costos[k] = (costos[k] ?? 0) + v
    const ce = z.resultado?.propuesta?.costo_estimado
    if (ce) { bajo += ce.rango_bajo_mxn ?? 0; alto += ce.rango_alto_mxn ?? 0 }
    for (const m of z.resultado?.agronomia?.desglose_mensual ?? []) {
      const x = meses.get(m.mes) ?? { mes: m.mes, requerida_kwh: 0, disponible_kwh: 0 }
      x.requerida_kwh += m.energia_requerida_kwh ?? 0; x.disponible_kwh += m.energia_disponible_kwh ?? 0
      meses.set(m.mes, x)
    }
  }
  // Las 5 piezas más caras y «lo demás»: con 8 los colores del tema se repetían y no se distinguían.
  const orden = Object.entries(costos).sort((a, b) => b[1] - a[1])
  const resto = orden.slice(5).reduce((s, [, v]) => s + v, 0)
  const partes = resto > 0 ? [...orden.slice(0, 5), ['Lo demás', resto]] : orden
  const COLORES = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--muted-foreground)']
  const total = partes.reduce((s, [, v]) => s + v, 0)
  const pesos = (n) => `$${Math.round(n).toLocaleString('es-MX')}`
  if (!partes.length && !meses.size) return null
  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }} className="grid gap-3">
      {partes.length > 0 && (
        <div className="rounded-2xl border bg-card p-3.5">
          <CreditGauge compacto sinLimite daily={[]} unit="MXN" formato={{ format: pesos }} className="max-w-none border-0 p-0 shadow-none"
            title={`En qué se va el dinero: ${pesos(total)}`} icono={<WalletIcon className="size-3.5" />}
            categories={partes.map(([label, v], i) => ({ id: `c${i}`, label, used: Math.round(v), color: COLORES[i] }))} />
          {bajo > 0 && alto > bajo && <p className="mt-2 text-muted-foreground text-xs">Según la tienda donde compres, entre {pesos(bajo)} y {pesos(alto)}.</p>}
        </div>
      )}
      {meses.size > 0 && <div className="min-w-0 rounded-2xl border bg-card p-3.5"><Energia meses={[...meses.values()].sort((a, b) => a.mes - b.mes)} /></div>}
    </motion.section>
  )
}

function Resultado({ p, area, usados, cuantos, cultivoDe, tubo, otra, onCerrar, ver, vertices, rejilla, vigentes, pozo }) {
  // El dimensionamiento AL VUELO (GET, no guarda nada): agua, potencia, carga y costo de todas
  // sus zonas. Guardar la propuesta y su PDF se hace desde su ficha.
  const [calc, setCalc] = useState({ estado: 'nada' })
  // Un invitado calcula, pero GUARDAR la propuesta pide cuenta (el servidor responde 409
  // `necesita_cuenta`): el botón lo dice y abre el registro; su trabajo pasa a la cuenta.
  const { esInvitado, pedirRegistro } = useAuth()
  const pozosP = pozosDeParcela(p)
  const sinId = useMotivo(p.id ? null : 'La parcela todavía no se guarda')
  const guardandoProp = useMotivo(calc.guardando ? 'Guardando…' : null, 'w-full')
  // Calcula sola al aparecer: antes pedía otro toque («Calcular su riego») justo después de guardar.
  useEffect(() => { if (p.id) calcular() }, [p.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const calcular = async () => {
    setCalc({ estado: 'calculando' })
    try {
      // Se calcula y QUEDA como precálculo en el servidor (antes se calculaba al vuelo y se perdía: la lista
      // seguía en «Falta calcular» y el invitado no veía el detalle). Luego, el detalle de cada zona.
      const res = await calcularParcela(p.id)
      const zonasR = await Promise.all((res.zonas ?? []).map(async (z) => {
        const e = z.escenarios?.neutro ?? Object.values(z.escenarios ?? {})[0] ?? {}
        const d = z.vacia || z.incompleta ? null : await apiFetch(`/api/calculos/parcelas/${p.id}/calculo/zonas/${z.numero}`).catch(() => null)
        return { numero: z.numero, vacia: z.vacia, incompleta: z.incompleta, ...e, costos: costosPorPartida(d?.resultado), resultado: d?.resultado ?? null }
      }))
      const sum = (k) => zonasR.reduce((t, z) => t + (Number(z[k]) || 0), 0)
      const a = { deficit_m3_dia: sum('deficit_m3_dia'), potencia_fv_kwp: sum('potencia_fv_kwp'), costo_total_mxn: sum('costo_total_mxn'), cdt_m: Math.max(0, ...zonasR.map((z) => Number(z.cdt_m) || 0)) }
      const avisos = avisosDelCalculo({ zonas: zonasR })
      setCalc({ estado: 'listo', a, zonas: zonasR, avisos })
      // Con cuenta, la propuesta se GUARDA sola (reportado: «es redundante, ya se guardó todo; calcular y
      // luego otra vez guardar no tiene sentido»). No se va a otra pantalla sola: eso se reportó antes.
      // El invitado no guarda propuestas: su cálculo queda mientras dure la sesión.
      if (!esInvitado) seguir()
    } catch (err) {
      // Lo que el motor no pudo hacer lo DICE Hojita (no un aviso que se va): por qué y qué hacer.
      const d = err?.data ?? {}
      // El tope del piloto: el trazo YA quedó guardado, lo que falta es lugar para calcularla (misParcelas.js: CUPO).
      if (d.codigo === 'limite_proyectos') {
        setCalc({ estado: 'nada', tope: true, fallo: `Ya tienes ${d.usados} parcelas calculadas, el tope del piloto es ${d.limite}. Tu trazo quedó guardado: borra una en Mis parcelas y la calculo.` })
        return
      }
      const texto = d.faltantes?.length ? `Todavía no puedo calcularla: al sistema le faltan datos (${d.faltantes.slice(0, 3).join(', ')}${d.faltantes.length > 3 ? '…' : ''}). Avísale a un técnico.`
        : d.codigo === 'suelo_urbano' ? `No puedo calcularla: ${d.texto ?? 'cae sobre la ciudad'}. Hay que mover sus esquinas.`
        : d.error ? `No pude calcularla: ${d.error}`
        : 'No pude calcularla: parece que se fue la conexión. Intenta de nuevo.'
      setCalc({ estado: 'nada', fallo: texto })
    }
  }
  // Guardar la propuesta (para su PDF) y seguir en el detalle de Mis parcelas.
  const seguir = async () => {
    if (calc.guardando || !p.id) return
    if (esInvitado) { pedirRegistro(); return }
    setCalc((c) => ({ ...c, guardando: true, falloGuardar: null }))
    try {
      await guardarPropuesta(p.id)
      // Se queda aquí, con lo que sigue a la vista (antes saltaba a Mis parcelas sin preguntar).
      setCalc((c) => ({ ...c, guardando: false, guardada: true }))
      avisoOk(`Guardé la propuesta de «${p.nombre}».`, { descripcion: 'En Mis parcelas pides su PDF.' })
    } catch (err) {
      if (err?.data?.necesita_cuenta) { setCalc((c) => ({ ...c, guardando: false })); pedirRegistro(); return }
      setCalc((c) => ({ ...c, guardando: false, falloGuardar: `No pude guardar la propuesta. ${mensajeDeError(err, 'Intenta de nuevo.')}` }))
    }
  }
  const mx = (n, d = 0) => (n == null ? '—' : Number(n).toLocaleString('es-MX', { maximumFractionDigits: d }))
  const cifras = [['Área', textoArea(area)], ['Sembrado', mecatesHumano(usados.reduce((a, u) => a + cuantos(u), 0) * 400)], ['Cultivos', usados.map((u) => cultivoDe(u)?.nombre).join(', ')], ['Pozo', pozosP.length > 1 ? `${pozosP.length} pozos, uno por zona` : tubo?.d ? `a ${Math.round(tubo.d)} m de la orilla` : 'dentro de la parcela']]
  return (
    // `*:shrink-0`: en la columna flexible nada se encoge (la tabla de cifras se comía su última fila).
    // `overflow-x-hidden`: con solo `overflow-y-auto`, el eje x también queda en auto y décimas de píxel de más
    // (pantallas al 125 %) daban scroll de lado en la última etapa (reportado dos veces). `*:min-w-0`: nada lo ensancha.
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-5 pb-5 *:min-w-0 *:shrink-0">
      <div className="flex items-center gap-3"><Hojita animo="feliz" tam={56} /><div className="min-w-0"><p className="text-muted-foreground text-sm">Parcela guardada</p><h2 className="truncate font-semibold text-2xl tracking-tight">{p.nombre}</h2></div></div>
      {vertices.length >= 3 && (
        <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="mx-auto aspect-square w-full max-w-60 rounded-2xl border bg-[color-mix(in_srgb,var(--success)_6%,var(--background))] p-2">
          <CroquisTrazo vertices={vertices} rejilla={rejilla} vigentes={vigentes} cultivoDe={cultivoDe} pozo={pozo} tubo={tubo} pozos={pozosP} zonaDe={zonaDeCeldas(p)} className="size-full" />
        </motion.div>
      )}
      {/* Las cifras: «Cultivos» (lo de más texto) a todo lo ancho; sin bordes sobrantes en la orilla. */}
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border">
        {cifras.map(([e, v], i) => (
          <motion.div key={e} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 + i * 0.08 }} className={cn('bg-card p-3.5', (e === 'Cultivos' || e === 'Pozo') && 'col-span-2')}>
            <dt className="text-muted-foreground text-xs">{e}</dt><dd className="text-pretty font-semibold text-base">{v}</dd>
          </motion.div>
        ))}
      </dl>
      {calc.estado !== 'listo' ? (
        <section className="grid gap-2 rounded-2xl border bg-card p-4">
          <p className="text-sm">Ya está en Mis parcelas. <span className="text-muted-foreground">{calc.fallo ? 'No se pudo calcular su riego.' : 'Estoy calculando su riego: cuánta agua pide, cuántos paneles y cuánto cuesta.'}</span></p>
          {calc.tope
            ? <div className="flex flex-wrap gap-2">
              <DropletButton onClick={() => { onCerrar(); verParcelasParaBorrar() }}>Ver mis parcelas <ArrowRightIcon /></DropletButton>
              <DropletButton tone="neutral" onClick={onCerrar}>Calcular después</DropletButton>
            </div>
            : calc.fallo && <span {...sinId.envoltura}><DropletButton className="justify-self-start" {...sinId.boton} disabled={!p.id} onClick={calcular}>Intentar de nuevo <ArrowRightIcon /></DropletButton></span>}
          {sinId.aviso}
          {calc.estado === 'calculando' && <LiquidProgress value={null} size="sm" aria-label="Calculando el riego" />}
          <EsperaCalculo activo={calc.estado === 'calculando'} />
        </section>
      ) : (
        <motion.dl initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-primary/30 bg-primary/20">
          {[['Agua al día', `${mx(calc.a.deficit_m3_dia, 1)} m³`], ['Paneles', `${mx(calc.a.potencia_fv_kwp, 2)} kWp`], ['Carga total', `${mx(calc.a.cdt_m, 1)} m`], ['Costo estimado', calc.a.costo_total_mxn == null ? '—' : `$${mx(calc.a.costo_total_mxn)}`]].map(([e, v], i) => (
            <motion.div key={e} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 * i }} className="bg-[color-mix(in_srgb,var(--primary)_5%,var(--card))] p-3.5">
              <dt className="text-muted-foreground text-xs">{e}</dt><dd className="num font-semibold text-lg">{v}</dd>
            </motion.div>
          ))}
        </motion.dl>
      )}
      {calc.estado === 'listo' && <ResumenZonas zonas={calc.zonas} agregado={calc.a} />}
      {calc.estado === 'listo' && <VidaDelCalculo zonas={calc.zonas} />}
      {(calc.fallo || calc.falloGuardar || calc.avisos?.length > 0) && <DichoDeHojita texto={calc.falloGuardar ?? calc.fallo ?? calc.avisos[0].texto} resto={calc.fallo || calc.falloGuardar ? [] : calc.avisos.slice(1)} />}
      {calc.estado === 'listo' && !calc.falloGuardar && (
        // El estado, dicho: calculado (y qué sigue), guardando o guardada.
        <motion.div key={calc.guardada ? 'g' : calc.guardando ? 'gg' : 'c'} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} role="status" aria-live="polite" className="flex items-center gap-3 rounded-2xl border border-primary/25 bg-primary/5 p-3 text-sm">
          <Hojita animo={calc.guardada ? 'festejando' : 'feliz'} tam={40} sombra={false} />
          <span className="min-w-0 flex-1">{calc.guardada ? 'Guardé la propuesta. En Mis parcelas pides su PDF cuando quieras.' : calc.guardando ? 'Guardando la propuesta…' : esInvitado ? 'Listo, así queda su riego. Como invitado se conserva mientras dure tu sesión; en su ficha sacas el PDF.' : 'Listo, así queda su riego.'}</span>
          {calc.guardando && <LiquidProgress value={null} size="sm" className="w-16" aria-label="Guardando la propuesta" />}
        </motion.div>
      )}
      {/* UNA acción principal a la vez (calcular, luego guardar y seguir); lo demás, secundario. Cerrar
          ya está en la ✕ de arriba. */}
      <div className="mt-auto grid gap-2">
        {/* UNA acción: verla. Guardar ya no es un paso (con cuenta se guarda sola; si falló, se reintenta aquí). */}
        {calc.estado === 'listo' && (calc.falloGuardar
          ? <DropletButton className="w-full" onClick={seguir}>Intentar guardar de nuevo</DropletButton>
          : <span {...guardandoProp.envoltura}><DropletButton className="w-full" {...guardandoProp.boton} disabled={calc.guardando} onClick={ver}>{calc.guardando ? 'Guardando la propuesta…' : <>Ver en Mis parcelas <ArrowRightIcon /></>}</DropletButton></span>)}
        {guardandoProp.aviso}
        {calc.estado === 'listo' && esInvitado && <DropletButton className="w-full" tone="neutral" onClick={pedirRegistro}>Crear mi cuenta para guardarla</DropletButton>}
        <div className="flex flex-wrap justify-center gap-x-5 gap-y-1">
          <button type="button" onClick={otra} className="rounded-md px-2 py-1.5 font-medium text-muted-foreground text-sm hover:bg-accent hover:text-foreground">Trazar otra</button>
          {calc.estado !== 'listo' && <button type="button" onClick={ver} className="rounded-md px-2 py-1.5 font-medium text-muted-foreground text-sm hover:bg-accent hover:text-foreground">{calc.estado === 'listo' ? 'Verla sin guardar' : 'Verla en Mis parcelas'}</button>}
        </div>
      </div>
    </motion.div>
  )
}
