import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { PlusIcon } from 'lucide-react'
import { DropletButton } from '@/components/devl/droplet-button'
import { Facets } from '@/components/devl/facets'
import { LiquidSwitch } from '@/components/devl/liquid-switch'
import { LogStream } from '@/components/devl/log-stream'
import { PieCenter } from '@/components/charts/pie-center'
import { PieChart } from '@/components/charts/pie-chart'
import { PieSlice } from '@/components/charts/pie-slice'
import { cn } from '@/lib/utils'
import { BITACORA, ROL, USUARIOS } from '@/simdes/datos'
import { Paginador, Tarjeta, ent } from '@/simdes/Tarjeta'
export { Agronomia, Candidatos, Catalogo } from './AdminCatalogo'

const marco = 'grid gap-3 p-3 @xl:gap-4 @xl:p-4 @3xl:p-6'
const iniciales = (n) => n.split(' ').map((x) => x[0]).slice(0, 2).join('')
const contar = (lista, k) => lista.reduce((a, x) => ({ ...a, [x[k]]: (a[x[k]] || 0) + 1 }), {})
// Cuándo entró por última vez, en cinco cubetas (del texto del último acceso).
const CUBETAS = [['hoy', 'Hoy'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['antes', 'Hace más'], ['nunca', 'Nunca']]
const cubeta = (a) => (a === 'nunca' ? 'nunca' : /min|hoy|ahora| h$/.test(a) ? 'hoy' : /ayer|día/.test(a) ? 'semana' : /semana/.test(a) ? 'mes' : 'antes')
const COLOR_ROL = { admin: 'var(--chart-4)', tecnico: 'var(--chart-2)', agricultor: 'var(--chart-1)' }

/* ── Usuarios: filtros por facetas (devl) + lista con paginado por offset ── */
export function Usuarios() {
  const [filtro, setFiltro] = useState({})
  const [pagina, setPagina] = useState(1)
  const [hovRol, setHovRol] = useState(null)
  const [activos, setActivos] = useState(() => Object.fromEntries(USUARIOS.map((u) => [u.id, u.activo])))
  const porRol = contar(USUARIOS, 'rol'), porMun = contar(USUARIOS, 'municipio')
  const grupos = [
    { id: 'rol', label: 'Rol', options: Object.keys(ROL).map((r) => ({ value: r, label: ROL[r], count: porRol[r] || 0 })) },
    { id: 'municipio', label: 'Municipio', options: Object.keys(porMun).map((m) => ({ value: m, label: m, count: porMun[m] })) },
    { id: 'estado', label: 'Estado', options: [{ value: 'activo', label: 'Activo', count: USUARIOS.filter((u) => u.activo).length }, { value: 'inactivo', label: 'Nunca entró', count: USUARIOS.filter((u) => !u.activo).length }] },
  ]
  const porAcceso = USUARIOS.reduce((a, u) => ({ ...a, [cubeta(u.acceso)]: (a[cubeta(u.acceso)] || 0) + 1 }), {})
  grupos.push({ id: 'acceso', label: 'Último acceso', options: CUBETAS.map(([v, l]) => ({ value: v, label: l, count: porAcceso[v] || 0 })) })
  const pasa = (u, sin) => (sin === 'rol' || !filtro.rol?.length || filtro.rol.includes(u.rol))
    && (!filtro.municipio?.length || filtro.municipio.includes(u.municipio))
    && (!filtro.estado?.length || filtro.estado.includes(u.activo ? 'activo' : 'inactivo'))
    && (sin === 'acceso' || !filtro.acceso?.length || filtro.acceso.includes(cubeta(u.acceso)))
  const lista = USUARIOS.filter((u) => pasa(u))
  // Las gráficas filtran: tocar una rebanada o una barra activa ese filtro (y
  // se cuenta con los DEMÁS filtros puestos, así responden entre sí).
  const alternar = (g, v) => { setPagina(1); setFiltro((f) => { const a = f[g] ?? []; return { ...f, [g]: a.includes(v) ? a.filter((x) => x !== v) : [...a, v] } }) }
  const rolesVista = Object.keys(ROL).map((r) => ({ id: r, label: ROL[r], value: USUARIOS.filter((u) => u.rol === r && pasa(u, 'rol')).length, color: COLOR_ROL[r] }))
  const accesoVista = CUBETAS.map(([v, l]) => ({ v, l, n: USUARIOS.filter((u) => cubeta(u.acceso) === v && pasa(u, 'acceso')).length }))
  const maxAcceso = Math.max(1, ...accesoVista.map((a) => a.n))
  const rolesConValor = rolesVista.filter((r) => r.value > 0)
  const POR = 8, paginas = Math.ceil(lista.length / POR), vista = lista.slice((pagina - 1) * POR, pagina * POR)
  return (
    <div className={cn(marco, '@4xl:grid-cols-12')}>
      <motion.div {...ent(0)} className="@4xl:sticky @4xl:top-16 @4xl:col-span-4 @4xl:self-start">
        <Facets className="max-w-none" groups={grupos} value={filtro} onValueChange={(v) => { setFiltro(v); setPagina(1) }}
          summary={() => `${lista.length} de ${USUARIOS.length} personas`} />
      </motion.div>
      <div className="grid gap-3 @xl:grid-cols-2 @xl:gap-4 @4xl:col-span-8">
        <Tarjeta i={1} titulo={`${porRol.agricultor} de ${USUARIOS.length} son agricultores`} nota="Por rol. Toca una parte para filtrar">
          <div className="flex items-center gap-4">
            <div className="cursor-pointer" onClick={() => { if (hovRol != null) alternar('rol', rolesConValor[hovRol].id) }}>
            <PieChart data={rolesConValor} size={112} innerRadius={36} cornerRadius={4} padAngle={0.04} hoverOffset={6} hoveredIndex={hovRol} onHoverChange={setHovRol}>
              {rolesConValor.map((r, k) => <PieSlice key={r.id} index={k} hoverEffect="grow" />)}
              <PieCenter>{({ value, label }) => <div className="flex flex-col items-center leading-none"><span className="num font-semibold text-xl">{value}</span><span className="mt-1 text-muted-foreground text-[11px]">{label === 'Total' ? 'personas' : label}</span></div>}</PieCenter>
            </PieChart>
            </div>
            <ul className="grid flex-1 gap-1">
              {rolesVista.map((r) => {
                const on = filtro.rol?.includes(r.id)
                return (
                  <li key={r.id}><button type="button" onClick={() => alternar('rol', r.id)} aria-pressed={on}
                    className={cn('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors', on ? 'bg-accent font-medium' : 'hover:bg-accent/60', filtro.rol?.length && !on && 'opacity-50')}>
                    <span className="size-2.5 rounded-full" style={{ background: r.color }} /><span className="flex-1">{r.label}</span><span className="num text-xs">{r.value}</span>
                  </button></li>
                )
              })}
            </ul>
          </div>
        </Tarjeta>
        <Tarjeta i={2} titulo={`${porAcceso.nunca || 0} nunca han entrado`} nota="Último acceso. Toca una barra para filtrar">
          <div className="flex h-[124px] items-end gap-2">
            {accesoVista.map((a) => {
              const on = filtro.acceso?.includes(a.v)
              return (
                <button key={a.v} type="button" onClick={() => alternar('acceso', a.v)} aria-pressed={on} aria-label={`${a.l}: ${a.n}`}
                  className={cn('group/b flex h-full flex-1 flex-col items-center justify-end gap-1 outline-none', filtro.acceso?.length && !on && 'opacity-45')}>
                  <span className="num text-xs">{a.n}</span>
                  <motion.span className={cn('w-full rounded-t-md transition-colors', a.v === 'nunca' ? 'bg-warning' : 'bg-chart-1', on ? 'ring-2 ring-ring ring-offset-2 ring-offset-card' : 'group-hover/b:brightness-110')}
                    initial={{ height: 0 }} animate={{ height: `${(a.n / maxAcceso) * 72}%` }} transition={{ type: 'spring', stiffness: 220, damping: 24 }} style={{ minHeight: 3 }} />
                  <span className="w-full truncate text-center text-[11px] text-muted-foreground">{a.l}</span>
                </button>
              )
            })}
          </div>
        </Tarjeta>
      <Tarjeta i={3} className="@xl:col-span-2" titulo={`${lista.length} ${lista.length === 1 ? 'persona' : 'personas'}${Object.values(filtro).some((v) => v?.length) ? ' con esos filtros' : ''}`} nota="A quien nunca entró se le puede reenviar la invitación desde su ficha"
        extra={<DropletButton size="sm"><PlusIcon /> Nuevo usuario</DropletButton>}>
        <ul className="-mx-2 divide-y">
          <AnimatePresence initial={false} mode="popLayout">
            {vista.map((u) => (
              <motion.li key={u.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-xl px-2 py-2.5 hover:bg-accent/50 @2xl:grid-cols-[auto_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.9fr)_auto]">
                <span className={cn('grid size-9 place-items-center rounded-full font-semibold text-xs', u.rol === 'agricultor' ? 'bg-success/14 text-success-foreground' : 'bg-info/14 text-info-foreground')}>{iniciales(u.nombre)}</span>
                <span className="min-w-0"><b className="block truncate font-medium text-sm">{u.nombre}</b><small className="block truncate text-muted-foreground text-xs">{u.correo}</small></span>
                <span className="hidden text-sm @2xl:block">{ROL[u.rol]}<small className="block text-muted-foreground text-xs">{u.municipio}</small></span>
                <span className={cn('hidden text-xs @2xl:block', u.activo ? 'text-muted-foreground' : 'text-warning-foreground')}>{u.activo ? u.acceso : 'Nunca entró'}</span>
                <LiquidSwitch size="sm" aria-label={`Cuenta de ${u.nombre} activa`} checked={activos[u.id]} onCheckedChange={(v) => setActivos((a) => ({ ...a, [u.id]: v }))} />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
        <div className="mt-3"><Paginador pagina={pagina} paginas={paginas} onCambio={setPagina} /></div>
      </Tarjeta>
      </div>
    </div>
  )
}

/* ── Auditoría: la bitácora en vivo (log-stream de devl) ── */
export function Auditoria() {
  // ponytail: simula el flujo; en la app llega por SSE.
  const subscribe = useMemo(() => (emitir) => {
    let n = 0
    const t = setInterval(() => { const b = BITACORA[n++ % BITACORA.length]; emitir({ ...b, id: `v${n}`, ts: Date.now() }) }, 5000)
    return () => clearInterval(t)
  }, [])
  return (
    <div className={marco}>
      <motion.div {...ent(0)}><LogStream className="max-w-none" title="Bitácora" initialLines={BITACORA} subscribe={subscribe} /></motion.div>
      <p className="text-muted-foreground text-xs">Solo se agregan renglones: nadie puede borrar ni cambiar lo que ya pasó.</p>
    </div>
  )
}
