import { LiquidCursor, liquidTarget } from '@/components/devl/liquid-cursor'
import { Odometer } from '@/components/devl/odometer'
import { PourProgress } from '@/components/devl/pour-progress'
import { SkeletonSweep, SkeletonSweepBlock } from '@/components/devl/skeleton-sweep'
import { cn } from '@/lib/utils'

/** La hojita de color de cada cifra (la serie a la que pertenece). */
export function Brote({ color = 'var(--primary)' }) {
  // Encima de la gota (celda activa) la hojita se pinta del color del texto: si no, desaparecía.
  return (
    <svg viewBox="0 0 16 16" className="size-3.5 shrink-0 group-data-[liquid-active]/cifra:[--brote:var(--primary-foreground)]" aria-hidden="true">
      <path d="M8 15 C8 10 8 7 8 6" stroke="var(--brote, color-mix(in srgb, var(--foreground) 45%, transparent))" strokeWidth="1.4" strokeLinecap="round" fill="none" />
      <path d="M8 8 C3 8 1.5 4.5 2 1.5 C6 1.5 8 4 8 8 Z" style={{ fill: `var(--brote, ${color})` }} />
      <path d="M8 9.5 C12.5 9.5 14.5 6.5 14 3.5 C10.2 3.6 8 6 8 9.5 Z" style={{ fill: `var(--brote, ${color})` }} opacity="0.75" />
    </svg>
  )
}

/**
 * Cifras como en Frida: cada celda es un botón; el cursor líquido de devl se
 * vierte en la que señalas y el texto cambia de tinta encima de la gota. El
 * número rueda (odómetro) y, si la cifra es una parte de un todo, un vaso
 * (pour-progress) se llena hasta ese porcentaje.
 * `cifras`: [{ etiqueta, valor, unidad, prefijo, decimales, nota, color, vaso, onClick }]
 * `cargando`: los números aún no llegan; en su lugar va una barra con el barrido de devl.
 */
export function Cifras({ cifras, columnas = 4, className, ancha, cargando = false }) {
  const cuadro = (
    <LiquidCursor gota={false} className={cn('@container overflow-hidden rounded-2xl border bg-card', className)} role="region" aria-label="Cifras">
      <div className={cn('grid h-full auto-rows-fr grid-cols-1 @[20rem]:grid-cols-2', columnas === 4 && '@3xl:grid-cols-4', columnas === 3 && '@3xl:grid-cols-3')}>
        {cifras.map((c) => {
          // Desde 100 000 se abrevia en palabras ("967.7 mil", "1.2 millones"): el número completo no
          // cabía en la celda. El completo va en el title y para lectores de pantalla.
          const grande = Math.abs(c.valor ?? 0) >= 100000
          // La palabra va a la unidad ("263.9" + "mil MXN"): dentro del odómetro el espacio se perdía.
          const [escala, palabra] = Math.abs(c.valor ?? 0) >= 1e6 ? [1e6, 'millones'] : [1e3, 'mil']
          const valor = grande ? (c.valor ?? 0) / escala : c.valor
          const unidad = grande ? [palabra, c.unidad].filter(Boolean).join(' ') : c.unidad
          const formato = grande ? { maximumFractionDigits: 1 } : { minimumFractionDigits: c.decimales ?? 0, maximumFractionDigits: c.decimales ?? 0 }
          return (
          <button key={c.etiqueta} type="button" onClick={c.onClick} {...liquidTarget}
            title={grande ? `${c.prefijo ?? ''}${Number(c.valor).toLocaleString('es-MX')}${c.unidad ? ` ${c.unidad}` : ''}` : undefined}
            className="@container/cifra group/cifra relative grid min-w-0 content-start gap-0.5 p-4 text-left shadow-[inset_-1px_-1px_0_var(--border)] outline-none transition-colors focus-visible:shadow-[inset_0_0_0_2px_var(--ring)] @3xl:p-5 [&[data-liquid-active]_:is(span,small,b)]:!text-primary-foreground">
            <span className={cn('flex items-center gap-1.5 text-muted-foreground text-xs transition-colors', c.vaso != null && 'pe-12')}><Brote color={c.color} />{c.etiqueta}</span>
            {/* El tamaño sigue al ancho de la celda (cqi) y la unidad baja de renglón si no cabe. */}
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-1 font-semibold text-[clamp(1.25rem,14cqi,1.875rem)] tracking-tight transition-colors">
              {cargando ? <SkeletonSweepBlock className="my-1 h-6 w-14 rounded-md" /> : <span className="whitespace-nowrap">{c.prefijo}<Odometer className="num" value={valor} locale="es-MX" format={formato} /></span>}
              {unidad && <small className="font-medium text-muted-foreground text-sm transition-colors">{unidad}</small>}
            </span>
            {c.nota && <span className="line-clamp-2 text-muted-foreground text-xs transition-colors">{c.nota}</span>}
            {c.vaso != null && (
              <span className="absolute top-3 right-3"><PourProgress className="!text-primary [&_.fill-muted]:!fill-[color-mix(in_srgb,var(--primary)_14%,var(--card))]" value={c.vaso} size={36} label={c.etiqueta} showValue={false} /></span>
            )}
          </button>
          )
        })}
      </div>
      {ancha}
    </LiquidCursor>
  )
  return cargando ? <SkeletonSweep aria-label="Trayendo tus cifras">{cuadro}</SkeletonSweep> : cuadro
}
