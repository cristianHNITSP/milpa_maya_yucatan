import { motion } from 'motion/react'
import { cn } from '@/lib/utils'

export const ent = (i) => ({ initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.5, delay: i * 0.05, ease: [0.22, 1, 0.36, 1] } })

/** Una pieza del mosaico: arriba lo que se encontró (el titular) y debajo qué es el dato. */
export function Tarjeta({ titulo, nota, extra, children, className, i = 0 }) {
  return (
    <motion.section {...ent(i)} className={cn('@container flex min-w-0 flex-col rounded-2xl border bg-card p-4 @xl:p-5', className)}>
      {(titulo || extra) && (
        <header className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0"><h2 className="font-medium text-[15px] leading-snug">{titulo}</h2>{nota && <p className="mt-0.5 text-muted-foreground text-xs">{nota}</p>}</div>
          {extra}
        </header>
      )}
      {children}
    </motion.section>
  )
}

/** Paginado por desplazamiento (offset): anterior, páginas y siguiente. */
export function Paginador({ pagina, paginas, onCambio }) {
  if (paginas < 2) return null
  const b = 'grid h-9 min-w-9 place-items-center rounded-lg px-2 text-sm tabular-nums transition-colors disabled:opacity-40'
  return (
    <nav aria-label="Páginas" className="flex items-center justify-center gap-1">
      <button type="button" className={cn(b, 'hover:bg-accent')} disabled={pagina === 1} onClick={() => onCambio(pagina - 1)} aria-label="Anterior">‹</button>
      {Array.from({ length: paginas }, (_, k) => k + 1).map((n) => (
        <button key={n} type="button" onClick={() => onCambio(n)} aria-current={n === pagina ? 'page' : undefined}
          className={cn(b, 'relative', n === pagina ? 'text-primary-foreground' : 'hover:bg-accent')}>
          {n === pagina && <motion.span layoutId="pagina-activa" className="absolute inset-0 rounded-lg bg-primary" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
          <span className="relative">{n}</span>
        </button>
      ))}
      <button type="button" className={cn(b, 'hover:bg-accent')} disabled={pagina === paginas} onClick={() => onCambio(pagina + 1)} aria-label="Siguiente">›</button>
    </nav>
  )
}
