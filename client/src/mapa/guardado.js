import { createStore, get, set, clear } from 'idb-keyval'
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
export const conGuardado = (tile) => async (params, abort) => {
  if (!/\/\d+\/\d+\/\d+/.test(params.url)) return tile(params, abort) // la cabecera (TileJSON): siempre de la red
  const g = await leer(params.url)
  if (g) return { data: g }
  const r = await tile(params, abort)
  if (r?.data) guardar(params.url, r.data instanceof ArrayBuffer ? r.data.slice(0) : r.data)
  return r
}

/** Para teselas http (satélite, relieve): `guardado://https://…` las pide y las guarda. */
export async function teselaHttp(params, abort) {
  const url = params.url.replace(/^guardado:\/\//, '')
  const g = await leer(url)
  if (g) return { data: g }
  const r = await fetch(url, { signal: abort.signal })
  if (!r.ok) throw new Error(`La tesela respondió ${r.status}`)
  const data = await r.arrayBuffer()
  guardar(url, data.slice(0))
  return { data }
}
