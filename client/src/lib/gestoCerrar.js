import { useState } from 'react'
import { useMotionValue, useReducedMotion } from 'motion/react'
import { resortes, useGelatina } from '@/lib/resortes'
import { EQUIPO } from '@/lib/equipo'

/**
 * UN solo gesto para cerrar lo que se descarta con ✕ (avisos, pila de avisos, consejo de Hojita, guía, banner):
 * lanzarlo hacia CUALQUIER lado (arriba, abajo, de lado o en diagonal), más de 80 px o con un empujón rápido;
 * sale volando hacia donde se lanzó. Antes solo de lado, y el usuario espera poder subirlo o bajarlo también
 * (pedido: «cerrarlos con la tacha o deslizándolos hacia arriba, abajo o en diagonal, según el caso»).
 * Los avisos (toast-deck, card-pile) importan estas mismas constantes y la salida. La bandeja de
 * notificaciones (una LISTA, donde arrastrar en vertical es desplazarse) sigue de lado.
 */
/** Sin aceleración gráfica (mapa básico sin WebGL, o WebGL por software: html.sin-gpu) cada cuadro del arrastre cuesta CPU:
 *  sin la gelatina (dos resortes por cuadro), sin el `scale` del arrastre y con un regreso corto y sin inercia. */
export const SIN_ACEL = !EQUIPO.hayWebgl || EQUIPO.sinGpu
/** Lo que cambia del arrastre con `SIN_ACEL`: `whileDrag` y la transición del regreso (se mezclan en `gesto`). */
export const ARRASTRE_BARATO = { dragMomentum: false, dragElastic: 0.3, dragTransition: { bounceStiffness: 700, bounceDamping: 60 } }
export const UMBRAL_PX = 80
export const UMBRAL_VEL = 550
const largo = (p) => Math.hypot(p?.x ?? 0, p?.y ?? 0)
export const pasaElUmbral = (info) => largo(info.offset) > UMBRAL_PX || largo(info.velocity) > UMBRAL_VEL
/** Hacia dónde se lanzó, como vector unitario (lo recorrido, o el empujón si casi no se movió). */
export const direccion = (info) => {
  const v = largo(info.offset) > 8 ? info.offset : info.velocity
  const l = largo(v) || 1
  return { x: v.x / l, y: v.y / l }
}
/** La salida volando hacia `d` ({x, y} unitario; un número es de lado, como antes). `y0`: dónde estaba en y. */
export const salidaDeslizada = (d, y0 = 0) => {
  const { x, y } = typeof d === 'number' ? { x: d, y: 0 } : d
  // Sale estirada hacia donde la lanzaron (y más delgada de lado): la gelatina del arrastre sigue en el vuelo.
  const ax = Math.abs(x), ay = Math.abs(y)
  return { x: x * 420, y: y0 + y * 420, rotate: x * 14, scaleX: 1 + 0.2 * ax - 0.1 * ay, scaleY: 1 + 0.2 * ay - 0.1 * ax, opacity: 0, transition: resortes.firme }
}

/**
 * `const { gesto, salida, estilo } = useGestoCerrar(cerrar)`: `{...gesto}` va en el `motion.*` de la tarjeta y, si hay
 * `AnimatePresence`, `exit={salida ?? suSalida}`. Con «reducir movimiento» o sin `cerrar` no hay arrastre.
 * `estilo` ({x, y, scaleX, scaleY}) se mezcla en su `style`: son los valores del arrastre y la gelatina (se estira hacia
 * donde la lanzan y tiembla al soltarla). OJO: el arrastre usa la x y la y de ESE elemento; si ya anima su `y` por otra
 * cosa, ponlo en uno interior.
 */
export function useGestoCerrar(onCerrar, activo = true) {
  const reducir = useReducedMotion()
  const [dir, setDir] = useState(null)
  const on = Boolean(onCerrar) && activo && !reducir
  const x = useMotionValue(0), y = useMotionValue(0)
  const gelOn = useMotionValue(SIN_ACEL ? 0 : 1)
  const gel = useGelatina(x, y, 0.07, gelOn)
  return {
    estilo: { x, y, ...gel },
    gesto: {
      drag: on, dragSnapToOrigin: true, dragElastic: 0.6, whileDrag: { scale: 1.02 }, ...(SIN_ACEL && { whileDrag: undefined, ...ARRASTRE_BARATO }),
      onDragEnd: (_, info) => {
        if (pasaElUmbral(info)) { setDir(direccion(info)); onCerrar() }
      },
    },
    salida: dir ? salidaDeslizada(dir) : null,
  }
}
