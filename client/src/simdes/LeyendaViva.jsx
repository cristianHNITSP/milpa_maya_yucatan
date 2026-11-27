import { useEffect, useMemo, useRef, useState } from 'react'
import { useReducedMotion } from 'motion/react'
import { ChevronUpIcon, CopyrightIcon, ChevronRightIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { DIMENSIONES, NOMBRES_MES } from '@/mapa/clima'
import { candidatas, datoPintado, filasVisibles, resumir, suscribirLeyenda } from '@/mapa/leyendaVisible'

// La leyenda de «lo que se ve»: dice solo lo que HAY en pantalla (por zoom y por lo dibujado), abajo a la izquierda.
// Se recalcula al terminar de mover (`moveend`) y cuando el mapa queda quieto (`idle`), con antirrebote; nunca en `move`.
// Plegada es una pastilla «Leyenda (N)» y lo recuerda en este aparato. En reposo no hace nada.
const GUARDA = 'simdes:leyenda-plegada'
const MAX_FILAS = 4
const leerPlegada = (movil) => { try { const v = localStorage.getItem(GUARDA); return v == null ? movil : v === '1' } catch { return movil } }
const guardarPlegada = (v) => { try { localStorage.setItem(GUARDA, v ? '1' : '0') } catch { /* solo esta visita */ } }
const igual = (a, b) => a.size === b.size && [...a].every((x) => b.has(x))
const num = (v, d = 0) => Number(v).toLocaleString('es-MX', { maximumFractionDigits: d })

function Muestra({ color, forma }) {
  return (
    <span aria-hidden className={cn('shrink-0', forma === 'linea' ? 'h-1.5 w-5 rounded-full ring-1 ring-foreground/25' : forma === 'guiones' ? 'h-0 w-5 border-t-2 border-dashed' : forma === 'punto' ? 'size-3 rounded-full ring-1 ring-foreground/25' : 'size-4 rounded-md ring-1 ring-foreground/25')}
      style={forma === 'guiones' ? { borderColor: color } : { background: color }} />
  )
}

function Dato({ d }) {
  return (
    <section aria-label="Lo que se pinta en el mapa" className="grid gap-1.5 rounded-xl border bg-background p-2.5 dark:bg-input/16">
      <div className="flex items-baseline justify-between gap-2">
        <b className="min-w-0 truncate font-semibold text-xs">{d.label}</b>
        {d.mensual && d.mes != null && <span className="shrink-0 text-[0.6875rem] text-muted-foreground">{NOMBRES_MES[d.mes - 1]}</span>}
      </div>
      <span aria-hidden className="block h-2.5 rounded-full" style={{ background: `linear-gradient(to right, ${d.stops.join(', ')})` }} />
      <div className="flex justify-between gap-2 text-[0.6875rem] text-muted-foreground tabular-nums">
        {d.estado === 'error' ? <span className="text-destructive-foreground">No se pudo traer: {d.error}</span>
          : d.estado === 'cargando' ? <span>Pintando el estado…</span>
            : d.min != null ? <><span>{num(d.min, d.d)} {d.unidad}</span><span>{num(d.max, d.d)} {d.unidad}</span></>
              : <span>{d.unidad}</span>}
      </div>
      {d.otros > 0 && <p className="text-[0.6875rem] text-muted-foreground">{d.otros === 1 ? 'Otro dato se lee' : `Otros ${d.otros} datos se leen`} en la tarjeta del punto.</p>}
    </section>
  )
}

/**
 * `mapa()`: el MapLibre (o null: aún no nace). `vivo`: el mapa está montado. `basico`: sin WebGL, solo parcelas y la base.
 * `enBase(grupoId, base)`: la regla de estilo.js. `clima`: lo que dijo el mapa al pintar el dato (o null).
 */
export function LeyendaViva({ mapa, vivo, basico = false, movil = false, base, grupos, datos, clima, mes, parcelas, enBase, onCreditos, className }) {
  const calma = useReducedMotion()
  const [plegada, setPlegada] = useState(() => leerPlegada(movil))
  const [todas, setTodas] = useState(false)
  const [abiertaVacia, setAbiertaVacia] = useState(false) // la abrió a mano estando vacía
  const [dibujadas, setDibujadas] = useState(() => new Set())
  const [zoom, setZoom] = useState(10)
  const tiene = useMemo(() => ({ propuesta: (parcelas ?? []).some((p) => p.cifras), borrador: (parcelas ?? []).some((p) => !p.cifras) }), [parcelas])
  const ctx = useMemo(() => ({ base, grupos, zoom, tiene, enBase, basico }), [base, grupos, zoom, tiene, enBase, basico])
  const ctxRef = useRef(ctx)
  ctxRef.current = ctx

  // Lo dibujado: UNA consulta al mapa, solo sobre las capas candidatas, al terminar de mover (nunca en `move`).
  const calcular = useRef(() => {})
  calcular.current = () => {
    const m = mapa?.()
    if (!m?.getStyle?.()) return
    const z = m.getZoom()
    const cand = candidatas({ ...ctxRef.current, zoom: z }).filter((id) => m.getLayer(id))
    const hay = new Set()
    if (cand.length) { try { for (const f of m.queryRenderedFeatures({ layers: cand })) hay.add(f.layer.id) } catch { /* el mapa reacomoda íconos: la próxima vez */ } }
    if (import.meta.env.DEV) window.__leyendaCalculos = (window.__leyendaCalculos ?? 0) + 1 // el arnés cuenta cuántas veces se recalcula
    setZoom((a) => (Math.abs(a - z) < 0.01 ? a : z))
    setDibujadas((a) => (igual(a, hay) ? a : hay))
  }
  useEffect(() => {
    if (basico || !vivo) return undefined
    let soltar, t, intentos = 0, muerto = false
    const buscar = () => {
      const m = mapa?.()
      if (!m) { if (!muerto && intentos++ < 60) t = setTimeout(buscar, 250); return } // el mapa nace un poco después
      soltar = suscribirLeyenda(m, () => calcular.current())
      calcular.current()
    }
    buscar()
    return () => { muerto = true; clearTimeout(t); soltar?.() }
  }, [mapa, vivo, basico])
  // Al cambiar lo prendido el mapa se repinta y avisa con `idle`; aquí solo se vuelve a leer lo que ya está dibujado.
  useEffect(() => { if (!basico && vivo) calcular.current() }, [base, grupos, tiene, basico, vivo])

  const filas = useMemo(() => filasVisibles(ctx, dibujadas), [ctx, dibujadas])
  const dato = useMemo(() => (basico ? null : datoPintado(datos, clima, mes, DIMENSIONES)), [basico, datos, clima, mes])
  const { primeras, resto, mas } = resumir(filas, MAX_FILAS)
  const verFilas = todas ? filas : primeras
  const n = filas.length + (dato ? 1 : 0)
  // Sin nada que explicar (n = 0) no se abre sola flotando con «Acércate…»: queda la pastilla, y solo se despliega si la tocan.
  const vacia = n === 0 && !abiertaVacia
  const plegar = (v) => { setPlegada(v); guardarPlegada(v); setAbiertaVacia(!v && n === 0) }
  useEffect(() => { if (n > 0) setAbiertaVacia(false) }, [n])
  if (n === 0 && !onCreditos) return null

  // Una sola pieza: «Leyenda (N)» se queda donde está y lo de adentro se despliega ENCIMA de ella (crece hacia
  // arriba desde la esquina). Antes la pastilla desaparecía y aparecía otra caja más arriba, con otro título.
  const abierta = !plegada && !vacia
  const transicion = calma ? '' : 'transition-[width,grid-template-rows,border-radius] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]'
  return (
    <div className={cn('pointer-events-auto', className)}>
      <section aria-label="Leyenda del mapa"
        className={cn('grid overflow-hidden border bg-popover text-popover-foreground text-xs', transicion,
          abierta ? 'w-[min(18rem,calc(100vw-2.5rem))] grid-rows-[1fr_auto] rounded-2xl shadow-lg/10' : 'w-[8.25rem] grid-rows-[0fr_auto] rounded-[1rem] shadow-sm')}>
        <div id="leyenda-contenido" inert={!abierta} className="min-h-0 overflow-hidden">
          <div className={cn('grid gap-2 p-2.5 pb-1', !calma && 'transition-opacity duration-200', abierta ? 'opacity-100' : 'opacity-0')}>
            {dato && <Dato d={dato} />}
            {verFilas.length > 0 && (
              <ul className="grid gap-1">
                {verFilas.map((f) => <li key={f.id} className="flex min-w-0 items-center gap-2 rounded-lg bg-muted/50 px-2 py-1.5"><Muestra color={f.color} forma={f.forma} /><span className="truncate">{f.texto}</span></li>)}
              </ul>
            )}
            {mas > 0 && (
              <button type="button" aria-expanded={todas} onClick={() => setTodas((v) => !v)} className="h-7 rounded-full px-2 text-left font-medium text-primary outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
                {todas ? 'Ver menos' : `+${resto.length} más`}
              </button>
            )}
            {n === 0 && <p className="px-1 text-muted-foreground">Acércate o enciende capas para ver su leyenda.</p>}
            {onCreditos && (
              <button type="button" onClick={onCreditos} className="flex items-center gap-2 rounded-xl border bg-background px-2.5 py-2 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring dark:bg-input/16">
                <CopyrightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 font-medium">Créditos y fuentes</span>
                <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
              </button>
            )}
          </div>
        </div>
        <button type="button" aria-expanded={abierta} aria-controls="leyenda-contenido" onClick={() => plegar(abierta)}
          aria-label={abierta ? 'Plegar la leyenda' : `Ver la leyenda, ${n} ${n === 1 ? 'cosa' : 'cosas'}`}
          className="flex h-8 w-full items-center justify-between gap-2 whitespace-nowrap px-3 font-medium text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
          Leyenda ({n})
          <ChevronUpIcon aria-hidden className={cn('size-4 shrink-0 text-muted-foreground', !calma && 'transition-transform duration-300', abierta && 'rotate-180')} />
        </button>
      </section>
    </div>
  )
}
