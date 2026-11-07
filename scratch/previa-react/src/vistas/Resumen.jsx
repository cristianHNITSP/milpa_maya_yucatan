import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowRightIcon, CloudRainIcon, DownloadIcon, DropletsIcon, FileTextIcon, LayersIcon, MapPinIcon, SunIcon } from 'lucide-react'
import { DropletButton } from '@/components/devl/droplet-button'
import { LavaLamp } from '@/components/devl/lava-lamp'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { MilestoneRail } from '@/components/devl/milestone-rail'
import { Odometer } from '@/components/devl/odometer'
import { PlantProgress } from '@/components/devl/plant-progress'
import { cn } from '@/lib/utils'
import { ESTADO_PARCELA, PARCELAS } from '@/simdes/datos'
import { Tarjeta, ent } from '@/simdes/Tarjeta'
import { Cifras } from '@/simdes/Cifras'

const pesos = (n) => '$' + Math.round(n).toLocaleString('es-MX')
const listas = PARCELAS.filter((p) => p.kwp)
const borradores = PARCELAS.filter((p) => !p.kwp)
const ultimo = PARCELAS[0]
// Clima de Valladolid (muestra con los mismos rótulos de la app).
const CLIMA = [[SunIcon, 'Horas solares pico', 5.6, 1, 'h'], [DropletsIcon, 'Evapotranspiración', 4.8, 1, 'mm/día'], [CloudRainIcon, 'Precipitación', 38, 0, 'mm/mes'], [LayersIcon, 'Nivel freático', 21.5, 1, 'm']]

/**
 * Mi resumen, con las tres secciones de la app (Resumen, Proyectos,
 * Reportes). Arriba el saludo sobre la lámpara de lava de devl (cera en los
 * colores de la milpa, una gota sigue al puntero) con lo primero que hay que
 * hacer; en Proyectos, el cursor líquido de devl: el puntero es una gota que
 * se vierte en el renglón que señalas.
 */
export default function Resumen({ ir }) {
  const [seccion, setSeccion] = useState('resumen')
  return (
    <div className="grid gap-3 p-3 @xl:gap-4 @xl:p-4 @3xl:p-6">
      <motion.section {...ent(0)} className="overflow-hidden rounded-2xl border bg-card">
        <LavaLamp className="min-h-[220px] @3xl:min-h-[240px]" intensity={0.38} goo={14}>
          <div className="relative grid gap-5 p-5 @3xl:grid-cols-[minmax(0,1fr)_auto] @3xl:items-end @3xl:p-7">
            <div>
              <p className="text-muted-foreground text-sm">Viernes 7 de noviembre</p>
              <h2 className="mt-1 font-semibold text-3xl tracking-tight @3xl:text-4xl">Hola, Técnico</h2>
              <p className="mt-2 max-w-lg text-[15px]">{borradores.length === 1 ? `${borradores[0].nombre} espera que ubiques su pozo` : `${borradores.length} parcelas esperan que ubiques su pozo`} para poder calcular su propuesta.</p>
            </div>
            <DropletButton size="lg" onClick={() => ir('mapa')}><MapPinIcon /> Ubicar el pozo</DropletButton>
          </div>
        </LavaLamp>
        <div className="border-t px-3 py-2.5 @3xl:px-5">
          <LiquidSegments size="sm" aria-label="Secciones de Mi resumen" value={seccion} onValueChange={setSeccion}
            options={[{ value: 'resumen', label: 'Resumen' }, { value: 'proyectos', label: 'Proyectos', count: listas.length }, { value: 'reportes', label: 'Reportes', count: listas.length }]} />
        </div>
      </motion.section>

      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div key={seccion} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25 }}
          className="grid gap-3 @xl:gap-4 @4xl:grid-cols-12">
          {seccion === 'resumen' && <SeccionResumen ir={ir} />}
          {seccion === 'proyectos' && <SeccionProyectos ir={ir} />}
          {seccion === 'reportes' && <SeccionReportes />}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}

function SeccionResumen({ ir }) {
  const cifras = [['Parcelas', PARCELAS.length, 0, ''], ['Superficie total', PARCELAS.reduce((a, p) => a + p.ha, 0), 1, 'ha'], ['Potencia propuesta', listas.reduce((a, p) => a + p.kwp, 0), 1, 'kWp'], ['Inversión estimada', listas.reduce((a, p) => a + p.costo, 0), 0, 'MXN']]
  return (
    <>
      <motion.div {...ent(1)} className="@4xl:col-span-8">
        <Cifras cifras={[
          { etiqueta: 'Parcelas', valor: PARCELAS.length, nota: `${listas.length} con propuesta`, color: 'var(--chart-1)', vaso: Math.round((listas.length / PARCELAS.length) * 100), onClick: () => ir('parcelas') },
          { etiqueta: 'Superficie total', valor: PARCELAS.reduce((a, p) => a + p.ha, 0), decimales: 2, unidad: 'ha', nota: `${Math.round(PARCELAS.reduce((a, p) => a + p.ha, 0) * 25)} mecates`, color: 'var(--chart-4)' },
          { etiqueta: 'Potencia propuesta', valor: listas.reduce((a, p) => a + p.kwp, 0), decimales: 2, unidad: 'kWp', nota: 'en paneles', color: 'var(--oro)' },
          { etiqueta: 'Inversión estimada', valor: listas.reduce((a, p) => a + p.costo, 0), prefijo: '$', unidad: 'MXN', nota: 'mediana del catálogo', color: 'var(--tierra)' },
        ]} />
      </motion.div>
      <Tarjeta i={2} className="@4xl:col-span-4 @4xl:row-span-2" titulo="Tu milpa más avanzada va en el paso 4" nota="Milpa de Tekax: falta la revisión del técnico">
        <PlantProgress value={80} hue="green" label="Camino a instalar" />
      </Tarjeta>

      <Tarjeta i={3} className="@4xl:col-span-4" titulo={`Pendientes (${borradores.length + 1})`} nota="Lo que detiene tus propuestas">
        <ul className="grid gap-1">
          {borradores.map((p) => (
            <li key={p.id}><button type="button" onClick={() => ir('parcelas', p.id)} className="group flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-accent">
              <span className="size-2 rounded-full bg-warning" /><span className="min-w-0 flex-1"><b className="block truncate font-medium text-sm">{p.nombre}</b><small className="text-muted-foreground text-xs">Falta ubicar el pozo</small></span>
              <ArrowRightIcon className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" /></button></li>
          ))}
          <li><button type="button" onClick={() => ir('parcelas', 'tekax')} className="group flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-accent">
            <span className="size-2 rounded-full bg-info" /><span className="min-w-0 flex-1"><b className="block truncate font-medium text-sm">Milpa de Tekax</b><small className="text-muted-foreground text-xs">Falta la revisión del técnico</small></span>
            <ArrowRightIcon className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" /></button></li>
        </ul>
      </Tarjeta>

      <Tarjeta i={4} className="@4xl:col-span-4" titulo={`Último proyecto: ${ultimo.nombre}`} nota={`${ESTADO_PARCELA[ultimo.estado].label}, ${ultimo.lugar}`}>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          {[['Déficit hídrico', `${ultimo.deficit}`, 'm³/día'], ['CDT', `${ultimo.cdt}`, 'm'], ['Potencia FV', `${ultimo.kwp}`, 'kWp'], ['Pozo', `${ultimo.pozo}`, 'm'], ['Costo estimado', pesos(ultimo.costo), 'aprox.']].map(([e, v, u]) => (
            <div key={e}><dt className="text-muted-foreground text-xs">{e}</dt><dd className="num font-semibold text-lg">{v} <small className="font-normal text-muted-foreground text-xs">{u}</small></dd></div>
          ))}
        </dl>
      </Tarjeta>

      <motion.section {...ent(5)} className="grid grid-cols-2 overflow-hidden rounded-2xl border bg-card @4xl:col-span-8 @3xl:grid-cols-4">
        <h2 className="col-span-full border-b px-5 py-3 font-medium text-[15px]">Clima de Valladolid <small className="font-normal text-muted-foreground text-xs">sol de sobra, poca lluvia en noviembre</small></h2>
        {CLIMA.map(([I, e, v, d, u], i) => (
          <div key={e} className={cn('grid gap-1 p-4', i % 2 === 0 && 'border-e', i < 2 && '@max-3xl:border-b', i === 1 && '@3xl:border-e', i === 2 && '@3xl:border-e')}>
            <span className="flex items-center gap-1.5 text-muted-foreground text-xs"><I className="size-3.5" />{e}</span>
            <span className="font-semibold text-xl"><Odometer className="num" value={v} locale="es-MX" format={{ minimumFractionDigits: d, maximumFractionDigits: d }} /> <small className="font-normal text-muted-foreground text-xs">{u}</small></span>
          </div>
        ))}
      </motion.section>
      <motion.div {...ent(6)} className="@4xl:col-span-4">
        <MilestoneRail className="h-full max-w-none" title="Camino a instalar" initialDone={3}
          steps={[{ id: 'trazar', title: 'Trazar la parcela', description: 'Hecho en las 6' }, { id: 'pozo', title: 'Ubicar el pozo', description: '5 de 6' }, { id: 'calcular', title: 'Calcular la propuesta', description: '5 listas' }, { id: 'revision', title: 'Revisión del técnico' }, { id: 'instalar', title: 'Instalación' }]} />
      </motion.div>
    </>
  )
}

function SeccionProyectos({ ir }) {
  return (
    <motion.section {...ent(1)} className="overflow-hidden rounded-2xl border bg-card @4xl:col-span-12">
      <header className="flex items-baseline justify-between border-b px-5 py-3"><h2 className="font-medium text-[15px]">Proyectos calculados</h2><span className="text-muted-foreground text-xs">{listas.length} con propuesta</span></header>
      <div className="grid gap-1 p-2">
        {listas.map((p) => (
          <button key={p.id} type="button" onClick={() => ir('parcelas', p.id)} className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-xl px-3 py-3 text-left transition-colors hover:bg-accent @3xl:grid-cols-[minmax(0,1.5fr)_repeat(3,7rem)_auto]">
            <span className="min-w-0"><b className="block truncate font-medium">{p.nombre}</b><small className="text-muted-foreground text-xs">{p.lugar}, {p.cultivo.toLowerCase()}</small></span>
            <span className="num hidden text-end text-sm @3xl:block">{p.kwp} kWp</span>
            <span className="num hidden text-end text-sm @3xl:block">{p.deficit} m³/día</span>
            <span className="num text-end font-medium text-sm">{pesos(p.costo)}</span>
            <ArrowRightIcon className="hidden size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 @3xl:block" />
          </button>
        ))}
      </div>
    </motion.section>
  )
}

function SeccionReportes() {
  return (
    <motion.section {...ent(1)} className="overflow-hidden rounded-2xl border bg-card @4xl:col-span-12">
      <header className="flex items-baseline justify-between border-b px-5 py-3"><h2 className="font-medium text-[15px]">Propuestas en PDF</h2><span className="text-muted-foreground text-xs">Para llevar al banco o a la reunión del ejido</span></header>
      <ul className="divide-y">
        {listas.map((p, k) => (
          <li key={p.id} className="flex items-center gap-3 px-5 py-3">
            <span className="grid size-9 place-items-center rounded-lg bg-destructive/8 text-destructive-foreground"><FileTextIcon className="size-4" /></span>
            <span className="min-w-0 flex-1"><b className="block truncate font-medium text-sm">Propuesta, {p.nombre}</b><small className="text-muted-foreground text-xs">Generada hace {k + 2} días, {180 + k * 24} KB</small></span>
            <DropletButton size="sm" tone="neutral" aria-label={`Descargar la propuesta de ${p.nombre}`}><DownloadIcon /><span className="@max-xl:hidden">Descargar</span></DropletButton>
          </li>
        ))}
      </ul>
    </motion.section>
  )
}
