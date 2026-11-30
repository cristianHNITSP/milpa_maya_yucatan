import { useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { cn } from '@/lib/utils'
import { LiquidSlider } from '@/components/devl/liquid-slider'

/**
 * La curva de Kc de un cultivo (FAO-56, cuatro etapas), como gráfica X-Y:
 * X son los días del ciclo y Y el Kc. Las tres manijas (inicial, media y
 * final) se ARRASTRAN sobre la gráfica, con el dedo o el ratón, y con las
 * flechas del teclado. La curva de antes queda punteada debajo.
 */
const W = 640, H = 260, M = { l: 40, r: 16, t: 18, b: 34 }, YMAX = 1.4
const ETAPAS = ['Inicial', 'Desarrollo', 'Media', 'Final']

export const puntosKc = (c, kc) => {
  const [d1, d2, d3, d4] = c.etapas
  return [[0, kc.ini], [d1, kc.ini], [d1 + d2, kc.med], [d1 + d2 + d3, kc.med], [d1 + d2 + d3 + d4, kc.fin]]
}
/** Kc promedio del ciclo (área bajo la curva entre días): mueve el agua total. */
export const kcPromedio = (c, kc) => {
  const p = puntosKc(c, kc)
  let a = 0
  for (let i = 1; i < p.length; i++) a += ((p[i][1] + p[i - 1][1]) / 2) * (p[i][0] - p[i - 1][0])
  return a / p[p.length - 1][0]
}
const kcEnDia = (c, kc, dia) => {
  const p = puntosKc(c, kc)
  for (let i = 1; i < p.length; i++) if (dia <= p[i][0]) { const t = (dia - p[i - 1][0]) / (p[i][0] - p[i - 1][0] || 1); return p[i - 1][1] + t * (p[i][1] - p[i - 1][1]) }
  return kc.fin
}

export function CurvaKc({ c, kc, antes, onCambio, resaltar }) {
  const ref = useRef(null)
  const [hover, setHover] = useState(null)
  const [arrastra, setArrastra] = useState(null)
  const ciclo = c.ciclo
  const x = (d) => M.l + (d / ciclo) * (W - M.l - M.r)
  const y = (k) => M.t + (1 - k / YMAX) * (H - M.t - M.b)
  const linea = (k) => puntosKc(c, k).map(([d, v], i) => `${i ? 'L' : 'M'}${x(d).toFixed(1)} ${y(v).toFixed(1)}`).join(' ')
  const [d1, d2, d3] = c.etapas
  const manijas = [['ini', d1 / 2, 'Kc inicial'], ['med', d1 + d2 + d3 / 2, 'Kc medio'], ['fin', ciclo, 'Kc final']]
  const aSvg = (e) => {
    const r = ref.current.getBoundingClientRect()
    return { px: ((e.clientX - r.left) / r.width) * W, py: ((e.clientY - r.top) / r.height) * H }
  }
  const mover = (e) => {
    const { px, py } = aSvg(e)
    const dia = Math.max(0, Math.min(ciclo, ((px - M.l) / (W - M.l - M.r)) * ciclo))
    setHover(dia)
    if (arrastra) {
      const v = Math.round(Math.max(0.1, Math.min(YMAX, (1 - (py - M.t) / (H - M.t - M.b)) * YMAX)) * 20) / 20
      onCambio({ ...kc, [arrastra]: v })
    }
  }
  const etapaDe = (dia) => { let s = 0; for (let i = 0; i < 4; i++) { s += c.etapas[i]; if (dia <= s) return ETAPAS[i] } return ETAPAS[3] }
  let acum = 0
  return (
    <div className="relative">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full touch-none select-none overflow-visible" role="group" aria-label={`Curva de Kc de ${c.nombre}`}
        onPointerMove={mover} onPointerLeave={() => { setHover(null) }} onPointerUp={() => setArrastra(null)}>
        {/* Las cuatro etapas del ciclo, como bandas */}
        {c.etapas.map((d, i) => {
          const a = acum; acum += d
          return (
            <g key={i}>
              <rect x={x(a)} y={M.t} width={x(acum) - x(a)} height={H - M.t - M.b} fill={i % 2 ? 'color-mix(in srgb, var(--chart-1) 5%, transparent)' : 'transparent'} />
              <text x={(x(a) + x(acum)) / 2} y={H - 6} textAnchor="middle" className="fill-muted-foreground text-[11px]">{ETAPAS[i]} · {d} d</text>
            </g>
          )
        })}
        {[0, 0.35, 0.7, 1.05, 1.4].map((v) => (
          <g key={v}>
            <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} stroke="var(--border)" strokeDasharray={v ? '3 4' : undefined} />
            <text x={M.l - 8} y={y(v) + 4} textAnchor="end" className="num fill-muted-foreground text-[11px]">{v.toFixed(2)}</text>
          </g>
        ))}
        <path d={`${linea(kc)} L${x(ciclo)} ${y(0)} L${x(0)} ${y(0)} Z`} fill="color-mix(in srgb, var(--chart-1) 14%, transparent)" />
        <path d={linea(antes)} fill="none" stroke="var(--muted-foreground)" strokeWidth="1.5" strokeDasharray="4 4" opacity="0.7" />
        <motion.path d={linea(kc)} initial={false} animate={{ d: linea(kc) }} transition={{ type: 'spring', stiffness: 300, damping: 30 }} fill="none" stroke="var(--chart-1)" strokeWidth="2.5" strokeLinejoin="round" />
        {hover != null && !arrastra && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={M.t} y2={H - M.b} stroke="var(--foreground)" strokeOpacity="0.25" />
            <circle cx={x(hover)} cy={y(kcEnDia(c, kc, hover))} r="4" fill="var(--background)" stroke="var(--chart-1)" strokeWidth="2" />
          </g>
        )}
        {manijas.map(([k, dia, nombre]) => (
          <g key={k} role="slider" tabIndex={0} aria-label={nombre} aria-valuemin={0.1} aria-valuemax={YMAX} aria-valuenow={kc[k]}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); setArrastra(k) }}
            onKeyDown={(e) => { const s = e.key === 'ArrowUp' ? 0.05 : e.key === 'ArrowDown' ? -0.05 : 0; if (s) { e.preventDefault(); onCambio({ ...kc, [k]: Math.round(Math.max(0.1, Math.min(YMAX, kc[k] + s)) * 20) / 20 }) } }}
            className="cursor-ns-resize outline-none [&:focus-visible>circle:last-child]:stroke-ring">
            <circle cx={x(dia)} cy={y(kc[k])} r="18" fill="transparent" />
            <motion.circle cx={x(dia)} initial={false} animate={{ cy: y(kc[k]), r: arrastra === k || resaltar === k ? 9.5 : 7 }} transition={{ type: 'spring', stiffness: 500, damping: 30 }}
              fill="var(--background)" stroke="var(--chart-1)" strokeWidth="3" />
          </g>
        ))}
      </svg>
      <AnimatePresence>
        {hover != null && (
          <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className={cn('pointer-events-none absolute top-1 rounded-lg border bg-popover px-2.5 py-1.5 text-xs shadow-md/5', hover > ciclo * 0.6 ? 'left-12' : 'right-4')}>
            <b className="font-medium">Día {Math.round(hover)}</b> <span className="text-muted-foreground">({etapaDe(hover).toLowerCase()})</span>
            <span className="num ms-2">Kc {kcEnDia(c, kc, hover).toFixed(2)}</span>
            {arrastra && <span className="ms-2 text-primary">soltando ajusta</span>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/**
 * Los tres Kc como tarjetas que se mueven solas (deslizador líquido de devl: la burbuja dice
 * el valor) y que, al pasar por encima, resaltan su punto en la curva.
 */
export function TarjetasKc({ kc, antes, onCambio, onResaltar }) {
  return (
    <div className="@container"><div className="grid gap-px overflow-hidden rounded-xl border bg-border @md:grid-cols-3">
      {[['ini', 'Kc inicial', 'al arrancar'], ['med', 'Kc medio', 'en plenitud'], ['fin', 'Kc final', 'al madurar']].map(([k, l, cuando]) => {
        const cambio = kc[k] !== antes[k]
        return (
          <div key={k} onPointerEnter={() => onResaltar?.(k)} onPointerLeave={() => onResaltar?.(null)} onFocus={() => onResaltar?.(k)} onBlur={() => onResaltar?.(null)}
            className="grid gap-2 bg-card p-3 transition-colors hover:bg-accent/40">
            <span className="text-muted-foreground text-xs">{l} <span className="text-muted-foreground/70">{cuando}</span></span>
            <span className="flex items-baseline gap-2">
              <b className={cn('font-semibold text-[19px] leading-none tabular-nums', cambio && 'text-primary')}>{kc[k].toFixed(2)}</b>
              <span className={cn('text-xs tabular-nums', cambio ? 'text-primary' : 'text-muted-foreground')}>{cambio ? `antes ${antes[k]}` : 'el de hoy'}</span>
            </span>
            <LiquidSlider aria-label={l} min={0.1} max={YMAX} step={0.05} value={kc[k]} formatValue={(v) => v.toFixed(2)}
              onValueChange={(v) => onCambio({ ...kc, [k]: Math.round(v * 20) / 20 })} />
          </div>
        )
      })}
    </div></div>
  )
}
