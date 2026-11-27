import { createStore, get, set, clear } from 'idb-keyval'
import { ampliarPadre, esFotoEsri } from './fotoEsri'
import { obtenerPreferencias } from '@/lib/preferencias'

/**
 * Lo que ves del mapa se queda guardado en este aparato (IndexedDB), para que la próxima vez cargue
 * al instante y lo ya visto se vea aunque se vaya la red. En el navegador NO hay «predescargar todo
 * el estado»: sin conexión la página ni siquiera abre, así que eso es solo de la app nativa.
 *
 * Tope de tamaño sin recorrer la base: DOS generaciones. Se escribe en la nueva; al llenarse, la
 * vieja se vacía y pasan de lugar. Se lee de las dos (lo visto hace poco sigue). Aproxima un LRU.
 */
const POR_GENERACION = 3500 // teselas (~60-120 MB entre las dos, según la capa)
const A = createStore('simdes-mapa-a', 'teselas')
const B = createStore('simdes-mapa-b', 'teselas')
const clave = 'simdes:mapa-guardado-gen'
let gen = (() => { try { return JSON.parse(localStorage.getItem(clave)) ?? { nueva: 'a', n: 0 } } catch { return { nueva: 'a', n: 0 } } })()
const nueva = () => (gen.nueva === 'a' ? A : B)
const vieja = () => (gen.nueva === 'a' ? B : A)
const activo = () => obtenerPreferencias().mapaGuardado !== false

export async function leer(url) {
  if (!activo()) return null
  try { return (await get(url, nueva())) ?? (await get(url, vieja())) ?? null } catch { return null }
}

export function guardar(url, datos) {
  if (!activo() || !datos) return
  set(url, datos, nueva()).then(() => {
    gen.n += 1
    if (gen.n >= POR_GENERACION) { // se llenó: la vieja se va y la nueva pasa a vieja
      gen = { nueva: gen.nueva === 'a' ? 'b' : 'a', n: 0 }
      clear(nueva()).catch(() => {})
    }
    try { localStorage.setItem(clave, JSON.stringify(gen)) } catch { /* sin almacenamiento */ }
  }).catch(() => { /* lleno o sin permiso: se sigue sin guardar */ })
}

export async function borrarGuardado() {
  await Promise.all([clear(A), clear(B)]).catch(() => {})
  gen = { nueva: 'a', n: 0 }
  try { localStorage.setItem(clave, JSON.stringify(gen)) } catch { /* nada */ }
}

/** Cuánto ocupa lo guardado del sitio (aprox., lo que dice el navegador). */
export async function ocupado() {
  try { return (await navigator.storage?.estimate?.())?.usage ?? null } catch { return null }
}

/** Envuelve un protocolo de MapLibre (`tile(params, abort)`): primero lo guardado, luego la red. */
// La cabecera de cada archivo (su TileJSON: capas, zooms, límites) no cambia mientras la página vive. Al
// salir del mapa este se suelta y al volver se rehace; sin esto, cada vuelta le pedía otra vez al servidor
// las 13 cabeceras (medido: 14 peticiones, 29 KB). Se guarda la promesa por URL, en memoria de la página
// (una recarga las vuelve a pedir: así un archivo nuevo en el servidor se ve). Sin el `abort` del mapa que
// la pidió primero: si ese mapa se suelta a medio camino, la promesa compartida no debe morir con él.
const cabeceras = new Map()
const cabecera = (tile, params) => {
  let p = cabeceras.get(params.url)
  if (!p) {
    p = tile(params, new AbortController()).catch((e) => { cabeceras.delete(params.url); throw e })
    cabeceras.set(params.url, p)
  }
  // Una copia por mapa: MapLibre puede completar el objeto que recibe.
  return p.then((r) => ({ ...r, data: structuredClone(r.data) }))
}
export const conGuardado = (tile) => async (params, abort) => {
  if (!/\/\d+\/\d+\/\d+/.test(params.url)) return cabecera(tile, params) // la cabecera (TileJSON): de la red una sola vez
  const g = await leer(params.url)
  if (g) return { data: g }
  const r = await tile(params, abort)
  if (r?.data) guardar(params.url, r.data instanceof ArrayBuffer ? r.data.slice(0) : r.data)
  return r
}

/** Para teselas http (satélite, relieve): `guardado://https://…` las pide y las guarda. */
async function traer(url, signal) {
  const g = await leer(url)
  if (g) return g
  const r = await fetch(url, { signal })
  if (!r.ok) throw new Error(`La tesela respondió ${r.status}`)
  const data = await r.arrayBuffer()
  guardar(url, data.slice(0))
  return data
}
export async function teselaHttp(params, abort) {
  const url = params.url.replace(/^guardado:\/\//, '')
  try {
    return { data: await traer(url, abort.signal) }
  } catch (e) {
    // La foto de Esri que falta en ese nivel (404 sin CORS): el pedazo del nivel de arriba. Sin red, el error.
    if (!esFotoEsri(url) || abort.signal.aborted || navigator.onLine === false) throw e
    return { data: await ampliarPadre(url, (u) => traer(u, abort.signal)) }
  }
}
