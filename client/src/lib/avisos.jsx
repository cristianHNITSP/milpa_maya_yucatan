import { useEffect } from 'react'
import { enMantenimiento, esErrorDeMantenimiento } from '@/lib/apiCliente'
import { ToastDeck, useToastDeck } from '@/components/devl/toast-deck'

/**
 * Los avisos de toda la app (el toast-deck de devl): se apilan abajo, se abren
 * al pasar el cursor, se descartan deslizando de lado y un aviso de "cargando"
 * pasa a "listo" o "falló" en su mismo sitio (`avisoPromesa`).
 *
 * Se llaman desde cualquier parte, sin hooks: `avisoOk('Perfil actualizado.')`.
 * <AvisosRaiz /> va UNA vez en la raíz (main.jsx) y es quien los pinta.
 */
let deck = null

export function AvisosRaiz() {
  const d = useToastDeck({ limit: 4 })
  const { show, promise, dismiss } = d
  useEffect(() => { deck = { show, promise, dismiss }; return () => { deck = null } }, [show, promise, dismiss])
  // Abajo a la derecha en escritorio; en el teléfono, a lo ancho y por encima del dock.
  // Arriba al centro, donde se lee primero (abajo a la derecha se perdían).
  return <ToastDeck deck={d} arriba className="fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-(--z-aviso) md:inset-x-auto md:left-1/2 md:w-[400px] md:-translate-x-1/2" />
}

/** El mensaje de un error del API (lib/apiCliente.js) en palabras de la persona. */
export function mensajeDeError(err, porOmision = 'Algo salió mal. Intenta de nuevo.') {
  if (typeof err === 'string') return err
  if (err?.sinRespuesta) return 'Sin respuesta del servidor. Revisa tu conexión.'
  // `detalle` es por campo ({ campo: [mensaje] }) o un texto que completa a `error` (p. ej. el
  // rechazo a invitados). Con `Object.values` sobre un texto salía su PRIMERA LETRA («…: T»).
  const d = err?.data?.detalle
  if (d && typeof d === 'object') { const v = Object.values(d)[0]; if (v) return Array.isArray(v) ? v[0] : v }
  return [err?.data?.error, typeof d === 'string' ? d : null].filter(Boolean).join('. ') || porOmision
}

const mostrar = (aviso) => deck?.show(aviso)
/** `opciones`: `{ descripcion, accion: { label, onClick }, duracion }` */
const con = (tone, titulo, { descripcion, accion, duracion } = {}) => mostrar({ title: titulo, tone, description: descripcion, action: accion, duration: duracion })

export const avisoOk = (titulo, opciones) => con('success', titulo, opciones)
export const avisoInfo = (titulo, opciones) => con('info', titulo, opciones)
export const avisoAdvertencia = (titulo, opciones) => con('warning', titulo, { duracion: 6000, ...opciones })
// En mantenimiento no hay aviso de error: la pantalla de mantenimiento ya lo dice (y lo que falla en ese
// rato falla por eso).
export const avisoError = (err, porOmision, opciones) => (enMantenimiento() || esErrorDeMantenimiento(err) ? undefined
  : con('error', mensajeDeError(err, porOmision), { duracion: 6000, ...opciones }))
/** Un aviso que dice "cargando" y se convierte en el resultado: `avisoPromesa(p, { loading, success, error })`. */
export const avisoPromesa = (promesa, mensajes) => (deck ? deck.promise(promesa, mensajes) : promesa)
