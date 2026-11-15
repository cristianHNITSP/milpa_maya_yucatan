/**
 * El clima (o el suelo) pintado UNA sola vez, fuera del hilo principal.
 *
 * Antes cada tesela de 256×256 recorría sus 65 mil píxeles en el hilo principal
 * (trigonometría + interpolación + máscara de Yucatán) cada vez que el mapa pedía una
 * tesela: al moverse, cientos. Aquí se baja la grilla, se pinta en Mercator (así la orilla
 * cae exacta sobre el satélite), se recorta con la frontera del estado y sale UNA imagen
 * que la tarjeta gráfica estira sola. Moverse ya no cuesta nada de CPU por esta capa.
 *
 * Entra: { id, url, propKey, stops, ancho }
 * Sale:  { id, bitmap, coordenadas, min, max, grid, mascara: { ancho, alto, datos } } | { id, error }
 */
import frontera from './yucatan-frontera.json'

const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
const hex = (h) => { const x = h.replace('#', ''); return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)) }

function tabla(stops) {
  // 256 colores precalculados: en el bucle solo se indexa.
  const cs = stops.map(hex), lut = new Uint8ClampedArray(256 * 3)
  for (let k = 0; k < 256; k++) {
    const t = (k / 255) * (cs.length - 1), i = Math.min(cs.length - 2, Math.floor(t)), f = t - i
    for (let c = 0; c < 3; c++) lut[k * 3 + c] = cs[i][c] + (cs[i + 1][c] - cs[i][c]) * f
  }
  return lut
}

self.onmessage = async ({ data }) => {
  const { id, url, propKey, stops, ancho: W } = data
  try {
    const res = await fetch(url, { credentials: 'same-origin' })
    if (!res.ok) throw new Error(`El servidor respondió ${res.status}`)
    const fc = await res.json()
    let min = Infinity, max = -Infinity
    for (const f of fc.features ?? []) { const v = f.properties?.[propKey]; if (typeof v === 'number' && !Number.isNaN(v)) { if (v < min) min = v; if (v > max) max = v } }
    const g = fc.metadata?.grid, [lonMin, latMin] = fc.metadata?.bbox ?? []
    if (!g || lonMin == null || !Number.isFinite(min)) throw new Error('La capa vino sin datos')
    const { ancho, alto } = g, r = fc.metadata.resolucion_grados
    const valores = Float32Array.from(g.valores, (v) => (v == null ? NaN : v))
    // Las celdas sin dato (en la costa sobre todo) se rellenan con el promedio de sus vecinas, en
    // pasadas que avanzan una celda cada una: si no, la interpolación dejaba un RECTÁNGULO
    // transparente (bastaba una esquina vacía). Lo de fuera del estado lo recorta la frontera abajo.
    for (let pasada = 0; pasada < 16; pasada++) {
      const antes = valores.slice()
      let faltan = 0
      for (let y = 0; y < alto; y++) for (let x = 0; x < ancho; x++) {
        const k = y * ancho + x
        if (!Number.isNaN(antes[k])) continue
        let suma = 0, n = 0
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + dx, yy = y + dy
          if (xx < 0 || yy < 0 || xx >= ancho || yy >= alto) continue
          const v = antes[yy * ancho + xx]
          if (!Number.isNaN(v)) { suma += v; n++ }
        }
        if (n) valores[k] = suma / n; else faltan++
      }
      if (!faltan) break
    }
    const lonMax = lonMin + ancho * r, latMax = latMin + alto * r
    const yN = merc(latMax), yS = merc(latMin)
    const H = Math.max(1, Math.round((W * (yN - yS)) / (((lonMax - lonMin) * Math.PI) / 180)))
    const lut = tabla(stops), rango = max > min ? max - min : 1

    const lienzo = new OffscreenCanvas(W, H), ctx = lienzo.getContext('2d')
    const img = ctx.createImageData(W, H), d = img.data
    const en = (x, y) => valores[Math.min(alto - 1, Math.max(0, y)) * ancho + Math.min(ancho - 1, Math.max(0, x))]
    for (let py = 0; py < H; py++) {
      const lat = (Math.atan(Math.sinh(yN - ((py + 0.5) / H) * (yN - yS))) * 180) / Math.PI
      const fy = (lat - latMin) / r - 0.5, y0 = Math.floor(fy), ty = fy - y0
      for (let px = 0; px < W; px++) {
        const fx = ((px + 0.5) / W) * ancho - 0.5, x0 = Math.floor(fx), tx = fx - x0
        const a = en(x0, y0), b = en(x0 + 1, y0), c = en(x0, y0 + 1), e = en(x0 + 1, y0 + 1)
        const i = (py * W + px) * 4
        if (Number.isNaN(a + b + c + e)) continue // sin dato: transparente
        const v = a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + e * tx * ty
        const k = Math.max(0, Math.min(255, Math.round(((v - min) / rango) * 255))) * 3
        d[i] = lut[k]; d[i + 1] = lut[k + 1]; d[i + 2] = lut[k + 2]; d[i + 3] = 255
      }
    }
    ctx.putImageData(img, 0, 0)
    // Solo lo que cae dentro de Yucatán (la frontera de INEGI, en Mercator como la imagen).
    ctx.globalCompositeOperation = 'destination-in'
    ctx.beginPath()
    const X = (lon) => ((lon - lonMin) / (lonMax - lonMin)) * W, Y = (lat) => ((yN - merc(lat)) / (yN - yS)) * H
    for (const poligono of frontera.geometry.coordinates) for (const anillo of poligono) {
      anillo.forEach(([lon, lat], k) => (k ? ctx.lineTo(X(lon), Y(lat)) : ctx.moveTo(X(lon), Y(lat))))
      ctx.closePath()
    }
    ctx.fill('evenodd')
    // Una máscara chica (¼ de lado) para saber al instante si un punto cae dentro.
    const mw = Math.max(1, W >> 2), mh = Math.max(1, H >> 2)
    const chico = new OffscreenCanvas(mw, mh), cc = chico.getContext('2d')
    cc.drawImage(lienzo, 0, 0, mw, mh)
    const alfa = cc.getImageData(0, 0, mw, mh).data, mascara = new Uint8Array(mw * mh)
    for (let k = 0; k < mascara.length; k++) mascara[k] = alfa[k * 4 + 3] > 127 ? 1 : 0
    const bitmap = lienzo.transferToImageBitmap()
    self.postMessage({
      id, bitmap, min, max,
      coordenadas: [[lonMin, latMax], [lonMax, latMax], [lonMax, latMin], [lonMin, latMin]],
      grid: { ancho, alto, valores, lonMin, latMin, res: r },
      mascara: { ancho: mw, alto: mh, datos: mascara, lonMin, lonMax, yN, yS },
    }, [bitmap, valores.buffer, mascara.buffer])
  } catch (err) {
    self.postMessage({ id, error: err?.message ?? String(err) })
  }
}
