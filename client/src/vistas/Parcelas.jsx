import { navegar } from '@/lib/ruta'
import { colorDeZona, pozosDeParcela } from '@/lib/zonaColor'
import { camaraEnParcela } from '@/mapa/vista'
import { useAuth } from '@/lib/sesion'
import { startTransition, useEffect, useMemo, useState } from 'react'
import frontera from '@/mapa/yucatan-frontera.json'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useDragControls } from 'motion/react'
import { ArrowRightIcon, ChevronLeftIcon, ChevronRightIcon, EllipsisIcon, MapIcon, MapPinIcon, PlusIcon, SearchIcon, SproutIcon, Trash2Icon, Undo2Icon, XIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '@/components/coss/menu'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { SeccionesDeslizables } from '@/simdes/SeccionesDeslizables'
import { cn } from '@/lib/utils'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/coss/input-group'
import { apiFetch } from '@/lib/apiCliente'
import { avisoError, avisoInfo, avisoOk } from '@/lib/avisos'
import { DropletButton } from '@/components/devl/droplet-button'
import { confirmar } from '@/lib/confirmar'
import { recargarConteos } from '@/lib/conteos'
import { POR_PAGINA, croquisSvg, recargarMisParcelas, tomarPedidoDeElegir, useMisParcelas, useParcelasFiltradas, parcelasCambiaron } from '@/lib/misParcelas'
import { suscribir } from '@/lib/hub'
import { useMotivo } from '@/lib/motivo'
import { PasosMini } from '@/simdes/PasosMini'
import { QuotaRing } from '@/components/devl/quota-ring'
import { SOLO_LECTURA } from '@/lib/soloLectura'
import { EsqueletoParcelas, EsqueletoPapelera } from '@/simdes/Esqueletos'
import { InvitaParcela } from '@/simdes/InvitaParcela'
import { Fallo } from '@/simdes/Fallo'
import { CuerpoDetalle } from './DetalleParcela'
import { Gotita } from '@/simdes/Carga'
import { AvisoCuenta } from '@/simdes/AvisoCuenta'
import { BarraEleccion, BotonElegir, MarcaEleccion, avisarFallidos, useEleccion } from '@/simdes/BarraEleccion'
import { useMapaEnTransicion } from '@/mapa/transicion'

export const TONO = {
  success: 'bg-success/12 text-success-foreground',
  info: 'bg-info/12 text-info-foreground',
  warning: 'bg-warning/14 text-warning-foreground',
}
const ha = (m2) => (m2 ? `${(m2 / 10000).toLocaleString('es-MX', { maximumFractionDigits: 2 })} ha` : '—')
const mecates = (m2) => (m2 ? `${Math.round(m2 / 400).toLocaleString('es-MX')} mecates` : '')
const num = (n, d = 2) => Number(n).toLocaleString('es-MX', { maximumFractionDigits: d })

/**
 * El croquis de la parcela, como en la maqueta: su forma real (a escala, norte arriba), los surcos
 * dentro (se corren un poco al pasar el cursor) y el pozo latiendo donde está.
 */
export function Croquis({ p }) {
  // Con varias zonas: el pozo de cada una, con su número y su color (antes solo salía el de la Zona 1).
  const otrosPozos = pozosDeParcela(p).filter(([n]) => n !== 1)
  const { d, punto, tubo, otros } = croquisSvg(p.vertices, p.punto_equipo, 6, otrosPozos)
  const varias = otrosPozos.length > 0
  const id = `cq-${p.id}`
  const color = p.conPropuesta ? 'var(--chart-1)' : 'var(--chart-3)'
  return (
    <svg viewBox="0 0 100 100" className="size-full overflow-visible" aria-hidden="true">
      {d && <>
        <defs><clipPath id={id}><path d={d} /></clipPath></defs>
        <motion.path d={d} stroke={color} strokeWidth="2.2" strokeLinejoin="round"
          initial={{ pathLength: 0, fill: 'color-mix(in srgb, var(--chart-1) 0%, var(--card))' }} animate={{ pathLength: 1, fill: 'color-mix(in srgb, var(--chart-1) 16%, var(--card))' }}
          transition={{ pathLength: { duration: 0.9, ease: [0.22, 1, 0.36, 1] }, fill: { delay: 0.6, duration: 0.4 } }} />
        <g clipPath={`url(#${id})`}>
          {Array.from({ length: 16 }, (_, k) => <path key={k} d={`M-20 ${k * 8} L130 ${k * 8 - 22}`} stroke="color-mix(in srgb, var(--chart-1) 40%, transparent)" strokeWidth="0.8" className="transition-transform duration-1000 group-hover/pc:translate-x-1.5" />)}
        </g>
      </>}
      {!varias && tubo && <>
        <line x1={tubo.desde[0]} y1={tubo.desde[1]} x2={tubo.hasta[0]} y2={tubo.hasta[1]} stroke="var(--agua)" strokeWidth="1.4" strokeDasharray="2.5 2" strokeLinecap="round" />
        <text x={(tubo.desde[0] + tubo.hasta[0]) / 2} y={(tubo.desde[1] + tubo.hasta[1]) / 2 - 3} textAnchor="middle" className="fill-muted-foreground text-[7px] tabular-nums" paintOrder="stroke" stroke="var(--card)" strokeWidth="2.4">{tubo.metros} m</text>
      </>}
      {varias && [[1, punto], ...(otros ?? [])].filter(([, q]) => q).map(([n, q]) => (
        <g key={n}>
          <circle cx={q[0]} cy={q[1]} r="4.6" fill={colorDeZona(n)} stroke="var(--card)" strokeWidth="1.2" />
          <text x={q[0]} y={q[1] + 1.9} textAnchor="middle" className="fill-[var(--card)] font-semibold text-[5.4px] tabular-nums">{n}</text>
        </g>
      ))}
      {!varias && punto && <>
        <circle cx={punto[0]} cy={punto[1]} r="3.6" fill="var(--agua)" stroke="var(--card)" strokeWidth="1.2" />
        <circle cx={punto[0]} cy={punto[1]} r="3.6" fill="none" stroke="var(--agua)" strokeWidth="1.4" className="animate-ping motion-reduce:animate-none" style={{ transformOrigin: `${punto[0]}px ${punto[1]}px`, transformBox: 'view-box' }} />
      </>}
    </svg>
  )
}

/**
 * Mis parcelas, con datos reales (lib/misParcelas.js): las casillas del piloto
 * (6 por cuenta) con cada parcela y su estado; las que sobran son espacio libre.
 * Al tocar una, la tarjeta CRECE hasta el detalle (layoutId de motion) y al
 * volver se encoge a su lugar. Eliminar manda a la papelera (con Deshacer y, si
 * tiene propuesta, a elección también ella); Eliminadas restaura o borra para siempre.
 */
// «Ver en el mapa»: el mapa abre YA sobre la parcela y con ella elegida (ver camaraEnParcela).
const ubicar = (p) => { camaraEnParcela(p); navegar(`/mapa/${encodeURIComponent(p.id)}`) }
const FILTROS = ['todas', 'listas', 'borradores', 'eliminadas']

export default function Parcelas({ movil, abierta, setAbierta, onNueva, onEditar }) {
  const mapaNaciendo = useMapaEnTransicion() // «Lugar libre» espera mientras nace un mapa (mapa/transicion.js)
  // Teléfono: «Lista | Mapa». «Dónde están» (el mapita) quedaba hasta abajo, después de todas las tarjetas
  // (pedido: en su propia pestaña). En la computadora va al lado de las tarjetas, como siempre.
  const [verTel, setVerTel] = useState('lista')
  const { datos, error, recargar } = useMisParcelas()
  const { esInvitado } = useAuth()
  const [filtro, setFiltro] = useState('todas')
  const [q, setQ] = useState('')
  const filtradas = useParcelasFiltradas(datos?.parcelas, filtro === 'eliminadas' ? 'todas' : filtro, filtro === 'eliminadas' ? '' : q)
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !document.querySelector('[data-confirmar]')) setAbierta(null) }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [setAbierta])

  // (Antes del regreso temprano de abajo: los hooks siempre en el mismo orden.)
  const eleccion = useEleccion()
  const { activa: eligiendo, ids: elegidas, alternar: alternarElegida, salir: dejarDeElegir } = eleccion
  // Quien llega pidiendo borrar (el aviso del tope al calcular, «Nueva parcela» sin lugar): el modo de elegir ya abierto.
  useEffect(() => {
    const abrir = () => { if (tomarPedidoDeElegir()) eleccion.entrar() }
    abrir()
    return suscribir('ELEGIR_PARCELAS', abrir)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (filtro === 'eliminadas') dejarDeElegir() }, [filtro]) // eslint-disable-line react-hooks/exhaustive-deps

  // Con parcelas, el esqueleto sigue hasta que el servidor dice cuáles van en la página (sin saltos al llegar).
  if (!datos || (filtradas.esperando && datos.parcelas.length > 0)) return error ? <div className="p-3 @xl:p-6"><Fallo error={error} reintentar={recargar} que="tus parcelas" /></div> : <EsqueletoParcelas conAviso={esInvitado} movil={movil} n={datos ? Math.min(POR_PAGINA, datos.parcelas.length) : POR_PAGINA} paginas={!datos || datos.parcelas.length > POR_PAGINA} />
  const { parcelas, limite, usados, restantes } = datos
  // El cupo lo cuenta el SERVIDOR (parcelas calculadas, no trazadas); sin su respuesta, las de la lista.
  const enUso = usados ?? parcelas.length
  // recargar: la lista al instante; parcelasCambiaron: las demás copias (Mi resumen) también se enteran.
  const alCambiar = () => { recargar({ silencioso: true }); parcelasCambiaron(); recargarConteos() }
  const listas = parcelas.filter((p) => p.conPropuesta)
  // Las pestañas y la búsqueda las resuelve el servidor (?con_propuesta, ?q): ver useParcelasFiltradas.
  const lista = filtradas.lista
  const sinFiltro = filtro === 'todas' && !q.trim()
  // Los lugares libres solo rellenan los huecos de la ÚLTIMA página (hasta 6); la cabecera ya dice «N / límite».
  const libres = sinFiltro && parcelas.length > 0 && filtradas.pagina >= filtradas.paginas ? Math.min(Math.max(0, restantes ?? limite - parcelas.length), Math.max(0, POR_PAGINA - lista.length)) : 0
  const vacio = sinFiltro && parcelas.length === 0
  const sel = parcelas.find((p) => String(p.id) === String(abierta))

  // Como en la app (confirmarBorradoPar.js): la parcela y su cálculo son dos filas pero una
  // sola cosa, así que la misma pregunta ofrece llevarse el par. El servidor lo hace en UNA
  // transacción (?con_proyecto=1) y dice cuántos cálculos se fueron. El invitado no tiene
  // papelera: el servidor borra del todo, con su cálculo.
  // ELEGIR varias para mandarlas juntas a la papelera (pedido: «una forma de borrar todas»).
  const aLaPapeleraVarias = async () => {
    const ps = parcelas.filter((p) => elegidas.has(p.id))
    if (!ps.length) return
    const conPar = ps.filter((p) => p.propuesta?.proyecto_id ?? p.proyecto?.id).length
    // Invitado: el servidor las borra del todo (no tiene papelera); la pregunta lo dice tal cual.
    const r = await confirmar(esInvitado ? {
      titulo: ps.length === parcelas.length ? '¿Borrar TODAS tus parcelas?' : `¿Borrar ${ps.length} ${ps.length === 1 ? 'parcela' : 'parcelas'}?`,
      descripcion: 'Sin cuenta no hay papelera: se borran del todo, con sus cálculos.', confirmar: 'Borrar', riesgo: 'maximo',
      cambios: ps.slice(0, 4).map((p) => ({ etiqueta: 'Parcela', antes: p.nombre })).concat(ps.length > 4 ? [{ etiqueta: 'Y', antes: `${ps.length - 4} más` }] : []),
    } : {
      titulo: ps.length === parcelas.length ? '¿Mandar TODAS tus parcelas a la papelera?' : `¿Mandar ${ps.length} ${ps.length === 1 ? 'parcela' : 'parcelas'} a la papelera?`,
      descripcion: `Salen de tu lista y dejan libre su lugar; desde Eliminadas se restauran o se borran para siempre.${conPar ? ` ${conPar === 1 ? 'Una tiene' : `${conPar} tienen`} cálculo: se queda en Mi resumen, salvo que lo mandes también.` : ''}`,
      confirmar: conPar ? 'Solo las parcelas' : 'A la papelera', riesgo: 'medio',
      ...(conPar ? { extra: { etiqueta: 'Las parcelas y sus cálculos', valor: 'con_proyecto' } } : {}),
      cambios: ps.slice(0, 4).map((p) => ({ etiqueta: 'Parcela', antes: p.nombre, despues: 'En la papelera' })).concat(ps.length > 4 ? [{ etiqueta: 'Y', antes: `${ps.length - 4} más` }] : []),
    })
    if (!r) return
    try {
      const res = await apiFetch('/api/gis/parcelas/eliminar-varios', { method: 'POST', body: JSON.stringify({ ids: ps.map((p) => p.id), con_proyecto: r === 'con_proyecto' }) })
      const hechas = res?.ok?.length ?? 0, fallidas = res?.fallidos ?? []
      if (ps.some((p) => String(p.id) === String(abierta))) setAbierta(null)
      dejarDeElegir(); alCambiar()
      avisarFallidos(fallidas, navegar)
      if (hechas && esInvitado) avisoOk(hechas === 1 ? 'Una parcela borrada.' : `${hechas} parcelas borradas.`)
      else if (hechas) avisoOk(frase(`${hechas === 1 ? 'Una parcela' : `${hechas} parcelas`}`, res?.proyectos, 'a la papelera', 'a la papelera'), { descripcion: 'Desde Eliminadas las recuperas o las borras del todo.', accion: { label: 'Ir a la papelera', onClick: () => setFiltro('eliminadas') } })
    } catch (err) { avisoError(err, 'No se pudieron mandar a la papelera.') }
  }

  const eliminar = async (p) => {
    const hayPar = Boolean(p.propuesta?.proyecto_id ?? p.proyecto?.id)
    if (esInvitado) {
      const ok = await confirmar({ titulo: `¿Borrar ${p.nombre}?`, descripcion: 'Sin cuenta no hay papelera: se borra del todo, con su cálculo. No se puede deshacer.', confirmar: 'Borrar', riesgo: 'maximo', cambios: [{ etiqueta: 'Se borra', antes: `${p.nombre} · ${ha(p.areaM2)}` }] })
      if (!ok) return
      try {
        await apiFetch(`/api/gis/parcelas/${p.id}`, { method: 'DELETE' })
        if (String(abierta) === String(p.id)) setAbierta(null)
        alCambiar(); avisoOk(`«${p.nombre}» borrada.`)
      } catch (err) { avisoError(err, 'No se pudo borrar la parcela.') }
      return
    }
    const r = await confirmar({
      titulo: `¿Mandar ${p.nombre} a la papelera?`,
      descripcion: `Sale de tu lista y deja libre su lugar; desde Eliminadas se restaura o se borra para siempre.${hayPar ? ' Su cálculo se queda en Mi resumen, salvo que lo mandes también.' : ''}${p.doc ? ' Sus documentos se quedan y se siguen descargando.' : ''}`,
      confirmar: hayPar ? 'Solo la parcela' : 'A la papelera', riesgo: 'medio',
      ...(hayPar ? { extra: { etiqueta: 'La parcela y su cálculo', valor: 'con_proyecto' } } : {}),
      cambios: [{ etiqueta: 'Parcela', antes: `${p.nombre} · ${ha(p.areaM2)}`, despues: 'En la papelera' }],
    })
    if (!r) return
    const conProyecto = r === 'con_proyecto'
    const par = conProyecto ? '?con_proyecto=1' : ''
    try {
      const res = await apiFetch(`/api/gis/parcelas/${p.id}${par}`, { method: 'DELETE' })
      if (String(abierta) === String(p.id)) setAbierta(null)
      alCambiar()
      avisoOk(frase(`«${p.nombre}»`, res?.proyectos, 'a la papelera'), { descripcion: 'Está en Eliminadas: ahí la recuperas o la borras del todo.', accion: { label: 'Deshacer', onClick: async () => {
        try {
          await apiFetch(`/api/gis/parcelas/${p.id}/restaurar${par}`, { method: 'POST' })
          alCambiar(); avisoOk(`«${p.nombre}» recuperada.`)
        } catch (err) { avisoError(err, 'No se pudo deshacer.') }
      } } })
    } catch (err) { avisoError(err, 'No se pudo eliminar la parcela.') }
  }

  return (
    <div className="relative min-h-full">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 @3xl:px-6">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-sm">
          {/* El cupo del piloto (quota-ring de devl): se pone ámbar al llenarse; señalarlo lo desglosa */}
          <QuotaRing label="Lugares para parcelas" used={enUso} limit={limite} unit=" parcelas" locale="es-MX" warnAt={5 / 6} criticalAt={1}
            breakdown={[{ label: 'Con propuesta', value: listas.length }, { label: 'Sin propuesta', value: parcelas.length - listas.length }]} /></p>
        {/* El buscador (InputGroup de coss): en pantalla angosta toma su propio renglón, abajo, a lo ancho. */}
        <InputGroup className="order-last basis-full rounded-full @3xl:order-none @3xl:max-w-80 @3xl:flex-1 @3xl:basis-auto">
          <InputGroupAddon>{filtradas.cargando ? <Gotita className="text-primary" label="Buscando" /> : <SearchIcon />}</InputGroupAddon>
          <InputGroupInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre, municipio o cultivo" aria-label="Buscar parcelas por nombre, municipio o cultivo" />
          {q && <InputGroupAddon align="inline-end"><Button size="icon-xs" variant="ghost" aria-label="Borrar la búsqueda" onClick={() => setQ('')}><XIcon /></Button></InputGroupAddon>}
        </InputGroup>
        <div className="-mx-1 overflow-x-auto px-1 [scrollbar-width:none]">
          <LiquidSegments size="sm" aria-label="Filtrar parcelas" value={filtro} onValueChange={setFiltro} className="touch-pan-x"
            options={[{ value: 'todas', label: 'Todas', count: parcelas.length || undefined }, { value: 'listas', label: 'Con propuesta' }, { value: 'borradores', label: 'Sin propuesta' }, ...(esInvitado ? [] : [{ value: 'eliminadas', label: 'Eliminadas' }])]} />
        </div>
        {!esInvitado && !SOLO_LECTURA && filtro !== 'eliminadas' && parcelas.length > 0 && (
          <BotonElegir e={eleccion} />
        )}
      </div>

      <BarraEleccion e={eleccion} todos={lista.map((p) => p.id)}>
        <DropletButton size="sm" tone="destructive" disabled={!elegidas.size} onClick={aLaPapeleraVarias}><Trash2Icon /> A la papelera</DropletButton>
      </BarraEleccion>

      {/* Con el dedo se desliza de lado para pasar al filtro vecino */}
      <SeccionesDeslizables valor={filtro} valores={FILTROS.filter((f) => f !== 'eliminadas' || !esInvitado)} onCambiar={setFiltro}>
      {filtro === 'eliminadas' ? <Eliminadas alCambiar={alCambiar} irAMisParcelas={() => setFiltro('todas')} /> : (
        <div className="p-3 @xl:p-4 @3xl:p-6">
        {parcelas.length > 0 && <AvisoCuenta className="mb-3" />}
        {filtradas.error && <p className="mb-3 rounded-xl bg-destructive/10 px-3 py-2 text-destructive-foreground text-sm">No se pudo filtrar en el servidor: se muestran todas. {filtradas.error?.data?.error ?? ''}</p>}
        {/* Dos columnas: tus parcelas (lo importante) a la izquierda; lo que sigue y dónde están, al lado. */}
        <div className={cn('grid grid-cols-[minmax(0,1fr)] gap-4', filtro === 'todas' && !q.trim() && parcelas.length > 0 && '@5xl:grid-cols-[minmax(0,1.8fr)_minmax(300px,1fr)]')}>
        {movil && filtro === 'todas' && !q.trim() && parcelas.length > 0 && (
          <LiquidSegments size="sm" aria-label="Ver tus parcelas en lista o en el mapa" value={verTel} onValueChange={setVerTel} className="order-first touch-pan-x justify-self-start"
            options={[{ value: 'lista', label: <><SproutIcon className="size-3.5" />Lista</> }, { value: 'mapa', label: <><MapPinIcon className="size-3.5" />Dónde están</> }]} />
        )}
        {vacio ? (
          <div className="mx-auto w-full max-w-sm py-2 @xl:my-8"><InvitaParcela abrirNueva={onNueva} grande deshabilitada={SOLO_LECTURA || mapaNaciendo} /></div>
        ) : <div className={cn('grid content-start gap-3', movil && verTel === 'mapa' && sinFiltro && 'hidden')}>
        <motion.ul layout className={cn('grid grid-cols-1 content-start gap-3 transition-opacity @xl:grid-cols-2', filtradas.cargando && 'opacity-60')}>
          <AnimatePresence initial={false} mode="popLayout">
            {lista.map((p, i) => (
              <motion.li key={p.id} layout initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 380, damping: 32, delay: i * 0.03 }} className="relative h-full">
                {/* Como la maqueta: una tarjeta chica y horizontal, el croquis a la izquierda y lo que
                    importa a la derecha (dónde y en qué va, el nombre, la cifra y su camino). El
                    mismo layoutId que el detalle: crece desde aquí y regresa aquí. */}
                <motion.button layoutId={`parcela-${p.id}`} type="button" onClick={() => (eligiendo ? alternarElegida(p.id) : setAbierta(p.id))} style={{ borderRadius: 18 }}
                  // Teléfono: al tocarla se hunde un poco (acuse inmediato) mientras sube su detalle desde abajo.
                  whileTap={movil && !eligiendo ? { scale: 0.97 } : undefined} transition={{ type: 'spring', stiffness: 520, damping: 34 }}
                  aria-pressed={eligiendo ? elegidas.has(p.id) : undefined}
                  className={cn('group/pc relative flex h-full w-full items-stretch gap-3.5 border bg-card p-3 pe-11 text-left outline-none transition-[box-shadow,border-color] focus-visible:ring-2 focus-visible:ring-ring active:bg-accent/30 [@media(hover:hover)]:hover:border-primary/30 [@media(hover:hover)]:hover:shadow-lg/5', p.pendiente && 'border-warning/45', eligiendo && elegidas.has(p.id) && 'border-primary ring-2 ring-primary')}>
                  {eligiendo && <MarcaEleccion elegida={elegidas.has(p.id)} className="absolute top-2 left-2 z-10" />}
                  <motion.span layoutId={`croquis-${p.id}`} className="grid w-[92px] shrink-0 place-items-center self-stretch rounded-xl bg-[color-mix(in_srgb,var(--success)_9%,var(--background))] p-2 surcos">
                    <span className="block aspect-square w-full"><Croquis p={p} /></span>
                  </motion.span>
                  <span className="grid min-w-0 flex-1 content-between gap-2 py-0.5">
                    <span className="grid gap-0.5">
                      <span className="flex min-w-0 items-center gap-1.5">
                        {/* Si su documento se está preparando, la tarjeta lo dice (antes solo se veía al abrirla). */}
                        {(() => {
                          const doc = p.reportes?.find((r) => r.estado === 'generando')
                          if (!doc) return (<>
                            <span className={cn('size-1.5 shrink-0 rounded-full', p.tono === 'success' ? 'bg-success' : p.tono === 'info' ? 'bg-info' : 'bg-warning')} />
                            <span className="truncate text-muted-foreground text-xs">{p.municipio ?? 'Sin municipio'} · <span className={cn(p.pendiente && 'font-medium text-warning-foreground')}>{p.estado}</span></span>
                          </>)
                          const texto = doc.sin_worker ? 'su PDF puede tardar' : doc.progreso ? 'preparando su PDF' : 'su PDF en fila'
                          return (<>
                            <span className={cn('size-1.5 shrink-0 rounded-full bg-info', !doc.sin_worker && 'animate-pulse motion-reduce:animate-none')} />
                            <span className="truncate text-muted-foreground text-xs">{p.municipio ?? 'Sin municipio'} · <span className="font-medium text-info-foreground">{texto}</span></span>
                          </>)
                        })()}
                      </span>
                      <b className="truncate font-semibold text-base leading-snug">{p.nombre}</b>
                      <span className="truncate text-muted-foreground text-xs">{[p.cultivo, ha(p.areaM2)].filter(Boolean).join(' · ')}</span>
                    </span>
                    {p.cifras?.costo != null ? (
                      <span className="flex items-baseline gap-2">
                        <b className="font-medium text-foreground/80 text-lg tracking-tight tabular-nums">${num(Math.round(p.cifras.costo), 0)}</b>
                        <span className="whitespace-nowrap text-muted-foreground text-xs tabular-nums">{num(p.cifras.kwp)} kWp</span>
                      </span>
                    ) : <span className={cn('w-fit rounded-md px-1.5 py-0.5 font-medium text-xs', TONO[p.tono] ?? TONO.warning)}>{p.detalle}</span>}
                    <PasosMini etapa={p.etapa ?? 0} conTexto={false} calmo pide={Boolean(p.pendiente)} />
                  </span>
                </motion.button>
                {!eligiendo && <Menu>
                  <MenuTrigger render={<Button size="icon-sm" variant="ghost" className="absolute top-2 right-2" aria-label={`Acciones de ${p.nombre}`} />}><EllipsisIcon /></MenuTrigger>
                  <MenuPopup align="end" className="w-52">
                    <MenuItem onClick={() => setAbierta(p.id)}><SproutIcon />Ver más información</MenuItem>
                    <MenuItem onClick={() => ubicar(p)}><MapIcon />Ver en el mapa</MenuItem>
                    {/* «Mover el pozo y la bomba» (MecateCard de la app anterior): con varias zonas, primero cuál. */}
                    {onEditar && !SOLO_LECTURA && ((p.zonas ?? []).length > 1 ? (<>
                      <MenuSeparator />
                      <p className="px-2 py-1 text-muted-foreground text-xs">¿Cuál bomba deseas mover?</p>
                      {p.zonas.map((z) => <MenuItem key={z.numero} onClick={() => onEditar(p, 4, z.numero)}><MapPinIcon />Zona {z.numero}</MenuItem>)}
                    </>) : <MenuItem onClick={() => onEditar(p, 4)}><MapPinIcon />Mover el pozo y la bomba</MenuItem>)}
                    <MenuSeparator />
                    <MenuItem variant="destructive" onClick={() => eliminar(p)}><Trash2Icon />{esInvitado ? 'Borrar' : 'A la papelera'}</MenuItem>
                  </MenuPopup>
                </Menu>}
              </motion.li>
            ))}
            {/* Los lugares libres del piloto: lo que queda para trazar */}
            {Array.from({ length: libres }, (_, k) => <LugarLibre key={`libre-${k}`} onNueva={onNueva} mapaNaciendo={mapaNaciendo} />)}
          </AnimatePresence>
          {lista.length === 0 && libres === 0 && !filtradas.cargando && <li className="py-10 text-center text-muted-foreground text-sm @xl:col-span-2">{q.trim() ? `Ninguna parcela se llama o está en «${q.trim()}».` : 'Ninguna parcela en este filtro.'}</li>}
        </motion.ul>
        <Paginador e={filtradas} />
        </div>}
        {filtro === 'todas' && !q.trim() && parcelas.length > 0 && <Panorama parcelas={parcelas} abrir={setAbierta} partes={!movil ? 'ambas' : verTel === 'mapa' ? 'mapa' : 'sigue'} />}
        </div>
        </div>
      )}
      </SeccionesDeslizables>

      <AnimatePresence>
        {sel && <Detalle key={sel.id} p={sel} movil={movil} onCerrar={() => setAbierta(null)} onEliminar={() => eliminar(sel)} alCambiar={alCambiar} onEditar={onEditar} />}
      </AnimatePresence>
    </div>
  )
}

/** Anterior, «Página 2 de 3», Siguiente. Solo aparece con más de una página (6 tarjetas por página, del servidor). */
function Paginador({ e }) {
  if (e.paginas <= 1) return null
  return (
    <nav aria-label="Páginas de tus parcelas" className="flex items-center justify-center gap-3 pt-1">
      <Button size="sm" variant="outline" disabled={e.pagina <= 1} onClick={() => e.setPagina(e.pagina - 1)}><ChevronLeftIcon />Anterior</Button>
      <span className="text-muted-foreground text-sm tabular-nums" aria-live="polite">Página {e.pagina} de {e.paginas}</span>
      <Button size="sm" variant="outline" disabled={e.pagina >= e.paginas} onClick={() => e.setPagina(e.pagina + 1)}>Siguiente<ChevronRightIcon /></Button>
    </nav>
  )
}

// Un lugar libre del piloto; mientras nace el mapa dice por qué no se puede tocar (lib/motivo.jsx).
function LugarLibre({ onNueva, mapaNaciendo }) {
  const m = useMotivo(mapaNaciendo ? 'Preparando el mapa…' : null, 'h-full')
  return (
    <motion.li layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <span {...m.envoltura}>
        <button type="button" onClick={onNueva} {...m.boton} disabled={SOLO_LECTURA || mapaNaciendo} aria-busy={mapaNaciendo || undefined}
          className="flex h-full min-h-[130px] w-full items-stretch gap-3.5 rounded-[18px] border border-dashed p-3 text-left text-muted-foreground transition-colors enabled:hover:border-solid enabled:hover:bg-accent/40 enabled:hover:text-foreground">
          <span className="grid w-[92px] shrink-0 place-items-center rounded-xl border border-dashed"><PlusIcon className="size-6" /></span>
          <span className="grid content-center gap-0.5"><b className="font-medium text-[15px]">Lugar libre</b><small className="text-xs">{SOLO_LECTURA ? 'Queda un lugar para otra parcela' : 'Traza otra parcela en el mapa'}</small></span>
        </button>
      </span>
      {m.aviso}
    </motion.li>
  )
}

/**
 * Debajo de las tarjetas, lo que las une (para que la pantalla no quede vacía y diga algo útil):
 * lo que sigue en cada parcela (de la más atrasada a la más avanzada) y dónde está cada una.
 */
function Panorama({ parcelas, abrir, partes = 'ambas' }) {
  const pendientes = parcelas.filter((p) => (p.etapa ?? 0) < 4).sort((a, b) => (a.etapa ?? 0) - (b.etapa ?? 0))
  return (
    <>
      {/* Como antes (pedido): el mapita al lado de las tarjetas y «Lo que sigue» abajo a todo lo
          ancho, pero COMPACTO para que todo quepa sin desplazar. El mapita no estira los renglones de
          tarjetas (h-0 + min-h-full: toma la altura de la fila sin aportarle). */}
      {partes !== 'sigue' && <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.12, type: 'spring', stiffness: 260, damping: 30 }} className="grid @5xl:h-0 @5xl:min-h-full">
        <DondeEstan parcelas={parcelas} abrir={abrir} />
      </motion.div>}
      {partes !== 'mapa' && <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2, type: 'spring', stiffness: 260, damping: 30 }}
        // En el teléfono (una columna) va ARRIBA de las tarjetas: abajo había que bajar hasta el final para
        // verlo (reportado). Ahí sus parcelas van en una sola fila que se desliza de lado.
        className="order-first col-span-full flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[18px] border bg-card px-4 py-2.5 @max-5xl:px-3 @5xl:order-none">
        <header className="flex shrink-0 items-baseline gap-2"><h2 className="font-semibold text-[15px]">Lo que sigue</h2>
          <span className="text-muted-foreground text-xs">{pendientes.length ? `${pendientes.length} de ${parcelas.length}` : 'todo listo'}</span></header>
        {pendientes.length ? (
          <ul className="-mx-3 flex min-w-0 flex-1 gap-1.5 px-3 @max-5xl:basis-full @max-5xl:overflow-x-auto @max-5xl:[scrollbar-width:none] @5xl:mx-0 @5xl:flex-wrap @5xl:px-0">
            {pendientes.map((p) => (
              <li key={p.id} className="min-w-0 @max-5xl:max-w-[80%] @max-5xl:shrink-0">
                <button type="button" onClick={() => abrir(p.id)} title={p.pendiente ?? p.detalle}
                  className="flex max-w-full items-center gap-2 rounded-full border bg-background py-1 ps-2.5 pe-2 text-left text-sm transition-colors hover:bg-accent">
                  <span className={cn('size-2 shrink-0 rounded-full', p.tono === 'info' ? 'bg-info' : p.tono === 'success' ? 'bg-success' : 'bg-warning')} />
                  <b className="truncate font-medium">{p.nombre}</b>
                  <small className="truncate text-muted-foreground text-xs @max-3xl:hidden">{p.pendiente ?? p.detalle}</small>
                  <ArrowRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="text-muted-foreground text-sm">Cada parcela tiene su propuesta y su documento.</p>}
      </motion.section>}
    </>
  )
}

/**
 * Dónde están, sin abrir el mapa: el contorno de Yucatán y una chincheta por parcela (su color, el
 * de su estado). Pasar o tocar una dice su nombre; tocarla abre su detalle.
 */
function DondeEstan({ parcelas, abrir }) {
  const [sobre, setSobre] = useState(null)
  // Proyección simple (lo que mide el estado no pide más): x = lng·cos(lat medio), y = −lat.
  const [x0, y0, x1, y1] = [-90.45, 19.5, -87.5, 21.65]
  const k = Math.cos((20.6 * Math.PI) / 180)
  const W = 100, H = (W * (y1 - y0)) / ((x1 - x0) * k)
  const X = (lng) => ((lng - x0) / (x1 - x0)) * W, Y = (lat) => ((y1 - lat) / (y1 - y0)) * H
  const contorno = useMemo(() => frontera.geometry.coordinates.flatMap((pol) => pol.map((anillo) => `${anillo.map(([lo, la], n) => `${n ? 'L' : 'M'}${X(lo).toFixed(2)} ${Y(la).toFixed(2)}`).join(' ')}Z`)).join(' '), []) // eslint-disable-line react-hooks/exhaustive-deps
  const puntos = parcelas.map((p) => {
    const c = Array.isArray(p.centroide) ? p.centroide : (() => { const v = (p.vertices ?? []).map((q) => (Array.isArray(q) ? q : [q.lng, q.lat])); return v.length ? [v.reduce((a, q) => a + q[0], 0) / v.length, v.reduce((a, q) => a + q[1], 0) / v.length] : null })()
    return c && { p, x: X(c[0]), y: Y(c[1]) }
  }).filter(Boolean)
  const elegido = puntos.find((q) => q.p.id === sobre)
  return (
    <div className="relative flex h-full flex-col gap-2 rounded-[18px] border bg-card p-4">
      <header className="flex items-baseline justify-between gap-2"><h2 className="font-semibold text-[15px]">Dónde están</h2>
        <button type="button" onClick={() => navegar('/mapa')} className="flex items-center gap-1 text-primary text-xs hover:underline">Abrir el mapa <ArrowRightIcon className="size-3" /></button></header>
      <svg viewBox={`-3 -3 ${W + 6} ${H + 6}`} className="min-h-0 w-full flex-1" preserveAspectRatio="xMidYMid meet" role="img" aria-label={`Yucatán con tus ${puntos.length} parcelas`}>
        <path d={contorno} fill="color-mix(in srgb, var(--success) 8%, var(--background))" stroke="color-mix(in srgb, var(--foreground) 35%, transparent)" strokeWidth="0.35" strokeLinejoin="round" />
        {puntos.map(({ p, x, y }, n) => {
          const color = p.tono === 'success' ? 'var(--success)' : p.tono === 'info' ? 'var(--info)' : 'var(--warning)'
          return (
            <motion.g key={p.id} initial={{ opacity: 0, y: -3 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 + n * 0.06, type: 'spring', stiffness: 420, damping: 22 }}
              role="button" tabIndex={0} aria-label={`${p.nombre}, ${p.municipio ?? ''}`} className="cursor-pointer outline-none"
              onMouseEnter={() => setSobre(p.id)} onMouseLeave={() => setSobre(null)} onFocus={() => setSobre(p.id)} onBlur={() => setSobre(null)}
              onClick={() => abrir(p.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(p.id) } }}>
              <circle cx={x} cy={y} r={sobre === p.id ? 2.6 : 1.8} fill={color} opacity="0.22" className="transition-[r]" />
              <circle cx={x} cy={y} r="0.95" fill={color} stroke="var(--card)" strokeWidth="0.4" />
            </motion.g>
          )
        })}
      </svg>
      {/* El nombre de la que se señala, en una pastilla sobre el mapita */}
      <AnimatePresence>
        {elegido && (
          <motion.span initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
            className="pointer-events-none absolute rounded-full border bg-popover px-2 py-0.5 font-medium text-xs shadow-sm"
            style={{ left: `calc(16px + (100% - 32px) * ${(elegido.x + 3) / (W + 6)})`, top: `calc(44px + (100% - 60px) * ${(elegido.y + 3) / (H + 6)} - 28px)`, translate: '-50% 0' }}>
            {elegido.p.nombre}
          </motion.span>
        )}
      </AnimatePresence>
      <p className="text-muted-foreground text-xs">{[...new Set(parcelas.map((p) => p.municipio).filter(Boolean))].join(', ')}</p>
    </div>
  )
}

/** El aviso de lo que DE VERDAD pasó (fraseDeResultado de la app): «x» a la papelera / «x» y su cálculo recuperados. */
const frase = (que, pares, verbo, verboPar = verbo) => (pares ? `${que} y ${pares === 1 ? 'su cálculo' : `sus ${pares} cálculos`} ${verboPar}.` : `${que} ${verbo}.`)

/* ── Eliminadas (manual 7.5): restaurar o borrar para siempre ── */
function Eliminadas({ alCambiar, irAMisParcelas }) {
  const [lista, setLista] = useState(null)
  const [ocupado, setOcupado] = useState(null)
  const traer = () => apiFetch('/api/gis/parcelas?eliminados=1').then((d) => setLista(d.parcelas ?? []), (err) => { setLista([]); avisoError(err, 'No se pudo abrir Eliminadas.') })
  useEffect(() => { traer() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Restaurar y borrar para siempre preguntan por el par, como en la app: la lista de
  // eliminadas no dice si su cálculo también cayó, y pedirlo de más es inocuo (el servidor
  // solo levanta o borra lo que de verdad hay). Borrar solo la parcela con su cálculo vivo
  // lo para el servidor (409, nombrando el cálculo); con el par se va en un paso.
  const accion = async (p, que) => {
    const r = await confirmar(que === 'restaurar'
      ? { titulo: `¿Restaurar ${p.nombre}?`, descripcion: 'Vuelve a Mis parcelas tal como estaba (si te queda lugar). Si su cálculo también está en la papelera, puede volver con ella.', confirmar: 'Solo la parcela', riesgo: 'bajo',
          extra: { etiqueta: 'La parcela y su cálculo', valor: 'par' }, cambios: [{ etiqueta: 'Parcela', antes: 'En la papelera', despues: 'En Mis parcelas' }] }
      : { titulo: `¿Borrar para siempre ${p.nombre}?`, descripcion: 'No se puede deshacer: su trazo, sus cultivos y su pozo desaparecen. Si tiene un cálculo guardado, solo se puede borrar junto con él. Sus documentos se quedan.', confirmar: 'Solo la parcela', riesgo: 'maximo',
          extra: { etiqueta: 'La parcela y su cálculo', valor: 'par' }, cambios: [{ etiqueta: 'Se borra', antes: p.nombre }] })
    if (!r) return
    const par = r === 'par' ? '?con_proyecto=1' : ''
    setOcupado(`${que}-${p.id}`)
    try {
      const res = await apiFetch(que === 'restaurar' ? `/api/gis/parcelas/${p.id}/restaurar${par}` : `/api/gis/parcelas/${p.id}/permanente${par}`, { method: que === 'restaurar' ? 'POST' : 'DELETE' })
      avisoOk(frase(`«${p.nombre}»`, res?.proyectos, que === 'restaurar' ? 'recuperada' : 'borrada del todo', que === 'restaurar' ? 'recuperados' : 'borrados del todo'))
      traer(); alCambiar()
    } catch (err) {
      const bloqueo = err?.data?.bloqueado_por
      avisoError(err, que === 'restaurar' ? 'No se pudo restaurar.' : 'No se pudo borrar.', bloqueo ? { accion: { label: 'Ver el cálculo', onClick: () => navegar('/resumen') } } : undefined)
    } finally { setOcupado(null) }
  }
  // TODAS de una vez (pedido): restaurar todas o vaciar la papelera. Con su cálculo, como el par de
  // una sola: lo que no se pueda (sin lugar, cálculo vivo) lo dice el servidor y el aviso lo cuenta.
  const todas = async (que) => {
    const r = await confirmar(que === 'restaurar'
      ? { titulo: `¿Restaurar las ${lista.length}?`, descripcion: 'Vuelven a Mis parcelas con su cálculo, si te queda lugar para todas.', confirmar: 'Restaurar todas', riesgo: 'bajo', cambios: [{ etiqueta: 'Parcelas', antes: 'En la papelera', despues: 'En Mis parcelas' }] }
      : { titulo: '¿Vaciar la papelera?', descripcion: `Se borran para siempre las ${lista.length} con su cálculo. No se puede deshacer; sus documentos se quedan.`, confirmar: 'Vaciar la papelera', riesgo: 'maximo', cambios: [{ etiqueta: 'Se borran', antes: `${lista.length} ${lista.length === 1 ? 'parcela' : 'parcelas'}` }] })
    if (!r) return
    setOcupado(`todas-${que}`)
    try {
      const res = await apiFetch(que === 'restaurar' ? '/api/gis/parcelas/restaurar-varios' : '/api/gis/parcelas/eliminar-varios/permanente', { method: 'POST', body: JSON.stringify({ ids: lista.map((p) => p.id), con_proyecto: true }) })
      const hechas = res?.ok?.length ?? 0, fallidas = res?.fallidos ?? []
      avisarFallidos(fallidas, navegar)
      if (hechas) {
        if (que === 'restaurar') avisoOk(frase(`${hechas === 1 ? 'Una parcela' : `${hechas} parcelas`}`, res?.proyectos, hechas === 1 ? 'recuperada' : 'recuperadas', 'recuperados'), { accion: { label: 'Ver Mis parcelas', onClick: irAMisParcelas } })
        else avisoInfo(frase(`${hechas === 1 ? 'Una parcela' : `${hechas} parcelas`}`, res?.proyectos, hechas === 1 ? 'borrada del todo' : 'borradas del todo', 'borrados del todo'), { descripcion: 'La papelera quedó vacía.' })
      }
      traer(); alCambiar()
    } catch (err) { avisoError(err, que === 'restaurar' ? 'No se pudieron restaurar.' : 'No se pudo vaciar la papelera.') } finally { setOcupado(null) }
  }
  if (lista == null) return <EsqueletoPapelera />
  if (!lista.length) return <p className="p-10 text-center text-muted-foreground text-sm">La papelera está vacía.</p>
  return (
    <>
    <div className="flex flex-wrap items-center gap-2 px-3 pt-3 @xl:px-4 @3xl:px-6">
      <span className="text-muted-foreground text-sm">{lista.length} en la papelera</span>
      <span className="ms-auto flex gap-1.5">
        <Button size="sm" variant="outline" loading={ocupado === 'todas-restaurar'} onClick={() => todas('restaurar')}><Undo2Icon /> Restaurar todas</Button>
        <Button size="sm" variant="destructive-outline" loading={ocupado === 'todas-purgar'} onClick={() => todas('purgar')}><Trash2Icon /> Vaciar la papelera</Button>
      </span>
    </div>
    <ul className="grid gap-3 p-3 @xl:grid-cols-2 @xl:p-4 @3xl:p-6 @4xl:grid-cols-3">
      {lista.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-3">
          <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-muted/60 p-1 opacity-70"><Croquis p={p} /></span>
          <span className="grid min-w-0 flex-1"><b className="truncate font-medium text-sm">{p.nombre}</b><small className="truncate text-muted-foreground text-xs">{p.municipio ?? 'Sin municipio'}</small></span>
          <span className="flex w-full gap-1.5 [&>*]:flex-1">
            <Button size="sm" variant="outline" loading={ocupado === `restaurar-${p.id}`} onClick={() => accion(p, 'restaurar')}><Undo2Icon /> Restaurar</Button>
            <Button size="sm" variant="destructive-outline" loading={ocupado === `purgar-${p.id}`} onClick={() => accion(p, 'purgar')}><Trash2Icon /> Para siempre</Button>
          </span>
        </li>
      ))}
    </ul>
    </>
  )
}

/**
 * El detalle se abre ENCIMA del contenido. En escritorio va por portal a la capa
 * de la hoja (App.jsx, #capa-hoja): así cubre el área visible bajo el encabezado.
 */
function Detalle({ p, onCerrar, movil, onEliminar, alCambiar, onEditar }) {
  const capa = document.getElementById('capa-hoja')
  // Se cierra arrastrando hacia abajo SOLO desde la barrita de arriba. Con `drag="y"` en todo el
  // artículo, motion le ponía `touch-action: pan-x` y en el teléfono ya no había scroll vertical.
  const arrastre = useDragControls()
  // Teléfono: el cuerpo del detalle (croquis, cálculo, materiales…) se arma DESPUÉS de que la hoja empieza
  // a subir, como transición de React (interrumpible): antes se armaba en el mismo toque y el teléfono se
  // trababa ~0.8 s (tareas largas de 515 y 295 ms medidas) antes de que se moviera nada: «se siente lento».
  const [armado, setArmado] = useState(!movil)
  const [visto, setVisto] = useState(!movil) // el cuerpo ya se pintó: el esqueleto se va en el mismo cuadro en que él entra
  useEffect(() => { if (!armado) startTransition(() => setArmado(true)) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Al cerrarse, el Dock vuelve (si se escondió al bajar por el detalle: App.jsx, useDockQueSeAparta).
  useEffect(() => () => dispatchEvent(new Event('simdes:ver-dock')), [])
  // Su documento en preparación se LEE al abrir el detalle (no lo que quedó en la lista de antes) y, mientras
  // siga preparándose, cada 30 s: si el servicio que lo arma no avisa por el hub (apagado o reiniciándose),
  // el estado se quedaba congelado en «En fila» (reportado: «al abrir la parcela no muestra el estado actual»).
  const preparando = p.reportes?.some((r) => r.estado === 'generando')
  useEffect(() => {
    if (!preparando) return undefined
    recargarMisParcelas({ silencioso: true })
    const t = setInterval(() => recargarMisParcelas({ silencioso: true }), 30_000)
    return () => clearInterval(t)
  }, [preparando])
  // En el teléfono sube desde abajo y baja al cerrarse (solo transform: lo mueve el compositor, sin medir
  // nada). La tarjeta que crece hasta la pantalla (layoutId) se queda para la computadora: en el teléfono
  // re-medía todo el contenido en cada cuadro y al cerrar se encogía de regreso de forma rara (reportado).
  const subir = { type: 'tween', duration: 0.34, ease: [0.32, 0.72, 0, 1] }
  const contenido = (
    <motion.div className={cn('pointer-events-auto inset-0 z-30', capa ? 'absolute' : 'fixed')} initial={{ opacity: 1 }} exit={{ opacity: 1 }}>
      <motion.div className="absolute inset-0 bg-black/20" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onCerrar} />
      {/* `layoutDependency`: la animación compartida (tarjeta → hoja) se mide al abrir y al cerrar, no en cada
            render. Antes cada dato que llegaba (el cálculo, la lista que se recarga) la volvía a disparar
            y el croquis y la cabecera daban un salto: «no aparece debidamente». */}
      <motion.article layoutId={movil ? undefined : `parcela-${p.id}`} layoutDependency={p.id} style={{ borderRadius: movil ? 0 : 20 }}
        {...(movil ? { initial: { y: innerHeight }, animate: { y: 0, transition: subir }, exit: { y: innerHeight, transition: { ...subir, duration: 0.26 } } } : {})}
        drag={movil ? 'y' : false} dragListener={false} dragControls={arrastre} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 1 }}
        onDragEnd={(_, i) => { if (i.offset.y > 110 || i.velocity.y > 500) onCerrar() }}
        // En el teléfono SIN recorte: en iOS, `overflow: hidden` + esquinas sobre un elemento que se
        // transforma (layoutId, arrastre) crea una capa de máscara que dejaba el desplazable sin
        // repintar al volver a subir (reportado: «regreso y se queda en blanco»). Ocupa toda la
        // pantalla y sin esquinas, así que no hay nada que recortar.
        className={cn('absolute inset-0 bg-background', !movil && 'inset-3 overflow-hidden')} transition={{ type: 'spring', stiffness: 300, damping: 32 }}>
        {movil && (
          // La manija para bajarla: una franja PROPIA de 28 px, con fondo, arriba de todo. Antes flotaba encima
          // de la barra del detalle (atrás, mapa, ayuda, documento, papelera) y al querer bajarla se tocaban esos
          // botones (reportado). El desplazable empieza debajo de ella (top-7): nada queda bajo la manija.
          <span aria-hidden="true" onPointerDown={(e) => arrastre.start(e)} className="absolute inset-x-0 top-0 z-10 flex h-7 touch-none justify-center bg-background pt-2.5">
            <span className="h-1 w-10 rounded-full bg-foreground/25" />
          </span>
        )}
        {/* El scroll va en un hijo SIN transformación: el artículo lleva la de la animación y la del
            arrastre, y en WebKit (iPhone) un elemento transformado que además desplaza movía su barra
            pero no repintaba el contenido (reportado: «hace scroll pero no se mueve el contenido»). */}
        {/* `layoutScroll`: adentro hay piezas con animación compartida (el croquis viene de su tarjeta). Sin él, motion
            no descuenta el desplazamiento al medirlas y, si el contenido cambia de alto mientras bajas (llega el
            cálculo), las recolocaba fuera de su sitio: la parte de arriba se quedaba en blanco al volver a subir. */}
        <motion.div layoutScroll data-scroll-detalle="" className={cn('@container absolute inset-0 touch-pan-y overflow-y-auto overflow-x-hidden overscroll-contain', movil && 'top-7 pb-28')}>
          {/* Mientras se arma: el mismo esqueleto que el detalle (la barra de botones, el croquis, los segmentos),
              y el detalle entra fundiéndose cuando YA está pintado (ver EntraDetalle). Antes el contenido aparecía
              de golpe, sin animación (reportado). */}
          {armado && <EntraDetalle movil={movil} onVisto={() => setVisto(true)}><CuerpoDetalle p={p} Croquis={Croquis} onCerrar={onCerrar} irMapa={() => ubicar(p)} onEliminar={onEliminar} alCambiar={alCambiar} onEditar={onEditar} /></EntraDetalle>}
          <AnimatePresence>{movil && !visto && <EsqueletoDetalle key="esqueleto" />}</AnimatePresence>
        </motion.div>
      </motion.article>
    </motion.div>
  )
  return capa ? createPortal(contenido, capa) : contenido
}

/**
 * El cuerpo del detalle entra fundiéndose, pero SOLO después de su primer cuadro pintado: armarlo (el croquis,
 * el cálculo, los materiales) cuesta un cuadro largo de ~400 ms en un teléfono, y si el fundido empezaba al
 * montarse, el reloj de la animación corría durante esa traba y ya llegaba terminado (no se veía). Con dos
 * rAF el primer cuadro pesado pasa invisible y el fundido se ve completo. En la computadora no hay fundido:
 * ahí entra con la tarjeta que crece (layoutId).
 */
function EntraDetalle({ movil, onVisto, children }) {
  const [ver, setVer] = useState(!movil)
  useEffect(() => {
    if (ver) return undefined
    let b = 0
    const a = requestAnimationFrame(() => { b = requestAnimationFrame(() => { setVer(true); onVisto?.() }) })
    return () => { cancelAnimationFrame(a); cancelAnimationFrame(b) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <motion.div initial={false} animate={ver ? { opacity: 1, y: 0 } : { opacity: 0, y: 10 }} transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}>
      {children}
    </motion.div>
  )
}

/** El esqueleto del detalle en el teléfono: la misma forma que su cabecera; se funde al entrar el cuerpo. */
function EsqueletoDetalle() {
  return (
    <motion.div aria-busy="true" data-esqueleto-detalle="" exit={{ opacity: 0, transition: { duration: 0.2 } }} className="pointer-events-none absolute inset-x-0 top-0 grid gap-4 bg-background px-4 pt-2">
      <div className="flex items-center gap-2"><span className="size-10 rounded-full bg-muted" /><span className="ms-auto size-10 rounded-full bg-muted" /><span className="size-10 rounded-full bg-muted" /><span className="h-10 w-16 rounded-full bg-primary/25" /><span className="size-10 rounded-full bg-muted" /></div>
      <div className="mx-auto h-52 w-3/5 rounded-xl bg-muted/70" />
      <div className="h-10 w-36 rounded-full bg-muted" />
      <div className="flex gap-2"><span className="h-10 w-24 rounded-full bg-muted" /><span className="h-10 w-20 rounded-full bg-muted/60" /><span className="h-10 w-20 rounded-full bg-muted/60" /></div>
    </motion.div>
  )
}
