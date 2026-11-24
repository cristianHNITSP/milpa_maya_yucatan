import { metrosPorGradoLat, metrosPorGradoLng } from './mecates'

/**
 * Una cuadrícula A ESCALA sobre el terreno: líneas cada paso «redondo» de metros que se elige solo
 * por el zoom (½ m … 5 km; 20 m = un mecate), alineadas a una malla global, con una línea más
 * marcada cada 5 cuadros. Va en el suelo, debajo de los árboles.
 *
 * REDONDA y que se DESVANECE en la orilla: cada línea es una cuerda de un círculo y se pinta con un
 * degradado a lo largo (line-gradient) que se apaga hacia sus puntas, así que la malla acaba en un
 * borde suave y redondo en vez de cortarse en seco (pedido). FIJA en el terreno: solo se recalcula
 * cuando el centro de la vista se sale de la parte central del círculo o cambia el paso.
 *
 *   const malla = crearMalla(map, { debajo, alCambiar: (pasoM) => … })
 *   malla.mostrar(si)   malla.color(css, claro)   malla.quitar()
 */
const PASOS = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000]
const RADIO_EN_PASOS = 34 // radio del círculo, en cuadros
const VACIO = { type: 'FeatureCollection', features: [] }

// rgb(r, g, b) → rgba(r, g, b, a)
const conAlfa = (rgb, a) => { const [r = 255, g = 255, b = 255] = (rgb.match(/[\d.]+/g) ?? []).map(Number); return `rgba(${r}, ${g}, ${b}, ${a})` }
const degradado = (rgb, a) => ['interpolate', ['linear'], ['line-progress'], 0, conAlfa(rgb, 0), 0.22, conAlfa(rgb, a), 0.78, conAlfa(rgb, a), 1, conAlfa(rgb, 0)]

export function crearMalla(map, { debajo, alCambiar, color = 'rgb(255,255,255)' } = {}) {
  let visible = true, cuadro = 0, pasoActual = null, zona = null
  let tinta = color, claro = false
  let hueco = null // anillo [[lng, lat], …]: dentro de él NO hay cuadrícula (la parcela ya tiene sus mecates)
  map.addSource('np-malla', { type: 'geojson', data: VACIO, lineMetrics: true })
  const antes = debajo && map.getLayer(debajo) ? debajo : undefined
  // Dos capas (menor y mayor): line-gradient no puede depender de cada línea.
  map.addLayer({ id: 'np-malla', type: 'line', source: 'np-malla', filter: ['!', ['get', 'mayor']], layout: { 'line-cap': 'round' }, paint: { 'line-width': 0.8 } }, antes)
  map.addLayer({ id: 'np-malla-mayor', type: 'line', source: 'np-malla', filter: ['get', 'mayor'], layout: { 'line-cap': 'round' }, paint: { 'line-width': 1.4 } }, antes)
  const pintar = () => {
    if (!map.style || !map.getLayer('np-malla')) return // sin estilo: el mapa ya se destruyó
    map.setPaintProperty('np-malla', 'line-gradient', degradado(tinta, claro ? 0.45 : 0.28))
    map.setPaintProperty('np-malla-mayor', 'line-gradient', degradado(tinta, claro ? 0.8 : 0.58))
    map.setPaintProperty('np-malla', 'line-width', claro ? 1 : 0.8)
    map.setPaintProperty('np-malla-mayor', 'line-width', claro ? 1.8 : 1.4)
  }
  pintar()

  const pasoDeVista = () => {
    const c = map.getCenter(), my = metrosPorGradoLat(c.lat), mx = metrosPorGradoLng(c.lat)
    const { clientWidth: W, clientHeight: H } = map.getContainer()
    const a = map.unproject([W / 2 - 50, H / 2]), b = map.unproject([W / 2 + 50, H / 2])
    const mpp = Math.hypot((b.lng - a.lng) * mx, (b.lat - a.lat) * my) / 100
    if (!(mpp > 0)) return null
    return PASOS.reduce((mejor, p) => (Math.abs(Math.log(p / (mpp * 90))) < Math.abs(Math.log(mejor / (mpp * 90))) ? p : mejor), PASOS[0])
  }
  const calcular = () => {
    cuadro = 0
    if (!visible || !map.getSource('np-malla')) return
    const paso = pasoDeVista()
    if (!paso) return
    const c = map.getCenter(), my = metrosPorGradoLat(c.lat), mx = metrosPorGradoLng(c.lat)
    if (paso !== pasoActual) { pasoActual = paso; alCambiar?.(paso) }
    // ¿El centro sigue en la parte central del círculo, con el mismo paso? No se toca nada.
    if (zona && zona.paso === paso && Math.hypot((c.lng - zona.lng) * mx, (c.lat - zona.lat) * my) < zona.radio * 0.3) return
    const radio = paso * RADIO_EN_PASOS
    zona = { paso, lng: c.lng, lat: c.lat, radio }
    // El centro en metros, alineado a la malla global: las líneas no se mueven al panear.
    const X = (c.lng + 180) * mx, Y = (c.lat + 90) * my
    const features = []
    // Cada línea, sin el tramo que cae DENTRO del hueco: cada pedazo se desvanece en sus puntas, así
    // que la cuadrícula se apaga suave en la orilla de la parcela.
    const poner = (mayor, a, b, vertical) => {
      for (const [p, q] of fueraDelHueco(a, b, vertical)) features.push({ type: 'Feature', properties: { mayor }, geometry: { type: 'LineString', coordinates: [p, q] } })
    }
    for (let i = Math.ceil((X - radio) / paso); i * paso <= X + radio; i++) {
      const dx = i * paso - X, h = Math.sqrt(Math.max(0, radio * radio - dx * dx))
      if (h < paso) continue
      const lng = (i * paso) / mx - 180
      poner(i % 5 === 0, [lng, c.lat - h / my], [lng, c.lat + h / my], true)
    }
    for (let j = Math.ceil((Y - radio) / paso); j * paso <= Y + radio; j++) {
      const dy = j * paso - Y, h = Math.sqrt(Math.max(0, radio * radio - dy * dy))
      if (h < paso) continue
      const lat = (j * paso) / my - 90
      poner(j % 5 === 0, [c.lng - h / mx, lat], [c.lng + h / mx, lat], false)
    }
    map.getSource('np-malla').setData({ type: 'FeatureCollection', features })
  }
  // El segmento a→b (vertical u horizontal) menos lo que cae dentro del hueco: cruces con sus
  // orillas, ordenados; por regla par-impar, los tramos alternos están dentro.
  const fueraDelHueco = (a, b, vertical) => {
    if (!hueco) return [[a, b]]
    const k = vertical ? 0 : 1, o = 1 - k // k: coordenada fija de la línea; o: la que avanza
    const fija = a[k], cortes = []
    for (let i = 0, j = hueco.length - 1; i < hueco.length; j = i++) {
      const p = hueco[i], q = hueco[j]
      if ((p[k] > fija) === (q[k] > fija)) continue
      const t = (fija - p[k]) / (q[k] - p[k]), v = p[o] + t * (q[o] - p[o])
      if (v > Math.min(a[o], b[o]) && v < Math.max(a[o], b[o])) cortes.push(v)
    }
    if (!cortes.length) return [[a, b]]
    cortes.sort((x, y) => x - y)
    const desde = Math.min(a[o], b[o]), hasta = Math.max(a[o], b[o])
    // Antes del primer corte el segmento está fuera (empieza fuera del círculo de la parcela… o
    // dentro, si el hueco cruza el borde del círculo: se decide por paridad de cortes antes).
    const pt = (v) => (vertical ? [fija, v] : [v, fija])
    const tramos = []
    let prev = desde, dentro = false
    for (const v of cortes) { if (!dentro) tramos.push([pt(prev), pt(v)]); dentro = !dentro; prev = v }
    if (!dentro) tramos.push([pt(prev), pt(hasta)])
    return tramos
  }
  const pedir = () => { if (!cuadro) cuadro = requestAnimationFrame(calcular) }
  map.on('move', pedir)
  pedir()
  return {
    mostrar(si) {
      visible = si
      if (map.style) for (const id of ['np-malla', 'np-malla-mayor']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', si ? 'visible' : 'none')
      if (si) { zona = null; pedir() }
    },
    // `claro`: base clara (Calles, Relieve): líneas oscuras y más marcadas para que se lean entre los árboles.
    color(css, esClaro = false) { tinta = css; claro = esClaro; pintar() },
    /** Sin cuadrícula dentro de este anillo (null: en ningún lado). */
    huecos(anillo) { hueco = anillo?.length >= 3 ? anillo : null; zona = null; pedir() },
    quitar() {
      cancelAnimationFrame(cuadro)
      map.off('move', pedir)
      if (map._removed || !map.style) return // el mapa ya se fue con sus capas
      for (const id of ['np-malla-mayor', 'np-malla']) if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource('np-malla')) map.removeSource('np-malla')
    },
  }
}

/** «0.5 m», «20 m», «1.5 km»: con décimas cuando las tiene. */
export const textoPaso = (m) => (m >= 1000 ? `${(m / 1000).toLocaleString('es-MX', { maximumFractionDigits: 1 })} km` : `${m.toLocaleString('es-MX', { maximumFractionDigits: 1 })} m`)
