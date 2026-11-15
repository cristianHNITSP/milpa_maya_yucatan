import { useState } from 'react'
import { Popover } from '@base-ui/react/popover'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowRightIcon, BellIcon, BellOffIcon, CloudDownloadIcon, DownloadIcon, FileTextIcon, MapPinIcon, RefreshCwIcon, SearchIcon, SproutIcon, UserRoundIcon, UserRoundPlusIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { Spinner } from '@/components/coss/spinner'
import { LiquidSwitch } from '@/components/devl/liquid-switch'
import { cn } from '@/lib/utils'
import useAvisosPanel from '@/hooks/useAvisosPanel'
import usePreferenciasGenerales from '@/hooks/usePreferenciasGenerales'
import { descargarReporte, solicitarReporte } from '@/utils/reportes'
import { avisoError } from '@/utils/avisos'
import { cuando, peso } from '@/utils/formatoAviso'
import { pedirRegistro } from '@/utils/accesoInicial'
import { ETIQUETA_ESCENARIO } from '@/utils/escenarios'
import { Hojita } from './Hojita'

const PASO_ICONO = { municipio: MapPinIcon, info: UserRoundIcon, dimensionar: SproutIcon, 'crear-cuenta': UserRoundPlusIcon }

function Progreso({ paso, progreso, extra, porOmision = 'Generando el documento' }) {
  const pct = typeof progreso === 'number' && Number.isFinite(progreso) && progreso > 0 ? Math.max(0, Math.min(100, progreso)) : null
  return (
    <div className="mt-2 grid gap-1" role="progressbar" aria-valuenow={pct ?? undefined} aria-label={paso || porOmision}>
      <div className="flex items-baseline justify-between gap-2 text-muted-foreground text-xs">
        <span className="min-w-0 truncate">{paso || porOmision}…</span>
        <span className="shrink-0 tabular-nums">{extra ?? (pct != null ? `${Math.round(pct)} %` : '')}</span>
      </div>
      <div className="relative h-1 overflow-hidden rounded-full bg-primary/15">
        {pct != null
          ? <motion.span className="absolute inset-y-0 left-0 rounded-full bg-primary" initial={false} animate={{ width: `${pct}%` }} transition={{ type: 'spring', stiffness: 200, damping: 30 }} />
          : <span className="sd-progreso absolute inset-y-0 w-2/5 rounded-full bg-primary" />}
      </div>
    </div>
  )
}

/** Una tarjeta del panel: icono, de qué es, título, cuerpo y acciones. */
function Tarjeta({ icono: Icono, categoria, nuevo, titulo, etiquetas, children, acciones }) {
  return (
    <article className={cn('flex gap-3 border-b px-4 py-3 last:border-b-0', nuevo && 'bg-primary/5')}>
      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-primary/12 text-primary"><Icono className="size-4" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
          <span>{categoria}</span>
          {nuevo && <span className="rounded-full bg-primary px-1.5 font-medium text-[10px] text-primary-foreground leading-4">{nuevo === true ? 'Nuevo' : nuevo}</span>}
        </div>
        <p className="mt-0.5 text-pretty font-medium text-sm leading-snug">{titulo}</p>
        {etiquetas?.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{etiquetas.map((e) => <span key={e} className="rounded-md bg-muted px-1.5 py-px text-muted-foreground text-[11px]">{e}</span>)}</div>}
        {children}
        {acciones && <div className="mt-2.5 flex flex-wrap items-center gap-1.5">{acciones}</div>}
      </div>
    </article>
  )
}
const Cuerpo = ({ children }) => <p className="mt-1 text-pretty text-muted-foreground text-xs leading-relaxed">{children}</p>
const Seccion = ({ titulo, children }) => (
  <section>
    <h3 className="sticky top-0 z-10 bg-popover px-4 pt-2.5 pb-1 font-medium text-muted-foreground text-xs">{titulo}</h3>
    {children}
  </section>
)

/** "Descargar" un documento, con su error a la vista (descargarReporte lanza si el archivo ya no está). */
function useDescarga() {
  const [ocupado, setOcupado] = useState(null)
  const descargar = async (id, nombre, despues) => {
    setOcupado(id)
    try { await descargarReporte(id, nombre); despues?.() } catch (e) { avisoError(e, 'No se pudo descargar el documento.') } finally { setOcupado(null) }
  }
  return [ocupado, descargar]
}

/** Volver a generar re-encola el documento: dos toques seguros (el segundo confirma). */
function VolverAGenerar({ proyectoId, onHecho }) {
  const [paso, setPaso] = useState('reposo') // reposo | confirmar | enviando
  const tocar = async () => {
    if (paso === 'reposo') { setPaso('confirmar'); setTimeout(() => setPaso((p) => (p === 'confirmar' ? 'reposo' : p)), 3500); return }
    setPaso('enviando')
    try { await solicitarReporte(proyectoId, { forzar: true }); onHecho?.() } catch (e) { avisoError(e, 'No se pudo volver a pedir el documento.') } finally { setPaso('reposo') }
  }
  return (
    <Button size="sm" variant="ghost" loading={paso === 'enviando'} onClick={tocar} className={paso === 'confirmar' ? 'text-warning' : ''}>
      <RefreshCwIcon />{paso === 'confirmar' ? 'Toca otra vez para confirmar' : 'Volver a generar'}
    </Button>
  )
}

const BOTON_CAMPANA = 'relative grid size-9 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring'

/**
 * El centro de avisos: la campana abre un panel con lo que pasa ahora mismo
 * (búsquedas del bot, propuestas listas, reportes, descargas por actualizar y
 * primeros pasos). Los datos y su lógica son los de siempre (hooks/useAvisosPanel).
 *
 * Props: `cuenta` (cuántos reclaman atención, para la insignia), `abierto` y
 * `onCambio` (controlado: los avisos de "tu documento está listo" también lo
 * abren), `ir(ruta)` para navegar.
 */
export default function CentroAvisos({ cuenta, abierto, onCambio, ir }) {
  const p = useAvisosPanel(abierto)
  const [general, setGeneral] = usePreferenciasGenerales()
  const [ocupado, descargar] = useDescarga()
  const cerrar = () => onCambio(false)
  const irA = (ruta) => { cerrar(); ir(ruta) }
  const { busquedas } = p
  const hayBusquedas = busquedas.vivas.length > 0 || busquedas.terminadas.length > 0
  const vacio = !hayBusquedas && !p.proyectosVisibles.length && !p.reportesVisibles.length && !p.desactualizados.length && !p.pasos.length

  return (
    <Popover.Root open={abierto} onOpenChange={onCambio}>
      <Popover.Trigger aria-label={cuenta ? `Avisos, ${cuenta} sin ver` : 'Avisos'} className={BOTON_CAMPANA}>
        <BellIcon className="size-[18px]" />
        {cuenta > 0 && <span className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-destructive px-1 font-medium text-[10px] text-white leading-4">{cuenta > 9 ? '9+' : cuenta}</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="end" className="z-[1100]" collisionPadding={12} sideOffset={8}>
          <Popover.Popup className="sd flex max-h-[min(680px,var(--available-height,80dvh))] w-[min(440px,calc(100vw-1.5rem))] origin-(--transform-origin) flex-col overflow-hidden rounded-2xl border bg-popover text-popover-foreground shadow-lg/10 outline-none transition-[scale,opacity] duration-150 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
            <div className="flex shrink-0 items-center gap-2 border-b px-4 py-3">
              <Popover.Title className="font-semibold text-sm">Avisos</Popover.Title>
              {p.total > 0 && <span className="rounded-full bg-muted px-1.5 py-px font-medium text-[11px] text-muted-foreground tabular-nums">{p.total}</span>}
              <div className="ms-auto flex items-center gap-0.5">
                <Button size="icon-xs" variant="ghost" aria-label="Actualizar los avisos" className="text-muted-foreground" onClick={p.alActualizar} disabled={p.refrescando}>
                  <RefreshCwIcon className={p.refrescando ? 'animate-spin' : ''} />
                </Button>
                <Popover.Close render={<Button size="icon-xs" variant="ghost" aria-label="Cerrar los avisos" className="text-muted-foreground" />}><XIcon /></Popover.Close>
              </div>
            </div>
            <div className="shrink-0 border-b px-4 py-2.5">
              <LiquidSwitch size="sm" label="Notificaciones" description={general.notif ? 'Los avisos que recibas se leen aquí.' : 'Apagadas: no te llegará nada.'} className="w-full justify-between" checked={general.notif} onCheckedChange={(v) => setGeneral({ notif: v })} />
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
              {!p.listo || p.cargando ? (
                <div className="grid place-items-center gap-2 px-8 py-12 text-center text-muted-foreground text-sm"><Spinner />Trayendo tus avisos</div>
              ) : vacio ? (
                <div className="grid justify-items-center gap-1 px-8 py-10 text-center">
                  <Hojita animo="feliz" tam={56} sombra={false} />
                  <p className="mt-1 font-medium text-sm"><BellOffIcon className="me-1 inline size-4 align-text-bottom" />Todavía no tienes avisos</p>
                  <p className="text-pretty text-muted-foreground text-xs">Cuando tu propuesta de riego esté lista o toque un mantenimiento, aparecerá aquí.</p>
                </div>
              ) : (
                <AnimatePresence initial={false}>
                  {hayBusquedas && (
                    <Seccion titulo="Búsquedas del bot">
                      {[...busquedas.vivas, ...busquedas.terminadas].map((b) => {
                        const trabajando = !b.terminadaEn
                        const nuevos = b.nuevos ?? b.diagnostico?.nuevos ?? null
                        return (
                          <Tarjeta key={b.clave} icono={SearchIcon} categoria="Catálogo" nuevo={trabajando ? 'En curso' : false} titulo={b.titulo}
                            acciones={<>
                              <Button size="sm" variant={trabajando ? 'outline' : 'default'} onClick={() => irA(busquedas.irA(b))}>Ver en Candidatos<ArrowRightIcon /></Button>
                              {!trabajando && <Button size="sm" variant="ghost" onClick={() => busquedas.descartar(b.clave)}><XIcon />Quitar</Button>}
                            </>}>
                            {trabajando
                              ? <Progreso paso={b.paso} porOmision="Trabajando" progreso={typeof b.progreso === 'number' && b.progreso > 0 ? b.progreso : null} extra={nuevos ? `${nuevos} guardados` : null} />
                              : <Cuerpo>{b.error || ((nuevos ? `Terminó: ${nuevos} producto${nuevos === 1 ? '' : 's'} nuevo${nuevos === 1 ? '' : 's'} esperando revisión.` : 'Terminó sin encontrar nada nuevo.')
                                + (typeof b.quedan !== 'number' ? '' : b.quedan > 0 ? ` Consulta ${b.consulta} de ${b.consultas}; toca Buscar para seguir.` : ` Se hicieron las ${b.consultas} consultas.`))}</Cuerpo>}
                          </Tarjeta>
                        )
                      })}
                    </Seccion>
                  )}

                  {p.proyectosVisibles.length > 0 && (
                    <Seccion titulo="Parcelas">
                      {p.proyectosVisibles.map((pr) => {
                        const doc = pr.documento
                        const listo = doc?.estado === 'listo'
                        const fallo = doc?.estado === 'error'
                        const generando = Boolean(doc) && !listo && !fallo
                        const detalle = [
                          pr.potencia_fv_kwp != null && `${pr.potencia_fv_kwp.toLocaleString('es-MX', { maximumFractionDigits: 2 })} kWp`,
                          pr.costo_total_mxn != null && `$${pr.costo_total_mxn.toLocaleString('es-MX', { maximumFractionDigits: 0 })}`,
                        ].filter(Boolean).join(' · ')
                        return (
                          <Tarjeta key={pr.proyecto_id} icono={SproutIcon} categoria={`Parcelas${pr.parcela_id != null ? ` · #${pr.parcela_id}` : ''}`} nuevo={!p.vistoCongelado[pr.proyecto_id]}
                            titulo={`${pr.nombre || `Parcela ${pr.parcela_id}`} ha sido dimensionada`}
                            acciones={<>
                              {listo && <Button size="sm" loading={ocupado === doc.id} onClick={() => descargar(doc.id, doc.titulo || `${pr.nombre || 'propuesta'}.pdf`, cerrar)}><DownloadIcon />Descargar</Button>}
                              <Button size="sm" variant="outline" onClick={() => irA('/Parcelas')}>Ver la parcela<ArrowRightIcon /></Button>
                            </>}>
                            {detalle && <Cuerpo>{detalle}</Cuerpo>}
                            {generando && <Progreso paso={doc?.paso} progreso={doc?.progreso} />}
                            {!doc && <Cuerpo>El documento no se pide solo: cuando lo quieras, se genera desde la parcela.</Cuerpo>}
                            {fallo && <Cuerpo>El documento no se pudo generar. Se puede volver a pedir.</Cuerpo>}
                            {listo && cuando(doc?.generado_en) && <Cuerpo>{[cuando(doc.generado_en), peso(doc.tamano_bytes), 'PDF'].filter(Boolean).join(', ')}</Cuerpo>}
                          </Tarjeta>
                        )
                      })}
                    </Seccion>
                  )}

                  {p.reportesVisibles.length > 0 && (
                    <Seccion titulo="Reportes">
                      {p.reportesVisibles.slice(0, 4).map((a) => {
                        const listo = a.estado === 'listo'
                        const fallo = a.estado === 'error'
                        const deQuien = a.parcela_nombre ?? a.proyecto ?? (a.parcela_id ? `Parcela ${a.parcela_id}` : null)
                        const huerfano = listo && a.proyecto_id == null
                        const etiquetas = [a.version > 1 && `v${a.version}`, a.zona_numero != null && `Zona ${a.zona_numero}`, a.escenario && ETIQUETA_ESCENARIO[a.escenario]].filter(Boolean)
                        return (
                          <Tarjeta key={a.id} icono={FileTextIcon} categoria="Reportes" nuevo={!a.leido} etiquetas={etiquetas}
                            titulo={listo ? 'Tu propuesta está lista' : fallo ? 'No se pudo generar la propuesta' : 'Preparando tu propuesta'}
                            acciones={<>
                              {listo && <Button size="sm" loading={ocupado === a.id} onClick={() => descargar(a.id, a.titulo, cerrar)}><DownloadIcon />Descargar</Button>}
                              {(listo || fallo) && a.proyecto_id != null && a.proyecto_vigente !== false && <VolverAGenerar proyectoId={a.proyecto_id} onHecho={p.recargarYCongelar} />}
                            </>}>
                            {deQuien && <Cuerpo>{deQuien}{a.parcela_id != null && <span className="ms-1 tabular-nums">#{a.parcela_id}</span>}</Cuerpo>}
                            {huerfano && <Cuerpo>El proyecto que generó este documento ya no existe. Se puede descargar, pero no volver a generar.</Cuerpo>}
                            {!listo && !fallo && <Progreso paso={a.paso} progreso={a.progreso} />}
                            {fallo && <Cuerpo>Se puede volver a pedir desde la parcela.</Cuerpo>}
                            {listo && (cuando(a.generado_en ?? a.created_at) || peso(a.tamano_bytes)) && <Cuerpo>{[cuando(a.generado_en ?? a.created_at), peso(a.tamano_bytes), 'PDF'].filter(Boolean).join(', ')}</Cuerpo>}
                          </Tarjeta>
                        )
                      })}
                    </Seccion>
                  )}

                  {p.desactualizados.length > 0 && (
                    <Seccion titulo="Sin conexión">
                      {p.desactualizados.map((d) => {
                        const progreso = p.descargasEnCurso.get(d.id)
                        const actualizando = progreso !== undefined
                        return (
                          <Tarjeta key={d.id} icono={CloudDownloadIcon} categoria="Descargas" nuevo titulo={`Hay una versión nueva de ${d.nombre}`}
                            acciones={!actualizando && <Button size="sm" onClick={() => p.actualizarDescarga(d)}><DownloadIcon />Actualizar</Button>}>
                            {actualizando
                              ? <Progreso paso="Descargando la versión nueva" progreso={progreso * 100} />
                              : <Cuerpo>Lo que tienes guardado sigue funcionando; vuelve a descargarlo para tener los datos al día.{cuando(d.detectadoEn) ? ` Detectada ${cuando(d.detectadoEn).toLowerCase()}.` : ''}</Cuerpo>}
                          </Tarjeta>
                        )
                      })}
                    </Seccion>
                  )}

                  {p.pasos.length > 0 && (
                    <Seccion titulo="Primeros pasos">
                      {p.pasos.map((paso) => (
                        <button key={paso.id} type="button" className="block w-full cursor-pointer text-left outline-none hover:bg-accent/50 focus-visible:bg-accent/50"
                          onClick={() => { cerrar(); if (paso.accion === 'registro') pedirRegistro(); else ir(paso.ruta) }}>
                          <Tarjeta icono={PASO_ICONO[paso.id] ?? SproutIcon} categoria="Para empezar" titulo={paso.titulo}>
                            <Cuerpo>{paso.cuerpo}</Cuerpo>
                          </Tarjeta>
                        </button>
                      ))}
                    </Seccion>
                  )}
                </AnimatePresence>
              )}
            </div>

            {/* El historial vive en su pantalla: este panel es para lo reciente. Va
                suelto al final y siempre: sin reportes a la vista es el único camino. */}
            <div className="shrink-0 border-t px-2 py-1.5">
              <Button variant="ghost" size="sm" className="w-full justify-between text-muted-foreground" onClick={() => irA('/notificaciones')}>Ver más notificaciones<ArrowRightIcon /></Button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
