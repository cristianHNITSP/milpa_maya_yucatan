import { useSyncExternalStore } from 'react'

/**
 * Cuánto creció la letra de la app (Preferencias → Tamaño de texto cambia el
 * font-size de <html>): 1 a 100 %, 1.4 a 140 %. Lo usan las piezas que se
 * miden en píxeles (el interruptor de devl, el cajón del teléfono) para crecer
 * junto con el texto en lugar de quedarse chicas o cortar el contenido.
 *
 * El font-size de <html> se anima (index.css), así que no basta leerlo al cambiar
 * el atributo: se mediría el valor viejo. Una sola sonda fija de `width: 1rem`,
 * observada por un solo ResizeObserver, sigue la letra cuadro a cuadro y todos
 * los que usan el hook se mueven con ella.
 */
let sonda = null
let k = 1
const oyentes = new Set()

function iniciar() {
  sonda = document.createElement('span')
  sonda.setAttribute('aria-hidden', 'true')
  sonda.style.cssText = 'position:fixed;left:-9999px;top:0;width:1rem;height:0;visibility:hidden;pointer-events:none'
  document.body.appendChild(sonda)
  const leer = () => {
    const nuevo = sonda.getBoundingClientRect().width / 16 || 1
    if (nuevo === k) return
    k = nuevo
    oyentes.forEach((f) => f())
  }
  new ResizeObserver(leer).observe(sonda)
  leer()
}

function suscribir(f) {
  if (!sonda) iniciar()
  oyentes.add(f)
  return () => oyentes.delete(f)
}

const instantanea = () => k
const servidor = () => 1

export function useEscalaTexto() {
  return useSyncExternalStore(suscribir, instantanea, servidor)
}
