/**
 * Lo que three dibujó en el ÚLTIMO cuadro del mapa (llamadas, triángulos, geometrías, texturas), sumado sobre todas las
 * capas 3D. Lo leen el panel de rendimiento y la telemetría (lib/telemetria.js): antes cada uno ponía su propio
 * `info.autoReset = false` y su propio `reset()` en 'render', y el segundo en leer veía ceros.
 *
 * Aquí hay UN solo oyente de 'render' por mapa (se crea al primer pedido, así que va antes que el de quien lo pide):
 * lee, anota en un objeto que se reutiliza y reinicia. Cuesta cuatro lecturas por cuadro y nada en reposo (no hay cuadros).
 */
const estado = new WeakMap()

export function lectura3d(map) {
  let e = estado.get(map)
  if (e) return e.ultimo
  const ultimo = { llamadas: 0, triangulos: 0, geometrias: 0, texturas: 0 }
  e = { ultimo, r: null }
  estado.set(map, e)
  map.on('render', () => {
    const r = map.getLayer?.('arboles-3d')?.implementation?.renderer // uno solo para todas las capas 3D (rendererCompartido.js)
    if (r !== e.r) { if (e.r) e.r.info.autoReset = true; e.r = r ?? null }
    if (!r) return
    if (r.info.autoReset) r.info.autoReset = false
    ultimo.llamadas = r.info.render.calls; ultimo.triangulos = r.info.render.triangles
    ultimo.geometrias = r.info.memory.geometries; ultimo.texturas = r.info.memory.textures
    r.info.reset() // suma de todas las capas en ESTE cuadro
  })
  return ultimo
}
