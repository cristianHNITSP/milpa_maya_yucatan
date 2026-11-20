import { GAMA } from './gama'

/** Las capas de datos del estado (backend gis/raster.py), con sus rampas de la app. */
export const DIMENSIONES = [
  { id: 'et0', label: 'Evapotranspiración (ET0)', corto: 'ET0', unidad: 'mm/mes', mes: true, d: 0, stops: ['#fde9c8', '#f8c67c', '#f0993c', '#d9701c', '#a84e0a'] },
  { id: 'precipitacion', label: 'Lluvia', corto: 'Lluvia', unidad: 'mm/mes', prop: 'precipitacion_mm', mes: true, d: 0, stops: ['#cde2fb', '#86b6ef', '#3987e5', '#1c5cab', '#0d366b'] },
  { id: 'irradiacion', label: 'Sol (horas pico)', corto: 'Sol', unidad: 'HSP/día', prop: 'irradiacion_hsp', mes: true, d: 2, stops: ['#fdf1c8', '#f9dd85', '#f0bb3f', '#d99a1f', '#a86e0a'] },
  { id: 'evaporacion', label: 'Evaporación', corto: 'Evaporación', unidad: 'mm/mes', prop: 'evaporacion_mm', mes: true, d: 0, stops: ['#fde4d8', '#f8b48f', '#ef7f4f', '#d9531f', '#a83610'] },
  { id: 'aptitud', label: 'Aptitud agrícola', corto: 'Aptitud', unidad: 'de 100', prop: 'aptitud', mes: true, d: 0, stops: ['#e2f3d0', '#b3e08a', '#7ac13f', '#4f9a1f', '#2e6b0a'] },
  { id: 'nivel_freatico', label: 'Nivel del agua', corto: 'Agua', unidad: 'm de profundidad', prop: 'nivel_freatico_m', mes: false, d: 1, stops: ['#d3f3f0', '#8fe0da', '#3fc2b8', '#1f958c', '#0a6660'] },
  { id: 'arcilla', label: 'Arcilla del suelo', corto: 'Arcilla', unidad: '%', prop: 'arcilla_pct', mes: false, d: 0, stops: ['#f3e3d3', '#e0b894', '#c98b5c', '#a1603a', '#6b3a1e'] },
  { id: 'arena', label: 'Arena del suelo', corto: 'Arena', unidad: '%', prop: 'arena_pct', mes: false, d: 0, stops: ['#f7f0dc', '#ecdcae', '#dcc37d', '#c2a24f', '#8f7330'] },
  // pH: ácido (rojizo) → neutro (claro) → alcalino (azul); los suelos calizos de Yucatán tiran a alcalinos.
  { id: 'ph', label: 'Acidez del suelo (pH)', corto: 'pH', unidad: 'pH', prop: 'ph', mes: false, d: 1, stops: ['#c8553d', '#e8a87c', '#f3efe4', '#8fb7d6', '#2f6f9f'] },
  { id: 'pendiente', label: 'Pendiente', corto: 'Pendiente', unidad: '%', prop: 'pendiente_pct', mes: false, d: 1, stops: ['#efeee9', '#d3cfc2', '#aaa391', '#7b735f', '#4a4333'] },
].map((x) => ({ prop: `${x.id}_mm`, ...x }))

let trabajador = null, turno = 0
const pendientes = new Map()
const memoria = new Map() // id -> promesa del resultado (una por visita)

function hilo() {
  if (trabajador) return trabajador
  trabajador = new Worker(new URL('./clima.worker.js', import.meta.url), { type: 'module' })
  trabajador.onmessage = ({ data }) => { const p = pendientes.get(data.id); pendientes.delete(data.id); if (!p) return; if (data.error) p.no(new Error(data.error)); else p.si(data) }
  trabajador.onerror = (e) => { for (const p of pendientes.values()) p.no(new Error(e.message || 'El pintor del clima falló')); pendientes.clear(); trabajador = null }
  return trabajador
}

export const NOMBRES_MES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
/** El mes de la vista (1-12) o, si la persona no eligió, el de hoy. */
export const mesDe = (v) => v?.mes ?? new Date().getMonth() + 1

/** La capa lista para el mapa: { bitmap, coordenadas, min, max, grid, mascara }. Se pinta una sola vez por visita y mes. */
export function capaClima(id, mes = mesDe()) {
  const clave = `${id}:${mes}`
  if (memoria.has(clave)) return memoria.get(clave)
  const dim = DIMENSIONES.find((x) => x.id === id) ?? DIMENSIONES[0]
  const url = `/api/gis/raster/${dim.id}${dim.mes ? `?mes=${mes}` : ''}`
  const promesa = new Promise((si, no) => {
    const n = ++turno
    pendientes.set(n, { si, no })
    hilo().postMessage({ id: n, url, propKey: dim.prop, stops: dim.stops, ancho: GAMA.clima })
  })
  memoria.set(clave, promesa)
  if (memoria.size > 8) memoria.delete(memoria.keys().next().value) // solo los últimos meses vistos (cada uno guarda su bitmap)
  promesa.catch(() => memoria.delete(clave)) // un fallo no se queda guardado: se reintenta
  return promesa
}

/** El valor en un punto, con la MISMA interpolación con que se pintó; null fuera de Yucatán. Sin red. */
export function valorEn(capa, lon, lat) {
  if (!capa) return null
  const m = capa.mascara
  const mx = Math.floor(((lon - m.lonMin) / (m.lonMax - m.lonMin)) * m.ancho)
  const my = Math.floor(((m.yN - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) / (m.yN - m.yS)) * m.alto)
  if (mx < 0 || my < 0 || mx >= m.ancho || my >= m.alto || !m.datos[my * m.ancho + mx]) return null
  const { ancho, alto, valores, lonMin, latMin, res } = capa.grid
  const fx = (lon - lonMin) / res - 0.5, fy = (lat - latMin) / res - 0.5
  const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0
  const en = (x, y) => valores[Math.min(alto - 1, Math.max(0, y)) * ancho + Math.min(ancho - 1, Math.max(0, x))]
  const v = en(x0, y0) * (1 - tx) * (1 - ty) + en(x0 + 1, y0) * tx * (1 - ty) + en(x0, y0 + 1) * (1 - tx) * ty + en(x0 + 1, y0 + 1) * tx * ty
  return Number.isNaN(v) ? null : v
}

/** El color de la rampa en t (0–1), para el punto de la tarjeta. */
export function colorEn(stops, t) {
  const cs = stops.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)))
  const x = Math.max(0, Math.min(1, t)) * (cs.length - 1), i = Math.min(cs.length - 2, Math.floor(x)), f = x - i
  return `rgb(${cs[i].map((v, k) => Math.round(v + (cs[i + 1][k] - v) * f)).join(', ')})`
}
