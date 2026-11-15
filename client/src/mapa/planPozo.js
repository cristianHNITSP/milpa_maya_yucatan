// El pozo y su equipo, como en el asistente viejo (frontend/src/utils/planTuberia.js y
// components/CuadriculaPozo.jsx): la orilla por donde entra la tubería, el pozo «a tantos metros»
// y la vista previa de la instalación. Mismas medidas que el motor (calculos/trazado.py,
// `sprites_equipo`), para que lo que se ve antes de calcular no contradiga lo que sale después.
import { pointInRing, recortePoligono } from './geo'
import { areaPoligonoM2, metrosPorGradoLat, metrosPorGradoLng } from './mecates'

/** Los rumbos para poner el pozo por distancia (grados desde el norte, horario). */
export const RUMBOS_POZO = [
  { clave: 'N', nombre: 'Norte', grados: 0 }, { clave: 'NE', nombre: 'Noreste', grados: 45 },
  { clave: 'E', nombre: 'Este', grados: 90 }, { clave: 'SE', nombre: 'Sureste', grados: 135 },
  { clave: 'S', nombre: 'Sur', grados: 180 }, { clave: 'SO', nombre: 'Suroeste', grados: 225 },
  { clave: 'O', nombre: 'Oeste', grados: 270 }, { clave: 'NO', nombre: 'Noroeste', grados: 315 },
]

/** El punto de la orilla más cercano al pozo (por donde entra la tubería), en metros y en lng/lat. */
export function bordeMasCercano(vertices, [lng, lat]) {
  if (!Array.isArray(vertices) || vertices.length < 3) return null
  const mLat = metrosPorGradoLat(lat), mLng = metrosPorGradoLng(lat)
  const aMetros = ([x, y]) => [(x - lng) * mLng, (y - lat) * mLat]
  let mejor = null
  for (let i = 0; i < vertices.length; i++) {
    const a = aMetros(vertices[i]), b = aMetros(vertices[(i + 1) % vertices.length])
    const ex = b[0] - a[0], ey = b[1] - a[1], l2 = ex * ex + ey * ey
    if (!l2) continue
    const t = Math.max(0, Math.min(1, -(a[0] * ex + a[1] * ey) / l2))
    const px = a[0] + ex * t, py = a[1] + ey * t, d2 = px * px + py * py
    if (!mejor || d2 < mejor.d2) mejor = { d2, px, py }
  }
  if (!mejor) return null
  return { ...mejor, distanciaM: Math.sqrt(mejor.d2), lngLat: [lng + mejor.px / mLng, lat + mejor.py / mLat] }
}

/**
 * El pozo «a `metros` de la orilla, hacia `rumbo`» (pedido en el asistente viejo). Sin rumbo, el
 * lado más cercano a lo sembrado (`objetivo`): el tendido más corto.
 * @returns {{ punto: [number, number], rumbo: string } | null}
 */
export function pozoADistancia(vertices, metros, rumbo = null, objetivo = null) {
  if (!Array.isArray(vertices) || vertices.length < 3 || !(metros > 0)) return null
  const c = [vertices.reduce((s, v) => s + v[0], 0) / vertices.length, vertices.reduce((s, v) => s + v[1], 0) / vertices.length]
  const mLat = metrosPorGradoLat(c[1]), mLng = metrosPorGradoLng(c[1])
  const enRumbo = (grados) => {
    const ux = Math.sin((grados * Math.PI) / 180), uy = Math.cos((grados * Math.PI) / 180)
    const en = (t) => [c[0] + (ux * t) / mLng, c[1] + (uy * t) / mLat]
    const lejos = (t) => { const p = en(t); return pointInRing(p[0], p[1], vertices) ? 0 : (bordeMasCercano(vertices, p)?.distanciaM ?? 0) }
    let hi = Math.max(...vertices.map(([x, y]) => (x - c[0]) * mLng * ux + (y - c[1]) * mLat * uy)) + metros, lo = 0
    for (let i = 0; i < 40; i++) { const t = (lo + hi) / 2; if (lejos(t) < metros) lo = t; else hi = t }
    return en(hi)
  }
  if (rumbo) { const r = RUMBOS_POZO.find((x) => x.clave === rumbo); return r ? { punto: enRumbo(r.grados), rumbo: r.clave } : null }
  const meta = objetivo ?? c
  let mejor = null
  for (const r of RUMBOS_POZO) {
    const p = enRumbo(r.grados), d = Math.hypot((p[0] - meta[0]) * mLng, (p[1] - meta[1]) * mLat)
    if (!mejor || d < mejor.d) mejor = { d, punto: p, rumbo: r.clave }
  }
  return { punto: mejor.punto, rumbo: mejor.rumbo }
}

// ── La vista previa del equipo (en metros, base local: adelante del pozo y a un costado) ──
export const DISTANCIA_ARREGLO_M = 20
const ARREGLO_ANCHO_M = 6, ARREGLO_FONDO_M = 4
const CONTROLADOR_ADELANTE_M = 8, CONTROLADOR_LADO_M = 6, CONTROLADOR_M = 1.6
const MARGEN_RECINTO_M = 3

/**
 * Hacia dónde sale el equipo desde el pozo (vector unitario en metros, x al este, y al norte). Con
 * rumbo elegido, ese (0 = norte, horario, como el backend); si no, perpendicular a la orilla más
 * cercana y hacia FUERA (lo mismo que `_direccion_hacia_fuera` del motor).
 */
export function direccionEquipo(vertices, pozo, orientacionGrados = null) {
  if (orientacionGrados != null) { const r = (orientacionGrados * Math.PI) / 180; return [Math.sin(r), Math.cos(r)] }
  const cerca = bordeMasCercano(vertices, pozo)
  if (!cerca) return [0, 1]
  const n = Math.hypot(cerca.px, cerca.py)
  if (n < 0.01) return [0, 1]
  // Dentro de la parcela, hacia la orilla más cercana; fuera, alejándose de ella.
  const dentro = pointInRing(pozo[0], pozo[1], vertices)
  return dentro ? [cerca.px / n, cerca.py / n] : [-cerca.px / n, -cerca.py / n]
}

/** El equipo como GeoJSON: recinto, paneles, controlador y la línea bomba → paneles. */
export function equipoGeo(vertices, pozo, orientacionGrados = null) {
  if (!pozo || !Array.isArray(vertices) || vertices.length < 3) return null
  const [ux, uy] = direccionEquipo(vertices, pozo, orientacionGrados)
  const [lng, lat] = pozo, mLat = metrosPorGradoLat(lat), mLng = metrosPorGradoLng(lat)
  const vx = -uy, vy = ux
  const en = (a, l) => [lng + (ux * a + vx * l) / mLng, lat + (uy * a + vy * l) / mLat]
  const caja = (a0, a1, l0, l1) => { const r = [en(a0, l0), en(a1, l0), en(a1, l1), en(a0, l1)]; return [...r, r[0]] }
  const plazas = [[0, 0], [CONTROLADOR_ADELANTE_M, CONTROLADOR_LADO_M], [DISTANCIA_ARREGLO_M - ARREGLO_FONDO_M / 2, -ARREGLO_ANCHO_M / 2], [DISTANCIA_ARREGLO_M + ARREGLO_FONDO_M / 2, ARREGLO_ANCHO_M / 2]]
  const aMin = Math.min(...plazas.map(([a]) => a)) - MARGEN_RECINTO_M, aMax = Math.max(...plazas.map(([a]) => a)) + MARGEN_RECINTO_M
  const lMin = Math.min(...plazas.map(([, l]) => l)) - MARGEN_RECINTO_M, lMax = Math.max(...plazas.map(([, l]) => l)) + MARGEN_RECINTO_M
  const f = (pieza, geometry) => ({ type: 'Feature', properties: { pieza }, geometry })
  return {
    centroPaneles: en(DISTANCIA_ARREGLO_M, 0),
    // El claro de árboles que pide el equipo: el círculo que envuelve su recinto (los árboles 3D se
    // apartan ahí, como sobre la parcela; arbolesCapa3d.aplastarDentroDe solo sabe de círculos).
    claro: { centro: en((aMin + aMax) / 2, (lMin + lMax) / 2), radioM: Math.ceil(Math.hypot(aMax - aMin, lMax - lMin) / 2) },
    rumbo: Math.round(((Math.atan2(ux, uy) * 180) / Math.PI + 360) % 360),
    recinto: { fondo: Math.round(aMax - aMin), ancho: Math.round(lMax - lMin) },
    geo: { type: 'FeatureCollection', features: [
      f('recinto', { type: 'Polygon', coordinates: [caja(aMin, aMax, lMin, lMax)] }),
      f('linea', { type: 'LineString', coordinates: [en(0, 0), en(DISTANCIA_ARREGLO_M - ARREGLO_FONDO_M / 2, 0)] }),
      f('paneles', { type: 'Polygon', coordinates: [caja(DISTANCIA_ARREGLO_M - ARREGLO_FONDO_M / 2, DISTANCIA_ARREGLO_M + ARREGLO_FONDO_M / 2, -ARREGLO_ANCHO_M / 2, ARREGLO_ANCHO_M / 2)] }),
      f('controlador', { type: 'Polygon', coordinates: [caja(CONTROLADOR_ADELANTE_M - CONTROLADOR_M / 2, CONTROLADOR_ADELANTE_M + CONTROLADOR_M / 2, CONTROLADOR_LADO_M - CONTROLADOR_M / 2, CONTROLADOR_LADO_M + CONTROLADOR_M / 2)] }),
    ] },
  }
}

/**
 * Reacomodo automático: los rumbos a probar para el equipo SIN mover el pozo (el pozo es real), del
 * más parecido a `rumboActual` al más lejano. Primero los 8 de siempre y, si ninguno sirve, cada 5°
 * alrededor del pozo. Fuera los ya `probados` y los que pisan algún `estorbo` conocido (anillos
 * [[lng, lat]…] sin cerrar: tus otras parcelas y lo que el servidor ya dijo que estorba). Lo que
 * queda es una propuesta: el servidor (`/parcelas/validar-equipo`) confirma antes de darla por buena.
 */
export function rumbosLibres(vertices, pozo, rumboActual, estorbos = [], probados = new Set()) {
  const dif = (g) => { const d = (((g - rumboActual) % 360) + 360) % 360; return Math.min(d, 360 - d) }
  const porCercania = (gs) => gs.filter((g) => !probados.has(g) && dif(g) > 0.5).sort((a, b) => dif(a) - dif(b))
  const finos = Array.from({ length: 72 }, (_, i) => i * 5).filter((g) => g % 45)
  return [...porCercania(RUMBOS_POZO.map((r) => r.grados)), ...porCercania(finos)].filter((g) => {
    const recinto = equipoGeo(vertices, pozo, g).geo.features[0].geometry.coordinates[0].slice(0, -1)
    return !estorbos.some((e) => e.length >= 3 && areaPoligonoM2(recortePoligono(e, recinto)) > 1)
  })
}
