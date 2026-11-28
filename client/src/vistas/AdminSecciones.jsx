import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowRightIcon, BoxesIcon, LayoutListIcon, LockIcon, PackageSearchIcon, PlusIcon, ScrollTextIcon, SlidersHorizontalIcon, Trash2Icon, Undo2Icon, UsersRoundIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { DonutLegend } from '@/components/devl/donut-legend'
import { Funnel } from '@/components/devl/funnel'
import { DropletButton } from '@/components/devl/droplet-button'
import { Facets } from '@/components/devl/facets'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { LiquidSwitch } from '@/components/devl/liquid-switch'
import { Odometer } from '@/components/devl/odometer'
import { LogStream } from '@/components/devl/log-stream'
import { ConsolaBitacora } from './ConsolaBitacora'
import { cn } from '@/lib/utils'
import { apiFetch } from '@/lib/apiCliente'
import { avisoError, avisoOk } from '@/lib/avisos'
import { confirmar } from '@/lib/confirmar'
import { ROLES, useAuth } from '@/lib/sesion'
import { AMBITOS, codigosQueDicen, renglonDeAuditoria, traerAuditoria, traerUsuarios, useDatos, usePanelVivo, VIGENTE_MS } from '@/lib/panel'
import { pulsosDelHub } from '@/lib/hub'
import { Paginador, Tarjeta, ent } from '@/simdes/Tarjeta'
import { FichaUsuario } from './FichaUsuario'
import { DripTabs } from '@/components/devl/drip-tabs'
import { SkeletonSweep, SkeletonSweepBlock } from '@/components/devl/skeleton-sweep'
import { Fallo } from '@/simdes/Fallo'
import { EsqueletoUsuarios } from '@/simdes/Esqueletos'
import { BarraEleccion, BotonElegir, MarcaEleccion, avisarFallidos, useEleccion } from '@/simdes/BarraEleccion'
export { Agronomia, Candidatos, Catalogo } from './AdminCatalogo'

const marco = 'grid gap-3 p-3 @xl:gap-4 @xl:p-4 @3xl:p-6'
const iniciales = (n) => n.split(/\s+/).filter(Boolean).map((x) => x[0]).slice(0, 2).join('').toUpperCase()
const contar = (lista, f) => lista.reduce((a, x) => { const k = f(x); a[k] = (a[k] || 0) + 1; return a }, {})
const dias = (iso) => Math.floor((new Date(new Date().toDateString()) - new Date(new Date(iso).toDateString())) / 86400000)

// Cuándo entró por última vez, en cinco cubetas (de `ultimo_login`).
const CUBETAS = [['hoy', 'Hoy'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['antes', 'Hace más'], ['nunca', 'Nunca']]
const cubeta = (iso) => { if (!iso) return 'nunca'; const d = dias(iso); return d <= 0 ? 'hoy' : d < 7 ? 'semana' : d < 31 ? 'mes' : 'antes' }
const acceso = (iso) => {
  if (!iso) return 'Nunca entró'
  const d = dias(iso)
  if (d <= 0) return `Hoy, ${new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}`
  if (d === 1) return 'Ayer'
  if (d < 31) return `Hace ${d} días`
  return new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })
}
const COLOR_ROL = { superadmin: 'var(--chart-5)', admin: 'var(--chart-4)', tecnico: 'var(--chart-2)', agricultor: 'var(--chart-1)', lectura: 'var(--chart-3)', invitado: 'color-mix(in oklab, var(--muted-foreground) 38%, transparent)', sin_rol: 'var(--warning)' }
const etiquetaRol = (r) => ROLES[r]?.label ?? r

/**
 * Último acceso como EMBUDO (el Funnel de devl): de las cuentas, cuántas entraron alguna vez,
 * este mes, esta semana y hoy. Cada paso filtra a los que llegaron ahí, y cada tramo rayado
 * (lo que se quedó en ese paso) es justo una de las cubetas: tocarlo filtra solo esa.
 */
const PASOS_ACCESO = [[], ['hoy', 'semana', 'mes', 'antes'], ['hoy', 'semana', 'mes'], ['hoy', 'semana'], ['hoy']]
const CAIDAS_ACCESO = [null, ['nunca'], ['antes'], ['mes'], ['semana']]
const NOMBRE_CAIDA = ['', 'Nunca han entrado', 'Hace más de un mes', 'Este mes, no esta semana', 'Esta semana, no hoy']
const mismo = (a, b) => a.length === b.length && a.every((x) => b.includes(x))

/** Una cuenta del API como fila de la lista (el original va en `u`, para la ficha). */
const persona = (u) => ({
  id: u.id,
  u,
  nombre: [u.nombre, u.apellido_paterno].filter(Boolean).join(' ') || (u.es_invitado ? 'Sesión sin cuenta' : u.username || u.email),
  correo: u.es_invitado ? `Invitado #${u.id}` : u.email,
  rol: u.es_invitado ? 'invitado' : (u.rol && u.rol !== 'sin_rol' ? u.rol : 'sin_rol'),
  invitado: Boolean(u.es_invitado),
  municipio: u.municipio ?? 'Sin municipio',
  activo: u.activo,
  ultimo: u.ultimo_login,
})

const Esqueleto = ({ alto, className }) => <div className={cn('animate-pulse rounded-2xl bg-muted/60', className)} style={{ height: alto }} />

/** Lo de dentro cambia de alto (8 filas → 3) y la caja lo sigue con un resorte, sin saltos. */
function AltoSuave({ children }) {
  const ref = useRef(null)
  const [alto, setAlto] = useState('auto')
  useLayoutEffect(() => {
    const el = ref.current
    const ro = new ResizeObserver(() => setAlto(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return <motion.div className="overflow-hidden" initial={false} animate={{ height: alto }} transition={{ type: 'spring', stiffness: 320, damping: 36 }}><div ref={ref} className="relative">{children}</div></motion.div>
}

/* ── Usuarios: facetas (devl) + reparto que filtra + lista por páginas + ficha ── */
export function Usuarios({ alActualizar, movil }) {
  const { perfil } = useAuth()
  const { datos, error, cargando, recargar } = useDatos(traerUsuarios, [])
  const papelera = useDatos(() => traerUsuarios({ papelera: true }), [])
  const recargarTodo = () => { recargar({ silencioso: true }); papelera.recargar({ silencioso: true }) }
  usePanelVivo(['usuario', 'usuario_rol'], recargarTodo)
  useEffect(() => { if (datos) alActualizar?.(new Date()) }, [datos]) // eslint-disable-line react-hooks/exhaustive-deps
  const [vistaLista, setVistaLista] = useState('cuentas') // 'cuentas' | 'papelera'
  // En el teléfono la sección va en DOS: las personas (filtros y lista) y las estadísticas.
  const [parte, setParte] = useState('personas')
  const ver = (x) => !movil || parte === x
  const e = useEleccion()
  // Al reaparecer (<Activity>) la elección en curso no se cierra: solo si cambió de cuentas a papelera.
  const vistaListaPrevia = useRef(vistaLista)
  useEffect(() => { if (vistaListaPrevia.current !== vistaLista) { vistaListaPrevia.current = vistaLista; e.salir() } }, [vistaLista]) // eslint-disable-line react-hooks/exhaustive-deps

  const [filtro, setFiltro] = useState({})
  const [pagina, setPaginaEstado] = useState(1)
  const [sentido, setSentido] = useState(1)
  const setPagina = (n) => { setSentido(n >= pagina ? 1 : -1); setPaginaEstado(n) }
  const [ficha, setFicha] = useState(null) // null cerrada · 'nueva' · { usuario }
  // Lo que se cambió aquí mientras el servidor confirma (se descarta al recargar).
  const [cambios, setCambios] = useState({})
  const datosPrevios = useRef(datos)
  useEffect(() => { if (datosPrevios.current !== datos) { datosPrevios.current = datos; setCambios({}) } }, [datos]) // al reaparecer (<Activity>) no se descartan los cambios en espera

  const todos = useMemo(() => (datos?.usuarios ?? []).map(persona).map((p) => (p.id in cambios ? { ...p, activo: cambios[p.id] } : p)), [datos, cambios])

  if (error && !datos) return <div className={marco}><Fallo error={error} reintentar={recargar} que="las cuentas" /></div>
  if (cargando && !datos) return <EsqueletoUsuarios movil={movil} />

  const cuentas = todos.filter((p) => !p.invitado)
  const porRol = contar(todos, (p) => p.rol)
  const porMun = contar(todos, (p) => p.municipio)
  const roles = Object.keys(porRol).filter((r) => r !== 'sin_rol').sort((a, b) => (a === 'invitado') - (b === 'invitado') || porRol[b] - porRol[a])
  const sinRol = porRol.sin_rol ?? 0
  const grupos = [
    { id: 'rol', label: 'Rol', options: [...roles, ...(sinRol ? ['sin_rol'] : [])].map((r) => ({ value: r, label: etiquetaRol(r), count: porRol[r] })) },
    // Solo los municipios que tienen alguien, de más a menos; los primeros 6 a la vista.
    { id: 'municipio', label: 'Municipio', limit: 6, options: Object.keys(porMun).sort((a, b) => porMun[b] - porMun[a] || a.localeCompare(b, 'es')).map((m) => ({ value: m, label: m, count: porMun[m] })) },
    { id: 'estado', label: 'Estado', options: [{ value: 'activo', label: 'Activa', count: todos.filter((p) => p.activo).length }, { value: 'inactivo', label: 'Desactivada', count: todos.filter((p) => !p.activo).length }] },
  ]
  const porAcceso = contar(cuentas, (p) => cubeta(p.ultimo))
  grupos.push({ id: 'acceso', label: 'Último acceso', options: CUBETAS.map(([v, l]) => ({ value: v, label: l, count: porAcceso[v] || 0 })) })
  const pasa = (p, sin) => (sin === 'rol' || !filtro.rol?.length || filtro.rol.includes(p.rol))
    && (!filtro.municipio?.length || filtro.municipio.includes(p.municipio))
    && (!filtro.estado?.length || filtro.estado.includes(p.activo ? 'activo' : 'inactivo'))
    && (sin === 'acceso' || !filtro.acceso?.length || (!p.invitado && filtro.acceso.includes(cubeta(p.ultimo))))
  // Primero las cuentas, después las sesiones sin cuenta (el servidor ya las manda de la más nueva a la más vieja).
  const lista = todos.filter((p) => pasa(p)).sort((a, b) => a.invitado - b.invitado)
  // El reparto filtra: tocar una parte activa ese filtro (contado con los DEMÁS filtros puestos).
  const alternar = (g, v) => { setPagina(1); setFiltro((f) => { const a = f[g] ?? []; return { ...f, [g]: a.includes(v) ? a.filter((x) => x !== v) : [...a, v] } }) }
  // Cada tarjeta cuenta a los MISMOS que muestra (con los demás filtros puestos): título, barra y leyenda cuadran.
  const enRoles = todos.filter((p) => pasa(p, 'rol'))
  // Las cuentas por rol, después las que no tienen rol y al final las sesiones sin cuenta.
  const PISTA_ROL = { sin_rol: 'Sin acceso aún', invitado: 'Sin cuenta' }
  const NOMBRE_CORTO = { sin_rol: 'Sin rol' }
  const rolesVista = [...roles.filter((r) => r !== 'invitado'), ...(sinRol ? ['sin_rol'] : []), ...(roles.includes('invitado') ? ['invitado'] : [])]
    .map((r) => ({ id: r, label: NOMBRE_CORTO[r] ?? etiquetaRol(r), value: enRoles.filter((p) => p.rol === r).length, color: COLOR_ROL[r] ?? 'var(--chart-3)', hint: PISTA_ROL[r] ?? 'Con cuenta' }))
  const otrosFiltros = (sin) => Object.entries(filtro).some(([g, v]) => g !== sin && v?.length)
  const conCuentaVista = enRoles.filter((p) => !p.invitado).length
  const accesoVista = CUBETAS.map(([v, l]) => ({ v, l, n: cuentas.filter((p) => cubeta(p.ultimo) === v && pasa(p, 'acceso')).length }))
  const totalAcceso = accesoVista.reduce((s, a) => s + a.n, 0)
  const nAcceso = Object.fromEntries(accesoVista.map((a) => [a.v, a.n]))
  const pasosAcceso = [
    { id: 'cuentas', label: 'Con cuenta', value: totalAcceso },
    { id: 'alguna', label: 'Alguna vez', value: totalAcceso - (nAcceso.nunca ?? 0) },
    { id: 'mes', label: 'Este mes', value: (nAcceso.hoy ?? 0) + (nAcceso.semana ?? 0) + (nAcceso.mes ?? 0) },
    { id: 'semana', label: 'Esta semana', value: (nAcceso.hoy ?? 0) + (nAcceso.semana ?? 0) },
    { id: 'hoy', label: 'Hoy', value: nAcceso.hoy ?? 0 },
  ]
  const filtroAcceso = filtro.acceso ?? []
  const accesoActivo = !filtroAcceso.length ? null
    : PASOS_ACCESO.findIndex((x, i) => i > 0 && mismo(x, filtroAcceso)) > 0 ? { tipo: 'paso', i: PASOS_ACCESO.findIndex((x, i) => i > 0 && mismo(x, filtroAcceso)) }
      : CAIDAS_ACCESO.findIndex((x) => x && mismo(x, filtroAcceso)) > 0 ? { tipo: 'caida', i: CAIDAS_ACCESO.findIndex((x) => x && mismo(x, filtroAcceso)) } : null
  // Tocar lo que ya está puesto lo quita; el primer paso (todas) también.
  const ponerAcceso = (arr) => { setPagina(1); setFiltro((f) => ({ ...f, acceso: !arr.length || mismo(arr, f.acceso ?? []) ? [] : arr })) }
  const entraronMes = accesoVista.filter((a) => ['hoy', 'semana', 'mes'].includes(a.v)).reduce((s, a) => s + a.n, 0)
  const POR = 8
  const paginas = Math.ceil(lista.length / POR)
  const pag = Math.min(pagina, Math.max(1, paginas))
  const vista = lista.slice((pag - 1) * POR, pag * POR)
  const conFiltros = Object.values(filtro).some((v) => v?.length)

  const cambiarActivo = async (p, activo) => {
    const ok = await confirmar(activo
      ? { titulo: `¿Activar la cuenta de ${p.nombre}?`, descripcion: 'Podrá volver a entrar con su correo y contraseña.', confirmar: 'Activar', riesgo: 'bajo', cambios: [{ etiqueta: 'Cuenta', antes: 'Desactivada', despues: 'Activa' }] }
      : { titulo: `¿Desactivar la cuenta de ${p.nombre}?`, descripcion: 'No podrá entrar hasta que la vuelvas a activar. Sus parcelas y propuestas se quedan como están.', confirmar: 'Desactivar', peligro: true, cambios: [{ etiqueta: 'Cuenta', antes: 'Activa', despues: 'Desactivada' }] })
    if (!ok) return
    setCambios((c) => ({ ...c, [p.id]: activo }))
    if (ficha?.usuario?.id === p.id) setFicha((x) => ({ usuario: { ...x.usuario, activo } }))
    try {
      await apiFetch(`/api/auth/admin/usuarios/${p.id}/activo`, { method: 'PATCH', body: JSON.stringify({ activo }) })
      avisoOk(activo ? `${p.nombre} ya puede entrar.` : `La cuenta de ${p.nombre} quedó desactivada.`)
    } catch (err) {
      setCambios((c) => { const n = { ...c }; delete n[p.id]; return n })
      if (ficha?.usuario?.id === p.id) setFicha((x) => ({ usuario: { ...x.usuario, activo: !activo } }))
      avisoError(err, 'No se pudo cambiar la cuenta.')
    }
  }
  // Varias a la papelera (como AdminResumenPage): la propia cuenta no se puede elegir.
  const aLaPapelera = async () => {
    const ps = todos.filter((p) => e.ids.has(p.id))
    if (!ps.length) return
    const ok = await confirmar({ titulo: `¿Mandar ${ps.length} ${ps.length === 1 ? 'cuenta' : 'cuentas'} a la papelera?`,
      descripcion: 'No podrán entrar. Desde la papelera se restauran tal como estaban o se borran para siempre.', confirmar: 'A la papelera', riesgo: 'medio',
      cambios: ps.slice(0, 4).map((p) => ({ etiqueta: 'Cuenta', antes: p.nombre, despues: 'En la papelera' })).concat(ps.length > 4 ? [{ etiqueta: 'Y', antes: `${ps.length - 4} más` }] : []) })
    if (!ok) return
    try {
      const res = await apiFetch('/api/auth/admin/usuarios/eliminar-varios', { method: 'POST', body: JSON.stringify({ ids: ps.map((p) => p.id) }) })
      const n = res?.ok?.length ?? 0
      e.salir(); recargarTodo()
      avisarFallidos(res?.fallidos)
      if (n) avisoOk(`${n === 1 ? 'Una cuenta' : `${n} cuentas`} a la papelera.`, { descripcion: 'Desde la papelera las recuperas o las borras del todo.', accion: { label: 'Ir a la papelera', onClick: () => setVistaLista('papelera') } })
    } catch (err) { avisoError(err, 'No se pudieron mandar a la papelera.') }
  }
  const abrirFicha = (p) => setFicha({ usuario: { ...p.u, activo: p.activo, nombreVisible: p.nombre } })

  return (
    <div className={cn(marco, '@4xl:grid-cols-12')}>
      {movil && (
        <LiquidSegments fullWidth aria-label="Qué ver de los usuarios" value={parte} onValueChange={setParte}
          options={[{ value: 'personas', label: 'Personas', count: lista.length }, { value: 'estadisticas', label: 'Estadísticas' }]} />
      )}
      {/* Arriba, el mismo aire que el borde y el relleno de las tarjetas: «Filtros» en la fila de sus
          títulos, el resumen en la de sus notas y la caja donde empiezan sus contenidos. */}
      {ver('personas') && <div className="@4xl:sticky @4xl:top-16 @4xl:col-span-4 @4xl:self-start">
        <Tarjeta i={0} titulo={<span className="inline-flex items-center gap-2">Filtros{conFiltros && <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 font-mono text-[11px] text-primary-foreground tabular-nums">{Object.values(filtro).reduce((n, v) => n + (v?.length ?? 0), 0)}</span>}</span>}
          nota={`${lista.length} de ${todos.length} personas`}
          extra={conFiltros && <button type="button" onClick={() => { setFiltro({}); setPagina(1) }} className="rounded-md px-2 py-1 text-muted-foreground text-xs outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">Quitar todos</button>}>
          <Facets incrustada className="max-w-none" groups={grupos} value={filtro} onValueChange={(v) => { setFiltro(v); setPagina(1) }} />
        </Tarjeta>
      </div>}
      <div className="grid gap-3 @xl:grid-cols-2 @xl:gap-4 @4xl:col-span-8">
        {ver('estadisticas') && <>
        <Tarjeta i={1} titulo={otrosFiltros('rol') ? `${enRoles.length} de ${todos.length} personas con esos filtros` : `${conCuentaVista} con cuenta y ${enRoles.length - conCuentaVista} sin cuenta`} nota="Por rol. Toca uno para filtrar">
          {/* El DonutLegend de devl (el mismo del costo de la parcela): la dona y su leyenda;
              tocar una fila filtra la lista por ese rol. */}
          <DonutLegend sinCabecera compacto tam={116} className="max-w-none border-0 bg-transparent p-0 shadow-none" title="Por rol" totalLabel="Personas"
            slices={rolesVista} locale="es-MX" format={{ maximumFractionDigits: 0 }}
            onSlice={(id) => alternar('rol', id)} activo={filtro.rol?.length === 1 ? filtro.rol[0] : null} />
          {/* Su pie, al fondo y a la altura del de al lado («La mayor caída»). */}
          <footer className="mt-auto flex items-center gap-1.5 pt-3 text-muted-foreground text-xs">
            {sinRol > 0 ? (<>
              <span className="inline-block size-2 shrink-0 rounded-full bg-warning" />
              <span className="shrink-0">Por atender:</span>
              <button type="button" onClick={() => alternar('rol', 'sin_rol')} className="truncate rounded font-medium text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{sinRol} {sinRol === 1 ? 'cuenta sin rol' : 'cuentas sin rol'}</button>
              <span className="shrink-0">(no pueden usar la app)</span>
            </>) : (<><span className="inline-block size-2 shrink-0 rounded-full bg-success" /><span>Todas las cuentas tienen su rol</span></>)}
          </footer>
        </Tarjeta>
        <Tarjeta i={2} titulo={cuentas.length ? `${entraronMes} de ${totalAcceso} cuentas entraron este mes${otrosFiltros('acceso') ? ', con esos filtros' : ''}` : 'Aún no hay cuentas'} nota="Toca un paso o lo rayado para filtrar">
          <Funnel sinCabecera compacto className="flex-1" title="Último acceso" steps={pasosAcceso} activo={accesoActivo} caidaLabel={(i) => NOMBRE_CAIDA[i]}
            onPaso={(i) => ponerAcceso(PASOS_ACCESO[i])} onCaida={(i) => ponerAcceso(CAIDAS_ACCESO[i])} />
        </Tarjeta>
        {/* En el teléfono, lo que filtras aquí se ve en «Personas»: un paso directo. */}
        {movil && (
          <button type="button" onClick={() => setParte('personas')}
            className="flex items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3 text-left text-sm outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring">
            <span><b className="font-medium">{lista.length} {lista.length === 1 ? 'persona' : 'personas'}</b>{conFiltros ? ' con esos filtros' : ''}</span>
            <span className="flex items-center gap-1 text-muted-foreground text-xs">Ver la lista<ArrowRightIcon className="size-3.5" /></span>
          </button>
        )}
        </>}
        {ver('personas') && <Tarjeta i={3} className="@xl:col-span-2"
          titulo={vistaLista === 'papelera' ? 'Papelera' : `${lista.length} ${lista.length === 1 ? 'persona' : 'personas'}${conFiltros ? ' con esos filtros' : ''}`}
          nota={vistaLista === 'papelera' ? 'Lo eliminado espera aquí: se restaura o se borra para siempre' : 'Toca a alguien para ver su ficha, editarla o cambiar su rol'}
          extra={(
            /* max-w-full (no shrink-0): con letra grande no cabía y «Nueva cuenta» se salía de la tarjeta. */
            <div className="flex max-w-full flex-wrap items-center justify-end gap-2">
              <LiquidSegments size="sm" aria-label="Qué ver" value={vistaLista} onValueChange={setVistaLista}
                options={[{ value: 'cuentas', label: 'Cuentas' }, { value: 'papelera', label: 'Papelera', count: papelera.datos?.usuarios.length || undefined }]} />
              {vistaLista === 'cuentas' && <BotonElegir e={e} />}
              {vistaLista === 'cuentas' && !e.activa && <DropletButton size="sm" onClick={() => setFicha('nueva')}><PlusIcon /> Nueva cuenta</DropletButton>}
            </div>
          )}>
          <BarraEleccion e={e} todos={lista.filter((p) => p.id !== perfil?.id).map((p) => p.id)}>
            <DropletButton size="sm" tone="destructive" disabled={!e.ids.size} onClick={aLaPapelera}><Trash2Icon /> A la papelera</DropletButton>
          </BarraEleccion>
          {vistaLista === 'papelera' ? <Papelera estado={papelera} alCambiar={recargarTodo} /> : (<>
          <AltoSuave>
            <AnimatePresence mode="popLayout" initial={false} custom={sentido}>
              <motion.ul key={`${pag}|${JSON.stringify(filtro)}`} custom={sentido} className="-mx-2 divide-y"
                variants={{ entra: (d) => ({ opacity: 0, x: d * 16 }), quieta: { opacity: 1, x: 0 }, sale: (d) => ({ opacity: 0, x: d * -16 }) }}
                initial="entra" animate="quieta" exit="sale" transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}>
                {vista.length === 0 && <li className="px-2 py-8 text-center text-muted-foreground text-sm">Nadie coincide con esos filtros.</li>}
                {vista.map((p) => {
                  const elegible = e.activa && p.id !== perfil?.id, elegida = e.ids.has(p.id)
                  return (
                  <li key={p.id} className={cn('grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-xl px-2 py-2.5 transition-colors hover:bg-accent/50 @2xl:grid-cols-[auto_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.9fr)_auto]', !p.activo && !elegida && 'opacity-60', elegida && 'bg-primary/8 hover:bg-primary/10')}>
                    <button type="button" aria-pressed={elegible ? elegida : undefined} disabled={e.activa && !elegible} onClick={() => (e.activa ? e.alternar(p.id) : abrirFicha(p))} className="contents text-left outline-none disabled:cursor-not-allowed [&>span:first-child]:focus-visible:ring-2 [&>span:first-child]:focus-visible:ring-ring">
                      {e.activa ? <MarcaEleccion elegida={elegida} className={cn('m-1.5', !elegible && 'opacity-30')} /> : <span className={cn('grid size-9 place-items-center rounded-full font-semibold text-xs', p.invitado ? 'bg-muted text-muted-foreground' : p.rol === 'agricultor' ? 'bg-success/14 text-success-foreground' : p.rol === 'sin_rol' ? 'bg-warning/14 text-warning-foreground' : 'bg-info/14 text-info-foreground')}>{p.invitado ? '·' : iniciales(p.nombre)}</span>}
                      <span className="min-w-0"><b className="block truncate font-medium text-sm">{p.nombre}</b><small className="block truncate text-muted-foreground text-xs">{p.correo}</small></span>
                      <span className="hidden min-w-0 text-sm @2xl:block"><span className={cn('block truncate', p.rol === 'sin_rol' && 'text-warning-foreground')}>{etiquetaRol(p.rol)}</span><small className="block truncate text-muted-foreground text-xs">{p.municipio}</small></span>
                      <span className={cn('hidden text-xs @2xl:block', p.ultimo ? 'text-muted-foreground' : 'text-warning-foreground')}>{p.invitado ? 'Sin cuenta' : acceso(p.ultimo)}</span>
                    </button>
                    {p.invitado || e.activa ? <span className="w-9" /> : (
                      <LiquidSwitch size="sm" aria-label={`Cuenta de ${p.nombre} activa`} checked={p.activo} disabled={p.id === perfil?.id}
                        title={p.id === perfil?.id ? 'Tu propia cuenta se cambia en Mi perfil' : undefined} onCheckedChange={(v) => cambiarActivo(p, v)} />
                    )}
                  </li>
                  )
                })}
              </motion.ul>
            </AnimatePresence>
          </AltoSuave>
          <div className="mt-3"><Paginador pagina={pag} paginas={paginas} onCambio={setPagina} /></div>
          </>)}
        </Tarjeta>}
      </div>
      <AnimatePresence>
        {ficha && (
          <FichaUsuario key={ficha === 'nueva' ? 'nueva' : ficha.usuario.id} usuario={ficha === 'nueva' ? null : ficha.usuario} nivel={perfil?.nivel ?? 0} movil={movil}
            onCerrar={() => setFicha(null)} onCambio={recargarTodo}
            onActivo={(u, v) => cambiarActivo({ id: u.id, nombre: u.nombreVisible ?? u.email }, v)} />
        )}
      </AnimatePresence>
    </div>
  )
}

/* ── Papelera: primero se elimina (soft delete) y desde aquí se restaura o se borra para siempre ── */
const haceDias = (iso) => { if (!iso) return ''; const d = dias(iso); return d <= 0 ? 'Eliminada hoy' : d === 1 ? 'Eliminada ayer' : `Eliminada hace ${d} días` }

function Papelera({ estado, alCambiar }) {
  const [pagina, setPagina] = useState(1)
  const [ocupado, setOcupado] = useState(null)
  if (estado.error && !estado.datos) return <Fallo error={estado.error} reintentar={estado.recargar} que="la papelera" />
  if (!estado.datos) return <Esqueleto alto={240} />
  const lista = estado.datos.usuarios.map(persona).map((p) => ({ ...p, borrada: p.u.deleted_at }))
  if (!lista.length) return <p className="py-10 text-center text-muted-foreground text-sm">La papelera está vacía.</p>
  const POR = 8
  const paginas = Math.ceil(lista.length / POR)
  const pag = Math.min(pagina, paginas)
  const vista = lista.slice((pag - 1) * POR, pag * POR)

  const accion = async (p, tipo) => {
    const quien = p.invitado ? `la sesión sin cuenta #${p.id}` : p.nombre
    const ok = await confirmar(tipo === 'restaurar'
      ? { titulo: `¿Restaurar a ${quien}?`, descripcion: 'Vuelve a la lista de cuentas tal como estaba.', confirmar: 'Restaurar', riesgo: 'bajo', cambios: [{ etiqueta: 'Cuenta', antes: 'En la papelera', despues: 'En la lista' }] }
      : { titulo: `¿Borrar para siempre a ${quien}?`, descripcion: 'No se puede deshacer: la cuenta, su rol y sus sesiones desaparecen. Si tiene parcelas, propuestas o reportes, el sistema no lo permite.', confirmar: 'Borrar para siempre', riesgo: 'maximo', cambios: [{ etiqueta: 'Cuenta', antes: p.invitado ? `Invitado #${p.id}` : `${p.nombre} · ${p.correo}` }] })
    if (!ok) return
    setOcupado(`${tipo}-${p.id}`)
    try {
      if (tipo === 'restaurar') await apiFetch(`/api/auth/admin/usuarios/${p.id}/restaurar`, { method: 'POST' })
      else await apiFetch(`/api/auth/admin/usuarios/${p.id}/permanente`, { method: 'DELETE' })
      avisoOk(tipo === 'restaurar' ? `${p.nombre} volvió a la lista.` : `${p.nombre} se borró para siempre.`)
      alCambiar()
    } catch (err) { avisoError(err, tipo === 'restaurar' ? 'No se pudo restaurar.' : 'No se pudo borrar.') } finally { setOcupado(null) }
  }

  const todo = async (tipo) => {
    const n = lista.length
    const ok = await confirmar(tipo === 'restaurar'
      ? { titulo: `¿Restaurar ${n === 1 ? 'la cuenta' : `las ${n} cuentas`}?`, descripcion: 'Vuelven a la lista tal como estaban.', confirmar: 'Restaurar todo', riesgo: 'bajo', cambios: [{ etiqueta: 'Cuentas', antes: 'En la papelera', despues: 'En la lista' }] }
      : { titulo: '¿Vaciar la papelera?', descripcion: `Se borran para siempre ${n === 1 ? 'una cuenta' : `${n} cuentas`}, con su rol y sus sesiones. No se puede deshacer. Las que tengan parcelas, propuestas o reportes se quedan y te digo cuáles.`, confirmar: 'Vaciar la papelera', riesgo: 'maximo', cambios: [{ etiqueta: 'Se borran', antes: `${n} ${n === 1 ? 'cuenta' : 'cuentas'}` }] })
    if (!ok) return
    setOcupado(`todo-${tipo}`)
    try {
      const res = await apiFetch(`/api/auth/admin/usuarios/${tipo === 'restaurar' ? 'restaurar-varios' : 'eliminar-varios/permanente'}`, { method: 'POST', body: JSON.stringify({ ids: lista.map((p) => p.id) }) })
      const k = res?.ok?.length ?? 0, cuantas = k === 1 ? 'Una cuenta' : `${k} cuentas`
      avisarFallidos(res?.fallidos)
      if (k) avisoOk(tipo === 'restaurar' ? `${cuantas} ${k === 1 ? 'volvió' : 'volvieron'} a la lista.` : `${cuantas} ${k === 1 ? 'se borró' : 'se borraron'} para siempre.`)
      alCambiar()
    } catch (err) { avisoError(err, tipo === 'restaurar' ? 'No se pudieron restaurar.' : 'No se pudo vaciar la papelera.') } finally { setOcupado(null) }
  }

  return (<>
    <div className="-mt-1 mb-2 flex flex-wrap items-center gap-2">
      <span className="text-muted-foreground text-sm">{lista.length} en la papelera</span>
      <span className="ms-auto flex gap-1.5">
        <Button size="sm" variant="outline" loading={ocupado === 'todo-restaurar'} onClick={() => todo('restaurar')}><Undo2Icon /> Restaurar todo</Button>
        <Button size="sm" variant="destructive-outline" loading={ocupado === 'todo-borrar'} onClick={() => todo('borrar')}><Trash2Icon /> Vaciar</Button>
      </span>
    </div>
    <AltoSuave>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.ul key={pag} className="-mx-2 divide-y" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.14 }}>
          {vista.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-2 py-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted font-semibold text-muted-foreground text-xs">{p.invitado ? '·' : iniciales(p.nombre)}</span>
              <span className="min-w-0 flex-1"><b className="block truncate font-medium text-sm">{p.nombre}</b><small className="block truncate text-muted-foreground text-xs">{p.correo} · {haceDias(p.borrada)}</small></span>
              <span className="flex shrink-0 gap-1.5 max-sm:w-full max-sm:[&>*]:flex-1">
                <Button size="sm" variant="outline" loading={ocupado === `restaurar-${p.id}`} onClick={() => accion(p, 'restaurar')}><Undo2Icon /> Restaurar</Button>
                <Button size="sm" variant="destructive-outline" loading={ocupado === `borrar-${p.id}`} onClick={() => accion(p, 'borrar')}><Trash2Icon /> Borrar para siempre</Button>
              </span>
            </li>
          ))}
        </motion.ul>
      </AnimatePresence>
    </AltoSuave>
    <div className="mt-3"><Paginador pagina={pag} paginas={paginas} onCambio={setPagina} /></div>
  </>)
}

/* ── Auditoría: la bitácora en vivo (log-stream de devl + hub) ── */
const PAGINAS_INICIALES = 1 // de 200 renglones
const hace = new Intl.RelativeTimeFormat('es-MX', { numeric: 'auto' })
const haceCuanto = (ts) => {
  const s = Math.round((ts - Date.now()) / 1000)
  if (s > -45) return 'hace un momento'
  if (s > -3600) return hace.format(Math.round(s / 60), 'minute')
  if (s > -86400) return hace.format(Math.round(s / 3600), 'hour')
  return hace.format(Math.round(s / 86400), 'day')
}

// El color de cada ámbito en el medidor (orden y tonos pasados por el validador de dataviz).
const COLOR_AMBITO = { parcelas: 'var(--chart-1)', proyectos: 'var(--chart-2)', reportes: 'var(--chart-5)', sesion: 'color-mix(in oklab, var(--muted-foreground) 60%, var(--card))', catalogo: 'var(--chart-3)', usuarios: 'var(--tierra)' }
const PARTES = ['parcelas', 'proyectos', 'reportes', 'sesion', 'catalogo', 'usuarios'].map((c) => AMBITOS.find((a) => a.clave === c))

/**
 * El hueco que le queda a una pantalla, desde donde empieza hasta el pie de la ventana (o hasta
 * el Dock, en el teléfono). Con esto Auditoría cabe ENTERA: la página no se desplaza nunca, solo
 * la bitácora por dentro. Se vuelve a medir si cambia la ventana o si aparece o se va algo de
 * arriba: el aviso «¿En qué municipio estás?» empuja todo unos 140 px, y con un alto fijo en el
 * CSS (lo que había: `100dvh - 19.5rem`) eso bastaba para que la página tuviera que rodar.
 */
/**
 * Los esqueletos de Auditoría, con el barrido de devl (skeleton-sweep): la MISMA silueta que
 * tendrá cada panel (la ventana de la bitácora con sus filtros y renglones, los seis ámbitos),
 * para que al llegar los datos nada salte. Antes salía Hojita cargando en medio de la nada.
 */
function EsqueletoBitacora() {
  return (
    <SkeletonSweep className="flex h-full min-h-80 flex-col gap-3 overflow-hidden rounded-2xl border bg-card p-4" aria-busy="true" aria-label="Cargando la bitácora">
      <SkeletonSweepBlock className="h-3.5 w-40 self-center" />
      <div className="flex gap-2">
        {[0, 1, 2].map((k) => <SkeletonSweepBlock key={k} className="h-8 w-24 rounded-full" />)}
        <SkeletonSweepBlock className="h-8 flex-1 rounded-lg" />
      </div>
      {Array.from({ length: 16 }, (_, i) => <SkeletonSweepBlock key={i} className="h-3" style={{ width: `${52 + ((i * 37) % 44)}%` }} />)}
    </SkeletonSweep>
  )
}
function EsqueletoAmbitos() {
  return (
    <SkeletonSweep className="grid content-start overflow-hidden rounded-xl border bg-card" aria-busy="true" aria-label="Cargando los ámbitos">
      <div className="flex h-11 items-center border-b px-3"><SkeletonSweepBlock className="h-4 w-24" /></div>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-b px-3 py-3 last:border-b-0">
          <SkeletonSweepBlock className="size-2 rounded-full" />
          <div className="grid flex-1 gap-1.5"><SkeletonSweepBlock className="h-3.5 w-24" /><SkeletonSweepBlock className="h-3 w-36" /></div>
          <SkeletonSweepBlock className="h-5 w-20" />
          <SkeletonSweepBlock className="h-4 w-6" />
        </div>
      ))}
    </SkeletonSweep>
  )
}

/**
 * Las ventanas de la terminal de Auditoría, como las de tmux: la bitácora entera, lo que pide
 * atención (avisos y graves) y lo que cambió en el catálogo y en las cuentas. Es la misma
 * bitácora vista de otra forma, así que no ocupa sitio aparte ni satura la pantalla.
 */
const VENTANAS_BITACORA = [
  { id: 'todo', nombre: 'bitácora' },
  { id: 'atencion', nombre: 'atención', filtro: (l) => l.level === 'warn' || l.level === 'error' },
  // Lo mismo que VISTAS_AUDITORIA del servidor (panel/routes.py): aquí solo filtra lo que entra en vivo.
  { id: 'cambios', nombre: 'cambios', filtro: (l) => /^(ADMIN|CATALOGO|CULTIVO|METODO_RIEGO)_|^PARAMETRO_(EDITAR|CREAR|ELIMINAR)$/.test(l.codigo ?? '') },
]

/**
 * «Ir a»: bajo los ámbitos, los sitios donde se ACTÚA sobre lo que cuenta la bitácora. Cada
 * atajo dice por qué conviene ir (lo que hay por revisar, los avisos de ese ámbito) y lleva a
 * su pestaña. Pequeño a propósito: una o dos filas, para no saturar ni hacer rodar la página.
 */
function IrA({ lineas, pendientes, irA }) {
  const avisos = useMemo(() => {
    const m = {}
    for (const l of lineas ?? []) if (l.level === 'warn' || l.level === 'error') m[l.service] = (m[l.service] || 0) + 1
    return m
  }, [lineas])
  const de = (n, una, varias) => (n ? `${n} ${n === 1 ? una : varias}` : null)
  const atajos = [
    { tab: 'candidatos', icono: <PackageSearchIcon />, label: 'Candidatos', nota: de(pendientes, 'por revisar', 'por revisar'), tono: 'warning' },
    { tab: 'usuarios', icono: <UsersRoundIcon />, label: 'Usuarios', nota: de((avisos['sesión'] ?? 0) + (avisos.usuarios ?? 0), 'aviso', 'avisos'), tono: 'warning' },
    { tab: 'catalogo', icono: <BoxesIcon />, label: 'Catálogo', nota: de(avisos['catálogo'], 'aviso', 'avisos'), tono: 'warning' },
    { tab: 'agronomia', icono: <SlidersHorizontalIcon />, label: 'Parámetros del cálculo' },
  ]
  return (
    <section aria-label="Ir a" className="rounded-xl border bg-card p-3">
      <h2 className="mb-2 font-medium text-sm">Ir a</h2>
      <div className="flex flex-wrap gap-2">
        {atajos.map((a) => (
          <button key={a.tab} type="button" onClick={() => irA?.(a.tab)}
            className="group inline-flex h-8 items-center gap-1.5 rounded-full border bg-background px-3 text-sm outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-muted-foreground">
            {a.icono}
            <span>{a.label}</span>
            {a.nota && <span className="rounded-full bg-warning/12 px-1.5 text-[11px] text-warning-foreground tabular-nums">{a.nota}</span>}
            <ArrowRightIcon className="transition-transform group-hover:translate-x-0.5" />
          </button>
        ))}
      </div>
    </section>
  )
}

function useHueco(ref) {
  const [hueco, setHueco] = useState({ alto: null, ancho: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    let caja = el.parentElement
    while (caja && !/(auto|scroll)/.test(getComputedStyle(caja).overflowY)) caja = caja.parentElement
    caja ??= document.scrollingElement
    const medir = () => {
      const arriba = el.getBoundingClientRect().top - caja.getBoundingClientRect().top + caja.scrollTop
      const dock = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--alto-dock')) || 0
      const alto = Math.max(360, Math.floor(caja.clientHeight - arriba - dock))
      const ancho = Math.round(el.getBoundingClientRect().width)
      setHueco((h) => (h.alto === alto && h.ancho === ancho ? h : { alto, ancho }))
    }
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(caja)
    if (caja.firstElementChild) ro.observe(caja.firstElementChild)
    return () => ro.disconnect()
  }, [ref])
  return hueco
}

export function Auditoria({ movil, alActualizar, irA, pendientes }) {
  // En el teléfono, tandas más cortas: 200 renglones de golpe son 200 filas pintadas (y
  // animadas) en una pantalla donde caben seis, y eso es casi todo lo que cuesta abrir esta
  // pestaña. Lo de antes sigue llegando al subir, en tandas del mismo tamaño, así que no se
  // pierde nada del historial.
  const porTanda = movil ? 60 : 200
  const [ambito, setAmbito] = useState('todo')
  // La ventana de la terminal (todo, atención, cambios): cada una se pide entera al servidor.
  const [vista, setVista] = useState('todo')
  // Lo que la terminal dice que está trayendo: { ventana?, texto } (otra ventana o una búsqueda).
  const [trayendo, setTrayendo] = useState(null)
  const [ventanas, setVentanas] = useState(null)
  // La búsqueda va al SERVIDOR (toda la bitácora): lo escrito filtra al instante lo cargado y,
  // a los 300 ms de dejar de teclear, se pide entero. `acciones` = los códigos que existen.
  const [consulta, setConsulta] = useState('')
  const [busca, setBusca] = useState('')
  const acciones = useRef(null)
  useEffect(() => {
    const q = consulta.trim().slice(0, 80)
    if (q === busca) return undefined
    const t = setTimeout(() => {
      setTrayendo(q ? { texto: `buscando «${q}» en toda la bitácora…` } : { texto: 'volviendo a la bitácora entera…' })
      setBusca(q)
    }, 300)
    return () => clearTimeout(t)
  }, [consulta, busca])
  const busqueda = useMemo(() => (busca ? { q: busca, acciones: codigosQueDicen(busca, acciones.current) } : null), [busca])
  // Ámbitos e «Ir a» cuentan la bitácora ENTERA, no la ventana que se está mirando.
  const [lineasTodo, setLineasTodo] = useState(null)
  const [conteos, setConteos] = useState(null)
  const [porDia, setPorDia] = useState(null)
  const [base, setBase] = useState(null) // { lineas (viejas→nuevas), paginas, hayMas, version }
  const [error, setError] = useState(null)
  const [, latir] = useState(0)
  const emitir = useRef(null)
  const vistos = useRef(new Set())
  const turno = useRef(0)

  const cargar = useCallback(async () => {
    const mio = ++turno.current
    const pulso = pulsosDelHub()
    setError(null)
    try {
      const rs = await Promise.all(Array.from({ length: PAGINAS_INICIALES }, (_, k) => traerAuditoria(ambito, k + 1, porTanda, vista, busqueda)))
      if (mio !== turno.current) return
      setTrayendo(null)
      setVentanas(rs[0].auditoria_ventanas ?? null)
      if (rs[0].auditoria_acciones) acciones.current = rs[0].auditoria_acciones
      // Sin repetidos: si entra algo nuevo mientras se piden las páginas, una fila puede venir en dos.
      const lineas = [...new Map(rs.flatMap((r) => r.auditoria ?? []).map(renglonDeAuditoria).map((l) => [l.id, l])).values()].reverse()
      vistos.current = new Set(lineas.map((l) => l.id))
      if (vista === 'todo' && !busqueda) setLineasTodo(lineas)
      setConteos(rs[0].auditoria_conteos)
      if (rs[0].auditoria_por_dia) setPorDia(rs[0].auditoria_por_dia)
      setBase((b) => ({ lineas, paginas: PAGINAS_INICIALES, hayMas: (rs.at(-1).auditoria ?? []).length >= (rs[0].auditoria_por_pagina ?? 10), version: (b?.version ?? 0) + 1 }))
      Object.assign(ultimaCarga.current, { en: Date.now(), pulso })
      alActualizar?.(new Date())
    } catch (err) { if (mio === turno.current) { setError(err); setTrayendo(null) } }
  }, [ambito, vista, busqueda]) // eslint-disable-line react-hooks/exhaustive-deps
  // Otro ámbito: esqueleto. Otra ventana: la terminal se queda y dice qué está trayendo.
  // La pantalla se queda montada y oculta (App.jsx, <Activity>): al volver, React vuelve a correr estos
  // efectos. Ni se borra la bitácora ni se vuelve a pedir, salvo otro ámbito o ventana, un aviso del hub
  // mientras no se veía, o que ya sea vieja (como useDatos en lib/panel.js).
  const ambitoPrevio = useRef(ambito)
  useEffect(() => {
    if (ambitoPrevio.current === ambito) return
    ambitoPrevio.current = ambito
    setBase(null); setLineasTodo(null); setVista('todo')
  }, [ambito])
  const ultimaCarga = useRef({ cargar: null, en: 0, pulso: -1 })
  useEffect(() => {
    const u = ultimaCarga.current
    if (u.cargar === cargar && u.pulso === pulsosDelHub() && Date.now() - u.en < VIGENTE_MS) return
    u.cargar = cargar
    cargar()
  }, [cargar])
  const cambiarVista = (v) => {
    if (v === vista) return
    const i = VENTANAS_BITACORA.findIndex((x) => x.id === v)
    setTrayendo({ ventana: v, texto: `trayendo ${i}:${VENTANAS_BITACORA[i]?.nombre} entera, del servidor…` })
    setVista(v)
  }

  // En vivo: el hub avisa que cambió `auditoria`; se trae la primera página y
  // entra lo que no se había visto (sin recargar la bitácora ni mover el scroll).
  usePanelVivo(['auditoria'], async () => {
    const mio = turno.current
    let r
    try { r = await traerAuditoria(ambito, 1, undefined, vista, busqueda) } catch { return }
    if (mio !== turno.current) return
    setConteos(r.auditoria_conteos)
    if (r.auditoria_ventanas) setVentanas(r.auditoria_ventanas)
    if (r.auditoria_por_dia) setPorDia(r.auditoria_por_dia)
    const nuevas = (r.auditoria ?? []).map(renglonDeAuditoria).filter((l) => !vistos.current.has(l.id)).reverse()
    if (!nuevas.length) return
    nuevas.forEach((l) => { vistos.current.add(l.id); emitir.current?.(l) })
    setBase((b) => b && { ...b, lineas: [...b.lineas, ...nuevas] })
    if (vista === 'todo' && !busqueda) setLineasTodo((ls) => ls && [...ls, ...nuevas])
    alActualizar?.(new Date())
  })
  // El "hace X min" se mueve solo.
  useEffect(() => { const t = setInterval(() => latir((n) => n + 1), 30000); return () => clearInterval(t) }, [])

  const subscribe = useMemo(() => (emit) => { emitir.current = emit; return () => { emitir.current = null } }, [])

  // Lo de antes, cuando en la bitácora se sube hasta arriba: la página siguiente del servidor.
  const pagina = useRef(PAGINAS_INICIALES)
  useEffect(() => { pagina.current = PAGINAS_INICIALES }, [base?.version])
  const anteriores = async () => {
    try {
      const r = await traerAuditoria(ambito, pagina.current + 1, porTanda, vista, busqueda)
      pagina.current += 1
      const viejas = (r.auditoria ?? []).map(renglonDeAuditoria).filter((l) => !vistos.current.has(l.id)).reverse()
      viejas.forEach((l) => vistos.current.add(l.id))
      return viejas
    } catch (err) { avisoError(err, 'No se pudo traer lo de antes.'); throw err }
  }


  // Dos columnas cuando caben; si no, UNA a la vez con las pestañas de gota de devl. En el
  // teléfono la bitácora era una caja que rueda dentro de una página que rueda: el dedo se
  // quedaba atrapado en una o en otra y no se sabía cuál se iba a mover.
  const raiz = useRef(null)
  const { alto, ancho } = useHueco(raiz)
  const dos = ancho >= 960
  const [panel, setPanel] = useState('bitacora')

  const bitacora = error && !base ? <Fallo error={error} reintentar={cargar} que="la bitácora" />
    : !base ? <EsqueletoBitacora />
      : <LogStream key={ambito} version={base.version} llena={!movil} natural={movil} ventanas={VENTANAS_BITACORA} ventana={vista} onVentana={cambiarVista} cuentas={ventanas} cargando={trayendo}
                    consulta={consulta} onConsulta={setConsulta} className="max-w-none" title="Bitácora" initialLines={base.lineas} subscribe={subscribe} limit={2000} anteriores={anteriores} hayAnteriores={base.hayMas}
                    terminal={{ vivo: true, titulo: `bitácora — ${(AMBITOS.find((a) => a.clave === ambito)?.label ?? 'Todo').toLowerCase()}`, comando: `seguir la bitácora${ambito === 'todo' ? '' : ` de ${(AMBITOS.find((a) => a.clave === ambito)?.label ?? '').toLowerCase()}`}${vista === 'todo' ? '' : ` --solo ${VENTANAS_BITACORA.find((v) => v.id === vista)?.nombre}`}`, estado: 'corriendo' }}
                    vacio={{ titulo: 'Todavía no hay movimientos aquí', nota: 'Cuando alguien entre, trace una parcela o calcule, aparece al momento.', buscando: (q) => [`Nada en toda la bitácora dice «${q}»`, 'Prueba con otra palabra, o prende Aviso y Grave arriba.'] }} />
  const irAtajos = <IrA lineas={lineasTodo ?? base?.lineas} pendientes={pendientes} irA={irA} />
  const consola = conteos ? <ConsolaBitacora lateral conteos={conteos} porDia={porDia} lineas={lineasTodo ?? base?.lineas} ambito={ambito} setAmbito={setAmbito} ventanas={ventanas} onVentana={(v) => { cambiarVista(v); setPanel('bitacora') }} onBuscar={(q) => { setConsulta(q); setPanel('bitacora') }} /> : <EsqueletoAmbitos />

  return (
    // El alto es el hueco medido: la página no rueda, cada panel se las arregla dentro del suyo.
    // En el teléfono no: ahí no cabe todo sin dejar la bitácora en un hilo, así que la página es
    // la única que rueda (la bitácora va sin caja propia y con lo más nuevo arriba).
    <div ref={raiz} className={cn(marco, !movil && (dos ? 'grid-rows-[minmax(0,1fr)]' : 'grid-rows-[auto_minmax(0,1fr)]'))} style={alto && !movil ? { height: alto } : undefined}>
      {!dos && (
        <DripTabs orientation="horizontal" aria-label="Qué ver de la auditoría" value={panel} onValueChange={setPanel} className="shadow-none"
          items={[
            { value: 'bitacora', icon: <ScrollTextIcon className="size-4" />, label: 'Bitácora' },
            { value: 'resumen', icon: <LayoutListIcon className="size-4" />, label: 'Ámbitos' },
          ]} />
      )}
      {dos ? (
        <div className="grid min-h-0 grid-cols-[minmax(300px,1fr)_minmax(0,1.75fr)] gap-3 @xl:gap-4">
          <motion.div {...ent(0)} className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain">{consola}{irAtajos}</motion.div>
          <motion.div {...ent(1)} className="min-h-0">{bitacora}</motion.div>
        </div>
      ) : panel === 'bitacora'
        ? <motion.div key="bitacora" {...ent(0)} className="min-h-0">{bitacora}</motion.div>
        : <motion.div key="resumen" {...ent(0)} className={cn('flex min-h-0 flex-col gap-3', !movil && 'overflow-y-auto overscroll-contain')}>{consola}{irAtajos}</motion.div>}
    </div>
  )
}
