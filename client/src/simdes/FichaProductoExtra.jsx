import { useCallback, useEffect, useState } from 'react'
import { CheckIcon, ExternalLinkIcon, FileTextIcon, HistoryIcon, SearchIcon, Undo2Icon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { LiquidSwitch } from '@/components/devl/liquid-switch'
import { cn } from '@/lib/utils'
import { avisoError, avisoInfo, avisoOk } from '@/lib/avisos'
import { confirmar } from '@/lib/confirmar'
import { RECURSOS, buscarMasTiendas, candidatosDeProducto, compararYAprobar, documentosDeProducto, listarVersiones, restaurarVersion, useAlCambiarCandidatos, useBusqueda } from '@/lib/catalogo'
import { RECURSOS_CATALOGO } from '@/lib/catalogoCampos'
import { Rele } from './BotTiendas'
import { VisorPdf } from './VisorPdf'

const mostrar = (v) => (v === true ? 'Sí' : v === false ? 'No' : v == null || v === '' ? '—' : typeof v === 'number' ? v.toLocaleString('es-MX', { maximumFractionDigits: 3 }) : String(v))
const fecha = (iso) => (iso ? new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const MOTIVO = { edicion: 'al editarla', baja: 'al mandarla a Eliminados', restauracion: 'al restaurar otra versión', aprobacion: 'al aprobar un candidato' }

/* ── Versiones: cada edición de la ficha queda archivada y se puede volver a ella ── */
/**
 * Los PDF del producto (los que trajo su candidato al aprobarse), en el mismo visor que Candidatos, y la
 * ficha del fabricante si solo hay enlace. Pedido: «un botón para ver sus PDF, pueden ser varios».
 */
export function DocumentosProducto({ recurso, producto }) {
  const [docs, setDocs] = useState(null)
  const [ver, setVer] = useState(false)
  useEffect(() => { documentosDeProducto(recurso, producto.id).then(setDocs, () => setDocs([])) }, [recurso, producto.id])
  const cerrar = useCallback(() => setVer(false), [])
  const enlace = producto.ficha_tecnica_url
  if (!docs || (!docs.length && !enlace)) return null
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2.5 text-sm">
      <FileTextIcon className="size-4 text-muted-foreground" />
      <span className="me-auto font-medium">Documentos del producto</span>
      {docs.length > 0 && <Button size="sm" variant="outline" onClick={() => setVer(true)}>Ver {docs.length === 1 ? 'el PDF' : `los ${docs.length} PDF`}</Button>}
      {enlace && <a href={enlace} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary text-xs hover:underline">Ficha del fabricante<ExternalLinkIcon className="size-3" /></a>}
      <VisorPdf abierta={ver} onCerrar={cerrar} documentos={docs} nombre={`${producto.marca ?? ''} ${producto.modelo ?? ''}`.trim()} />
    </div>
  )
}

export function VersionesProducto({ recurso, producto, alCambiar }) {
  const [abierto, setAbierto] = useState(false)
  const [versiones, setVersiones] = useState(null)
  const campos = RECURSOS_CATALOGO[recurso].campos
  useEffect(() => { if (abierto && !versiones) listarVersiones(recurso, producto.id).then(setVersiones, (err) => { setVersiones([]); avisoError(err, 'No se pudieron traer las versiones.') }) }, [abierto, versiones, recurso, producto.id])
  const igual = (c, a, b) => (c.tipo === 'toggle' ? Boolean(a) === Boolean(b) : (a ?? null) === (b ?? null))
  const diferencias = (v) => campos.filter((c) => c.tipo !== 'tabla' && !igual(c, v.datos?.[c.clave], producto[c.clave])).map((c) => ({ etiqueta: c.label.replace(/ \(.*\)$/, ''), antes: mostrar(producto[c.clave]), despues: mostrar(v.datos?.[c.clave]) }))
  const volver = async (v) => {
    const cambios = diferencias(v)
    if (!cambios.length) { avisoInfo('Esa versión es igual a la de ahora.'); return }
    const ok = await confirmar({ titulo: `¿Volver a la versión ${v.version}?`, descripcion: 'La ficha de ahora también queda archivada, así que esto se puede deshacer volviendo a ella.', confirmar: 'Volver a esta', riesgo: 'medio', cambios: cambios.slice(0, 8) })
    if (!ok) return
    try { await restaurarVersion(recurso, producto.id, v.version); avisoOk(`Ficha de vuelta a la versión ${v.version}.`); alCambiar?.({ cerrar: true }) } catch (err) { avisoError(err, 'No se pudo volver a esa versión.') }
  }
  return (
    <details className="group rounded-xl border" onToggle={(e) => setAbierto(e.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 font-medium text-sm [&::-webkit-details-marker]:hidden">
        <HistoryIcon className="size-4 text-muted-foreground" />Versiones anteriores de la ficha<span className="ms-auto font-normal text-muted-foreground text-xs">{versiones ? `${versiones.length}` : ''} <span className="inline-block transition-transform group-open:rotate-180">⌄</span></span>
      </summary>
      <div className="border-t p-3">
        {!versiones ? <p className="text-muted-foreground text-sm">Trayendo…</p> : !versiones.length ? <p className="text-muted-foreground text-sm">Nunca se ha editado: no hay versiones anteriores.</p> : (
          <ol className="grid gap-2">
            {[...versiones].sort((a, b) => b.version - a.version).map((v) => {
              const d = diferencias(v)
              return (
                <li key={v.version} className="grid gap-1.5 rounded-lg border p-2.5 text-sm">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <b className="font-medium">Versión {v.version}</b>
                    <span className="text-muted-foreground text-xs">{fecha(v.creado_en)}{MOTIVO[v.motivo] ? `, archivada ${MOTIVO[v.motivo]}` : ''}</span>
                    <Button size="xs" variant="outline" className="ms-auto" disabled={!d.length} onClick={() => volver(v)}><Undo2Icon />Volver a esta</Button>
                  </div>
                  {d.length ? (
                    <ul className="grid gap-0.5 font-mono text-xs">
                      {d.slice(0, 4).map((c) => <li key={c.etiqueta} className="truncate"><span className="text-muted-foreground">{c.etiqueta}:</span> {c.despues} <span className="text-muted-foreground">(hoy {c.antes})</span></li>)}
                      {d.length > 4 && <li className="text-muted-foreground">y {d.length - 4} cambios más</li>}
                    </ul>
                  ) : <p className="text-muted-foreground text-xs">Igual a la de ahora.</p>}
                </li>
              )
            })}
          </ol>
        )}
      </div>
    </details>
  )
}

/* ── Por revisar: lo que encontró «Buscar más tiendas» de ESTE producto, comparado lado a lado ──
   Cada renglón es un dato; se toca la celda cuyo valor se quiere quedar (por omisión, el de
   ahora). Cada hallazgo se suma como tienda o se descarta. Todo en una sola llamada. */
export function PorRevisarProducto({ recurso, producto, alCambiar }) {
  const clave = `${recurso}:${producto.id}`
  const b = useBusqueda(clave)
  const [cands, setCands] = useState(null)
  const [eleccion, setEleccion] = useState({}) // campo -> 'ahora' | id candidato
  const [sumar, setSumar] = useState({}) // id -> bool
  const [ocupado, setOcupado] = useState(false)
  const traer = useCallback(() => candidatosDeProducto(recurso, producto.id).then((c) => { setCands(c); setSumar(Object.fromEntries(c.map((x) => [x.id, true]))); setEleccion({}) }, () => setCands([])), [recurso, producto.id])
  useEffect(() => { traer() }, [traer])
  useAlCambiarCandidatos(traer)
  const campos = RECURSOS_CATALOGO[recurso].campos
  const nombre = RECURSOS_CATALOGO[recurso].tituloItem(producto)

  const buscar = async () => { try { await buscarMasTiendas(recurso, producto.id, nombre) } catch (err) { avisoError(err, 'No se pudo lanzar la búsqueda.') } }
  // Los datos donde algún hallazgo dice otra cosa que la ficha (y siempre el precio).
  const filas = cands?.length ? campos.filter((c) => c.clave === 'precio_mxn' || cands.some((x) => { const v = c.clave === 'precio_mxn' ? x.precio_mxn : x.specs_detectadas?.[c.clave]; return v != null && v !== producto[c.clave] })) : []
  const valorDe = (x, c) => (c.clave === 'precio_mxn' ? x.precio_mxn : x.specs_detectadas?.[c.clave])

  const aplicar = async () => {
    const elegidos = Object.fromEntries(Object.entries(eleccion).filter(([, v]) => v !== 'ahora').map(([k, id]) => [k, valorDe(cands.find((x) => x.id === id), campos.find((c) => c.clave === k))]))
    const aprobar = cands.filter((x) => sumar[x.id]).map((x) => x.id)
    const descartar = cands.filter((x) => !sumar[x.id]).map((x) => x.id)
    const cambios = [
      ...Object.entries(elegidos).map(([k, v]) => ({ etiqueta: campos.find((c) => c.clave === k)?.label.replace(/ \(.*\)$/, '') ?? k, antes: mostrar(producto[k]), despues: mostrar(v) })),
      ...(aprobar.length ? [{ etiqueta: 'Tiendas nuevas', despues: cands.filter((x) => sumar[x.id]).map((x) => x.tienda).join(', ') }] : []),
      ...(descartar.length ? [{ etiqueta: 'Se descartan', antes: cands.filter((x) => !sumar[x.id]).map((x) => x.tienda).join(', ') }] : []),
    ]
    const ok = await confirmar({ titulo: `¿Aplicar la revisión de ${nombre}?`, descripcion: Object.keys(elegidos).length ? 'La ficha cambia con los datos que elegiste, y las tiendas marcadas se suman.' : 'La ficha se queda igual; las tiendas marcadas se suman y las demás se descartan.', confirmar: 'Aplicar', riesgo: Object.keys(elegidos).length ? 'medio' : 'bajo', cambios })
    if (!ok) return
    setOcupado(true)
    try {
      await compararYAprobar(RECURSOS[recurso].tipo, producto.id, { campos: elegidos, aprobar, descartar })
      avisoOk(`Revisión aplicada: ${aprobar.length} ${aprobar.length === 1 ? 'tienda sumada' : 'tiendas sumadas'}${descartar.length ? `, ${descartar.length} descartadas` : ''}.`)
      traer(); alCambiar?.()
    } catch (err) { avisoError(err, 'No se pudo aplicar la revisión.') } finally { setOcupado(false) }
  }

  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-xl border p-3">
      <header className="flex flex-wrap items-center gap-2">
        <div className="me-auto min-w-0">
          <h3 className="font-medium text-sm">{cands?.length ? `Por revisar: ${cands.length} ${cands.length === 1 ? 'hallazgo' : 'hallazgos'}` : 'Buscar más tiendas'}</h3>
          <p className="text-muted-foreground text-xs">El asistente busca este modelo en la web; lo que encuentre queda aquí, no en Candidatos.</p>
        </div>
        <Button size="sm" variant="outline" className="w-44 shrink-0" disabled={Boolean(b && (!b.terminadaEn || b.esperaHasta))} onClick={buscar}><SearchIcon />{b && !b.terminadaEn ? 'Buscando…' : 'Buscar más tiendas'}</Button>
      </header>
      {b && <div className="-mx-3 border-y"><Rele b={b} /></div>}

      {cands?.length > 0 && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[28rem] border-separate border-spacing-0 text-sm">
              <thead>
                <tr className="text-left text-muted-foreground text-xs">
                  <th className="pb-2 font-normal">Dato</th>
                  <th className="px-1.5 pb-2 font-normal">Ahora</th>
                  {cands.map((x) => (
                    <th key={x.id} className="px-1.5 pb-2 align-bottom font-normal">
                      <a href={x.url} target="_blank" rel="noreferrer noopener" className="inline-flex max-w-36 items-center gap-1 truncate text-foreground hover:text-primary">{x.tienda}<ExternalLinkIcon className="size-3 shrink-0" /></a>
                      <div className="mt-1"><LiquidSwitch size="sm" checked={Boolean(sumar[x.id])} onCheckedChange={(v) => setSumar((s) => ({ ...s, [x.id]: v }))} label={sumar[x.id] ? 'Sumar' : 'Descartar'} /></div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filas.map((c) => {
                  const elegido = eleccion[c.clave] ?? 'ahora'
                  const celda = (id, v, distinto) => (
                    <td key={id} className="border-t px-1 py-1">
                      <button type="button" disabled={v == null} onClick={() => setEleccion((s) => ({ ...s, [c.clave]: id }))} aria-pressed={elegido === id}
                        className={cn('flex w-full items-center gap-1 rounded-md px-1.5 py-1 text-left tabular-nums transition-colors disabled:text-muted-foreground', elegido === id ? 'bg-primary/10 font-medium text-primary ring-1 ring-primary/30' : 'hover:bg-accent', distinto && elegido !== id && 'text-foreground')}>
                        {elegido === id && <CheckIcon className="size-3 shrink-0" />}{mostrar(v)}
                      </button>
                    </td>
                  )
                  return (
                    <tr key={c.clave}>
                      <th className="border-t py-1 pe-2 text-left font-normal text-muted-foreground text-xs">{c.label.replace(/ \(.*\)$/, '')}</th>
                      {celda('ahora', producto[c.clave], false)}
                      {cands.map((x) => celda(x.id, valorDe(x, c), valorDe(x, c) !== producto[c.clave]))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="me-auto text-muted-foreground text-xs">Toca el valor que quieres quedarte en cada dato. Por omisión, se queda el de ahora.</p>
            <Button size="sm" loading={ocupado} onClick={aplicar}>Aplicar la revisión</Button>
          </div>
        </>
      )}
    </section>
  )
}
