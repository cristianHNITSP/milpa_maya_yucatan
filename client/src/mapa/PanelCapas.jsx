import { useEffect, useId, useState } from 'react'
import { motion } from 'motion/react'
import { cn } from '@/lib/utils'
import { resortes } from '@/lib/resortes'
import { apiFetch } from '@/lib/apiCliente'
import { SkeletonSweep, SkeletonSweepBlock } from '@/components/devl/skeleton-sweep'
import { HAY_WEBGL } from '@/mapa/webgl'
import { BASES, useVista } from '@/mapa/vista'
import { DIMENSIONES, NOMBRES_MES, mesDe } from '@/mapa/clima'
import { QueVer } from '@/mapa/QueVer'

const DIM_CLIMA = ['et0', 'precipitacion', 'irradiacion', 'evaporacion', 'aptitud']

// La lluvia media de cada mes en el municipio del perfil (la misma serie que «Mi resumen»), una vez por visita.
// Sin municipio (ni en el perfil ni en sus parcelas) o sin red: null, y el selector queda sin barras. `lluviaLista` deja el valor ya traído
// para que, al volver a abrir el panel, nazca con sus barras (sin pasar otra vez por el esqueleto).
let lluviaPedida = null
let lluviaLista // undefined = aún no se sabe
// Sin municipio en el perfil (el servidor contesta 400: pasa con invitados) se usa el de su primera parcela, como «Mi resumen».
const delPrimeraParcela = (e) => {
  if (e?.status !== 400) throw e
  return apiFetch('/api/gis/parcelas').then((ps) => {
    const id = ps?.parcelas?.find((p) => p.municipio_id)?.municipio_id
    if (!id) throw e
    return apiFetch(`/api/calculos/clima-municipio?municipio_id=${id}`)
  })
}
const pedirLluvia = () => (lluviaPedida ??= apiFetch('/api/calculos/clima-municipio').catch(delPrimeraParcela)
  .then((r) => (r?.meses?.length === 12 ? { donde: r.municipio, mm: r.meses.map((m) => m.precipitacion_mm) } : null))
  .catch(() => { lluviaPedida = null; return null })
  .then((l) => { lluviaLista = l; return l }))
// Lo que mide el esqueleto mientras carga: una curva neutra, no una temporada inventada.
const ALTO_ESQUELETO = [0.38, 0.32, 0.3, 0.36, 0.5, 0.7, 0.62, 0.66, 0.74, 0.6, 0.44, 0.36]

/**
 * El mes de los datos: la lluvia del cielo y las capas mensuales del clima responden a él. Antes eran 12 píldoras
 * iguales; ahora cada mes es una barra con su lluvia media, para ver la temporada seca y la de lluvias antes de elegir.
 * Sin saltos (pedido): el alto de las barras está reservado desde el principio, mientras llegan se ve un esqueleto
 * que barre y cada barra CRECE a su alto; sin datos el hueco se pliega suave; la línea de abajo es siempre de un renglón.
 */
/** La lluvia media de cada mes del municipio (`{ donde, mm: [12] }` o null), la misma que «Mes de los datos». */
export function useLluviaMensual() {
  const [lluvia, setLluvia] = useState(lluviaLista)
  useEffect(() => { let vivo = true; pedirLluvia().then((l) => vivo && setLluvia(l)); return () => { vivo = false } }, [])
  return lluvia
}

export function MesDeLosDatos({ mes, mesActivo, hoy, fijarVista }) {
  const [lluvia, setLluvia] = useState(lluviaLista)
  const idResalte = useId() // el panel vive a la vez en el mapa y en el asistente: cada uno su resalte
  // Si falla (sesión que aún no se asienta, red floja del teléfono) se intenta una vez más a los 4 s, sin tocar la pantalla mientras tanto.
  useEffect(() => {
    let vivo = true, t
    pedirLluvia().then((l) => { if (!vivo) return; setLluvia(l); if (!l) t = setTimeout(() => pedirLluvia().then((l2) => vivo && l2 && setLluvia(l2)), 4000) })
    return () => { vivo = false; clearTimeout(t) }
  }, [])
  // Sin municipio (lluvia null) las barras siguen ahí, vacías: solo el contorno, con la forma típica del año.
  // Antes cambiaba a casillas con borde y se veía apretado; ahora es el mismo selector con o sin datos.
  const cargando = lluvia === undefined, sinDatos = lluvia === null, conBarras = true
  const tope = lluvia ? Math.max(...lluvia.mm, 1) : 1
  const elegir = (m) => fijarVista({ mes: m === hoy ? null : m })
  // Flechas del teclado entre meses (es un grupo de radio: una sola parada de tabulador).
  const teclas = (e) => {
    const paso = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!paso) return
    e.preventDefault()
    const m = ((mesActivo - 1 + paso + 12) % 12) + 1
    elegir(m)
    e.currentTarget.querySelector(`[data-mes="${m}"]`)?.focus()
  }
  const mmActivo = lluvia?.mm[mesActivo - 1]
  return (
    <div className="@container grid gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[0.6875rem] text-muted-foreground">Mes de los datos</span>
        {mes != null && mes !== hoy && <button type="button" onClick={() => fijarVista({ mes: null })} className="text-primary text-xs hover:underline">Volver a {NOMBRES_MES[hoy - 1].toLowerCase()}</button>}
      </div>
      <div className="relative">
        {/* El esqueleto va ENCIMA del hueco de las barras (no envuelve los botones: es un «status» que carga). */}
        {cargando && (
          <SkeletonSweep className="pointer-events-none absolute inset-x-0 top-1 grid h-10 grid-cols-12">
            {ALTO_ESQUELETO.map((a, i) => (
              <span key={i} className="flex items-end justify-center"><SkeletonSweepBlock className="w-[58%] rounded-none rounded-t-[3px]" style={{ height: `${a * 100}%` }} /></span>
            ))}
          </SkeletonSweep>
        )}
        <div role="radiogroup" aria-label="Mes de los datos" onKeyDown={teclas} className="grid grid-cols-12">
          {NOMBRES_MES.map((n, i) => {
            const m = i + 1, activo = mesActivo === m, mm = lluvia?.mm[i]
            return (
              <button key={n} type="button" role="radio" aria-checked={activo} tabIndex={activo ? 0 : -1} data-mes={m} onClick={() => elegir(m)}
                aria-label={mm != null ? `${n}, ${Math.round(mm)} mm de lluvia` : n} title={mm != null ? `${n}: ${Math.round(mm)} mm` : n}
                className={cn('group relative grid touch-manipulation justify-items-center gap-1 rounded-lg px-0 outline-none focus-visible:ring-2 focus-visible:ring-ring', conBarras ? 'pt-1 pb-0.5' : cn('pt-2.5 pb-1.5 transition-colors', !activo && 'bg-card/70 ring-1 ring-border hover:bg-accent'))}>
                {activo && <motion.span layoutId={`mes-${idResalte}`} aria-hidden="true" className="absolute inset-0 rounded-lg bg-primary/12 ring-1 ring-primary/35" transition={resortes.vivo} />}
                {/* El hueco: reservado mientras carga, se pliega suave si no hay datos. */}
                <span aria-hidden="true" className="relative flex w-full items-end justify-center overflow-hidden transition-[height] duration-300 ease-out" style={{ height: conBarras ? '2.5rem' : 0 }}>
                  <span className={cn('w-[58%] rounded-t-[3px] transition-[height,background-color] duration-500 ease-out',
                    sinDatos ? cn('border border-b-0 border-dashed bg-transparent', activo ? 'border-[var(--agua)]' : 'border-[var(--agua)]/45 group-hover:border-[var(--agua)]/80')
                      : activo ? 'bg-[var(--agua)]' : 'bg-[var(--agua)]/30 group-hover:bg-[var(--agua)]/55 dark:bg-[var(--agua)]/50 dark:group-hover:bg-[var(--agua)]/70')}
                    style={{ height: mm != null ? `${Math.max(8, (mm / tope) * 100)}%` : sinDatos ? `${ALTO_ESQUELETO[i] * 100}%` : 0 }} />
                </span>
                {/* Tres letras si la columna las aguanta; si no (panel angosto o letra grande), la inicial: el mes elegido se lee completo abajo. */}
                <span className={cn('relative text-[0.6875rem] leading-none', activo ? 'font-semibold text-primary' : 'text-muted-foreground group-hover:text-foreground')}>
                  <span className="hidden @[18rem]:inline">{n.slice(0, 3)}</span><span className="@[18rem]:hidden">{n[0]}</span>
                </span>
                <span aria-hidden="true" className={cn('relative size-1 rounded-full', m === hoy ? 'bg-primary/70' : 'bg-transparent')} />
              </button>
            )
          })}
        </div>
      </div>
      {/* Siempre DOS renglones de alto (en el teléfono la frase con los milímetros no cabe en uno): no cambia
          de alto al llegar los datos ni al cambiar de mes. */}
      <div className="flex min-h-[2.5em] min-w-0 items-start gap-1 text-[0.6875rem] text-muted-foreground leading-[1.25]" aria-live="polite">
        <span className="line-clamp-2" title={lluvia?.donde ? `Lluvia media en ${lluvia.donde}` : undefined}>
          {NOMBRES_MES[mesActivo - 1]}{mmActivo != null ? `: ${Math.round(mmActivo)} mm de lluvia media${lluvia.donde ? ` en ${lluvia.donde}` : ''}` : ''}{mesActivo === hoy ? ' (este mes)' : ''}
          {sinDatos && '. La lluvia de cada mes aparece cuando tu perfil tiene municipio.'}
        </span>
        {cargando && <SkeletonSweep className="mt-0.5 shrink-0"><SkeletonSweepBlock className="h-2.5 w-16" /></SkeletonSweep>}
      </div>
    </div>
  )
}

export function PanelCapas({ ocultar = [] }) {
  const [{ capa, datos, grupos, mes }, fijarVista] = useVista()
  const mesActivo = mesDe({ mes }), hoy = new Date().getMonth() + 1
  const setGrupos = (g) => fijarVista({ grupos: g })
  const alternarDato = (id) => fijarVista({ datos: (ds) => (ds.includes(id) ? ds.filter((x) => x !== id) : [...ds, id]) })
  return (
    <div className="grid gap-3 p-3">
      <div role="radiogroup" aria-label="Mapa base" className="grid grid-cols-3 gap-1.5">
        {BASES.map((b) => (
          <button key={b.value} type="button" role="radio" aria-checked={capa === b.value} onClick={() => fijarVista({ capa: b.value })}
            className={cn('grid gap-1 rounded-xl border p-1.5 text-left transition-[border-color,box-shadow]', capa === b.value ? 'border-primary ring-2 ring-primary/20' : 'hover:border-foreground/20')}>
            <span className="block aspect-[2/1] rounded-lg" style={{ background: b.muestra }} />
            <span className="px-0.5 font-medium text-xs">{b.label}</span>
            <span className="px-0.5 text-[10.5px] text-muted-foreground leading-tight">{b.nota}</span>
          </button>
        ))}
      </div>
      {/* Datos del estado: VARIOS a la vez y sobre cualquier base. El primero que se elige
          se pinta (1); los demás se leen en la tarjeta del punto. El mapa básico no los pinta. */}
      {HAY_WEBGL && <div className="grid gap-2 border-t pt-2.5">
        <div className="flex items-baseline justify-between gap-2"><span className="text-muted-foreground text-xs">Datos del estado</span>
          {datos.length > 0 && <button type="button" onClick={() => fijarVista({ datos: [] })} className="text-primary text-xs hover:underline">Quitar todos</button>}</div>
        {[['Clima', DIMENSIONES.filter((d) => DIM_CLIMA.includes(d.id))], ['Suelo y agua', DIMENSIONES.filter((d) => !DIM_CLIMA.includes(d.id))]].map(([titulo, lista]) => (
          <div key={titulo} className="grid gap-1">
            <span className="text-[11px] text-muted-foreground">{titulo}</span>
            <div className="flex flex-wrap gap-1.5">
              {lista.map((d) => {
                const k = datos.indexOf(d.id)
                return (
                  <motion.button key={d.id} type="button" aria-pressed={k >= 0} onClick={() => alternarDato(d.id)} whileTap={{ scale: 0.92 }} transition={{ type: 'spring', stiffness: 700, damping: 30 }}
                    title={k === 0 ? 'Este se pinta en el mapa' : k > 0 ? 'Se lee en la tarjeta del punto' : undefined}
                    className={cn('flex h-8 items-center gap-1.5 rounded-full px-3 font-medium text-xs transition-colors', k === 0 ? 'bg-primary text-primary-foreground' : k > 0 ? 'bg-primary/14 text-primary ring-1 ring-primary/30' : 'bg-muted text-muted-foreground hover:bg-accent hover:text-foreground')}>
                    <span className="size-2 shrink-0 rounded-full" style={{ background: `linear-gradient(90deg, ${d.stops[1]}, ${d.stops[3]})` }} />
                    {d.corto}
                    {k >= 0 && <span className={cn('grid size-4 place-items-center rounded-full text-[10px] tabular-nums', k === 0 ? 'bg-primary-foreground/20' : 'bg-primary/15')}>{k + 1}</span>}
                  </motion.button>
                )
              })}
            </div>
          </div>
        ))}
        <MesDeLosDatos mes={mes} mesActivo={mesActivo} hoy={hoy} fijarVista={fijarVista} />
        {datos.length > 1 && <p className="text-[11px] text-muted-foreground">En el mapa se pinta el 1; toca un punto para leer los {datos.length}.</p>}
      </div>}
      {HAY_WEBGL && <QueVer capa={capa} grupos={grupos} setGrupos={setGrupos} ocultar={ocultar} />}
    </div>
  )
}
