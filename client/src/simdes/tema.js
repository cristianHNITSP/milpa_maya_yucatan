import { flushSync } from 'react-dom'

/**
 * Cambio de tema: el tema nuevo se derrama desde donde tocaste, como un círculo que crece con
 * clip-path sobre `::view-transition-new(root)`. Sin View Transitions o con reducir movimiento,
 * cambia al instante.
 */
let ultimo = null
if (typeof window !== 'undefined') addEventListener('pointerdown', (e) => { ultimo = { x: e.clientX, y: e.clientY } }, { capture: true })

export function cambiarTema(oscuroNuevo, aplicar) {
  const html = document.documentElement
  const reducir = matchMedia('(prefers-reduced-motion: reduce)').matches || html.classList.contains('sin-movimiento')
  if (!document.startViewTransition || reducir) { aplicar(); return }
  const { x, y } = ultimo ?? { x: innerWidth - 90, y: 36 }
  html.style.setProperty('--tema-x', `${x}px`); html.style.setProperty('--tema-y', `${y}px`)
  html.classList.add(oscuroNuevo ? 'anochece' : 'amanece', 'sin-transicion')
  const t = document.startViewTransition(() => flushSync(aplicar))
  t.ready.then(() => {
    // Un círculo limpio que crece desde el botón en 380 ms. La gota de borde ondulado (30 cuadros de clip-path) y el
    // filtro sobre la vista vieja iban a 15 cuadros por segundo sin aceleración; así va a 30 (medido, 26-nov).
    const R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
    html.animate([{ clipPath: `circle(1px at ${x}px ${y}px)` }, { clipPath: `circle(${R}px at ${x}px ${y}px)` }],
      { duration: 380, easing: 'cubic-bezier(.22,.8,.25,1)', fill: 'both', pseudoElement: '::view-transition-new(root)' })
  })
  t.finished.finally(() => {
    html.classList.remove('anochece', 'amanece')
    requestAnimationFrame(() => html.classList.remove('sin-transicion'))
  })
}
