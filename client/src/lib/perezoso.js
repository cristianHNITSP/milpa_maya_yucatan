import { lazy } from 'react'

/**
 * `lazy` que se recupera de un módulo que ya no existe. Pasa al publicar otra versión (los archivos
 * con el hash viejo se borran y quien tenía la app abierta pedía uno que ya no está) y en desarrollo
 * cuando Vite vuelve a optimizar dependencias («Outdated Optimize Dep»). Antes la pantalla se quedaba
 * en BLANCO hasta refrescar a mano (reportado). Ahora se recarga sola UNA vez; si vuelve a fallar
 * (de verdad no hay red), el error sigue su camino al límite de error.
 */
const CLAVE = 'simdes:recarga-modulo'
const yaRecargo = () => { try { return sessionStorage.getItem(CLAVE) === '1' } catch { return true } }

export function recargarUnaVez() {
  if (yaRecargo()) return false
  try { sessionStorage.setItem(CLAVE, '1') } catch { return false }
  location.reload()
  return true
}

export function perezoso(cargar) {
  return lazy(() => cargar().then(
    (m) => { try { sessionStorage.removeItem(CLAVE) } catch { /* nada */ } return m },
    (err) => (recargarUnaVez() ? new Promise(() => {}) : Promise.reject(err)),
  ))
}

// Lo mismo para lo que Vite precarga por su cuenta (en producción avisa con este evento).
if (typeof window !== 'undefined') addEventListener('vite:preloadError', (e) => { if (recargarUnaVez()) e.preventDefault() })
