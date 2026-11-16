/**
 * Una tarjeta flotante del mapa que cambia de alto (otra parcela, llega el cálculo de su riego) CRECE
 * o se encoge con el resorte de la app; su contenido ya está en su tamaño final y solo se va
 * descubriendo (no se escala). `caja`: lo que se anima (el globo); `interior`: un bloque con el alto
 * natural del contenido. Solo el alto: el ancho de las tarjetas es fijo y animarlo movería al interior.
 * Devuelve cómo dejar de observar.
 */
export function crecerConResorte(caja, interior) {
  let previo = 0
  const ro = new ResizeObserver(() => {
    const h = interior.offsetHeight, antes = previo
    previo = h // 0 = desmontada: la siguiente vez entra con su propia animación, sin crecer desde 0
    if (!antes || !h || Math.abs(antes - h) < 2 || !caja.isConnected) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('sin-movimiento')) return
    const H = caja.offsetHeight
    caja.__crece?.cancel()
    caja.__crece = caja.animate([{ height: `${H - h + antes}px`, overflow: 'hidden' }, { height: `${H}px`, overflow: 'hidden' }],
      { duration: 560, easing: getComputedStyle(caja).getPropertyValue('--resorte').trim() || 'ease-out' })
  })
  ro.observe(interior)
  return () => { ro.disconnect(); caja.__crece?.cancel() }
}
