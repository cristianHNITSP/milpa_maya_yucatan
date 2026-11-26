import { metrosPorGradoLat, metrosPorGradoLng } from './mecates'

/**
 * La cuadrícula a escala, PURA (sin mapa ni DOM): qué paso toca según el zoom, qué líneas van, dónde se
 * corta con el hueco de la parcela y cómo se ve. La usan las dos versiones, para que no diverjan:
 *   · mallaEscala.js       (MapLibre, el mapa completo: capas de línea con degradado)
 *   · mallaEscalaBasica.js (Leaflet, el modo básico sin WebGL: un lienzo)
 * Cada una solo pinta lo que sale de aquí.
 *
 * No hay límite por zona (la península): la cuadrícula es un círculo de 34 cuadros alrededor del centro de la
 * vista y se desvanece hacia sus orillas; al alejar el zoom el cuadro crece (hasta 5 km) y el círculo con él.
 */
export const PASOS = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000]
export const RADIO_EN_PASOS = 34 // radio del círculo, en cuadros
export const PX_POR_CUADRO = 90 // lo que se busca: ~90 px de pantalla por cuadro
export const PX_MUESTRA = 100 // la distancia en pantalla entre los dos puntos con que se mide la escala
/** Los degradados a lo largo de cada línea: [posición 0..1, fracción de la opacidad]. Se apaga hacia las puntas. */
export const PARADAS = [[0, 0], [0.22, 1], [0.78, 1], [1, 0]]

/** El paso redondo (m) más cercano a ~90 px por cuadro. `a` y `b`: dos puntos {lng, lat} a 100 px uno del otro en horizontal. */
export function pasoDeVista(centro, a, b) {
  const mpp = Math.hypot((b.lng - a.lng) * metrosPorGradoLng(centro.lat), (b.lat - a.lat) * metrosPorGradoLat(centro.lat)) / PX_MUESTRA
  if (!(mpp > 0)) return null
  const meta = mpp * PX_POR_CUADRO
  return PASOS.reduce((mejor, p) => (Math.abs(Math.log(p / meta)) < Math.abs(Math.log(mejor / meta)) ? p : mejor), PASOS[0])
}

/** ¿La malla ya calculada (`zona`: { paso, lng, lat }) sigue valiendo? El mismo paso y el centro en el 30 % central del círculo. */
export function zonaVigente(zona, paso, c) {
  if (!zona || zona.paso !== paso) return false
  return Math.hypot((c.lng - zona.lng) * metrosPorGradoLng(c.lat), (c.lat - zona.lat) * metrosPorGradoLat(c.lat)) < zona.paso * RADIO_EN_PASOS * 0.3
}

/**
 * El segmento a→b (vertical u horizontal) menos lo que cae dentro del hueco: cruces con sus orillas, ordenados;
 * por regla par-impar, los tramos alternos están dentro. `hueco`: anillo [[lng, lat], …] o null.
 */
function fueraDelHueco(a, b, vertical, hueco) {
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
  const pt = (v) => (vertical ? [fija, v] : [v, fija])
  const tramos = []
  let prev = desde, dentro = false
  for (const v of cortes) { if (!dentro) tramos.push([pt(prev), pt(v)]); dentro = !dentro; prev = v }
  if (!dentro) tramos.push([pt(prev), pt(hasta)])
  return tramos
}

/**
 * Las líneas de la malla alrededor de (lng, lat): cada una es una cuerda del círculo, alineada a una malla global
 * (no se mueven al panear), con una más marcada cada 5 cuadros y sin el tramo que cae dentro del hueco.
 * Devuelve [{ mayor, a: [lng, lat], b: [lng, lat] }].
 */
export function lineasDeMalla({ lng, lat, paso, hueco = null }) {
  const my = metrosPorGradoLat(lat), mx = metrosPorGradoLng(lat)
  const radio = paso * RADIO_EN_PASOS
  const X = (lng + 180) * mx, Y = (lat + 90) * my // el centro en metros, alineado a la malla global
  const salida = []
  const poner = (mayor, a, b, vertical) => { for (const [p, q] of fueraDelHueco(a, b, vertical, hueco)) salida.push({ mayor, a: p, b: q }) }
  for (let i = Math.ceil((X - radio) / paso); i * paso <= X + radio; i++) {
    const dx = i * paso - X, h = Math.sqrt(Math.max(0, radio * radio - dx * dx))
    if (h < paso) continue
    const x = (i * paso) / mx - 180
    poner(i % 5 === 0, [x, lat - h / my], [x, lat + h / my], true)
  }
  for (let j = Math.ceil((Y - radio) / paso); j * paso <= Y + radio; j++) {
    const dy = j * paso - Y, h = Math.sqrt(Math.max(0, radio * radio - dy * dy))
    if (h < paso) continue
    const y = (j * paso) / my - 90
    poner(j % 5 === 0, [lng - h / mx, y], [lng + h / mx, y], false)
  }
  return salida
}

/** Cómo se pinta: más marcada sobre bases claras (Calles, Relieve), donde la tinta es oscura. */
export const estiloMalla = (claro) => (claro
  ? { alfaMenor: 0.45, alfaMayor: 0.8, anchoMenor: 1, anchoMayor: 1.8 }
  : { alfaMenor: 0.28, alfaMayor: 0.58, anchoMenor: 0.8, anchoMayor: 1.4 })

/** rgb(r, g, b) -> rgba(r, g, b, a) */
export const conAlfa = (rgb, a) => { const [r = 255, g = 255, b = 255] = (rgb.match(/[\d.]+/g) ?? []).map(Number); return `rgba(${r}, ${g}, ${b}, ${a})` }
