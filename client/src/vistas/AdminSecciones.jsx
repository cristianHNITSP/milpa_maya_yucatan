import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { LockIcon, PlusIcon, Trash2Icon, Undo2Icon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { CreditGauge } from '@/components/devl/credit-gauge'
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
import { AMBITOS, renglonDeAuditoria, traerAuditoria, traerUsuarios, useDatos, usePanelVivo } from '@/lib/panel'
import { Paginador, Tarjeta, ent } from '@/simdes/Tarjeta'
import { FichaUsuario } from './FichaUsuario'
import { Diferido } from '@/simdes/Diferido'
import { Fallo } from '@/simdes/Fallo'
import { Carga } from '@/simdes/Carga'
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
const COLOR_ROL = { superadmin: 'var(--chart-5)', admin: 'var(--chart-4)', tecnico: 'var(--chart-2)', agricultor: 'var(--chart-1)', lectura: 'var(--chart-3)', invitado: 'var(--oro)', sin_rol: 'var(--muted-foreground)' }
const etiquetaRol = (r) => ROLES[r]?.label ?? r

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
  return <motion.div className="overflow-hidden" initial={false} animate={{ height: alto }} transition={{ type: 'spring', stiffness: 320, damping: 36 }}><div ref={ref}>{children}</div></motion.div>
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
  const e = useEleccion()
  useEffect(() => { e.salir() }, [vistaLista]) // eslint-disable-line react-hooks/exhaustive-deps

  const [filtro, setFiltro] = useState({})
  const [pagina, setPaginaEstado] = useState(1)
  const [sentido, setSentido] = useState(1)
  const setPagina = (n) => { setSentido(n >= pagina ? 1 : -1); setPaginaEstado(n) }
  const [ficha, setFicha] = useState(null) // null cerrada · 'nueva' · { usuario }
  // Lo que se cambió aquí mientras el servidor confirma (se descarta al recargar).
  const [cambios, setCambios] = useState({})
  useEffect(() => { setCambios({}) }, [datos])

  const todos = useMemo(() => (datos?.usuarios ?? []).map(persona).map((p) => (p.id in cambios ? { ...p, activo: cambios[p.id] } : p)), [datos, cambios])

  if (error && !datos) return <div className={marco}><Fallo error={error} reintentar={recargar} que="las cuentas" /></div>
  if (cargando && !datos) {
    return <Carga texto="Cargando las cuentas" />
  }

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
  const rolesVista = [...roles, ...(sinRol ? ['sin_rol'] : [])].map((r) => ({ id: r, label: etiquetaRol(r), used: enRoles.filter((p) => p.rol === r).length, color: r === 'sin_rol' ? 'var(--warning)' : COLOR_ROL[r] ?? 'var(--chart-3)' }))
  const otrosFiltros = (sin) => Object.entries(filtro).some(([g, v]) => g !== sin && v?.length)
  const conCuentaVista = enRoles.filter((p) => !p.invitado).length
  const accesoVista = CUBETAS.map(([v, l]) => ({ v, l, n: cuentas.filter((p) => cubeta(p.ultimo) === v && pasa(p, 'acceso')).length }))
  const maxAcceso = Math.max(1, ...accesoVista.map((a) => a.n))
  const totalAcceso = accesoVista.reduce((s, a) => s + a.n, 0)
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
      <motion.div {...ent(0)} className="@4xl:sticky @4xl:top-16 @4xl:col-span-4 @4xl:self-start">
        <Facets className="max-w-none" groups={grupos} value={filtro} onValueChange={(v) => { setFiltro(v); setPagina(1) }}
          summary={() => `${lista.length} de ${todos.length} personas`} />
      </motion.div>
      <div className="grid gap-3 @xl:grid-cols-2 @xl:gap-4 @4xl:col-span-8">
        <Tarjeta i={1} titulo={otrosFiltros('rol') ? `${enRoles.length} de ${todos.length} personas con esos filtros` : `${conCuentaVista} con cuenta y ${enRoles.length - conCuentaVista} sin cuenta`} nota="Quiénes usan SIMDES, por rol. Toca uno para filtrar">
          {/* La barra de almacenamiento de devl (credit-gauge): cada rol su tramo; tocarlo filtra. */}
          <CreditGauge compacto sinLimite className="border-0 bg-transparent p-0 shadow-none" title="Por rol" unit="personas"
            categories={rolesVista} onCategoria={(id) => alternar('rol', id)} categoriaActiva={filtro.rol?.length === 1 ? filtro.rol[0] : null} />
          {sinRol > 0 && (
            <button type="button" onClick={() => alternar('rol', 'sin_rol')} aria-pressed={filtro.rol?.includes('sin_rol')}
              className="mt-3 flex items-center gap-2 rounded-xl bg-warning/12 px-3 py-2 text-left text-sm text-warning-foreground transition-colors hover:bg-warning/18">
              <span className="flex-1"><b className="font-medium">{sinRol} {sinRol === 1 ? 'cuenta no tiene' : 'cuentas no tienen'} rol</b> y no pueden usar la app. Ábrelas para asignarles uno.</span>
              <span className="shrink-0 text-xs underline underline-offset-2">{filtro.rol?.includes('sin_rol') ? 'Quitar filtro' : 'Ver'}</span>
            </button>
          )}
        </Tarjeta>
        <Tarjeta i={2} titulo={cuentas.length ? `${entraronMes} de ${totalAcceso} cuentas entraron este mes${otrosFiltros('acceso') ? ', con esos filtros' : ''}` : 'Aún no hay cuentas'} nota="Último acceso de las cuentas. Toca una barra para filtrar">
          <div className="flex h-[132px] items-end gap-2">
            {accesoVista.map((a) => {
              const on = filtro.acceso?.includes(a.v)
              return (
                <button key={a.v} type="button" onClick={() => alternar('acceso', a.v)} aria-pressed={on} aria-label={`${a.l}: ${a.n}`}
                  className={cn('group/b flex h-full flex-1 flex-col items-center justify-end gap-1 rounded-lg outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-ring', filtro.acceso?.length && !on && 'opacity-60')}>
                  <span className={cn('num text-xs', !a.n && 'text-muted-foreground')}>{a.n}</span>
                  {/* El riel se ve aunque la barra esté en cero: así un 0 se lee como "nadie", no como hueco */}
                  <span className="relative flex h-[72%] w-full items-end overflow-hidden rounded-md bg-muted/70">
                    {/* Lo reciente en el color fuerte, «hace más» apagado y «nunca» en aviso: se lee de un vistazo cuántas están vivas. */}
                    <motion.span className={cn('w-full rounded-md transition-colors', a.v === 'nunca' ? 'bg-warning' : a.v === 'antes' ? 'bg-muted-foreground/40' : 'bg-chart-1', on ? 'ring-2 ring-ring ring-inset' : 'group-hover/b:brightness-110')}
                      initial={{ height: 0 }} animate={{ height: `${(a.n / maxAcceso) * 100}%` }} transition={{ type: 'spring', stiffness: 220, damping: 24 }} />
                  </span>
                  <span className="w-full truncate text-center text-[11px] text-muted-foreground">{a.l}</span>
                </button>
              )
            })}
          </div>
        </Tarjeta>
        <Tarjeta i={3} className="@xl:col-span-2"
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
            <AnimatePresence mode="wait" initial={false} custom={sentido}>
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
        </Tarjeta>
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
      <AnimatePresence mode="wait" initial={false}>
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

export function Auditoria({ movil, alActualizar }) {
  // En el teléfono, tandas más cortas: 200 renglones de golpe son 200 filas pintadas (y
  // animadas) en una pantalla donde caben seis, y eso es casi todo lo que cuesta abrir esta
  // pestaña. Lo de antes sigue llegando al subir, en tandas del mismo tamaño, así que no se
  // pierde nada del historial.
  const porTanda = movil ? 60 : 200
  const [ambito, setAmbito] = useState('todo')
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
    setError(null)
    try {
      const rs = await Promise.all(Array.from({ length: PAGINAS_INICIALES }, (_, k) => traerAuditoria(ambito, k + 1, porTanda)))
      if (mio !== turno.current) return
      // Sin repetidos: si entra algo nuevo mientras se piden las páginas, una fila puede venir en dos.
      const lineas = [...new Map(rs.flatMap((r) => r.auditoria ?? []).map(renglonDeAuditoria).map((l) => [l.id, l])).values()].reverse()
      vistos.current = new Set(lineas.map((l) => l.id))
      setConteos(rs[0].auditoria_conteos)
      if (rs[0].auditoria_por_dia) setPorDia(rs[0].auditoria_por_dia)
      setBase((b) => ({ lineas, paginas: PAGINAS_INICIALES, hayMas: (rs.at(-1).auditoria ?? []).length >= (rs[0].auditoria_por_pagina ?? 10), version: (b?.version ?? 0) + 1 }))
      alActualizar?.(new Date())
    } catch (err) { if (mio === turno.current) setError(err) }
  }, [ambito]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setBase(null); cargar() }, [cargar])

  // En vivo: el hub avisa que cambió `auditoria`; se trae la primera página y
  // entra lo que no se había visto (sin recargar la bitácora ni mover el scroll).
  usePanelVivo(['auditoria'], async () => {
    const mio = turno.current
    let r
    try { r = await traerAuditoria(ambito, 1) } catch { return }
    if (mio !== turno.current) return
    setConteos(r.auditoria_conteos)
    if (r.auditoria_por_dia) setPorDia(r.auditoria_por_dia)
    const nuevas = (r.auditoria ?? []).map(renglonDeAuditoria).filter((l) => !vistos.current.has(l.id)).reverse()
    if (!nuevas.length) return
    nuevas.forEach((l) => { vistos.current.add(l.id); emitir.current?.(l) })
    setBase((b) => b && { ...b, lineas: [...b.lineas, ...nuevas] })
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
      const r = await traerAuditoria(ambito, pagina.current + 1, porTanda)
      pagina.current += 1
      const viejas = (r.auditoria ?? []).map(renglonDeAuditoria).filter((l) => !vistos.current.has(l.id)).reverse()
      viejas.forEach((l) => vistos.current.add(l.id))
      return viejas
    } catch (err) { avisoError(err, 'No se pudo traer lo de antes.'); throw err }
  }


  return (
    <div className={marco}>
      {/* Dos columnas: la consola al inicio y los REGISTROS, lo importante, al final (y primero en pantalla
          angosta); al lado, la consola (status-console de devl con datos reales). Tocar un ámbito
          deja solo ése en los registros. */}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 @5xl:grid-cols-[minmax(300px,1fr)_minmax(0,1.75fr)]">
        {/* La terminal cabe ENTERA en la pantalla y se queda fija bajo las pestañas: solo se desplaza su lista,
            y la página no se lleva la barra ni el pie (antes medía 720 px y se perdía al bajar). */}
        <motion.div {...ent(0)} className="grid content-start gap-2 @5xl:sticky @5xl:top-[4.25rem] @5xl:order-2">
          {error && !base ? <Fallo error={error} reintentar={cargar} que="la bitácora" />
            : !base ? <Carga texto="Cargando la bitácora" />
              : (
                <>
                  <LogStream key={`${ambito}-${base.version}`} className="mb-[var(--alto-dock,0px)] max-w-none [--alto-log:min(560px,56dvh)] @5xl:mb-0 @5xl:[--alto-log:max(16rem,calc(100dvh-19.5rem))]" title="Bitácora" initialLines={base.lineas} subscribe={subscribe} limit={2000} anteriores={anteriores} hayAnteriores={base.hayMas}
                    terminal={{ vivo: true, titulo: `bitácora — ${(AMBITOS.find((a) => a.clave === ambito)?.label ?? 'Todo').toLowerCase()}`, comando: `seguir la bitácora${ambito === 'todo' ? '' : ` de ${(AMBITOS.find((a) => a.clave === ambito)?.label ?? '').toLowerCase()}`}`, estado: 'corriendo' }}
                    vacio={{ titulo: 'Todavía no hay movimientos aquí', nota: 'Cuando alguien entre, trace una parcela o calcule, aparece al momento.', buscando: (q) => [`Nada dice «${q}»`, 'Prueba con otra palabra, o prende Aviso y Grave arriba.'] }} />
                </>
              )}
        </motion.div>
        <motion.div {...ent(1)} className="@5xl:sticky @5xl:top-3 @5xl:order-1">
          {/* La consola va DEBAJO de la bitácora en el teléfono: se monta cuando asoma y el
              navegador tiene un respiro, como las gráficas de Operación. */}
          <Diferido alto={320} orden={0}>
            <ConsolaBitacora lateral conteos={conteos} porDia={porDia} lineas={base?.lineas} ambito={ambito} setAmbito={setAmbito} />
          </Diferido>
        </motion.div>
      </div>
    </div>
  )
}
