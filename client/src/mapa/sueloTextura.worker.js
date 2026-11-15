// El dibujo de la textura del suelo (ver sueloTextura.js), FUERA del hilo principal. Medido en
// Brave: ~210 ms de CPU por cada ~10 s de paneo en el hilo principal, más la basura de crear un
// arreglo por píxel marcado. Aquí cada tesela se pinta directo en su búfer y vuelve como
// ImageBitmap transferido (sin copiar).
const PALETA = [[110, 40, 30], [255, 248, 232]]
const FILO_OSCURO = [30, 28, 22]
const ARCILLA_DESDE = 38, ARENA_DESDE = 42
const acota = (v) => Math.min(1, Math.max(0, v))
const escalaDeSuelo = (z) => (z <= 14 ? 1 : Math.max(0.45, 1 - 0.15 * (z - 14)))

// Escribe la marca del pixel en px[k..k+3]; nada si no hay marca. (Misma regla que antes.)
function marcar(px, k, arcilla, arena, x, y, escala) {
  const e = (n, min = 1) => Math.max(min, Math.round(n * escala))
  const poner = (c, a) => { px[k] = c[0]; px[k + 1] = c[1]; px[k + 2] = c[2]; px[k + 3] = a }
  const roja = acota((arcilla - ARCILLA_DESDE) / 10)
  if (roja > 0) {
    const paso = e(roja > 0.6 ? 20 : 28, 6), banda = e(5, 3)
    const q = (x + y) % paso
    if (q < banda) { if (q === 0 || q === banda - 1) poner(PALETA[1], 215); else poner(PALETA[0], 255); return }
  }
  const clara = acota((arena - ARENA_DESDE) / 10)
  if (clara > 0) {
    const paso = e(clara > 0.5 ? 16 : 24, 8), lado = e(6, 4)
    const u = x % paso, v = y % paso
    if (u < lado && v < lado) {
      const c = (lado - 1) / 2, d = Math.hypot(u - c, v - c)
      if (d <= c + 0.6) { if (d <= c * 0.5 + 0.45) poner(FILO_OSCURO, 245); else poner(PALETA[1], 240) }
    }
  }
}

let promesa = null
function cargar() {
  promesa ??= fetch('/api/gis/suelo/mapa', { credentials: 'same-origin' }).then((r) => (r.ok ? r.arrayBuffer() : null)).then((buf) => {
    if (!buf) return null
    const v = new DataView(buf), ancho = v.getUint16(32, true), alto = v.getUint16(34, true)
    return { lon0: v.getFloat64(0, true), dlon: v.getFloat64(8, true), lat0: v.getFloat64(16, true), dlat: v.getFloat64(24, true), ancho, alto,
      arcilla: new Uint8Array(buf, 36, ancho * alto), arena: new Uint8Array(buf, 36 + ancho * alto, ancho * alto) }
  }).catch(() => null)
  promesa.then((d) => { if (!d) promesa = null }) // sin red: se reintenta la próxima vez
  return promesa
}

// Bilineal entre los cuatro vecinos; false si alguno no tiene dato (255). Deja el par en `sal`.
const sal = [0, 0]
function muestra(d, lon, lat) {
  const fx = (lon - d.lon0) / d.dlon - 0.5, fy = (lat - d.lat0) / d.dlat - 0.5
  const x0 = Math.floor(fx), y0 = Math.floor(fy)
  if (x0 < 0 || y0 < 0 || x0 + 1 >= d.ancho || y0 + 1 >= d.alto) return false
  const tx = fx - x0, ty = fy - y0, i = y0 * d.ancho + x0
  for (let j = 0; j < 2; j++) {
    const c = j === 0 ? d.arcilla : d.arena
    const a = c[i], b = c[i + 1], e = c[i + d.ancho], f = c[i + d.ancho + 1]
    if (a === 255 || b === 255 || e === 255 || f === 255) return false
    sal[j] = a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + e * (1 - tx) * ty + f * tx * ty
  }
  return true
}

// SIMDES (client), memoria: UN solo búfer de 512² para todas las teselas (antes, uno nuevo de 1 MB
// por tesela que quedaba de basura en el worker: casi no usa JS, así que su recolector casi no
// pasa y los MB se apilaban — medido: apagar esta capa bajaba ~34 MB de arreglos binarios). Y una
// tesela SIN marcas (tierra intermedia, lo más común) sale de 1×1 transparente, no de 1 MB vacío.
const L = 512
const lienzo = new ImageData(L, L)
const VACIA = new ImageData(1, 1)

// En FILA: con un solo búfer, dos teselas a la vez se pisarían entre el pintado y la copia.
let fila = Promise.resolve()
self.onmessage = ({ data }) => { fila = fila.then(() => pintar(data)).catch(() => {}) }

async function pintar({ id, z, x, y }) {
  const datos = await cargar()
  let hay = false
  if (datos) {
    // 512 px de salida, un dato por cada celda de 256 (el suelo no varía más fino).
    const px = lienzo.data, gx0 = x * L, gy0 = y * L, escala = escalaDeSuelo(z), n = 2 ** z
    px.fill(0)
    for (let cy = 0; cy < 256; cy++) {
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + (cy + 0.5) / 256)) / n))) * 180) / Math.PI
      for (let cx = 0; cx < 256; cx++) {
        const lon = ((x + (cx + 0.5) / 256) / n) * 360 - 180
        if (!muestra(datos, lon, lat)) continue
        for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
          const qx = cx * 2 + dx, qy = cy * 2 + dy, k = (qy * L + qx) * 4
          // Coordenadas GLOBALES: las rayas siguen de una tesela a la otra sin cortarse.
          marcar(px, k, sal[0], sal[1], gx0 + qx, gy0 + qy, escala)
          if (px[k + 3]) hay = true
        }
      }
    }
  }
  // createImageBitmap COPIA: el búfer se puede volver a usar en la siguiente tesela.
  const bmp = await createImageBitmap(hay ? lienzo : VACIA)
  self.postMessage({ id, bmp }, [bmp])
}
