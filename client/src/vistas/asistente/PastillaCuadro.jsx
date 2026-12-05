import { AnimatePresence, motion } from 'motion/react'
import { Grid3x3Icon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { textoPaso } from '@/mapa/mallaEscala'
import { mecatesHumano } from '@/mapa/mecates'

/** El número y su unidad van pegados con espacio duro («5 km», «62,500 mecates»): el renglón nunca los separa. */
const pegar = (t) => t.replace(/(\d)\s(?=\p{L})/gu, '$1\u00a0')

/** «Cada cuadro: 20 m, 1 mecate»: cuánto mide el cuadro de la cuadrícula a escala (cambia sola con el zoom). La del
 *  lienzo completo (NuevaParcela) y la del básico (LienzoBasico) son esta. Va como hijo de un AnimatePresence.
 *  Sola pinta su propio vidrio; con `unido` (dentro de un GrupoLiquido) NO: la superficie es del grupo y la pastilla
 *  solo se anuncia con data-liquido, y reserva a la derecha el radio de su extremo (1.25rem, el de liquido.js) para que
 *  el texto no pise la curva del cuello hacia el ^. Alto mínimo en rem, y el texto se parte por palabras en vez de recortarse. */
export function PastillaCuadro({ paso, unido = false, className }) {
  return (
    <motion.span {...(unido
      ? { 'data-liquido': '', initial: { opacity: 0, scale: 0.6 }, animate: { opacity: 1, scale: 1 }, exit: { opacity: 0, scale: 0.6 } }
      : { layout: true, initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: 6 } })}
      className={cn('flex min-h-8 items-center gap-1.5 rounded-full px-3 py-1 font-medium text-xs leading-tight', !unido && 'np-vidrio np-vidrio--desenfoque', unido && '@container origin-right pe-5', className)}>
      <Grid3x3Icon className="size-3.5 shrink-0 text-primary" />
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={paso} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="min-w-0 tabular-nums">
          {/* Con la pastilla angosta (<15rem) el prefijo se oculta a la vista y queda la rejilla; el texto completo sigue para el lector de pantalla. */}
          <span className="@max-[15rem]:sr-only">Cada cuadro: </span>{pegar(textoPaso(paso))}, {pegar(mecatesHumano(paso * paso))}
        </motion.span>
      </AnimatePresence>
    </motion.span>
  )
}
