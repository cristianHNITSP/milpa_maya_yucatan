import { useEffect, useMemo, useState } from 'react'
import { animate, motion, useReducedMotion } from 'motion/react'
import { ChevronRightIcon, FileCheckIcon, HelpCircleIcon, MapPinIcon, AlertTriangleIcon, PencilIcon, CalendarIcon, ArrowLeftIcon, CableIcon, LayersIcon, PanelTopIcon, WavesIcon, ChevronDownIcon, ClockIcon, DownloadIcon, DropletsIcon, FilePlus2Icon, GaugeIcon, MapIcon, RouteIcon, SproutIcon, SunIcon, Trash2Icon, ZapIcon, ExternalLinkIcon, PhoneIcon } from 'lucide-react'
import { Area, AreaChart } from '@/components/charts/area-chart'
import { Grid } from '@/components/charts/grid'
import { ChartTooltip, TooltipContent } from '@/components/charts/tooltip'
import { XAxis } from '@/components/charts/x-axis'
import { YAxis } from '@/components/charts/y-axis'
import { DropletButton } from '@/components/devl/droplet-button'
import { EmptyBag } from '@/components/devl/empty-bag'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { colorDeZona } from '@/lib/zonaColor'
import { SeccionesDeslizables } from '@/simdes/SeccionesDeslizables'
import { SkeletonSweep, SkeletonSweepBlock } from '@/components/devl/skeleton-sweep'
import { cn } from '@/lib/utils'
import { apiFetch } from '@/lib/apiCliente'
import { avisoError, avisoOk, mensajeDeError } from '@/lib/avisos'
import { useAuth } from '@/lib/sesion'
import { usePreferencias } from '@/lib/preferencias'
import { confirmar } from '@/lib/confirmar'
import { useMotivo } from '@/lib/motivo'
import { resortes } from '@/lib/resortes'
import { useSinBajar } from '@/lib/documentosListos'
import { descargarReporte } from '@/lib/miResumen'
import { calcularParcela, guardarPropuesta, useDetalleCalculo } from '@/lib/misParcelas'
import { CATEGORIAS, riegoDeZona } from '@/lib/propuesta'
import { caminoTracker } from '@/lib/estadoParcela'
import { useTierras } from '@/lib/tierras'
import { SOLO_LECTURA } from '@/lib/soloLectura'
import { Hojita } from '@/simdes/Hojita'
import { NoIncluye } from '@/simdes/NoIncluye'
import { OtraFormaDeRegar } from '@/simdes/OtraFormaDeRegar'
import { Recorrido, guiaVista, marcarGuiaVista } from '@/simdes/Recorrido'
import { pedirDocumento } from '@/lib/documento'
import { DocumentosEnCurso } from '@/simdes/DocumentosEnCurso'
import { EsperaCalculo } from '@/simdes/EsperaCalculo'
import { Hoja } from '@/simdes/Ficha'
import { Ilustracion } from '@/simdes/Ilustracion'
import { rutaDeZona } from '@/lib/ilustraciones'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@/components/coss/menu'
import { AvisoCuenta } from '@/simdes/AvisoCuenta'
import { Odometer } from '@/components/devl/odometer'
import { OrderTracker } from '@/components/devl/order-tracker'
import { StackedExplorer } from '@/components/devl/stacked-explorer'
import { DonutLegend } from '@/components/devl/donut-legend'
import { MetricCard } from '@/components/devl/metric-card'
import { FootnotedAnswer } from '@/components/devl/footnoted-answer'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/coss/table'
import { PieChart } from '@/components/charts/pie-chart'
import { PieSlice } from '@/components/charts/pie-slice'
import { PieCenter } from '@/components/charts/pie-center'

const pesos = (n) => (n == null ? '—' : '$' + Math.round(n).toLocaleString('es-MX'))
const num = (n, dec = 2) => (n == null || Number.isNaN(Number(n)) ? '—' : Number(n).toLocaleString('es-MX', { maximumFractionDigits: dec }))
const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const Mayus = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const TONO = { success: 'bg-success/12 text-success-foreground', info: 'bg-info/12 text-info-foreground', warning: 'bg-warning/14 text-warning-foreground' }
const ORIGEN_TUBO = { marcado: 'de tu trazo (pozo marcado en el mapa)', medido: 'medida a mano', respaldo: 'valor por defecto (marca el pozo en el mapa para uno real)' }

/** "**3 aspersores** en cuadro…" → negritas reales (así vienen las frases de riegoDeZona). */
const ConNegritas = ({ texto }) => texto.split(/\*\*(.+?)\*\*/g).map((t, i) => (i % 2 ? <b key={i} className="num font-semibold text-foreground">{t}</b> : t))

function Tarjeta({ titulo, nota, extra, className, children }) {
  return (
    <section className={cn('@container min-w-0 rounded-2xl border bg-card p-4 @xl:p-5', className)}>
      {(titulo || extra) && (
        <header className="mb-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="min-w-[min(100%,14rem)] flex-1"><h2 className="font-medium text-[15px] leading-snug">{titulo}</h2>{nota && <p className="mt-0.5 text-muted-foreground text-xs">{nota}</p>}</div>
          {extra}
        </header>
      )}
      {children}
    </section>
  )
}

/**
 * El detalle de una parcela con TODO lo que enseña la app real de su cálculo
 * guardado (MecateDetalleModal.jsx), procesado igual (lib/propuesta.js). El
 * resultado completo se pide al abrir (lib/misParcelas.js → useDetalleCalculo),
 * con un esqueleto mientras llega. Si hay que volver a calcular, se enseña el
 * cálculo anterior, avisándolo.
 */
export function CuerpoDetalle({ p, Croquis, onCerrar, irMapa, onEliminar, alCambiar, onEditar }) {
  const calc = useDetalleCalculo(p.proyecto, p.zonas, p)
  const { esInvitado, pedirRegistro } = useAuth()
  const [{ consejos }] = usePreferencias()
  // Con varias zonas se abre en «Todas» (lo de todas sumado y comparado); cada zona, a un toque.
  const [zona, setZona] = useState('todas')
  const [pestana, setPestana] = useState('resumen')
  const [pidiendo, setPidiendo] = useState(false)
  const z = calc.zonas.find((x) => x.numero === zona) ?? calc.zonas[0] ?? null
  const todas = calc.zonas.length > 1 && zona === 'todas'
  const c = p.cifras
  // La guía del detalle (GuiaDetalle de la app anterior): la 1a vez que abres una parcela calculada.
  const [guia, setGuia] = useState(false)
  useEffect(() => { if (!consejos || !z || guiaVista('detalle')) return undefined; const t = setTimeout(() => setGuia(true), 900); return () => clearTimeout(t) }, [Boolean(z), consejos]) // eslint-disable-line react-hooks/exhaustive-deps
  const terminarGuia = () => { setGuia(false); marcarGuiaVista('detalle') }
  const [llamarGuia, setLlamarGuia] = useState(0) // «Guíame» con la guía minimizada: la retoma en su paso
  const conPdf = Boolean((p.conPropuesta || (p.precalculo && !p.proyecto)) && (p.doc || !SOLO_LECTURA))
  const mPdf = useMotivo(pidiendo ? 'Pidiendo el documento…' : null)
  // El documento salió (con el detalle abierto) o se llegó desde su aviso: «Descargar PDF» recibe el foco y da un
  // rebote corto (solo transform). Se apaga al descargarlo (lib/documentosListos.js).
  const sinBajar = useSinBajar()
  const resalta = Boolean(p.doc && sinBajar.has(p.doc.id))
  const quieto = useReducedMotion()
  useEffect(() => {
    const boton = resalta ? mPdf.envoltura.ref.current?.querySelector('button') : null
    if (!boton) return undefined
    let vivo = true, intentos = 0
    // Con reintentos: si se llegó desde la campana, su menú sigue cerrándose (deja lo de fuera inerte y devuelve
    // el foco al cerrar), y un solo `focus()` se perdía. Se insiste hasta que el botón lo tenga (o ~2 s).
    const t = setInterval(() => {
      if (!vivo || document.activeElement === boton || ++intentos > 14) { clearInterval(t); return }
      boton.focus({ preventScroll: true })
      if (document.activeElement === boton) {
        clearInterval(t)
        if (!quieto) animate(boton, { scale: 1.16 }, { duration: 0.1, ease: 'easeOut' }).then(() => vivo && animate(boton, { scale: 1 }, resortes.gota))
      }
    }, 150)
    return () => { vivo = false; clearInterval(t); animate(boton, { scale: 1 }, { duration: 0.1 }) }
  }, [resalta, conPdf]) // eslint-disable-line react-hooks/exhaustive-deps
  const pdf = async () => {
    if (p.doc) { try { await descargarReporte(p.doc.id, `Propuesta ${p.nombre}`) } catch (err) { avisoError(err, 'No se pudo descargar.') } return }
    setPidiendo(true)
    // Sin propuesta guardada (el invitado no puede guardarla) va `parcelaId`: el documento sale del precálculo.
    try { await pedirDocumento({ proyectoId: p.propuesta?.proyecto_id, parcelaId: p.id, nombre: p.nombre, zonas: calc.zonas.length || 1, alCambiar }) } finally { setPidiendo(false) }
  }

  return (
    <>
      <Recorrido pasos={guiaDetalle({ calculada: Boolean(z), editable: Boolean(onEditar), conPdf, verResumen: () => setPestana('resumen') })}
        activo={guia} onTerminar={terminarGuia} llamada={llamarGuia} etiqueta="Tu parcela" />
      <div data-guia="det-croquis" className="relative h-44 border-b bg-[color-mix(in_srgb,var(--success)_9%,var(--background))] surcos @3xl:h-56">
        <motion.div layoutId={`croquis-${p.id}`} layoutDependency={p.id} className="absolute inset-y-6 left-1/2 aspect-square -translate-x-1/2"><Croquis p={p} /></motion.div>
        <div className="absolute inset-x-3 top-3 flex items-center gap-2">
          <DropletButton tone="neutral" size="sm" onClick={onCerrar} aria-label="Volver a Mis parcelas"><ArrowLeftIcon /><span className="@max-xl:hidden">Mis parcelas</span></DropletButton>
          <span className="ms-auto flex gap-2">
            <DropletButton tone="neutral" size="sm" aria-label="Ver en el mapa" onClick={irMapa}><MapIcon /><span className="@max-xl:hidden">Ver en el mapa</span></DropletButton>
            <DropletButton tone="neutral" size="sm" aria-label="Guíame por esta pantalla" onClick={() => { setGuia(true); setLlamarGuia((n) => n + 1) }}><HelpCircleIcon /><span className="@max-xl:hidden">Guíame</span></DropletButton>
            {conPdf && <span {...mPdf.envoltura}><DropletButton data-guia="det-pdf" size="sm" {...mPdf.boton} disabled={pidiendo} onClick={pdf} aria-label={p.doc ? 'Descargar PDF' : 'Preparar PDF'}>{p.doc ? <DownloadIcon /> : <FilePlus2Icon />}<span className="@max-xl:hidden">{p.doc ? 'Descargar PDF' : 'Preparar PDF'}</span></DropletButton></span>}
            {mPdf.aviso}
            {onEliminar && <DropletButton tone="neutral" size="sm" aria-label="Mandar a la papelera" onClick={onEliminar}><Trash2Icon /></DropletButton>}
          </span>
        </div>
      </div>

      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ delay: 0.12, duration: 0.3 }}
        className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-3 p-3 *:min-w-0 @xl:gap-4 @xl:p-4 @3xl:grid-cols-12 @3xl:p-6">
        <header className="grid gap-2 @3xl:col-span-12">
          <p className="text-muted-foreground text-sm">{[p.municipio, p.cultivo?.toLowerCase(), p.areaM2 && `${num(p.areaM2 / 10000)} ha (${Math.round(p.areaM2 / 400)} mecates)`, z?.resultado?.supuestos?.suelo && `suelo ${z.resultado.supuestos.suelo.split(',')[0].toLowerCase()}`].filter(Boolean).join(', ')}</p>
          <h1 className="flex flex-wrap items-center gap-2 font-semibold text-2xl tracking-tight @3xl:text-3xl">{p.nombre} <span className={cn('rounded-full px-2 py-0.5 font-medium text-xs', TONO[p.tono])}>{p.estado}</span></h1>
          {onEditar && <TuParcela p={p} onEditar={onEditar} supuestos={z?.resultado?.supuestos} />}
        </header>

        <AvisoCuenta que="esta parcela" className="@3xl:col-span-12" />
        <DocumentosEnCurso reportes={p.reportes} alCambiar={alCambiar} className="@3xl:col-span-12" />

        {p.obsoleta && (
          <div className="flex items-start gap-3 rounded-2xl bg-warning/12 p-4 text-sm @3xl:col-span-12">
            <Hojita animo="preocupado" tam={40} sombra={false} />
            <p className="min-w-0 flex-1"><b className="font-medium">Hay que volver a calcular:</b> cambió la parcela. Lo de abajo es el cálculo anterior: sirve de referencia, pero ya no corresponde al terreno de hoy.</p>
            {!SOLO_LECTURA && <CalcularYGuardar p={p} alCambiar={alCambiar} etiqueta="Calcular de nuevo" />}
          </div>
        )}

        {!p.proyecto && p.precalculo && !SOLO_LECTURA && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-info/10 p-4 text-sm @3xl:col-span-12">
            <Hojita animo="feliz" tam={40} sombra={false} />
            {/* El invitado no «guarda»: su cálculo dura lo que su sesión (no es un pendiente que lo inquiete). */}
            {esInvitado
              ? <p className="min-w-[min(100%,16rem)] flex-1"><b className="font-medium">Calculada.</b> <span className="text-muted-foreground">Abajo está todo lo que necesita y arriba sacas su PDF. Como invitado se conserva mientras dure tu sesión; para guardarla, crea tu cuenta.</span></p>
              : <p className="min-w-[min(100%,16rem)] flex-1"><b className="font-medium">Calculada, sin guardar.</b> <span className="text-muted-foreground">Abajo está todo lo que necesita. Guárdala para que quede como su propuesta, o saca su PDF ya.</span></p>}
            {esInvitado ? <DropletButton size="sm" onClick={pedirRegistro}>Crear mi cuenta</DropletButton> : <CalcularYGuardar p={p} alCambiar={alCambiar} etiqueta="Guardar la propuesta" />}
          </div>
        )}
        {!p.proyecto && !p.precalculo ? <SinCalculo p={p} irMapa={irMapa} onEditar={onEditar} alCambiar={alCambiar} /> : calc.estado === 'cargando' ? <Esqueleto /> : !z ? (
          <p className="rounded-2xl border border-dashed p-4 text-muted-foreground text-sm @3xl:col-span-12">No se pudo traer el desglose de este cálculo. Vuelve a abrir la parcela en un momento.</p>
        ) : (
          <>
            {calc.zonas.length > 1 && (
              <div className="-mx-1 overflow-x-auto px-1 [scrollbar-width:none] @3xl:col-span-12">
                <LiquidSegments size="sm" aria-label="Qué zona se ve" value={todas ? 'todas' : z.numero} onValueChange={setZona} className="touch-pan-x"
                  options={[{ value: 'todas', label: `Todas (${calc.zonas.length})` }, ...calc.zonas.map((x) => ({ value: x.numero, label: <><span aria-hidden className="size-2.5 shrink-0 rounded-full ring-1 ring-white/70" style={{ background: colorDeZona(x.numero) }} />Zona {x.numero}</> }))]} />
              </div>
            )}
            {todas
              ? <Todas p={p} zonas={calc.zonas} proyecto={p.proyecto} pestana={pestana} setPestana={setPestana} verZona={setZona} />
              : <Zona z={z} proyecto={p.proyecto} p={p} alCambiar={alCambiar} numero={calc.zonas.length > 1 ? z.numero : null} pestana={pestana} setPestana={setPestana} />}
          </>
        )}

      </motion.div>
    </>
  )
}

/**
 * Los pasos de la guía del detalle (los temas de GuiaDetalle.jsx, sobre las piezas de esta pantalla).
 * Cada uno señala algo que DE VERDAD está: «Lo que capturaste» solo si se puede editar; el costo y las
 * pestañas abren «Resumen» (en otra pestaña no existían); el PDF con la misma condición que su botón.
 */
function guiaDetalle({ calculada, editable, conPdf, verResumen }) {
  return [
    { titulo: '¡Esta es tu parcela!', animo: 'saludo', tono: 'bien', texto: 'Arriba su dibujo; abajo **lo que capturaste** y, ya calculada, **la propuesta**: cuánta agua, qué bomba y cuántos paneles. Te enseño cada parte.' },
    { objetivo: 'det-croquis', titulo: 'El dibujo de tu riego', texto: 'Tus mecates de colores, **uno por cultivo**, y el pozo de donde sale el agua.' },
    ...(editable ? [{ objetivo: 'det-tu-parcela', titulo: 'Lo que capturaste', texto: 'Lo esencial de lo que capturaste, siempre a la vista. Con **Editar datos** cambias cualquier cosa: te llevo al paso donde se captura, también el **tipo de tierra**.' }] : []),
    ...(calculada ? [
      { objetivo: 'det-costo', alEntrar: verResumen, titulo: 'Lo que cuesta', animo: 'feliz', tono: 'bien', texto: 'El **costo del sistema** y lo que compras con él: **los paneles y la bomba**, con el agua que reparte al día en el mes más seco.' },
      { objetivo: 'det-pestanas', alEntrar: verResumen, titulo: 'Lo demás, por partes', tono: 'info', texto: 'Cada pestaña es una parte. **Materiales**: lo que hay que comprar. **Equipos**: los que cumplen. **Cuándo regar**: el horario de cada mes. **Cómo se calculó**: de dónde sale cada número.' },
    ] : []),
    ...(conPdf ? [{ objetivo: 'det-pdf', titulo: 'Tu documento', animo: 'festejando', tono: 'bien', texto: 'Con **este botón** preparas o bajas **un PDF con todo**, para llevar a cotizar, al banco o a la reunión del ejido.' }] : []),
  ]
}

/** Mientras llega el cálculo completo: la forma de lo que viene, con el barrido de devl. */
function Esqueleto() {
  return (
    <SkeletonSweep className="grid gap-3 @xl:gap-4 @3xl:col-span-12 @3xl:grid-cols-12" aria-label="Trayendo el cálculo">
      <SkeletonSweepBlock className="h-24 rounded-2xl @3xl:col-span-12" />
      <SkeletonSweepBlock className="h-48 rounded-2xl @3xl:col-span-7" />
      <SkeletonSweepBlock className="h-48 rounded-2xl @3xl:col-span-5" />
      <SkeletonSweepBlock className="h-64 rounded-2xl @3xl:col-span-8" />
      <SkeletonSweepBlock className="h-64 rounded-2xl @3xl:col-span-4" />
    </SkeletonSweep>
  )
}

// Calcular y guardar la propuesta de una parcela desde su detalle (sin pasar por el mapa).
function CalcularYGuardar({ p, alCambiar, etiqueta = 'Calcular y guardar la propuesta', grande = false }) {
  const [estado, setEstado] = useState(null) // null | 'calculando' | texto del fallo
  // Guardar pide cuenta (409 `necesita_cuenta`): el invitado va directo al registro.
  const { esInvitado, pedirRegistro } = useAuth()
  const m = useMotivo(estado === 'calculando' ? 'Calculando…' : null)
  const hacer = async () => {
    if (esInvitado) { pedirRegistro(); return }
    setEstado('calculando')
    try {
      await guardarPropuesta(p.id)
      avisoOk(`Listo: ya está la propuesta de «${p.nombre}».`, { descripcion: 'Ahora puedes preparar su PDF.' })
      setEstado(null); alCambiar?.()
    } catch (err) {
      if (err?.data?.necesita_cuenta) { setEstado(null); pedirRegistro(); return }
      setEstado(mensajeDeError(err, 'No se pudo calcular. Intenta de nuevo.'))
    }
  }
  return (
    <span className="grid justify-items-start gap-1.5">
      <span {...m.envoltura}><DropletButton size={grande ? 'lg' : 'sm'} {...m.boton} disabled={estado === 'calculando'} onClick={hacer}>{estado === 'calculando' ? 'Calculando…' : esInvitado ? <><GaugeIcon /> Crea tu cuenta para guardarla</> : <><GaugeIcon /> {etiqueta}</>}</DropletButton></span>
      {m.aviso}
      <EsperaCalculo activo={estado === 'calculando'} />
      {estado && estado !== 'calculando' && <small role="alert" className="text-destructive-foreground text-xs">{estado}</small>}
    </span>
  )
}

/**
 * Lo que se capturó al dimensionar, en SOLO LECTURA (pedido: «esos datos vienen de dimensionar, por
 * lo tanto son de lectura; para editar, a dimensionar o trazar, hasta el tipo de suelo»). Cada
 * renglón abre el asistente en el paso donde se captura, con la parcela cargada.
 */
let temporadasCache = null
function TuParcela({ p, onEditar, supuestos }) {
  const [temporadas, setTemporadas] = useState(() => temporadasCache ?? [])
  useEffect(() => {
    if (temporadasCache) return
    apiFetch('/api/parcelas/temporadas-siembra').then((r) => { temporadasCache = r?.temporadas ?? []; setTemporadas(temporadasCache) }).catch(() => {})
  }, [])
  const ha = (x) => (x == null ? '' : `${Number(x).toLocaleString('es-MX', { maximumFractionDigits: 2 })} ha`)
  const reparto = (p.reparto ?? []).filter((c) => c.cultivo_id)
  const metodos = [...new Set(reparto.map((c) => c.metodo_riego).filter(Boolean))].map((m) => ({ goteo: 'goteo', aspersion: 'aspersión' })[m] ?? m)
  const TIERRAS = useTierras()
  const tierra = TIERRAS.find(([id]) => id === p.textura_suelo_id)?.[1]
  const zonas = (p.zonas ?? []).length > 1 ? p.zonas : null
  const filas = [
    { paso: 5, titulo: 'Nombre', valor: p.nombre },
    { paso: 5, titulo: 'Cuándo siembra', valor: temporadas.find((t) => t.id === p.temporada_siembra_id)?.nombre ?? (p.temporada_siembra_id ? 'Elegida' : 'Todo el año (no sé)') },
    { paso: 1, titulo: 'Trazo', valor: p.areaM2 ? `${ha(p.areaM2 / 10000)}, ${Math.round(p.areaM2 / 400)} mecates` : 'Sin trazo' },
    { paso: 2, titulo: 'Qué siembra', valor: reparto.length ? reparto.map((c) => `${c.nombre} ${ha(c.area_ha)}`).join(', ') : 'Nada pintado' },
    { paso: 3, titulo: 'Cómo riega', valor: metodos.length ? metodos.join(' y ').replace(/^./, (x) => x.toUpperCase()) : 'Sin elegir' },
    // «Riego por cultivo» y «Cuánto moja el goteo» (los paneles de la app anterior): aquí se MIRAN y se cambian en el paso 3.
    reparto.length > 0 && { paso: 3, titulo: 'Riego por cultivo', valor: reparto.map((c) => `${c.nombre}: ${({ goteo: 'goteo', aspersion: 'aspersión' })[c.metodo_riego] ?? 'sin elegir'}`).join('; ') },
    metodos.includes('goteo') && { paso: 3, titulo: 'Cuánto moja el goteo', valor: typeof supuestos?.fraccion_mojada === 'number'
      ? `${Math.round(supuestos.fraccion_mojada * 100)} % del suelo (${{ medida: 'lo mediste', sin_dato: 'se supone todo mojado' }[supuestos.origen_fraccion_mojada] ?? 'estimado de tu tierra'})`
      : 'Se calcula con tu tipo de tierra' },
    { paso: 3, titulo: 'Tipo de tierra', valor: tierra ? `${tierra} (la elegiste)` : p.textura_efectiva ? `Estimada: ${p.textura_efectiva.nombre.toLowerCase()}` : 'Sin dato del mapa de suelos' },
    { paso: 4, titulo: zonas ? `Pozos y equipos (${zonas.length})` : 'Pozo y equipo', valor: p.punto_equipo ? `Marcado${p.orientacion_equipo_grados != null ? `, paneles a ${Math.round(p.orientacion_equipo_grados)}°` : ''}` : 'Falta marcarlo', falta: !p.punto_equipo, zonas },
  ]
  // Pedido: lo capturado SIEMPRE a la vista pero sin ruido. Bajo el título, una franja con lo esencial y
  // «Editar datos» destacado; la edición va en una HOJA (de lado en computadora, desde abajo en el
  // teléfono; se cierra arrastrándola) agrupada por lo que es: parcela, terreno, siembra, riego.
  // Antes eran siete cajas con siete «Cambiar»; luego una ficha al final que se perdía.
  const [abierta, setAbierta] = useState(false)
  const porTitulo = Object.fromEntries(filas.filter(Boolean).map((f) => [f.titulo, f]))
  const pozo = porTitulo[zonas ? `Pozos y equipos (${zonas.length})` : 'Pozo y equipo']
  const chips = [
    p.areaM2 ? `${Math.round(p.areaM2 / 400)} ${Math.round(p.areaM2 / 400) === 1 ? 'mecate' : 'mecates'}` : null,
    ...reparto.map((c) => c.nombre),
    metodos.length ? metodos.join(' y ').replace(/^./, (x) => x.toUpperCase()) : null,
    tierra ? `Tierra ${tierra.toLowerCase()}` : p.textura_efectiva ? `Tierra ${p.textura_efectiva.nombre.toLowerCase().split(',')[0]}` : null,
  ].filter(Boolean)
  const grupos = [
    ['Parcela', ['Nombre']],
    ['Terreno', ['Trazo', 'Tipo de tierra']],
    ['Siembra', ['Qué siembra', 'Cuándo siembra']],
    ['Riego', ['Cómo riega', 'Riego por cultivo', 'Cuánto moja el goteo', pozo?.titulo]],
  ]
  const ir = (paso, zona) => { setAbierta(false); onEditar(p, paso, zona) }
  const renglon = 'flex w-full min-w-0 items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring'
  return (
    <div data-guia="det-tu-parcela" className="grid gap-2.5">
      <ul aria-label="Lo que capturaste" className="flex flex-wrap gap-1.5">
        {chips.map((c) => <li key={c} className="rounded-full bg-primary/8 px-2.5 py-1 font-medium text-[13px] text-foreground/85">{c}</li>)}
        <li className={cn('rounded-full px-2.5 py-1 font-medium text-[13px]', pozo?.falta ? 'bg-warning/14 text-warning-foreground' : 'bg-info/10 text-info-foreground')}>{pozo?.falta ? 'Falta el pozo' : zonas ? `${zonas.length} pozos, uno por zona` : 'Pozo marcado'}</li>
      </ul>
      {!SOLO_LECTURA && <DropletButton size="sm" tone="neutral" className="justify-self-start" onClick={() => setAbierta(true)}><PencilIcon />Editar datos</DropletButton>}
      <Hoja abierta={abierta} onCerrar={() => setAbierta(false)} titulo="Editar datos" nota="Toca un dato y te llevo al paso donde se captura.">
        <div className="grid gap-4">
          {grupos.map(([nombre, claves]) => (
            <section key={nombre} aria-label={nombre} className="grid gap-0.5">
              <h3 className="px-3 font-semibold text-foreground/70 text-xs">{nombre}</h3>
              {claves.map((k) => porTitulo[k]).filter(Boolean).map((f) => {
                const cuerpo = (
                  <>
                    <span className="min-w-0 flex-1"><span className="block text-muted-foreground text-xs">{f.titulo}</span><span className="block text-pretty font-medium text-sm">{f.valor}</span></span>
                    {f.falta && <span className="shrink-0 rounded-full bg-warning/12 px-2 py-0.5 font-medium text-[11px] text-warning-foreground">Falta</span>}
                    <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
                  </>
                )
                return f.zonas ? (
                  <Menu key={f.titulo}>
                    <MenuTrigger className={cn(renglon, 'data-popup-open:bg-accent/60')}>{cuerpo}</MenuTrigger>
                    <MenuPopup align="end" className="w-56">
                      <p className="px-2 py-1.5 text-muted-foreground text-xs">¿Cuál bomba deseas mover?</p>
                      {f.zonas.map((z) => <MenuItem key={z.numero} onClick={() => ir(4, z.numero)}><MapPinIcon />Zona {z.numero}{z.punto_equipo ? '' : ', sin pozo'}</MenuItem>)}
                    </MenuPopup>
                  </Menu>
                ) : <button key={f.titulo} type="button" onClick={() => ir(f.paso)} className={renglon}>{cuerpo}</button>
              })}
            </section>
          ))}
        </div>
      </Hoja>
    </div>
  )
}

// Con pozo y sin cálculo: se calcula SOLO al abrir y queda como precálculo (lib/misParcelas.js); la lista se
// refresca y el detalle se abre entero, también para el invitado. Antes era una «previa» al vuelo que no se
// guardaba en ningún lado: la lista seguía diciendo «Falta calcular» y no salían horas, sol ni equipo.
function CalculoAlAbrir({ p }) {
  const [fallo, setFallo] = useState(null)
  const [vuelta, setVuelta] = useState(0)
  useEffect(() => {
    let vivo = true
    setFallo(null)
    calcularParcela(p.id).catch((err) => {
      if (!vivo) return
      const d = err?.data ?? {}
      setFallo(d.faltantes?.length ? `Todavía no puedo calcularla: al sistema le faltan datos (${d.faltantes.slice(0, 3).join(', ')}). Avísale a un técnico.`
        : d.falta === 'metodo_riego' ? 'Falta decir con qué se riega cada cultivo. Elígelo en «Cómo riegas».'
          : d.falta === 'cultivo' ? 'Todavía no tiene nada sembrado. Dile qué siembras en «Qué siembras».'
            : mensajeDeError(err, 'No pude calcularla. Intenta de nuevo.'))
    })
    return () => { vivo = false }
  }, [p.id, p.updated_at, vuelta])
  if (fallo) return (
    <div role="alert" className="flex flex-wrap items-start gap-3 rounded-2xl border border-destructive/25 bg-destructive/5 p-4 text-sm @3xl:col-span-12">
      <Hojita animo="triste" tam={44} sombra={false} /><p className="min-w-0 flex-1">{fallo}</p>
      <DropletButton size="sm" tone="neutral" onClick={() => setVuelta((v) => v + 1)}>Intentar de nuevo</DropletButton>
    </div>
  )
  return (
    <div className="grid gap-3 @3xl:col-span-12">
      <p className="flex items-center gap-2 text-muted-foreground text-sm"><GaugeIcon className="size-4 text-primary" />Calculando su riego: cuánta agua pide, los paneles, la bomba y su costo…</p>
      <EsperaCalculo activo />
      <Esqueleto />
    </div>
  )
}

function SinCalculo({ p, irMapa, onEditar, alCambiar }) {
  if (SOLO_LECTURA) {
    return (
      <div className="flex items-center gap-4 rounded-2xl border bg-card p-5 @3xl:col-span-7">
        <Hojita animo="pensativo" tam={56} sombra={false} />
        <p className="text-sm"><b className="font-medium">Todavía no hay lista de compra.</b> <span className="text-muted-foreground">{p.detalle}: cuando se calcule, aquí saldrán los paneles, la bomba y la tubería de {p.nombre}.</span></p>
      </div>
    )
  }
  // Con pozo: la previa del cálculo, de una vez. Sin pozo: no hay de dónde calcular; a marcarlo.
  if (p.punto_equipo) return <CalculoAlAbrir p={p} />
  return (
    <div className="grid gap-4 @3xl:col-span-7">
      <EmptyBag hue="emerald" className="max-w-none" count={0} onAdd={() => onEditar?.(p, 4)} price="0 kWp"
        title="Falta marcar su pozo" description={`Sin el pozo no sé de dónde sale el agua. Márcalo y aquí sale cuántos paneles, qué bomba y cuánta tubería necesita ${p.nombre}.`}
        actionLabel="Marcar el pozo" />
    </div>
  )
}

const PESTANAS = [
  { value: 'resumen', label: 'Resumen' }, { value: 'materiales', label: 'Materiales' }, { value: 'equipos', label: 'Equipos' },
  { value: 'riego', label: 'Cuándo regar' }, { value: 'calculo', label: 'Cómo se calculó' },
]
/**
 * Todo lo de UNA zona, repartido en pestañas (de devl) para no ahogar: arriba
 * siempre lo que manda (el costo y los paneles, grandes); lo demás, a un toque.
 */
function Zona({ z, proyecto, p, alCambiar, numero = null, pestana, setPestana }) {
  const pr = z.p
  const r = z.resultado
  const { esInvitado, pedirRegistro } = useAuth()
  const [eligiendo, setEligiendo] = useState(false)
  // «Usar esta y recalcular» (otra forma de regar / aspersores pesados): se guarda en la ZONA (la 1 es la
  // parcela) y se recalcula, porque la elección cambia la bomba, los paneles y el costo.
  const elegirForma = (campo) => async (valor) => {
    if (esInvitado) { pedirRegistro(); return }
    setEligiendo(true)
    try {
      const nz = z.numero ?? 1
      await apiFetch(nz > 1 ? `/api/gis/parcelas/${p.id}/zonas/${nz}` : `/api/gis/parcelas/${p.id}`, { method: 'PATCH', body: JSON.stringify({ [campo]: valor }) })
      await guardarPropuesta(p.id)
      avisoOk('Listo: recalculé con esa forma de regar.')
      alCambiar?.()
    } catch (err) {
      if (err?.data?.necesita_cuenta) { pedirRegistro(); return }
      avisoError(err, 'No se pudo cambiar la forma de regar.')
    } finally { setEligiendo(false) }
  }
  const meses = useMemo(() => (r.agronomia?.desglose_mensual ?? []).map((m) => ({ mes: m.mes, deficit_m3: m.demanda_m3_mes ?? 0, requerida_kwh: m.energia_requerida_kwh ?? 0, disponible_kwh: m.energia_disponible_kwh ?? 0 })), [r])
  const potenciaHidraulica = r.propuesta?.potencia_hidraulica_w ?? r.ingenieria?.potencia_hidraulica_w
  // Con varias zonas, lo de ESTA bomba (el del proyecto es de la parcela entera).
  const req = numero ? pr.requisitos : proyecto?.requisitos ?? pr.requisitos
  const pozo = profundidadDe(proyecto, r, numero)
  return (
    <>
      {/* La navegación arriba y pegada al desplazar: así se cambia de sección sin bajar */}
      <div data-guia="det-pestanas" className="sticky top-0 z-20 -mx-3 bg-background/95 px-3 py-2 @xl:-mx-4 @xl:px-4 @3xl:col-span-12 @3xl:-mx-6 @3xl:px-6">
        <div className="-mx-1 overflow-x-auto px-1 [scrollbar-width:none]">
          <LiquidSegments size="sm" aria-label="Qué ver" value={pestana} onValueChange={setPestana} className="touch-pan-x" options={PESTANAS} />
        </div>
      </div>

      {/* Con el dedo se desliza de lado para pasar a la pestaña vecina */}
      <SeccionesDeslizables valor={pestana} valores={PESTANAS.map((x) => x.value)} onCambiar={setPestana}
        className="grid grid-cols-[minmax(0,1fr)] gap-3 *:min-w-0 @xl:gap-4 @3xl:col-span-12 @3xl:grid-cols-12">
      {pestana === 'resumen' && (<>
        <section className="grid min-w-0 gap-4 rounded-2xl border bg-card p-4 @xl:p-5 @3xl:col-span-12 @4xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @4xl:items-start">
          <div data-guia="det-costo" className="flex flex-col gap-4 rounded-xl bg-primary/8 p-5">
            <div>
              <p className="text-muted-foreground text-sm">{numero ? `Costo estimado de la Zona ${numero}` : 'Costo estimado del sistema'}</p>
              <p className="mt-1 font-semibold text-[44px] text-primary leading-none tracking-tight"><span className="align-top text-[0.6em]">$</span><Odometer value={Math.round(pr.costoMxn)} locale="es-MX" /></p>
              {pr.costo?.sigma_mxn ? <p className="mt-1 text-muted-foreground text-sm">Puede variar ± {pesos(pr.costo.sigma_mxn)} según la tienda</p> : null}
            </div>
            <p className="text-[15px] leading-relaxed">
              Con esto compras <b className="font-semibold">{num(pr.potenciaFvKwp)} kWp de paneles</b> y una <b className="font-semibold">bomba de {num(pr.caudalM3h)} m³/h</b> que sube el agua <b className="font-semibold">{num(pr.cdtM, 1)} m</b>{pozo != null && <> desde un pozo de <b className="font-semibold">{num(pozo, 1)} m</b></>}. Reparte <b className="font-semibold">{num(pr.deficitM3Dia)} m³ de agua al día</b>{pr.horasBombeo != null && <> en <b className="font-semibold">{num(pr.horasBombeo, 1)} h de sol</b></>}.
            </p>
          </div>
          <OrderTracker className="max-w-none border-0 bg-transparent shadow-none [&>div:first-child]:hidden" {...caminoTracker(p)} visibleEvents={2} icono={<SproutIcon className="size-5" />} iconoListo={<FileCheckIcon className="size-5" />} />
        </section>
        <section className="grid min-w-0 gap-4 rounded-2xl border bg-card p-4 @xl:p-5 @3xl:col-span-12 @6xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <header className="@6xl:col-span-2"><h2 className="font-semibold text-lg leading-tight tracking-tight">Energía y costo</h2><p className="mt-0.5 text-muted-foreground text-sm">Lo que pide la bomba cada mes, y en qué se va el dinero</p></header>
          {meses.length > 0 && <Energia meses={meses} />}
          <CostoDona pr={pr} />
        </section>
        <NoIncluye className="@3xl:col-span-12" />
      </>)}
      {pestana === 'materiales' && (<>
        <Sistema pr={pr} r={r} proyecto={proyecto} zona={numero} />
        {req && <Bomba req={req} />}
        <PlanoAspersores p={p} z={z} pr={pr} />
        <OtraFormaDeRegar className="@3xl:col-span-12" alternativa={r.alternativa_aspersion} zona={numero} eligiendo={eligiendo}
          onElegir={SOLO_LECTURA ? undefined : elegirForma('aspersion_alta')} />
        <OtraFormaDeRegar className="@3xl:col-span-12" variante="pesados" alternativa={r.aspersores_pesados} zona={numero} eligiendo={eligiendo}
          onElegir={SOLO_LECTURA ? undefined : elegirForma('aspersion_pesada')} />
      </>)}
      {pestana === 'equipos' && (<>
        <ComoSeConecta p={p} z={z} pr={pr} pozo={r.hidraulica?.profundidad_estimada_m} />
        <Equipos cumplen={pr.cumplen} />
      </>)}
      {pestana === 'riego' && (z.horario?.meses?.length > 0 ? (<>
        <CuandoRegar h={z.horario} />
        <UnDia p={p} z={z} pr={pr} />
      </>) : <p className="text-muted-foreground text-sm @3xl:col-span-12">Este cálculo no trae su horario de riego.</p>)}
      {pestana === 'calculo' && (<>
        {z.memoria?.secciones?.length >= 6 && <Explicacion pr={pr} r={r} m={z.memoria} />}
        <ComoTrabaja pr={pr} r={r} potenciaHidraulica={potenciaHidraulica} />
        <Supuestos r={r} />
        {z.memoria?.secciones?.length > 0 && <Memoria m={z.memoria} />}
      </>)}
      </SeccionesDeslizables>
    </>
  )
}

/**
 * «Todas»: las zonas juntas, como la compra por zonas de la app anterior (MecateDetalleModal.jsx,
 * «Lo que se compra para todas las zonas»). Se SUMA lo que se suma (costo, paneles, agua, metros,
 * cuántas bombas) y se COMPARA lo que no (cada bomba con su caudal y su carga, el horario de cada
 * una): dos bombas no se suman en una. El costo junta su incertidumbre como el servidor
 * (por_zona.compra_consolidada): raíz de la suma de cuadrados, no la suma de los rangos.
 */
function sumaDeZonas(zonas) {
  const prs = zonas.map((z) => z.p)
  const suma = (f) => prs.reduce((a, x) => a + (Number(f(x)) || 0), 0)
  const meses = new Map()
  for (const z of zonas) for (const m of z.resultado.agronomia?.desglose_mensual ?? []) {
    const a = meses.get(m.mes) ?? { mes: m.mes, deficit_m3: 0, requerida_kwh: 0, disponible_kwh: 0 }
    a.deficit_m3 += m.demanda_m3_mes ?? 0; a.requerida_kwh += m.energia_requerida_kwh ?? 0; a.disponible_kwh += m.energia_disponible_kwh ?? 0
    meses.set(m.mes, a)
  }
  // Cada partida del costo, sumada entre zonas; si a una zona le falta un precio, esa cifra no se inventa.
  const cats = new Map()
  for (const x of prs.flatMap((pr) => pr.costo?.categorias ?? [])) {
    const a = cats.get(x.clave) ?? { clave: x.clave, etiqueta: x.etiqueta, n: 0 }
    a.n = Math.max(a.n, x.n ?? 0)
    for (const k of ['mediana_mxn', 'minimo_mxn', 'maximo_mxn']) a[k] = a[k] === undefined ? x[k] ?? null : a[k] == null || x[k] == null ? null : a[k] + x[k]
    cats.set(x.clave, a)
  }
  // Los metros que se compran (tubería, cinta, manguera), sumados por pieza.
  const metros = new Map()
  for (const m of prs.flatMap((pr) => pr.materiales ?? [])) if (m.metros) metros.set(m.clave, { que: m.que, metros: (metros.get(m.clave)?.metros ?? 0) + m.metros })
  return {
    costo: suma((x) => x.costoMxn), sigma: Math.sqrt(suma((x) => (x.costo?.sigma_mxn ?? 0) ** 2)),
    tipico: prs.every((x) => x.costoTipicoMxn != null) ? suma((x) => x.costoTipicoMxn) : null,
    sinPrecio: prs.some((x) => !x.costoMxn),
    kwp: suma((x) => x.potenciaFvKwp), agua: suma((x) => x.deficitM3Dia),
    meses: [...meses.values()].sort((a, b) => a.mes - b.mes), cats: [...cats.values()], metros: [...metros.values()],
  }
}

function Todas({ p, zonas, proyecto, pestana, setPestana, verZona }) {
  const t = useMemo(() => sumaDeZonas(zonas), [zonas])
  const n = zonas.length
  const hoy = new Date().getMonth() + 1
  const meses = [...new Set(zonas.flatMap((z) => (z.horario?.meses ?? []).map((m) => m.mes)))].sort((a, b) => a - b)
  const IrZona = ({ numero }) => <button type="button" onClick={() => verZona(numero)} className="inline-flex items-center gap-0.5 rounded-md font-medium text-primary underline-offset-2 hover:underline">Zona {numero}<ChevronRightIcon className="size-3.5" /></button>
  return (
    <>
      <div data-guia="det-pestanas" className="sticky top-0 z-20 -mx-3 bg-background/95 px-3 py-2 @xl:-mx-4 @xl:px-4 @3xl:col-span-12 @3xl:-mx-6 @3xl:px-6">
        <div className="-mx-1 overflow-x-auto px-1 [scrollbar-width:none]">
          <LiquidSegments size="sm" aria-label="Qué ver" value={pestana} onValueChange={setPestana} className="touch-pan-x" options={PESTANAS} />
        </div>
      </div>
      <SeccionesDeslizables valor={pestana} valores={PESTANAS.map((x) => x.value)} onCambiar={setPestana}
        className="grid grid-cols-[minmax(0,1fr)] gap-3 *:min-w-0 @xl:gap-4 @3xl:col-span-12 @3xl:grid-cols-12">
      {pestana === 'resumen' && (<>
        <section className="grid min-w-0 gap-4 rounded-2xl border bg-card p-4 @xl:p-5 @3xl:col-span-12 @4xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] @4xl:items-start">
          <div data-guia="det-costo" className="flex flex-col gap-4 rounded-xl bg-primary/8 p-5">
            <div>
              <p className="text-muted-foreground text-sm">Costo estimado de las {n} zonas</p>
              <p className="mt-1 font-semibold text-[44px] text-primary leading-none tracking-tight"><span className="align-top text-[0.6em]">$</span><Odometer value={Math.round(t.costo)} locale="es-MX" /></p>
              {t.sigma ? <p className="mt-1 text-muted-foreground text-sm">Puede variar ± {pesos(t.sigma)} según la tienda</p> : null}
              {t.sinPrecio && <p className="mt-1 text-warning-foreground text-sm">A una zona le falta precio: el total se queda corto.</p>}
            </div>
            <p className="text-[15px] leading-relaxed">Con esto compras <b className="font-semibold">{n} bombas</b> con su controlador y <b className="font-semibold">{num(t.kwp)} kWp de paneles</b> en total. Entre todas reparten <b className="font-semibold">{num(t.agua)} m³ de agua al día</b> en el mes más seco.</p>
          </div>
          {/* Compacta: en el teléfono «Costo» se salía y la tabla se desplazaba de lado. */}
          <Table variant="card" aria-label="Cada zona" className="text-[13px] [&_td]:px-2 [&_th]:px-2 [&_th]:whitespace-normal [&_th]:leading-tight">
            <TableHeader><TableRow><TableHead>Zona</TableHead><TableHead>Bomba</TableHead><TableHead className="text-right">Paneles</TableHead><TableHead className="text-right max-sm:hidden">Agua al día</TableHead><TableHead className="text-right">Costo</TableHead></TableRow></TableHeader>
            <TableBody>
              {zonas.map(({ numero, p: pr }) => (
                <TableRow key={numero}>
                  <TableCell><IrZona numero={numero} /></TableCell>
                  <TableCell className="whitespace-normal tabular-nums">{num(pr.caudalM3h)} m³/h a {num(pr.cdtM, 1)} m</TableCell>
                  <TableCell className="text-right tabular-nums">{num(pr.potenciaFvKwp)} kWp</TableCell>
                  <TableCell className="text-right tabular-nums max-sm:hidden">{num(pr.deficitM3Dia)} m³</TableCell>
                  <TableCell className="text-right tabular-nums">{pesos(pr.costoMxn)}</TableCell>
                </TableRow>
              ))}
              <TableRow className="font-semibold">
                <TableCell>En total</TableCell>
                <TableCell>{n} bombas</TableCell>
                <TableCell className="text-right tabular-nums">{num(t.kwp)} kWp</TableCell>
                <TableCell className="text-right tabular-nums max-sm:hidden">{num(t.agua)} m³</TableCell>
                <TableCell className="text-right tabular-nums">{pesos(t.costo)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </section>
        <section className="grid min-w-0 gap-4 rounded-2xl border bg-card p-4 @xl:p-5 @3xl:col-span-12 @6xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <header className="@6xl:col-span-2"><h2 className="font-semibold text-lg leading-tight tracking-tight">Energía y costo de todas las zonas</h2><p className="mt-0.5 text-muted-foreground text-sm">Lo que piden las {n} bombas cada mes, sumado, y en qué se va el dinero</p></header>
          {t.meses.length > 0 && <Energia meses={t.meses} />}
          <CostoDona pr={{ costo: { categorias: t.cats }, costoTipicoMxn: t.tipico }} />
        </section>
      </>)}
      {pestana === 'materiales' && (<>
        <Tarjeta className="@3xl:col-span-12" titulo="Lo que se compra para todas las zonas" nota="Cada zona lleva su bomba, su controlador y sus paneles; lo demás se suma">
          <ul className="flex flex-wrap gap-1.5">
            {[`${n} bombas`, `${n} controladores`, `${num(t.kwp)} kWp de paneles`, ...t.metros.map((m) => `${m.que}: ${num(m.metros, 0)} m`)].map((x) => <li key={x} className="rounded-full bg-primary/8 px-2.5 py-1 font-medium text-[13px]">{x}</li>)}
          </ul>
        </Tarjeta>
        <Tarjeta className="@3xl:col-span-12" titulo="Dónde está cada pozo" nota="Cada color es una zona: su pozo y los mecates que riega; la línea oscura es su tubería. Es un croquis para ubicarse; las medidas buenas son las de las tablas">
          <Ilustracion className="mx-auto w-full max-w-3xl" ruta={rutaDeZona(p, zonas[0], 'croquis')} proporcion={1.6} alt={`Croquis de la parcela con sus ${n} zonas, cada una con su pozo y su tubería`} titulo="Dónde está cada pozo" />
        </Tarjeta>
        {zonas.map((z) => (
          <div key={z.numero} className="contents">
            <Sistema pr={z.p} r={z.resultado} proyecto={proyecto} zona={z.numero} />
            <Bomba req={z.p.requisitos} />
            <PlanoAspersores p={p} z={z} pr={z.p} zona={z.numero} />
          </div>
        ))}
      </>)}
      {pestana === 'equipos' && zonas.map((z) => (
        <div key={z.numero} className="contents">
          <ComoSeConecta p={p} z={z} pr={z.p} zona={z.numero} pozo={z.resultado.hidraulica?.profundidad_estimada_m} />
          <Equipos cumplen={z.p.cumplen} zona={z.numero} />
        </div>
      ))}
      {pestana === 'riego' && (meses.length ? (<>
        <Tarjeta className="@3xl:col-span-12" titulo="El horario de cada zona" nota="Cada bomba prende cuando el sol ya le da su presión; el agua es la de todas juntas">
          <Table variant="card">
            <TableHeader><TableRow><TableHead>Mes</TableHead>{zonas.map((z) => <TableHead key={z.numero}><IrZona numero={z.numero} /></TableHead>)}<TableHead className="text-right">Agua, todas</TableHead></TableRow></TableHeader>
            <TableBody>
              {meses.map((mes) => {
                const deMes = zonas.map((z) => z.horario?.meses?.find((m) => m.mes === mes))
                return (
                  <TableRow key={mes} data-state={mes === hoy ? 'selected' : undefined}>
                    <TableCell className={cn('capitalize', mes === hoy && 'font-semibold')}>{MES[mes - 1]}</TableCell>
                    {deMes.map((m, k) => <TableCell key={zonas[k].numero} className="whitespace-normal tabular-nums">{!m ? 'sin dato' : m.sin_riego ? <span className="text-muted-foreground">no hace falta regar</span> : <>{m.arranque ?? 'sin hora'} a {m.apagado ?? 'sin hora'}<small className={cn('block text-muted-foreground text-xs', m.alcanza === false && 'font-semibold text-warning-foreground')}>{num(m.horas_bombeo, 1)} h</small></>}</TableCell>)}
                    <TableCell className="text-right tabular-nums">{num(deMes.reduce((a, m) => a + (m && !m.sin_riego ? m.agua_bombeada_m3 ?? 0 : 0), 0))} m³</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </Tarjeta>
        {/* El sol es el de la parcela: el mismo para todas las zonas (cada una tiene su día en su pestaña). */}
        <Tarjeta className="@3xl:col-span-12" titulo="Las horas de sol de la parcela" nota="El mismo sol para todas las zonas; lo que cambia de una a otra es su bomba, sus paneles y su agua. Elige una zona para ver su día">
          <Ilustracion ruta={rutaDeZona(p, zonas[0], 'sol')} proporcion={527 / 124} titulo="Las horas de sol de la parcela" alt="La potencia del sol a lo largo de un día claro del mes que más pide, con la franja de sol fuerte" />
        </Tarjeta>
      </>) : <p className="text-muted-foreground text-sm @3xl:col-span-12">Este cálculo no trae el horario de sus zonas.</p>)}
      {pestana === 'calculo' && (
        <Tarjeta className="@3xl:col-span-12" titulo="Cada zona se calcula aparte" nota="Su propio pozo, su tubería y lo que siembra. Elige una para ver su cálculo paso a paso">
          <Table variant="card">
            <TableHeader><TableRow><TableHead>Zona</TableHead><TableHead className="text-right">Se riega</TableHead><TableHead className="max-sm:hidden">Mes que dimensiona</TableHead><TableHead className="text-right">Carga total</TableHead><TableHead className="text-right max-sm:hidden">Tubería</TableHead></TableRow></TableHeader>
            <TableBody>
              {zonas.map(({ numero, p: pr, resultado: r }) => (
                <TableRow key={numero}>
                  <TableCell><IrZona numero={numero} /></TableCell>
                  <TableCell className="text-right tabular-nums">{num(r.supuestos?.area?.efectiva_ha)} ha</TableCell>
                  <TableCell className="max-sm:hidden">{pr.mesCritico ? Mayus(MES[pr.mesCritico - 1]) : 'sin dato'}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(pr.cdtM, 1)} m</TableCell>
                  <TableCell className="text-right tabular-nums max-sm:hidden">{num(pr.longitudConduccionM, 1)} m</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Tarjeta>
      )}
      <NoIncluye className="@3xl:col-span-12" />
      </SeccionesDeslizables>
    </>
  )
}

/** La energía de cada mes, apilada (stacked-explorer de devl): lo que usa la bomba y lo que sobra del sol. */
export function Energia({ meses }) {
  const r2 = (n) => Math.round(n * 100) / 100
  const datos = {
    periods: meses.map((m) => Mayus(MES[m.mes - 1]).slice(0, 3)),
    measures: [{ id: 'energia', label: 'Energía al día', format: { maximumFractionDigits: 2 } }],
    slices: [{ id: 'uso', label: 'Energía', series: ['La bomba usa', 'Sobra del sol'] }],
    values: { energia: { uso: [meses.map((m) => r2(Math.min(m.requerida_kwh, m.disponible_kwh))), meses.map((m) => r2(Math.max(0, m.disponible_kwh - m.requerida_kwh)))] } },
  }
  const justo = meses.reduce((a, m) => (m.disponible_kwh - m.requerida_kwh < a.disponible_kwh - a.requerida_kwh ? m : a))
  return (
    <div className="min-w-0">
      <StackedExplorer className="max-w-none border-0 bg-transparent p-0 shadow-none" title={`Energía al día, kWh. ${Mayus(MES[justo.mes - 1])} es el mes más justo`} data={datos} locale="es-MX" />
    </div>
  )
}

/** De qué se compone el costo (donut-legend de devl: dona y leyenda conectadas en los dos sentidos). */
function CostoDona({ pr }) {
  const slices = (pr.costo?.categorias ?? []).filter((x) => x.mediana_mxn).sort((a, b) => b.mediana_mxn - a.mediana_mxn)
    .map((x) => ({ id: x.clave, label: x.etiqueta, value: Math.round(x.mediana_mxn), hint: `${x.n} ${x.n === 1 ? 'opción' : 'opciones'}${x.minimo_mxn != null && x.maximo_mxn != null && x.minimo_mxn !== x.maximo_mxn ? `, de ${pesos(x.minimo_mxn)} a ${pesos(x.maximo_mxn)}` : ''}` }))
  if (!slices.length) return null
  return (
    <div className="min-w-0 rounded-xl bg-muted/50 p-4">
      <DonutLegend className="max-w-none border-0 bg-transparent p-0 shadow-none" title="De qué se compone el costo" caption={`Mediana del catálogo${pr.costoTipicoMxn != null ? `; a precio normal, ${pesos(pr.costoTipicoMxn)}` : ''}`}
        slices={slices} totalLabel="Total" locale="es-MX" format={{ style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }} />
    </div>
  )
}

function ComoTrabaja({ pr, r, potenciaHidraulica }) {
  const d = pr.desglosePresion
  const notas = [
    pr.presionRiegoM != null && [GaugeIcon, <>Presión de riego: <b className="num font-semibold text-foreground">{num(pr.presionRiegoM)} m</b>{d && <> (emisor {num(d.emisor_m)} m{d.origen_emisor === 'catalogo' && d.emisores?.length ? `, según la ficha de ${d.emisores.join(', ')}` : d.origen_emisor === 'metodo' ? ', valor típico del método' : ''}; filtrado {num(d.filtrado_m)} m; distribución {num(d.distribucion_m)} m)</>}. Ya va sumada en la carga total.</>],
    pr.caudalM3h != null && pr.horasBombeo != null && [ClockIcon, pr.origenCaudal === 'aspersor'
      ? <>La bomba trabaja a <b className="num font-semibold text-foreground">{num(pr.caudalM3h)} m³/h</b> ({num(pr.caudalLpm, 0)} L/min) porque un aspersor no riega con menos, y completa el agua del día en <b className="num font-semibold text-foreground">{num(pr.horasBombeo, 1)} h</b>.</>
      : <>La bomba reparte el agua del día a <b className="num font-semibold text-foreground">{num(pr.caudalM3h)} m³/h</b> ({num(pr.caudalLpm, 0)} L/min) en <b className="num font-semibold text-foreground">{num(pr.horasBombeo, 1)} h</b> de sol.</>],
    potenciaHidraulica != null && [ZapIcon, <>Para subir esa agua hacen falta <b className="num font-semibold text-foreground">{Math.round(potenciaHidraulica)} W</b> de potencia hidráulica.</>],
    pr.longitudConduccionM != null && [RouteIcon, <>Tubería del pozo a la orilla: <b className="num font-semibold text-foreground">{num(pr.longitudConduccionM, 1)} m</b>{ORIGEN_TUBO[pr.origenLongitudConduccion] ? `, ${ORIGEN_TUBO[pr.origenLongitudConduccion]}` : ''}{pr.mangueraRedM > 0 && <>. Dentro de los mecates sigue <b className="num font-semibold text-foreground">{Math.round(pr.mangueraRedM)} m de manguera</b></>}.</>],
    ...riegoDeZona(r).map(({ metodo, texto }) => [metodo === 'goteo' ? DropletsIcon : SproutIcon, <ConNegritas texto={texto} />]),
    pr.mesCritico && [SunIcon, <>El mes que dimensiona es <b className="font-semibold text-foreground">{MES[pr.mesCritico - 1]}</b>: el de más agua por reponer con el sol que hay.</>],
    pr.temporadaSiembra && [SproutIcon, <>Calculado para tu temporada de siembra{pr.temporadaSiembra.nombre ? `: ${pr.temporadaSiembra.nombre.toLowerCase()}` : ''}.</>],
    pr.bandaDemanda && [AlertTriangleIcon, <>El agua por reponer puede variar entre <b className="num font-semibold text-foreground">{num(pr.bandaDemanda.min)}</b> y <b className="num font-semibold text-foreground">{num(pr.bandaDemanda.max)} m³/día</b> (± {num(pr.bandaDemanda.banda_pct, 1)} %), por lo que se estimó y no se midió.</>],
  ].filter(Boolean)
  return (
    <Tarjeta className="@3xl:col-span-7" titulo="Cómo trabaja el sistema" nota="De dónde sale cada número de arriba">
      {pr.avisos?.length > 0 && (
        <ul className="mb-3 grid gap-1.5">
          {pr.avisos.map((a, i) => <li key={i} className="flex gap-2 rounded-xl bg-warning/12 px-3 py-2 text-sm text-warning-foreground"><AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />{typeof a === 'string' ? a : a.texto ?? a.mensaje ?? ''}</li>)}
        </ul>
      )}
      <ul className="grid gap-2.5">
        {notas.map(([I, t], i) => <li key={i} className="flex gap-2.5 text-muted-foreground text-sm"><I className="mt-0.5 size-4 shrink-0 text-primary" /><span>{t}</span></li>)}
      </ul>
    </Tarjeta>
  )
}

function Costo({ pr }) {
  // Sin opciones en el catálogo no es una partida del costo (salía "Aspersores · 0 opciones").
  const cats = [...(pr.costo?.categorias ?? [])].filter((x) => x.n > 0 || x.mediana_mxn != null).sort((a, b) => (b.mediana_mxn ?? -1) - (a.mediana_mxn ?? -1))
  const max = Math.max(1, ...cats.map((x) => x.mediana_mxn ?? 0))
  const top = cats[0]
  return (
    <Tarjeta className="@3xl:col-span-5" titulo={top ? `${top.etiqueta}: el ${Math.round(((top.mediana_mxn ?? 0) / (pr.costoMxn || 1)) * 100)} % del costo` : 'El costo'}
      nota="Mediana de los precios del catálogo de cada partida">
      <p className="mb-3 flex flex-wrap items-baseline gap-x-2"><b className="num font-semibold text-2xl">{pesos(pr.costoMxn)}</b>{pr.costo?.sigma_mxn ? <span className="num text-muted-foreground text-sm">± {pesos(pr.costo.sigma_mxn)}</span> : null}</p>
      {pr.costoTipicoMxn != null && <p className="-mt-2 mb-3 text-muted-foreground text-xs">A precio normal (sin la oferta más barata de cada cosa): <b className="num text-foreground">{pesos(pr.costoTipicoMxn)}</b></p>}
      {cats.some((x) => x.mediana_mxn) && <DonaCosto cats={cats} total={pr.costoMxn} />}
      <ul className="grid gap-2.5">
        {cats.map((x, i) => (
          <li key={x.clave} className="grid min-w-0 gap-1">
            <span className="flex min-w-0 justify-between gap-2 text-sm"><span className="min-w-0 flex-1 truncate">{x.etiqueta} <small className="text-muted-foreground">· {x.n} {x.n === 1 ? 'opción' : 'opciones'}</small></span><span className={cn('num shrink-0', x.mediana_mxn == null && 'text-muted-foreground text-xs')}>{x.mediana_mxn == null ? 'sin precio' : pesos(x.mediana_mxn)}</span></span>
            <span className="h-1.5 overflow-hidden rounded-full bg-muted"><motion.span className="block h-full rounded-full bg-chart-1" initial={{ width: 0 }} animate={{ width: `${((x.mediana_mxn ?? 0) / max) * 100}%` }} transition={{ delay: 0.15 + i * 0.04, type: 'spring', stiffness: 120, damping: 22 }} /></span>
            {x.minimo_mxn != null && x.maximo_mxn != null && x.minimo_mxn !== x.maximo_mxn && <small className="num text-muted-foreground text-[11px]">de {pesos(x.minimo_mxn)} a {pesos(x.maximo_mxn)}</small>}
          </li>
        ))}
      </ul>
    </Tarjeta>
  )
}

const COLORES = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--tierra)', 'var(--oliva)', 'var(--agua)']
/** De qué se compone el costo, en una dona (bklit): pasar el dedo por una parte dice cuánto es. */
function DonaCosto({ cats, total }) {
  const [hover, setHover] = useState(null)
  const datos = cats.filter((x) => x.mediana_mxn).map((x, k) => ({ label: x.etiqueta, value: Math.round(x.mediana_mxn), color: COLORES[k % COLORES.length] }))
  return (
    <div className="mb-4 flex items-center gap-4">
      <PieChart data={datos} size={116} innerRadius={38} cornerRadius={3} padAngle={0.03} hoverOffset={5} hoveredIndex={hover} onHoverChange={setHover}>
        {datos.map((d, k) => <PieSlice key={d.label} index={k} hoverEffect="grow" />)}
        <PieCenter>{({ value, label }) => <div className="flex flex-col items-center leading-none"><span className="num font-semibold text-sm">{pesos(label === 'Total' ? total : value)}</span><span className="mt-1 max-w-16 truncate text-center text-muted-foreground text-[10px]">{label === 'Total' ? 'en total' : label}</span></div>}</PieCenter>
      </PieChart>
      <ul className="grid min-w-0 flex-1 gap-1 text-xs">
        {datos.map((d, k) => (
          <li key={d.label} onMouseEnter={() => setHover(k)} onMouseLeave={() => setHover(null)} className={cn('flex items-center gap-1.5 transition-opacity', hover != null && hover !== k && 'opacity-45')}>
            <i className="size-2 shrink-0 rounded-full" style={{ background: d.color }} /><span className="min-w-0 flex-1 truncate">{d.label}</span><span className="num text-muted-foreground">{Math.round((d.value / (total || 1)) * 100)} %</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function EnergiaAgua({ meses }) {
  const [vista, setVista] = useState('energia')
  const datos = useMemo(() => meses.map((m) => (vista === 'energia'
    ? { date: new Date(2026, m.mes - 1, 15), requerida: m.requerida_kwh, disponible: m.disponible_kwh }
    : { date: new Date(2026, m.mes - 1, 15), deficit: m.deficit_m3 })), [meses, vista])
  const justo = meses.reduce((a, m) => (m.disponible_kwh - m.requerida_kwh < a.disponible_kwh - a.requerida_kwh ? m : a))
  const seco = meses.reduce((a, m) => (m.deficit_m3 > a.deficit_m3 ? m : a))
  return (
    <Tarjeta className="@3xl:col-span-7"
      titulo={vista === 'energia' ? `${Mayus(MES[justo.mes - 1])} es el mes más justo: el sol apenas alcanza` : `${Mayus(MES[seco.mes - 1])} es el mes más seco: ${Math.round(seco.deficit_m3)} m³ por reponer`}
      nota={vista === 'energia' ? 'Energía por día de cada mes, kWh: la que pide la bomba y la que dan los paneles' : 'Agua que falta reponer cada mes, m³'}
      extra={<LiquidSegments size="sm" aria-label="Qué ver" value={vista} onValueChange={setVista} options={[{ value: 'energia', label: 'Energía' }, { value: 'agua', label: 'Agua' }]} />}>
      <div className="-mx-2">
        <AreaChart key={vista} aspectRatio="2.4 / 1" data={datos} margin={{ left: 36, right: 14, top: 12, bottom: 28 }}>
          <Grid horizontal numTicksRows={3} />
          {vista === 'energia' && <Area dataKey="disponible" fill="var(--chart-3)" fillOpacity={0.22} strokeWidth={2} />}
          {vista === 'energia' && <Area dataKey="requerida" fill="var(--chart-1)" fillOpacity={0.16} strokeWidth={2} />}
          {vista === 'agua' && <Area dataKey="deficit" fill="var(--chart-2)" fillOpacity={0.22} strokeWidth={2} />}
          <YAxis numTicks={3} />
          <XAxis numTicks={6} />
          <ChartTooltip content={({ point }) => (
            <TooltipContent rows={vista === 'energia'
              ? [{ color: 'var(--chart-3)', label: 'Dan los paneles', value: `${num(point.disponible)} kWh` }, { color: 'var(--chart-1)', label: 'Pide la bomba', value: `${num(point.requerida)} kWh` }]
              : [{ color: 'var(--chart-2)', label: 'Agua por reponer', value: `${Math.round(point.deficit)} m³` }]} />
          )} />
        </AreaChart>
      </div>
      <div className="mt-1 flex flex-wrap gap-4 text-muted-foreground text-xs">
        {vista === 'energia'
          ? <><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-chart-3" />Dan los paneles</span><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-chart-1" />Pide la bomba</span></>
          : <span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-chart-2" />Agua por reponer</span>}
      </div>
    </Tarjeta>
  )
}

/**
 * La profundidad del pozo que se enseña. Con varias zonas, la de ESA zona (su pozo y su cálculo): la del
 * proyecto es una sola para la parcela entera y no coincidía con el PDF ni con el dibujo, que usan la de la
 * zona (39.8 m contra 39.7 m en la zona 1, reportado). Sin zona, la que guardó el proyecto (la que dio el
 * usuario, si la dio) y si no, la estimada del cálculo.
 */
function profundidadDe(proyecto, r, zona) {
  return (zona ? r.hidraulica?.profundidad_estimada_m : null) ?? proyecto?.profundidad_pozo_m ?? r.hidraulica?.profundidad_estimada_m
}

const ICONO_MATERIAL = { conduccion: RouteIcon, aspersores: SproutIcon, 'aspersores-no-caben': AlertTriangleIcon, goteo: DropletsIcon, laterales: CableIcon, estructura: LayersIcon }
/**
 * "El sistema y sus materiales": en una tabla, cada pieza con CUÁNTO (resaltado)
 * y por qué esa cantidad. Las cantidades son las de materialesDe (copia de la app)
 * más paneles, bomba y pozo. En el teléfono cada renglón es una tarjetita.
 */
function Sistema({ pr, r, proyecto, zona = null }) {
  const pozo = profundidadDe(proyecto, r, zona)
  const filas = [
    ['paneles', PanelTopIcon, 'Paneles solares', `${num(pr.potenciaFvKwp)} kWp`, pr.requisitos?.arreglos_posibles_kwp?.length ? `Cualquier arreglo desde ${num(pr.requisitos.arreglos_posibles_kwp[0])} kWp con los paneles del catálogo; ${num(pr.hsp, 1)} h de sol pico al día` : `Con ${num(pr.hsp, 1)} h de sol pico al día`],
    ['bomba', GaugeIcon, 'Bomba', `${num(pr.caudalM3h)} m³/h`, `Contra ${num(pr.cdtM, 1)} m de carga total${pr.horasBombeo ? `, ${num(pr.horasBombeo, 1)} h al día` : ''}`],
    pozo != null && ['pozo', WavesIcon, 'Pozo', `${num(pozo, 1)} m`, { interpolado: 'Profundidad estimada de los pozos de CONAGUA cercanos', usuario: 'La profundidad que diste', medido: 'Medida' }[(zona ? pr.origenProfundidad : null) ?? proyecto?.origen_profundidad ?? pr.origenProfundidad] ?? 'Profundidad hasta el agua'],
    ...pr.materiales.map((m) => [m.clave, ICONO_MATERIAL[m.clave] ?? (m.clave.startsWith('sectores') ? ClockIcon : LayersIcon), m.que, m.cuanto, m.porque]),
  ].filter(Boolean)
  const metodo = [...new Set(pr.materiales.map((m) => (m.clave === 'goteo' ? 'Goteo' : m.clave === 'aspersores' ? 'Aspersión' : null)).filter(Boolean))].join(' y ')
  return (
    <Tarjeta className="@3xl:col-span-8" titulo={`${zona ? `Zona ${zona}. ` : ''}${metodo ? `Riego por ${metodo.toLowerCase()}: el sistema y sus materiales` : 'El sistema y sus materiales'}`}
      nota="Cuánto hace falta de cada cosa. Sale del cálculo, no del catálogo: vale para cualquier marca">
      <Table variant="card">
        <TableHeader>
          <TableRow><TableHead className="w-10" /><TableHead>Pieza</TableHead><TableHead className="text-right">Cuánto</TableHead><TableHead className="max-sm:hidden">Por qué esa cantidad</TableHead></TableRow>
        </TableHeader>
        <TableBody>
          {filas.map(([k, I, que, cuanto, porque]) => (
            <TableRow key={k}>
              <TableCell className="align-top"><span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary [&_svg]:size-4"><I /></span></TableCell>
              <TableCell className="whitespace-normal align-top"><b className="font-medium">{que}</b><small className="mt-0.5 block text-muted-foreground text-xs leading-relaxed sm:hidden">{porque}</small></TableCell>
              <TableCell className="text-right align-top"><span className="rounded-md bg-primary/10 px-2 py-0.5 font-semibold text-primary tabular-nums">{cuanto}</span></TableCell>
              <TableCell className="whitespace-normal align-top text-muted-foreground text-xs leading-relaxed max-sm:hidden">{porque}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Tarjeta>
  )
}

/**
 * Las ilustraciones del PDF con los números de la zona (reportes/ilustraciones.py dibuja las MISMAS
 * del documento). «Cómo se conecta»: el sistema armado, del pozo a los surcos.
 */
function ComoSeConecta({ p, z, pr, pozo, zona = null }) {
  return (
    <Tarjeta className="@3xl:col-span-12" titulo={zona ? `Zona ${zona}: cómo se conecta` : 'Cómo se conecta'}
      nota="Del pozo a tus surcos con los números de este cálculo. El agua va por el tubo azul; la energía de los paneles, por la línea dorada">
      <Ilustracion ruta={rutaDeZona(p, z, 'sistema')} proporcion={527 / 176} titulo={zona ? `Zona ${zona}: cómo se conecta` : 'Cómo se conecta'}
        alt={`El sistema armado: ${pozo != null ? `el agua a ${num(pozo, 1)} m bajo tierra, ` : ''}la bomba en el pozo, ${num(pr.potenciaFvKwp)} kWp de paneles, el controlador y la tubería hasta los mecates`} />
    </Tarjeta>
  )
}

/** El plano de instalación de los aspersores (solo si la zona riega con aspersión). */
function PlanoAspersores({ p, z, pr, zona = null }) {
  if (!pr.materiales?.some((m) => m.clave === 'aspersores')) return null
  const titulo = zona ? `Zona ${zona}: dónde va cada aspersor` : 'Dónde va cada aspersor'
  return (
    <Tarjeta className="@3xl:col-span-12" titulo={titulo} nota="El plano para instalarlos: cada círculo es lo que moja uno, y donde se enciman se ve más oscuro. Ese traslape es el que no deja esquinas secas">
      <Ilustracion className="mx-auto w-full max-w-3xl" ruta={rutaDeZona(p, z, 'plano')} proporcion={1.5} titulo={titulo} alt="Plano de la zona con cada aspersor, lo que moja, sus laterales, la tubería principal y el pozo" />
    </Tarjeta>
  )
}

/**
 * Un día del mes que dimensiona, en tres gráficas alineadas (las del PDF): el sol, los paneles contra
 * lo que pide la bomba (cuándo prender y apagar) y el agua que se va juntando.
 */
function UnDia({ p, z, pr }) {
  const mc = z.horario?.meses?.find((m) => m.mes === pr.mesCritico)
  const mes = pr.mesCritico ? MES[pr.mesCritico - 1] : null
  const horas = mc && !mc.sin_riego ? `Prender a las ${mc.arranque ?? 'sin hora'} y apagar ${mc.apagado ? `a las ${mc.apagado}` : 'al ponerse el sol'}` : null
  const graficas = [
    // Las horas ya van escritas en cada gráfica (sale, se pone, prender, apagar): no se repiten abajo.
    ['sol', 'El sol del día', `La potencia del sol a lo largo del día y su franja de sol fuerte${mc?.salida_sol ? `; sale a las ${mc.salida_sol} y se pone a las ${mc.puesta_sol}` : ''}`, 124],
    ['horas_pico', 'Paneles contra bomba', `Lo que dan los paneles a cada hora contra lo que pide la bomba${horas ? `. ${horas}` : ''}`, 150],
    ['apagado', 'El agua del día', 'El agua que se va juntando durante el día y la hora en que ya juntó lo que pide el cultivo', 150,
      'Donde se junta lo que pide el cultivo, se apaga aunque siga habiendo sol: regar de más encharca y lava el suelo.'],
  ]
  return (
    <Tarjeta className="@3xl:col-span-12" titulo={mes ? `Un día de ${mes}, el mes que más pide` : 'Un día de riego'}
      nota="Un día claro típico, no un pronóstico: nublado, todo se corre más tarde">
      <div className="grid gap-5">
        {graficas.map(([nombre, titulo, alt, alto, pie]) => (
          <div key={nombre} className="grid gap-1.5">
            <h3 className="font-medium text-sm">{titulo}</h3>
            <Ilustracion ruta={rutaDeZona(p, z, nombre)} proporcion={527 / alto} titulo={titulo} alt={alt} />
            {pie && <p className="text-muted-foreground text-xs leading-relaxed">{pie}</p>}
          </div>
        ))}
      </div>
    </Tarjeta>
  )
}

/** "Equipos que cumplen": por categoría, lo del catálogo que sirve, del más barato al más caro. */
function Equipos({ cumplen, zona = null }) {
  const cats = CATEGORIAS.filter(([k]) => cumplen?.[k]?.length)
  const [cat, setCat] = useState(cats[0]?.[0])
  const [todos, setTodos] = useState(false)
  if (!cats.length) return null
  const lista = [...(cumplen[cat] ?? [])].sort((a, b) => (a.precio_mxn ?? Infinity) - (b.precio_mxn ?? Infinity))
  const vista = todos ? lista : lista.slice(0, 5)
  return (
    <Tarjeta className="@3xl:col-span-12" titulo={zona ? `Zona ${zona}: equipos que cumplen` : 'Equipos que cumplen'} nota="Cualquiera de estos sirve para este cálculo; el precio es el de su mejor tienda">
      <div className="-mx-1 mb-3 overflow-x-auto px-1 [scrollbar-width:none]">
        <LiquidSegments size="sm" aria-label="Categoría" value={cat} onValueChange={(v) => { setCat(v); setTodos(false) }} className="touch-pan-x"
          options={cats.map(([k, l]) => ({ value: k, label: l, count: cumplen[k].length }))} />
      </div>
      <Table variant="card">
        <TableHeader><TableRow><TableHead>Equipo</TableHead><TableHead className="max-sm:hidden">Dónde se consigue</TableHead><TableHead className="text-right">Precio</TableHead></TableRow></TableHeader>
        <TableBody>
          {vista.map((x, k) => (
            <TableRow key={x.id ?? `${x.marca}-${x.modelo}`}>
              <TableCell className="whitespace-normal">
                <b className="font-medium">{[x.marca, x.modelo].filter(Boolean).join(' ')}</b>{k === 0 && <span className="ms-2 rounded-full bg-success/12 px-1.5 py-0.5 font-medium text-[11px] text-success-foreground">el más barato</span>}
                {x.piezas > 1 && <small className="block text-muted-foreground text-xs">{x.piezas} piezas</small>}
                <Tiendas x={x} className="mt-1.5 sm:hidden" />
              </TableCell>
              <TableCell className="whitespace-normal max-sm:hidden"><Tiendas x={x} /></TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{pesos(x.precio_mxn)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {lista.length > 5 && <button type="button" onClick={() => setTodos((t) => !t)} className="mt-2 text-muted-foreground text-xs underline-offset-2 hover:text-foreground hover:underline">{todos ? 'Ver menos' : `Ver los ${lista.length}`}</button>}
    </Tarjeta>
  )
}

/**
 * Dónde se consigue un equipo. Primero sus tiendas, como en la app: solo las activas con página o teléfono, la más barata primero.
 * Sin tiendas (bombas y controladores casi siempre), su proveedor del catálogo. La ficha técnica va aparte cuando es otra página.
 */
function Tiendas({ x, className }) {
  const tiendas = (x.enlaces ?? []).filter((e) => (e.activo ?? true) && !e.deleted_at && (e.url || e.telefono))
    .sort((a, b) => (a.precio_mxn ?? Infinity) - (b.precio_mxn ?? Infinity))
  const proveedor = (x.proveedor_url || x.proveedor_telefono)
    ? [{ id: 'proveedor', tienda: x.proveedor?.split(' (')[0] || 'Proveedor', url: x.proveedor_url, telefono: x.proveedor_telefono }] : []
  const ficha = x.ficha_tecnica_url && ![...tiendas, ...proveedor].some((e) => e.url === x.ficha_tecnica_url)
    ? [{ id: 'ficha', tienda: 'Ficha técnica', url: x.ficha_tecnica_url }] : []
  const lista = [...(tiendas.length ? tiendas : proveedor), ...ficha]
  if (!lista.length) return <span className={cn('text-muted-foreground text-xs', className)}>Sin tienda registrada</span>
  // Con más de una tienda con precio, se comparan: la más barata va marcada y arriba el rango.
  const precios = tiendas.map((e) => Number(e.precio_mxn)).filter((v) => v > 0)
  const barata = precios.length > 1 ? Math.min(...precios) : null
  return (
    <span className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {barata != null && <span className="w-full text-muted-foreground text-xs">{precios.length} tiendas, de <b className="font-medium text-foreground tabular-nums">{pesos(barata)}</b> a {pesos(Math.max(...precios))}</span>}
      {lista.map((e, i) => (
        <a key={e.id ?? i} href={e.url || `tel:${e.telefono}`} target={e.url ? '_blank' : undefined} rel={e.url ? 'noreferrer noopener' : undefined}
          title={barata != null && Number(e.precio_mxn) === barata ? 'La más barata' : undefined}
          className={cn('inline-flex items-center gap-1 rounded-full border bg-background px-2 py-0.5 text-xs transition-colors hover:border-primary/40 hover:bg-primary/8 hover:text-primary', barata != null && Number(e.precio_mxn) === barata && 'border-success/40 bg-success/8 text-success-foreground')}>
          {e.url ? <ExternalLinkIcon className="size-3" /> : <PhoneIcon className="size-3" />}
          {e.tienda ?? 'Tienda'}
          {e.precio_mxn != null && <span className="text-muted-foreground tabular-nums">{pesos(e.precio_mxn)}</span>}
          {e.descuento_vigente && e.descuento_pct ? <span className="font-medium text-success-foreground">−{Math.round(e.descuento_pct)} %</span> : null}
        </a>
      ))}
    </span>
  )
}

function Bomba({ req }) {
  const rango = [['Caudal', req.caudal_min_m3h, req.caudal_max_m3h, 'm³/h', 2], ['Carga', req.carga_min_m, req.carga_max_m, 'm', 0]].filter(([, a, b]) => a != null && b != null)
  if (!rango.length) return null
  return (
    <Tarjeta className="@3xl:col-span-4" titulo="Lo que debe dar la bomba" nota="Cualquier bomba del catálogo dentro de estos rangos sirve">
      {rango.map(([e, a, b, u, dec]) => (
        <div key={e} className="mb-3">
          <div className="flex justify-between text-sm"><span>{e}</span><span className="num">{num(a, dec)} a {num(b, dec)} {u}</span></div>
          <div className="relative mt-1.5 h-2 rounded-full bg-muted"><motion.span className="absolute inset-y-0 rounded-full bg-chart-2" initial={{ left: '50%', right: '50%' }} animate={{ left: `${(a / (b * 1.15)) * 100}%`, right: `${100 - 100 / 1.15}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20, delay: 0.2 }} /></div>
        </div>
      ))}
      {req.potencia_fv_kwp != null && <p className="text-muted-foreground text-xs">Con al menos <b className="num text-foreground">{num(req.potencia_fv_kwp)} kWp</b> de paneles{req.arreglos_posibles_kwp?.length ? `; arreglos posibles desde ${num(req.arreglos_posibles_kwp[0])} kWp` : ''}.</p>}
    </Tarjeta>
  )
}

/** "Cuándo regar": el horario del mes (hora de arranque, cuánto bombea, si alcanza). */
function CuandoRegar({ h }) {
  const hoy = new Date().getMonth() + 1
  const pts = (f) => h.meses.map((m) => ({ label: Mayus(MES[m.mes - 1]).slice(0, 3), values: [m.sin_riego ? 0 : f(m) ?? 0] }))
  return (
    <>
      <div className="@3xl:col-span-5">
        {/* metric-card de devl: se recorre mes a mes con el puntero o las flechas */}
        <MetricCard className="h-full max-w-none" title="El riego, mes a mes" locale="es-MX" format={{ maximumFractionDigits: 1 }} delta={false} foco={hoy - 1}
          series={[{ name: 'Este cálculo' }]}
          ranges={[
            { id: 'horas', label: 'Bombeo', caption: 'de bombeo al día', unidad: 'h', points: pts((m) => m.horas_bombeo) },
            { id: 'agua', label: 'Agua', caption: 'de agua al día', unidad: 'm³', points: pts((m) => m.agua_bombeada_m3) },
            { id: 'lluvia', label: 'Lluvia', caption: 'de lluvia al día, en promedio', unidad: 'mm', points: pts((m) => m.lluvia_media_mm) },
          ]} />
      </div>
      <Tarjeta className="@3xl:col-span-7" titulo="El horario de cada mes" nota="Prende la bomba cuando el sol ya da la presión; si llovió más de lo que dice, ese día no riegues">
        <Table variant="card">
          <TableHeader><TableRow><TableHead>Mes</TableHead><TableHead>Prende</TableHead><TableHead>Apaga</TableHead><TableHead className="text-right">Horas</TableHead><TableHead className="text-right max-sm:hidden">Agua</TableHead><TableHead className="text-right">Si llovió más de</TableHead></TableRow></TableHeader>
          <TableBody>
            {h.meses.map((m) => (
              <TableRow key={m.mes} data-state={m.mes === hoy ? 'selected' : undefined}>
                <TableCell className={cn('capitalize', m.mes === hoy && 'font-semibold')}>{MES[m.mes - 1]}{m.mes === hoy && <span className="ms-1.5 rounded-full bg-primary/12 px-1.5 py-0.5 font-medium text-[10px] text-primary normal-case">hoy</span>}</TableCell>
                {m.sin_riego
                  ? <TableCell colSpan={5} className="text-muted-foreground">La lluvia alcanza: no hace falta regar</TableCell>
                  : (<>
                    <TableCell className="tabular-nums">{m.arranque ?? '—'}</TableCell>
                    <TableCell className="tabular-nums">{m.apagado ?? '—'}</TableCell>
                    <TableCell className={cn('text-right tabular-nums', m.alcanza === false && 'font-semibold text-warning-foreground')}>{num(m.horas_bombeo, 1)}</TableCell>
                    <TableCell className="text-right tabular-nums max-sm:hidden">{num(m.agua_bombeada_m3)} m³</TableCell>
                    <TableCell className="text-right tabular-nums">{m.no_regar_si_llueve_mm != null ? `${num(m.no_regar_si_llueve_mm, 1)} mm` : '—'}</TableCell>
                  </>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {h.consejos?.length > 0 && (
          <details className="group/c mt-3 rounded-xl border px-3 py-2 text-sm">
            <summary className="flex cursor-pointer list-none items-center gap-2 font-medium [&::-webkit-details-marker]:hidden">Consejos para regar<ChevronDownIcon className="ms-auto size-4 text-muted-foreground transition-transform group-open/c:rotate-180" /></summary>
            <ul className="mt-2 grid gap-1.5 text-muted-foreground">{h.consejos.map((t, i) => <li key={i}>{typeof t === 'string' ? t : t.texto ?? ''}</li>)}</ul>
          </details>
        )}
      </Tarjeta>
    </>
  )
}

/**
 * El cálculo contado en cinco frases, cada una con su nota al pie que apunta a la
 * sección REAL de la memoria de cálculo (app/calculos/memoria.py) de donde sale
 * (footnoted-answer de devl): señalar la nota ilumina la frase; abrirla despliega
 * el pasaje con sus números.
 */
function Explicacion({ pr, r, m }) {
  const sec = m.secciones
  const fuentes = sec.map((x, k) => ({
    title: x.titulo.replace(/^\d+\.\s*/, ''),
    domain: `Memoria de cálculo, paso ${k + 1}`,
    passage: [x.descripcion, ...(x.pasos ?? []).slice(0, 3).map((q) => `${q.concepto}: ${q.resultado}${q.unidad ? ` ${q.unidad}` : ''}.`)].filter(Boolean).join(' '),
  }))
  const idx = (clave, porDefecto) => { const k = sec.findIndex((x) => x.clave === clave); return (k >= 0 ? k : porDefecto) + 1 }
  const s = r.supuestos ?? {}
  // Cada frase con sus cifras resaltadas (lo que importa, en la tinta de dato); la versión
  // plana va a la vista previa de la fuente.
  const B = ({ children, tono }) => <b className={cn('font-semibold tabular-nums', tono === 'dato' ? 'text-primary' : 'text-foreground')}>{children}</b>
  const ef = typeof s.eficiencia_riego === 'number' ? Math.round(s.eficiencia_riego * 100) : null
  const mes = pr.mesCritico ? MES[pr.mesCritico - 1] : 'el peor mes'
  const frases = [
    { text: `Se riegan ${num(s.area?.efectiva_ha)} ha${s.suelo ? ` en suelo ${s.suelo.split(',')[0].toLowerCase()}` : ''}, con una eficiencia de riego de ${ef ?? '—'} %.`, cites: [idx('entradas', 0)],
      rica: <>Se riegan <B>{num(s.area?.efectiva_ha)} ha</B>{s.suelo ? ` en suelo ${s.suelo.split(',')[0].toLowerCase()}` : ''}, con una eficiencia de riego de <B>{ef ?? '—'} %</B>.</> },
    { text: `Mes con mes se compara lo que pide el cultivo con la lluvia que aprovecha; ${mes} es el que dimensiona: ${num(pr.deficitM3Dia)} m³ de agua al día.`, cites: [idx('meses', 1), idx('critico', 2)], breakAfter: true,
      rica: <>Mes con mes se compara lo que pide el cultivo con la lluvia que aprovecha; <B>{mes}</B> es el que dimensiona: <B tono="dato">{num(pr.deficitM3Dia)} m³ de agua al día</B>.</> },
    { text: `La bomba empuja contra ${num(pr.cdtM, 1)} m de carga: la profundidad del pozo, la fricción de la tubería y la presión del riego.`, cites: [idx('cdt', 3), idx('friccion', 4)],
      rica: <>La bomba empuja contra <B tono="dato">{num(pr.cdtM, 1)} m de carga</B>: la profundidad del pozo, la fricción de la tubería y la presión del riego.</> },
    { text: `Con ${num(pr.hsp, 1)} h de sol pico, mover esa agua pide ${num(pr.potenciaFvKwp)} kWp de paneles.`, cites: [idx('energia', 5)], breakAfter: true,
      rica: <>Con <B>{num(pr.hsp, 1)} h de sol pico</B>, mover esa agua pide <B tono="dato">{num(pr.potenciaFvKwp)} kWp de paneles</B>.</> },
    pr.bandaDemanda
      ? { text: `El número de agua puede moverse ± ${num(pr.bandaDemanda.banda_pct, 1)} %, porque parte de los datos se estimó y no se midió.`, cites: [Math.min(sec.length, idx('banda', 6))],
        rica: <>El número de agua puede moverse <B>± {num(pr.bandaDemanda.banda_pct, 1)} %</B>, porque parte de los datos se estimó y no se midió.</> }
      : { text: 'Qué tan confiable es el número depende de cuánto se midió y cuánto se estimó.', cites: [Math.min(sec.length, idx('banda', 6))] },
  ]
  return (
    <Tarjeta className="@3xl:col-span-12" titulo="Cómo se llegó a esta propuesta" nota="Toca un número para ver de qué parte del cálculo sale">
      <FootnotedAnswer className="max-w-none" sentences={frases} sources={fuentes} />
    </Tarjeta>
  )
}

/** El cálculo paso a paso (app/calculos/memoria.py, lo mismo que el anexo del PDF). */
function Memoria({ m }) {
  return (
    <Tarjeta className="@3xl:col-span-12" titulo="El cálculo, paso a paso" nota="Lo mismo que el anexo del documento PDF">
      <div className="grid gap-1.5">
        {m.secciones.map((s) => (
          <details key={s.clave} className="group/m rounded-xl border open:bg-muted/30">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-sm [&::-webkit-details-marker]:hidden">
              <span className="flex-1 font-medium">{s.titulo}</span>
              <ChevronDownIcon className="size-4 text-muted-foreground transition-transform group-open/m:rotate-180" />
            </summary>
            <div className="grid gap-2 px-3 pb-3">
              {s.descripcion && <p className="text-muted-foreground text-xs">{s.descripcion}</p>}
              {(s.pasos ?? []).map((x, i) => (
                <div key={i} className="grid gap-0.5 rounded-lg bg-card p-2.5 text-sm">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3"><span>{x.concepto}</span><b className="num font-semibold">{x.resultado}{x.unidad ? ` ${x.unidad}` : ''}</b></span>
                  {(x.formula || x.sustitucion) && <small className="text-muted-foreground text-xs">{[x.formula, x.sustitucion].filter(Boolean).join(' · ')}</small>}
                  {x.nota && <small className="text-muted-foreground text-xs italic">{x.nota}</small>}
                </div>
              ))}
            </div>
          </details>
        ))}
      </div>
    </Tarjeta>
  )
}

/** "Con qué se calculó": los supuestos y el reparto de cultivos. */
function Supuestos({ r }) {
  const s = r.supuestos ?? {}
  const reparto = r.agronomia?.reparto ?? []
  const filas = [
    ['Suelo', s.suelo],
    ['Superficie que se riega', s.area?.efectiva_ha != null && `${num(s.area.efectiva_ha)} ha de ${num(s.area.parcela_ha)} ha`],
    ['Eficiencia del riego', typeof s.eficiencia_riego === 'number' && `${Math.round(s.eficiencia_riego * 100)} %`],
    ['Parte del suelo que se moja', typeof s.fraccion_mojada === 'number' && `${Math.round(s.fraccion_mojada * 100)} %`],
    ['Lluvia aprovechable', typeof s.lluvia_efectiva === 'number' && `${Math.round(s.lluvia_efectiva * 100)} %`],
    ['Eficiencia de la bomba', typeof s.eta_bomba === 'number' && `${Math.round(s.eta_bomba * 100)} %`],
    ['Tubería', s.tuberia?.longitud_m != null && `${num(s.tuberia.longitud_m, 1)} m de ${s.tuberia.diametro_pulg ?? '—'}"`],
    ['Escenario', s.escenario === 'neutro' ? 'neutro (el de siempre)' : s.escenario],
  ].filter(([, v]) => v)
  return (
    <Tarjeta className="@3xl:col-span-5" titulo="Con qué se calculó" nota="Los supuestos detrás de los números">
      <dl className="overflow-hidden rounded-xl border text-sm">
        {filas.map(([e, v], i) => <div key={e} className={cn('grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-3 px-3 py-2', i % 2 === 1 && 'bg-muted/30', i > 0 && 'border-t')}><dt className="text-muted-foreground">{e}</dt><dd className="min-w-0 font-medium">{v}</dd></div>)}
      </dl>
      {reparto.length > 0 && (
        <div className="mt-3 border-t pt-3">
          <p className="mb-1.5 text-muted-foreground text-xs">Cultivos</p>
          <ul className="grid gap-1 text-sm">{reparto.map((c) => <li key={c.cultivo_id ?? c.nombre} className="flex justify-between gap-3"><span>{c.nombre}</span><span className="num text-muted-foreground">{num(c.area_ha)} ha · {num(c.volumen_anual_m3, 0)} m³/año</span></li>)}</ul>
        </div>
      )}
    </Tarjeta>
  )
}
