/**
 * Donde Esri no tiene foto de un nivel (el campo a z18), responde 200 con una imagen gris que dice
 * «Map data not yet available», y el mapa la pintaba como si fuera la foto. Con `blankTile=false`
 * responde 404 (sin CORS: `fetch` lo ve como fallo de red y `<img>` dispara `error`); entonces se
 * recorta y amplía el pedazo que le toca de la tesela de un nivel más arriba (hasta 6: mar abierto sin foto desde z14).
 * Se devuelven BYTES JPEG, nunca un ImageBitmap (MapLibre reusa texturas: ver memoria del satélite).
 */
export const SIN_GRIS = '?blankTile=false'
export const esFotoEsri = (url) => url.includes('/World_Imagery/MapServer/tile/')

export async function ampliarPadre(url, traer, niveles = 6) {
  const m = url.match(/\/(\d+)\/(\d+)\/(\d+)(\?[^/]*)?$/) // Esri: z/y/x
  if (!m) throw new Error('Tesela sin z/y/x')
  const [z, y, x] = [+m[1], +m[2], +m[3]], cola = m[4] ?? ''
  const base = url.slice(0, m.index)
  for (let k = 1; k <= niveles && z - k >= 0; k++) {
    let datos
    try { datos = await traer(`${base}/${z - k}/${y >> k}/${x >> k}${cola}`) } catch { continue }
    const n = 1 << k, lado = 256 / n
    const bmp = await createImageBitmap(new Blob([datos]), (x % n) * lado, (y % n) * lado, lado, lado, { resizeWidth: 256, resizeHeight: 256, resizeQuality: 'high' })
    const lienzo = new OffscreenCanvas(256, 256)
    lienzo.getContext('2d').drawImage(bmp, 0, 0)
    bmp.close()
    return (await lienzo.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer()
  }
  throw new Error('Sin foto en los niveles de arriba')
}

/** Para `<img>` (el mapa básico): la red sin caché propia; el navegador ya guarda las teselas. */
export async function traerDeRed(url) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`La tesela respondió ${r.status}`)
  return r.arrayBuffer()
}
