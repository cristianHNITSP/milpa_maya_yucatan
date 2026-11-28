import * as maplibregl from 'maplibre-gl'

/**
 * El tipo de suelo PINTADO como textura, como en el mapa viejo (frontend/src/utils/sueloFisico.js
 * y sueloColores.js, mismo algoritmo y mismos colores): RAYAS a 45° donde domina la arcilla
 * (tierra roja) y PUNTITOS donde domina la arena (tierra clara); nada en la tierra intermedia.
 * Marcas finas encima de la vegetación, no un relleno: no le cambian el color.
 *
 * Dato: /api/gis/suelo/mapa (backend gis/suelo.py, ~500 m: orienta, no sustituye medir). Las
 * teselas se piden hasta z19 aunque el dato sea grueso: así las marcas siguen nítidas de cerca.
 *
 * El dibujo de cada tesela va en un worker (sueloTextura.worker.js): en el hilo principal costaba
 * ~210 ms por cada ~10 s de paneo (medido en Brave) y era de lo que más trababa el mapa.
 */
export const ZOOM_MAX_SUELO = 19

let trabajador = null, siguiente = 0
const esperando = new Map()
function pintor() {
  if (trabajador) return trabajador
  trabajador = new Worker(new URL('./sueloTextura.worker.js', import.meta.url), { type: 'module' })
  trabajador.onmessage = ({ data: { id, bmp } }) => { esperando.get(id)?.(bmp); esperando.delete(id) }
  return trabajador
}

let registrado = false
export function registrarSueloTextura() {
  if (registrado) return
  registrado = true
  maplibregl.addProtocol('suelo-fisico', (params, abort) => {
    const m = params.url.match(/suelo-fisico:\/\/(\d+)\/(\d+)\/(\d+)/)
    const id = ++siguiente
    return new Promise((ok, no) => {
      esperando.set(id, (bmp) => ok({ data: bmp }))
      // MapLibre ya no la quiere (se movió la cámara): el resultado se tira al llegar.
      abort?.signal?.addEventListener('abort', () => { esperando.delete(id); no(new DOMException('cancelada', 'AbortError')) })
      pintor().postMessage({ id, z: Number(m[1]), x: Number(m[2]), y: Number(m[3]) })
    })
  })
}
