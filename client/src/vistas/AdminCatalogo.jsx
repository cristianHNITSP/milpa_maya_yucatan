import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AnimatePresence, animate, motion, useDragControls, useInView, useMotionValue, useTransform } from 'motion/react'
import { ArrowDownIcon, ArrowRightIcon, CheckIcon, CpuIcon, DropletsIcon, ExternalLinkIcon, FileTextIcon, InboxIcon, Layers2Icon, MapPinIcon, PhoneIcon, PlusIcon, SearchIcon, SparklesIcon, StoreIcon, Trash2Icon, TruckIcon, SunIcon, Undo2Icon, WrenchIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/coss/table'
import { DropletButton } from '@/components/devl/droplet-button'
import { LiquidCheckbox } from '@/components/devl/liquid-checkbox'
import { MiniSheet } from '@/components/devl/mini-sheet'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { Odometer } from '@/components/devl/odometer'
import { SearchScan } from '@/components/devl/search-scan'
import { cn } from '@/lib/utils'
import { avisoError, avisoInfo, avisoOk } from '@/lib/avisos'
import { confirmar } from '@/lib/confirmar'
import { recargarConteos } from '@/lib/conteos'
import { CalendarioHallazgos } from '@/simdes/CalendarioHallazgos'
import { RECURSOS, RECURSO_DE_TIPO, candidatosPorHora, productosPorHora, buscarMasTiendasCandidato, quitarFuenteCandidato, restaurarFuenteCandidato, useBusqueda, editarCandidato, eliminarVarios, purgarVarios, restaurarVarios, descartarVariosCandidatos, actualizar, aprobarCandidato, crear, descartarCandidato, eliminar, listar, listarCandidatos, purgar, restaurar, useAlCambiarCandidatos } from '@/lib/catalogo'
import { RECURSOS_CATALOGO, MATERIALES_TUBERIA, estimadosVigentes } from '@/lib/catalogoCampos'
import { ETIQUETA_ESCENARIO, EXPLICACION_ESCENARIO } from '@/lib/escenarios'
import { useArrastreDeLado } from '@/simdes/SeccionesDeslizables'
import { Paginador, ent } from '@/simdes/Tarjeta'
import { Carga } from '@/simdes/Carga'
import { EsqueletoAgronomia, EsqueletoCatalogo, EsqueletoTabla } from '@/simdes/Esqueletos'
import { TextoRecortado } from '@/simdes/TextoRecortado'
import { Fallo } from '@/simdes/Fallo'
import { Consejo } from '@/simdes/Hojita'
import { AvisoDatosFaltantes, Hoja, PieDeHoja, Formulario, FormularioPlegado, ProveedorEstimados, conEstimados, datosDe, erroresDe, valoresDe } from '@/simdes/Ficha'
import { DesempenoEquipo } from '@/simdes/DesempenoEquipo'
import { Dato, FichaVisual, camposVisuales } from '@/simdes/FichaVisual'
import { MetodoVisual } from '@/simdes/MetodoVisual'
import { BotTiendas, Rele, queHace } from '@/simdes/BotTiendas'
import { StatusPill } from '@/components/devl/status-pill'
import { LiquidSwitch } from '@/components/devl/liquid-switch'
import { DripTabs } from '@/components/devl/drip-tabs'
import { JuntarCandidatos } from '@/simdes/JuntarCandidatos'
import { TiendasProducto } from '@/simdes/TiendasProducto'
import { DocumentosProducto, PorRevisarProducto, VersionesProducto } from '@/simdes/FichaProductoExtra'
import { VisorPdf } from '@/simdes/VisorPdf'
import { ReglasBot } from '@/simdes/ReglasBot'
import { CurvaKc, TarjetasKc, kcPromedio } from './CurvaKc'
import { BklitRadarCard } from '@/components/bklit/bklit-radar-chart'
import { apiFetch } from '@/lib/apiCliente'
import { Parametros } from './AdminParametros'
import { RESORTE_SECCION } from '@/simdes/SeccionesDeslizables'

const marco = 'grid gap-3 p-3 @xl:gap-4 @xl:p-4 @3xl:p-6'
const pesos = (n) => (n == null ? '—' : '$' + Math.round(n).toLocaleString('es-MX'))
// Un candidato en $0 es que la tienda no mostró precio, no que sea gratis.
const conPrecio = (n) => n != null && Number(n) > 0
const num = (n, d = 2) => (n == null ? '—' : Number(n).toLocaleString('es-MX', { maximumFractionDigits: d }))
const fecha = (iso) => (iso ? new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '—')
const MATERIAL = Object.fromEntries(MATERIALES_TUBERIA.map((m) => [m.valor, m.label]))
const EQUIPO = ['bombas', 'paneles', 'controladores', 'tuberias']
// Dinero en la moneda de la tienda y país de origen (los campos opcionales que trae el candidato). Si Intl no
// conoce el código, se escribe tal cual en vez de romper la ficha.
const dinero = (n, moneda) => { try { return new Intl.NumberFormat('es-MX', { style: 'currency', currency: moneda, currencyDisplay: 'narrowSymbol', maximumFractionDigits: 2 }).format(n) } catch { return `${num(n)} ${moneda}` } }
const nombreMoneda = (m) => { try { return new Intl.DisplayNames('es', { type: 'currency' }).of(m).toLowerCase() } catch { return m } }
const nombrePais = (iso) => { try { return new Intl.DisplayNames('es', { type: 'region' }).of(iso) } catch { return iso } }
// «Tienda de México», «Tienda de España», o «Tienda extranjera, Estados Unidos».
// Los documentos de un candidato (ficha, manual, curva, certificado…): los que manda el backend, y mientras tanto su ficha única.
const documentosDe = (c) => {
  const base = `/api/catalogo/candidatos/${c.id}`
  if (Array.isArray(c.documentos) && c.documentos.length) return c.documentos.map((d) => ({ ...d, ruta: `${base}/documentos/${d.id}` }))
  return c.ficha_pdf_guardada || c.ficha_pdf_url ? [{ id: 'ficha', tipo: 'ficha', titulo: 'Ficha técnica', guardado: Boolean(c.ficha_pdf_guardada), url_origen: c.ficha_pdf_url, ruta: `${base}/ficha` }] : []
}
const origenTienda = (iso) => (!iso ? null : iso === 'MX' || iso === 'ES' ? `Tienda de ${nombrePais(iso)}` : `Tienda extranjera, ${nombrePais(iso)}`)

/* ── Piezas compartidas ─────────────────────────────────────────────────── */

function Chip({ tono = 'muted', children }) {
  const t = { success: 'bg-success/12 text-success-foreground', info: 'bg-info/12 text-info-foreground', warning: 'bg-warning/16 text-warning-foreground', destructive: 'bg-destructive/10 text-destructive-foreground', muted: 'bg-muted text-muted-foreground', primary: 'bg-primary/10 text-primary' }[tono]
  return <span className={cn('inline-flex h-5 items-center whitespace-nowrap rounded-full px-2 font-medium text-[11px]', t)}>{children}</span>
}

/** Un marco por pregunta (como en Mi resumen): encabezado y su acción, y adentro las piezas. */
function Marco({ titulo, nota, extra, className, children, i = 0 }) {
  return (
    <motion.section {...ent(i)} className={cn('@container min-w-0 overflow-hidden rounded-2xl border bg-card', className)}>
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-4 py-3">
        <div className="min-w-[min(100%,14rem)] flex-1"><h2 className="font-semibold text-[15px] leading-tight">{titulo}</h2>{nota && <p className="mt-0.5 text-muted-foreground text-xs">{nota}</p>}</div>
        {extra}
      </header>
      {children}
    </motion.section>
  )
}

const mostrar = (v) => (v === true ? 'Sí' : v === false ? 'No' : v == null || v === '' ? '—' : Array.isArray(v) ? `${v.length} renglones` : String(v))
/** Lo que cambia, para el diff de la confirmación. */
const cambiosDe = (campos, datos, antes) => Object.entries(datos).map(([k, v]) => ({ etiqueta: campos.find((c) => c.clave === k)?.label.replace(/ \(.*\)$/, '') ?? k, antes: antes ? mostrar(antes[k]) : undefined, despues: mostrar(v) }))

/**
 * El CRUD de un recurso (equipo, cultivo o método de riego): la tabla con su
 * búsqueda, Eliminados (restaurar / borrar para siempre) y la hoja para ver,
 * crear o editar. Cada acción pide confirmación con lo que cambia.
 */
function TablaRecurso({ recurso, filas, recargar, columnas, buscarEn, porPagina = 12, extraHoja, nombre = 'producto', arriba, esenciales, fuera = [] }) {
  const def = RECURSOS_CATALOGO[recurso]
  const [vista, setVista] = useState('activos')
  const [q, setQ] = useState('')
  const [pagina, setPagina] = useState(1)
  const [eliminados, setEliminados] = useState(null)
  const [hoja, setHoja] = useState(null) // { modo: 'nuevo'|'editar', fila }
  const [valores, setValores] = useState({})
  const [errores, setErrores] = useState({})
  const [ocupado, setOcupado] = useState(null)
  const [marcados, setMarcados] = useState(() => new Set())
  const [fechas, setFechas] = useState({ desde: '', hasta: '' }); const [porFecha, setPorFecha] = useState(null)
  const campos = hoja?.modo === 'nuevo' ? def.camposAlta ?? def.campos : def.campos
  // La sección queda montada y oculta (Administracion, <Activity>): al reaparecer React corre otra vez los efectos.
  // La selección se borra solo si de verdad cambió la vista, no al reaparecer.
  const vistaPrevia = useRef(vista)
  useEffect(() => { if (vistaPrevia.current !== vista) { vistaPrevia.current = vista; setMarcados(new Set()) } }, [vista])

  const traerEliminados = useCallback(() => listar(recurso, { eliminados: true }).then(setEliminados, (err) => { setEliminados([]); avisoError(err, 'No se pudo abrir Eliminados.') }), [recurso])
  useEffect(() => { if (vista === 'eliminados') traerEliminados() }, [vista, traerEliminados])

  useEffect(() => { if (!fechas.desde) { setPorFecha(null); return } listar(recurso, fechas).then(setPorFecha, () => setPorFecha([])) }, [recurso, fechas, filas])
  const cargarCalendario = useCallback((o) => productosPorHora(recurso, o), [recurso])
  const base = vista === 'eliminados' ? eliminados : porFecha ?? filas
  const todas = (base ?? []).filter((x) => !q || buscarEn(x).toLowerCase().includes(q.toLowerCase()))
  const paginas = Math.max(1, Math.ceil(todas.length / porPagina))
  const lista = todas.slice((pagina - 1) * porPagina, pagina * porPagina)

  const abrir = (modo, fila = null) => { const cs = modo === 'nuevo' ? def.camposAlta ?? def.campos : def.campos; setValores(valoresDe(cs, fila ?? { activo: true })); setErrores({}); setHoja({ modo, fila }) }
  const cerrar = () => setHoja(null)

  const guardar = async () => {
    const editar = hoja.modo === 'editar'
    const tipo = RECURSOS[recurso]?.tipo
    // Solo los productos del equipo se estiman; cultivos, métodos y parámetros guardan como siempre.
    let r = { errores: erroresDe(campos, valores), valores, estimados: {} }
    if (tipo) {
      setOcupado('guardar')
      r = await conEstimados({ tipo, campos, valores, boton: editar ? 'Guardar con estimados' : 'Agregar con estimados' }).finally(() => setOcupado(null))
      if (r.cancelado) return
    }
    setErrores(r.errores)
    const nErr = Object.keys(r.errores).length
    if (nErr) { avisoError(r.aviso ?? `Falta ${nErr === 1 ? 'un dato' : `${nErr} datos`} por llenar.`); return }
    const datos = datosDe(campos, r.valores, editar ? hoja.fila : null)
    if (editar && !Object.keys(datos).length) { avisoInfo('No cambiaste nada.'); return }
    const titulo = editar ? def.tituloItem(hoja.fila) : def.tituloItem({ ...hoja.fila, ...datos })
    if (!r.confirmado) {
      const ok = await confirmar({ titulo: editar ? `¿Guardar los cambios de ${titulo}?` : `¿Agregar ${titulo}?`, descripcion: editar ? 'El cálculo usa estos datos desde ahora; las propuestas ya guardadas no cambian.' : 'Queda en el catálogo y el cálculo ya puede proponerlo.', confirmar: editar ? 'Guardar' : 'Agregar', riesgo: editar ? 'medio' : 'bajo', cambios: cambiosDe(campos, datos, editar ? hoja.fila : null).slice(0, 8) })
      if (!ok) return
    }
    setOcupado('guardar')
    try {
      const cuerpo = tipo ? { ...datos, estimados: r.estimados } : datos
      if (editar) await actualizar(recurso, hoja.fila.id, cuerpo)
      else await crear(recurso, cuerpo)
      avisoOk(editar ? `${titulo}: guardado.` : `${titulo}: agregado.`)
      cerrar(); recargar()
    } catch (err) {
      setErrores(Object.fromEntries(Object.entries(err?.data?.detalle ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v[0] : String(v)])))
      avisoError(err, 'No se pudo guardar.')
    } finally { setOcupado(null) }
  }

  const aPapelera = async (fila) => {
    const titulo = def.tituloItem(fila)
    if (!RECURSOS[recurso].ciclo) {
      const ok = await confirmar({ titulo: `¿Borrar ${titulo}?`, descripcion: 'No tiene papelera: se borra del todo. El cálculo vuelve a usar el valor de respaldo del código.', confirmar: 'Borrar', riesgo: 'maximo', cambios: [{ etiqueta: 'Se borra', antes: titulo }] })
      if (!ok) return
      try { await eliminar(recurso, fila.id); avisoOk(`${titulo}: borrado.`); cerrar(); recargar() } catch (err) { avisoError(err, 'No se pudo borrar.') }
      return
    }
    const ok = await confirmar({ titulo: `¿Mandar ${titulo} a Eliminados?`, descripcion: 'Deja de proponerse en los cálculos nuevos. Desde Eliminados se restaura o se borra para siempre.', confirmar: 'A Eliminados', riesgo: 'medio', cambios: [{ etiqueta: def.titulo, antes: titulo, despues: 'En Eliminados' }] })
    if (!ok) return
    try {
      await eliminar(recurso, fila.id)
      cerrar(); recargar()
      avisoOk(`${titulo}, a Eliminados.`, { accion: { label: 'Deshacer', onClick: async () => { try { await restaurar(recurso, fila.id); recargar(); avisoOk(`${titulo} volvió.`) } catch (err) { avisoError(err, 'No se pudo deshacer.') } } } })
    } catch (err) { avisoError(err, 'No se pudo eliminar.') }
  }

  const accionEliminado = async (fila, que) => {
    const titulo = def.tituloItem(fila)
    const ok = await confirmar(que === 'restaurar'
      ? { titulo: `¿Restaurar ${titulo}?`, descripcion: 'Vuelve a la lista y el cálculo puede proponerlo otra vez.', confirmar: 'Restaurar', riesgo: 'bajo', cambios: [{ etiqueta: titulo, antes: 'En Eliminados', despues: 'Activo' }] }
      : { titulo: `¿Borrar para siempre ${titulo}?`, descripcion: 'No se puede deshacer. Si algo lo usa todavía (parcelas o propuestas), el servidor no lo deja y te dice qué.', confirmar: 'Borrar para siempre', riesgo: 'maximo', cambios: [{ etiqueta: 'Se borra', antes: titulo }] })
    if (!ok) return
    setOcupado(`${que}-${fila.id}`)
    try {
      await (que === 'restaurar' ? restaurar : purgar)(recurso, fila.id)
      avisoOk(que === 'restaurar' ? `${titulo} volvió.` : `${titulo} se borró para siempre.`)
      traerEliminados(); recargar()
    } catch (err) { avisoError(err, que === 'restaurar' ? 'No se pudo restaurar.' : 'No se pudo borrar.') } finally { setOcupado(null) }
  }

  // Varios a la vez: una petición; el servidor dice cuáles sí y cuáles no (y por qué).
  const enVarios = async (que) => {
    const filas = (base ?? []).filter((x) => marcados.has(x.id))
    const n = filas.length, nombres = filas.slice(0, 6).map((x) => def.tituloItem(x))
    const ciclo = RECURSOS[recurso].ciclo
    const op = {
      baja: { titulo: ciclo ? `¿Mandar ${n} a Eliminados?` : `¿Borrar ${n}?`, descripcion: ciclo ? 'Dejan de proponerse. Desde Eliminados se restauran.' : 'No tienen papelera: se borran del todo.', confirmar: ciclo ? 'A Eliminados' : 'Borrar', riesgo: ciclo ? 'medio' : 'alto', fn: eliminarVarios, hecho: ciclo ? 'a Eliminados' : 'borrados' },
      restaurar: { titulo: `¿Restaurar ${n}?`, descripcion: 'Vuelven a la lista y el cálculo puede proponerlos.', confirmar: 'Restaurar', riesgo: 'bajo', fn: restaurarVarios, hecho: 'restaurados' },
      purgar: { titulo: `¿Borrar para siempre ${n}?`, descripcion: 'No se puede deshacer. Los que algo use todavía, el servidor no los deja ir y te dice cuáles.', confirmar: 'Borrar para siempre', riesgo: 'maximo', fn: purgarVarios, hecho: 'borrados para siempre' },
    }[que]
    const ok = await confirmar({ ...op, cambios: [...nombres.map((t) => ({ etiqueta: def.titulo, antes: t })), ...(n > 6 ? [{ etiqueta: 'y', antes: `${n - 6} más` }] : [])] })
    if (!ok) return
    setOcupado(`varios-${que}`)
    try {
      const r = await op.fn(recurso, [...marcados])
      if (r?.ok?.length) avisoOk(`${r.ok.length} ${op.hecho}.`)
      if (r?.fallidos?.length) avisoError(`${r.fallidos.length} no se ${r.fallidos.length === 1 ? 'pudo' : 'pudieron'}: ${r.fallidos[0].error}`)
      setMarcados(new Set()); if (vista === 'eliminados') traerEliminados(); recargar()
    } catch (err) { avisoError(err, 'No se pudo.') } finally { setOcupado(null) }
  }
  const marcar = (id, v) => setMarcados((m) => { const n = new Set(m); if (v) n.add(id); else n.delete(id); return n })
  const todosPagina = lista.length > 0 && lista.every((x) => marcados.has(x.id))

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        {RECURSOS[recurso].ciclo && (
          <LiquidSegments size="sm" aria-label="Qué ver" value={vista} onValueChange={(v) => { setVista(v); setPagina(1) }}
            options={[{ value: 'activos', label: 'En uso', count: filas?.length }, { value: 'eliminados', label: 'Eliminados', count: eliminados?.length || undefined }]} />
        )}
        <label className="flex h-8 min-w-40 flex-1 items-center gap-2 rounded-lg border bg-background px-2.5 @2xl:max-w-72">
          <SearchIcon className="size-3.5 text-muted-foreground" />
          <input value={q} onChange={(e) => { setQ(e.target.value); setPagina(1) }} placeholder="Buscar" aria-label={`Buscar en ${def.titulo}`} className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
          {q && <button type="button" aria-label="Borrar la búsqueda" onClick={() => setQ('')}><XIcon className="size-3.5 text-muted-foreground" /></button>}
        </label>
        <span className="ms-auto" />
        {arriba}
        {vista === 'activos' && <Button size="sm" onClick={() => abrir('nuevo')}><PlusIcon />{def.nuevoTitulo}</Button>}
      </div>
      {vista === 'activos' && RECURSOS[recurso].base === '/api/catalogo' && <CalendarioHallazgos className="border-b px-3 py-2" claveMemoria={`catalogo-${recurso}`} valor={fechas} cargar={cargarCalendario} onCambio={(f) => { setFechas(f); setPagina(1) }} />}

      {base == null ? <EsqueletoTabla filas={6} /> : lista.length === 0 ? (
        <div className="grid place-items-center px-4 py-8">
          {q ? <SearchScan hue="simdes" query={q} title={`Nada se llama «${q}»`} description="Prueba con la marca, el modelo o una parte del nombre." />
            : <p className="text-muted-foreground text-sm">{vista === 'eliminados' ? 'No hay nada en Eliminados.' : 'Todavía no hay nada aquí.'}</p>}
        </div>
      ) : (
        <div className="p-3">
          <Table variant="card">
            <TableHeader><TableRow><TableHead className="w-10"><LiquidCheckbox size="sm" aria-label="Marcar toda la página" checked={todosPagina} fill={marcados.size && !todosPagina ? 0.5 : 0} onCheckedChange={(v) => setMarcados((m) => { const n = new Set(m); lista.forEach((x) => (v ? n.add(x.id) : n.delete(x.id))); return n })} /></TableHead>{columnas.map((c) => <TableHead key={c.titulo} className={cn(c.clase, c.derecha && 'text-right')}>{c.titulo}</TableHead>)}{vista === 'eliminados' && <TableHead className="text-right">Qué hacer</TableHead>}</TableRow></TableHeader>
            <TableBody>
              {lista.map((x) => (
                <TableRow key={x.id} onClick={vista === 'activos' ? () => abrir('editar', x) : undefined} className={cn(vista === 'activos' && 'cursor-pointer', marcados.has(x.id) && 'bg-primary/5')}>
                  <TableCell className="w-10" onClick={(e) => e.stopPropagation()}><LiquidCheckbox size="sm" aria-label={`Marcar ${def.tituloItem(x)}`} checked={marcados.has(x.id)} onCheckedChange={(v) => marcar(x.id, v)} /></TableCell>
                  {columnas.map((c) => <TableCell key={c.titulo} className={cn('whitespace-normal', c.clase, c.derecha && 'text-right tabular-nums')}>{c.celda(x)}</TableCell>)}
                  {vista === 'eliminados' && (
                    <TableCell className="text-right">
                      <span className="inline-flex gap-1.5">
                        <Button size="sm" variant="outline" loading={ocupado === `restaurar-${x.id}`} onClick={() => accionEliminado(x, 'restaurar')}><Undo2Icon />Restaurar</Button>
                        <Button size="sm" variant="destructive-outline" loading={ocupado === `purgar-${x.id}`} onClick={() => accionEliminado(x, 'purgar')}><Trash2Icon />Para siempre</Button>
                      </span>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {marcados.size > 0 && (
            <div className="sticky bottom-2 z-10 mt-2 flex flex-wrap items-center gap-2 rounded-xl border bg-popover px-3 py-2 shadow-lg/10">
              <span className="me-auto text-sm"><b className="font-medium tabular-nums">{marcados.size}</b> {marcados.size === 1 ? 'marcado' : 'marcados'}</span>
              <Button size="sm" variant="ghost" onClick={() => setMarcados(new Set())}>Quitar marcas</Button>
              {vista === 'eliminados' ? <>
                <Button size="sm" variant="outline" loading={ocupado === 'varios-restaurar'} onClick={() => enVarios('restaurar')}><Undo2Icon />Restaurar</Button>
                <Button size="sm" variant="destructive-outline" loading={ocupado === 'varios-purgar'} onClick={() => enVarios('purgar')}><Trash2Icon />Para siempre</Button>
              </> : <Button size="sm" variant="destructive-outline" loading={ocupado === 'varios-baja'} onClick={() => enVarios('baja')}><Trash2Icon />{RECURSOS[recurso].ciclo ? 'A Eliminados' : 'Borrar'}</Button>}
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-muted-foreground text-xs">
            <span>{todas.length} {todas.length === 1 ? nombre : `${nombre}s`}{q && ` con «${q}»`}</span>
            <Paginador pagina={pagina} paginas={paginas} onCambio={setPagina} />
          </div>
        </div>
      )}

      <Hoja abierta={Boolean(hoja)} onCerrar={cerrar}
        titulo={hoja?.modo === 'nuevo' ? def.nuevoTitulo : hoja ? def.tituloItem(hoja.fila) : ''}
        nota={hoja?.modo === 'nuevo' ? 'Lo marcado con * hace falta.' : 'Toca un dato para cambiarlo. Nada se guarda hasta que confirmes.'}
        pie={hoja && <>
          {hoja.modo === 'editar' && <Button variant="destructive-outline" className="me-auto" onClick={() => aPapelera(hoja.fila)}><Trash2Icon />{RECURSOS[recurso].ciclo ? 'A Eliminados' : 'Borrar'}</Button>}
          <Button variant="ghost" onClick={cerrar}>Cancelar</Button>
          <Button loading={ocupado === 'guardar'} disabled={hoja.modo === 'editar' && !cambiosDe(campos, datosDe(campos, valores, hoja.fila), hoja.fila).length} onClick={guardar}>{hoja.modo === 'nuevo' ? 'Agregar' : 'Guardar'}</Button>
        </>}>
        {hoja && <ProveedorEstimados recurso={recurso} campos={campos} valores={valores} setValores={setValores} tiendas={Boolean(hoja.fila?.enlaces?.length)}><div className="grid grid-cols-[minmax(0,1fr)] gap-5">{extraHoja?.({ fila: hoja.fila, valores, setValores, cerrar, errores })}{esenciales ? <FormularioPlegado campos={campos} ademas={esenciales} fuera={fuera} valores={valores} onCambio={setValores} errores={errores} /> : <Formulario campos={campos} valores={valores} onCambio={setValores} errores={errores} />}</div></ProveedorEstimados>}
      </Hoja>
    </>
  )
}

function useListas(recursos) {
  const [listas, setListas] = useState(null)
  const [error, setError] = useState(null)
  const recargar = useCallback(() => Promise.all(recursos.map((r) => listar(r))).then((ls) => { setListas(Object.fromEntries(recursos.map((r, i) => [r, ls[i]]))); setError(null) }, setError), [recursos.join()]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { recargar() }, [recargar])
  return { listas, error, recargar }
}

/* ── Lo que trajo el asistente: los candidatos TAL COMO LLEGAN, como hoja de cálculo ──
   El título de la página, a veces sin marca (celda en rojo) y a veces de fuera de la
   Península (en amarillo). La vista entra barriendo de izquierda a derecha. */
// Como SeccionesDeslizables: la sección nueva entra deslizando 40 px con fundido y la vieja sale sin esperar.
const entraBarriendo = { initial: { opacity: 0, x: 40 }, animate: { opacity: 1, x: 0 }, exit: { opacity: 0, x: -40 }, transition: RESORTE_SECCION }
/**
 * La hoja es la mini-sheet de devl: se selecciona, se copia y pega desde otra hoja, se
 * ordena y se deshace. Lo que se corrige aquí (marca, modelo, precio, tienda) se junta y se
 * guarda de una vez, con confirmación; el candidato sigue pendiente hasta aprobarlo.
 */
const ORIGENES = { peninsula: 'Península', fuera: 'Fuera de la Península', extranjero: 'Extranjero' }
// Qué es la página de donde salió el candidato (backend: extractor.clasificar_fuente). Pedido: no descartar
// blogs ni fichas de fabricante, pero que se vea si se puede comprar ahí.
const FUENTE = { tienda: ['Tienda', 'success'], fabricante: ['No es tienda: fabricante', 'muted'], articulo: ['No es tienda: artículo', 'muted'], ficha_pdf: ['No es tienda: ficha PDF', 'muted'], listado: ['No es tienda: listado', 'muted'] }
const esTienda = (c) => !c.tipo_fuente || c.tipo_fuente === 'tienda'
const ChipFuente = ({ c }) => (FUENTE[c.tipo_fuente] ? <Chip tono={FUENTE[c.tipo_fuente][1]}>{FUENTE[c.tipo_fuente][0]}</Chip> : null)
const COLUMNAS_HOJA = [
  { key: 'modelo', label: 'Modelo o título de la página', width: 300 },
  { key: 'marca', label: 'Marca', width: 120 },
  { key: 'precio_mxn', label: 'Precio', type: 'number', width: 110, format: { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 } },
  { key: 'tienda', label: 'Tienda', width: 170 },
]
const aRenglon = (c) => ({ id: String(c.id), modelo: c.modelo || c.titulo_pagina || '', marca: c.marca ?? '', precio_mxn: c.precio_mxn ?? null, tienda: c.tienda ?? '' })
function HojaAsistente({ tipo, titulo, irA }) {
  const [datos, setDatos] = useState(null)
  const [version, setVersion] = useState(0)
  const [cambios, setCambios] = useState({}) // id -> { campo: valor }
  const [guardando, setGuardando] = useState(false)
  const traer = useCallback(() => { setDatos(null); listarCandidatos({ tipo, porPagina: 20 }).then(setDatos, () => setDatos({ candidatos: [], meta: { total: 0 } })) }, [tipo])
  // Al reaparecer (<Activity>) NO se vuelve a pedir ni se borran los cambios sin guardar: solo si cambió la consulta.
  const traerPrevio = useRef(null)
  useEffect(() => { if (traerPrevio.current === traer) return; traerPrevio.current = traer; traer(); setCambios({}) }, [traer])
  const filas = datos?.candidatos ?? []
  const originales = useMemo(() => Object.fromEntries(filas.map((c) => [String(c.id), aRenglon(c)])), [filas])
  if (!datos) return <EsqueletoTabla filas={8} casilla={false} />
  const total = datos.meta?.total ?? filas.length

  // Lo que cambió contra lo que llegó de la tienda, campo por campo.
  const alCambiar = (rows) => {
    const c = {}
    for (const r of rows) {
      const o = originales[r.id]
      if (!o) continue
      for (const k of ['modelo', 'marca', 'precio_mxn', 'tienda']) {
        const v = k === 'precio_mxn' ? (r[k] === '' || r[k] == null ? null : Number(r[k])) : String(r[k] ?? '').trim()
        if (v !== o[k]) (c[r.id] ??= {})[k] = v
      }
    }
    setCambios(c)
  }
  const n = Object.keys(cambios).length
  const guardar = async () => {
    const lista = Object.entries(cambios).flatMap(([id, cs]) => Object.entries(cs).map(([k, v]) => ({ etiqueta: `${originales[id].modelo.slice(0, 32)} · ${COLUMNAS_HOJA.find((x) => x.key === k).label.split(' ')[0]}`, antes: String(originales[id][k] ?? '—') || '—', despues: v == null || v === '' ? '—' : String(v) })))
    const ok = await confirmar({ titulo: `¿Guardar lo que corregiste en ${n} ${n === 1 ? 'candidato' : 'candidatos'}?`, descripcion: 'Siguen pendientes: se aprueban o descartan en Candidatos. Queda en su historial que se editó a mano.', confirmar: 'Guardar', riesgo: 'bajo', cambios: lista.slice(0, 10) })
    if (!ok) return
    setGuardando(true)
    try {
      const r = await Promise.allSettled(Object.entries(cambios).map(([id, cs]) => editarCandidato(id, cs)))
      const mal = r.filter((x) => x.status === 'rejected')
      if (mal.length) avisoError(mal[0].reason, `${mal.length} no se pudieron guardar.`)
      if (r.length - mal.length) avisoOk(`${r.length - mal.length} ${r.length - mal.length === 1 ? 'candidato corregido' : 'candidatos corregidos'}.`)
      setCambios({}); setVersion((v) => v + 1); traer()
    } finally { setGuardando(false) }
  }

  return (
    <div className="@container grid gap-3 bg-background p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <FileTextIcon className="size-4 text-muted-foreground" />
        <b className="font-medium text-[0.8125rem]">{tipo}-pendientes.csv</b>
        <span className="hidden text-muted-foreground @2xl:inline">lo que el asistente encontró en tiendas, tal como llegó</span>
        <span className="ms-auto flex h-7 min-w-0 max-w-full items-center gap-2 rounded-md border bg-muted/60 px-2 font-mono text-[0.6875rem] @2xl:max-w-80"><i className="text-muted-foreground">fx</i><span className="truncate">=CANDIDATOS("{tipo}"; "pendiente")</span></span>
      </div>
      {filas.length ? (
        <MiniSheet key={`${tipo}-${version}`} className="max-w-none" locale="es-MX" columns={COLUMNAS_HOJA} rows={filas.map(aRenglon)} onRowsChange={alCambiar} />
      ) : <p className="rounded-xl border border-dashed p-6 text-center text-muted-foreground text-sm">Nada pendiente de {titulo.toLowerCase()}: pide al asistente que busque.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <p className="me-auto min-w-0 text-muted-foreground">{n ? `${n} ${n === 1 ? 'candidato con cambios' : 'candidatos con cambios'} sin guardar.` : `${filas.length} de ${total} pendientes. Corrige aquí la marca, el modelo, el precio o la tienda; se aprueban en Candidatos.`}</p>
        {n > 0 && <Button size="sm" variant="ghost" onClick={() => { setCambios({}); setVersion((v) => v + 1) }}>Descartar cambios</Button>}
        {n > 0 ? <Button size="sm" loading={guardando} onClick={guardar}>Guardar cambios</Button> : <DropletButton size="sm" onClick={() => irA('candidatos')}>Revisar candidatos <ArrowRightIcon /></DropletButton>}
      </div>
    </div>
  )
}

/* ── Catálogo ─────────────────────────────────────────────────────────────── */

const detalleDe = {
  bombas: (b) => [b.tipo_bomba && (b.tipo_bomba === 'sumergible' ? 'Sumergible' : 'Superficie'), b.potencia_hp && `${num(b.potencia_hp)} HP`, b.carga_max_m && `hasta ${num(b.carga_max_m, 0)} m`, b.caudal_max_m3h && `${num(b.caudal_max_m3h)} m³/h`, b.fv_min_kwp != null && b.fv_max_kwp != null && `${num(b.fv_min_kwp)}–${num(b.fv_max_kwp)} kWp`],
  paneles: (p) => [p.potencia_w && `${num(p.potencia_w, 0)} W`, p.tipo_celda, p.eficiencia_pct && `${num(p.eficiencia_pct, 1)} %`],
  controladores: (c) => [c.tipo?.toUpperCase().replace('_', ' '), c.potencia_max_w && `${num(c.potencia_max_w, 0)} W`, c.voltaje_salida_v && `sale a ${c.voltaje_salida_v}`],
  tuberias: (t) => [MATERIAL[t.material] ?? t.material, t.diametro_nominal_pulg && `${num(t.diametro_nominal_pulg)}"`, t.diametro_interior_mm && `${num(t.diametro_interior_mm, 1)} mm interior`, t.longitud_tramo_m && `tramo de ${num(t.longitud_tramo_m, 0)} m`],
}
const estadoDe = (x) => [
  x.activo === false && <Chip key="i">Inactivo</Chip>,
  x.descontinuado && <Chip key="d" tono="destructive">Descontinuado</Chip>,
  x.riesgo_stock && <Chip key="r" tono="warning">Pocas en tienda</Chip>,
  x.candidatos_pendientes > 0 && <Chip key="c" tono="info">{x.candidatos_pendientes} por revisar</Chip>,
  x.mejor_descuento_pct && <Chip key="o" tono="success">−{Math.round(x.mejor_descuento_pct)} %</Chip>,
].filter(Boolean)

export function Catalogo({ irA }) {
  const { listas, error, recargar } = useListas(EQUIPO)
  const [recurso, setRecurso] = useState('bombas')
  const [vista, setVista] = useState('catalogo')
  if (!listas) return error ? <div className={marco}><Fallo error={error} reintentar={recargar} que="el catálogo" /></div> : <EsqueletoCatalogo />
  const filas = listas[recurso]
  const precios = filas.map((x) => x.precio_mxn).filter(conPrecio)
  const columnas = [
    { titulo: 'Producto', celda: (x) => <span className="grid gap-0.5"><b className="font-medium">{RECURSOS_CATALOGO[recurso].tituloItem(x)}</b><small className="text-muted-foreground text-xs">{detalleDe[recurso](x).filter(Boolean).join(', ')}</small></span> },
    { titulo: 'Estado', clase: 'max-md:hidden', celda: (x) => { const e = estadoDe(x); return <span className="flex flex-wrap gap-1">{e.length ? e : <Chip tono="success">Disponible</Chip>}</span> } },
    { titulo: 'Tiendas', clase: 'max-sm:hidden', derecha: true, celda: (x) => x.tiendas_con_precio || <span className="text-muted-foreground">—</span> },
    { titulo: 'Precio', derecha: true, celda: (x) => <b className="font-semibold">{pesos(x.precio_mxn)}</b> },
  ]
  return (
    <div className={marco}>
      <BotTiendas inicial={RECURSOS[recurso].tipo} />
      <Marco i={1} titulo="Catálogo de equipo" nota={`${filas.length} ${RECURSOS_CATALOGO[recurso].titulo.toLowerCase()}${precios.length ? `, desde ${pesos(Math.min(...precios))}` : ''}. Toca uno para ver o cambiar su ficha.`}
        extra={<Button size="sm" variant="ghost" onClick={() => irA('candidatos')}>Revisar candidatos</Button>}>
        <div className="-mx-px overflow-x-auto border-b px-3 py-2 [scrollbar-width:none]">
          <LiquidSegments size="sm" aria-label="Tipo de equipo" value={recurso} onValueChange={setRecurso} className="touch-pan-x"
            options={EQUIPO.map((r) => ({ value: r, label: RECURSOS_CATALOGO[r].titulo, count: listas[r].length }))} />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
          <LiquidSegments size="sm" aria-label="Qué ver" value={vista} onValueChange={setVista}
            options={[{ value: 'catalogo', label: 'Catálogo', count: filas.length }, { value: 'asistente', label: 'Lo que trajo el asistente' }, { value: 'reglas', label: 'Reglas del bot' }]} />
        </div>
        <div className="relative">
        <AnimatePresence mode="popLayout" initial={false}>
        {vista === 'reglas' ? <motion.div key="reglas" {...entraBarriendo}><ReglasBot className="p-3 @xl:p-4" /></motion.div> : vista === 'asistente' ? <motion.div key="hoja" {...entraBarriendo}><HojaAsistente tipo={RECURSOS[recurso].tipo} titulo={RECURSOS_CATALOGO[recurso].titulo} irA={irA} /></motion.div> : (
        <motion.div key={`libro-${recurso}`} {...entraBarriendo}>
        <TablaRecurso key={recurso} recurso={recurso} filas={filas} recargar={recargar} columnas={columnas}
          buscarEn={(x) => `${x.marca ?? ''} ${x.modelo ?? ''} ${x.clave ?? ''} ${x.proveedor ?? ''}`}
          esenciales={['activo']} fuera={(v) => camposVisuales(recurso, RECURSOS_CATALOGO[recurso].campos, v)}
          extraHoja={({ fila, valores, setValores, cerrar, errores }) => <>
            <AvisoDatosFaltantes campos={RECURSOS_CATALOGO[recurso].campos} valores={valores} />
            <FichaVisual recurso={recurso} campos={RECURSOS_CATALOGO[recurso].campos} valores={valores} setValores={setValores} errores={errores} />
            <DesempenoEquipo recurso={recurso} valores={valores} catalogo={filas} id={fila?.id} />
            {fila && <DocumentosProducto key={`d${fila.id}`} recurso={recurso} producto={fila} />}
            {fila && <div id="tiendas-revisadas"><TiendasProducto key={fila.id} recurso={recurso} producto={fila} alCambiar={recargar} /></div>}
            {fila && <PorRevisarProducto key={`r${fila.id}`} recurso={recurso} producto={fila} alCambiar={recargar} />}
            {fila && <VersionesProducto key={`v${fila.id}`} recurso={recurso} producto={fila} alCambiar={(o) => { recargar(); if (o?.cerrar) cerrar() }} />}
          </>} />
        </motion.div>)}
        </AnimatePresence>
        </div>
      </Marco>
    </div>
  )
}

/* ── Candidatos ──────────────────────────────────────────────────────────────
   Los pendientes REALES (catalogo.producto_candidato), de 20 en 20. Aprobar abre
   la ficha prellenada con lo que trajo el asistente (alta nueva, o actualizar la
   ficha del producto que sugiere); Descartar lo saca de la cola. Las dos piden
   confirmación. Arriba, el bot que los busca. */
const NOMBRE_TIPO_CAND = { bomba: 'Bomba', panel_solar: 'Panel solar', controlador: 'Controlador', tuberia: 'Accesorio' }
const ICONO_TIPO_CAND = {
  todos: <Layers2Icon className="size-4" />, bomba: <DropletsIcon className="size-4" />, panel_solar: <SunIcon className="size-4" />,
  controlador: <CpuIcon className="size-4" />, tuberia: <WrenchIcon className="size-4" />,
}
const nombreCand = (c) => { const m = c.modelo || c.titulo_pagina || `Candidato #${c.id}`; return c.marca && !m.toLowerCase().includes(c.marca.toLowerCase()) ? `${c.marca} ${m}` : m }

export function Candidatos({ movil }) {
  const { listas } = useListas(EQUIPO)
  const [filtro, setFiltro] = useState({ tipo: '', origen: '', completo: false, desde: '', hasta: '' })
  const [pagina, setPagina] = useState(1)
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState(null)
  const [selId, setSelId] = useState(null)
  const [aprobando, setAprobando] = useState(null) // { c, recurso, modo, producto }
  const [valores, setValores] = useState({})
  const [errores, setErrores] = useState({})
  const [ocupado, setOcupado] = useState(false)
  const [marcados, setMarcados] = useState(() => new Set())
  const [juntando, setJuntando] = useState(null)
  const [ocultos, setOcultos] = useState(null) // { clave, total, porFiltro } solo si la página sale vacía con filtros

  const cargarCalendarioCand = useCallback((o) => candidatosPorHora({ ...o, tipo: filtro.tipo || null }), [filtro.tipo])
  const traer = useCallback(() => listarCandidatos({ tipo: filtro.tipo || null, origen: filtro.origen, completo: filtro.completo, desde: filtro.desde, hasta: filtro.hasta, pagina }).then((d) => { setDatos(d); setError(null) }, setError), [filtro, pagina])
  // Al reaparecer (<Activity>) se vuelve a pedir en silencio (la lista sigue a la vista), pero la selección solo se borra si cambió la consulta.
  const traerPrevio = useRef(traer)
  useEffect(() => { traer(); if (traerPrevio.current !== traer) { traerPrevio.current = traer; setMarcados(new Set()) } }, [traer])
  useAlCambiarCandidatos(traer)
  const descartarMarcados = async () => {
    const cs = cola.filter((c) => marcados.has(c.id))
    const ok = await confirmar({ titulo: `¿Descartar ${cs.length} candidatos?`, descripcion: 'No entran al catálogo. Si el asistente los vuelve a encontrar en otra tienda, regresan como reingresados.', confirmar: 'Descartar', riesgo: 'medio', cambios: cs.slice(0, 6).map((c) => ({ etiqueta: 'Candidato', antes: `${nombreCand(c)} · ${c.tienda}` })).concat(cs.length > 6 ? [{ etiqueta: 'y', antes: `${cs.length - 6} más` }] : []) })
    if (!ok) return
    try {
      const r = await descartarVariosCandidatos([...marcados])
      if (r?.ok?.length) avisoOk(`${r.ok.length} descartados.`)
      if (r?.fallidos?.length) avisoError(`${r.fallidos.length} no se pudieron: ${r.fallidos[0].error}`)
      setMarcados(new Set()); traer(); recargarConteos()
    } catch (err) { avisoError(err, 'No se pudieron descartar.') }
  }

  const cola = datos?.candidatos ?? []
  // Página vacía CON filtros: cuántos pendientes se esconden y cuál filtro los esconde. El servidor solo cuenta
  // lo que pasa los filtros, así que se le pregunta de nuevo sin cada filtro (peticiones de 1 fila, solo aquí).
  const vacia = Boolean(datos) && cola.length === 0
  const claveFiltro = `${filtro.tipo}|${filtro.origen}|${filtro.completo}|${filtro.desde}|${filtro.hasta}`
  useEffect(() => {
    const activos = [filtro.tipo && 'tipo', filtro.origen && 'origen', filtro.completo && 'completo'].filter(Boolean)
    if (!vacia || !activos.length) return undefined
    let vivo = true
    const sin = (quitar) => listarCandidatos({ tipo: quitar.includes('tipo') ? null : filtro.tipo || null, origen: quitar.includes('origen') ? '' : filtro.origen, completo: !quitar.includes('completo') && filtro.completo, desde: filtro.desde, hasta: filtro.hasta, pagina: 1, porPagina: 1 }).then((d) => d.meta?.total ?? 0)
    Promise.all([sin(activos), ...activos.map((k) => sin([k]))]).then(([total, ...uno]) => { if (vivo) setOcultos({ clave: claveFiltro, total, porFiltro: Object.fromEntries(activos.map((k, i) => [k, uno[i]])) }) }, () => {})
    return () => { vivo = false }
  }, [vacia, filtro, claveFiltro])
  const sinVer = vacia && ocultos?.clave === claveFiltro ? ocultos : null // el conteo de OTROS filtros ya no vale
  const quitarFiltro = (k) => { setFiltro((f) => ({ ...f, ...(k === 'todos' ? { tipo: '', origen: '', completo: false, desde: '', hasta: '' } : { [k]: k === 'tipo' || k === 'origen' ? '' : false }) })); setPagina(1) }
  // En el teléfono NO se elige nadie solo: la ficha se abre en una hoja al tocar, y
  // abrirla sola al entrar taparía la lista. En pantalla ancha sí, que ahí conviven.
  const sel = cola.find((c) => c.id === selId) ?? (movil ? null : cola[0])
  const quitar = (c) => {
    const i = cola.findIndex((x) => x.id === c.id)
    setDatos((d) => ({ ...d, candidatos: d.candidatos.filter((x) => x.id !== c.id), meta: { ...d.meta, total: Math.max(0, (d.meta?.total ?? 1) - 1) } }))
    setSelId(cola[i + 1]?.id ?? cola[i - 1]?.id ?? null)
    recargarConteos()
  }

  // `corregidos`: lo que el técnico ya cambió en la ficha del candidato, aunque no lo haya guardado.
  const pedirAprobar = (c, corregidos = {}) => {
    const recurso = RECURSO_DE_TIPO[c.tipo_producto]
    if (!recurso) { avisoError(`Tipo de producto sin soporte: «${c.tipo_producto}».`); return }
    const campos = RECURSOS_CATALOGO[recurso].campos
    const specs = c.specs_detectadas ?? {}
    if (c.producto_relacionado_id) {
      const producto = listas?.[recurso]?.find((x) => x.id === c.producto_relacionado_id)
      if (!producto) { avisoError('El producto que este candidato sugiere actualizar ya no existe.'); return }
      setValores({ ...valoresDe(campos, { ...producto, ...specs }), ...corregidos })
      setAprobando({ c, recurso, modo: 'actualizar_ficha', producto, resaltar: [...Object.keys(specs), ...Object.keys(corregidos)] })
    } else {
      setValores({ ...valoresDe(campos, { marca: c.marca ?? '', modelo: c.modelo || c.titulo_pagina || '', precio_mxn: conPrecio(c.precio_mxn) ? c.precio_mxn : '', activo: true, ficha_tecnica_url: /\.pdf($|\?)/i.test(c.url ?? '') ? c.url : '', ...specs }), ...corregidos })
      setAprobando({ c, recurso, modo: 'nuevo', resaltar: [c.marca && 'marca', (c.modelo || c.titulo_pagina) && 'modelo', conPrecio(c.precio_mxn) && 'precio_mxn', ...Object.keys(specs), ...Object.keys(corregidos)].filter(Boolean) })
    }
    setErrores({})
  }
  const corregido = (nuevo) => setDatos((d) => ({ ...d, candidatos: d.candidatos.map((x) => (x.id === nuevo.id ? nuevo : x)) }))
  const marcadosCs = cola.filter((c) => marcados.has(c.id))
  const mismoTipo = marcadosCs.length > 1 && marcadosCs.every((c) => c.tipo_producto === marcadosCs[0].tipo_producto)

  const aprobar = async () => {
    const { c, recurso, modo, producto } = aprobando
    const campos = RECURSOS_CATALOGO[recurso].campos
    let r = { errores: {}, valores, estimados: estimadosVigentes(valores) }
    if (modo === 'nuevo') {
      setOcupado(true)
      r = await conEstimados({ tipo: c.tipo_producto, campos, valores, boton: 'Agregar con estimados', extra: [{ etiqueta: 'Nuevo', despues: `${nombreCand(c)}, ${pesos(c.precio_mxn)} en ${c.tienda}` }] }).finally(() => setOcupado(false))
      if (r.cancelado) return
    }
    setErrores(r.errores)
    const nErr = Object.keys(r.errores).length
    if (nErr) { avisoError(r.aviso ?? `Falta ${nErr === 1 ? 'un dato' : `${nErr} datos`} para darlo de alta.`); return }
    const d = datosDe(campos, r.valores, modo === 'nuevo' ? null : producto)
    const extra = (c.fuentes_adicionales ?? []).filter((f) => f.activo !== false && f.url && f.url !== c.url).length
    const ok = r.confirmado ? true : await confirmar({
      titulo: modo === 'nuevo' ? `¿Agregar ${nombreCand(c)} al catálogo?` : `¿Actualizar ${RECURSOS_CATALOGO[recurso].tituloItem(producto)}?`,
      descripcion: modo === 'nuevo' ? `Queda en el catálogo real con ${1 + extra} ${extra ? 'tiendas' : 'tienda'}, y el cálculo ya puede proponerlo.` : 'La ficha de un producto que ya está en uso cambia con estos datos, y la tienda se suma a sus enlaces.',
      confirmar: modo === 'nuevo' ? 'Agregar' : 'Actualizar', riesgo: modo === 'nuevo' ? 'bajo' : 'medio',
      cambios: modo === 'nuevo' ? [{ etiqueta: 'Nuevo', despues: `${nombreCand(c)} · ${pesos(c.precio_mxn)} en ${c.tienda}` }] : cambiosDe(campos, d, producto).slice(0, 8),
    })
    if (!ok) return
    setOcupado(true)
    try {
      await aprobarCandidato(c.id, modo === 'nuevo' ? { modo, datos: d, estimados: r.estimados } : { modo, campos: d, productoId: producto.id, estimados: r.estimados })
      avisoOk(extra ? `Aprobado con ${1 + extra} tiendas.` : 'Candidato aprobado.')
      setAprobando(null); quitar(c)
    } catch (err) {
      setErrores(Object.fromEntries(Object.entries(err?.data?.detalle ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v[0] : String(v)])))
      avisoError(err, 'No se pudo aprobar.')
    } finally { setOcupado(false) }
  }

  const descartar = async (c) => {
    const ok = await confirmar({ titulo: `¿Descartar ${nombreCand(c)}?`, descripcion: 'No entra al catálogo. Si el asistente lo vuelve a encontrar en otra tienda, regresa aquí como reingresado.', confirmar: 'Descartar', riesgo: 'medio', cambios: [{ etiqueta: 'Candidato', antes: `${nombreCand(c)} · ${c.tienda}`, despues: 'Descartado' }] })
    if (!ok) return
    try { await descartarCandidato(c.id); avisoOk('Candidato descartado.'); quitar(c) } catch (err) { avisoError(err, 'No se pudo descartar.') }
  }

  useEffect(() => {
    const k = (e) => { if (aprobando || !sel || e.target.closest('input, textarea, select') || document.querySelector('[data-confirmar]')) return; if (e.key === 'ArrowRight') pedirAprobar(sel); if (e.key === 'ArrowLeft') descartar(sel) }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  })

  const meta = datos?.meta
  return (
    <div className={cn(marco, '@4xl:grid-cols-12')}>
      <BotTiendas className="@4xl:col-span-12" />

      <motion.section {...ent(1)} className="grid gap-3 rounded-2xl border bg-card p-4 @xl:p-5 @4xl:col-span-12 @4xl:grid-cols-[auto_minmax(0,1fr)] @4xl:items-center">
        {/* Como el stats-band de devl: la cifra arriba y lo que cuenta debajo, en una sola columna
            (igual en el teléfono). Color de texto normal: pendientes no es una alerta. El segundo
            número va en su propio renglón y con palabras, para que «0» no se lea como una «O». */}
        <div className="flex items-start gap-3">
          <span aria-hidden className={cn('grid size-10 shrink-0 place-items-center rounded-xl', meta?.total ? 'bg-warning/12 text-warning-foreground' : 'bg-success/10 text-success-foreground')}><InboxIcon className="size-5" /></span>
          <dl className="flex min-w-0 flex-col gap-1.5">
            <dt className="order-2 font-medium text-sm">{meta?.total === 1 ? 'Candidato por revisar' : 'Candidatos por revisar'}</dt>
            <dd className="order-1 font-semibold text-[40px] leading-none tracking-tight tabular-nums"><Odometer value={meta?.total ?? 0} locale="es-MX" /></dd>
            <dd className="order-3 grid gap-1.5 text-muted-foreground text-xs">
              <span>{meta?.listos == null ? 'Los trajo el asistente de tiendas en línea'
                : meta.listos === 0 ? 'Ninguno trae todavía todos sus datos'
                  : meta.listos === meta.total ? 'Todos traen sus datos completos'
                    : <><b className="font-normal tabular-nums">{meta.listos}</b> de <b className="font-normal tabular-nums">{meta.total}</b> {meta.listos === 1 ? 'trae' : 'traen'} todos sus datos</>}</span>
              {meta?.listos != null && meta.total > 0 && (
                <span aria-hidden className="h-1.5 w-full max-w-48 overflow-hidden rounded-full bg-muted">
                  <motion.span className="block h-full rounded-full" style={{ background: 'var(--success)' }} initial={{ width: 0 }} animate={{ width: `${Math.round((meta.listos / meta.total) * 100)}%` }} transition={{ type: 'spring', stiffness: 160, damping: 24 }} />
                </span>
              )}
            </dd>
          </dl>
        </div>
        {/* Tres controles para tres cosas distintas: el TIPO (las pestañas de gota de devl: en angosto,
            solo el elegido dice su nombre y los demás su icono), el ORIGEN (Todas, Península, Fuera de la
            Península, Extranjero; en el teléfono, «Fuera» para que quepa) y «Solo con todos sus datos»,
            un interruptor que se suma a lo demás. Cada uno en su renglón: ninguno queda escondido al
            final de una tira con desplazamiento. */}
        <div className="grid min-w-0 gap-3 @4xl:justify-items-end">
          <DripTabs orientation="horizontal" aria-label="Tipo de equipo" value={filtro.tipo || 'todos'}
            onValueChange={(v) => { setFiltro((f) => ({ ...f, tipo: v === 'todos' ? '' : v })); setPagina(1) }}
            // Ancho DEFINIDO: la tira es un contenedor (@container) y sin ancho propio se encogía a nada.
            className="w-full max-w-[36rem] rounded-xl shadow-none [&>[role=tablist]]:border-b-0 pointer-coarse:[&_[role=tab]]:h-10"
            items={[['todos', 'Todos'], ...Object.entries(NOMBRE_TIPO_CAND)].map(([t, l]) => ({ value: t, label: l, icon: ICONO_TIPO_CAND[t] }))} />
          <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
            <LiquidSegments size="sm" aria-label="Origen" value={filtro.origen || 'todas'} className="touch-pan-x"
              onValueChange={(v) => { setFiltro((f) => ({ ...f, origen: v === 'todas' ? '' : v })); setPagina(1) }}
              options={[{ value: 'todas', label: 'Todas' }, { value: 'peninsula', label: 'Península' }, { value: 'fuera', label: movil ? 'Fuera' : 'Fuera de la Península' }, { value: 'extranjero', label: 'Extranjero' }]} />
          </div>
          <div className="grid @xl:flex @xl:flex-wrap @xl:items-center @xl:gap-x-5 @xl:gap-y-2">
            <LiquidSwitch size="sm" className="min-h-11 items-center @xl:min-h-0" checked={filtro.completo} onCheckedChange={(v) => { setFiltro((f) => ({ ...f, completo: v })); setPagina(1) }} label="Solo con todos sus datos" />
          </div>
        </div>
      </motion.section>
      <CalendarioHallazgos className="@4xl:col-span-12" claveMemoria="candidatos" valor={filtro} refresco={filtro.tipo} cargar={cargarCalendarioCand} onCambio={(f) => { setFiltro((x) => ({ ...x, ...f })); setPagina(1) }} />

      {!datos ? <div className="@4xl:col-span-12">{error ? <Fallo error={error} reintentar={traer} que="los candidatos" /> : <Carga texto="Trayendo candidatos" />}</div> : (
        <>
          <motion.section {...ent(2)} className="@container overflow-hidden rounded-2xl border bg-card @4xl:col-span-5">
            <header className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
              <LiquidCheckbox size="sm" label={marcados.size ? `${marcados.size} ${marcados.size === 1 ? 'marcado' : 'marcados'}` : 'Pendientes'} checked={cola.length > 0 && cola.every((c) => marcados.has(c.id))} fill={marcados.size && !cola.every((c) => marcados.has(c.id)) ? 0.5 : 0}
                onCheckedChange={(v) => setMarcados(v ? new Set(cola.map((c) => c.id)) : new Set())} />
              {marcados.size ? (
                <span className="flex flex-wrap gap-1.5">
                  {marcados.size > 1 && <Button size="xs" variant="outline" disabled={!mismoTipo} title={mismoTipo ? undefined : 'Para juntarlos tienen que ser del mismo tipo de equipo'} onClick={() => setJuntando(marcadosCs)}><Layers2Icon />Juntar en uno</Button>}
                  <Button size="xs" variant="destructive-outline" onClick={descartarMarcados}><XIcon />Descartar {marcados.size}</Button>
                </span>
              ) : <span className="text-muted-foreground text-xs">página {meta?.pagina ?? 1} de {meta?.paginas ?? 1}</span>}
            </header>
            <ul className="divide-y">
              {/* Sin motion.li con layout ni AnimatePresence: medido, hacían ~1,6 s del cambio de categoría (CPU ×4). */}
              {cola.map((c) => (
                  <li key={c.id} className="relative">
                    {/* z-[1]: basta para ir sobre su propia fila. Con z-10 se pintaba ENCIMA de la
                        barra de pestañas (también z-10) al pasar por debajo de ella al desplazar. */}
                    <span className="absolute top-3.5 left-3 z-[1]"><LiquidCheckbox size="sm" aria-label={`Marcar ${nombreCand(c)}`} checked={marcados.has(c.id)} onCheckedChange={(v) => setMarcados((m) => { const n = new Set(m); if (v) n.add(c.id); else n.delete(c.id); return n })} /></span>
                    <button type="button" onClick={() => setSelId(c.id)} aria-current={sel?.id === c.id}
                      className={cn('relative grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 py-3 ps-11 pe-4 text-left transition-colors', sel?.id === c.id ? 'bg-accent/70' : 'hover:bg-accent/40', marcados.has(c.id) && 'bg-primary/5')}>
                      <span className="min-w-0"><b className="line-clamp-2 font-medium text-sm leading-snug">{nombreCand(c)}</b><small className="text-muted-foreground text-xs">{NOMBRE_TIPO_CAND[c.tipo_producto] ?? c.tipo_producto}, {c.tienda}</small></span>
                      <span className={cn('text-end font-medium text-sm tabular-nums', !conPrecio(c.precio_mxn) && 'font-normal text-muted-foreground text-xs')}>{conPrecio(c.precio_mxn) ? pesos(c.precio_mxn) : 'Sin precio'}</span>
                      <span className="col-span-2 flex flex-wrap gap-1">
                        <ChipFuente c={c} />
                        {!conPrecio(c.precio_mxn) && esTienda(c) && <Chip tono="warning">Falta el precio</Chip>}
                        {c.en_peninsula && <Chip tono="success">Península</Chip>}
                        {c.envia_zona_rural && <Chip tono="info">Zona rural</Chip>}
                        {c.descuento_pct && <Chip tono="warning">−{Math.round(c.descuento_pct)} %</Chip>}
                        {c.producto_relacionado_id && <Chip tono="primary">Actualiza uno del catálogo</Chip>}
                        {c.posible_duplicado && !c.producto_relacionado_id && (
                          <span title={`Se parece a ${c.posible_duplicado.marca ?? ''} ${c.posible_duplicado.modelo} del catálogo (similitud ${c.posible_duplicado.coseno.toFixed(2)})`}><Chip tono="warning">Posible duplicado</Chip></span>
                        )}
                        {c.reingresado && <Chip>Reingresado</Chip>}
                        {!c.marca && <Chip>Sin marca</Chip>}
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
            {cola.length === 0 && (
              <div className="grid gap-3 p-5">
                <Consejo animo="feliz" titulo={sinVer?.total ? `${sinVer.total} ${sinVer.total === 1 ? 'pendiente escondido' : 'pendientes escondidos'} por los filtros` : 'Nada pendiente con esos filtros'}>
                  {sinVer?.total ? 'No es que el asistente no haya traído nada: los filtros de arriba los ocultan.'
                    : filtro.tipo || filtro.origen || filtro.completo ? 'Puede que algún filtro esté ocultando candidatos. Quita alguno, o pide al asistente que busque más.' : 'Pide al asistente que busque más.'}
                </Consejo>
                {sinVer?.total > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(sinVer.porFiltro).filter(([, n]) => n > 0).map(([k, n]) => (
                      <Button key={k} size="sm" variant="outline" onClick={() => quitarFiltro(k)}>Quitar «{k === 'tipo' ? NOMBRE_TIPO_CAND[filtro.tipo] : k === 'origen' ? `Origen: ${ORIGENES[filtro.origen]}` : 'Solo con todos sus datos'}» y ver {n}</Button>
                    ))}
                    {!Object.values(sinVer.porFiltro).some((n) => n > 0) && <Button size="sm" variant="outline" onClick={() => quitarFiltro('todos')}>Quitar los filtros y ver {sinVer.total}</Button>}
                  </div>
                )}
              </div>
            )}
            {(meta?.paginas ?? 1) > 1 && <div className="border-t py-2"><Paginador pagina={pagina} paginas={meta.paginas} onCambio={(p) => { setPagina(p); setSelId(null) }} /></div>}
          </motion.section>

          {/* Teléfono: la ficha se abre en una hoja encima de la lista. Antes vivía debajo,
              así que tocar un candidato obligaba a bajar hasta el final de la lista para
              verlo, y al volver se perdía el sitio. Pantalla ancha: a la derecha, como estaba. */}
          {!movil && (
            <div className="@4xl:col-span-7">
              <AnimatePresence mode="wait">
                {sel ? <FichaCandidato key={sel.id} c={sel} movil={false} catalogo={listas?.[RECURSO_DE_TIPO[sel.tipo_producto]] ?? []} onAprobar={(corregidos) => pedirAprobar(sel, corregidos)} onDescartar={() => descartar(sel)} onCorregido={corregido} /> : (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="grid h-full place-items-center rounded-2xl border bg-card p-6">
                    <Consejo animo="feliz" titulo="Revisaste esta página">Pasa a la siguiente o cambia los filtros.</Consejo>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </>
      )}

      {/* La ficha del candidato en el teléfono. `movil={false}` dentro: la hoja ya se
          arrastra para cerrarse, y dos arrastres anidados se pelean; aquí se aprueba y
          se descarta con los botones del pie de la ficha. */}
      {movil && (
        <Hoja abierta={Boolean(sel)} onCerrar={() => setSelId(null)} titulo={sel ? nombreCand(sel) : ''}
          nota={sel ? 'Revisa lo que trajo la tienda, corrige y aprueba o descarta.' : undefined}>
          {sel && <FichaCandidato key={sel.id} c={sel} movil={false} enHoja catalogo={listas?.[RECURSO_DE_TIPO[sel.tipo_producto]] ?? []}
            onAprobar={(corregidos) => pedirAprobar(sel, corregidos)} onDescartar={() => descartar(sel)} onCorregido={corregido} />}
        </Hoja>
      )}

      <Hoja abierta={Boolean(aprobando)} onCerrar={() => setAprobando(null)}
        titulo={aprobando?.modo === 'actualizar_ficha' ? `Actualizar ${RECURSOS_CATALOGO[aprobando.recurso].tituloItem(aprobando.producto)}` : aprobando ? `Dar de alta: ${nombreCand(aprobando.c)}` : ''}
        nota={aprobando?.modo === 'actualizar_ficha' ? 'Lo que trajo la tienda va marcado. Cambia solo lo que quieras aplicar.' : 'Prellenado con lo que trajo la tienda (marcado). Revisa y completa lo que falte.'}
        pie={aprobando && <><Button variant="ghost" onClick={() => setAprobando(null)}>Seguir revisando</Button><Button loading={ocupado} onClick={aprobar}><CheckIcon />{aprobando.modo === 'nuevo' ? 'Agregar al catálogo' : 'Actualizar la ficha'}</Button></>}>
        {aprobando && (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
            <a href={aprobando.c.url} target="_blank" rel="noreferrer noopener" className="flex items-center gap-2 rounded-xl bg-muted/50 p-3 text-sm hover:bg-muted"><StoreIcon className="size-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate">{aprobando.c.titulo_pagina || aprobando.c.modelo}</span><b className="tabular-nums">{pesos(aprobando.c.precio_mxn)}</b><ExternalLinkIcon className="size-3.5 text-muted-foreground" /></a>
            <ProveedorEstimados recurso={aprobando.recurso} campos={RECURSOS_CATALOGO[aprobando.recurso].campos} valores={valores} setValores={setValores}>
              <FichaVisual recurso={aprobando.recurso} campos={RECURSOS_CATALOGO[aprobando.recurso].campos} valores={valores} setValores={setValores} errores={errores} />
              <DesempenoEquipo recurso={aprobando.recurso} valores={valores} catalogo={listas?.[aprobando.recurso] ?? []} id={aprobando.producto?.id} />
              <FormularioPlegado campos={RECURSOS_CATALOGO[aprobando.recurso].campos} fuera={camposVisuales(aprobando.recurso, RECURSOS_CATALOGO[aprobando.recurso].campos, valores)} valores={valores} onCambio={setValores} errores={errores} resaltar={aprobando.resaltar} />
            </ProveedorEstimados>
          </div>
        )}
      </Hoja>

      {juntando && <JuntarCandidatos key={juntando.map((c) => c.id).join()} abierta candidatos={juntando} catalogo={listas?.[RECURSO_DE_TIPO[juntando[0].tipo_producto]] ?? []}
        onCerrar={() => setJuntando(null)} alTerminar={() => { setJuntando(null); setMarcados(new Set()); setSelId(null); traer(); recargarConteos() }} />}
    </div>
  )
}

/**
 * Dónde se vende el candidato: la página de donde salió y las demás tiendas que encontró el
 * asistente (o que se buscaron aquí con «Buscar en más tiendas»). Cada una se queda o se quita
 * (las que se quedan entran como tiendas del producto al aprobarlo) y su precio se puede usar.
 */
function TiendasCandidato({ c, campos, valores, setValores, inicial, onCorregido }) {
  const b = useBusqueda(`candidato:${c.id}`)
  const buscando = b && !b.terminadaEn
  // Acaba de terminar: hasta que se pueda repetir, el botón espera (y la línea dice hasta cuándo).
  const enEspera = Boolean(b?.esperaHasta)
  const [ocupado, setOcupado] = useState(null)
  const extra = (c.fuentes_adicionales ?? []).filter((f) => f.url && f.url !== c.url)
  const filas = [{ id: 'origen', url: c.url, tienda: c.tienda, precio_mxn: c.precio_mxn, activo: true, origen: true }, ...extra.map((f) => ({ ...f, activo: f.activo !== false }))]
  const conP = filas.filter((f) => f.activo && conPrecio(f.precio_mxn))
  const min = conP.length ? Math.min(...conP.map((f) => Number(f.precio_mxn))) : null
  const max = conP.length ? Math.max(...conP.map((f) => Number(f.precio_mxn))) : null
  const activas = filas.filter((f) => f.activo).length
  // Lo que dice cada tienda del equipo, dato por dato (las extra traen sus specs desde que el asistente las guarda).
  const dice = (f, k) => (k === 'precio_mxn' ? (conPrecio(f.precio_mxn) ? Number(f.precio_mxn) : null) : k === 'marca' ? f.marca : k === 'modelo' ? f.modelo : f.specs_detectadas?.[k])
  const origen = { ...filas[0], marca: c.marca, modelo: c.modelo || c.titulo_pagina, specs_detectadas: c.specs_detectadas }
  const columnas = [origen, ...filas.slice(1).filter((f) => f.activo)]
  const datos = columnas.length > 1 ? campos.filter((k) => k.clave !== 'activo' && k.tipo !== 'derivado' && k.tipo !== 'tabla' && columnas.filter((f) => dice(f, k.clave) != null && dice(f, k.clave) !== '').length >= (k.clave === 'precio_mxn' ? 2 : 1) && columnas.slice(1).some((f) => dice(f, k.clave) != null)) : []

  const buscar = async () => { try { await buscarMasTiendasCandidato(c.id, nombreCand(c)) } catch (err) { avisoError(err, 'No se pudo lanzar la búsqueda.') } }
  const alternar = async (f, quedar) => {
    const ok = await confirmar(quedar
      ? { titulo: `¿Devolver ${f.tienda ?? 'esta tienda'}?`, descripcion: 'Vuelve a contar: al aprobar, se suma como tienda del producto.', confirmar: 'Devolver', riesgo: 'bajo', cambios: [{ etiqueta: 'Tienda', antes: 'Quitada', despues: f.tienda }] }
      : { titulo: `¿Quitar ${f.tienda ?? 'esta tienda'}?`, descripcion: 'Al aprobar no se suma al producto. Queda guardada por si la quieres devolver.', confirmar: 'Quitar', riesgo: 'medio', cambios: [{ etiqueta: 'Tienda', antes: f.tienda, despues: 'Quitada' }] })
    if (!ok) return
    setOcupado(f.id)
    try { const r = await (quedar ? restaurarFuenteCandidato : quitarFuenteCandidato)(c.id, f.id); if (r?.candidato) onCorregido?.(r.candidato); avisoOk(quedar ? 'Tienda devuelta.' : 'Tienda quitada.') }
    catch (err) { avisoError(err, 'No se pudo cambiar la tienda.') } finally { setOcupado(null) }
  }

  // minmax(0,1fr): la tabla de tiendas se desplaza sola; con pistas «auto» estiraba la sección entera.
  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="me-auto min-w-0">
          <h3 className="font-medium text-sm">Dónde se vende</h3>
          <p className="text-muted-foreground text-xs">{activas === 1 ? 'Una tienda.' : `${activas} tiendas${min != null && max > min ? `, de ${pesos(min)} a ${pesos(max)}` : ''}.`} Las que se quedan se suman al producto al aprobarlo.</p>
        </div>
        {filas.length > 1 && <DropletButton size="sm" disabled={buscando || enEspera} onClick={buscar}><SearchIcon /><span className="inline-grid text-center"><span aria-hidden className="invisible col-start-1 row-start-1">Buscar en más tiendas</span><span className="col-start-1 row-start-1">{buscando ? 'Buscando…' : 'Buscar en más tiendas'}</span></span></DropletButton>}
      </div>
      {/* Con una sola tienda, buscar en otras es lo siguiente que hay que hacer: va al frente, no escondido. */}
      {/* Rejilla y no flex: con `flex-1` el texto se encogía hasta su palabra más larga y
          salía UNA palabra por renglón con el botón encima, en cuanto la tarjeta se
          estrechaba. Aquí el texto siempre ocupa su columna entera, y en pantalla
          angosta el botón baja a su propio renglón. */}
      {filas.length === 1 && !buscando && (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 rounded-xl border border-primary/25 bg-primary/6 p-3 @md:grid-cols-[auto_minmax(0,1fr)_auto] @md:items-center">
          <SearchIcon className="size-5 shrink-0 text-primary" />
          <p className="min-w-0 text-sm"><b className="font-medium">Solo se conoce en esta tienda.</b> <span className="text-muted-foreground">Búscalo en otras para comparar precio y datos, y quedarte con lo mejor de cada una.</span></p>
          {/* Con letra grande no cabe en una línea: puede partirse y crecer (no salirse). */}
          <DropletButton disabled={buscando || enEspera} onClick={buscar} className="col-span-2 h-auto min-h-9 w-full whitespace-normal py-1.5 text-center @md:col-span-1 @md:w-auto"><SearchIcon />Buscar en más tiendas</DropletButton>
        </div>
      )}
      {/* La búsqueda en una línea (status-pill de devl); el relé completo, solo si lo quieres ver. */}
      {b && (
        <details className="group overflow-hidden rounded-xl border">
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-2 text-xs [&::-webkit-details-marker]:hidden">
            {b.error ? <span className="font-medium text-destructive-foreground">La búsqueda {queHace(b)}</span>
              : <StatusPill size="sm" phases={[queHace(b)]} done={Boolean(b.terminadaEn)} doneLabel={b.nuevos ? `${b.nuevos} ${b.nuevos === 1 ? 'tienda más' : 'tiendas más'}` : 'sin tiendas nuevas'} />}
            <span className={cn('min-w-0 flex-1 text-muted-foreground', !b.nota && 'truncate')}>{b.error ?? b.nota ?? (b.terminadaEn ? (b.nuevos ? 'Guardado en la lista de abajo' : 'Sin nada nuevo') : b.paso ?? 'Esperando turno')}</span>
            <span className="shrink-0 text-muted-foreground underline-offset-2 group-open:hidden hover:underline">Ver cómo va</span>
            <span className="hidden shrink-0 text-muted-foreground group-open:inline">Ocultar</span>
          </summary>
          <div className="border-t"><Rele b={b} /></div>
        </details>
      )}
      {datos.length > 0 && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
          <p className="text-muted-foreground text-xs">Lo que dice cada tienda. <b className="font-medium text-foreground">Toca el valor que es el bueno</b> y pasa a la ficha (luego guárdalo o apruébalo). Si tocas uno ya elegido, vuelve al valor con el que llegó el candidato.</p>
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full table-fixed border-separate border-spacing-0 text-sm" style={{ minWidth: `${9 + columnas.length * 10}rem` }}>
              <colgroup><col className="w-36" />{columnas.map((f, i) => <col key={f.id ?? i} />)}</colgroup>
              <thead>
                <tr className="text-left text-muted-foreground text-xs">
                  <th className="sticky left-0 z-10 bg-card p-2 font-normal">Dato</th>
                  {columnas.map((f, i) => <th key={f.id ?? i} className="border-s p-2 font-medium text-foreground"><TextoRecortado foco lineas={2}>{f.tienda ?? 'Tienda'}</TextoRecortado></th>)}
                </tr>
              </thead>
              <tbody>
                {datos.map((k) => (
                  <tr key={k.clave}>
                    <th className="sticky left-0 z-10 border-t bg-card p-2 text-left font-normal text-muted-foreground text-xs"><TextoRecortado foco lineas={2}>{k.label.replace(/ \(.*\)$/, '')}</TextoRecortado></th>
                    {columnas.map((f, i) => {
                      const v = dice(f, k.clave)
                      const vacio = v == null || v === ''
                      const on = !vacio && String(valores[k.clave] ?? '') === String(v)
                      const dato = k.label.replace(/ \(.*\)$/, '')
                      // Vacía: se puede tocar, pero solo avisa (no cambia nada). Elegida: al tocarla vuelve al valor original del candidato.
                      const tocar = vacio ? () => avisoInfo(`${f.tienda ?? 'Esta tienda'} no trae ${dato.toLowerCase()}, deja el valor que tenías.`)
                        : on ? () => setValores((s) => ({ ...s, [k.clave]: inicial?.[k.clave] ?? '' }))
                          : () => setValores((s) => ({ ...s, [k.clave]: String(v) }))
                      return (
                        <td key={f.id ?? i} className="border-s border-t p-1">
                          <button type="button" aria-pressed={vacio ? undefined : on} aria-label={vacio ? `${f.tienda ?? 'Esta tienda'} no trae ${dato.toLowerCase()}` : undefined} title={on ? 'Elegido. Tócalo otra vez para volver al valor original.' : undefined} onClick={tocar}
                            className={cn('flex w-full min-w-0 items-start gap-1 rounded-md px-2 py-1 text-left tabular-nums transition-colors', vacio && 'text-muted-foreground/50', on ? 'bg-primary/10 font-medium text-primary ring-1 ring-primary/30' : 'hover:bg-accent')}>
                            {on && <CheckIcon className="mt-0.5 size-3 shrink-0" />}<TextoRecortado lineas={2} className="min-w-0 flex-1">{vacio ? '—' : k.clave === 'precio_mxn' ? pesos(v) : mostrar(v)}</TextoRecortado>
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <ul className="divide-y overflow-hidden rounded-xl border">
        {filas.map((f, i) => {
          const p = conPrecio(f.precio_mxn) ? Number(f.precio_mxn) : null
          const usado = p != null && Number(valores.precio_mxn) === p
          return (
            <li key={f.id ?? i} className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-3 py-2.5 text-sm transition-opacity', !f.activo && 'opacity-55')}>
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <a href={f.url} target="_blank" rel="noreferrer noopener" className="inline-flex min-w-0 items-center gap-1 font-medium hover:text-primary"><span className="truncate">{f.tienda ?? (() => { try { return new URL(f.url).hostname } catch { return 'Tienda' } })()}</span><ExternalLinkIcon className="size-3 shrink-0" /></a>
                {f.origen && <Chip>De aquí salió</Chip>}
                {f.activo && p != null && p === min && conP.length > 1 && <Chip tono="success">La más barata</Chip>}
              </span>
              <span className={cn('text-end font-semibold tabular-nums', p == null && 'font-normal text-muted-foreground text-xs')}>{p != null ? pesos(p) : 'sin precio'}</span>
              {/* Cuánto pide cada una, en la misma escala: se compara de un vistazo */}
              <span className="col-span-2 flex flex-wrap items-center gap-2">
                <span className="h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-muted">{p != null && max && <motion.span className={cn('block h-full rounded-full', p === min ? 'bg-success' : 'bg-muted-foreground/45')} initial={{ width: 0 }} animate={{ width: `${(p / max) * 100}%` }} transition={{ type: 'spring', stiffness: 200, damping: 26 }} />}</span>
                {p != null && f.activo && (usado ? <span className="text-primary text-xs">es el precio de la ficha</span>
                  : <Button size="xs" variant="ghost" onClick={() => setValores((s) => ({ ...s, precio_mxn: String(p) }))}>Usar su precio</Button>)}
                {!f.origen && f.id && <LiquidSwitch size="sm" checked={f.activo} disabled={ocupado === f.id} onCheckedChange={(v) => alternar(f, v)} label={f.activo ? 'Se queda' : 'Quitada'} />}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// Lo que se puede corregir de un candidato: lo de la tienda y lo técnico (va a specs_detectadas).
const EDITABLES_CAND = ['marca', 'modelo', 'precio_mxn', 'tienda']
const NO_SPECS = new Set(['activo', ...EDITABLES_CAND])

function FichaCandidato({ c, movil, enHoja, catalogo, onAprobar, onDescartar, onCorregido }) {
  const x = useMotionValue(0)
  const giro = useTransform(x, [-220, 220], [-6, 6])
  const si = useTransform(x, [20, 110], [0, 1])
  const no = useTransform(x, [-110, -20], [1, 0])
  const arrastre = useDragControls()
  // El eje (lado o scroll) lo decide gestoLateral.js al primer movimiento: aprobar/descartar por accidente al
  // scrollear en diagonal (el navegador cancelaba el toque y el soltar contaba) ya no pasa.
  const gesto = useArrastreDeLado(arrastre, () => true)
  const recurso = RECURSO_DE_TIPO[c.tipo_producto]
  const campos = useMemo(() => RECURSOS_CATALOGO[recurso]?.campos ?? [], [recurso])
  const specs = c.specs_detectadas ?? {}
  // La ficha del candidato tal como la trajo la tienda; lo que el técnico cambie se compara contra esto.
  const inicial = useMemo(() => valoresDe(campos, { marca: c.marca ?? '', modelo: c.modelo || c.titulo_pagina || '', precio_mxn: conPrecio(c.precio_mxn) ? c.precio_mxn : '', ...c.specs_detectadas, estimados: c.estimados }), [c, campos])
  const [valores, setValores] = useState(inicial)
  const [guardando, setGuardando] = useState(false)
  const [verFicha, setVerFicha] = useState(false)
  const documentos = useMemo(() => documentosDe(c), [c])
  const cerrarFicha = useCallback(() => setVerFicha(false), [])
  const tocados = campos.filter((f) => f.tipo !== 'derivado' && JSON.stringify(valores[f.clave] ?? '') !== JSON.stringify(inicial[f.clave] ?? ''))
  const corregidos = Object.fromEntries(tocados.map((f) => [f.clave, valores[f.clave]]))
  const errores = valores.precio_mxn === '' ? { precio_mxn: 'La tienda no mostró precio' } : {}
  const relacionado = c.producto_relacionado_id && catalogo.find((k) => k.id === c.producto_relacionado_id)
  const detectados = Object.keys(specs)
  const [listo, setListo] = useState(!enHoja)
  // Pie con Aprobar/Descartar: si no se ve, un botón flotante baja hasta él.
  const pie = useRef(null)
  const pieVisible = useInView(pie)
  useEffect(() => {
    if (listo) return undefined
    let id2
    const id1 = requestAnimationFrame(() => { id2 = requestAnimationFrame(() => setListo(true)) })
    return () => { cancelAnimationFrame(id1); cancelAnimationFrame(id2) }
  }, [listo])


  const guardar = async () => {
    const ok = await confirmar({
      titulo: `¿Guardar ${tocados.length === 1 ? 'la corrección' : `las ${tocados.length} correcciones`}?`,
      descripcion: 'Quedan en el candidato y en su historial, aunque todavía no lo apruebes.',
      confirmar: 'Guardar', riesgo: 'bajo',
      cambios: tocados.map((f) => ({ etiqueta: f.label.replace(/ \(.*\)$/, ''), antes: mostrar(inicial[f.clave]), despues: mostrar(valores[f.clave]) })),
    })
    if (!ok) return
    const d = datosDe(tocados, valores), cambios = {}, sp = {}
    for (const [k, v] of Object.entries(d)) (EDITABLES_CAND.includes(k) ? cambios : sp)[k] = v
    if (Object.keys(sp).length) cambios.specs_detectadas = sp
    const est = estimadosVigentes(valores)
    if (Object.keys(est).length || Object.keys(c.estimados ?? {}).length) cambios.estimados = est
    setGuardando(true)
    try { const r = await editarCandidato(c.id, cambios); avisoOk('Corrección guardada.'); if (r?.candidato) onCorregido?.(r.candidato) } catch (err) { avisoError(err, 'No se pudo guardar la corrección.') } finally { setGuardando(false) }
  }

  return (
    <motion.article initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6, transition: { duration: 0.12 } }}
      style={movil ? { x, rotate: giro } : undefined} drag={movil ? 'x' : false} dragControls={arrastre} dragListener={false}
      onDragEnd={(e, i) => { if (e.type !== 'pointercancel' && Math.abs(i.offset.x) > 110) (i.offset.x > 0 ? () => onAprobar(corregidos) : onDescartar)(); animate(x, 0, { type: 'spring', stiffness: 420, damping: 32 }) }}
      className={cn('@container relative grid grid-cols-[minmax(0,1fr)] gap-4',
        // Dentro de la hoja no lleva marco propio ni repite el nombre: ya los pone la hoja.
        // Y SIN `overflow-hidden`: dentro de la hoja recortaba la ficha a la altura de la
        // caja (535 px de 1751), así que el contenido se cortaba y no había nada que rodar.
        enHoja ? 'pb-2' : 'overflow-clip rounded-2xl border bg-card p-4 touch-pan-y @xl:p-5')}>
      {movil && <>
        <motion.span style={{ opacity: si }} className="absolute top-4 right-4 z-10 rounded-lg border-2 border-success bg-card px-2 py-0.5 font-semibold text-success-foreground text-sm">Aprobar</motion.span>
        <motion.span style={{ opacity: no }} className="absolute top-4 right-4 z-10 rounded-lg border-2 border-destructive bg-card px-2 py-0.5 font-semibold text-destructive-foreground text-sm">Descartar</motion.span>
      </>}
      {/* En el teléfono se desliza desde la cabecera: abajo hay campos que se tocan. */}
      <header className="grid gap-1" ref={gesto.ref} onPointerDown={movil ? gesto.onPointerDown : undefined}>
        <span className="text-muted-foreground text-xs">{NOMBRE_TIPO_CAND[c.tipo_producto] ?? c.tipo_producto}{c.marca ? `, marca ${c.marca}` : ', sin marca detectada'}</span>
        {!enHoja && <h2 className="font-semibold text-xl leading-snug tracking-tight">{nombreCand(c)}</h2>}
        <a href={c.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 self-start text-primary text-sm hover:underline">{c.tienda}<ExternalLinkIcon className="size-3.5" /></a>
      </header>

      {relacionado && <p className="flex items-center gap-2 rounded-xl bg-primary/8 p-3 text-sm"><SparklesIcon className="size-4 shrink-0 text-primary" />Parece ser <b className="font-medium">{RECURSOS_CATALOGO[recurso].tituloItem(relacionado)}</b>, que ya está en el catálogo: aprobarlo actualiza su ficha y suma esta tienda.</p>}

      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        {conPrecio(c.precio_mxn)
          ? <span className="grid gap-1">
            <span className="font-semibold text-[34px] leading-none tracking-tight tabular-nums">{pesos(c.precio_mxn)}</span>
            {c.moneda && c.moneda !== 'MXN' && c.precio_original != null && <small className="text-muted-foreground text-xs tabular-nums">{dinero(c.precio_original, c.moneda)} en la tienda{c.tipo_cambio ? `, a ${dinero(c.tipo_cambio, 'MXN')} por ${nombreMoneda(c.moneda)}` : ''}</small>}
            {specs.precio_referencia_por_metro_mxn > 0 && <small className="text-muted-foreground text-xs tabular-nums">Unos {dinero(specs.precio_referencia_por_metro_mxn, 'MXN')} por metro (el precio de arriba es el del tramo)</small>}
          </span>
          : <span className="grid gap-0.5"><span className="font-semibold text-[28px] text-muted-foreground leading-none tracking-tight">Sin precio</span><small className="text-warning-foreground text-xs">La tienda no lo mostró: captúralo en la ficha de abajo.</small></span>}
        {c.descuento_pct && <Chip tono="success">−{Math.round(c.descuento_pct)} %{conPrecio(c.descuento_precio_antes_mxn) ? `, antes ${pesos(c.descuento_precio_antes_mxn)}` : ''}{c.descuento_vigente_hasta ? `, hasta el ${fecha(c.descuento_vigente_hasta)}` : ''}</Chip>}
        <span className="text-muted-foreground text-xs">Encontrado el {fecha(c.encontrado_en)}, revisado el {fecha(c.actualizado_en)}</span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {[[c.en_peninsula, 'En la Península', 'Fuera de la Península', MapPinIcon], [c.envia_zona_rural, 'Envía a zona rural', 'No dice si envía a zona rural', TruckIcon], [c.enlace_activo, `El enlace responde${c.enlace_verificado_en ? ` (${fecha(c.enlace_verificado_en)})` : ''}`, c.enlace_activo === false ? 'El enlace no responde' : 'Enlace sin revisar', ExternalLinkIcon]].map(([ok, a, b, I]) => (
          <span key={a} className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs', ok ? 'border-success/30 text-success-foreground' : 'text-muted-foreground')}>{ok ? <CheckIcon className="size-3" /> : <I className="size-3" />}{ok ? a : b}</span>
        ))}
        <ChipFuente c={c} />
        {c.pais_origen && <Chip tono={c.pais_origen === 'MX' ? 'success' : 'info'}>{origenTienda(c.pais_origen)}</Chip>}
        {c.reingresado && <Chip>Reingresado</Chip>}
        {documentos.length > 0 && <button type="button" onClick={() => setVerFicha(true)} className="inline-flex items-center gap-1 rounded-full border px-2 py-1 text-primary text-xs hover:bg-accent"><FileTextIcon className="size-3" />Documentos ({documentos.length})</button>}
      </div>
      {(c['señas_ubicacion'] || c.nota_revision) && (
        <p className="grid gap-0.5 text-muted-foreground text-xs">
          {c['señas_ubicacion'] && <span>Dónde está, según la página: <b className="font-medium text-foreground">{c['señas_ubicacion']}</b></span>}
          {c.nota_revision && <span>Nota: {c.nota_revision}</span>}
        </p>
      )}

      {/* Lo caro (el dibujo del equipo, la comparativa con el catálogo y el formulario entero)
          tardaba ~1,4 s en montarse en un teléfono modesto, y dentro de la hoja eso es un toque
          que no contesta. Aquí NO sirve `Diferido`, el de las gráficas: está hecho para lo que
          viene más abajo, y como esto ya está a la vista monta en cuanto hay un respiro, con su
          esqueleto barrido, que tampoco es gratis. Medido con el procesador a ¼: 1437 ms de
          golpe, 1034 con `Diferido`, 604 así, pintando lo barato y dejando lo caro para dos
          cuadros después, con la hoja ya en pantalla. */}
      {!listo && <div className="h-72 animate-pulse rounded-2xl bg-muted/60" />}

      {listo && (recurso ? <>
        <div className="grid gap-0.5">
          <h3 className="font-medium text-sm">Lo que trajo, sobre el equipo</h3>
          <p className="text-muted-foreground text-xs">{detectados.length ? `La tienda dio ${detectados.length} ${detectados.length === 1 ? 'dato' : 'datos'}. ` : 'La tienda no publica datos técnicos. '}Si algo está mal o falta, corrígelo aquí mismo.</p>
        </div>
        <ProveedorEstimados recurso={recurso} campos={campos} valores={valores} setValores={setValores}>
          <FichaVisual recurso={recurso} campos={campos} valores={valores} setValores={setValores} errores={errores} />
          <DesempenoEquipo recurso={recurso} valores={valores} catalogo={catalogo} />
          <FormularioPlegado campos={campos.filter((f) => f.clave !== 'activo')} fuera={camposVisuales(recurso, campos, valores)} valores={valores} onCambio={setValores} resaltar={[...detectados, ...tocados.map((f) => f.clave)]} />
        </ProveedorEstimados>
      </> : <p className="rounded-xl border border-dashed p-3 text-muted-foreground text-sm">Tipo de equipo sin ficha: «{c.tipo_producto}».</p>)}

      <div className="grid gap-3 @xl:grid-cols-2">
        <div>
          <h3 className="mb-1.5 font-medium text-sm">Cómo llegó aquí</h3>
          <p className="rounded-xl bg-muted/60 p-3 text-sm">{c.consulta_busqueda ? <>Buscando <q className="font-medium">{c.consulta_busqueda}</q></> : 'Por la búsqueda mensual'}{c.titulo_pagina && c.titulo_pagina !== c.modelo && <><br /><span className="text-muted-foreground text-xs">La página se llama «{c.titulo_pagina}»</span></>}</p>
        </div>
      </div>

      {listo && <TiendasCandidato c={c} campos={campos} valores={valores} setValores={setValores} inicial={inicial} onCorregido={onCorregido} />}

      <AnimatePresence initial={false}>
        {tocados.length > 0 && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-primary/8 p-3 text-sm">
              <span className="min-w-0 flex-1">Corregiste <b className="font-medium">{tocados.map((f) => f.label.replace(/ \(.*\)$/, '')).join(', ')}</b>.</span>
              <Button size="sm" variant="ghost" onClick={() => setValores(inicial)}><Undo2Icon />Deshacer</Button>
              <Button size="sm" variant="outline" loading={guardando} onClick={guardar}><CheckIcon />Guardar corrección</Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* En la hoja del teléfono, Aprobar y Descartar van al pie de la hoja (PieDeHoja): siempre
          a la vista sin bajar la ficha entera, y el contenido termina antes que ellos. */}
      {enHoja ? (
        <PieDeHoja>
          <DropletButton tone="neutral" onClick={onDescartar}><XIcon /> Descartar</DropletButton>
          <DropletButton tone="success" onClick={() => onAprobar(corregidos)}><CheckIcon /> Aprobar</DropletButton>
        </PieDeHoja>
      ) : (<>
        {/* Caja de alto 0 pegada (sticky) al borde inferior de la ventana: el botón queda a la
            vista mientras se lee la ficha y se va al llegar al pie. -mb-4 anula el gap del grid. */}
        <div className="pointer-events-none sticky bottom-4 z-10 -mb-4 flex h-0 items-end justify-end">
          <AnimatePresence>
            {!pieVisible && (
              <motion.span initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} className="pointer-events-auto">
                <Button size="sm" variant="outline" className="shadow-md" onClick={() => pie.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })}>
                  <ArrowDownIcon /> Bajar a Aprobar
                </Button>
              </motion.span>
            )}
          </AnimatePresence>
        </div>
        <footer ref={pie} className="flex flex-wrap items-center justify-end gap-3 border-t pt-4">
          <p className="min-w-0 flex-1 text-muted-foreground text-xs">{movil ? 'Desliza la cabecera a un lado o usa los botones.' : 'Con el teclado: ← descarta, → aprueba.'}</p>
          <DropletButton tone="neutral" onClick={onDescartar}><XIcon /> Descartar</DropletButton>
          <DropletButton tone="success" onClick={() => onAprobar(corregidos)}><CheckIcon /> Aprobar</DropletButton>
        </footer>
      </>)}
      <VisorPdf abierta={verFicha} onCerrar={cerrarFicha} documentos={documentos} nombre={nombreCand(c)} />
    </motion.article>
  )
}

/* ── Agronomía ────────────────────────────────────────────────────────────────
   Los números con los que calcula el motor, por escenario (Prudente y Optimista),
   y los catálogos agronómicos: cultivos con su curva de Kc y métodos de riego. */
export function Agronomia() {
  const [seccion, setSeccion] = useState('parametros')
  return (
    <div className={marco}>
      <div className="-mx-1 overflow-x-auto px-1 [scrollbar-width:none]">
        <LiquidSegments size="sm" aria-label="Qué ver" value={seccion} onValueChange={setSeccion} className="touch-pan-x"
          options={[{ value: 'parametros', label: 'Parámetros del cálculo' }, { value: 'cultivos', label: 'Cultivos y Kc' }, { value: 'metodos-riego', label: 'Métodos de riego' }]} />
      </div>
      {seccion === 'parametros' ? <Parametros /> : seccion === 'cultivos' ? <Cultivos /> : <Agronomico key={seccion} recurso={seccion} />}
    </div>
  )
}

/**
 * Cultivos y Kc. La pregunta: «si cambio la curva de este cultivo, ¿cuánta agua y cuántos
 * paneles cambian en las parcelas que lo siembran?». La curva se arrastra (manijas de Kc
 * inicial, medio y final); al lado, el estimado por parcela (el agua del ciclo sigue al Kc
 * promedio). Abajo, la tabla con el CRUD completo.
 */
function Cultivos() {
  const recursos = useMemo(() => ['cultivos'], [])
  const { listas, error, recargar } = useListas(recursos)
  const [id, setId] = useState(null)
  const [kc, setKc] = useState({})
  const [guardando, setGuardando] = useState(false)
  const [resaltar, setResaltar] = useState(null)
  const [contra, setContra] = useState(null)
  if (!listas) return error ? <Fallo error={error} reintentar={recargar} que="los cultivos" /> : <EsqueletoAgronomia tipo="cultivos" />
  const todos = listas.cultivos
  const c = todos.find((x) => x.id === id) ?? todos[0]
  const orig = (x) => ({ ini: x.kc_inicial, med: x.kc_medio, fin: x.kc_final })
  const iguales = (a, b) => a.ini === b.ini && a.med === b.med && a.fin === b.fin
  const curva = (x) => ({ nombre: x.nombre, etapas: [x.dias_inicial, x.dias_desarrollo, x.dias_media, x.dias_final], ciclo: [x.dias_inicial, x.dias_desarrollo, x.dias_media, x.dias_final].reduce((a, b) => a + (b ?? 0), 0) })
  const completa = (x) => curva(x).etapas.every((d) => d > 0) && [x.kc_inicial, x.kc_medio, x.kc_final].every((v) => v > 0)
  const actual = kc[c.id] ?? orig(c)
  const cambiados = todos.filter((x) => kc[x.id] && !iguales(kc[x.id], orig(x)))
  const razon = (x) => (completa(x) && kc[x.id] ? kcPromedio(curva(x), kc[x.id]) / kcPromedio(curva(x), orig(x)) : 1)
  const r = razon(c)

  const guardar = async () => {
    const cambios = cambiados.flatMap((x) => [['ini', 'Kc inicial', 'kc_inicial'], ['med', 'Kc medio', 'kc_medio'], ['fin', 'Kc final', 'kc_final']].filter(([k]) => kc[x.id][k] !== orig(x)[k]).map(([k, l]) => ({ etiqueta: `${x.nombre}, ${l}`, antes: num(orig(x)[k]), despues: num(kc[x.id][k]) })))
    const ok = await confirmar({ titulo: `¿Guardar la curva de ${cambiados.map((x) => x.nombre.toLowerCase()).join(' y ')}?`, descripcion: 'Los cálculos nuevos usan esta curva. Las propuestas guardadas cambian cuando se vuelvan a calcular.', confirmar: 'Guardar', riesgo: 'alto', cambios })
    if (!ok) return
    setGuardando(true)
    try {
      for (const x of cambiados) await actualizar('cultivos', x.id, { kc_inicial: kc[x.id].ini, kc_medio: kc[x.id].med, kc_final: kc[x.id].fin })
      avisoOk(cambiados.length === 1 ? `Curva de ${cambiados[0].nombre} guardada.` : `${cambiados.length} curvas guardadas.`)
      setKc({}); recargar()
    } catch (err) { avisoError(err, 'No se pudo guardar la curva.') } finally { setGuardando(false) }
  }

  return (
    <>
      <Marco titulo={completa(c) ? `${c.nombre}: ${r === 1 ? `Kc promedio del ciclo ${kcPromedio(curva(c), actual).toFixed(2)}` : `el ciclo pide ${r > 1 ? '+' : '−'}${Math.abs(Math.round((r - 1) * 100))} % de agua`}` : c.nombre}
        nota={completa(c) ? `Ciclo de ${curva(c).ciclo} días. Arrastra los puntos (o usa las flechas) para mover el Kc de cada etapa.` : 'Le falta alguna etapa o su Kc: el cálculo usa el Kc medio los 12 meses.'}
        extra={<div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]"><LiquidSegments size="sm" aria-label="Cultivo" value={c.id} onValueChange={setId} className="touch-pan-x"
          options={todos.map((x) => ({ value: x.id, label: x.nombre.split(' /')[0], count: cambiados.includes(x) ? '•' : undefined }))} /></div>}>
        <div className="grid gap-4 p-4 @4xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="grid min-w-0 content-start gap-3">
            {completa(c) ? <CurvaKc c={curva(c)} kc={actual} antes={orig(c)} resaltar={resaltar} onCambio={(v) => setKc((s) => ({ ...s, [c.id]: v }))} />
              : <p className="rounded-xl border border-dashed p-4 text-muted-foreground text-sm">Sin las cuatro etapas (días) y sus tres Kc no hay curva. Complétalo en su ficha, en la tabla de abajo.</p>}
            {completa(c) && <TarjetasKc kc={actual} antes={orig(c)} onResaltar={setResaltar} onCambio={(v) => setKc((s) => ({ ...s, [c.id]: v }))} />}
          </div>
          <section className="grid content-start gap-3 rounded-xl bg-muted/50 p-4">
            <ImpactoCultivo cultivoId={c.id} nombre={c.nombre} r={r} />
            <p className="text-muted-foreground text-xs">Estimado: el agua del ciclo sigue al Kc promedio. El número exacto sale al recalcular.</p>
            <div className="mt-1 flex gap-2">
              <Button className="flex-1" disabled={!cambiados.length} loading={guardando} onClick={guardar}>Guardar {cambiados.length > 1 ? `${cambiados.length} curvas` : 'la curva'}</Button>
              <Button variant="ghost" disabled={!cambiados.length} onClick={() => setKc({})}><Undo2Icon />Deshacer</Button>
            </div>
          </section>
        </div>
      </Marco>
      <CompararCultivos c={c} todos={todos.filter(completa)} contra={contra} setContra={setContra} kcDe={(x) => kc[x.id] ?? orig(x)} curva={curva} />
      <Marco titulo="Todos los cultivos" nota="Agregar, retirar, o completar la ficha de cada uno.">
        <TablaRecurso recurso="cultivos" filas={todos} recargar={recargar} nombre="cultivo" buscarEn={(x) => `${x.nombre} ${x.clave ?? ''}`}
          esenciales={['nombre', 'activo']} fuera={CULTIVO_EN_CURVA} extraHoja={({ fila, valores, setValores, errores }) => <CurvaDelCultivo fila={fila} valores={valores} setValores={setValores} errores={errores} />}
          columnas={[
            { titulo: 'Cultivo', celda: (x) => <span className="flex items-center gap-2"><span className="size-2.5 shrink-0 rounded-full" style={{ background: x.color ?? 'var(--muted-foreground)' }} /><b className="font-medium">{x.nombre}</b></span> },
            { titulo: 'Kc (inicio, medio, final)', celda: (x) => <span className="tabular-nums">{[x.kc_inicial, x.kc_medio, x.kc_final].map((v) => num(v)).join(' · ')}</span> },
            { titulo: 'Ciclo', clase: 'max-sm:hidden', derecha: true, celda: (x) => (x.ciclo_dias ? `${x.ciclo_dias} días` : '—') },
            { titulo: 'Estado', celda: (x) => (x.activo ? <Chip tono="success">Se ofrece</Chip> : <Chip>Retirado</Chip>) },
          ]} />
      </Marco>
    </>
  )
}

function Agronomico({ recurso }) {
  const recursos = useMemo(() => [recurso], [recurso])
  const { listas, error, recargar } = useListas(recursos)
  if (!listas) return error ? <Fallo error={error} reintentar={recargar} que="la agronomía" /> : <EsqueletoAgronomia />
  const cultivo = recurso === 'cultivos'
  const columnas = cultivo ? [
    { titulo: 'Cultivo', celda: (c) => <span className="flex items-center gap-2"><span className="size-2.5 shrink-0 rounded-full" style={{ background: c.color ?? 'var(--muted-foreground)' }} /><b className="font-medium">{c.nombre}</b></span> },
    { titulo: 'Kc (inicio, medio, final)', celda: (c) => <span className="tabular-nums">{[c.kc_inicial, c.kc_medio, c.kc_final].map((v) => num(v)).join(' · ')}</span> },
    { titulo: 'Ciclo', clase: 'max-sm:hidden', derecha: true, celda: (c) => (c.ciclo_dias ? `${c.ciclo_dias} días` : '—') },
    { titulo: 'Estado', celda: (c) => (c.activo ? <Chip tono="success">Se ofrece</Chip> : <Chip>Retirado</Chip>) },
  ] : [
    { titulo: 'Método', celda: (m) => <b className="font-medium">{m.nombre}</b> },
    { titulo: 'Aprovechamiento', derecha: true, celda: (m) => (m.aprovechamiento != null ? `${Math.round(m.aprovechamiento * 100)} %` : '—') },
    { titulo: 'Presión total', clase: 'max-sm:hidden', derecha: true, celda: (m) => (m.presion_m != null ? `${num(m.presion_m, 1)} m` : '—') },
    { titulo: 'Estado', celda: (m) => (m.activo ? <Chip tono="success">Se ofrece</Chip> : <Chip>Retirado</Chip>) },
  ]
  return (
    <Marco titulo={RECURSOS_CATALOGO[recurso].titulo} nota={cultivo ? 'El Kc dice cuánta agua pide el cultivo en cada etapa. Con las cuatro etapas completas, el cálculo usa la curva; si falta una, usa el Kc medio todo el año.' : 'Cuánta agua aprovecha cada forma de regar y qué presión necesita.'}>
      <TablaRecurso recurso={recurso} filas={listas[recurso]} recargar={recargar} columnas={columnas} nombre={cultivo ? 'cultivo' : 'método'}
        buscarEn={(x) => `${x.nombre} ${x.clave ?? ''}`}
        esenciales={['nombre', 'clave', 'activo']} fuera={cultivo ? CULTIVO_EN_CURVA : ['aprovechamiento', 'presion_m', 'presion_emisor_m', 'perdida_filtrado_m', 'perdida_distribucion_m']}
        extraHoja={cultivo
          ? ({ fila, valores, setValores, errores }) => <CurvaDelCultivo fila={fila} valores={valores} setValores={setValores} errores={errores} />
          : ({ valores, setValores, errores }) => <MetodoVisual campos={RECURSOS_CATALOGO[recurso].campos} valores={valores} setValores={setValores} errores={errores} />} />
    </Marco>
  )
}

/**
 * El cultivo elegido contra otro en seis rasgos que mueven el agua (radar de bklit). Cada eje va
 * contra el mayor de todos los cultivos completos; la tabla lee el valor real. Usa el Kc que se
 * está arrastrando arriba, así que se ve cómo queda frente al otro antes de guardar.
 */
const RASGOS_CULTIVO = [
  { key: 'ini', label: 'Kc inicial', fmt: (v) => num(v) },
  { key: 'med', label: 'Kc medio', fmt: (v) => num(v) },
  { key: 'fin', label: 'Kc final', fmt: (v) => num(v) },
  { key: 'prom', label: 'Kc promedio', fmt: (v) => num(v) },
  { key: 'ciclo', label: 'Ciclo', fmt: (v) => `${v} días` },
  { key: 'agua', label: 'Agua del ciclo', fmt: (v) => `${num(v, 0)} Kc·día` }, // Kc promedio × días: lo que el cultivo pide en todo el ciclo
]
function CompararCultivos({ c, todos, contra, setContra, kcDe, curva }) {
  const otros = todos.filter((x) => x.id !== c.id)
  if (!todos.some((x) => x.id === c.id) || !otros.length) return null
  const otro = otros.find((x) => x.id === contra) ?? otros[0]
  const rasgos = (x) => {
    const k = kcDe(x)
    return { ini: Number(k.ini), med: Number(k.med), fin: Number(k.fin), prom: kcPromedio(curva(x), k), ciclo: curva(x).ciclo, agua: kcPromedio(curva(x), k) * curva(x).ciclo }
  }
  const tope = Object.fromEntries(RASGOS_CULTIVO.map(({ key }) => [key, Math.max(...todos.map((x) => rasgos(x)[key]))]))
  const serie = (x, color) => {
    const r = rasgos(x)
    return {
      label: x.nombre.split(' /')[0], color,
      values: Object.fromEntries(RASGOS_CULTIVO.map(({ key }) => [key, tope[key] > 0 ? (r[key] / tope[key]) * 100 : 0])),
      shown: Object.fromEntries(RASGOS_CULTIVO.map(({ key, fmt }) => [key, fmt(r[key])])),
    }
  }
  return (
    <Marco titulo={`${c.nombre.split(' /')[0]} frente a otro cultivo`} nota="Cada eje va contra el mayor de todos los cultivos. Toca un nombre para levantar su figura."
      extra={<div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]"><LiquidSegments size="sm" aria-label="Comparar con" value={otro.id} onValueChange={setContra} className="touch-pan-x"
        options={otros.map((x) => ({ value: x.id, label: x.nombre.split(' /')[0] }))} /></div>}>
      <BklitRadarCard className="p-4" legendLabel="Cultivos comparados" metrics={RASGOS_CULTIVO.map(({ key, label }) => ({ key, label }))}
        series={[serie(c, 'var(--chart-1)'), serie(otro, 'var(--chart-2)')]} />
    </Marco>
  )
}

/**
 * Hoy contra después en las parcelas calculadas que siembran el cultivo (r = agua nueva / agua de hoy),
 * de CUALQUIER persona y no solo las tuyas: el equipo técnico casi nunca tiene parcelas propias, y un
 * Kc mueve las de todos los que lo siembran. Las del servidor (`/parametros/parcelas`, solo técnicos),
 * las tuyas primero, con su dueño y su lugar; las seis más recientes y cuántas más hay.
 */
function ImpactoCultivo({ cultivoId, nombre, r }) {
  const nombreBase = (n) => String(n ?? '').split(' /')[0].toLowerCase()
  const [datos, setDatos] = useState(null)
  const cultivoPrevio = useRef(cultivoId)
  useEffect(() => {
    let vivo = true
    if (cultivoPrevio.current !== cultivoId) { cultivoPrevio.current = cultivoId; setDatos(null) } // al reaparecer (<Activity>) no vuelve al esqueleto
    apiFetch(`/api/calculos/parametros/parcelas?cultivo_id=${cultivoId}&por_pagina=30`)
      .then((d) => { if (vivo) setDatos(d) }).catch(() => { if (vivo) setDatos({ parcelas: [], meta: { total: 0 } }) })
    return () => { vivo = false }
  }, [cultivoId])
  if (!datos) return <div className="grid gap-2"><div className="h-4 w-40 animate-pulse rounded bg-muted" /><div className="h-16 animate-pulse rounded-xl bg-muted/70" /></div>
  const calculadas = (datos.parcelas ?? []).filter((p) => p.kwp != null)
  const vistas = calculadas.slice(0, 6)
  const resto = (datos.meta?.total ?? calculadas.length) - vistas.length
  const maxKwp = Math.max(0.1, ...vistas.flatMap((p) => [p.kwp, p.kwp * r]))
  return (
    <>
      <h3 className="font-medium text-sm">{r === 1 ? `Parcelas con ${nombreBase(nombre)}` : `Cambiarían ${calculadas.length} ${calculadas.length === 1 ? 'parcela' : 'parcelas'} calculadas`}</h3>
      {vistas.length === 0 ? <p className="text-muted-foreground text-sm">Nadie tiene todavía una parcela calculada que siembre {nombreBase(nombre)}.</p> : (
        <ul className="grid gap-4">
          {vistas.map((p) => (
            <li key={p.id} className="grid gap-1.5">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="grid min-w-0"><b className="truncate font-medium">{p.nombre}</b><small className="truncate text-muted-foreground text-xs">{[p.es_mia ? 'Tuya' : p.propietario, p.municipio].filter(Boolean).join(', ')}</small></span>
                <span className={cn('shrink-0 text-xs tabular-nums', r > 1 ? 'text-warning-foreground' : r < 1 ? 'text-success-foreground' : 'text-muted-foreground')}>{r === 1 ? 'igual' : `${r > 1 ? '+' : '−'}${Math.round(Math.abs(r - 1) * 100)} %`}</span>
              </div>
              {[['Hoy', p.kwp, 'bg-muted-foreground/35'], ['Después', p.kwp * r, r > 1 ? 'bg-warning' : 'bg-primary']].map(([e, v, color]) => (
                <div key={e} className="grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem] items-center gap-2 text-xs">
                  <span className="text-muted-foreground">{e}</span>
                  <span className="h-2 overflow-hidden rounded-full bg-background"><motion.span className={cn('block h-full rounded-full', color)} animate={{ width: `${(v / maxKwp) * 100}%` }} transition={{ type: 'spring', stiffness: 220, damping: 28 }} /></span>
                  <span className="text-end tabular-nums">{num(v, 3)} kWp</span>
                </div>
              ))}
              {p.deficit_m3_dia != null && <p className="text-muted-foreground text-xs tabular-nums">Agua al día {num(p.deficit_m3_dia)} → {num(p.deficit_m3_dia * r)} m³</p>}
            </li>
          ))}
        </ul>
      )}
      {resto > 0 && <p className="text-muted-foreground text-xs">Y {resto} {resto === 1 ? 'parcela más' : 'parcelas más'} con {nombreBase(nombre)}.</p>}
    </>
  )
}

/** La curva de Kc del cultivo, atada al formulario: arrastrar las manijas cambia los Kc. */
const CULTIVO_EN_CURVA = ['dias_inicial', 'dias_desarrollo', 'dias_media', 'dias_final', 'kc_inicial', 'kc_medio', 'kc_final']
function CurvaDelCultivo({ fila, valores, setValores, errores }) {
  const campos = RECURSOS_CATALOGO.cultivos.campos
  const c = (k) => campos.find((x) => x.clave === k)
  const set = (k, v) => setValores((s) => ({ ...s, [k]: v }))
  const p = { valores, set, errores }
  const etapas = ['dias_inicial', 'dias_desarrollo', 'dias_media', 'dias_final'].map((k) => Number(valores[k]))
  const kc = { ini: Number(valores.kc_inicial), med: Number(valores.kc_medio), fin: Number(valores.kc_final) }
  const completa = etapas.every((d) => d > 0) && Object.values(kc).every((v) => v > 0)
  const antes = fila ? { ini: fila.kc_inicial, med: fila.kc_medio, fin: fila.kc_final } : kc
  const [resaltar, setResaltar] = useState(null)
  const curvaC = { nombre: valores.nombre, etapas, ciclo: etapas.reduce((a, b) => a + b, 0) }
  const curvaAntes = fila ? { etapas: [fila.dias_inicial, fila.dias_desarrollo, fila.dias_media, fila.dias_final], ciclo: [fila.dias_inicial, fila.dias_desarrollo, fila.dias_media, fila.dias_final].reduce((a, b) => a + (b ?? 0), 0) } : null
  const completaAntes = curvaAntes && curvaAntes.etapas.every((d) => d > 0) && Object.values(antes).every((v) => v > 0)
  // Agua del ciclo nueva contra la de hoy: el Kc promedio por los días del ciclo.
  const r = completa && completaAntes ? (kcPromedio(curvaC, kc) * curvaC.ciclo) / (kcPromedio(curvaAntes, antes) * curvaAntes.ciclo) : 1
  const setKcs = (v) => setValores((s) => ({ ...s, kc_inicial: String(v.ini), kc_medio: String(v.med), kc_final: String(v.fin) }))
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-xl border p-3">
      {completa ? (
        <CurvaKc c={curvaC} kc={kc} antes={antes} resaltar={resaltar} onCambio={setKcs} />
      ) : <p className="rounded-lg border border-dashed p-3 text-muted-foreground text-sm">Completa los cuatro tramos y sus tres Kc para ver la curva; mientras, el cálculo usa el Kc medio los 12 meses.</p>}
      {/* Los tramos del ciclo, en días, y los Kc: arrastrar la curva los mueve, o se escriben aquí */}
      <div className="flex flex-wrap gap-2">
        <Dato c={c('dias_inicial')} {...p} sufijo="días" ancho="4ch" etiqueta="Arranque" />
        <Dato c={c('dias_desarrollo')} {...p} sufijo="días" ancho="4ch" etiqueta="Desarrollo" />
        <Dato c={c('dias_media')} {...p} sufijo="días" ancho="4ch" etiqueta="Plenitud" />
        <Dato c={c('dias_final')} {...p} sufijo="días" ancho="4ch" etiqueta="Maduración" />
      </div>
      {completa ? <TarjetasKc kc={kc} antes={antes} onResaltar={setResaltar} onCambio={setKcs} /> : (
        <div className="flex flex-wrap gap-2">
          <Dato c={c('kc_inicial')} {...p} ancho="5ch" etiqueta="Kc al arrancar" />
          <Dato c={c('kc_medio')} {...p} ancho="5ch" etiqueta="Kc en plenitud" />
          <Dato c={c('kc_final')} {...p} ancho="5ch" etiqueta="Kc al madurar" />
        </div>
      )}
      {fila && completa && completaAntes && (
        <div className="grid gap-3 rounded-xl bg-muted/50 p-3">
          <p className={cn('font-medium text-sm', r > 1 ? 'text-warning-foreground' : r < 1 ? 'text-success-foreground' : '')}>{r === 1 ? 'El ciclo pide la misma agua que hoy.' : `El ciclo pediría ${r > 1 ? 'más' : 'menos'} agua: ${r > 1 ? '+' : '−'}${Math.abs(Math.round((r - 1) * 100))} %.`}</p>
          <ImpactoCultivo cultivoId={fila.id} nombre={fila.nombre} r={r} />
        </div>
      )}
    </section>
  )
}

