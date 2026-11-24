import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { ArrowRightIcon, CheckIcon, GitCommitHorizontalIcon, Layers2Icon, LockIcon, SearchIcon, SirenIcon, UsersRoundIcon } from 'lucide-react'
import { Kbd } from '@/components/coss/kbd'
import { DripTabs } from '@/components/devl/drip-tabs'
import { Sparkline } from '@/components/devl/status-console'
import { cn } from '@/lib/utils'
import { resortes } from '@/lib/resortes'
import { AMBITOS } from '@/lib/panel'

/**
 * Lo de arriba de Auditoría, con la Status Console de devl (status-console.jsx) y datos REALES de
 * la bitácora en vez de su incidente de muestra:
 *   · Ámbitos (sus «servicios»): cada uno con su actividad de 30 días (sparkline), lo de hoy y su
 *     último movimiento; un punto ámbar o rojo si trae avisos o graves. Tocarlo (o 1–6) filtra.
 *
 *   · Atención y Cambios (su incidente y sus deploys): lo último de cada uno, y un paso para
 *     abrir su ventana ENTERA en la terminal de al lado.
 *   · Personas: quién mueve más cosas; tocar a alguien lo busca en toda la bitácora.
 * Se cambia con las pestañas de gota de devl en la cabecera. Los cuatro paneles viven en la
 * MISMA celda de la rejilla: la tarjeta mide lo del más alto y no brinca al cambiar.
 */
const hace = new Intl.RelativeTimeFormat('es-MX', { numeric: 'auto' })
const haceCuanto = (ts) => {
  const s = Math.round((ts - Date.now()) / 1000)
  if (s > -45) return 'ahora'
  if (s > -3600) return hace.format(Math.round(s / 60), 'minute')
  if (s > -86400) return hace.format(Math.round(s / 3600), 'hour')
  return hace.format(Math.round(s / 86400), 'day')
}
const PROPIOS = AMBITOS.filter((a) => a.clave !== 'todo')
const hora = (ts) => new Date(ts).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const PUNTO = { warn: 'bg-warning', error: 'bg-destructive', info: 'bg-success', debug: 'bg-muted-foreground' }
const ES_CAMBIO = /^(ADMIN|CATALOGO|CULTIVO|METODO_RIEGO)_|^PARAMETRO_(EDITAR|CREAR|ELIMINAR)$/
const iniciales = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase()

/** Los 30 días, con cero donde no hubo nada. */
function dias30(lista) {
  const n = new Map((lista ?? []).map((d) => [d.dia, d.n]))
  return Array.from({ length: 30 }, (_, k) => {
    const d = new Date(Date.now() - (29 - k) * 86400000).toISOString().slice(0, 10)
    return n.get(d) ?? 0
  })
}

export function ConsolaBitacora({ conteos, porDia, lineas, ambito, setAmbito, lateral = false, ventanas, onVentana, onBuscar }) {
  const lista = lineas ?? []
  const [panel, setPanel] = useState('ambitos')
  const atencion = useMemo(() => lista.filter((l) => l.level === 'warn' || l.level === 'error').slice(-6).reverse(), [lista])
  const cambios = useMemo(() => lista.filter((l) => ES_CAMBIO.test(l.codigo ?? '')).slice(-6).reverse(), [lista])
  const personas = useMemo(() => {
    const m = new Map()
    for (const l of lista) {
      const p = m.get(l.quien) ?? { quien: l.quien, n: 0, avisos: 0, ultimo: 0 }
      p.n += 1
      if (l.level === 'warn' || l.level === 'error') p.avisos += 1
      p.ultimo = Math.max(p.ultimo, l.ts)
      m.set(l.quien, p)
    }
    return [...m.values()].filter((p) => p.quien).sort((a, b) => b.n - a.n).slice(0, 6)
  }, [lista])
  const filas = useMemo(() => PROPIOS.map((a) => {
    const suyas = lista.filter((l) => l.service === a.label.toLowerCase())
    const graves = suyas.filter((l) => l.level === 'error').length, avisos = suyas.filter((l) => l.level === 'warn').length
    const serie = dias30(porDia?.[a.clave])
    return { ...a, serie, hoy: serie.at(-1), total: conteos?.[a.clave] ?? 0, ultimo: suyas.at(-1)?.ts, salud: graves ? 'down' : avisos ? 'degraded' : 'operational', graves, avisos }
  }), [lista, porDia, conteos]) // eslint-disable-line react-hooks/exhaustive-deps
  // Cinco, y lo demás en la bitácora (que está al lado): con ocho hacía falta una caja con
  // su propio desplazamiento dentro de una columna que ya se desplaza, y eso es justo lo que
  // se siente mal al rodar la rueda encima: no sabes a cuál de los dos le estás hablando.

  // 1–6 filtran por ámbito; Esc quita el filtro (como el «1–9» de la consola de devl).
  const raiz = useRef(null)
  useEffect(() => {
    const k = (e) => {
      if (e.target.closest?.('input, textarea, [contenteditable]')) return
      const n = Number(e.key)
      if (n >= 1 && n <= PROPIOS.length) setAmbito((x) => (x === PROPIOS[n - 1].clave ? 'todo' : PROPIOS[n - 1].clave))
      else if (e.key === 'Escape' && ambito !== 'todo') setAmbito('todo')
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [ambito, setAmbito])
  const max = Math.max(1, ...filas.flatMap((f) => f.serie))

  return (
    <div ref={raiz} className={cn('@container grid grid-cols-[minmax(0,1fr)] gap-3', !lateral && '@4xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]')}>
      {/* Los ámbitos, como los servicios de la consola */}
      <section aria-label="Ámbitos" className={cn('overflow-hidden rounded-xl border bg-card', !lateral && '@4xl:row-span-2')}>
        <div className="flex items-center border-b">
          <DripTabs orientation="horizontal" aria-label="Qué mirar de la bitácora" value={panel} onValueChange={setPanel}
            className="min-w-0 flex-1 rounded-none border-0 bg-transparent shadow-none"
            items={[
              { value: 'ambitos', icon: <Layers2Icon className="size-3.5" />, label: 'Ámbitos' },
              { value: 'atencion', icon: atencion.length ? <SirenIcon className="size-3.5" /> : <CheckIcon className="size-3.5" />, label: <span className="flex items-center gap-1.5">Atención<Cuenta n={ventanas?.atencion} tono={atencion.length ? 'aviso' : 'calma'} /></span> },
              { value: 'cambios', icon: <GitCommitHorizontalIcon className="size-3.5" />, label: <span className="flex items-center gap-1.5">Cambios<Cuenta n={ventanas?.cambios} /></span> },
              { value: 'personas', icon: <UsersRoundIcon className="size-3.5" />, label: 'Personas' },
            ]} />
          <span className="me-3 shrink-0 text-muted-foreground" title="Solo lectura: nadie puede editar ni borrar la bitácora"><LockIcon aria-label="Solo lectura" className="size-3.5" /></span>
        </div>
        <div className="grid">
        <div className={cn('col-start-1 row-start-1 transition-[opacity,translate] duration-200 ease-out', panel !== 'ambitos' && 'pointer-events-none invisible translate-y-1 opacity-0')} aria-hidden={panel !== 'ambitos'}>
        <div aria-hidden className={cn('hidden h-8 items-center gap-4 border-b bg-muted/40 px-3 text-[11px] text-muted-foreground', !lateral && '@xl:flex')}>
          <span className="min-w-0 flex-1">Ámbito</span><span className="w-32 @4xl:w-40">últimos 30 días</span><span className="w-12 text-right">hoy</span><span className="w-16 text-right">en total</span><span className="w-24 text-right">el último</span>
        </div>
        <div role="listbox" aria-label="Ámbitos" className="flex flex-col divide-y">
          {filas.map((f, i) => {
            const on = ambito === f.clave, calma = f.salud === 'operational'
            return (
              <button key={f.clave} type="button" role="option" aria-selected={on} onClick={() => setAmbito((x) => (x === f.clave ? 'todo' : f.clave))}
                className={cn('relative flex min-w-0 items-center gap-3 px-3 text-left', lateral ? 'py-1.5' : 'h-11 gap-4', ' outline-none transition-[background-color,opacity] duration-150 focus-visible:bg-accent/60', on ? 'bg-accent/70' : 'hover:bg-accent/40', ambito !== 'todo' && !on && 'opacity-50')}>
                {on && <motion.span layoutId="ambito-riel" className="absolute inset-y-0 left-0 w-0.5 bg-foreground" transition={resortes.vivo} />}
                <span className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="relative flex size-2 shrink-0">
                    {!calma && <span className={cn('absolute inset-0 rounded-full opacity-60 motion-safe:animate-ping', f.salud === 'down' ? 'bg-destructive' : 'bg-warning')} />}
                    <span className={cn('relative size-2 rounded-full', calma ? 'bg-success' : f.salud === 'down' ? 'bg-destructive' : 'bg-warning')} />
                  </span>
                  <span className="grid min-w-0"><span className="truncate font-medium">{f.label}</span>{lateral && <small className="truncate text-muted-foreground text-xs">{f.ultimo ? `el último ${haceCuanto(f.ultimo)}` : `${f.total.toLocaleString('es-MX')} en total`}</small>}</span>
                  {!calma && <span className={cn('shrink-0 text-xs', f.salud === 'down' ? 'text-destructive-foreground' : 'text-warning-foreground')}>{f.graves ? `${f.graves} grave${f.graves > 1 ? 's' : ''}` : `${f.avisos} aviso${f.avisos > 1 ? 's' : ''}`}</span>}
                  {!lateral && <Kbd className="ms-auto hidden @md:inline-flex @xl:hidden @3xl:inline-flex">{i + 1}</Kbd>}
                </span>
                <span className={cn('shrink-0', lateral ? 'w-20' : 'hidden w-32 @xl:block @4xl:w-40')}><Sparkline values={f.serie} health={f.salud} max={max} /></span>
                <span className="w-12 shrink-0 text-right font-medium tabular-nums">{f.hoy.toLocaleString('es-MX')}</span>
                {!lateral && <span className="hidden w-16 shrink-0 text-right text-muted-foreground tabular-nums @md:block">{f.total.toLocaleString('es-MX')}</span>}
                {!lateral && <span className="hidden w-24 shrink-0 truncate text-right text-muted-foreground text-xs @xl:block">{f.ultimo ? haceCuanto(f.ultimo) : '—'}</span>}
              </button>
            )
          })}
        </div>
        {ambito !== 'todo' && (
          <button type="button" onClick={() => setAmbito('todo')} className="flex w-full items-center gap-2 border-t px-3 py-2 text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:bg-accent/60">
            Ver todos los ámbitos <Kbd className="ms-auto">Esc</Kbd>
          </button>
        )}
        </div>
        <Panel visible={panel === 'atencion'} vacio="Ningún acceso fallido, baja ni borrado entre lo último. Si pasa algo, aparece aquí primero."
          lineas={atencion} pie={ventanas?.atencion ? { texto: `Ver las ${ventanas.atencion.toLocaleString('es-MX')} en la terminal`, ir: () => onVentana?.('atencion') } : null} />
        <Panel visible={panel === 'cambios'} vacio="Nadie ha tocado el catálogo, las cuentas ni las reglas del cálculo entre lo último."
          lineas={cambios} pie={ventanas?.cambios ? { texto: `Ver los ${ventanas.cambios.toLocaleString('es-MX')} en la terminal`, ir: () => onVentana?.('cambios') } : null} />
        <div className={cn('col-start-1 row-start-1 flex flex-col transition-[opacity,translate] duration-200 ease-out', panel !== 'personas' && 'pointer-events-none invisible translate-y-1 opacity-0')} aria-hidden={panel !== 'personas'}>
          <ol className="flex flex-col divide-y">
            {personas.map((p) => (
              <li key={p.quien}>
                <button type="button" onClick={() => onBuscar?.(p.quien)} title={`Buscar a ${p.quien} en toda la bitácora`}
                  className="group flex w-full min-w-0 items-center gap-3 px-3 py-1.5 text-left outline-none transition-colors hover:bg-accent/40 focus-visible:bg-accent/60">
                  <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-muted font-medium text-[11px]">{iniciales(p.quien)}</span>
                  <span className="grid min-w-0 flex-1"><span className="truncate font-medium text-sm">{p.quien}</span><small className="truncate text-muted-foreground text-xs">el último {haceCuanto(p.ultimo)}</small></span>
                  {p.avisos > 0 && <span className="shrink-0 text-warning-foreground text-xs">{p.avisos} {p.avisos === 1 ? 'aviso' : 'avisos'}</span>}
                  <span className="w-10 shrink-0 text-right font-medium tabular-nums">{p.n}</span>
                  <SearchIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
                </button>
              </li>
            ))}
          </ol>
          <p className="mt-auto border-t px-3 py-2 text-muted-foreground text-xs">De los últimos {lista.length.toLocaleString('es-MX')} movimientos. Toca a alguien para buscarlo en toda la bitácora.</p>
        </div>
        </div>
      </section>
    </div>
  )
}

/** La cuenta de una pestaña (total REAL del servidor, no lo cargado). */
function Cuenta({ n, tono }) {
  if (n == null) return null
  return <span className={cn('rounded-full px-1.5 text-[11px] tabular-nums', tono === 'aviso' ? 'bg-warning/12 text-warning-foreground' : tono === 'calma' ? 'bg-success/10 text-success-foreground' : 'bg-muted text-muted-foreground')}>{n > 999 ? `${Math.floor(n / 1000)} mil` : n}</span>
}

/** Atención o Cambios: lo último (seis), y el paso a su ventana entera en la terminal. */
function Panel({ visible, lineas, vacio, pie }) {
  return (
    <div className={cn('col-start-1 row-start-1 flex flex-col transition-[opacity,translate] duration-200 ease-out', !visible && 'pointer-events-none invisible translate-y-1 opacity-0')} aria-hidden={!visible}>
      {lineas.length === 0 ? <p className="px-3 py-4 text-muted-foreground text-sm">{vacio}</p> : (
        <ol className="flex flex-col divide-y">
          {lineas.map((l) => (
            <li key={l.id} className="flex min-w-0 items-center gap-3 px-3 py-2">
              <span className={cn('size-2 shrink-0 rounded-full', PUNTO[l.level])} />
              <span className="grid min-w-0 flex-1"><span className="truncate text-sm" title={l.message}>{l.message}</span><small className="truncate text-muted-foreground text-xs">{l.service}</small></span>
              <span className="shrink-0 text-muted-foreground text-xs tabular-nums">{hoyEs(l.ts) ? hora(l.ts) : new Date(l.ts).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}</span>
            </li>
          ))}
        </ol>
      )}
      {pie && (
        <button type="button" onClick={pie.ir} className="group mt-auto flex items-center gap-2 border-t px-3 py-2 text-left font-medium text-xs outline-none transition-colors hover:bg-accent/40 focus-visible:bg-accent/60">
          {pie.texto}<ArrowRightIcon aria-hidden className="size-3.5 transition-transform group-hover:translate-x-0.5" />
        </button>
      )}
    </div>
  )
}

const hoyEs = (ts) => new Date(ts).toDateString() === new Date().toDateString()
