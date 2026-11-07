import { useEffect, useState } from 'react'

/**
 * Cuánto creció la letra de la app (Preferencias → Tamaño de texto cambia el
 * font-size de <html>): 1 a 100 %, 1.4 a 140 %. Lo usan las piezas que se
 * miden en píxeles (el interruptor de devl, el cajón del teléfono) para crecer
 * junto con el texto en lugar de quedarse chicas o cortar el contenido.
 */
const leer = () => (typeof document === 'undefined' ? 1 : (Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16)

export function useEscalaTexto() {
  const [k, setK] = useState(leer)
  useEffect(() => {
    const o = new MutationObserver(() => setK(leer()))
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] })
    return () => o.disconnect()
  }, [])
  return k
}
