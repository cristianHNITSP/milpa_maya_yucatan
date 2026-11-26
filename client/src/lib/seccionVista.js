import { useEffect } from 'react'
import { apiFetch } from './apiCliente'
import { useAuth } from './sesion'

// Deja en la auditoría qué sección de la app abrió una cuenta (POST /api/diagnostico/seccion; los
// valores válidos están en `SECCIONES`, backend/app/diagnostico/routes.py). Un solo envío por cambio:
// espera 1 s quieta la sección (las pestañas que se cruzan de paso no cuentan) y no repite la misma seguida.
// Si falla no hace nada: ni reintenta ni avisa.
const ESPERA_MS = 1000

/** El antirrebote y la no repetición, sin React: se prueba con relojes falsos (seccionVista.test.js). */
export function crearEnvio(enviar, espera = ESPERA_MS) {
  let ultima = null
  let reloj = null
  return {
    pedir(seccion) {
      clearTimeout(reloj)
      reloj = setTimeout(() => { if (seccion !== ultima) { ultima = seccion; enviar(seccion) } }, espera)
    },
    cancelar() { clearTimeout(reloj) },
    /** Sin sesión: al volver a entrar la misma sección cuenta otra vez. */
    olvidar() { clearTimeout(reloj); ultima = null },
  }
}

const envio = crearEnvio((seccion) => {
  apiFetch('/api/diagnostico/seccion', { method: 'POST', body: JSON.stringify({ seccion }) }).catch(() => {})
})

/** `seccion` = lo que se ve ahora, o null si lo informa otro sitio. Solo con cuenta (los invitados no). */
export function useSeccionVista(seccion) {
  const { haySesion, esInvitado } = useAuth() ?? {} // en la recarga en caliente el contexto llega vacío un instante
  const conCuenta = haySesion && !esInvitado
  useEffect(() => {
    if (!conCuenta) { envio.olvidar(); return undefined }
    if (!seccion) return undefined
    envio.pedir(seccion)
    return envio.cancelar
  }, [conCuenta, seccion])
}
