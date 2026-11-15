import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { LiquidProgress } from '@/components/devl/liquid-progress'
import { Hojita } from '@/simdes/Hojita'

const PASOS = ['Revisando tu cuenta', 'Trayendo tus parcelas', 'Abriendo tu panel']

/**
 * La espera entre el acceso y el panel (lo que baja el código de las pantallas).
 * Es el aviso de carga de App.jsx mientras llega MainTabs: Hojita y la barra
 * líquida avanzan por pasos y se quedan en el último hasta que el panel abre.
 */
export default function Abriendo() {
  const [paso, setPaso] = useState(0)
  useEffect(() => {
    const t = [setTimeout(() => setPaso(1), 700), setTimeout(() => setPaso(2), 1500)]
    return () => t.forEach(clearTimeout)
  }, [])
  return (
    <div role="status" aria-live="polite" className="sd grid h-full place-items-center bg-background p-6">
      <div className="grid w-full max-w-xs justify-items-center gap-5 text-center">
        <Hojita tam={104} animo={paso === 1 ? 'pensativo' : 'feliz'} />
        <div className="grid w-full gap-2">
          <AnimatePresence mode="wait" initial={false}>
            <motion.p key={paso} className="font-medium" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>{PASOS[paso]}</motion.p>
          </AnimatePresence>
          <LiquidProgress value={[30, 65, 90][paso]} aria-label="Abriendo SIMDES" />
        </div>
      </div>
    </div>
  )
}
