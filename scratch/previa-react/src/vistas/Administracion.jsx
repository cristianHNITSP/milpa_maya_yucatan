import { Suspense, lazy, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowRightIcon } from 'lucide-react'
import { Area, AreaChart } from '@/components/charts/area-chart'
import { Grid } from '@/components/charts/grid'
import { ChartTooltip, TooltipContent } from '@/components/charts/tooltip'
import { XAxis } from '@/components/charts/x-axis'
import { YAxis } from '@/components/charts/y-axis'
import { PieCenter } from '@/components/charts/pie-center'
import { PieChart } from '@/components/charts/pie-chart'
import { PieSlice } from '@/components/charts/pie-slice'
import { Ring } from '@/components/charts/ring'
import { RingChart } from '@/components/charts/ring-chart'
import { Gauge } from '@/components/charts/gauge'
import { HeatmapCells, HeatmapChart, HeatmapInteractionBoundary, HeatmapInteractionProvider, HeatmapLegend, HeatmapTooltip, HeatmapXAxis, HeatmapYAxis, levelStylesFromColors } from '@/components/charts/heatmap'
import { DropletButton } from '@/components/devl/droplet-button'
import { Leaderboard } from '@/components/devl/leaderboard'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { Odometer } from '@/components/devl/odometer'
import { SinceYouLeft } from '@/components/devl/since-you-left'
import { cn } from '@/lib/utils'
import { ALTAS, ESTADOS, KPIS, MESES, MUNICIPIOS, SEMANAS, SOL } from '@/simdes/datos'
import { Tarjeta, ent } from '@/simdes/Tarjeta'
import { Cifras } from '@/simdes/Cifras'
import { Diferido } from '@/simdes/Diferido'
const Secciones = { usuarios: lazy(() => import('./AdminSecciones').then((m) => ({ default: m.Usuarios }))), catalogo: lazy(() => import('./AdminSecciones').then((m) => ({ default: m.Catalogo }))), candidatos: lazy(() => import('./AdminSecciones').then((m) => ({ default: m.Candidatos }))), agronomia: lazy(() => import('./AdminSecciones').then((m) => ({ default: m.Agronomia }))), auditoria: lazy(() => import('./AdminSecciones').then((m) => ({ default: m.Auditoria }))) }

const PESTANAS = [
  { value: 'operacion', label: 'Operación' }, { value: 'usuarios', label: 'Usuarios' }, { value: 'catalogo', label: 'Catálogo' },
  { value: 'candidatos', label: 'Candidatos', count: 193 }, { value: 'agronomia', label: 'Agronomía' }, { value: 'auditoria', label: 'Auditoría' },
]
const VALORES = PESTANAS.map((p) => p.value)

export default function Administracion({ movil }) {
  const [tab, setTabEstado] = useState(() => new URLSearchParams(location.hash.split('?')[1]).get('pestana') || 'operacion')
  const [dir, setDir] = useState(1)
  const setTab = (t) => {
    setDir(VALORES.indexOf(t) > VALORES.indexOf(tab) ? 1 : -1)
    setTabEstado(t)
    history.replaceState(null, '', `#/admin${t === 'operacion' ? '' : `?pestana=${t}`}`)
  }
  const mover = (d) => { const k = VALORES.indexOf(tab) + d; if (k >= 0 && k < VALORES.length) setTab(VALORES[k]) }
  const Seccion = tab === 'operacion' ? Operacion : Secciones[tab]
  return (
    <div className="flex min-h-full flex-col">
      <div className="sticky top-0 z-10 flex items-center gap-3 overflow-x-auto border-b bg-background/95 px-4 py-2.5 [scrollbar-width:none] @3xl:px-6">
        <LiquidSegments size="sm" aria-label="Secciones de administración" value={tab} onValueChange={setTab} options={PESTANAS} className="touch-pan-x shrink-0" />
        <span className="ms-auto hidden shrink-0 text-muted-foreground text-xs @3xl:block">Actualizado a las 07:51</span>
      </div>
      {/* Gesto: en el teléfono se desliza de lado para pasar a la pestaña vecina */}
      <AnimatePresence mode="popLayout" initial={false} custom={dir}>
        <motion.div key={tab} custom={dir} className="flex-1"
          variants={{ entra: (d) => ({ opacity: 0, x: d * 40 }), quieta: { opacity: 1, x: 0 }, sale: (d) => ({ opacity: 0, x: d * -40 }) }}
          initial="entra" animate="quieta" exit="sale" transition={{ type: 'spring', stiffness: 380, damping: 36 }}
          drag={movil && tab !== 'candidatos' ? 'x' : false} dragDirectionLock dragConstraints={{ left: 0, right: 0 }} dragElastic={0.18}
          onDragEnd={(_, i) => { if (Math.abs(i.offset.x) > 80) mover(i.offset.x < 0 ? 1 : -1) }}>
          <Suspense fallback={<div className="grid gap-3 p-3 @xl:grid-cols-12 @xl:gap-4 @xl:p-4 @3xl:p-6"><Diferido className="@xl:col-span-4" alto={420} orden={99}><span /></Diferido><Diferido className="@xl:col-span-8" alto={420} orden={99}><span /></Diferido></div>}>
            <Seccion movil={movil} irA={setTab} />
          </Suspense>
        </motion.div>
      </AnimatePresence>
    </div>
  )
}

/**
 * Operación como mosaico de 12 columnas (por contenedor, no por ventana):
 * lo primero + cifras; las altas con su desglose al lado; el ritmo diario con
 * el sol; dónde y qué cambió. Cada pieza dice primero lo que se encontró.
 */
function Operacion({ movil, irA }) {
  return (
    <div className="grid gap-3 p-3 @xl:gap-4 @xl:p-4 @3xl:p-6 @4xl:grid-cols-12">
      <motion.section {...ent(0)} className="relative flex flex-col justify-between gap-4 overflow-hidden rounded-2xl bg-warning/12 p-5 @4xl:col-span-4">
        <div>
          <p className="text-sm text-warning-foreground">Lo primero de hoy</p>
          <p className="mt-1 font-semibold text-[40px] leading-none tracking-tight"><Odometer className="num" value={193} locale="es-MX" /></p>
          <p className="mt-2 font-medium">productos encontrados esperan revisión</p>
          <p className="mt-1 text-sm text-warning-foreground">Mientras no se aprueben, el cálculo no los puede proponer.</p>
        </div>
        <DropletButton className="self-start" onClick={() => irA('candidatos')}>Revisar candidatos <ArrowRightIcon /></DropletButton>
      </motion.section>

      <motion.div {...ent(1)} className="@4xl:col-span-8">
        <Cifras className="h-full" cifras={[
          { etiqueta: 'Parcelas', valor: KPIS.parcelas, nota: '3 nuevas este mes', color: 'var(--chart-1)', onClick: () => { location.hash = '/parcelas' } },
          { etiqueta: 'Con proyecto', valor: KPIS.proyectos, nota: `de ${KPIS.parcelas} parcelas`, color: 'var(--chart-2)', vaso: Math.round((KPIS.proyectos / KPIS.parcelas) * 100) },
          { etiqueta: 'Potencia propuesta', valor: KPIS.kwp, decimales: 1, unidad: 'kWp', nota: `sobre ${KPIS.hectareas} ha`, color: 'var(--oro)' },
          { etiqueta: 'Inversión estimada', valor: KPIS.inversion, prefijo: '$', unidad: 'MXN', nota: 'equipo y tubería', color: 'var(--tierra)' },
        ]} />
      </motion.div>

      {/* Las gráficas se montan conforme entran en pantalla, una tras otra (Diferido) */}
      <Diferido className="@4xl:col-span-8" alto={430} orden={0}><AltasPorMes i={0} className="h-full" /></Diferido>
      <div className="grid gap-3 @xl:gap-4 @xl:grid-cols-2 @4xl:col-span-4 @4xl:grid-cols-1">
        <Diferido alto={200} orden={1}><EstadosDona i={0} className="h-full" /></Diferido>
        <Diferido alto={200} orden={2}><CaminoAnillos i={0} className="h-full" /></Diferido>
      </div>

      <Diferido className="@4xl:col-span-8" alto={300} orden={3}><ActividadDiaria i={0} className="h-full" /></Diferido>
      <Diferido className="@4xl:col-span-4" alto={300} orden={4}><SolGauge i={0} className="h-full" /></Diferido>

      <Diferido className="@4xl:col-span-6" alto={360} orden={5}>
        <Leaderboard className="h-full max-w-none" title="Valladolid concentra un tercio de las parcelas" caption="Parcelas por municipio" entries={MUNICIPIOS} locale="es-MX" visible={movil ? 4 : 6} />
      </Diferido>
      <Diferido className="@4xl:col-span-6" alto={360} orden={6}>
        <SinceYouLeft className="h-full max-w-none" title="Qué cambió desde tu última visita"
          periods={[{ id: 'semana', label: 'Esta semana' }, { id: 'mes', label: 'Este mes' }]}
          metrics={[
            { id: 'p', label: 'Parcelas', series: { semana: [60, 61, 63], mes: [57, 60, 63] }, good: 'up' },
            { id: 'pr', label: 'Proyectos', series: { semana: [17, 17, 17], mes: [15, 17, 17] }, good: 'up' },
            { id: 'c', label: 'Candidatos por revisar', series: { semana: [181, 188, 193], mes: [140, 170, 193] }, good: 'down' },
            { id: 'i', label: 'Inversión estimada', series: { semana: [967731, 967731, 967731], mes: [890200, 941300, 967731] }, good: 'up', format: (v) => `$${Math.round(v).toLocaleString('es-MX')}` },
          ]} />
      </Diferido>
    </div>
  )
}

function AltasPorMes({ i, className }) {
  const [meses, setMeses] = useState('12')
  const datos = useMemo(() => MESES.map((m, k) => ({ date: new Date(k === 0 ? 2025 : 2026, k === 0 ? 11 : k - 1, 15), parcelas: ALTAS.parcelas[k], proyectos: ALTAS.proyectos[k] })).slice(-Number(meses)), [meses])
  const total = datos.reduce((a, d) => a + d.parcelas, 0)
  return (
    <Tarjeta i={i} className={className} titulo="Septiembre fue el mes con más parcelas" nota="Parcelas y proyectos dados de alta por mes" extra={<LiquidSegments size="sm" aria-label="Periodo" value={meses} onValueChange={setMeses} options={[{ value: '6', label: '6 meses' }, { value: '12', label: '12 meses' }]} />}>
      <p className="-mt-1 text-muted-foreground text-sm"><b className="num font-semibold text-foreground text-xl">{total}</b> parcelas y <b className="num font-semibold text-foreground">{datos.reduce((a, d) => a + d.proyectos, 0)}</b> proyectos</p>
      <div className="-mx-2 mt-2">
        <AreaChart key={meses} aspectRatio="2.8 / 1" data={datos} margin={{ left: 34, right: 16, top: 12, bottom: 30 }}>
          <Grid horizontal numTicksRows={3} />
          <Area dataKey="parcelas" fill="var(--chart-1)" fillOpacity={0.22} strokeWidth={2} />
          <Area dataKey="proyectos" fill="var(--chart-2)" fillOpacity={0.18} strokeWidth={2} />
          <YAxis numTicks={3} />
          <XAxis numTicks={6} />
          <ChartTooltip content={({ point }) => (
            <TooltipContent rows={[
              { color: 'var(--chart-1)', label: 'Parcelas', value: point.parcelas },
              { color: 'var(--chart-2)', label: 'Proyectos', value: point.proyectos },
            ]} />
          )} />
        </AreaChart>
      </div>
      <div className="mt-1 flex gap-4 text-muted-foreground text-xs"><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-chart-1" />Parcelas</span><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-chart-2" />Proyectos</span></div>
    </Tarjeta>
  )
}

function EstadosDona({ i, className }) {
  const [hover, setHover] = useState(null)
  const colores = ['var(--chart-1)', 'var(--chart-4)', 'var(--chart-2)', 'var(--success)']
  const datos = ESTADOS.map((e, k) => ({ label: e.label, value: e.valor, color: colores[k] }))
  const conValor = datos.filter((d) => d.value > 0)
  return (
    <Tarjeta i={i} className={className} titulo="Los 17 proyectos siguen en cálculo" nota="Proyectos por estado, hoy">
      <div className="flex items-center gap-4">
        <PieChart data={conValor} size={112} innerRadius={36} cornerRadius={4} padAngle={0.03} hoverOffset={6} hoveredIndex={hover} onHoverChange={setHover}>
          {conValor.map((d, k) => <PieSlice key={d.label} index={k} hoverEffect="grow" />)}
          <PieCenter>{({ value, label }) => (
            <div className="flex flex-col items-center leading-none"><span className="num font-semibold text-xl">{value}</span><span className="mt-1 text-muted-foreground text-xs">{label === 'Total' ? 'proyectos' : label}</span></div>
          )}</PieCenter>
        </PieChart>
        <ul className="w-full min-w-0 flex-1 space-y-0.5">
          {datos.map((d) => (
            <li key={d.label} className={cn('flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm', !d.value && 'text-muted-foreground')}>
              <span className="size-2.5 rounded-full" style={{ background: d.value ? d.color : 'var(--input)' }} />
              <span className="flex-1">{d.label}</span><span className="num text-xs">{d.value}</span>
            </li>
          ))}
        </ul>
      </div>
    </Tarjeta>
  )
}

function CaminoAnillos({ i, className }) {
  const [hover, setHover] = useState(null)
  const metas = [
    { label: 'Con proyecto', value: 17, maxValue: 63, color: 'var(--chart-1)' },
    { label: 'Aprobados', value: 0, maxValue: 17, color: 'var(--chart-2)' },
    { label: 'Instalados', value: 0, maxValue: 17, color: 'var(--chart-3)' },
  ]
  const foco = hover === null ? metas[0] : metas[hover]
  return (
    <Tarjeta i={i} className={className} titulo="27 % de las parcelas ya tiene proyecto" nota="Del trazo a la instalación">
      <div className="flex items-center gap-4">
        <div className="relative shrink-0">
          <RingChart data={metas} size={112} strokeWidth={9} ringGap={4} baseInnerRadius={30} startAngle={0} endAngle={Math.PI * 2} hoveredIndex={hover} onHoverChange={setHover}>
            {metas.map((m, k) => <Ring key={m.label} index={k} />)}
          </RingChart>
          <div className="pointer-events-none absolute inset-0 grid place-content-center text-center leading-none"><span className="num font-semibold text-lg">{Math.round((foco.value / foco.maxValue) * 100)}%</span></div>
        </div>
        <ul className="min-w-0 flex-1 space-y-1">
          {metas.map((m, k) => (
            <li key={m.label} onMouseEnter={() => setHover(k)} onMouseLeave={() => setHover(null)} className={cn('rounded-lg px-1.5 py-1 transition-opacity', hover !== null && hover !== k && 'opacity-45')}>
              <span className="flex items-center gap-2 text-sm"><span className="size-2 rounded-full" style={{ background: m.color }} />{m.label}</span>
              <span className="block pl-4 text-muted-foreground text-xs"><span className="num">{m.value}</span> de <span className="num">{m.maxValue}</span></span>
            </li>
          ))}
        </ul>
      </div>
    </Tarjeta>
  )
}

const mezcla = (n) => `color-mix(in oklab, var(--chart-1) ${n}%, var(--chart-scale-mix))`
const NIVELES = ['var(--chart-scale-01)', mezcla(38), mezcla(60), mezcla(80), 'var(--chart-1)']
function ActividadDiaria({ i, className }) {
  const total = SEMANAS.flatMap((s) => s.bins).reduce((a, d) => a + d.count, 0)
  return (
    <Tarjeta i={i} className={className} titulo="Se traza entre semana; el fin de semana, casi nada" nota={`Parcelas trazadas por día: ${total} en ${SEMANAS.length} semanas`}>
      <HeatmapInteractionProvider>
        <HeatmapInteractionBoundary className="flex flex-col gap-2">
          <HeatmapChart data={SEMANAS} gap={3} layout="fluid" levelColors={NIVELES} margin={{ left: 28, right: 0, top: 18 }}>
            <HeatmapCells cornerRadius={3} inactiveOpacity={0.35} />
            <HeatmapXAxis />
            <HeatmapYAxis />
            <HeatmapTooltip />
          </HeatmapChart>
          <HeatmapLegend cornerRadius={3} gap={3} levelStyles={levelStylesFromColors(NIVELES)} />
        </HeatmapInteractionBoundary>
      </HeatmapInteractionProvider>
    </Tarjeta>
  )
}

function SolGauge({ i, className }) {
  const [id, setId] = useState('region')
  const s = SOL.find((x) => x.id === id)
  const pct = (s.hsp / 7) * 100
  return (
    <Tarjeta i={i} className={className} titulo="Toda la región pasa de 5 h de sol" nota="Horas solares pico por municipio">
      <LiquidSegments size="sm" fullWidth aria-label="Municipio" value={id} onValueChange={setId} options={SOL.map((x) => ({ value: x.id, label: x.name }))} />
      <div className="relative mx-auto mt-auto w-full max-w-[230px] pt-2">
        <Gauge value={pct} activeFill="var(--chart-3)" totalNotches={32} spacing={26} minWidth={0} notchCornerRadius={2} />
        <div className="pointer-events-none absolute inset-0 grid place-content-center pt-3 text-center leading-none">
          <span className="num font-semibold text-3xl tracking-tight"><Odometer value={s.hsp} locale="es-MX" format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} /></span>
          <span className="mt-1 text-muted-foreground text-xs">de 7 h posibles</span>
        </div>
      </div>
      <p className="-mt-1 text-center text-muted-foreground text-xs">Con más de 5 h, un panel de 400 W rinde lo que el cálculo supone.</p>
    </Tarjeta>
  )
}
