// La foto del último cuadro del mapa grande, para taparle el hueco mientras renace (al volver del
// asistente de la parcela nueva, que lo suelta para no tener dos mapas WebGL vivos).

/**
 * Copia lo que el mapa muestra ahora a un lienzo 2D. Sin preserveDrawingBuffer el búfer se limpia
 * al presentarse, así que `redraw()` pinta en este mismo momento y se copia antes de soltar el hilo.
 * La foto solo se MUESTRA (nunca getImageData): el ruido anti-huellas de Safari y Brave no le toca.
 */
export function fotografiar(map) {
  const gl = map?.getCanvas?.()
  if (!gl?.width || !gl.height) return null
  try {
    const c = document.createElement('canvas')
    c.width = gl.width
    c.height = gl.height
    c.style.cssText = 'display:block;width:100%;height:100%'
    map.redraw()
    c.getContext('2d').drawImage(gl, 0, 0)
    return c
  } catch { return null }
}

/**
 * Llama `listo` cuando el mapa nuevo ya pintó lo que se ve (estilo y teselas cargados), cuando la
 * persona lo mueve (la foto ya no coincidiría) o, a más tardar, a los `tope` ms. Devuelve cómo cancelarlo.
 */
export function cuandoPinte(map, listo, tope = 2500) {
  let hecho = false, cargado = map.loaded()
  const fin = () => {
    if (hecho) return
    hecho = true
    clearTimeout(t)
    map.off('load', alCargar); map.off('render', revisar); map.off('idle', fin); map.off('movestart', alMover)
    listo()
  }
  const alCargar = () => { cargado = true }
  // Antes de 'load' las teselas aún no se piden y areTilesLoaded() dice que sí: no cuenta.
  const revisar = () => { if (cargado && map.loaded()) fin() }
  const alMover = (e) => { if (e.originalEvent) fin() }
  const t = setTimeout(fin, tope)
  map.on('load', alCargar); map.on('render', revisar); map.on('idle', fin); map.on('movestart', alMover)
  return () => { hecho = true; clearTimeout(t); map.off('load', alCargar); map.off('render', revisar); map.off('idle', fin); map.off('movestart', alMover) }
}
