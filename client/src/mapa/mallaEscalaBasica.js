import L from 'leaflet'
import { PARADAS, PX_MUESTRA, conAlfa, estiloMalla, lineasDeMalla, pasoDeVista, zonaVigente } from './mallaGeometria'

/**
 * La cuadrícula a escala del modo básico (Leaflet, sin WebGL): lo mismo que mallaEscala.js (MapLibre), con las
 * mismas cuentas (mallaGeometria.js: paso según el zoom, círculo de 34 cuadros, mayor cada 5, hueco de la
 * parcela, color según la base) y la misma interfaz:
 *
 *   const malla = crearMallaBasica(map, { alCambiar: (pasoM) => … })
 *   malla.mostrar(si)   malla.color(css, claro)   malla.huecos(anillo)   malla.quitar()
 *
 * Costo: UN renderizador SVG de Leaflet (con su pane, que ya sabe moverse con el mapa y escalarse en el zoom)
 * con unas decenas de <line>, cada una con su degradado, y solo se reconstruye cuando el mapa TERMINA de moverse
 * o de hacer zoom ('update' del renderizador). En reposo y mientras se arrastra no hace nada: el SVG ya dibujado
 * viaja con el mapa. Es vectorial: no hay lienzo de megapíxeles que subir ni redibujar por software (el lienzo
 * de la versión anterior medía 3200x2880 px y cada commit de capas costaba ~100 ms sin GPU).
 * ponytail: el SVG cubre la vista y 30 % más por lado; arrastrando más allá, el borde queda sin líneas hasta
 * soltar. Subir `padding` (cuesta nodos, no memoria de imagen) o reconstruir en 'move' si hiciera falta.
 */
const NS = 'http://www.w3.org/2000/svg'
const svg = (tag, atributos) => { const el = document.createElementNS(NS, tag); for (const k in atributos) el.setAttribute(k, atributos[k]); return el }
let serie = 0 // ids de degradado únicos entre cuadrículas
export function crearMallaBasica(map, { alCambiar, color = 'rgb(255,255,255)' } = {}) {
  if (!map.getPane('malla')) map.createPane('malla').style.zIndex = 405 // sobre la base (200), bajo las parcelas (410)
  const r = new L.SVG({ pane: 'malla', padding: 0.3 })
  const id = `malla-${++serie}`
  let visible = true, pasoActual = null, zona = null, lineas = []
  let tinta = color, claro = false
  let hueco = null // anillo [[lng, lat], …]: dentro de él NO hay cuadrícula (la parcela ya tiene sus mecates)

  const calcular = () => {
    if (!visible) return
    const c = map.getCenter(), { x: W, y: H } = map.getSize()
    const paso = pasoDeVista(c, map.containerPointToLatLng([W / 2 - PX_MUESTRA / 2, H / 2]), map.containerPointToLatLng([W / 2 + PX_MUESTRA / 2, H / 2]))
    if (!paso) return
    if (paso !== pasoActual) { pasoActual = paso; alCambiar?.(paso) }
    if (zonaVigente(zona, paso, c)) return
    zona = { paso, lng: c.lng, lat: c.lat }
    lineas = lineasDeMalla({ lng: c.lng, lat: c.lat, paso, hueco })
  }

  // Las <line> van en el grupo del renderizador (r._rootGroup, que Leaflet ya mueve y escala con el mapa); sus
  // degradados, en un <defs> propio del contenedor. Los ids llevan el de esta cuadrícula: son del documento entero.
  let defs = null
  const pintar = () => {
    const B = r._bounds, grupo = r._rootGroup
    if (!B || !grupo) return
    if (!defs) { defs = document.createElementNS(NS, 'defs'); r._container.insertBefore(defs, grupo) }
    grupo.replaceChildren(); defs.replaceChildren()
    if (!visible) return
    const e = estiloMalla(claro)
    const lineasSvg = document.createDocumentFragment(), degradados = document.createDocumentFragment()
    let n = 0
    for (const l of lineas) {
      const p = map.latLngToLayerPoint([l.a[1], l.a[0]]), q = map.latLngToLayerPoint([l.b[1], l.b[0]])
      // Solo lo que cae en el SVG (las líneas del círculo llegan a miles de píxeles).
      if (Math.max(p.x, q.x) < B.min.x || Math.min(p.x, q.x) > B.max.x || Math.max(p.y, q.y) < B.min.y || Math.min(p.y, q.y) > B.max.y) continue
      const [x1, y1, x2, y2] = [p.x, p.y, q.x, q.y].map((v) => +v.toFixed(1))
      const gid = `${id}-${n++}`
      const alfa = l.mayor ? e.alfaMayor : e.alfaMenor
      // Se apaga hacia las puntas, como el line-gradient del mapa completo. userSpaceOnUse: una línea recta
      // horizontal o vertical tiene caja de altura o ancho 0 y con objectBoundingBox no se pintaría.
      const g = svg('linearGradient', { id: gid, gradientUnits: 'userSpaceOnUse', x1, y1, x2, y2 })
      for (const [t, f] of PARADAS) g.append(svg('stop', { offset: t, 'stop-color': conAlfa(tinta, alfa * f) }))
      degradados.append(g)
      lineasSvg.append(svg('line', { x1, y1, x2, y2, stroke: `url(#${gid})`, 'stroke-width': l.mayor ? e.anchoMayor : e.anchoMenor, 'stroke-linecap': 'round' }))
    }
    defs.append(degradados); grupo.append(lineasSvg)
  }
  const todo = () => { calcular(); pintar() }

  r.on('update', todo)
  map.addLayer(r)
  r._container.style.pointerEvents = 'none' // el toque pasa al mapa y a las parcelas
  return {
    mostrar(si) { visible = si; r._container.style.display = si ? '' : 'none'; if (si) { zona = null; todo() } },
    // `claro`: base clara (Calles, Relieve): líneas oscuras y más marcadas.
    color(css, esClaro = false) { tinta = css; claro = esClaro; pintar() },
    /** Sin cuadrícula dentro de este anillo (null: en ningún lado). */
    huecos(anillo) { hueco = anillo?.length >= 3 ? anillo : null; zona = null; todo() },
    quitar() {
      r.off('update', todo)
      try { map.removeLayer(r) } catch { /* el mapa ya se fue con sus capas */ }
    },
  }
}
