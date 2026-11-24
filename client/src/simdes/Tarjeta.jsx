import { motion } from 'motion/react'
import { cn } from '@/lib/utils'
import { resortes } from '@/lib/resortes'

export const ent = (i) => ({ initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.5, delay: i * 0.05, ease: [0.22, 1, 0.36, 1] } })

/** Una pieza del mosaico: arriba lo que se encontró (el titular) y debajo qué es el dato. */
export function Tarjeta({ titulo, nota, extra, children, className, i = 0 }) {
  return (
    <motion.section {...ent(i)} className={cn('@container flex min-w-0 flex-col rounded-2xl border bg-card p-4 @xl:p-5', className)}>
      {(titulo || extra) && (
        // Con controles a la derecha y poco ancho, los controles bajan a su renglón (el título no se exprime).
        <header className="mb-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="min-w-[min(100%,14rem)] flex-1"><h2 className="font-medium text-[15px] leading-snug">{titulo}</h2>{nota && <p className="mt-0.5 text-muted-foreground text-xs">{nota}</p>}</div>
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
      {/* La primera, la última y las vecinas de la actual: con 40 páginas no se desborda. */}
      {Array.from({ length: paginas }, (_, k) => k + 1).filter((n) => n === 1 || n === paginas || Math.abs(n - pagina) <= 1).flatMap((n, k, v) => [
        k > 0 && n - v[k - 1] > 1 && <span key={`…${n}`} aria-hidden className="grid h-9 w-5 place-items-center text-muted-foreground text-sm">…</span>,
        <button key={n} type="button" onClick={() => onCambio(n)} aria-current={n === pagina ? 'page' : undefined}
          className={cn(b, 'relative', n === pagina ? 'text-primary-foreground' : 'hover:bg-accent')}>
          {n === pagina && <motion.span layoutId="pagina-activa" className="absolute inset-0 rounded-lg bg-primary" transition={resortes.vivo} />}
          <span className="relative">{n}</span>
        </button>,
      ])}
      <button type="button" className={cn(b, 'hover:bg-accent')} disabled={pagina === paginas} onClick={() => onCambio(pagina + 1)} aria-label="Siguiente">›</button>
    </nav>
  )
}
