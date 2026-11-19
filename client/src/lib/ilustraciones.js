import { ENTORNO } from './entorno'
import { apiFetch } from './apiCliente'
import { obtenerPreferencias } from './preferencias'

/**
 * Las ilustraciones del PDF de propuesta, dibujadas por el servidor como SVG (reportes/ilustraciones.py):
 * las mismas del documento, con los números de la zona. Se bajan con la sesión (cookie) y se pintan
 * como `<img>` desde un object URL, NUNCA metidas en el DOM: sus rótulos llevan nombres del catálogo,
 * que se raspan de tiendas.
 *
 * Una por URL y una sola vez: las pantallas se quedan vivas (Activity) y cambiar de pestaña o de zona
 * volvía a pedirlas. Las últimas MAX se guardan; la que sale suelta su blob.
 */
const MAX = 24
const hechas = new Map() // url -> Promise<object URL>

async function bajar(url, reintento = true) {
  const res = await fetch(`${ENTORNO.API_BASE}${url}`, { credentials: 'include' })
  // Un 401 casi siempre es el access token vencido: /auth/me pasa por apiFetch, que renueva la sesión.
  if (res.status === 401 && reintento) { await apiFetch('/api/auth/me').catch(() => {}); return bajar(url, false) }
  if (!res.ok) { const e = new Error(`Error ${res.status}`); e.status = res.status; throw e }
  const blob = await res.blob()
  if (!blob.type.startsWith('image/svg+xml')) throw new Error('No llegó un dibujo')
  return URL.createObjectURL(blob)
}

export function traerIlustracion(url) {
  let p = hechas.get(url)
  if (p) { hechas.delete(url); hechas.set(url, p); return p } // la más reciente al final
  p = bajar(url)
  hechas.set(url, p)
  p.catch(() => hechas.delete(url)) // la que falló se vuelve a pedir la próxima vez
  if (hechas.size > MAX) {
    const [k, vieja] = hechas.entries().next().value
    hechas.delete(k)
    vieja.then((u) => URL.revokeObjectURL(u), () => {})
  }
  return p
}

/** La ruta con la paleta que tiene elegida la persona (el dibujo sale con sus colores, como el PDF). */
export const conPaleta = (ruta, paleta = obtenerPreferencias().paleta) => `${ruta}${ruta.includes('?') ? '&' : '?'}paleta=${encodeURIComponent(paleta)}`

/** Pedirla antes de que se vea (el paso de la bienvenida que la enseña): al llegar ya está. */
export const precargarIlustracion = (ruta) => { traerIlustracion(conPaleta(ruta)).catch(() => {}) }

/** Las que no son de ninguna parcela (`sistema`, `riego`), con un ejemplo fijo. `forma: 'angosta'`: el
 *  sistema armado más angosto, con letra más grande (un globo de teléfono, donde no se puede ampliar). */
export const rutaGenerica = (nombre, forma) => `/api/reportes/ilustraciones/${nombre}${forma ? `?forma=${forma}` : ''}`

/**
 * La de UNA zona del detalle: de su propuesta guardada o, sin ella, del precálculo (el invitado no
 * guarda). `v` cambia al recalcular, para no servir la de antes desde la caché del navegador.
 */
export function rutaDeZona(p, z, nombre) {
  const base = p.proyecto?.id ? `/api/reportes/proyectos/${p.proyecto.id}` : `/api/reportes/parcelas/${p.id}`
  const q = new URLSearchParams({ zona: String(z?.numero ?? 1) })
  if (z?.escenario) q.set('escenario', z.escenario)
  const v = p.proyecto?.id ? p.propuesta?.actualizado_en ?? p.proyecto.created_at : p.precalculo_en
  if (v) q.set('v', v)
  return `${base}/ilustraciones/${nombre}?${q}`
}

/** La de una parcela cualquiera (Probar con, de los técnicos): su precálculo o su última propuesta. */
export const rutaDeParcela = (parcelaId, nombre, v) => `/api/reportes/parcelas/${parcelaId}/ilustraciones/${nombre}${v ? `?v=${encodeURIComponent(v)}` : ''}`
