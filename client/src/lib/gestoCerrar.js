import { useRef, useState } from 'react'
import { useReducedMotion } from 'motion/react'

/**
 * UN solo gesto para cerrar lo que se descarta con ✕ (avisos, pila de avisos, consejo de Hojita, guía, banner):
 * lanzarlo hacia CUALQUIER lado (arriba, abajo, de lado o en diagonal), más de 80 px o con un empujón rápido;
 * sale volando hacia donde se lanzó. Antes solo de lado, y el usuario espera poder subirlo o bajarlo también
 * (pedido: «cerrarlos con la tacha o deslizándolos hacia arriba, abajo o en diagonal, según el caso»).
 * Los avisos (toast-deck, card-pile) importan estas mismas constantes y la salida. La bandeja de
 * notificaciones (una LISTA, donde arrastrar en vertical es desplazarse) sigue de lado.
 */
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
  return { x: x * 420, y: y0 + y * 420, rotate: x * 14, opacity: 0, transition: { type: 'spring', stiffness: 420, damping: 40 } }
}

// Una pieza del HUD líquido (mapa/HudLiquido.jsx) es transparente y su fondo es una forma con goo que la
// SIGUE con un resorte: al arrastrarla, el texto iba al dedo y el fondo llegaba tarde, y se veían dos
// contenedores y una estela (reportado). Mientras se arrastra (y si sale volando) deja el líquido y es UNA
// tarjeta sólida; si vuelve a su lugar, vuelve a ser líquida.
const soltarDelLiquido = (e) => {
  const el = e?.target?.closest?.('[data-cuerpo-liquido]')
  if (!el) return null
  el.dataset.sinLiquido = ''
  delete el.dataset.cuerpoLiquido
  return el
}

/**
 * `const { gesto, salida } = useGestoCerrar(cerrar)`: `{...gesto}` va en el `motion.*` de la tarjeta y, si hay
 * `AnimatePresence`, `exit={salida ?? suSalida}`. Con «reducir movimiento» o sin `cerrar` no hay arrastre.
 * OJO: el arrastre usa la x y la y de ESE elemento; si ya anima su `y` por otra cosa, ponlo en uno interior.
 */
export function useGestoCerrar(onCerrar, activo = true) {
  const reducir = useReducedMotion()
  const [dir, setDir] = useState(null)
  const sacada = useRef(null)
  const on = Boolean(onCerrar) && activo && !reducir
  return {
    gesto: {
      drag: on, dragSnapToOrigin: true, dragElastic: 0.6, whileDrag: { scale: 1.02 },
      onDragStart: (e) => { sacada.current = soltarDelLiquido(e) },
      onDragEnd: (_, info) => {
        if (pasaElUmbral(info)) { setDir(direccion(info)); onCerrar(); return }
        if (sacada.current) delete sacada.current.dataset.sinLiquido
        sacada.current = null
      },
    },
    salida: dir ? salidaDeslizada(dir) : null,
  }
}
