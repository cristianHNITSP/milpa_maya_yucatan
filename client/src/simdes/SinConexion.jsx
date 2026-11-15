import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { XIcon } from 'lucide-react'
import { Unplugged } from '@/components/devl/unplugged'

/**
 * Sin internet: el enchufe de devl (unplugged) sale abajo a la derecha. Lo
 * marcado en el mapa se guarda en el teléfono y se sube al volver; cuando
 * vuelve la red, el enchufe entra solo, dice que ya se subió y se va.
 * En la previa: `?sin-red` en la dirección lo enseña sin desconectarse.
 */
export function SinConexion() {
  const forzado = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sin-red')
  const [enLinea, setEnLinea] = useState(() => !forzado && navigator.onLine)
  const [visible, setVisible] = useState(!enLinea)
  useEffect(() => {
    const on = () => { setEnLinea(true); setTimeout(() => setVisible(false), 2600) }
    const off = () => { setEnLinea(false); setVisible(true) }
    addEventListener('online', on); addEventListener('offline', off)
    return () => { removeEventListener('online', on); removeEventListener('offline', off) }
  }, [])
  return (
    <AnimatePresence>
      {visible && (
        <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          className="fixed right-3 bottom-[max(96px,env(safe-area-inset-bottom))] z-50 w-[min(320px,calc(100vw-24px))] md:bottom-4">
          <button type="button" onClick={() => setVisible(false)} aria-label="Ocultar el aviso" className="absolute top-2 right-2 z-10 grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-accent"><XIcon className="size-4" /></button>
          <Unplugged hue="simdes" status={enLinea ? 'online' : undefined}
            onReconnect={() => { if (navigator.onLine && !forzado) setEnLinea(true) }}
            title="Sin internet" description="Lo que marques en el mapa se guarda en este teléfono y se sube cuando vuelva la señal."
            onlineTitle="Ya hay internet" onlineDescription="Tus parcelas ya se subieron. Sigue donde te quedaste."
            actionLabel="Reconectar" />
        </motion.div>
      )}
    </AnimatePresence>
  )
}
