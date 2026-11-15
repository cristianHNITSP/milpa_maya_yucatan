import { LiquidCursor, liquidTarget } from '@/components/devl/liquid-cursor'
import { cn } from '@/lib/utils'

/**
 * El énfasis líquido de devl (liquid-cursor sin gota): al señalar un elemento marcado,
 * el color se vierte en él y salta al siguiente con resorte ("el cuadrito" de las
 * cifras). El cursor es el normal. Lo mismo en todo SIMDES.
 *
 *   <Liquido className="grid …">
 *     <button {...objetivo} className={cn(CLASE_OBJETIVO, '…')}>…</button>
 *   </Liquido>
 *
 * La gota va DETRÁS del contenido: el elemento activo deja su fondo transparente
 * para que se vea, y su texto pasa al color sobre la gota.
 */
export const objetivo = liquidTarget
export const CLASE_OBJETIVO = 'transition-colors data-[liquid-active]:!bg-transparent [&[data-liquid-active]]:!border-transparent [&[data-liquid-active]_*]:!text-primary-foreground [&[data-liquid-active]_*]:!border-primary-foreground/30'

export function Liquido({ className, children, ...props }) {
  // Sin gota siguiendo al puntero (pedido): el énfasis se vierte solo en lo señalado, con el cursor normal.
  return <LiquidCursor gota={false} className={cn(className)} {...props}>{children}</LiquidCursor>
}
