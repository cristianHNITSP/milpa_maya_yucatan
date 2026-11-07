import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeftIcon, DownloadIcon, MapIcon } from 'lucide-react'
import { DropletButton } from '@/components/devl/droplet-button'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { PlantProgress } from '@/components/devl/plant-progress'
import { cn } from '@/lib/utils'
import { ESTADO_PARCELA, PARCELAS } from '@/simdes/datos'
import { CuerpoDetalle } from './DetalleParcela'

/** El croquis de la parcela: su forma, los surcos dentro y el pozo. */
function Croquis({ p, grande }) {
  const id = `c-${p.id}-${grande ? 'g' : 'c'}`
  return (
    <svg viewBox="-10 -10 120 120" className="size-full" aria-hidden="true">
      <defs><clipPath id={id}><path d={p.forma} /></clipPath></defs>
      <path d={p.forma} fill="color-mix(in srgb, var(--chart-1) 14%, var(--card))" stroke={p.kwp ? 'var(--chart-1)' : 'var(--chart-3)'} strokeWidth="1.6" strokeLinejoin="round" />
      <g clipPath={`url(#${id})`}>
        {Array.from({ length: 16 }, (_, k) => <path key={k} d={`M-20 ${k * 8} L130 ${k * 8 - 22}`} stroke="color-mix(in srgb, var(--chart-1) 45%, transparent)" strokeWidth="0.7" className="transition-transform duration-1000 group-hover/pc:translate-x-1.5" />)}
      </g>
      <circle cx="14" cy="18" r="3.4" fill="var(--agua)" />
      <circle cx="14" cy="18" r="3.4" fill="none" stroke="var(--agua)" strokeWidth="1.4" className="origin-[14px_18px] animate-ping" />
    </svg>
  )
}

/**
 * Mis parcelas: tarjetas chicas de 3 en 3, todas del mismo tamaño (como las
 * de la app). Al tocar una, la tarjeta CRECE hasta el detalle (el mismo
 * elemento, con layoutId de motion: la idea del lift-to-open de devl) y al
 * volver se encoge a su lugar.
 */
export default function Parcelas({ movil, abierta, setAbierta }) {
  const [filtro, setFiltro] = useState('todas')
  const lista = PARCELAS.filter((p) => filtro === 'todas' || (filtro === 'listas' ? p.kwp : !p.kwp))
  const sel = PARCELAS.find((p) => p.id === abierta)
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') setAbierta(null) }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [setAbierta])

  return (
    <div className="relative min-h-full">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 @3xl:px-6">
        <p className="text-muted-foreground text-sm"><span className="num font-medium text-foreground">{PARCELAS.length}</span> parcelas, <span className="num font-medium text-foreground">{PARCELAS.filter((p) => p.kwp).length}</span> con propuesta</p>
        <LiquidSegments size="sm" aria-label="Filtrar parcelas" value={filtro} onValueChange={setFiltro}
          options={[{ value: 'todas', label: 'Todas', count: PARCELAS.length }, { value: 'listas', label: 'Con propuesta' }, { value: 'borradores', label: 'Borradores' }]} />
      </div>

      <motion.ul layout className="grid grid-cols-1 gap-3 p-3 @xl:grid-cols-2 @xl:p-4 @3xl:p-6 @4xl:grid-cols-3">
        <AnimatePresence initial={false} mode="popLayout">
          {lista.map((p, i) => (
            <motion.li key={p.id} layout initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32, delay: i * 0.03 }}>
              {/* El mismo layoutId que el detalle: crece desde aquí y regresa aquí */}
              <motion.button layoutId={`parcela-${p.id}`} type="button" onClick={() => setAbierta(p.id)}
                className="group/pc flex w-full items-center gap-3 rounded-2xl border bg-card p-3 text-left transition-shadow hover:shadow-md/5"
                style={{ borderRadius: 16 }}>
                <motion.span layoutId={`croquis-${p.id}`} className="grid size-[72px] shrink-0 place-items-center rounded-xl bg-[color-mix(in_srgb,var(--success)_9%,var(--background))] p-1.5">
                  <Croquis p={p} />
                </motion.span>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="flex items-center gap-1.5">
                    <span className={cn('size-1.5 rounded-full', p.kwp ? 'bg-success' : 'bg-warning')} />
                    <span className="truncate text-muted-foreground text-xs">{p.lugar} · {ESTADO_PARCELA[p.estado].label}</span>
                  </span>
                  <b className="truncate font-medium">{p.nombre}</b>
                  <span className="truncate text-muted-foreground text-xs">{p.cultivo}</span>
                  <span className="num mt-0.5 text-sm">{p.ha} ha{p.kwp ? <span className="text-muted-foreground">  ·  {p.kwp} kWp</span> : null}</span>
                </span>
              </motion.button>
            </motion.li>
          ))}
        </AnimatePresence>
      </motion.ul>

      <AnimatePresence>
        {sel && <Detalle key={sel.id} p={sel} movil={movil} onCerrar={() => setAbierta(null)} />}
      </AnimatePresence>
    </div>
  )
}

function Detalle({ p, onCerrar, movil }) {
  return (
    <motion.div className={cn('inset-0 z-30', movil ? 'fixed' : 'absolute')} initial={{ opacity: 1 }} exit={{ opacity: 1 }}>
      <motion.div className="absolute inset-0 bg-black/20" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onCerrar} />
      <motion.article layoutId={`parcela-${p.id}`} style={{ borderRadius: movil ? 0 : 20 }}
        drag={movil ? 'y' : false} dragDirectionLock dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.6 }}
        onDragEnd={(_, i) => { if (i.offset.y > 120 || i.velocity.y > 600) onCerrar() }}
        className={cn('@container absolute inset-0 overflow-y-auto overflow-x-hidden bg-background', !movil && 'inset-3')} transition={{ type: 'spring', stiffness: 300, damping: 32 }}>
        {movil && <span aria-hidden="true" className="absolute top-2 left-1/2 z-10 h-1 w-10 -translate-x-1/2 rounded-full bg-foreground/25" />}
        <CuerpoDetalle p={p} Croquis={Croquis} onCerrar={onCerrar} irMapa={() => { location.hash = '/mapa' }} />
      </motion.article>
    </motion.div>
  )
}
