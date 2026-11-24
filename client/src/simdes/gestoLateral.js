/**
 * Quién se queda un deslizamiento con el dedo: el gesto de lado (pasar de sección, cerrar una hoja)
 * o el scroll vertical del navegador. Lo decide ESTE módulo, una sola vez, en el primer movimiento
 * con recorrido: de lado si el dedo va más de lado que hacia arriba o abajo (hasta unos 50°), y
 * vertical en lo demás.
 *
 * Por qué no bastaba `touch-action: pan-y` con el bloqueo de eje de motion: el navegador y motion
 * decidían por separado. Con un arco del pulgar (diagonal) el navegador se llevaba el scroll y
 * mandaba `pointercancel`; motion lo tomaba por un «soltar» y todavía cambiaba de sección con la
 * página ya movida, o el gesto no se leía. Aquí, si es de lado, se hace `preventDefault()` desde
 * ese primer movimiento (el navegador ya no desplaza) y se arranca el arrastre; si es vertical, no
 * se arranca nada y el scroll nativo sigue intacto.
 */
export const UMBRAL_EJE = 8 // px de recorrido antes de decidir
export const PENDIENTE_EJE = 1.2 // |dy| <= 1.2 |dx|  ->  de lado (~50° sobre la horizontal)

/** 'x' (de lado), 'y' (no es nuestro: scroll) o null (aún no hay recorrido). `lado`: 1 o -1 si solo cuenta ese sentido. */
export function ejeDelGesto(dx, dy, lado = 0) {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < UMBRAL_EJE) return null
  if (lado && Math.sign(dx) !== lado) return 'y'
  return Math.abs(dy) <= PENDIENTE_EJE * Math.abs(dx) ? 'x' : 'y'
}

/**
 * Engancha al elemento la decisión de eje de cada deslizamiento de un dedo. Devuelve la limpieza
 * (sirve de ref callback en React 19). El `touchmove` es NO pasivo y vive en el propio elemento.
 *   activo():  ¿este toque es de este gesto? (se llama en el touchstart; lo decide el pointerdown de antes)
 *   alX():     decidió que es de lado: arrancar el arrastre
 *   alY():     decidió que no es de lado: soltar lo pendiente
 */
export function arbitrarEje(el, { activo, alX, alY, lado = 0 }) {
  let x0 = 0, y0 = 0, eje = 'no'
  const ini = (e) => { eje = e.touches.length === 1 && activo() ? null : 'no'; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY }
  const mov = (e) => {
    if (eje === 'no' || e.touches.length !== 1) return
    if (eje === null) {
      eje = ejeDelGesto(e.touches[0].clientX - x0, e.touches[0].clientY - y0, lado)
      if (eje === null) return
      // Si el navegador ya empezó a desplazar, el evento no se puede cancelar: no es de lado.
      if (eje === 'x' && !e.cancelable) eje = 'y'
      if (eje === 'x') alX(); else alY()
    }
    if (eje === 'x' && e.cancelable) e.preventDefault()
  }
  el.addEventListener('touchstart', ini, { passive: true })
  el.addEventListener('touchmove', mov, { passive: false })
  return () => { el.removeEventListener('touchstart', ini); el.removeEventListener('touchmove', mov) }
}
