import { useState } from 'react'
import { useReducedMotion } from 'motion/react'

/**
 * UN solo gesto para cerrar lo que se descarta con ✕ (avisos, pila de avisos, consejo de Hojita, guía, banner):
 * deslizarlo de lado, hacia cualquier lado, más de 90 px o con un empujón rápido; sale volando hacia donde fue.
 * Antes cada pieza tenía el suyo (unos de lado a la izquierda, otros hacia arriba, otros ninguno).
 * Los avisos (toast-deck, card-pile, notification-centre) importan estas mismas constantes y la salida.
 */
export const UMBRAL_PX = 90
export const UMBRAL_VEL = 600
export const pasaElUmbral = (info) => Math.abs(info.offset.x) > UMBRAL_PX || Math.abs(info.velocity.x) > UMBRAL_VEL
export const salidaDeslizada = (lado) => ({ x: lado * 420, rotate: lado * 14, opacity: 0, transition: { type: 'spring', stiffness: 420, damping: 40 } })

/**
 * `const { gesto, salida } = useGestoCerrar(cerrar)`: `{...gesto}` va en el `motion.*` de la tarjeta y, si hay
 * `AnimatePresence`, `exit={salida ?? suSalida}`. Con «reducir movimiento» o sin `cerrar` no hay arrastre.
 */
export function useGestoCerrar(onCerrar, activo = true) {
  const reducir = useReducedMotion()
  const [lado, setLado] = useState(0)
  const on = Boolean(onCerrar) && activo && !reducir
  return {
    gesto: {
      drag: on ? 'x' : false, dragDirectionLock: true, dragSnapToOrigin: true, dragElastic: 0.6, whileDrag: { scale: 1.02 },
      onDragEnd: (_, info) => { if (pasaElUmbral(info)) { setLado(info.offset.x > 0 ? 1 : -1); onCerrar() } },
    },
    salida: lado ? salidaDeslizada(lado) : null,
  }
}
