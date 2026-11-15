import { motion } from 'motion/react'
import { cn } from '@/lib/utils'
import { PASOS } from '@/lib/estadoParcela'

/**
 * El camino de una parcela en una tira: cinco tramos (trazar → pozo → calcular
 * → guardar → documento), los hechos llenos, el que sigue latiendo. Ocupa un
 * renglón; reemplaza a la maceta grande, que se comía media pantalla.
 * `etapa`: 0–4 (la de lib/estadoParcela.js).
 */
// `calmo`: lo hecho en gris y solo el tramo que sigue con color (ámbar si `pide`): en una
// lista de tarjetas, los ojos van a lo que falta y no a cinco barras verdes iguales.
export function PasosMini({ etapa, className, conTexto = true, calmo = false, pide = false }) {
  const hechos = etapa + 1
  const sigue = hechos < PASOS.length ? PASOS[hechos] : null
  return (
    <div className={cn('grid gap-1.5', className)}>
      <div className="flex gap-1" role="img" aria-label={`Paso ${hechos} de ${PASOS.length}${sigue ? `; sigue: ${sigue.toLowerCase()}` : ''}`}>
        {PASOS.map((t, k) => (
          <span key={t} title={t} className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-muted in-data-[liquid-active]:bg-primary-foreground/25">
            {k < hechos && <motion.span className={cn('absolute inset-0 rounded-full in-data-[liquid-active]:bg-primary-foreground', calmo ? 'bg-foreground/25' : 'bg-primary')} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} style={{ originX: 0 }} transition={{ delay: k * 0.06, type: 'spring', stiffness: 260, damping: 30 }} />}
            {k === hechos && <span className={cn('absolute inset-0 animate-pulse rounded-full motion-reduce:animate-none in-data-[liquid-active]:bg-primary-foreground/50', pide ? 'bg-warning/70' : calmo ? 'bg-primary/60' : 'bg-primary/35')} />}
          </span>
        ))}
      </div>
      {conTexto && (
        <p className="text-muted-foreground text-xs">
          <b className="num font-semibold text-foreground">Paso {hechos} de {PASOS.length}</b>
          {sigue ? <> · sigue: {sigue.toLowerCase()}</> : <> · completo</>}
        </p>
      )}
    </div>
  )
}
