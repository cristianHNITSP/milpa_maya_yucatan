// Lo mínimo del relieve híbrido del mapa viejo que pide el tema industrial (sus curvas de nivel):
// las alturas de una tesela, en la codificación mapbox (−10000 + (R·65536 + G·256 + B)·0.1).
// Primero el relieve propio de INEGI a 15 m (31_15m.pmtiles, dentro de Yucatán); fuera de su
// cobertura, Terrarium (AWS, por /teselas/relieve) convertido a esa misma codificación.
import { PMTiles } from 'pmtiles'
import { pixelesDeImagen } from './pixelesImagen'

let propio = null
const archivo = () => (propio ??= new PMTiles(`${location.origin}/api/relieve/31_15m.pmtiles`))

export async function teselaElevacion(z, x, y) {
  try {
    const t = await archivo().getZxy(z, x, y)
    if (t?.data) return { bytes: t.data }
  } catch { /* fuera de su cobertura o sin red: Terrarium */ }
  const r = await fetch(`${location.origin}/teselas/relieve/${z}/${x}/${y}.png`)
  if (!r.ok) return null
  const img = await pixelesDeImagen(new Uint8Array(await r.arrayBuffer()))
  if (!img) return null
  const d = img.data
  for (let k = 0; k < d.length; k += 4) {
    const h = d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768 // Terrarium
    const v = Math.max(0, Math.round((h + 10000) * 10))
    d[k] = (v >> 16) & 255; d[k + 1] = (v >> 8) & 255; d[k + 2] = v & 255
  }
  return { pixeles: img }
}
