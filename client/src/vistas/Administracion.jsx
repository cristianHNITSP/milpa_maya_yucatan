import { navegar } from '@/lib/ruta'
import { perezoso } from '@/lib/perezoso'
import { useSeccionVista } from '@/lib/seccionVista'
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { ArrowRightIcon } from 'lucide-react'
import { Area, AreaChart } from '@/components/charts/area-chart'
import { Grid } from '@/components/charts/grid'
import { ChartTooltip, TooltipContent } from '@/components/charts/tooltip'
import { XAxis } from '@/components/charts/x-axis'
import { YAxis } from '@/components/charts/y-axis'
import { PieCenter } from '@/components/charts/pie-center'
import { PieChart } from '@/components/charts/pie-chart'
import { PieSlice } from '@/components/charts/pie-slice'
import { Gauge } from '@/components/charts/gauge'
import { Button } from '@/components/coss/button'
import { DropletButton } from '@/components/devl/droplet-button'
import { Leaderboard } from '@/components/devl/leaderboard'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { Odometer } from '@/components/devl/odometer'
import { SinceYouLeft } from '@/components/devl/since-you-left'
import { cn } from '@/lib/utils'
import { traerEstadisticas, useDatos, usePanelVivo } from '@/lib/panel'
import { useConteos } from '@/lib/conteos'
import { Tarjeta, ent } from '@/simdes/Tarjeta'
import { Cifras } from '@/simdes/Cifras'
import { Diferido } from '@/simdes/Diferido'
import { CLASE_OBJETIVO, Liquido, objetivo } from '@/simdes/Liquido'
import { EsqueletoAdmin, EsqueletoOperacion } from '@/simdes/Esqueletos'
import { Fallo } from '@/simdes/Fallo'
import { SeccionesDeslizables } from '@/simdes/SeccionesDeslizables'
// UN solo import perezoso para todas las secciones: tras la primera carga, cambiar de pestaña nunca vuelve a suspender.
const cargarSecciones = () => import('./AdminSecciones')
const NOMBRE_SECCION = { usuarios: 'Usuarios', catalogo: 'Catalogo', candidatos: 'Candidatos', agronomia: 'Agronomia', auditoria: 'Auditoria' }
const Secciones = perezoso(() => cargarSecciones().then((m) => ({ default: ({ cual, ...props }) => { const C = m[NOMBRE_SECCION[cual]]; return <C {...props} /> } })))
// Al montar, con el navegador en reposo, se baja el módulo; y también al acercarse a la barra de pestañas.
const precargar = () => { cargarSecciones().catch(() => {}) }

const PESTANAS = [
  { value: 'operacion', label: 'Operación' }, { value: 'usuarios', label: 'Usuarios' }, { value: 'catalogo', label: 'Catálogo' },
  { value: 'candidatos', label: 'Candidatos' }, { value: 'agronomia', label: 'Agronomía' }, { value: 'auditoria', label: 'Auditoría' },
]
const VALORES = PESTANAS.map((p) => p.value)
const hora = (d) => d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })

export default function Administracion({ movil }) {
  const [tab, setTabEstado] = useState(() => new URLSearchParams(location.search).get('pestana') || 'operacion')
  // "Actualizado a las…" lo pone la pestaña que se ve (Operación, Usuarios, Auditoría).
  const [actualizado, setActualizado] = useState(null)
  // Los candidatos pendientes: la cuenta de su pestaña y "Lo primero de hoy".
  const { pendientes } = useConteos()

  const setTab = (t) => {
    setTabEstado(t)
    setActualizado(null)
    history.replaceState(null, '', `/admin${t === 'operacion' ? '' : `?pestana=${t}`}`)
  }
  // La campana (o atrás/adelante) puede pedir otra pestaña estando ya aquí: se sigue a la dirección.
  useEffect(() => {
    const seguir = () => { if (location.pathname.startsWith('/admin')) setTabEstado(new URLSearchParams(location.search).get('pestana') || 'operacion') }
    addEventListener('popstate', seguir)
    return () => removeEventListener('popstate', seguir)
  }, [])
  useSeccionVista(`admin-${tab}`)
  // Precarga del módulo de secciones (ver `precargar`).
  useEffect(() => {
    if (typeof requestIdleCallback === 'function') { const id = requestIdleCallback(precargar); return () => cancelIdleCallback(id) }
    const id = setTimeout(precargar, 300)
    return () => clearTimeout(id)
  }, [])
  const pestanas = PESTANAS.map((p) => (p.value === 'candidatos' && pendientes ? { ...p, count: pendientes } : p))
  return (
    <div className="flex min-h-full flex-col">
      {/* z-20 como las pestañas del detalle: la barra es cromo de la página y nada del
          contenido (casillas, insignias) debe pintarse encima al pasar por debajo. */}
      <div onPointerEnter={precargar} onFocus={precargar} className="sticky top-0 z-20 flex items-center gap-3 overflow-x-auto border-b bg-background/95 px-4 py-2.5 [scrollbar-width:none] @3xl:px-6">
        <LiquidSegments size="sm" aria-label="Secciones de administración" value={tab} onValueChange={setTab} options={pestanas} className="touch-pan-x shrink-0" />
        {actualizado && <span className="ms-auto hidden shrink-0 text-muted-foreground text-xs @3xl:block">Actualizado a las {hora(actualizado)}</span>}
      </div>
      {/* Gesto: con el dedo se desliza de lado para pasar a la pestaña vecina (el mismo en toda la app).
          Las 4 pestañas más recientes se quedan montadas y ocultas (SeccionesDeslizables, `conservar`): el contenido
          cambia en el mismo render que el segmento. El Suspense de cada sección solo sale la primera vez que se baja el módulo. */}
      <SeccionesDeslizables valor={tab} valores={VALORES} onCambiar={setTab} className="flex-1" conservar={4}
        pintar={(v) => v === 'operacion'
          ? <Operacion movil={movil} irA={setTab} alActualizar={setActualizado} pendientes={pendientes} />
          : <Suspense fallback={<EsqueletoAdmin tab={v} movil={movil} />}><Secciones cual={v} movil={movil} irA={setTab} alActualizar={setActualizado} pendientes={pendientes} /></Suspense>} />
    </div>
  )
}

// Lo que se ve de cada estado de proyecto (calculos.proyecto_dimensionamiento.estado_proyecto).
const ESTADOS = [
  { id: 'borrador', label: 'Borrador', color: 'var(--chart-4)' },
  { id: 'calculado', label: 'Calculado', color: 'var(--chart-1)' },
  { id: 'aprobado', label: 'Aprobado', color: 'var(--chart-2)' },
  { id: 'instalado', label: 'Instalado', color: 'var(--success)' },
  { id: 'obsoleto', label: 'Obsoleto', color: 'var(--muted-foreground)' },
]
const fecha = (mes) => { const [y, m] = mes.split('-').map(Number); return new Date(y, m - 1, 15) }
const nombreMes = (mes) => { const s = fecha(mes).toLocaleDateString('es-MX', { month: 'long' }); return s[0].toUpperCase() + s.slice(1) }
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0)

/**
 * Operación como mosaico de 12 columnas (por contenedor, no por ventana), con
 * GET /api/panel/estadisticas. Se recarga sola cuando el hub avisa que cambió
 * algo de lo que cuenta (parcelas, propuestas, reportes, cuentas, catálogo).
 */
function Operacion({ movil, irA, alActualizar, pendientes }) {
  const { datos: e, error, recargar } = useDatos(() => traerEstadisticas(12), [])
  usePanelVivo(['parcela', 'proyecto_dimensionamiento', 'resultado_calculo', 'reporte', 'usuario', 'usuario_rol', 'bomba', 'panel_solar', 'controlador'], () => recargar({ silencioso: true }))
  useEffect(() => { if (e?.generado_en) alActualizar?.(new Date(e.generado_en)) }, [e]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!e) {
    return error ? <div className="p-3 @xl:p-4 @3xl:p-6"><Fallo error={error} reintentar={recargar} que="las cifras" /></div> : <EsqueletoOperacion />
  }
  const k = e.kpis
  const altas = e.tendencias?.parcelas ?? []
  const esteMes = altas.at(-1)?.cantidad ?? 0
  return (
    <div className="grid gap-3 p-3 @xl:gap-4 @xl:p-4 @3xl:p-6 @4xl:grid-cols-12">
      <LoPrimero pendientes={pendientes} irA={irA} />

      <motion.div {...ent(1)} className="@4xl:col-span-8">
        <Cifras className="h-full" cifras={[
          { etiqueta: 'Parcelas', valor: k.parcelas, nota: esteMes ? `${esteMes} ${esteMes === 1 ? 'nueva' : 'nuevas'} este mes` : 'ninguna nueva este mes', color: 'var(--chart-1)', onClick: () => navegar('/parcelas') },
          { etiqueta: 'Propuestas', valor: k.proyectos, nota: `para ${k.parcelas.toLocaleString('es-MX')} parcelas`, color: 'var(--chart-2)' },
          { etiqueta: 'Potencia propuesta', valor: k.potencia_fv_kwp, decimales: 1, unidad: 'kWp', nota: `sobre ${Number(k.superficie_ha).toLocaleString('es-MX', { maximumFractionDigits: 1 })} ha`, color: 'var(--oro)' },
          { etiqueta: 'Inversión estimada', valor: k.inversion_mxn, prefijo: '$', unidad: 'MXN', nota: 'equipo y tubería', color: 'var(--tierra)' },
          { etiqueta: 'Cuentas', valor: k.usuarios, nota: `${k.usuarios_activos.toLocaleString('es-MX')} activas`, color: 'var(--chart-2)', onClick: () => irA('usuarios') },
          { etiqueta: 'Sin cuenta', valor: k.invitados, nota: `${k.invitados_registrados.toLocaleString('es-MX')} ya crearon la suya`, color: 'var(--oro)', onClick: () => irA('usuarios') },
          // Las horas de sol solo si el servidor las tiene (hoy llega vacío: las parcelas no guardan su HSP).
          k.hsp_promedio != null
            ? { etiqueta: 'Sol promedio', valor: k.hsp_promedio, decimales: 2, unidad: 'h', nota: 'horas solares pico de las parcelas', color: 'var(--chart-3)' }
            : { etiqueta: 'Documentos', valor: k.reportes, nota: 'PDF de propuestas generados', color: 'var(--chart-3)' },
          { etiqueta: 'Equipos en catálogo', valor: (k.catalogo?.bombas ?? 0) + (k.catalogo?.paneles ?? 0) + (k.catalogo?.controladores ?? 0), nota: `${k.catalogo?.bombas ?? 0} bombas · ${k.catalogo?.paneles ?? 0} paneles · ${k.catalogo?.controladores ?? 0} controladores`, color: 'var(--chart-1)', onClick: () => irA('catalogo') },
        ]} />
      </motion.div>

      {/* Las gráficas se montan conforme entran en pantalla, una tras otra (Diferido) */}
      <Diferido className="@4xl:col-span-8" alto={430} orden={0}><AltasPorMes i={0} className="h-full" tendencias={e.tendencias} /></Diferido>
      <div className="grid gap-3 @xl:gap-4 @xl:grid-cols-2 @4xl:col-span-4 @4xl:grid-cols-1">
        <Diferido alto={200} orden={1}><EstadosDona i={0} className="h-full" estados={e.proyectos_por_estado} /></Diferido>
        <Diferido alto={200} orden={2}><CaminoAnillos i={0} className="h-full" estados={e.proyectos_por_estado} parcelas={k.parcelas} /></Diferido>
      </div>

      <Diferido className="@4xl:col-span-8" alto={300} orden={3}><Cultivos className="h-full" cultivos={e.por_cultivo} total={k.parcelas} /></Diferido>
      <Diferido className="@4xl:col-span-4" alto={300} orden={4}><SolGauge i={0} className="h-full" hsp={k.hsp_promedio} /></Diferido>

      <Diferido className="@4xl:col-span-6" alto={360} orden={5}><Municipios municipios={e.por_municipio} total={k.parcelas} visible={movil ? 4 : 6} /></Diferido>
      <Diferido className="@4xl:col-span-6" alto={360} orden={6}><Crecimiento tendencias={e.tendencias} kpis={k} /></Diferido>
    </div>
  )
}

function LoPrimero({ pendientes, irA }) {
  // `null` = todavía se están contando: no se dice "al día" antes de saberlo.
  if (pendientes == null) {
    return (
      <motion.section {...ent(0)} className="grid content-center gap-2 rounded-2xl bg-muted/50 p-5 @4xl:col-span-4">
        <p className="text-muted-foreground text-sm">Lo primero de hoy</p>
        <p className="animate-pulse font-medium">Contando los productos por revisar…</p>
      </motion.section>
    )
  }
  const hay = pendientes > 0
  return (
    <motion.section {...ent(0)} className={cn('relative flex flex-col justify-between gap-4 overflow-hidden rounded-2xl p-5 @4xl:col-span-4', hay ? 'bg-warning/12' : 'bg-success/10')}>
      <div>
        <p className={cn('text-sm', hay ? 'text-warning-foreground' : 'text-success-foreground')}>Lo primero de hoy</p>
        <p className="mt-1 font-semibold text-[40px] leading-none tracking-tight"><Odometer className="num" value={pendientes ?? 0} locale="es-MX" /></p>
        <p className="mt-2 font-medium">{hay ? `${pendientes === 1 ? 'producto encontrado espera' : 'productos encontrados esperan'} revisión` : 'productos por revisar: el catálogo está al día'}</p>
        {hay && <p className="mt-1 text-sm text-warning-foreground">Mientras no se aprueben, el cálculo no los puede proponer.</p>}
      </div>
      <DropletButton className="self-start" onClick={() => irA(hay ? 'candidatos' : 'catalogo')}>{hay ? 'Revisar candidatos' : 'Ver el catálogo'} <ArrowRightIcon /></DropletButton>
    </motion.section>
  )
}

function AltasPorMes({ i, className, tendencias }) {
  const [meses, setMeses] = useState('12')
  const datos = useMemo(() => {
    const pro = Object.fromEntries((tendencias?.proyectos ?? []).map((x) => [x.mes, x.cantidad]))
    return (tendencias?.parcelas ?? []).map((x) => ({ date: fecha(x.mes), mes: x.mes, parcelas: x.cantidad, proyectos: pro[x.mes] ?? 0 })).slice(-Number(meses))
  }, [tendencias, meses])
  const total = datos.reduce((a, d) => a + d.parcelas, 0)
  const pico = datos.reduce((m, d) => (d.parcelas > (m?.parcelas ?? 0) ? d : m), null)
  return (
    <Tarjeta i={i} className={className} titulo={pico ? `${nombreMes(pico.mes)} fue el mes con más parcelas` : 'Sin parcelas nuevas en este periodo'} nota="Parcelas y propuestas dadas de alta por mes"
      extra={<LiquidSegments size="sm" aria-label="Periodo" value={meses} onValueChange={setMeses} options={[{ value: '6', label: '6 meses' }, { value: '12', label: '12 meses' }]} />}>
      <p className="-mt-1 text-muted-foreground text-sm"><b className="num font-semibold text-foreground text-xl">{total}</b> parcelas y <b className="num font-semibold text-foreground">{datos.reduce((a, d) => a + d.proyectos, 0)}</b> propuestas</p>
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
              { color: 'var(--chart-2)', label: 'Propuestas', value: point.proyectos },
            ]} />
          )} />
        </AreaChart>
      </div>
      <div className="mt-1 flex gap-4 text-muted-foreground text-xs"><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-chart-1" />Parcelas</span><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-chart-2" />Propuestas</span></div>
    </Tarjeta>
  )
}

const contarEstados = (estados) => Object.fromEntries((estados ?? []).map((x) => [x.estado, x.cantidad]))

/** Las propuestas por estado: los que tienen alguna, con la gota de devl; tocar uno resalta su parte. */
function EstadosDona({ i, className, estados }) {
  const [hover, setHover] = useState(null)
  const n = contarEstados(estados)
  const conValor = ESTADOS.map((s) => ({ id: s.id, label: s.label, value: n[s.id] ?? 0, color: s.color })).filter((d) => d.value > 0)
  const vacios = ESTADOS.filter((s) => !n[s.id]).map((s) => s.label.toLowerCase())
  const total = conValor.reduce((a, d) => a + d.value, 0)
  const mayor = conValor.reduce((m, d) => (d.value > (m?.value ?? 0) ? d : m), null)
  const foco = hover != null ? conValor[hover] : null
  return (
    <Tarjeta i={i} className={className} titulo={mayor ? `${pct(mayor.value, total)} % de las propuestas está ${mayor.label.toLowerCase()}` : 'Aún no hay propuestas'} nota="Propuestas por estado, hoy">
      <div className="flex items-center gap-4">
        <PieChart data={conValor} size={104} innerRadius={34} cornerRadius={4} padAngle={0.03} hoverOffset={6} hoveredIndex={hover} onHoverChange={setHover}>
          {conValor.map((d, k) => <PieSlice key={d.id} index={k} hoverEffect="grow" />)}
          <PieCenter>{() => (
            <div className="flex flex-col items-center leading-none"><span className="font-semibold text-xl tabular-nums">{foco ? foco.value : total}</span><span className="mt-1 text-muted-foreground text-[11px]">{foco ? foco.label.toLowerCase() : 'propuestas'}</span></div>
          )}</PieCenter>
        </PieChart>
        <Liquido className="grid min-w-0 flex-1 gap-0.5" onPointerLeave={() => setHover(null)}>
          {conValor.map((d, k) => (
            <button key={d.id} type="button" {...objetivo} onPointerEnter={() => setHover(k)} onFocus={() => setHover(k)}
              className={cn(CLASE_OBJETIVO, 'flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm outline-none')}>
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: d.color }} />
              <span className="flex-1">{d.label}</span>
              <b className="font-semibold tabular-nums">{d.value}</b>
            </button>
          ))}
          {vacios.length > 0 && <p className="px-2 pt-1 text-muted-foreground text-xs">Ninguna {vacios.join(', ').replace(/, ([^,]*)$/, ' ni $1')}.</p>}
        </Liquido>
      </div>
    </Tarjeta>
  )
}

/** Del trazo a la propuesta: de las parcelas trazadas, cuántas ya tienen su propuesta. */
function CaminoAnillos({ i, className, estados, parcelas }) {
  const n = contarEstados(estados)
  const con = (n.calculado ?? 0) + (n.aprobado ?? 0) + (n.instalado ?? 0)
  const pasos = [
    { id: 'trazadas', label: 'Parcelas trazadas', value: parcelas, color: 'var(--chart-4)', nota: 'todas las que hay' },
    { id: 'con', label: 'Con propuesta', value: con, color: 'var(--chart-1)', nota: `${pct(con, parcelas)} % de las trazadas` },
    { id: 'sin', label: 'Sin propuesta todavía', value: Math.max(0, parcelas - con), color: 'var(--warning)', nota: 'les falta el pozo o calcular' },
  ]
  const [foco, setFoco] = useState(1)
  return (
    <Tarjeta i={i} className={className} titulo={`${pct(con, parcelas)} % de las parcelas ya tiene propuesta`} nota="Del trazo a la propuesta">
      <Liquido className="grid gap-1" onPointerLeave={() => setFoco(1)}>
        {pasos.map((p, k) => (
          <button key={p.id} type="button" {...objetivo} onPointerEnter={() => setFoco(k)} onFocus={() => setFoco(k)}
            className={cn(CLASE_OBJETIVO, 'grid gap-1 rounded-lg px-2 py-1.5 text-left outline-none')}>
            <span className="flex items-baseline justify-between gap-2 text-sm"><span>{p.label}</span><b className="font-semibold tabular-nums">{p.value}</b></span>
            <span className="h-2 overflow-hidden rounded-full bg-muted in-data-[liquid-active]:bg-primary-foreground/25">
              <motion.span className="block h-full rounded-full in-data-[liquid-active]:!bg-primary-foreground" style={{ background: p.color }} initial={{ width: 0 }} animate={{ width: `${pct(p.value, parcelas)}%` }} transition={{ type: 'spring', stiffness: 160, damping: 24, delay: k * 0.06 }} />
            </span>
            {foco === k && <small className="text-muted-foreground text-xs">{p.nota}</small>}
          </button>
        ))}
      </Liquido>
    </Tarjeta>
  )
}

/** Qué se siembra: parcelas por cultivo, con el mismo leaderboard de devl que los municipios. */
function Cultivos({ className, cultivos = [], total }) {
  // "Otros" (la cola que junta el servidor) y "Sin cultivo" no compiten: van al pie.
  const aparte = cultivos.filter((c) => /^Otros\b|^Sin cultivo$/.test(c.cultivo))
  const entries = useMemo(() => cultivos.filter((c) => !aparte.includes(c)).map((c) => ({ id: c.cultivo, name: c.cultivo, score: c.cantidad })), [cultivos]) // eslint-disable-line react-hooks/exhaustive-deps
  const top = entries[0]
  return (
    <Leaderboard className={cn('h-full max-w-none', className)} title={top ? `${top.name} va en ${pct(top.score, total)} % de las parcelas` : 'Aún no hay cultivos'} caption="Parcelas por cultivo"
      entries={entries} locale="es-MX" visible={7}
      pie={aparte.length ? aparte.map((c) => `${c.cultivo}: ${c.cantidad.toLocaleString('es-MX')}`).join(' · ') : `${entries.length} cultivos`} />
  )
}

function SolGauge({ i, className, hsp }) {
  return (
    <Tarjeta i={i} className={className} titulo={hsp == null ? 'Aún no hay datos de sol' : hsp >= 5 ? `La región promedia ${hsp.toLocaleString('es-MX')} h de sol` : `La región promedia menos de 5 h de sol`} nota="Horas solares pico, promedio de las parcelas">
      <div className="relative mx-auto mt-auto w-full max-w-[230px] pt-2">
        <Gauge value={hsp == null ? 0 : (hsp / 7) * 100} activeFill="var(--chart-3)" totalNotches={32} spacing={26} minWidth={0} notchCornerRadius={2} />
        <div className="pointer-events-none absolute inset-0 grid place-content-center pt-3 text-center leading-none">
          <span className="num font-semibold text-3xl tracking-tight">{hsp == null ? '—' : <Odometer value={hsp} locale="es-MX" format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} />}</span>
          <span className="mt-1 text-muted-foreground text-xs">de 7 h posibles</span>
        </div>
      </div>
      <p className="-mt-1 text-center text-muted-foreground text-xs">Con más de 5 h, un panel de 400 W rinde lo que el cálculo supone.</p>
    </Tarjeta>
  )
}

function Municipios({ municipios = [], total, visible }) {
  // El servidor junta la cola como "Otros (N)": no es un municipio, va al pie.
  const otros = municipios.find((m) => /^Otros\b/.test(m.municipio))
  const entries = useMemo(() => municipios.filter((m) => !/^Otros\b/.test(m.municipio)).map((m) => ({ id: m.municipio, name: m.municipio, score: m.cantidad })), [municipios])
  const top = entries[0]
  const conParcelas = entries.length + (Number(otros?.municipio.match(/\d+/)?.[0]) || 0)
  return (
    <Leaderboard className="h-full max-w-none" title={top ? `${top.name} reúne ${pct(top.score, total)} % de las parcelas` : 'Aún no hay parcelas'} caption="Parcelas por municipio" entries={entries} locale="es-MX" visible={visible}
      pie={`${conParcelas} municipios con parcelas${otros ? ` · ${otros.cantidad.toLocaleString('es-MX')} más en otros ${conParcelas - entries.length}` : ''}`} />
  )
}

/**
 * Cuánto creció el total de parcelas y de propuestas. El total de cada mes se
 * reconstruye hacia atrás desde el de hoy restando las altas (no cuenta las
 * bajas, que el servidor no manda por mes).
 */
function Crecimiento({ tendencias, kpis }) {
  const acumulado = (serie, hoy, n) => {
    const v = (serie ?? []).map((x) => x.cantidad)
    const out = [hoy]
    for (let k = v.length - 1; k > v.length - n && k > 0; k -= 1) out.unshift(out[0] - v[k])
    return out
  }
  return (
    <SinceYouLeft className="h-full max-w-none" title="Cómo ha crecido"
      periods={[{ id: '3', label: '3 meses' }, { id: '6', label: '6 meses' }, { id: '12', label: '12 meses' }]}
      metrics={[
        { id: 'p', label: 'Parcelas', series: { 3: acumulado(tendencias?.parcelas, kpis.parcelas, 3), 6: acumulado(tendencias?.parcelas, kpis.parcelas, 6), 12: acumulado(tendencias?.parcelas, kpis.parcelas, 12) }, good: 'up' },
        { id: 'pr', label: 'Propuestas', series: { 3: acumulado(tendencias?.proyectos, kpis.proyectos, 3), 6: acumulado(tendencias?.proyectos, kpis.proyectos, 6), 12: acumulado(tendencias?.proyectos, kpis.proyectos, 12) }, good: 'up' },
      ]} />
  )
}
