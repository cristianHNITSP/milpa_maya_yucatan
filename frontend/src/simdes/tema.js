import { flushSync } from 'react-dom'

/**
 * Cambio de tema líquido: el tema nuevo se DERRAMA desde donde tocaste, como
 * una gota que crece con la orilla temblando (no un círculo perfecto como el
 * de Frida) y se asienta al cubrir la pantalla. La forma se calcula aquí y se
 * anima como clip-path del `::view-transition-new(root)`. Sin View
 * Transitions o con reducir movimiento, cambia al instante.
 */
let ultimo = null
if (typeof window !== 'undefined') addEventListener('pointerdown', (e) => { ultimo = { x: e.clientX, y: e.clientY } }, { capture: true })

const PUNTOS = 14
/** Una gota: contorno cerrado de PUNTOS puntos con el radio ondulando (Catmull-Rom a Bézier). */
function gota(cx, cy, r, fase, amp) {
  const p = Array.from({ length: PUNTOS }, (_, i) => {
    const a = (i / PUNTOS) * Math.PI * 2
    const k = 1 + amp * (0.6 * Math.sin(i * 3 + fase) + 0.4 * Math.sin(i * 5 - fase * 1.7))
    return [cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k]
  })
  let d = `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}`
  for (let i = 0; i < PUNTOS; i++) {
    const p0 = p[(i - 1 + PUNTOS) % PUNTOS], p1 = p[i], p2 = p[(i + 1) % PUNTOS], p3 = p[(i + 2) % PUNTOS]
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += ` C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`
  }
  return `${d} Z`
}

export function cambiarTema(oscuroNuevo, aplicar) {
  const html = document.documentElement
  const reducir = matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.classList.contains('ax-reduce-motion')
  if (!document.startViewTransition || reducir) { aplicar(); return }
  const { x, y } = ultimo ?? { x: innerWidth - 90, y: 36 }
  html.style.setProperty('--tema-x', `${x}px`); html.style.setProperty('--tema-y', `${y}px`)
  html.classList.add(oscuroNuevo ? 'anochece' : 'amanece', 'sin-transicion')
  const t = document.startViewTransition(() => flushSync(aplicar))
  t.ready.then(() => {
    const R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) * 1.18
    const N = 30, cuadros = []
    for (let k = 0; k <= N; k++) {
      const p = k / N
      // Sale como un chorro y frena al llenar; la orilla tiembla mucho al
      // principio y casi nada al final (se asienta).
      const e = 1 - (1 - p) ** 3
      cuadros.push({ clipPath: `path('${gota(x, y, Math.max(1, R * e), p * 7, 0.16 * (1 - p) ** 1.5 + 0.01)}')` })
    }
    html.animate(cuadros, { duration: 820, easing: 'linear', fill: 'both', pseudoElement: '::view-transition-new(root)' })
    // La vista de antes se apaga (o se aclara) un poco mientras la cubren.
    html.animate([{ filter: 'none' }, { filter: `brightness(${oscuroNuevo ? 0.82 : 1.08})` }], { duration: 820, easing: 'ease-in', fill: 'both', pseudoElement: '::view-transition-old(root)' })
  })
  t.finished.finally(() => {
    html.classList.remove('anochece', 'amanece')
    requestAnimationFrame(() => html.classList.remove('sin-transicion'))
  })
}
