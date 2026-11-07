import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeftIcon, DownloadIcon, MapIcon, MapPinIcon } from 'lucide-react'
import { Area, AreaChart } from '@/components/charts/area-chart'
import { Grid } from '@/components/charts/grid'
import { ChartTooltip, TooltipContent } from '@/components/charts/tooltip'
import { XAxis } from '@/components/charts/x-axis'
import { YAxis } from '@/components/charts/y-axis'
import { DropletButton } from '@/components/devl/droplet-button'
import { EmptyBag } from '@/components/devl/empty-bag'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { PlantProgress } from '@/components/devl/plant-progress'
import { cn } from '@/lib/utils'
import { PROYECTO_REAL } from '@/simdes/reales'

const pesos = (n) => '$' + Math.round(n).toLocaleString('es-MX')
const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const PULG = { 12.7: '1/2"', 19.05: '3/4"', 25.4: '1"', 31.75: '1 1/4"', 38.1: '1 1/2"', 50.8: '2"' }

/**
 * El detalle de una parcela. La de Valladolid trae el dimensionamiento REAL
 * que hizo el motor de SIMDES (calculos.proyecto_dimensionamiento y sus 12
 * meses en resultado_calculo): energía y agua por mes, el desglose del costo
 * con su incertidumbre, los materiales del riego y lo que debe dar la bomba.
 */
export function CuerpoDetalle({ p, Croquis, onCerrar, irMapa }) {
  const d = p.real ? PROYECTO_REAL : null
  return (
    <>
      <div className="relative h-48 border-b bg-[color-mix(in_srgb,var(--success)_9%,var(--background))] surcos @3xl:h-60">
        <motion.div layoutId={`croquis-${p.id}`} className="absolute inset-y-4 left-1/2 aspect-square -translate-x-1/2"><Croquis p={p} grande /></motion.div>
        <div className="absolute inset-x-3 top-3 flex items-center gap-2">
          <DropletButton tone="neutral" size="sm" onClick={onCerrar} aria-label="Volver a Mis parcelas"><ArrowLeftIcon /><span className="@max-xl:hidden">Mis parcelas</span></DropletButton>
          <span className="ms-auto flex gap-2">
            <DropletButton tone="neutral" size="sm" aria-label="Ver en el mapa" onClick={irMapa}><MapIcon /><span className="@max-xl:hidden">Ver en el mapa</span></DropletButton>
            {p.kwp ? <DropletButton size="sm"><DownloadIcon /> <span className="@max-xl:hidden">Propuesta en </span>PDF</DropletButton> : null}
          </span>
        </div>
      </div>

      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ delay: 0.15, duration: 0.35 }}
        className="mx-auto grid max-w-6xl gap-4 p-4 @3xl:grid-cols-12 @3xl:p-6">
        <header className="grid gap-2 @3xl:col-span-12">
          <p className="text-muted-foreground text-sm">{p.lugar}, {p.cultivo.toLowerCase()}, <span className="num">{p.ha}</span> ha{d && <>, suelo {d.textura.toLowerCase()}</>}</p>
          <h1 className="font-semibold text-2xl tracking-tight @3xl:text-3xl">{p.nombre}</h1>
          <p className="max-w-3xl text-[15px]">{p.kwp
            ? <>Para reponer <b className="num font-semibold">{p.deficit} m³</b> de agua al día hacen falta <b className="num font-semibold">{p.kwp} kWp</b> de paneles, subiendo el agua <b className="num font-semibold">{p.cdt} m</b> (carga total) desde un pozo de <b className="num font-semibold">{p.pozo} m</b>.</>
            : 'Ubica el pozo en el mapa y calcula para ver el sistema que necesita.'}</p>
        </header>

        {!p.kwp ? <SinCalculo p={p} irMapa={irMapa} /> : (
          <>
            <dl className="grid grid-cols-2 overflow-hidden rounded-2xl border bg-card @xl:grid-cols-3 @3xl:col-span-12 @5xl:grid-cols-6">
              {[['Déficit hídrico', p.deficit, 'm³/día'], ['Carga dinámica total', p.cdt, 'm'], ['Potencia hidráulica', d ? Math.round(d.potencia_hidraulica_w) : null, 'W'],
                ['Potencia FV', p.kwp, 'kWp'], ['Sol (HSP)', d?.hsp ?? null, 'h/día'], ['Costo estimado', pesos(p.costo), d ? `± ${pesos(d.sigma)}` : '']].map(([e, v, u]) => (
                <div key={e} className="grid content-start gap-0.5 border-e border-b p-3.5">
                  <dt className="text-muted-foreground text-xs">{e}</dt>
                  <dd className={cn('font-semibold', v == null ? 'font-normal text-muted-foreground text-sm' : 'num text-xl')}>{v ?? 'En la app'}{v != null && u && <small className="ms-1 font-normal text-muted-foreground text-xs">{u}</small>}</dd>
                </div>
              ))}
            </dl>
            {d ? <Dimensionamiento d={d} /> : (
              <p className="rounded-2xl border border-dashed p-4 text-muted-foreground text-sm @3xl:col-span-12">De esta parcela la previa trae el resumen real del cálculo; el desglose por mes, los materiales y el costo por partida se ven en la de Valladolid.</p>
            )}
          </>
        )}
        <div className="rounded-2xl border bg-card p-4 @3xl:col-span-5">
          <PlantProgress value={(p.pasos / 5) * 100} hue="green" label="Cómo va la milpa">
            <span className="text-muted-foreground text-xs">Paso {p.pasos} de 5: trazar, ubicar el pozo, calcular, revisar e instalar.</span>
          </PlantProgress>
        </div>
      </motion.div>
    </>
  )
}

function SinCalculo({ p, irMapa }) {
  return (
    <div className="grid gap-4 @3xl:col-span-7">
      <EmptyBag hue="emerald" className="max-w-none" count={0} onAdd={irMapa} price="0 kWp"
        title="Todavía no hay lista de compra" description={`Cuando marques el pozo calculo cuántos paneles, qué bomba y cuánta tubería necesita ${p.nombre.toLowerCase()}.`}
        actionLabel="Marcar el pozo" />
    </div>
  )
}

function Dimensionamiento({ d }) {
  const [vista, setVista] = useState('energia')
  // Una serie por vista: el eje Y se calcula con TODAS las columnas numéricas.
  const datos = useMemo(() => d.meses.map((m) => (vista === 'energia'
    ? { date: new Date(2026, m.mes - 1, 15), requerida: m.requerida_kwh, disponible: m.disponible_kwh }
    : { date: new Date(2026, m.mes - 1, 15), deficit: m.deficit_m3 })), [d, vista])
  // El mes más justo: donde la energía disponible le gana a la requerida por menos.
  const justo = d.meses.reduce((a, m) => (m.disponible_kwh - m.requerida_kwh < a.disponible_kwh - a.requerida_kwh ? m : a))
  const seco = d.meses.reduce((a, m) => (m.deficit_m3 > a.deficit_m3 ? m : a))
  const costos = Object.entries(d.costos).sort((a, b) => (b[1] ?? -1) - (a[1] ?? -1))
  const maxCosto = Math.max(...costos.map(([, v]) => v ?? 0))
  const riego = d.materiales.riego
  const cond = d.materiales.conduccion
  const req = d.requisitos
  return (
    <>
      <section className="@container min-w-0 rounded-2xl border bg-card p-4 @3xl:col-span-8 @xl:p-5">
        <header className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-medium text-[15px]">{vista === 'energia'
              ? `${MES[justo.mes - 1][0].toUpperCase()}${MES[justo.mes - 1].slice(1)} es el mes más justo: el sol apenas alcanza`
              : `${MES[seco.mes - 1][0].toUpperCase()}${MES[seco.mes - 1].slice(1)} es el mes más seco: ${Math.round(seco.deficit_m3)} m³ por reponer`}</h2>
            <p className="text-muted-foreground text-xs">{vista === 'energia' ? 'Energía por día de cada mes, kWh: la que pide la bomba y la que dan los paneles' : 'Agua que falta reponer cada mes, m³'}</p>
          </div>
          <LiquidSegments size="sm" aria-label="Qué ver" value={vista} onValueChange={setVista} options={[{ value: 'energia', label: 'Energía' }, { value: 'agua', label: 'Agua' }]} />
        </header>
        <div className="-mx-2">
          <AreaChart key={vista} aspectRatio="2.6 / 1" data={datos} margin={{ left: 36, right: 14, top: 12, bottom: 28 }}>
            <Grid horizontal numTicksRows={3} />
            {/* Hijos DIRECTOS: bklit solo cuenta las series que no van en fragmentos */}
            {vista === 'energia' && <Area dataKey="disponible" fill="var(--chart-3)" fillOpacity={0.22} strokeWidth={2} />}
            {vista === 'energia' && <Area dataKey="requerida" fill="var(--chart-1)" fillOpacity={0.16} strokeWidth={2} />}
            {vista === 'agua' && <Area dataKey="deficit" fill="var(--chart-2)" fillOpacity={0.22} strokeWidth={2} />}
            <YAxis numTicks={3} />
            <XAxis numTicks={6} />
            <ChartTooltip content={({ point }) => (
              <TooltipContent rows={vista === 'energia'
                ? [{ color: 'var(--chart-3)', label: 'Dan los paneles', value: `${point.disponible} kWh` }, { color: 'var(--chart-1)', label: 'Pide la bomba', value: `${point.requerida} kWh` }]
                : [{ color: 'var(--chart-2)', label: 'Agua por reponer', value: `${Math.round(point.deficit)} m³` }]} />
            )} />
          </AreaChart>
        </div>
        <div className="mt-1 flex gap-4 text-muted-foreground text-xs">
          {vista === 'energia'
            ? <><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-chart-3" />Dan los paneles</span><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-chart-1" />Pide la bomba</span></>
            : <span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-chart-2" />Agua por reponer</span>}
        </div>
      </section>

      <section className="rounded-2xl border bg-card p-4 @3xl:col-span-4 @xl:p-5">
        <h2 className="font-medium text-[15px]">Los paneles son el {Math.round(((d.costos.Paneles ?? 0) / d.costo_total) * 100)} % del costo</h2>
        <p className="mb-3 text-muted-foreground text-xs">Mediana de los precios del catálogo, ± {pesos(d.sigma)}</p>
        <ul className="grid gap-2.5">
          {costos.map(([k, v], i) => (
            <li key={k} className="grid gap-1">
              <span className="flex justify-between gap-2 text-sm"><span className="truncate">{k}</span><span className={cn('num shrink-0', v == null && 'text-muted-foreground text-xs')}>{v == null ? 'sin precio' : pesos(v)}</span></span>
              <span className="h-1.5 overflow-hidden rounded-full bg-muted"><motion.span className="block h-full rounded-full bg-chart-1" initial={{ width: 0 }} animate={{ width: `${((v ?? 0) / maxCosto) * 100}%` }} transition={{ delay: 0.2 + i * 0.05, type: 'spring', stiffness: 120, damping: 22 }} /></span>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl border bg-card p-4 @3xl:col-span-7 @xl:p-5">
        <h2 className="font-medium text-[15px]">Materiales del riego</h2>
        <p className="mb-3 text-muted-foreground text-xs">{d.materiales.sectores} sectores en total, regados por turnos</p>
        <dl className="grid gap-3 @xl:grid-cols-2">
          {riego.map((r) => (
            <div key={r.metodo} className="rounded-xl border p-3">
              <dt className="font-medium text-sm">{r.metodo === 'goteo' ? 'Cinta de goteo' : 'Aspersión'}</dt>
              <dd className="mt-1 text-muted-foreground text-sm">
                {r.metodo === 'goteo'
                  ? <><b className="num font-semibold text-foreground">{r.metros?.toLocaleString('es-MX')} m</b> de cinta con líneas cada <span className="num">{r.separacion_m}</span> m, en {r.sectores} sectores.</>
                  : <><b className="num font-semibold text-foreground">{r.piezas} aspersores</b> a un marco de <span className="num">{r.marco_m}</span> m ({r.marco_min_m} a {r.marco_max_m}), en {r.sectores} sectores.</>}
              </dd>
            </div>
          ))}
          <div className="rounded-xl border p-3">
            <dt className="font-medium text-sm">Del pozo a la parcela</dt>
            <dd className="mt-1 text-muted-foreground text-sm"><b className="num font-semibold text-foreground">{cond.metros} m</b> de tubo de {PULG[cond.diametro_mm] ?? `${cond.diametro_mm} mm`} en {cond.tramos} tramos ({cond.origen === 'marcado' ? 'trazado en el mapa' : 'estimado'}).</dd>
          </div>
          <div className="rounded-xl border p-3">
            <dt className="font-medium text-sm">Estructura de los paneles</dt>
            <dd className="mt-1 text-muted-foreground text-sm"><b className="num font-semibold text-foreground">{d.materiales.estructura.metros} m</b> de ancho ({d.materiales.estructura.origen}).</dd>
          </div>
        </dl>
      </section>

      <section className="rounded-2xl border bg-card p-4 @3xl:col-span-5 @xl:p-5">
        <h2 className="font-medium text-[15px]">Lo que debe dar la bomba</h2>
        <p className="mb-3 text-muted-foreground text-xs">Cualquier bomba del catálogo dentro de estos rangos sirve</p>
        {[['Caudal', req.caudal_min_m3h, req.caudal_max_m3h, 'm³/h', 2], ['Carga', req.carga_min_m, req.carga_max_m, 'm', 0]].map(([e, a, b, u, dec]) => (
          <div key={e} className="mb-3">
            <div className="flex justify-between text-sm"><span>{e}</span><span className="num">{a.toFixed(dec)} a {b.toFixed(dec)} {u}</span></div>
            <div className="relative mt-1.5 h-2 rounded-full bg-muted"><motion.span className="absolute inset-y-0 rounded-full bg-chart-2" initial={{ left: '50%', right: '50%' }} animate={{ left: `${(a / (b * 1.15)) * 100}%`, right: `${100 - (b / (b * 1.15)) * 100}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20, delay: 0.3 }} /></div>
          </div>
        ))}
        <p className="text-muted-foreground text-xs">Pozo de <span className="num">{d.pozo_m} m</span> ({d.origen_pozo === 'interpolado' ? 'profundidad interpolada de los pozos cercanos' : d.origen_pozo}). Riego por {d.criterio === 'reposicion_total' ? 'reposición total' : d.criterio}, método {d.metodo.toUpperCase()}.</p>
      </section>
    </>
  )
}
