import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'

const PUNTOS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO']

/**
 * Mientras se gira o se inclina el mapa (dos dedos, clic derecho, la brújula), una pastilla arriba
 * al centro dice cuántos grados y hacia dónde: «45° NE · 30° inclinado». Se apaga sola al soltar.
 * Lee el mapa por eventos (no re-renderiza el mapa); `mapa` es una función que lo devuelve.
 */
export function IndicadorGiro({ mapa, className }) {
  const [txt, setTxt] = useState(null)
  const apagar = useRef(0)
  useEffect(() => {
    let m = null, intento = 0
    const poner = () => {
      const g = Math.round(((m.getBearing() % 360) + 360) % 360), i = Math.round(m.getPitch())
      setTxt(`${g}° ${PUNTOS[Math.round(g / 45) % 8]} · ${i < 1 ? 'plano' : `${i}° inclinado`}`)
      clearTimeout(apagar.current)
      apagar.current = setTimeout(() => setTxt(null), 1100)
    }
    // Solo lo que hace la PERSONA (originalEvent): los vuelos de la app no lo prenden.
    const alGirar = (e) => { if (e.originalEvent || e.simdesBrujula) poner() }
    const enganchar = () => {
      m = mapa()
      if (!m) { intento = setTimeout(enganchar, 300); return }
      m.on('rotate', alGirar); m.on('pitch', alGirar)
    }
    enganchar()
    return () => { clearTimeout(intento); clearTimeout(apagar.current); m?.off('rotate', alGirar); m?.off('pitch', alGirar) }
  }, [mapa])
  return (
    <AnimatePresence>
      {txt && (
        <motion.div key="giro" role="status" initial={{ opacity: 0, y: -6, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.96 }} transition={{ duration: 0.16 }}
          className={`pointer-events-none rounded-full border bg-card/95 px-3 py-1.5 font-medium text-xs tabular-nums shadow-sm ${className ?? ''}`}>
          {txt}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
