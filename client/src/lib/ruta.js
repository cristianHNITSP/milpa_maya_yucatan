/**
 * Las direcciones de la app, sin `#`: /mapa, /parcelas/<id>, /admin?pestana=…
 * Es el historial del navegador (pushState) y nada más; App escucha `popstate`.
 * Atrás y adelante del navegador funcionan, y recargar deja donde estabas
 * (Vite y nginx devuelven index.html para cualquier ruta de la app).
 */

// Nombres de la app anterior, para que un enlace viejo (o un marcador) no caiga en la 404.
const ALIAS = { map: 'mapa', miresumen: 'resumen', notificacion: 'notificaciones' }

// Las direcciones con `#/` de antes se convierten una sola vez, al cargar.
if (typeof location !== 'undefined' && location.hash.startsWith('#/')) {
  history.replaceState(null, '', location.hash.slice(1))
}

/** `{ vista, parcela }` de la dirección actual; `vista` vacía = la de inicio del rol. */
export function leerRuta(nombres) {
  const [crudo, p] = location.pathname.replace(/^\/+/, '').split('/')
  const v = ALIAS[crudo?.toLowerCase()] ?? crudo?.toLowerCase() ?? ''
  return { vista: !v ? '' : nombres[v] ? v : 'no-existe', parcela: p ? decodeURIComponent(p) : null }
}

/** `terminos` | `privacidad` si la dirección es de un documento legal (se ven con sesión o sin ella). */
export const rutaLegal = () => ({ '/terminos': 'terminos', '/privacidad': 'privacidad' })[location.pathname.replace(/\/+$/, '')] ?? null

/** Ir a una dirección de la app (`/parcelas/valladolid`). `reemplazar`: sin dejar rastro en el historial. */
export function navegar(ruta, { reemplazar = false } = {}) {
  if (ruta === location.pathname + location.search) return
  history[reemplazar ? 'replaceState' : 'pushState'](null, '', ruta)
  dispatchEvent(new PopStateEvent('popstate'))
}
