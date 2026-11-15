import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { DripLoader } from '@/components/devl/drip-loaders'
import { cn } from '@/lib/utils'
import { Hojita } from './Hojita'

/**
 * La espera: solo Hojita pensativa y lo que se abre (la gota de devl al lado confundía; pedido).
 * Antes había una barra que «avanzaba» sola sin saber cuánto faltaba.
 *
 * Solo aparece si la espera pasa de 250 ms: lo que llega rápido no hace parpadear la pantalla
 * (Hojita asomándose un instante y desapareciendo era el «parpadeo» del teléfono).
 *
 * `entera`: ocupa la pantalla (la sesión, el primer arranque). Sin ella, el
 * área de contenido de la hoja (una pantalla que baja su código).
 */
export function Carga({ texto = 'Abriendo', entera = false }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => { const t = setTimeout(() => setVisible(true), 250); return () => clearTimeout(t) }, [])
  // Al irse, marca su contenedor: lo que entra en su lugar (el contenido de verdad) llega con un
  // fundido corto en vez de reemplazar a Hojita de golpe (index.css, .tras-carga).
  const caja = useRef(null)
  useLayoutEffect(() => {
    const padre = caja.current?.parentElement
    return () => {
      if (!padre?.isConnected) return
      padre.classList.add('tras-carga')
      setTimeout(() => padre.classList.remove('tras-carga'), 450)
    }
  }, [])
  return (
    // El hueco se reserva desde el principio (nada salta de lugar cuando aparece o se va).
    <div ref={caja} role="status" aria-live="polite" aria-label={texto}
      className={cn('grid place-items-center bg-background p-6', entera ? 'h-dvh' : 'h-full min-h-[min(420px,60vh)]')}>
      {visible && (
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          className="grid w-full max-w-xs justify-items-center gap-3 text-center">
          <Hojita animo="pensativo" tam={entera ? 96 : 72} />
          <p className="font-medium text-muted-foreground text-sm">{texto}…</p>
        </motion.div>
      )}
    </div>
  )
}

/** La gota chica de devl en lugar de un círculo que gira (botones, búsquedas, filas que cargan). */
export function Gotita({ className, label = 'Cargando' }) {
  return <DripLoader variant="split" size={20} label={label} siempre className={cn('text-current', className)} />
}
