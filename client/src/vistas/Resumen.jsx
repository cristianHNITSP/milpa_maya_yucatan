import { useState } from 'react'
import { DocumentosEnCurso } from '@/simdes/DocumentosEnCurso'
import { motion } from 'motion/react'
import { FileCheckIcon, Undo2Icon, ArrowRightIcon, CloudRainIcon, DownloadIcon, DropletsIcon, EllipsisIcon, FilePlus2Icon, FileTextIcon, LayersIcon, MapPinIcon, PlusIcon, SproutIcon, SunIcon, Trash2Icon, UserRoundIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '@/components/coss/menu'
import { DropletButton } from '@/components/devl/droplet-button'
import { LavaLamp } from '@/components/devl/lava-lamp'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { SeccionesDeslizables } from '@/simdes/SeccionesDeslizables'
import { useMapaEnTransicion } from '@/mapa/transicion'
import { MilestoneRail } from '@/components/devl/milestone-rail'
import { Odometer } from '@/components/devl/odometer'
import { BellQuiet } from '@/components/devl/bell-quiet'
import { cn } from '@/lib/utils'
import { apiFetch } from '@/lib/apiCliente'
import { avisoError, avisoInfo, avisoOk } from '@/lib/avisos'
import { confirmar } from '@/lib/confirmar'
import { recargarConteos } from '@/lib/conteos'
import { descargarReporte, useMiResumen } from '@/lib/miResumen'
import { caminoTracker } from '@/lib/estadoParcela'
import { SOLO_LECTURA } from '@/lib/soloLectura'
import { useAuth, useCuenta } from '@/lib/sesion'
import { Tarjeta, ent } from '@/simdes/Tarjeta'
import { Cifras } from '@/simdes/Cifras'
import { EsqueletoResumen, EsqueletoEliminados } from '@/simdes/Esqueletos'
import { Fallo } from '@/simdes/Fallo'
import { Hojita } from '@/simdes/Hojita'
import { SplitCard } from '@/components/devl/split-card'
import { OrderTracker } from '@/components/devl/order-tracker'
import { MetricCard } from '@/components/devl/metric-card'
import { StatusPill } from '@/components/devl/status-pill'
import { CLASE_OBJETIVO, Liquido, objetivo } from '@/simdes/Liquido'
import { BarraEleccion, BotonElegir, MarcaEleccion, avisarFallidos, useEleccion } from '@/simdes/BarraEleccion'
import { navegar } from '@/lib/ruta'
import { pedirDocumento } from '@/lib/documento'

const pesos = (n) => (n == null ? '—' : `$${Math.round(n).toLocaleString('es-MX')}`)
const NOMBRE_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const Mayus = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t)
const num = (n, d = 2) => (n == null ? '—' : Number(n).toLocaleString('es-MX', { maximumFractionDigits: d }))
const hoy = () => { const s = new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' }); return s[0].toUpperCase() + s.slice(1) }
const haceCuanto = (iso) => {
  if (!iso) return ''
  const d = Math.floor((new Date(new Date().toDateString()) - new Date(new Date(iso).toDateString())) / 86400000)
  return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`
}
const ESTADO = {
  borrador: { label: 'Borrador', clase: 'bg-muted text-muted-foreground' },
  calculado: { label: 'Propuesta lista', clase: 'bg-success/12 text-success-foreground' },
  aprobado: { label: 'Aprobada', clase: 'bg-info/12 text-info-foreground' },
  instalado: { label: 'Instalada', clase: 'bg-primary/12 text-primary' },
  obsoleto: { label: 'Por recalcular', clase: 'bg-warning/14 text-warning-foreground' },
}
/** "Este mes en Kinchil: 4.4 h de sol al día y 38 mm de lluvia." (de la serie mes a mes del clima) */
const hoyEn = (c) => {
  const m = c?.meses?.find((x) => x.mes === new Date().getMonth() + 1)
  return m ? `Este mes en ${c.municipio}: ${num(m.hsp, 1)} h de sol al día y ${num(m.precipitacion_mm, 0)} mm de lluvia.` : null
}
const Estado = ({ e }) => { const x = ESTADO[e] ?? ESTADO.borrador; return <span className={cn('shrink-0 rounded-full px-2 py-0.5 font-medium text-[11px]', x.clase)}>{x.label}</span> }
const SECCIONES = ['resumen', 'proyectos', 'reportes']

/**
 * Mi resumen, con datos reales (lib/miResumen.js) y sus acciones: abrir la
 * parcela, pedir el PDF de una propuesta, descargarlo, borrar una propuesta o un
 * documento (con confirmación; el documento se puede deshacer). Arriba el saludo
 * sobre la lámpara de lava de devl con LO PRIMERO que conviene hacer, según cómo
 * va tu cuenta (no un botón fijo).
 */
export default function Resumen({ ir, onNueva }) {
  const mapaNaciendo = useMapaEnTransicion() // «Nueva parcela» espera mientras nace un mapa (mapa/transicion.js)
  const { perfil } = useAuth()
  const cuenta = useCuenta()
  const { r, error, recargar } = useMiResumen(perfil)
  const [seccion, setSeccion] = useState('resumen')

  if (!r) return error ? <div className="p-3 @xl:p-6"><Fallo error={error} reintentar={recargar} que="tu resumen" /></div> : <EsqueletoResumen />
  const recargarTodo = () => { recargar({ silencioso: true }); recargarConteos() }

  // Lo primero: sin parcelas, trazar; con pendientes, ir a ellas; sin municipio, el perfil; si todo va bien, las propuestas.
  const primero = r.parcelas.length === 0
    ? (SOLO_LECTURA
      ? { texto: 'Aún no tienes parcelas.', boton: 'Ver el mapa', icono: <MapPinIcon />, accion: () => ir('mapa') }
      : { texto: 'Aún no tienes parcelas. Traza la primera y calculamos su riego solar.', boton: 'Trazar mi parcela', icono: <PlusIcon />, accion: onNueva ?? (() => ir('mapa')) })
    : r.pendientes.length
      ? { texto: hoyEn(r.clima) ?? 'Abajo está lo que le falta a tus parcelas.', boton: 'Ir a mis parcelas', icono: <SproutIcon />, accion: () => ir('parcelas') }
      : !perfil?.municipio_id
        ? { texto: 'Agrega tu municipio para ver el clima de tu zona.', boton: 'Ir a mi perfil', icono: <UserRoundIcon />, accion: () => ir('perfil') }
        : { texto: hoyEn(r.clima) ?? `Tus ${r.listas.length} propuestas están listas.`, boton: 'Ver mis propuestas', icono: <ArrowRightIcon />, accion: () => setSeccion('proyectos') }

  return (
    <div className="grid gap-3 p-3 @xl:gap-4 @xl:p-4 @3xl:p-6">
      <motion.section {...ent(0)} className="overflow-hidden rounded-2xl border bg-card">
        <LavaLamp className="min-h-[200px] @3xl:min-h-[220px] [&>div[aria-hidden]]:[mask-image:linear-gradient(to_bottom,transparent_45%,black_95%)] @3xl:[&>div[aria-hidden]]:[mask-image:linear-gradient(to_right,transparent_38%,black_78%)]" intensity={0.38} goo={14} followPointer={false}>
          <div className="relative grid gap-5 p-5 @3xl:grid-cols-[minmax(0,1fr)_auto] @3xl:items-end @3xl:p-7">
            <div>
              <p className="text-muted-foreground text-sm">{hoy()}</p>
              <h2 className="mt-1 font-semibold text-3xl tracking-tight @3xl:text-4xl">Hola, {cuenta.nombre.split(' ')[0]}</h2>
              <p className="mt-2 max-w-lg text-[15px]">{primero.texto}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <DropletButton size="lg" onClick={primero.accion}>{primero.icono} {primero.boton}</DropletButton>
              {r.parcelas.length > 0 && !SOLO_LECTURA && <Button variant="ghost" disabled={mapaNaciendo} onClick={onNueva ?? (() => ir('mapa'))}><PlusIcon /> Nueva parcela</Button>}
            </div>
          </div>
        </LavaLamp>
        <div className="overflow-x-auto border-t px-3 py-2.5 [scrollbar-width:none] @3xl:px-5">
          <LiquidSegments size="sm" aria-label="Secciones de Mi resumen" value={seccion} onValueChange={setSeccion} className="touch-pan-x"
            options={[{ value: 'resumen', label: 'Resumen' }, { value: 'proyectos', label: 'Propuestas', count: r.proyectos.length || undefined }, { value: 'reportes', label: 'Documentos', count: r.totalReportes || undefined }]} />
        </div>
      </motion.section>

      {/* Con el dedo se desliza de lado para pasar a la sección vecina */}
      <SeccionesDeslizables valor={seccion} valores={SECCIONES} onCambiar={setSeccion}
          className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 *:min-w-0 @xl:gap-4 @4xl:grid-cols-12">
          {seccion === 'resumen' && <SeccionResumen r={r} ir={ir} />}
          {seccion === 'proyectos' && <ConPapelera tipo="proyectos" alCambiar={recargarTodo}>{(verEliminados) => <SeccionProyectos r={r} ir={ir} alCambiar={recargarTodo} verEliminados={verEliminados} />}</ConPapelera>}
          {seccion === 'reportes' && <ConPapelera tipo="reportes" alCambiar={recargarTodo}>{(verEliminados) => <SeccionReportes r={r} alCambiar={recargarTodo} verEliminados={verEliminados} />}</ConPapelera>}
      </SeccionesDeslizables>
    </div>
  )
}

/**
 * El resumen responde UNA pregunta: ¿qué le falta a mis parcelas y cuánto saldría
 * su riego? Lo que falta va primero y es lo que se toca (la gota de devl corre por
 * los renglones); la inversión es la cifra grande; lo demás, en pequeño.
 */
function SeccionResumen({ r, ir }) {
  const n = r.parcelas.length
  const m = r.reciente
  return (
    <>
      {/* 1. Tus parcelas: lo que falta y lo que costaria, en UN marco con un encabezado */}
      <Marco i={1} className="@4xl:col-span-12" titulo="Tus parcelas"
        nota={r.pendientes.length ? `A ${r.pendientes.length} ${r.pendientes.length === 1 ? 'le falta algo' : 'les falta algo'} para tener su propuesta` : `Las ${n} tienen lo necesario`}
        extra={<Button size="sm" variant="ghost" onClick={() => ir('parcelas')}>Ver todas <ArrowRightIcon /></Button>}>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @4xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @4xl:items-stretch">
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-2">
            <p className="flex items-center gap-2 font-medium text-sm"><Hojita animo={r.pendientes.length ? 'pensativo' : 'feliz'} tam={28} sombra={false} />{r.pendientes.length ? 'Lo que falta' : 'Listas'}</p>
            <Liquido className="entra-escalonado grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
              {(r.pendientes.length ? r.pendientes : r.listas).slice(0, 5).map((p) => (
                <button key={p.id} type="button" {...objetivo} onClick={() => ir('parcelas', p.id)}
                  className={cn(CLASE_OBJETIVO, 'group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring')}>
                  <span className={cn('size-2.5 shrink-0 rounded-full', p.tono === 'warning' ? 'bg-warning' : p.tono === 'info' ? 'bg-info' : 'bg-success')} />
                  <span className="min-w-0 flex-1"><b className="block truncate font-medium">{p.nombre}</b><small className="block truncate text-muted-foreground text-xs">{p.pendiente ?? p.estado}</small></span>
                  <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" />
                </button>
              ))}
            </Liquido>
          </div>
          {r.listas.length > 0 && (
            <div className="rounded-xl bg-muted/50 p-4">
              <SplitCard className="max-w-none border-0 bg-transparent p-0 shadow-none" title="Lo que costaría su riego" maxRows={5} good="up"
                periods={[
                  { id: 'costo', label: 'Costo', format: (v) => `$${Math.round(v).toLocaleString('es-MX')}`, parts: r.listas.map((p) => ({ id: String(p.id), label: p.nombre, value: Math.round(p.cifras?.costo ?? 0) })) },
                  { id: 'kwp', label: 'Paneles', format: (v) => `${num(v)} kWp`, parts: r.listas.map((p) => ({ id: String(p.id), label: p.nombre, value: p.cifras?.kwp ?? 0 })) },
                  { id: 'ha', label: 'Superficie', format: (v) => `${num(v)} ha`, parts: r.parcelas.map((p) => ({ id: String(p.id), label: p.nombre, value: (p.areaM2 ?? 0) / 10000 })) },
                ]} />
            </div>
          )}
        </div>
      </Marco>

      {/* 2. La parcela en la que trabajaste por ultima vez: su camino y lo que sigue */}
      {m && (
        <Marco i={2} className="@4xl:col-span-12" titulo={`La más reciente: ${m.nombre}`} nota={[m.municipio, m.cultivo].filter(Boolean).join(', ')}
          extra={<Button size="sm" variant="outline" onClick={() => ir('parcelas', m.id)}>Abrir la parcela <ArrowRightIcon /></Button>}>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @4xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] @4xl:items-start">
            <OrderTracker className="max-w-none border-0 bg-transparent shadow-none [&>div:first-child]:hidden" {...caminoTracker(m)} visibleEvents={2}
              icono={<SproutIcon className="size-5" />} iconoListo={<FileCheckIcon className="size-5" />} />
            <div className="grid content-start gap-3 rounded-xl bg-primary/8 p-4">
              {m.cifras?.costo != null ? (
                <>
                  <p className="text-muted-foreground text-sm">Costo de su riego</p>
                  <p className="font-semibold text-[36px] text-primary leading-none tracking-tight tabular-nums">${Math.round(m.cifras.costo).toLocaleString('es-MX')}</p>
                  <p className="text-sm"><b className="font-semibold tabular-nums">{num(m.cifras.kwp)} kWp</b> <span className="text-muted-foreground">de paneles</span>{m.cifras.deficit != null && <>, <b className="font-semibold tabular-nums">{num(m.cifras.deficit)} m³</b> <span className="text-muted-foreground">de agua al día</span></>}</p>
                </>
              ) : <p className="font-medium text-warning-foreground">{m.detalle}</p>}
            </div>
          </div>
        </Marco>
      )}

      {/* 3. El clima de tu municipio */}
      <Clima c={r.clima} ir={ir} ancho="@4xl:col-span-12" />
    </>
  )
}

/** Un marco por pregunta: un encabezado (titulo, nota y su accion) y las piezas dentro, sin tarjetas propias. */
function Marco({ titulo, nota, extra, className, children, i = 0 }) {
  return (
    <motion.section {...ent(i)} className={cn('@container min-w-0 rounded-2xl border bg-card p-4 @xl:p-5', className)}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-[min(100%,14rem)] flex-1"><h2 className="font-semibold text-lg leading-tight tracking-tight">{titulo}</h2>{nota && <p className="mt-0.5 text-muted-foreground text-sm">{nota}</p>}</div>
        {extra}
      </header>
      {children}
    </motion.section>
  )
}

function Clima({ c, ir, ancho }) {
  if (!c?.meses?.length) {
    return (
      <Tarjeta i={4} className={ancho} titulo="El clima de tu zona" nota="Horas de sol, lluvia y agua subterránea">
        <div className="flex flex-wrap items-center gap-3">
          <MapPinIcon className="size-5 text-muted-foreground" />
          <p className="flex-1 text-muted-foreground text-sm">Agrega tu municipio en tu perfil para verlo.</p>
          <Button size="sm" variant="outline" onClick={() => ir('perfil')}>Ir a mi perfil</Button>
        </div>
      </Tarjeta>
    )
  }
  const pts = (k) => c.meses.map((m) => ({ label: Mayus(NOMBRE_MES[m.mes - 1]).slice(0, 3), values: [m[k]] }))
  return (
    <Marco i={3} className={ancho} titulo={`El clima de ${c.municipio}`} nota="Recorre los meses con el puntero o las flechas: así se calcula cuánto regar">
      {/* minmax(0,1fr): la gráfica fija su ancho en px; con una pista «auto» ya no se dejaba encoger y se salía de la tarjeta. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @4xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] @4xl:items-center">
        <MetricCard className="min-w-0 max-w-none border-0 bg-transparent p-0 shadow-none" title="Este mes" locale="es-MX" format={{ maximumFractionDigits: 1 }} delta={false} foco={new Date().getMonth()}
          series={[{ name: c.municipio }]}
          ranges={[
            { id: 'lluvia', label: 'Lluvia', caption: 'de lluvia en el mes', unidad: 'mm', points: pts('precipitacion_mm') },
            { id: 'sol', label: 'Sol', caption: 'de sol pico al día', unidad: 'h', points: pts('hsp') },
            { id: 'eto', label: 'Evaporación', caption: 'se evaporan al día', unidad: 'mm', points: pts('et0_mm_dia') },
          ]} />
        <dl className="grid grid-cols-2 gap-3 rounded-xl bg-muted/50 p-4 text-sm">
          {[['Sol al día', `${num(c.hsp, 1)} h`], ['Lluvia al mes', `${num(c.precipitacion_mm, 0)} mm`], ['Se evapora', `${num(c.et0_mm_dia, 1)} mm/día`], ['Agua subterránea', c.nivel_freatico_m != null ? `${num(c.nivel_freatico_m, 1)} m` : 'Sin dato']].map(([e, v]) => (
            <div key={e}><dt className="text-muted-foreground text-xs">{e}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>
          ))}
          <p className="col-span-2 text-muted-foreground text-xs">Promedio del año en {c.municipio}{c.origen_nivel_freatico === 'interpolado' ? '; el agua subterránea es un estimado de los pozos cercanos' : ''}.</p>
        </dl>
      </div>
    </Marco>
  )
}

/* ── Propuestas: abrir, pedir su PDF, borrar ── */
function SeccionProyectos({ r, ir, alCambiar, verEliminados }) {
  const e = useEleccion()
  const { esInvitado, pedirRegistro } = useAuth()
  // Invitado: no guarda propuestas, pero lo que calculó ES su propuesta mientras dure la sesión. Antes
  // decía «Aún no hay propuestas» con todo calculado (reportado: «no tiene sentido»).
  if (!r.proyectos.length && esInvitado && r.listas.length) return <CalculosDeInvitado r={r} ir={ir} pedirRegistro={pedirRegistro} />
  if (!r.proyectos.length) return <Vacio titulo="Aún no hay propuestas" texto="Calcula una parcela y aquí quedará su propuesta." boton="Ir a mis parcelas" onClick={() => ir('parcelas')} />
  // Con qué supuestos, el detalle técnico y uno por zona: lo pregunta lib/documento.jsx.
  const pedirPdf = (p, nombre) => pedirDocumento({ proyectoId: p.id, nombre, zonas: p.zonas?.length ?? p.num_zonas ?? 1, alCambiar })
  // Como en la app (MiResumenPage, manual 10.3): va a Eliminadas, se puede deshacer y, a
  // elección, se lleva su parcela en la MISMA transacción (?con_parcela=1). Sus documentos NO
  // se van: son lo que el agricultor se llevó y se siguen descargando (reporte.proyecto_id
  // es SET NULL desde la migración c9d4a1e70b53).
  const borrar = async (p, nombre) => {
    const docs = r.reportes.filter((d) => d.proyecto_id === p.id).length
    const hayPar = p.parcela_id != null
    const r2 = await confirmar({ titulo: `¿Eliminar la propuesta de ${nombre}?`,
      descripcion: `Pasa a Eliminadas: desde ahí se restaura o se borra para siempre.${hayPar ? ' La parcela se queda en Mis parcelas, salvo que la mandes también.' : ''}${docs ? ` ${docs === 1 ? 'Su documento se queda' : `Sus ${docs} documentos se quedan`} y se puede${docs === 1 ? '' : 'n'} seguir descargando.` : ''}`,
      confirmar: hayPar ? 'Solo la propuesta' : 'A Eliminadas', riesgo: 'medio',
      ...(hayPar ? { extra: { etiqueta: 'La propuesta y su parcela', valor: 'con_parcela' } } : {}),
      cambios: [{ etiqueta: 'Propuesta', antes: `${nombre} · ${num(p.potencia_fv_kwp)} kWp · ${pesos(p.costo_total_mxn)}`, despues: 'En Eliminadas' }, ...(docs ? [{ etiqueta: 'Documentos', despues: `${docs} se quedan en Documentos` }] : [])] })
    if (!r2) return
    const par = r2 === 'con_parcela' ? '?con_parcela=1' : ''
    try {
      const res = await apiFetch(`/api/calculos/proyectos/${p.id}${par}`, { method: 'DELETE' })
      alCambiar()
      avisoOk(fraseProp(`La propuesta de ${nombre}`, res?.parcelas, 'a Eliminadas'), { accion: { label: 'Deshacer', onClick: async () => {
        try {
          await apiFetch(`/api/calculos/proyectos/${p.id}/restaurar${par}`, { method: 'POST' })
          alCambiar(); avisoOk(`La propuesta de ${nombre} volvió.`)
        } catch (err) { avisoError(err, 'No se pudo deshacer.') }
      } } })
    } catch (err) { avisoError(err, 'No se pudo eliminar la propuesta.') }
  }
  // Varias de una vez (como MiResumenPage): la MISMA pregunta del par que con una sola.
  const borrarVarias = async () => {
    const ps = r.proyectos.filter((p) => e.ids.has(p.id))
    if (!ps.length) return
    const conPar = ps.filter((p) => p.parcela_id != null).length
    const n = ps.length, todas = n === r.proyectos.length
    const r2 = await confirmar({ titulo: todas ? '¿Eliminar TODAS tus propuestas?' : `¿Eliminar ${n} ${n === 1 ? 'propuesta' : 'propuestas'}?`,
      descripcion: `Pasan a Eliminadas: desde ahí se restauran o se borran para siempre.${conPar ? ' Sus parcelas se quedan en Mis parcelas, salvo que las mandes también.' : ''} Sus documentos se quedan y se siguen descargando.`,
      confirmar: conPar ? 'Solo las propuestas' : 'A Eliminadas', riesgo: 'medio',
      ...(conPar ? { extra: { etiqueta: 'Las propuestas y sus parcelas', valor: 'con_parcela' } } : {}),
      cambios: ps.slice(0, 4).map((p) => ({ etiqueta: 'Propuesta', antes: r.parcelaDe[p.parcela_id]?.nombre ?? p.nombre_proyecto ?? `#${p.id}`, despues: 'En Eliminadas' })).concat(n > 4 ? [{ etiqueta: 'Y', antes: `${n - 4} más` }] : []) })
    if (!r2) return
    try {
      const res = await apiFetch('/api/calculos/proyectos/eliminar-varios', { method: 'POST', body: JSON.stringify({ ids: ps.map((p) => p.id), con_parcela: r2 === 'con_parcela' }) })
      const hechas = res?.ok?.length ?? 0
      e.salir(); alCambiar()
      avisarFallidos(res?.fallidos, navegar)
      if (hechas) avisoOk(fraseProp(hechas === 1 ? 'Una propuesta' : `${hechas} propuestas`, res?.parcelas, 'a Eliminadas', 'a Eliminadas'), { descripcion: 'Desde Eliminadas las recuperas o las borras del todo.', accion: { label: 'Ir a Eliminadas', onClick: verEliminados } })
    } catch (err) { avisoError(err, 'No se pudieron eliminar las propuestas.') }
  }
  return (
    <motion.section {...ent(1)} className="overflow-hidden rounded-2xl border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-2.5"><h2 className="font-medium text-[15px]">Tus propuestas</h2><span className="ms-auto text-muted-foreground text-xs">{r.listas.length} listas de {r.proyectos.length}</span>{!SOLO_LECTURA && <BotonElegir e={e} />}</header>
      <BarraEleccion e={e} todos={r.proyectos.map((p) => p.id)}>
        <DropletButton size="sm" tone="destructive" disabled={!e.ids.size} onClick={borrarVarias}><Trash2Icon /> A Eliminadas</DropletButton>
      </BarraEleccion>
      <ul className="grid gap-1 p-2">
        {r.proyectos.map((p) => {
          const parcela = r.parcelaDe[p.parcela_id]
          const nombre = parcela?.nombre ?? p.nombre_proyecto ?? `parcela #${p.parcela_id}`
          const elegida = e.ids.has(p.id)
          return (
            <li key={p.id} className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-xl px-3 py-2.5 hover:bg-accent/50 @3xl:grid-cols-[minmax(0,1.5fr)_auto_6rem_7rem_auto]', elegida && 'bg-primary/8 ring-1 ring-primary/40 hover:bg-primary/10')}>
              <button type="button" aria-pressed={e.activa ? elegida : undefined} onClick={() => (e.activa ? e.alternar(p.id) : ir('parcelas', p.parcela_id))} className="flex min-w-0 items-center gap-3 text-left outline-none focus-visible:underline">
                {e.activa && <MarcaEleccion elegida={elegida} />}
                <span className="min-w-0"><b className="block truncate font-medium">{nombre}</b><small className="text-muted-foreground text-xs">{[parcela?.municipio, parcela?.cultivo?.toLowerCase?.(), haceCuanto(p.created_at)].filter(Boolean).join(', ')}</small></span>
              </button>
              <span className="hidden @3xl:block"><Estado e={p.estado_proyecto} /></span>
              <span className="num hidden text-end text-sm @3xl:block">{num(p.potencia_fv_kwp)} kWp</span>
              <span className="num hidden text-end font-medium text-sm @3xl:block">{pesos(p.costo_total_mxn)}</span>
              {e.activa ? <span className="size-8" /> : <Menu>
                <MenuTrigger render={<Button size="icon-sm" variant="ghost" aria-label={`Acciones de ${nombre}`} />}><EllipsisIcon /></MenuTrigger>
                <MenuPopup align="end" className="w-52">
                  <MenuItem onClick={() => ir('parcelas', p.parcela_id)}><SproutIcon />Abrir la parcela</MenuItem>
                  <MenuItem disabled={SOLO_LECTURA} onClick={() => pedirPdf(p, nombre)}><FilePlus2Icon />Preparar el PDF</MenuItem>
                  <MenuSeparator />
                  <MenuItem variant="destructive" onClick={() => borrar(p, nombre)}><Trash2Icon />Eliminar propuesta</MenuItem>
                </MenuPopup>
              </Menu>}
            </li>
          )
        })}
      </ul>
    </motion.section>
  )
}

/* ── Documentos: descargar, borrar (con deshacer) ── */
// `generando` es el estado real del servidor (antes se buscaba pendiente/procesando y uno en curso salía «Listo hace…»).
const ESTADO_DOC = { listo: null, generando: 'En preparación', pendiente: 'En preparación', procesando: 'En preparación', error: 'No se pudo generar' }
function SeccionReportes({ r, alCambiar, verEliminados }) {
  const [bajando, setBajando] = useState(null)
  const e = useEleccion()
  if (!r.reportes.length) return <Vacio titulo="Aún no hay documentos" texto="Desde Propuestas puedes preparar el PDF para llevar al banco o a la reunión del ejido." />
  const bajar = async (d) => {
    setBajando(d.id)
    try { await descargarReporte(d.id, `Propuesta ${d.parcela_nombre ?? d.titulo ?? d.id}`) } catch (err) { avisoError(err, 'No se pudo descargar.') } finally { setBajando(null) }
  }
  const borrar = async (d) => {
    const ok = await confirmar({ titulo: '¿Quitar este documento?', descripcion: 'Pasa a Eliminados: desde ahí se restaura o se borra para siempre. Su propuesta no se toca.', confirmar: 'Quitar', riesgo: 'medio', cambios: [{ etiqueta: 'Documento', antes: d.titulo ?? `Propuesta, ${d.parcela_nombre ?? d.id}` }] })
    if (!ok) return
    try {
      await apiFetch(`/api/reportes/${d.id}`, { method: 'DELETE' })
      alCambiar()
      avisoOk('Documento a Eliminados.', { accion: { label: 'Deshacer', onClick: async () => { try { await apiFetch(`/api/reportes/${d.id}/restaurar`, { method: 'POST' }); alCambiar() } catch (err) { avisoError(err, 'No se pudo deshacer.') } } } })
    } catch (err) { avisoError(err, 'No se pudo quitar el documento.') }
  }
  const quitarVarios = async () => {
    const ids = [...e.ids], n = ids.length
    const ok = await confirmar({ titulo: n === r.reportes.length ? '¿Quitar TODOS tus documentos?' : `¿Quitar ${n} ${n === 1 ? 'documento' : 'documentos'}?`,
      descripcion: 'Pasan a Eliminados: el archivo no se borra, se restaura y se sigue descargando. Sus propuestas no se tocan.', confirmar: 'Quitar', riesgo: 'medio',
      cambios: [{ etiqueta: 'Documentos', antes: `${n}`, despues: 'En Eliminados' }] })
    if (!ok) return
    try {
      const res = await apiFetch('/api/reportes/eliminar-varios', { method: 'POST', body: JSON.stringify({ ids }) })
      const hechos = res?.ok?.length ?? 0
      e.salir(); alCambiar()
      avisarFallidos(res?.fallidos, navegar)
      if (hechos) avisoOk(`${hechos === 1 ? 'Un documento' : `${hechos} documentos`} a Eliminados.`, { descripcion: 'Desde Eliminados los recuperas o los borras del todo.', accion: { label: 'Ir a Eliminados', onClick: verEliminados } })
    } catch (err) { avisoError(err, 'No se pudieron quitar los documentos.') }
  }
  return (
    <>
    {/* Lo que se está preparando, etapa por etapa y con su lugar en la fila (simdes/DocumentosEnCurso.jsx). */}
    <DocumentosEnCurso reportes={r.reportes} alCambiar={alCambiar} />
    <motion.section {...ent(1)} className="overflow-hidden rounded-2xl border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-2.5"><h2 className="font-medium text-[15px]">Tus documentos</h2><span className="ms-auto text-muted-foreground text-xs @max-xl:hidden">Para llevar al banco o a la reunión del ejido</span><BotonElegir e={e} /></header>
      <BarraEleccion e={e} todos={r.reportes.map((d) => d.id)} femenino={false}>
        <DropletButton size="sm" tone="destructive" disabled={!e.ids.size} onClick={quitarVarios}><Trash2Icon /> A Eliminados</DropletButton>
      </BarraEleccion>
      <ul className="divide-y">
        {r.reportes.filter((d) => d.estado !== 'generando').map((d) => {
          const nota = ESTADO_DOC[d.estado]
          const elegido = e.ids.has(d.id)
          return (
            <li key={d.id} aria-pressed={e.activa ? elegido : undefined} onClick={e.activa ? () => e.alternar(d.id) : undefined}
              className={cn('flex items-center gap-3 px-5 py-3', e.activa && 'cursor-pointer hover:bg-accent/50', elegido && 'bg-primary/8')}>
              {e.activa && <MarcaEleccion elegida={elegido} />}
              <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg', d.estado === 'error' ? 'bg-destructive/10 text-destructive-foreground' : nota ? 'bg-warning/12 text-warning-foreground' : 'bg-info/10 text-info-foreground')}><FileTextIcon className="size-4" /></span>
              <span className="min-w-0 flex-1"><b className="block truncate font-medium text-sm">{d.titulo ?? `Propuesta, ${d.parcela_nombre ?? `#${d.proyecto_id}`}`}</b>
                {/* En preparación: la píldora de devl rueda por lo que está haciendo el servidor */}
                {nota && d.estado !== 'error'
                  ? <StatusPill className="mt-1" size="sm" loop phases={['Juntando los datos', 'Dibujando el plano', 'Armando el PDF']} doneLabel="Listo" />
                  : <small className="text-muted-foreground text-xs">{[nota ?? `Listo ${haceCuanto(d.generado_en ?? d.created_at)}`, d.tamano_bytes && `${Math.round(d.tamano_bytes / 1024)} KB`, d.version > 1 && `versión ${d.version}`, d.proyecto_estado === 'papelera' && 'su propuesta está en Eliminados'].filter(Boolean).join(' · ')}</small>}</span>
              {!e.activa && d.estado === 'listo' && (
                <DropletButton size="sm" tone="neutral" disabled={bajando === d.id} onClick={() => bajar(d)} aria-label={`Descargar ${d.titulo ?? 'el documento'}`}><DownloadIcon /><span className="@max-xl:hidden">Descargar</span></DropletButton>
              )}
              {!e.activa && <Button size="icon-sm" variant="ghost" aria-label="Quitar el documento" onClick={() => borrar(d)}><Trash2Icon /></Button>}
            </li>
          )
        })}
      </ul>
    </motion.section>
    </>
  )
}

/** Lo que de verdad pasó, con su parcela si se fue con ella: «x y su parcela volvieron». */
const fraseProp = (que, pares, verbo, verboPar = verbo) => (pares ? `${que} y su parcela ${verboPar}.` : `${que} ${verbo}.`)

/* ── Eliminados (manual 10.3 y 10.5): restaurar o borrar para siempre ── */
const PAPELERA = {
  proyectos: {
    lista: '/api/calculos/proyectos?eliminados=1', clave: 'proyectos', nombre: (x) => x.nombre_proyecto ?? `Propuesta #${x.id}`, cuando: (x) => x.deleted_at ?? x.created_at,
    restaurar: (id) => `/api/calculos/proyectos/${id}/restaurar`, purgar: (id) => `/api/calculos/proyectos/${id}/permanente`, varios: '/api/calculos/proyectos', cosas: ['propuesta', 'propuestas'],
    aviso: 'La propuesta, su cálculo y su dibujo desaparecen. Sus documentos se quedan y se siguen descargando.', vacio: 'No hay propuestas eliminadas.',
    // El par, como en la app: restaurar o borrar para siempre la propuesta con su parcela.
    // Borrarla del todo con su parcela exige que la parcela ya esté en la papelera (400 si no).
    par: { consulta: '?con_parcela=1', etiqueta: 'La propuesta y su parcela', nota: (q) => (q === 'restaurar' ? ' Si su parcela también está en la papelera, puede volver con ella.' : ' Con su parcela, solo si la parcela ya está en la papelera.'), cuenta: 'parcelas' },
  },
  reportes: {
    lista: '/api/reportes?eliminados=1', clave: 'reportes', nombre: (x) => x.titulo ?? `Documento #${x.id}`, cuando: (x) => x.deleted_at ?? x.created_at,
    restaurar: (id) => `/api/reportes/${id}/restaurar`, purgar: (id) => `/api/reportes/${id}/permanente`, varios: '/api/reportes', cosas: ['documento', 'documentos'],
    aviso: 'Se borra también el PDF del servidor: ya no se podrá descargar.', vacio: 'No hay documentos eliminados.',
  },
}
function ConPapelera({ tipo, alCambiar, children }) {
  const [vista, setVista] = useState('activos')
  const cfg = PAPELERA[tipo]
  const [lista, setLista] = useState(null)
  const [ocupado, setOcupado] = useState(null)
  const traer = () => apiFetch(cfg.lista).then((d) => setLista(d[cfg.clave] ?? []), (err) => { setLista([]); avisoError(err, 'No se pudo abrir Eliminados.') })
  const cambiar = (v) => { setVista(v); if (v === 'eliminados') { setLista(null); traer() } }
  const accion = async (x, que) => {
    const nombre = cfg.nombre(x)
    const par = cfg.par && x.parcela_id != null ? cfg.par : null
    const extra = par ? { extra: { etiqueta: par.etiqueta, valor: 'par' } } : {}
    const r = await confirmar(que === 'restaurar'
      ? { titulo: `¿Restaurar ${nombre}?`, descripcion: `Vuelve a tu lista tal como estaba.${par ? par.nota(que) : ''}`, confirmar: par ? 'Solo la propuesta' : 'Restaurar', riesgo: 'bajo', ...extra, cambios: [{ etiqueta: nombre, antes: 'En Eliminados', despues: 'En tu lista' }] }
      : { titulo: `¿Borrar para siempre ${nombre}?`, descripcion: `No se puede deshacer. ${cfg.aviso}${par ? par.nota(que) : ''}`, confirmar: par ? 'Solo la propuesta' : 'Borrar para siempre', riesgo: 'maximo', ...extra, cambios: [{ etiqueta: 'Se borra', antes: nombre }] })
    if (!r) return
    const q = r === 'par' ? par.consulta : ''
    setOcupado(`${que}-${x.id}`)
    try {
      const res = await apiFetch((que === 'restaurar' ? cfg.restaurar(x.id) : cfg.purgar(x.id)) + q, { method: que === 'restaurar' ? 'POST' : 'DELETE' })
      avisoOk(fraseProp(nombre, par ? res?.[par.cuenta] : 0, que === 'restaurar' ? 'volvió a tu lista' : 'se borró para siempre', que === 'restaurar' ? 'volvieron' : 'se borraron para siempre'))
      traer(); alCambiar()
    } catch (err) { avisoError(err, que === 'restaurar' ? 'No se pudo restaurar.' : 'No se pudo borrar.') } finally { setOcupado(null) }
  }
  // TODO de una vez (pedido: «borrar todas… y en papelera y en los demás también»): restaurar todo
  // o vaciar Eliminados. Con propuestas, la misma pregunta del par que con una sola.
  const todo = async (que) => {
    const n = lista.length, [uno, varios] = cfg.cosas
    const hayPar = cfg.par && lista.some((x) => x.parcela_id != null)
    const extra = hayPar ? { extra: { etiqueta: 'Con sus parcelas', valor: 'par' } } : {}
    const r = await confirmar(que === 'restaurar'
      ? { titulo: `¿Restaurar ${n === 1 ? `1 ${uno}` : `${varios.endsWith('as') ? 'las' : 'los'} ${n} ${varios}`}?`, descripcion: `Vuelven a tu lista tal como estaban.${hayPar ? cfg.par.nota('restaurar') : ''}`, confirmar: hayPar ? `Solo ${varios}` : 'Restaurar todo', riesgo: 'bajo', ...extra, cambios: [{ etiqueta: Mayus(varios), antes: 'En Eliminados', despues: 'En tu lista' }] }
      : { titulo: '¿Vaciar Eliminados?', descripcion: `Se borran para siempre ${n === 1 ? `1 ${uno}` : `${n} ${varios}`}. No se puede deshacer. ${cfg.aviso}${hayPar ? cfg.par.nota('purgar') : ''}`, confirmar: hayPar ? `Solo ${varios}` : 'Vaciar Eliminados', riesgo: 'maximo', ...extra, cambios: [{ etiqueta: 'Se borran', antes: `${n} ${n === 1 ? uno : varios}` }] })
    if (!r) return
    setOcupado(`todo-${que}`)
    try {
      const res = await apiFetch(`${cfg.varios}/${que === 'restaurar' ? 'restaurar-varios' : 'eliminar-varios/permanente'}`, { method: 'POST', body: JSON.stringify({ ids: lista.map((x) => x.id), ...(cfg.par ? { con_parcela: r === 'par' } : {}) }) })
      const hechas = res?.ok?.length ?? 0, cuantas = `${hechas} ${hechas === 1 ? uno : varios}`
      avisarFallidos(res?.fallidos, navegar)
      if (hechas) {
        if (que === 'restaurar') avisoOk(fraseProp(Mayus(cuantas), cfg.par ? res?.[cfg.par.cuenta] : 0, hechas === 1 ? 'volvió a tu lista' : 'volvieron a tu lista', 'volvieron'), { accion: { label: 'Ver tu lista', onClick: () => cambiar('activos') } })
        else avisoInfo(fraseProp(Mayus(cuantas), cfg.par ? res?.[cfg.par.cuenta] : 0, hechas === 1 ? 'se borró para siempre' : 'se borraron para siempre', 'se borraron para siempre'), { descripcion: 'Eliminados quedó vacío.' })
      }
      traer(); alCambiar()
    } catch (err) { avisoError(err, que === 'restaurar' ? 'No se pudieron restaurar.' : 'No se pudo vaciar Eliminados.') } finally { setOcupado(null) }
  }
  return (
    <div className="grid gap-3 @4xl:col-span-12">
      <LiquidSegments size="sm" aria-label="Qué ver" value={vista} onValueChange={cambiar} className="justify-self-start"
        options={[{ value: 'activos', label: tipo === 'proyectos' ? 'Tus propuestas' : 'Tus documentos' }, { value: 'eliminados', label: 'Eliminados' }]} />
      {vista === 'activos' ? children(() => cambiar('eliminados')) : (
        <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="overflow-hidden rounded-2xl border bg-card">
          {lista == null ? <EsqueletoEliminados /> : lista.length === 0 ? <p className="p-8 text-center text-muted-foreground text-sm">{cfg.vacio}</p> : (
            <>
            <header className="flex flex-wrap items-center gap-2 border-b px-5 py-2.5">
              <span className="text-muted-foreground text-sm">{lista.length} en Eliminados</span>
              <span className="ms-auto flex gap-1.5">
                <Button size="sm" variant="outline" loading={ocupado === 'todo-restaurar'} onClick={() => todo('restaurar')}><Undo2Icon /> Restaurar todo</Button>
                <Button size="sm" variant="destructive-outline" loading={ocupado === 'todo-purgar'} onClick={() => todo('purgar')}><Trash2Icon /> Vaciar</Button>
              </span>
            </header>
            <ul className="divide-y">
              {lista.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
                  <span className="min-w-0 flex-1"><b className="block truncate font-medium text-sm">{cfg.nombre(x)}</b><small className="text-muted-foreground text-xs">Eliminado {haceCuanto(cfg.cuando(x))}</small></span>
                  <span className="flex shrink-0 gap-1.5 max-sm:w-full max-sm:[&>*]:flex-1">
                    <Button size="sm" variant="outline" loading={ocupado === `restaurar-${x.id}`} onClick={() => accion(x, 'restaurar')}><Undo2Icon /> Restaurar</Button>
                    <Button size="sm" variant="destructive-outline" loading={ocupado === `purgar-${x.id}`} onClick={() => accion(x, 'purgar')}><Trash2Icon /> Borrar para siempre</Button>
                  </span>
                </li>
              ))}
            </ul>
            </>
          )}
        </motion.section>
      )}
    </div>
  )
}

/** Lo que el invitado ya calculó: sus cifras, abrir cada parcela (ahí sale su PDF) y crear la cuenta para conservarlo. */
function CalculosDeInvitado({ r, ir, pedirRegistro }) {
  const mx = (n, d = 0) => Number(n).toLocaleString('es-MX', { maximumFractionDigits: d })
  return (
    <motion.section {...ent(1)} className="grid gap-3 @4xl:col-span-12">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-info/10 p-4 text-sm">
        <Hojita animo="feliz" tam={40} sombra={false} />
        <p className="min-w-[min(100%,16rem)] flex-1"><b className="font-medium">Tus cálculos de invitado.</b> <span className="text-muted-foreground">Se conservan mientras dure tu sesión; desde cada parcela sacas su PDF. Para guardarlos como propuestas, crea tu cuenta: no se pierde nada.</span></p>
        <DropletButton size="sm" onClick={pedirRegistro}>Crear mi cuenta</DropletButton>
      </div>
      <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
        {r.listas.map((p) => (
          <li key={p.id}>
            <button type="button" onClick={() => ir('parcelas', p.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent">
              <span className="min-w-0 flex-1"><b className="block truncate font-medium text-sm">{p.nombre}</b>
                <small className="text-muted-foreground text-xs">{[p.cifras?.kwp != null && `${mx(p.cifras.kwp, 2)} kWp de paneles`, p.cifras?.costo != null && `$${mx(p.cifras.costo)} estimado`].filter(Boolean).join(', ')}</small></span>
              <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </li>
        ))}
      </ul>
    </motion.section>
  )
}

function Vacio({ titulo, texto, boton, onClick }) {
  return (
    <motion.div {...ent(1)} className="grid justify-items-center gap-3 rounded-2xl border bg-card p-8 text-center @4xl:col-span-12">
      <BellQuiet hue="emerald" title={titulo} description={texto} />
      {boton && <DropletButton size="sm" onClick={onClick}>{boton} <ArrowRightIcon /></DropletButton>}
    </motion.div>
  )
}
