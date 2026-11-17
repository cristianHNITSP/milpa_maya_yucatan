import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { CheckIcon, ExternalLinkIcon, HistoryIcon, PencilIcon, PhoneIcon, PlusIcon, StarIcon, Trash2Icon, Undo2Icon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { cn } from '@/lib/utils'
import { avisoError, avisoOk } from '@/lib/avisos'
import { confirmar } from '@/lib/confirmar'
import { actualizarEnlace, crearEnlace, eliminarEnlace, historialEnlaces, listarEnlaces, purgarEnlace, restaurarEnlace } from '@/lib/catalogo'
import { Formulario, datosDe, erroresDe, valoresDe } from './Ficha'

const pesos = (n) => (n == null ? '—' : '$' + Number(n).toLocaleString('es-MX', { maximumFractionDigits: 2 }))
const dia = (iso) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00` : iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: '2-digit' }) : '')

// Los campos de una tienda, como los pide la app (EnlacesProducto.jsx).
const CAMPOS = [
  { clave: 'tienda', label: 'Tienda', tipo: 'texto', requerido: true },
  { clave: 'precio_mxn', label: 'Precio que cobra (MXN)', tipo: 'numero', ayuda: 'El precio final, ya con la oferta si la hay.' },
  { clave: 'url', label: 'Página del producto', tipo: 'texto' },
  { clave: 'telefono', label: 'Teléfono', tipo: 'texto', ayuda: 'Para tiendas sin página: el botón llama.' },
  { clave: 'descuento_pct', label: 'Descuento (%)', tipo: 'numero' },
  { clave: 'descuento_precio_antes_mxn', label: 'Precio de lista, antes de la oferta (MXN)', tipo: 'numero', ayuda: 'Si lo pones, el descuento sale de aquí.' },
  { clave: 'descuento_vigente_hasta', label: 'La oferta vale hasta', tipo: 'fecha' },
  { clave: 'principal', label: 'Es la tienda principal de este producto', tipo: 'toggle' },
  { clave: 'nota', label: 'Nota', tipo: 'textarea' },
]

/** Lo que la oferta significa, antes de guardar (la vista previa de la app). */
function oferta(v) {
  const final = Number(v.precio_mxn)
  if (!(final > 0)) return null
  const pct = v.descuento_pct === '' ? null : Number(v.descuento_pct)
  const antes = v.descuento_precio_antes_mxn === '' ? null : Number(v.descuento_precio_antes_mxn)
  if (pct == null && antes == null) return null
  let lista
  if (antes != null && antes > 0) { if (antes <= final) return { error: 'El precio de lista tiene que ser MAYOR que el precio con oferta.' }; lista = antes }
  else { if (!(pct > 0 && pct < 100)) return { error: 'El descuento tiene que estar entre 0 y 100 %.' }; lista = final / (1 - pct / 100) }
  return { lista, ahorro: lista - final, pct: Math.round((1 - final / lista) * 1000) / 10 }
}

/**
 * Dónde se compra un producto del catálogo: sus tiendas, para agregar, corregir o
 * quitar (con su papelera), y el historial de precios y ofertas que ha tenido.
 * Si la tienda marca un precio distinto del capturado a mano, se sugiere aplicarlo.
 */
export function TiendasProducto({ recurso, producto, alCambiar }) {
  const [vista, setVista] = useState('tiendas')
  const [enlaces, setEnlaces] = useState(producto.enlaces ?? [])
  const [eliminadas, setEliminadas] = useState(null)
  const [historial, setHistorial] = useState(null)
  const [editando, setEditando] = useState(null) // 'nuevo' | enlace
  const [valores, setValores] = useState({})
  const [errores, setErrores] = useState({})
  const [ocupado, setOcupado] = useState(null)

  const recargar = async () => { setEnlaces(await listarEnlaces(recurso, producto.id)); alCambiar?.() }
  useEffect(() => {
    if (vista === 'eliminadas') listarEnlaces(recurso, producto.id, { eliminados: true }).then(setEliminadas, (err) => { setEliminadas([]); avisoError(err, 'No se pudieron traer las eliminadas.') })
    if (vista === 'historial') historialEnlaces(recurso, producto.id).then(setHistorial, (err) => { setHistorial([]); avisoError(err, 'No se pudo traer el historial.') })
  }, [vista, recurso, producto.id])

  const abrir = (e) => { setValores(valoresDe(CAMPOS, e === 'nuevo' ? { principal: false } : e)); setErrores({}); setEditando(e) }
  const guardar = async () => {
    const er = erroresDe(CAMPOS, valores)
    const o = oferta(valores)
    if (o?.error) er.descuento_pct = o.error
    setErrores(er)
    if (Object.keys(er).length) return
    const nuevo = editando === 'nuevo'
    const datos = datosDe(CAMPOS, valores, nuevo ? null : editando)
    if (!nuevo && !Object.keys(datos).length) { setEditando(null); return }
    const ok = await confirmar({ titulo: nuevo ? `¿Agregar ${datos.tienda}?` : `¿Guardar ${editando.tienda}?`, descripcion: 'El precio del producto se recalcula con sus tiendas: manda la más barata.', confirmar: nuevo ? 'Agregar' : 'Guardar', riesgo: 'bajo',
      cambios: Object.entries(datos).map(([k, v]) => ({ etiqueta: CAMPOS.find((c) => c.clave === k)?.label ?? k, antes: nuevo ? undefined : String(editando[k] ?? '—'), despues: v == null ? '—' : String(v) })).slice(0, 6) })
    if (!ok) return
    setOcupado('guardar')
    try {
      if (nuevo) await crearEnlace(recurso, producto.id, datos); else await actualizarEnlace(recurso, producto.id, editando.id, datos)
      avisoOk(nuevo ? `${datos.tienda} agregada.` : 'Tienda actualizada.')
      setEditando(null); await recargar()
    } catch (err) {
      setErrores(Object.fromEntries(Object.entries(err?.data?.detalle ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v[0] : String(v)])))
      avisoError(err, 'No se pudo guardar la tienda.')
    } finally { setOcupado(null) }
  }
  const quitar = async (e) => {
    const ok = await confirmar({ titulo: `¿Quitar ${e.tienda}?`, descripcion: 'Deja de contar para el precio. Queda en Eliminadas por si hay que volver a ella.', confirmar: 'Quitar', riesgo: 'medio', cambios: [{ etiqueta: 'Tienda', antes: `${e.tienda} · ${pesos(e.precio_mxn)}`, despues: 'En Eliminadas' }] })
    if (!ok) return
    try {
      await eliminarEnlace(recurso, producto.id, e.id); await recargar()
      avisoOk(`${e.tienda} quitada.`, { accion: { label: 'Deshacer', onClick: async () => { try { await restaurarEnlace(recurso, producto.id, e.id); await recargar() } catch (err) { avisoError(err, 'No se pudo deshacer.') } } } })
    } catch (err) { avisoError(err, 'No se pudo quitar la tienda.') }
  }
  const aplicarPrecio = async (e) => {
    const ok = await confirmar({ titulo: `¿Usar el precio que marca ${e.tienda}?`, descripcion: 'El precio capturado a mano se reemplaza por el que la tienda publica hoy.', confirmar: 'Usar ese precio', riesgo: 'bajo', cambios: [{ etiqueta: 'Precio', antes: pesos(e.precio_mxn), despues: pesos(e.precio_observado_mxn) }] })
    if (!ok) return
    try { await actualizarEnlace(recurso, producto.id, e.id, { precio_mxn: e.precio_observado_mxn }); await recargar(); avisoOk('Precio aplicado.') } catch (err) { avisoError(err, 'No se pudo aplicar el precio.') }
  }
  const deEliminadas = async (e, que) => {
    const ok = await confirmar(que === 'restaurar'
      ? { titulo: `¿Restaurar ${e.tienda}?`, descripcion: 'Vuelve a contar para el precio del producto.', confirmar: 'Restaurar', riesgo: 'bajo', cambios: [{ etiqueta: 'Tienda', antes: 'En Eliminadas', despues: e.tienda }] }
      : { titulo: `¿Borrar para siempre ${e.tienda}?`, descripcion: 'No se puede deshacer. Su historial de precios se conserva.', confirmar: 'Borrar para siempre', riesgo: 'maximo', cambios: [{ etiqueta: 'Se borra', antes: e.tienda }] })
    if (!ok) return
    setOcupado(`${que}-${e.id}`)
    try {
      await (que === 'restaurar' ? restaurarEnlace : purgarEnlace)(recurso, producto.id, e.id)
      setEliminadas(await listarEnlaces(recurso, producto.id, { eliminados: true }))
      if (que === 'restaurar') await recargar()
      avisoOk(que === 'restaurar' ? `${e.tienda} restaurada.` : `${e.tienda} borrada para siempre.`)
    } catch (err) { avisoError(err, 'No se pudo.') } finally { setOcupado(null) }
  }

  const barato = Math.min(...enlaces.filter((e) => e.precio_mxn != null).map((e) => e.precio_mxn))
  const o = editando && oferta(valores)
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-xl border p-3">
      <header className="flex flex-wrap items-center gap-2">
        <h3 className="me-auto font-medium text-sm">Dónde se compra</h3>
        <LiquidSegments size="sm" aria-label="Qué ver de las tiendas" value={vista} onValueChange={(v) => { setVista(v); setEditando(null) }}
          options={[{ value: 'tiendas', label: 'Tiendas', count: enlaces.length || undefined }, { value: 'eliminadas', label: 'Eliminadas' }, { value: 'historial', label: 'Precios anteriores' }]} />
      </header>

      {vista === 'tiendas' && (
        <>
          <ul className="grid gap-1.5">
            {enlaces.length === 0 && <li className="rounded-lg border border-dashed p-3 text-muted-foreground text-sm">Sin tiendas: el precio es de referencia. {producto.proveedor && `Proveedor: ${producto.proveedor}.`}</li>}
            {enlaces.map((e) => (
              <li key={e.id} className={cn('grid gap-1 rounded-lg border p-2.5 text-sm', e.precio_mxn === barato && 'border-success/40 bg-success/5')}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <b className="font-medium">{e.tienda}</b>
                  {e.principal && <span className="inline-flex items-center gap-0.5 text-primary text-xs"><StarIcon className="size-3" />principal</span>}
                  {e.precio_mxn === barato && enlaces.length > 1 && <span className="text-success-foreground text-xs">la más barata</span>}
                  <span className="ms-auto font-semibold tabular-nums">{pesos(e.precio_mxn)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
                  {e.url && <a href={e.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 hover:text-primary"><ExternalLinkIcon className="size-3" />Ver en la tienda</a>}
                  {e.telefono && <a href={`tel:${e.telefono}`} className="inline-flex items-center gap-1 hover:text-primary"><PhoneIcon className="size-3" />{e.telefono}</a>}
                  {e.descuento_pct != null && <span className={e.descuento_vigente ? 'text-success-foreground' : 'line-through'}>−{Math.round(e.descuento_pct)} %{e.descuento_vigente_hasta && `, ${e.descuento_vigente ? 'vence' : 'venció'} el ${dia(e.descuento_vigente_hasta)}`}</span>}
                  {e.precio_observado_en && <span>visto el {dia(e.precio_observado_en)}</span>}
                  <span className="ms-auto flex gap-1">
                    <Button size="icon-sm" variant="ghost" aria-label={`Editar ${e.tienda}`} onClick={() => abrir(e)}><PencilIcon /></Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Quitar ${e.tienda}`} onClick={() => quitar(e)}><Trash2Icon /></Button>
                  </span>
                </div>
                {/* La tienda cambió el precio y el capturado es a mano: se sugiere, no se pisa solo */}
                {e.origen === 'manual' && e.precio_observado_mxn != null && Math.abs(e.precio_observado_mxn - (e.precio_mxn ?? 0)) > 0.01 && (
                  <p className="flex flex-wrap items-center gap-2 rounded-md bg-warning/10 px-2 py-1.5 text-xs">La tienda ahora marca <b className="tabular-nums">{pesos(e.precio_observado_mxn)}</b><Button size="xs" variant="outline" className="ms-auto" onClick={() => aplicarPrecio(e)}><CheckIcon />Usar ese</Button></p>
                )}
              </li>
            ))}
          </ul>
          <AnimatePresence initial={false} mode="popLayout">
            {editando ? (
              <motion.div key="form" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="grid gap-3 rounded-lg bg-muted/50 p-3">
                <p className="font-medium text-sm">{editando === 'nuevo' ? 'Nueva tienda' : `Editar ${editando.tienda}`}</p>
                <Formulario campos={CAMPOS} valores={valores} onCambio={setValores} errores={errores} />
                {o && !o.error && <p className="text-success-foreground text-xs">Precio de lista {pesos(o.lista)}: ahorras {pesos(o.ahorro)} ({o.pct} %).</p>}
                <div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setEditando(null)}>Cancelar</Button><Button size="sm" loading={ocupado === 'guardar'} onClick={guardar}>{editando === 'nuevo' ? 'Agregar tienda' : 'Guardar tienda'}</Button></div>
              </motion.div>
            ) : (
              <motion.div key="boton" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><Button size="sm" variant="outline" onClick={() => abrir('nuevo')}><PlusIcon />Agregar tienda</Button></motion.div>
            )}
          </AnimatePresence>
        </>
      )}

      {vista === 'eliminadas' && (eliminadas == null ? <p className="text-muted-foreground text-sm">Trayendo…</p> : eliminadas.length === 0 ? <p className="text-muted-foreground text-sm">No hay tiendas eliminadas.</p> : (
        <ul className="grid gap-1.5">
          {eliminadas.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5 text-sm">
              <span className="min-w-0 flex-1"><b className="font-medium">{e.tienda}</b> <span className="text-muted-foreground tabular-nums">{pesos(e.precio_mxn)}</span></span>
              <Button size="sm" variant="outline" loading={ocupado === `restaurar-${e.id}`} onClick={() => deEliminadas(e, 'restaurar')}><Undo2Icon />Restaurar</Button>
              <Button size="sm" variant="destructive-outline" loading={ocupado === `purgar-${e.id}`} onClick={() => deEliminadas(e, 'purgar')}><Trash2Icon />Para siempre</Button>
            </li>
          ))}
        </ul>
      ))}

      {vista === 'historial' && (historial == null ? <p className="text-muted-foreground text-sm">Trayendo…</p> : historial.length === 0 ? <p className="flex items-center gap-2 text-muted-foreground text-sm"><HistoryIcon className="size-4" />Todavía no hay capturas de precio.</p> : (
        <ul className="divide-y rounded-lg border text-sm">
          {historial.map((h) => (
            <li key={h.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5 px-3 py-2">
              <span className="text-muted-foreground text-xs tabular-nums">{dia(h.capturado_en)}</span>
              <span className="truncate">{h.tienda}<small className="ms-2 text-muted-foreground text-xs">{h.origen === 'manual' ? 'a mano' : h.origen === 'baja' ? 'al eliminar' : 'rutina'}</small></span>
              <span className="text-right tabular-nums">{h.precio_mxn != null ? pesos(h.precio_mxn) : 'Sin precio'}</span>
              {h.descuento_pct != null && <span className="col-start-2 text-success-foreground text-xs">−{h.descuento_pct} %{h.descuento_vigente_hasta && ` hasta ${dia(h.descuento_vigente_hasta)}`}</span>}
            </li>
          ))}
        </ul>
      ))}
    </section>
  )
}
