import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'motion/react'
import { ArrowRightIcon, CheckIcon, Clock3Icon, ExternalLinkIcon, FileSpreadsheetIcon, MapPinIcon, ReceiptTextIcon, SearchIcon, SigmaIcon, StoreIcon, TruckIcon, XIcon } from 'lucide-react'
import { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from '@/components/coss/alert-dialog'
import { Button } from '@/components/coss/button'
import { DropletButton } from '@/components/devl/droplet-button'
import { SearchScan } from '@/components/devl/search-scan'
import { WebhookRelay } from '@/components/devl/webhook-relay'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { LiquidSlider } from '@/components/devl/liquid-slider'
import { cn } from '@/lib/utils'
import { CULTIVOS, PARCELAS, TIPOS_CATALOGO } from '@/simdes/datos'
import { CANDIDATOS_REALES, CATALOGO_REAL, PENDIENTES } from '@/simdes/reales'
import { Paginador, Tarjeta, ent } from '@/simdes/Tarjeta'
import { Consejo } from '@/simdes/Hojita'
import { CurvaKc, kcPromedio } from './CurvaKc'

const marco = 'grid gap-3 p-3 @xl:gap-4 @xl:p-4 @3xl:p-6'
const pesos = (n) => '$' + Math.round(n).toLocaleString('es-MX')
const TIPO_CORTO = { bombas: 'Bomba', paneles: 'Panel', controladores: 'Controlador', accesorios: 'Accesorio' }
const TONO = { bombas: 'bg-info/12 text-info-foreground', paneles: 'bg-warning/14 text-warning-foreground', controladores: 'bg-success/12 text-success-foreground', accesorios: 'bg-muted text-foreground' }

/* ── Catálogo ─────────────────────────────────────────────────────────────
   La tabla de la pieza before-after de devl, sin el hero: el catálogo ES el
   libro limpio (encabezado con estado, columnas finas, renglones de 44 px,
   pastillas por tipo, cifras alineadas y renglón Σ al pie). El interruptor
   de arriba lo voltea a la hoja tipo Excel con lo que el asistente trajo de
   las tiendas tal cual, y la vista nueva entra barriendo de izquierda a
   derecha, como la línea del antes y después. */
// La hoja: los candidatos reales tal como llegan (título de la página, sin
// marca a veces, precio de la tienda) antes de revisarlos.
const LINEAS = CANDIDATOS_REALES.slice(0, 8).map((c) => ({
  id: c.id, fecha: c.encontrado.slice(5).split('-').reverse().join('/'), texto: c.titulo || c.modelo, tipo: c.marca || '',
  precio: c.precio.toLocaleString('en-US', { minimumFractionDigits: 2 }), tienda: c.tienda,
  marcas: { tipo: c.marca ? undefined : 'error', texto: c.peninsula ? undefined : 'highlight' }, nota: c.descuento ? `-${Math.round(c.descuento)} %?` : c.peninsula ? '' : 'fuera de la Península',
}))
const LIBRO = 'grid grid-cols-[2rem_minmax(0,1fr)_6.5rem] @2xl/tabla:grid-cols-[2.5rem_minmax(0,1fr)_7rem_7rem_4.5rem_9.5rem]'
const HOJA = 'grid grid-cols-[2rem_minmax(0,1fr)_6.5rem] @2xl/tabla:grid-cols-[2.5rem_4.5rem_minmax(0,1fr)_6rem_8rem_8rem]'
const soloAncho = 'hidden @2xl/tabla:flex'
const entraBarriendo = { initial: { clipPath: 'inset(0 100% 0 0)' }, animate: { clipPath: 'inset(0 0% 0 0)' }, exit: { opacity: 0 }, transition: { duration: 0.55, ease: [0.23, 1, 0.32, 1] } }

function Celda({ children, marca, className }) {
  return (
    <div className={cn('relative flex min-w-0 items-center border-r px-2 last:border-r-0', marca === 'highlight' && 'bg-warning/20', marca === 'error' && 'bg-destructive/8 text-destructive-foreground', className)}>
      <span className="truncate">{children}</span>
      {marca === 'error' && <span className="absolute top-0 right-0 size-2 bg-destructive [clip-path:polygon(0_0,100%_0,100%_100%)]" />}
    </div>
  )
}

export function Catalogo({ irA }) {
  const [vista, setVista] = useState('catalogo')
  const [tipo, setTipo] = useState('todos')
  const [q, setQ] = useState('')
  const [pagina, setPagina] = useState(1)
  const [buscando, setBuscando] = useState(false)
  const cuenta = CATALOGO_REAL.reduce((a, c) => ({ ...a, [c.tipo]: (a[c.tipo] || 0) + 1 }), {})
  const todos = CATALOGO_REAL.filter((c) => (tipo === 'todos' || c.tipo === tipo) && c.nombre.toLowerCase().includes(q.toLowerCase()))
  const POR = 12, paginas = Math.ceil(todos.length / POR)
  const lista = todos.slice((pagina - 1) * POR, pagina * POR)
  const porAprobar = PENDIENTES.total
  const hoja = vista === 'buscador'
  return (
    <div className={marco}>
      <motion.section {...ent(0)} className="@container/tabla overflow-hidden rounded-2xl border bg-card text-xs">
        {/* Encabezado de la tabla, como el de la pieza: archivo, estado y controles */}
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
          {hoja ? <FileSpreadsheetIcon className="size-4 shrink-0 text-muted-foreground" />
            : <span className="grid size-5 shrink-0 place-items-center rounded-md bg-primary font-semibold text-[0.625rem] text-primary-foreground">S</span>}
          <b className="truncate font-medium text-[0.8125rem]">{hoja ? 'tiendas-noviembre.csv' : 'Catálogo de equipo'}</b>
          <span className="hidden truncate text-muted-foreground @2xl/tabla:inline">{hoja ? 'lo que encontró el asistente en las tiendas, sin revisar' : 'bombas, paneles solares y controladores'}</span>
          <span className={cn('ms-auto flex shrink-0 items-center gap-1.5 font-medium', hoja ? 'text-warning-foreground' : 'text-success-foreground')}>
            {hoja ? <><Clock3Icon className="size-3.5" />Sin revisar</> : <><CheckIcon className="size-3.5" />Precios al día</>}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
          <LiquidSegments size="sm" aria-label="Qué ver" value={vista} onValueChange={setVista}
            options={[{ value: 'catalogo', label: 'Catálogo', count: CATALOGO_REAL.length }, { value: 'buscador', label: 'Lo que trajo el asistente', count: PENDIENTES.total }]} />
          {!hoja && (
            <label className="flex h-8 min-w-40 flex-1 items-center gap-2 rounded-lg border bg-background px-2.5 @2xl/tabla:ms-auto @2xl/tabla:max-w-64">
              <SearchIcon className="size-3.5 text-muted-foreground" />
              <input value={q} onChange={(e) => { setQ(e.target.value); setPagina(1) }} placeholder="Buscar" className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground" />
            </label>
          )}
          {hoja && <span className="ms-auto flex h-7 min-w-0 max-w-full items-center gap-2 rounded-md border bg-muted/60 px-2 font-mono text-[0.6875rem] @2xl/tabla:max-w-80"><i className="text-muted-foreground">fx</i><span className="truncate">=BUSCARV(B2;tiendas!A:F;3;0)</span></span>}
          <DropletButton size="sm" tone="neutral" onClick={() => setBuscando((b) => !b)} aria-expanded={buscando}><SearchIcon /> Buscar más candidatos</DropletButton>
        </div>
        {/* "Buscar más candidatos", como lo cuenta la app (EstadoBusquedaTiendas.jsx): el asistente pregunta a
            los buscadores y abre cada tienda; si una no responde, reintenta. El relé de devl lo enseña paso a paso. */}
        <AnimatePresence initial={false}>
          {buscando && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-b">
              <div className="grid gap-3 p-3 @3xl/tabla:grid-cols-[minmax(0,1fr)_16rem] @3xl/tabla:items-center">
                <WebhookRelay hue="emerald" className="max-w-none" source="Asistente" event={`busca ${tipo === 'todos' ? 'equipo de riego solar' : TIPOS_CATALOGO[tipo].toLowerCase()}`}
                  relayName="Buscadores" relayDetail="abre cada resultado"
                  endpoints={[{ name: 'syscom.mx', path: 'ficha y precio', icon: StoreIcon }, { name: 'jardepot.com', path: 'ficha y precio', icon: StoreIcon }, { name: 'mercadolibre.com.mx', path: 'solo precio', icon: StoreIcon }]}
                  title="Buscando tiendas nuevas" description="Lo que encuentre llega a Candidatos para que lo revises: nada entra solo al catálogo." />
                <p className="text-muted-foreground text-xs">Tarda unos segundos: abre cada tienda y, si es una ficha en PDF, la lee entera. Amazon se deja fuera a propósito.</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait" initial={false}>
          {!hoja ? (
            <motion.div key="libro" {...entraBarriendo} role="table" aria-label="Catálogo de equipo">
              <div className="flex gap-1 overflow-x-auto border-b px-2 py-1.5 [scrollbar-width:none]">
                {[['todos', 'Todo', CATALOGO_REAL.length], ...['bombas', 'paneles', 'controladores'].map((t) => [t, TIPOS_CATALOGO[t], cuenta[t]])].map(([v, l, n]) => (
                  <button key={v} type="button" onClick={() => { setTipo(v); setPagina(1) }} aria-pressed={tipo === v}
                    className={cn('flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 transition-colors', tipo === v ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}>
                    {l}<span className="tabular-nums opacity-60">{n}</span>
                  </button>
                ))}
              </div>
              <div role="row" className={cn(LIBRO, 'h-7 border-b font-medium text-[0.6875rem] text-muted-foreground')}>
                <span />
                <span className="flex items-center px-2">Producto</span>
                <span className={cn(soloAncho, 'items-center px-2')}>Tipo</span>
                <span className="flex items-center justify-end px-2">Mejor precio</span>
                <span className={cn(soloAncho, 'items-center justify-end px-2')}>Tiendas</span>
                <span className={cn(soloAncho, 'items-center px-3')}>Existencias</span>
              </div>
              <AnimatePresence initial={false} mode="popLayout">
                {lista.map((c) => (
                  <motion.div role="row" key={c.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className={cn(LIBRO, 'h-11 border-b transition-colors hover:bg-accent/40')}>
                    <span className="flex items-center justify-center">
                      {c.riesgo ? <span className="size-2 rounded-full bg-warning" /> : <span className="grid size-4 place-items-center rounded-full bg-success/16 text-success-foreground"><CheckIcon className="size-2.5" strokeWidth={3} /></span>}
                    </span>
                    <span className="flex min-w-0 items-center gap-2 px-2">
                      <span className={cn('grid size-6 shrink-0 place-items-center rounded-md font-semibold text-[0.625rem]', TONO[c.tipo])}>{c.nombre.charAt(0)}</span>
                      <span className="truncate font-medium text-[0.8125rem]">{c.nombre}</span>
                      <span className="hidden truncate text-[0.6875rem] text-muted-foreground @4xl/tabla:inline">{c.detalle}</span>
                    </span>
                    <span className={cn(soloAncho, 'items-center px-2')}><span className={cn('inline-flex h-5 items-center rounded-full px-2 font-medium text-[0.6875rem]', TONO[c.tipo])}>{TIPO_CORTO[c.tipo]}</span></span>
                    <span className="flex items-center justify-end px-2 font-medium text-[0.8125rem] tabular-nums">{pesos(c.precio)}</span>
                    <span className={cn(soloAncho, 'items-center justify-end px-2 text-muted-foreground tabular-nums')}>{c.tiendas}</span>
                    <span className={cn(soloAncho, 'items-center gap-1.5 px-3')}>
                      {c.riesgo
                        ? <span className="inline-flex h-5 items-center rounded-full bg-warning/14 px-2 font-medium text-[0.6875rem] text-warning-foreground">Pocas en tienda</span>
                        : <><ReceiptTextIcon className="size-3.5 text-success-foreground" />Disponible</>}
                    </span>
                  </motion.div>
                ))}
              </AnimatePresence>
              {lista.length === 0 && (
                <div className="grid place-items-center border-b px-4 py-6">
                  <SearchScan hue="emerald" query={q || 'bomba'} title={`Nada se llama «${q}» en el catálogo`} description="Prueba con la marca o el modelo, o busca más candidatos en las tiendas." />
                </div>
              )}
              {paginas > 1 && <div className="border-b py-2"><Paginador pagina={pagina} paginas={paginas} onCambio={setPagina} /></div>}
              <div role="row" className={cn(LIBRO, 'h-11')}>
                <span className="flex items-center justify-center text-muted-foreground"><SigmaIcon className="size-3.5" /></span>
                <span className="flex min-w-0 items-center gap-1.5 px-2"><b className="font-medium text-[0.8125rem]">{todos.length} productos</b><span className="hidden truncate text-muted-foreground @2xl/tabla:inline">página {pagina} de {Math.max(1, paginas)}</span></span>
                <span className={soloAncho} />
                <span className="flex items-center justify-end px-2 text-muted-foreground">desde {pesos(Math.min(...todos.map((c) => c.precio), Infinity) || 0)}</span>
                <span className={soloAncho} />
                <span className={cn(soloAncho, 'items-center px-3')}>
                  <button type="button" onClick={() => irA('candidatos')} className="inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-full bg-warning/14 px-2 font-medium text-[0.6875rem] text-warning-foreground hover:bg-warning/24">{porAprobar} por aprobar<ArrowRightIcon className="size-3" /></button>
                </span>
              </div>
            </motion.div>
          ) : (
            <motion.div key="hoja" {...entraBarriendo} role="table" aria-label="Lo que trajo el asistente" className="bg-background">
              <div className={cn(HOJA, 'h-7 border-b bg-muted font-mono text-[0.625rem] text-muted-foreground')}>
                <span className="border-r" />
                {['A', 'B', 'C', 'D', 'E'].map((l) => <span key={l} className={cn('items-center justify-center border-r last:border-r-0', l === 'A' || l === 'E' ? soloAncho : 'flex', l === 'D' && 'flex')}>{l}</span>)}
              </div>
              {LINEAS.map((l, i) => (
                <div role="row" key={l.id} className={cn(HOJA, 'h-10 border-b')}>
                  <Celda className="justify-center bg-muted font-mono text-[0.625rem] text-muted-foreground">{i + 1}</Celda>
                  <Celda className={cn(soloAncho, 'font-mono tabular-nums')}>{l.fecha}</Celda>
                  <Celda marca={l.marcas?.texto} className="font-mono text-[0.6875rem]">{l.texto}</Celda>
                  <Celda marca={l.marcas?.tipo} className={soloAncho}>{l.tipo}</Celda>
                  <Celda marca={l.marcas?.precio} className="justify-end font-mono tabular-nums">{l.precio}</Celda>
                  <Celda className={cn(soloAncho, 'text-muted-foreground')}>{l.nota || l.tienda}</Celda>
                </div>
              ))}
              <div className={cn(HOJA, 'h-10 border-b')}>
                <Celda className="justify-center bg-muted font-mono text-[0.625rem] text-muted-foreground">{LINEAS.length + 1}</Celda>
                <Celda className={soloAncho} />
                <Celda className="font-mono font-semibold text-[0.6875rem]">TOTAL</Celda>
                <Celda className={soloAncho} />
                <Celda marca="error" className="justify-end font-mono font-semibold outline-2 -outline-offset-2 outline-info">#¡VALOR!</Celda>
                <Celda marca="highlight" className={soloAncho}>{PENDIENTES.total - LINEAS.length} filas más</Celda>
              </div>
              <div className="flex flex-wrap items-center gap-3 px-3 py-3">
                <p className="min-w-0 flex-1 text-muted-foreground">Así llega de las tiendas: el título de la página, a veces sin marca y a veces de fuera de la Península. Al aprobarlo en Candidatos se limpia y pasa al catálogo.</p>
                <DropletButton size="sm" onClick={() => irA('candidatos')}>Revisar candidatos <ArrowRightIcon /></DropletButton>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.section>
    </div>
  )
}

/* ── Candidatos ──────────────────────────────────────────────────────────
   Los pendientes REALES de la base (catalogo.producto_candidato), con lo que
   la app enseña de cada uno: tienda, si está en la Península o envía a zona
   rural, descuento, la búsqueda que lo encontró, los datos que detectó el
   asistente y dónde cae su precio frente al catálogo. Lista a la izquierda,
   ficha a la derecha; en el teléfono la ficha se desliza para decidir.
   Aprobar y Descartar siempre piden confirmación. */
const TIPO_CAND = { bomba: 'Bomba', panel_solar: 'Panel solar', controlador: 'Controlador', tuberia: 'Tubería y riego' }
const TIPO_CAT = { bomba: 'bombas', panel_solar: 'paneles', controlador: 'controladores' }
const DATO = { tipo_bomba: 'Tipo', potencia_hp: 'Potencia', alimentacion: 'Alimentación', tipo: 'Tipo', potencia_max_w: 'Potencia máx.', voltaje_salida_v: 'Salida', material: 'Material', diametro_nominal_pulg: 'Diámetro' }
const valorDato = (k, v) => (k === 'potencia_hp' ? `${v} HP` : k === 'potencia_max_w' ? `${v} W` : k === 'diametro_nominal_pulg' ? `${v}"` : k === 'voltaje_salida_v' ? `${v} V` : String(v).toUpperCase() === String(v) && String(v).length < 5 ? String(v).toUpperCase() : String(v)[0].toUpperCase() + String(v).slice(1))
const nombreDe = (c) => (c.marca && !c.modelo.toLowerCase().includes(c.marca.toLowerCase()) ? `${c.marca} ` : '') + c.modelo.replace(/\s+-\s+[^-]+$/, '')
const fecha = (iso) => new Date(iso + 'T12:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })

export function Candidatos({ movil }) {
  const [cola, setCola] = useState(CANDIDATOS_REALES)
  const [hechos, setHechos] = useState([])
  const [tipo, setTipo] = useState('todos')
  const [solo, setSolo] = useState({ peninsula: false, rural: false })
  const [selId, setSelId] = useState(CANDIDATOS_REALES[0].id)
  const [pide, setPide] = useState(null)
  const [cuantos, setCuantos] = useState(6)
  const lista = cola.filter((c) => (tipo === 'todos' || c.tipo === tipo) && (!solo.peninsula || c.peninsula) && (!solo.rural || c.rural))
  const sel = cola.find((c) => c.id === selId) ?? lista[0]
  const quedan = PENDIENTES.total - hechos.length
  const confirmar = () => {
    const i = lista.findIndex((c) => c.id === sel.id)
    setHechos((h) => [{ ...sel, decision: pide }, ...h])
    setCola((c) => c.filter((x) => x.id !== sel.id))
    setSelId(lista[i + 1]?.id ?? lista[i - 1]?.id)
    setPide(null)
  }
  useEffect(() => {
    const k = (e) => { if (pide || !sel || e.target.closest('input, textarea')) return; if (e.key === 'ArrowRight') setPide('si'); if (e.key === 'ArrowLeft') setPide('no') }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [pide, sel])
  const chip = (on) => cn('flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors', on ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-accent')
  return (
    <div className={cn(marco, '@4xl:grid-cols-12')}>
      {/* Lo primero: cuántos y de qué, y los filtros reales de la app */}
      <motion.section {...ent(0)} className="grid gap-3 rounded-2xl bg-warning/12 p-4 @xl:p-5 @4xl:col-span-12 @4xl:grid-cols-[auto_minmax(0,1fr)] @4xl:items-center">
        <div className="flex items-baseline gap-3">
          <span className="num font-semibold text-[40px] leading-none tracking-tight">{quedan}</span>
          <span className="text-sm">por revisar<small className="block text-warning-foreground text-xs">el asistente los encontró en tiendas en línea</small></span>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
          <button type="button" className={chip(tipo === 'todos')} onClick={() => setTipo('todos')}>Todos</button>
          {Object.entries(PENDIENTES.porTipo).sort((a, b) => b[1] - a[1]).map(([t, n]) => (
            <button key={t} type="button" className={chip(tipo === t)} onClick={() => setTipo(t)}>{TIPO_CAND[t]}<span className="num opacity-70">{n}</span></button>
          ))}
          <span className="mx-1 w-px shrink-0 bg-border" />
          <button type="button" className={chip(solo.peninsula)} onClick={() => setSolo((s) => ({ ...s, peninsula: !s.peninsula }))}><MapPinIcon className="size-3.5" />Península</button>
          <button type="button" className={chip(solo.rural)} onClick={() => setSolo((s) => ({ ...s, rural: !s.rural }))}><TruckIcon className="size-3.5" />Envía a zona rural</button>
        </div>
      </motion.section>

      <motion.section {...ent(1)} className="@container overflow-hidden rounded-2xl border bg-card @4xl:col-span-5">
        <header className="flex items-baseline justify-between border-b px-4 py-3"><h2 className="font-medium text-[15px]">Pendientes</h2><span className="text-muted-foreground text-xs">{lista.length} de la muestra</span></header>
        <ul className="divide-y">
          <AnimatePresence initial={false}>
            {lista.slice(0, cuantos).map((c) => (
              <motion.li key={c.id} layout exit={{ opacity: 0, x: pide === 'si' ? 60 : -60, transition: { duration: 0.2 } }}>
                <button type="button" onClick={() => setSelId(c.id)} aria-current={sel?.id === c.id}
                  className={cn('relative grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 px-4 py-3 text-left transition-colors', sel?.id === c.id ? 'bg-accent/70' : 'hover:bg-accent/40')}>
                  {sel?.id === c.id && <motion.span layoutId="cand-marca" className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-primary" />}
                  <span className="min-w-0"><b className="line-clamp-2 font-medium text-sm leading-snug">{nombreDe(c)}</b><small className="text-muted-foreground text-xs">{TIPO_CAND[c.tipo]}, {c.tienda}</small></span>
                  <span className="num text-end font-medium text-sm">{pesos(c.precio)}</span>
                  <span className="col-span-2 flex flex-wrap gap-1">
                    {c.peninsula && <Insignia tono="success">Península</Insignia>}
                    {c.rural && <Insignia tono="info">Zona rural</Insignia>}
                    {c.descuento && <Insignia tono="warning">-{Math.round(c.descuento)} %</Insignia>}
                    {!c.marca && <Insignia tono="muted">Sin marca</Insignia>}
                  </span>
                </button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
        {lista.length > cuantos
          ? <button type="button" onClick={() => setCuantos((n) => n + 6)} className="h-11 w-full border-t text-sm hover:bg-accent">Cargar más ({lista.length - cuantos})</button>
          : lista.length === 0 && <div className="p-5"><Consejo animo="feliz" titulo="Nada con esos filtros">Quita alguno o revisa otro tipo de equipo.</Consejo></div>}
      </motion.section>

      <div className="@4xl:col-span-7">
        <AnimatePresence mode="wait">
          {sel ? <FichaCandidato key={sel.id} c={sel} movil={movil} onPedir={setPide} pidiendo={pide} /> : (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="grid h-full place-items-center rounded-2xl border bg-card p-6">
              <Consejo animo="feliz" titulo="Revisaste toda la muestra">En la app seguirían los demás, de 20 en 20.</Consejo>
            </motion.div>
          )}
        </AnimatePresence>
        {hechos.length > 0 && (
          <p className="mt-3 px-1 text-muted-foreground text-xs">Hoy: {hechos.filter((h) => h.decision === 'si').length} aprobados, {hechos.filter((h) => h.decision === 'no').length} descartados.</p>
        )}
      </div>

      <AlertDialog open={Boolean(pide && sel)} onOpenChange={(o) => { if (!o) setPide(null) }}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>{pide === 'si' ? '¿Aprobar' : '¿Descartar'} {sel && nombreDe(sel)}?</AlertDialogTitle>
            <AlertDialogDescription>
              {pide === 'si'
                ? `Entrará al catálogo con el precio de ${sel?.tienda} (${sel ? pesos(sel.precio) : ''}) y el cálculo ya podrá proponerlo.`
                : 'No entrará al catálogo. Si el asistente lo vuelve a encontrar en otra tienda, regresará aquí como reingresado.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" />}>Cancelar</AlertDialogClose>
            <Button variant={pide === 'si' ? 'default' : 'destructive'} onClick={confirmar}>{pide === 'si' ? 'Sí, aprobar' : 'Sí, descartar'}</Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  )
}

function Insignia({ tono, children }) {
  const t = { success: 'bg-success/12 text-success-foreground', info: 'bg-info/12 text-info-foreground', warning: 'bg-warning/16 text-warning-foreground', muted: 'bg-muted text-muted-foreground' }[tono]
  return <span className={cn('rounded-full px-1.5 py-0.5 font-medium text-[11px]', t)}>{children}</span>
}

function FichaCandidato({ c, movil, onPedir, pidiendo }) {
  const x = useMotionValue(0)
  const giro = useTransform(x, [-220, 220], [-6, 6])
  const si = useTransform(x, [20, 110], [0, 1])
  const no = useTransform(x, [-110, -20], [1, 0])
  useEffect(() => { if (!pidiendo) animate(x, 0, { type: 'spring', stiffness: 420, damping: 32 }) }, [pidiendo, x])
  // Dónde cae su precio entre los del mismo tipo en el catálogo (gráfica de puntos).
  const delTipo = CATALOGO_REAL.filter((k) => k.tipo === TIPO_CAT[c.tipo]).map((k) => k.precio)
  const max = Math.max(c.precio, ...delTipo, 1) * 1.05
  const masBaratos = delTipo.filter((v) => v > c.precio).length
  const mediana = delTipo.length ? [...delTipo].sort((a, b) => a - b)[Math.floor(delTipo.length / 2)] : null
  const datos = Object.entries(c.specs ?? {})
  return (
    <motion.article initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6, transition: { duration: 0.12 } }}
      style={movil ? { x, rotate: giro } : undefined} drag={movil && !pidiendo ? 'x' : false} dragDirectionLock
      onDragEnd={(_, i) => { if (Math.abs(i.offset.x) > 110) onPedir(i.offset.x > 0 ? 'si' : 'no'); else animate(x, 0, { type: 'spring', stiffness: 420, damping: 32 }) }}
      className="@container relative grid gap-4 overflow-hidden rounded-2xl border bg-card p-4 touch-pan-y @xl:p-5">
      {movil && <>
        <motion.span style={{ opacity: si }} className="absolute top-4 right-4 z-10 rounded-lg border-2 border-success bg-card px-2 py-0.5 font-semibold text-success-foreground text-sm">Aprobar</motion.span>
        <motion.span style={{ opacity: no }} className="absolute top-4 right-4 z-10 rounded-lg border-2 border-destructive bg-card px-2 py-0.5 font-semibold text-destructive-foreground text-sm">Descartar</motion.span>
      </>}
      <header className="grid gap-1">
        <span className="text-muted-foreground text-xs">{TIPO_CAND[c.tipo]}{c.marca ? `, marca ${c.marca}` : ', sin marca detectada'}</span>
        <h2 className="font-semibold text-xl leading-snug tracking-tight">{nombreDe(c)}</h2>
        <a href={c.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 self-start text-primary text-sm hover:underline">{c.tienda}<ExternalLinkIcon className="size-3.5" /></a>
      </header>

      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <span className="num font-semibold text-[34px] leading-none tracking-tight">{pesos(c.precio)}</span>
        {c.descuento && <span className="rounded-full bg-success/12 px-2 py-0.5 font-medium text-success-foreground text-xs">-{Math.round(c.descuento)} % en la tienda</span>}
        <span className="text-muted-foreground text-xs">Actualizado el {fecha(c.actualizado)}, encontrado el {fecha(c.encontrado)}</span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {[[c.peninsula, 'En la Península', 'Fuera de la Península'], [c.rural, 'Envía a zona rural', 'No dice si envía a zona rural'], [c.enlace_activo, 'El enlace responde', 'El enlace no responde']].map(([ok, a, b]) => (
          <span key={a} className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs', ok ? 'border-success/30 text-success-foreground' : 'text-muted-foreground')}>{ok ? <CheckIcon className="size-3" /> : <XIcon className="size-3" />}{ok ? a : b}</span>
        ))}
      </div>

      {delTipo.length > 0 && (
        <section className="rounded-xl border p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-medium text-sm">{masBaratos > delTipo.length / 2 ? `Más barato que ${masBaratos} de ${delTipo.length}` : `Más caro que ${delTipo.length - masBaratos} de ${delTipo.length}`} {TIPOS_CATALOGO[TIPO_CAT[c.tipo]].toLowerCase()} del catálogo</h3>
            {mediana && <span className="num text-muted-foreground text-xs">mediana {pesos(mediana)}</span>}
          </div>
          <div className="relative mt-3 h-10">
            <span className="absolute inset-x-0 top-1/2 h-px bg-border" />
            {delTipo.map((v, i) => <span key={i} title={pesos(v)} className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-muted-foreground/40" style={{ left: `${(v / max) * 100}%` }} />)}
            <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 400, damping: 18, delay: 0.15 }}
              className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-primary shadow" style={{ left: `${(c.precio / max) * 100}%` }} />
          </div>
          <div className="num flex justify-between text-[11px] text-muted-foreground"><span>$0</span><span>{pesos(max)}</span></div>
        </section>
      )}

      <div className="grid gap-3 @xl:grid-cols-2">
        <section>
          <h3 className="mb-1.5 font-medium text-sm">Lo que detectó el asistente</h3>
          {datos.length ? (
            <dl className="grid grid-cols-2 overflow-hidden rounded-xl border">
              {datos.map(([k, v]) => <div key={k} className="border-e border-b p-2.5"><dt className="text-[11px] text-muted-foreground">{DATO[k] ?? k}</dt><dd className="truncate font-medium text-sm">{valorDato(k, v)}</dd></div>)}
            </dl>
          ) : <p className="rounded-xl border border-dashed p-3 text-muted-foreground text-sm">La tienda no publica datos técnicos: hay que capturarlos al aprobar.</p>}
        </section>
        <section>
          <h3 className="mb-1.5 font-medium text-sm">Cómo llegó aquí</h3>
          <p className="rounded-xl bg-muted/60 p-3 text-sm">Buscando <q className="font-medium">{c.consulta}</q>{c.titulo && c.titulo !== c.modelo && <><br /><span className="text-muted-foreground text-xs">La página se llama «{c.titulo}»</span></>}</p>
        </section>
      </div>

      <footer className="flex flex-wrap items-center gap-3 border-t pt-4">
        <p className="min-w-0 flex-1 text-muted-foreground text-xs">{movil ? 'Desliza la ficha a un lado o usa los botones.' : 'Con el teclado: ← descarta, → aprueba.'}</p>
        <DropletButton tone="neutral" onClick={() => onPedir('no')}><XIcon /> Descartar</DropletButton>
        <DropletButton tone="success" onClick={() => onPedir('si')}><CheckIcon /> Aprobar</DropletButton>
      </footer>
    </motion.article>
  )
}

/* ── Agronomía ───────────────────────────────────────────────────────────
   Los cultivos REALES de la base (parcelas.cultivo) con su curva de Kc de
   cuatro etapas. La curva se arrastra en la gráfica; al lado, qué pasaría
   con las parcelas que lo siembran (el agua del ciclo cambia como cambia el
   Kc promedio, y la potencia con ella). */
const kcOriginal = (c) => ({ ini: c.kc_ini, med: c.kc, fin: c.kc_fin })

export function Agronomia() {
  const [id, setId] = useState(CULTIVOS[0].id)
  const [kc, setKc] = useState(() => Object.fromEntries(CULTIVOS.map((c) => [c.id, kcOriginal(c)])))
  const [confirmar, setConfirmar] = useState(false)
  const c = CULTIVOS.find((x) => x.id === id)
  const iguales = (a, b) => a.ini === b.ini && a.med === b.med && a.fin === b.fin
  const cambiados = CULTIVOS.filter((x) => !iguales(kc[x.id], kcOriginal(x)))
  const impacto = useMemo(() => PARCELAS.filter((p) => p.kwp).map((p) => {
    const cu = CULTIVOS.find((x) => x.nombre === p.cultivo)
    if (!cu || iguales(kc[cu.id], kcOriginal(cu))) return null
    const r = kcPromedio(cu, kc[cu.id]) / kcPromedio(cu, kcOriginal(cu))
    return { p, cu, r, deficit: Math.round(p.deficit * r * 100) / 100, kwp: Math.round(p.kwp * r * 100) / 100 }
  }).filter(Boolean), [kc])
  const maxKwp = Math.max(0.1, ...impacto.flatMap((i) => [i.p.kwp, i.kwp]))
  const delta = impacto.reduce((a, i) => a + i.kwp - i.p.kwp, 0)
  const promedio = kcPromedio(c, kc[id]), promedioAntes = kcPromedio(c, kcOriginal(c))
  const set = (k) => (v) => setKc((s) => ({ ...s, [id]: { ...s[id], [k]: Math.round(v * 100) / 100 } }))
  return (
    <div className={cn(marco, '@4xl:grid-cols-12')}>
      <Tarjeta i={0} className="@4xl:col-span-8"
        titulo={`${c.nombre}: ${promedio === promedioAntes ? `Kc promedio del ciclo ${promedio.toFixed(2)}` : `el ciclo pide ${promedio > promedioAntes ? '+' : ''}${Math.round((promedio / promedioAntes - 1) * 100)} % de agua`}`}
        nota={`Curva de Kc en ${c.ciclo} días, raíz a ${c.raiz} m. Arrastra los puntos o usa las flechas.`}
        extra={<LiquidSegments size="sm" aria-label="Cultivo" value={id} onValueChange={setId} options={CULTIVOS.map((x) => ({ value: x.id, label: x.nombre.split(' /')[0], count: cambiados.includes(x) ? '•' : undefined }))} />}>
        <CurvaKc c={c} kc={kc[id]} antes={kcOriginal(c)} onCambio={(v) => setKc((s) => ({ ...s, [id]: v }))} />
        <div className="mt-4 grid gap-x-6 gap-y-4 @xl:grid-cols-3">
          {[['ini', 'Kc inicial'], ['med', 'Kc medio'], ['fin', 'Kc final']].map(([k, label]) => (
            <div key={k}>
              <LiquidSlider label={label} min={0.1} max={1.4} step={0.05} value={kc[id][k]} onValueChange={set(k)} formatValue={(v) => v.toFixed(2)} />
              {kc[id][k] !== kcOriginal(c)[k] && <small className="mt-1 block text-warning-foreground text-xs">antes {kcOriginal(c)[k].toFixed(2)}</small>}
            </div>
          ))}
        </div>
      </Tarjeta>

      <Tarjeta i={1} className="@4xl:col-span-4"
        titulo={impacto.length ? `Cambiarían ${impacto.length} ${impacto.length === 1 ? 'parcela' : 'parcelas'}: ${delta >= 0 ? '+' : ''}${delta.toFixed(2)} kWp` : 'Mueve la curva para ver qué cambia'}
        nota="Qué pasaría al guardar, en las parcelas calculadas">
        {impacto.length === 0 ? (
          <div className="grid gap-3">
            <p className="text-muted-foreground text-sm">Cada parcela usa la curva de su cultivo. Subir el Kc medio pide más agua en la etapa que más bebe, y con ella más paneles.</p>
            <ul className="grid gap-1.5 text-sm">{CULTIVOS.map((x) => <li key={x.id} className="flex justify-between"><span>{x.nombre}</span><span className="num text-muted-foreground">{PARCELAS.filter((p) => p.cultivo === x.nombre && p.kwp).length} parcelas</span></li>)}</ul>
          </div>
        ) : (
          <ul className="grid gap-4">
            <AnimatePresence initial={false}>
              {impacto.map(({ p, r, deficit, kwp }) => (
                <motion.li key={p.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="grid gap-1.5">
                  <div className="flex items-baseline justify-between gap-2 text-sm"><b className="truncate font-medium">{p.nombre}</b><span className={cn('num shrink-0 text-xs', r > 1 ? 'text-warning-foreground' : 'text-success-foreground')}>{r > 1 ? '+' : ''}{Math.round((r - 1) * 100)} % de agua</span></div>
                  {[['Hoy', p.kwp, 'bg-muted-foreground/35'], ['Después', kwp, r > 1 ? 'bg-warning' : 'bg-success']].map(([e, v, color]) => (
                    <div key={e} className="grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem] items-center gap-2 text-xs">
                      <span className="text-muted-foreground">{e}</span>
                      <span className="h-2 overflow-hidden rounded-full bg-muted"><motion.span className={cn('block h-full rounded-full', color)} animate={{ width: `${(v / maxKwp) * 100}%` }} transition={{ type: 'spring', stiffness: 200, damping: 26 }} /></span>
                      <span className="num text-end">{v.toFixed(2)} kWp</span>
                    </div>
                  ))}
                  <p className="text-muted-foreground text-xs">Déficit <span className="num">{p.deficit} → {deficit}</span> m³/día.</p>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
        <div className="mt-auto flex gap-2 pt-5">
          <DropletButton disabled={!cambiados.length} className="flex-1" onClick={() => setConfirmar(true)}>Guardar y recalcular <ArrowRightIcon /></DropletButton>
          <DropletButton tone="neutral" disabled={!cambiados.length} onClick={() => setKc(Object.fromEntries(CULTIVOS.map((x) => [x.id, kcOriginal(x)])))}>Deshacer</DropletButton>
        </div>
      </Tarjeta>

      <AlertDialog open={confirmar} onOpenChange={setConfirmar}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Guardar la curva de {cambiados.map((x) => x.nombre.toLowerCase()).join(' y ')}?</AlertDialogTitle>
            <AlertDialogDescription>Se recalculan {impacto.length} {impacto.length === 1 ? 'parcela' : 'parcelas'} y sus dueños verán la propuesta nueva.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" />}>Cancelar</AlertDialogClose>
            <Button onClick={() => setConfirmar(false)}>Sí, guardar</Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  )
}
