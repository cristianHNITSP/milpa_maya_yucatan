import { useCallback, useEffect, useRef, useState } from 'react'
import { Popover } from '@base-ui/react/popover'
import { CheckIcon, ChevronsUpDownIcon, SproutIcon, UserRoundIcon } from 'lucide-react'
import { ConnectorSearch } from '@/components/devl/connector-search'
import { Hoja } from '@/simdes/Ficha'
import { apiFetch } from '@/lib/apiCliente'
import { cn } from '@/lib/utils'

/**
 * Con qué parcela probar (parámetros del cálculo y Kc de un cultivo): la de CUALQUIER persona, no
 * solo las tuyas, que el equipo técnico casi nunca tiene. Es el buscador de devl (ConnectorSearch)
 * contra el servidor: por nombre de la parcela, de su dueño o del municipio, sin importar acentos,
 * y agrupado en «Tuyas» y «De otras personas», cada una con su dueño, su lugar y sus kWp.
 * En escritorio se abre flotante bajo el botón; en el teléfono, en una hoja a pantalla.
 *
 * `elegida`: la fila del servidor. Si llega null, se elige sola la primera que da el servidor
 * (tuyas primero, la más reciente) y se avisa con `onElegir`: el botón siempre dice CON QUÉ
 * parcela se está probando, en vez de un «la tuya más reciente» que no dice cuál.
 */
const POPUP = 'w-[min(440px,calc(100vw-1.5rem))] origin-(--transform-origin) overflow-hidden rounded-2xl border bg-popover text-popover-foreground shadow-lg/5 outline-none transition-[scale,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] data-ending-style:scale-[0.97] data-starting-style:scale-[0.96] data-ending-style:opacity-0 data-starting-style:opacity-0'

const lugarDe = (p) => [p.municipio, p.estado].filter(Boolean).join(', ')
const deFila = (p) => ({
  id: `p:${p.id}`, tipo: 'parcela', name: p.nombre, icon: p.es_mia ? SproutIcon : UserRoundIcon, tone: p.kwp != null ? 'success' : 'warning', datos: p,
  category: [p.es_mia ? null : p.propietario, lugarDe(p), p.cultivos?.slice(0, 2).join(' y ')].filter(Boolean).join(', '),
})

export function ElegirParcela({ elegida, onElegir, onVacia, cultivoId = null, movil = false, etiqueta = 'Probar con' }) {
  const [abierto, setAbierto] = useState(false)
  // Cuántas hay en total para lo buscado (el servidor da 30 por vez): el pie lo dice.
  const total = useRef(null)
  const buscar = useCallback(async (q) => {
    const p = new URLSearchParams({ por_pagina: '30' })
    if (q) p.set('q', q.slice(0, 80))
    if (cultivoId) p.set('cultivo_id', String(cultivoId))
    const r = await apiFetch(`/api/calculos/parametros/parcelas?${p}`).catch(() => ({ parcelas: [], meta: null }))
    total.current = r.meta?.total ?? null
    return (r.parcelas ?? []).map(deFila)
  }, [cultivoId])
  // La primera página se pide al montar: el panel abre ya lleno, sin esperar ni parpadear.
  const [semilla, setSemilla] = useState(null)
  useEffect(() => {
    let vivo = true
    setSemilla(null)
    buscar('').then((r) => { if (vivo) setSemilla(r) })
    return () => { vivo = false }
  }, [buscar])
  // Sin elegida: la primera (tuya y más reciente si tienes; si no, la más reciente de quien sea).
  useEffect(() => { if (!elegida && semilla?.length) onElegir(semilla[0].datos) }, [semilla]) // eslint-disable-line react-hooks/exhaustive-deps
  // Ni una sembrada de nadie: quien la usa lo dice (sin parcela no hay qué simular).
  useEffect(() => { if (semilla && !semilla.length) onVacia?.() }, [semilla]) // eslint-disable-line react-hooks/exhaustive-deps
  const esLaElegida = (i) => elegida?.id === i.datos?.id
  const marca = (i) => esLaElegida(i) && <CheckIcon aria-label="La que estás probando" className="size-4 text-primary" />
  const grupos = useCallback((hits) => [
    { label: 'Tuyas', items: hits.filter((i) => i.datos?.es_mia) },
    { label: 'De otras personas', items: hits.filter((i) => i.tipo === 'parcela' && !i.datos.es_mia) },
  ], [])
  const elegir = (item) => {
    if (!item) return
    onElegir(item.datos)
    setAbierto(false)
  }
  const buscador = (
    <ConnectorSearch key={semilla ? 'lista' : 'cargando'} connectors={semilla ?? undefined}
      className="max-w-none rounded-none border-0 bg-transparent shadow-none" sinPie={movil} sinLayout
      buscar={buscar} grupos={grupos} alAbrir={elegir} renderDetalle={() => null}
      renderMeta={(i) => (
        <span className="flex items-center gap-2">
          {i.tipo === 'parcela' && <span className={cn('text-xs tabular-nums', i.datos.kwp != null ? 'text-muted-foreground' : 'text-warning-foreground')}>{i.datos.kwp != null ? `${i.datos.kwp.toLocaleString('es-MX', { maximumFractionDigits: 2 })} kWp` : 'sin calcular'}</span>}
          {marca(i)}
        </span>
      )}
      textos={{
        raiz: 'Parcelas', buscar: 'Parcela, dueño o municipio', mover: 'Moverse', abrir: 'Probar con esta',
        vacio: (q) => `Ninguna parcela con «${q}»`, vacioNota: 'Prueba con el nombre de la persona o del municipio.',
        contador: () => { const t = total.current; return t == null ? '' : t > 30 ? `30 de ${t}, escribe para acotar` : `${t} ${t === 1 ? 'parcela' : 'parcelas'}` },
      }} />
  )
  const kwp = elegida?.kwp != null ? `${elegida.kwp.toLocaleString('es-MX', { maximumFractionDigits: 2 })} kWp` : null
  const boton = elegida ? (
    <>
      <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-lg', elegida.es_mia ? 'bg-primary/10 text-primary' : 'bg-muted font-medium text-[11px] text-muted-foreground')}>
        {elegida.es_mia ? <SproutIcon className="size-4" /> : (elegida.propietario ?? '?').split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase()}
      </span>
      <span className="grid min-w-0 flex-1 text-left leading-tight">
        <span className="truncate font-medium text-sm">{elegida.nombre}</span>
        <small className="truncate text-muted-foreground text-xs">{[elegida.es_mia ? 'Tuya' : elegida.propietario, lugarDe(elegida), elegida.cultivos?.[0]].filter(Boolean).join(', ')}</small>
      </span>
      {kwp && <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-muted-foreground text-xs tabular-nums max-[420px]:hidden">{kwp}</span>}
      <span className="flex shrink-0 items-center gap-1 text-muted-foreground text-xs transition-colors group-hover:text-foreground">Cambiar<ChevronsUpDownIcon className="size-3.5" /></span>
    </>
  ) : (
    <>
      <span aria-hidden className="size-9 shrink-0 animate-pulse rounded-lg bg-muted" />
      <span className="grid flex-1 gap-1.5"><span className="h-3 w-32 animate-pulse rounded bg-muted" /><span className="h-2.5 w-48 animate-pulse rounded bg-muted/70" /></span>
    </>
  )
  const claseBoton = 'group flex min-h-12 w-full min-w-0 max-w-md items-center gap-3 rounded-xl border bg-card px-2 py-1.5 pe-3 text-left shadow-xs/5 outline-none transition-[background-color,border-color,box-shadow] hover:border-ring/40 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:border-ring/50 data-[popup-open]:bg-accent/40'

  return (
    <div className="grid gap-1.5 px-1">
      <span className="text-muted-foreground text-xs">{etiqueta}</span>
      {movil ? (
        <>
          <button type="button" className={claseBoton} disabled={!elegida} onClick={() => setAbierto(true)}>{boton}</button>
          <Hoja abierta={abierto} onCerrar={() => setAbierto(false)} titulo="Con qué parcela probar" nota="Tuyas o de cualquier persona. Nada se guarda.">
            {buscador}
          </Hoja>
        </>
      ) : (
        <Popover.Root open={abierto} onOpenChange={setAbierto}>
          <Popover.Trigger className={claseBoton} disabled={!elegida}>{boton}</Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner align="start" className="z-50" collisionPadding={16} sideOffset={8}>
              <Popover.Popup className={POPUP}>
                <Popover.Title className="sr-only">Con qué parcela probar</Popover.Title>
                {buscador}
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}
    </div>
  )
}
