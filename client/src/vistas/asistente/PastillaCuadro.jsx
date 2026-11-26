import { AnimatePresence, motion } from 'motion/react'
import { Grid3x3Icon } from 'lucide-react'
import { textoPaso } from '@/mapa/mallaEscala'
import { mecatesHumano } from '@/mapa/mecates'

/** «Cada cuadro: 20 m, 1 mecate»: cuánto mide el cuadro de la cuadrícula a escala (cambia sola con el zoom). La del
 *  lienzo completo (NuevaParcela) y la del básico (LienzoBasico) son esta. Va como hijo de un AnimatePresence. */
export function PastillaCuadro({ paso }) {
  return (
    <motion.span layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }}
      className="np-vidrio np-vidrio--desenfoque flex h-8 items-center gap-1.5 rounded-full px-3 font-medium text-xs">
      <Grid3x3Icon className="size-3.5 text-primary" />
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={paso} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="tabular-nums">
          Cada cuadro: {textoPaso(paso)}, {mecatesHumano(paso * paso)}
        </motion.span>
      </AnimatePresence>
    </motion.span>
  )
}
