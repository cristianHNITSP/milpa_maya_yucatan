/**
 * UN SOLO LATIDO para todo lo que se mueve solo en el mapa, y el «ambiente» de cada cuadro (inercia
 * de la cámara y viento) que comparten árboles, cultivos y equipo.
 *
 * ── El latido ────────────────────────────────────────────────────────────────────────────────────
 * Cada capa, al dibujar, pide «necesito N cuadros por segundo» (`pedirLatido`). UN setTimeout por mapa
 * llama `triggerRepaint()` a la frecuencia MAYOR pedida (no la suma: el agua a 12 y el viento a 8 dan
 * 12). El pedido vale UN latido: al sonar se borran todos, se repinta y cada capa vuelve a pedir en su
 * `render` si aún lo necesita. Así, una capa que deja de dibujarse deja de pedir sola, y con nada
 * pidiendo hay CERO cuadros (antes el riego llevaba su propio reloj: `_latido` en riegoCapa3d.js).
 *
 * ── La inercia ───────────────────────────────────────────────────────────────────────────────────
 * Mientras la cámara se mueve, lo alto (copas, matas, aspersores) se queda un poco atrás: se inclina
 * hacia donde va la cámara, como si el mundo arrastrara sus puntas, y al parar vuelve con un resorte
 * (Natural rebota un poco, Industrial es seco). Es UN vector por mapa (`U.uInercia`, estilo3d.js) que
 * el sombreador multiplica por la altura de cada vértice: nada por árbol en la CPU. La velocidad sale
 * del centro de la vista (con el mapa inclinado el arrastre va por jumpTo y `isMoving()` da falso; el
 * centro sí cambia). Tras parar, solo los cuadros del asentamiento (~0.6 s) y se detiene.
 *
 * ── El viento ────────────────────────────────────────────────────────────────────────────────────
 * Bamboleo lento de árboles y cultivos, SOLO de cerca (zoom ≥ ZOOM_VIENTO), con la pestaña visible,
 * sin «reducir movimiento» (del sistema o de Preferencias) y en el tema Natural (Industrial es quieto,
 * mecánico). Quien tenga lo suyo en pantalla pide el latido a VIENTO_CPS (decisión del usuario: ~8).
 */
import { MercatorCoordinate } from 'maplibre-gl'
import { U, resorteActual } from './estilo3d.js'
import { estiloVisual } from './viejo/utils/estiloVisual.js'
import { GAMA } from './gama.js'
import { vaJusto } from './recursos'
import { gobierno } from './gobernador.js'

export const ZOOM_VIENTO = 17.5
// En el teléfono, la mitad (reportado: «el teléfono se calienta»). El bamboleo es lento (un ciclo cada
// 3.4 s, la punta se mueve unos centímetros): a 4 cuadros por segundo se sigue leyendo igual.
export const VIENTO_CPS = GAMA.tactil ? 4 : 8
/** El viento × ritmo del gobernador (gobernador.js): con el equipo ahogado se mece más despacio. */
export const vientoCps = () => VIENTO_CPS * gobierno.ritmo
// La inercia solo de cerca: por debajo de este zoom un árbol mide pocos píxeles y su punta se mueve
// menos de uno; eran cuadros de asentamiento (~0.6 s tras cada gesto) sin nada que ver.
const ZOOM_INERCIA = 16
// Y el asentamiento, a este ritmo y no al de la pantalla (en un iPhone de 120 Hz eran ~70 cuadros
// del mapa entero por gesto). El resorte va en pasos fijos (ver `calcular`): no cambia su forma.
const INERCIA_CPS = GAMA.tactil ? 30 : 60
// Inclinación máxima (tangente) por la inercia: Natural ~4°, Industrial la mitad.
const INERCIA_MAX = { natural: 0.07, industrial: 0.035 }
const VEL_PLENA_PX_S = 1000 // px de pantalla por segundo con los que se llega al tope
const SALTO_PX = 900 // en un cuadro: más es un salto de cámara (jumpTo lejano), no un arrastre
// El viento: un ciclo cada PERIODO_S (con un armónico al doble), amplitud chica (tangente).
const PERIODO_S = 3.4
const VIENTO_AMP = 0.022
// Hacia dónde sopla (x este, z sur): los alisios del este, hacia el oeste-noroeste.
const VIENTO_DIR = [-0.94, -0.33]

const MOV_REDUCIDO = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
export const movimientoReducido = () => Boolean(MOV_REDUCIDO?.matches)
  || (typeof document !== 'undefined' && document.documentElement.classList.contains('sin-movimiento'))

const porMapa = new WeakMap()
function de(map) {
  let e = porMapa.get(map)
  if (!e) {
    e = { pedidos: new Map(), timer: 0, vence: 0, cuadro: null, cx: 0, cy: 0, t: 0, vel: [0, 0], x: 0, z: 0, vx: 0, vz: 0, viento: 0, movido: performance.now() }
    porMapa.set(map, e)
    // Para dormir el viento en gama baja: cuándo fue la última vez que alguien movió o tocó el mapa.
    const despertar = () => { e.movido = performance.now() }
    map.on('move', despertar); map.on('mousedown', despertar); map.on('touchstart', despertar)
  }
  return e
}

// ── Latido ──────────────────────────────────────────────────────────────────────────────────────
export function pedirLatido(map, clave, cps) {
  if (!map) return
  const e = de(map)
  if (!(cps > 0)) {
    e.pedidos.delete(clave)
    if (!e.pedidos.size && e.timer) { clearTimeout(e.timer); e.timer = 0 }
    return
  }
  e.pedidos.set(clave, cps)
  const espera = 1000 / cps
  const vence = performance.now() + espera
  if (e.timer && vence >= e.vence - 1) return // ya hay uno igual o más pronto: manda la frecuencia mayor
  clearTimeout(e.timer)
  e.vence = vence
  e.timer = setTimeout(() => {
    e.timer = 0
    e.pedidos.clear()
    if (!map._removed) map.triggerRepaint()
  }, espera)
}
/** La frecuencia que manda ahora (la mayor pedida), para medir. */
export const cpsLatido = (map) => Math.max(0, ...de(map).pedidos.values())

// ── Ambiente del cuadro ─────────────────────────────────────────────────────────────────────────
// Una sola vez por cuadro y mapa (la hora del cuadro de la línea de tiempo del documento es la misma
// para todas las capas que se dibujan en él).
const horaDelCuadro = () => document.timeline?.currentTime ?? performance.now()

/** ¿Corre el viento en este mapa ahora? (zoom, pestaña, movimiento reducido, tema). */
export function hayViento(map) {
  return map.getZoom() >= ZOOM_VIENTO && !document.hidden && !movimientoReducido() && estiloVisual() !== 'endfield'
}

// En gama baja (teléfonos viejos) el viento se DUERME al pasar este rato con el mapa quieto: 0 cuadros en reposo
// (antes pedía 4-8 por segundo mientras hubiera árboles o cultivos a la vista, para siempre). La pose queda
// congelada, sin saltos; al mover o tocar el mapa despierta. En equipos buenos no cambia nada.
const VIENTO_DUERME_MS = 4000
/** ¿Hay que pedir cuadros para el viento ahora? (`hayViento` + el sueño de la gama baja). */
export function vientoDespierto(map) {
  return hayViento(map) && (!vaJusto() || performance.now() - de(map).movido < VIENTO_DUERME_MS)
}

/**
 * Pone en los uniformes compartidos la inercia y el viento de ESTE mapa para el cuadro en curso.
 * Cada capa lo llama antes de dibujar (dos mapas vivos —el grande y el del asistente— comparten los
 * uniformes, así que cada uno escribe los suyos antes de pintar).
 */
export function ambienteDelCuadro(map) {
  const e = de(map)
  const hora = horaDelCuadro()
  if (e.cuadro !== hora) {
    e.cuadro = hora
    calcular(map, e)
  }
  U.uInercia.value.set(e.x, e.z)
  const v = U.uViento.value
  v.x = e.viento > 0 ? ((performance.now() / 1000) / PERIODO_S) % 1 : 0
  v.y = e.viento
  v.z = VIENTO_DIR[0]; v.w = VIENTO_DIR[1]
}

function calcular(map, e) {
  const ahora = performance.now()
  const c = map.getCenter()
  const mc = MercatorCoordinate.fromLngLat(c, 0)
  const mundo = 512 * 2 ** map.getZoom() // px de pantalla por unidad Mercator
  const dt = (ahora - e.t) / 1000
  const seco = estiloVisual() === 'endfield'
  const tope = movimientoReducido() || map.getZoom() < ZOOM_INERCIA ? 0 : INERCIA_MAX[seco ? 'industrial' : 'natural']
  let objetivo = [0, 0]
  if (e.t && dt > 0 && dt < 0.12) {
    const dx = (mc.x - e.cx) * mundo, dy = (mc.y - e.cy) * mundo
    if (Math.hypot(dx, dy) < SALTO_PX) {
      // Velocidad suavizada: los eventos del puntero llegan a saltos.
      e.vel[0] += (dx / dt - e.vel[0]) * 0.35
      e.vel[1] += (dy / dt - e.vel[1]) * 0.35
    } else e.vel = [0, 0]
    const rapidez = Math.hypot(e.vel[0], e.vel[1])
    if (rapidez > 30) {
      const k = (Math.min(1, rapidez / VEL_PLENA_PX_S) * tope) / rapidez
      objetivo = [e.vel[0] * k, e.vel[1] * k]
    }
  } else e.vel = [0, 0]
  e.cx = mc.x; e.cy = mc.y; e.t = ahora
  // El resorte, en pasos de 1/120 s (estable con ω ~14 aunque el cuadro tarde).
  const { omega: w, zeta: z } = resorteActual()
  let resta = Math.min(0.1, Math.max(0, dt) || 0)
  while (resta > 1e-4) {
    const h = Math.min(resta, 1 / 120)
    e.vx += (w * w * (objetivo[0] - e.x) - 2 * z * w * e.vx) * h
    e.vz += (w * w * (objetivo[1] - e.z) - 2 * z * w * e.vz) * h
    e.x += e.vx * h; e.z += e.vz * h
    resta -= h
  }
  if (objetivo[0] === 0 && objetivo[1] === 0 && Math.abs(e.x) + Math.abs(e.z) < 3e-4 && Math.abs(e.vx) + Math.abs(e.vz) < 4e-3) {
    e.x = e.z = e.vx = e.vz = 0 // asentado: ni un cuadro más
  } else {
    pedirLatido(map, 'inercia', INERCIA_CPS) // moviéndose ya se pinta; quieto, son los cuadros del asentamiento
  }
  e.viento = hayViento(map) ? VIENTO_AMP : 0
}

/** ¿Hay inercia en curso? (para las pruebas). */
export const inerciaDe = (map) => { const e = de(map); return [e.x, e.z] }

// Solo en desarrollo: para medir desde el arnés (como window.__mapa en MapaVivo.jsx).
if (import.meta.env?.DEV && typeof window !== 'undefined') window.__latido = { inerciaDe, cpsLatido }
