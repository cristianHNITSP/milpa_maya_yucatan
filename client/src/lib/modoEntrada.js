import { useSyncExternalStore } from 'react'

/**
 * Cómo está usando la app la persona AHORA: con el dedo, con el ratón o con el teclado. Las guías la usan
 * para enseñar el gesto que de verdad le toca (pellizcar, rueda, flechas), no el que adivinaba el ancho
 * de la pantalla (una tableta con ratón o una computadora táctil se equivocaban).
 *
 * Arranca con `(pointer: coarse)` y se corrige con el último `pointerdown` (su `pointerType`) y con el
 * teclado (Tab, flechas, + y −). Un almacén mínimo: sin estado en React hasta que alguien lo lee.
 */
const grueso = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
let estado = { tactil: grueso(), raton: !grueso(), teclado: false }
const oyentes = new Set()
let armado = false

const poner = (cambio) => {
  const sig = { ...estado, ...cambio }
  if (sig.tactil === estado.tactil && sig.raton === estado.raton && sig.teclado === estado.teclado) return
  estado = sig
  oyentes.forEach((f) => f())
}

const TECLAS = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '+', '-', '=', '_'])
function armar() {
  if (armado || typeof window === 'undefined') return
  armado = true
  // En captura y pasivos: no cuestan nada al dedo y se ven aunque otro corte la propagación.
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') poner({ tactil: true, raton: false })
    else if (e.pointerType === 'mouse' || e.pointerType === 'pen') poner({ tactil: false, raton: true })
  }, { capture: true, passive: true })
  window.addEventListener('keydown', (e) => {
    if (TECLAS.has(e.key) && !e.ctrlKey && !e.metaKey) poner({ teclado: true })
  }, { capture: true, passive: true })
}

const suscribir = (f) => { armar(); oyentes.add(f); return () => oyentes.delete(f) }

/** { tactil, raton, teclado }: el aparato principal (dedo o ratón) y si ya se usó el teclado para moverse. */
export const useModoEntrada = () => useSyncExternalStore(suscribir, () => estado, () => estado)
/** Lo mismo, sin suscribirse (para decidir algo una vez, fuera de un render). */
export const modoEntrada = () => { armar(); return estado }
