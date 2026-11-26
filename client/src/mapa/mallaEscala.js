import { PARADAS, conAlfa, estiloMalla, lineasDeMalla, pasoDeVista, zonaVigente, PX_MUESTRA } from './mallaGeometria'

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
const VACIO = { type: 'FeatureCollection', features: [] }

const degradado = (rgb, a) => ['interpolate', ['linear'], ['line-progress'], ...PARADAS.flatMap(([t, f]) => [t, conAlfa(rgb, a * f)])]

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
    const e = estiloMalla(claro)
    map.setPaintProperty('np-malla', 'line-gradient', degradado(tinta, e.alfaMenor))
    map.setPaintProperty('np-malla-mayor', 'line-gradient', degradado(tinta, e.alfaMayor))
    map.setPaintProperty('np-malla', 'line-width', e.anchoMenor)
    map.setPaintProperty('np-malla-mayor', 'line-width', e.anchoMayor)
  }
  pintar()

  const pasoDeEstaVista = () => {
    const c = map.getCenter()
    const { clientWidth: W, clientHeight: H } = map.getContainer()
    return pasoDeVista(c, map.unproject([W / 2 - PX_MUESTRA / 2, H / 2]), map.unproject([W / 2 + PX_MUESTRA / 2, H / 2]))
  }
  const calcular = () => {
    cuadro = 0
    if (!visible || !map.getSource('np-malla')) return
    const paso = pasoDeEstaVista()
    if (!paso) return
    const c = map.getCenter()
    if (paso !== pasoActual) { pasoActual = paso; alCambiar?.(paso) }
    if (zonaVigente(zona, paso, c)) return // el centro sigue en la parte central del círculo, con el mismo paso: no se toca nada
    zona = { paso, lng: c.lng, lat: c.lat }
    // Cada tramo (sin lo que cae DENTRO del hueco) se desvanece en sus puntas: la cuadrícula se apaga suave en la orilla de la parcela.
    const features = lineasDeMalla({ lng: c.lng, lat: c.lat, paso, hueco }).map(({ mayor, a, b }) => ({ type: 'Feature', properties: { mayor }, geometry: { type: 'LineString', coordinates: [a, b] } }))
    map.getSource('np-malla').setData({ type: 'FeatureCollection', features })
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
