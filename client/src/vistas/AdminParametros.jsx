import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { AlertTriangleIcon, ArrowRightIcon, ChevronDownIcon, NotebookPenIcon, PlusIcon, RotateCcwIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { cn } from '@/lib/utils'
import { ElegirParcela } from '@/simdes/ElegirParcela'
import { avisoError, avisoInfo, avisoOk } from '@/lib/avisos'
import { confirmar } from '@/lib/confirmar'
import { actualizar, crear, eliminar, listar, simularParametro } from '@/lib/catalogo'
import { RECURSOS_CATALOGO } from '@/lib/catalogoCampos'
import { ETIQUETA_ESCENARIO, EXPLICACION_ESCENARIO } from '@/lib/escenarios'
import { EsqueletoAgronomia } from '@/simdes/Esqueletos'
import { Fallo } from '@/simdes/Fallo'
import { Consejo } from '@/simdes/Hojita'
import { Hoja, Formulario, datosDe, erroresDe, valoresDe } from '@/simdes/Ficha'
import { MetricCard } from '@/components/devl/metric-card'
import { LiquidSlider } from '@/components/devl/liquid-slider'
import { SkeletonSweep, SkeletonSweepBlock } from '@/components/devl/skeleton-sweep'
import { SinceYouLeft } from '@/components/devl/since-you-left'
import { VersusTable } from '@/components/devl/versus-table'
import { Ilustracion } from '@/simdes/Ilustracion'
import { rutaDeParcela, rutaGenerica } from '@/lib/ilustraciones'

/**
 * Parámetros del cálculo. Pregunta de la pantalla: «si muevo este número, ¿qué le pasa
 * a una propuesta real?». Arriba se elige el escenario (las dos tarjetas son el
 * selector); a la izquierda, los números de ese escenario; a la derecha, el
 * laboratorio: la curva de cómo cambia la parcela a lo largo del rango del número
 * (simulada en el servidor, sin guardar) y la manija para probar un valor.
 */
const ESCENARIOS = ['neutro', 'estudio']
const MEDIDAS = [
  { value: 'potencia_fv_kwp', label: 'Paneles', unidad: 'kWp', d: 3 },
  { value: 'agua_m3_dia', label: 'Agua al día', unidad: 'm³', d: 2 },
  { value: 'cdt_m', label: 'Carga de la bomba', unidad: 'm', d: 1 },
  { value: 'costo_total_mxn', label: 'Costo', unidad: 'MXN', d: 0 },
]
const PUNTOS = 9
const num = (n, d = 2) => (n == null ? '—' : Number(n).toLocaleString('es-MX', { maximumFractionDigits: d, minimumFractionDigits: 0 }))
const conUnidad = (v, u, d) => (u === 'MXN' ? `$${num(v, 0)}` : `${num(v, d)}${u && u !== 'fracción' ? ` ${u}` : ''}`)

/**
 * El rango donde vale la pena mover el número: el de su ficha si lo trae; si no, alrededor
 * de los valores de los dos escenarios (una fracción nunca sale de 0–1). Siempre caben los dos.
 */
function rangoDe(x) {
  const vals = ESCENARIOS.map((e) => x.por[e]?.valor).filter((v) => v != null)
  const lo = Math.min(...vals), hi = Math.max(...vals)
  let a, b
  if (x.ficha?.rango_min != null && x.ficha?.rango_max != null) { a = Math.min(x.ficha.rango_min, lo); b = Math.max(x.ficha.rango_max, hi) }
  else {
    const span = hi - lo || Math.abs(hi) || 1
    a = Math.max(0, lo - span * 0.75); b = hi + span * 0.75
    if (/^fracci/.test(x.unidad ?? '')) { a = Math.max(0, a); b = Math.min(1, b) }
  }
  if (a === b) b = a + 1
  // Unos 20–50 pasos en el rango: con el teclado o el dedo cada paso se nota (a escribir, cualquier valor).
  const paso = 10 ** Math.floor(Math.log10((b - a) / 20))
  return { a, b, paso }
}

/**
 * Ancla pegajosa que no estorba: si el panel cabe, se queda arriba; si es más alto que lo que se ve,
 * se pega por ABAJO (top negativo), así al bajar se llega a su final sin recorrer toda la tabla.
 */
function useAnclaPegajosa(margen = 64) {
  const [top, setTop] = useState(margen)
  const soltar = useRef(null)
  // Ref de función: la columna aparece DESPUÉS del cargador; un efecto de montaje no la alcanzaba.
  const ref = useCallback((el) => {
    soltar.current?.(); soltar.current = null
    if (!el) return
    let sc = el.parentElement
    while (sc && !/(auto|scroll)/.test(getComputedStyle(sc).overflowY)) sc = sc.parentElement
    const medir = () => setTop(Math.min(margen, (sc?.clientHeight ?? innerHeight) - el.offsetHeight - 16))
    const ro = new ResizeObserver(medir)
    ro.observe(el); if (sc) ro.observe(sc)
    addEventListener('resize', medir)
    medir()
    soltar.current = () => { ro.disconnect(); removeEventListener('resize', medir) }
  }, [margen])
  return { ref, style: { top } }
}

export function Parametros() {
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState(null)
  const [esc, setEsc] = useState('neutro')
  const [clave, setClave] = useState(null)
  const [hoja, setHoja] = useState(null)
  const [valores, setValores] = useState({})
  const [errores, setErrores] = useState({})
  const ancla = useAnclaPegajosa()
  // Angosto (teléfono, tableta vertical): el laboratorio no cabe al lado de la tabla y quedaba hasta abajo;
  // ahí tocar un número lo abre en una hoja. Se mide el ancho real del contenedor, no la pantalla.
  const [angosto, setAngosto] = useState(false)
  const [labAbierto, setLabAbierto] = useState(false)
  const [elegida, setElegida] = useState(null)
  const medir = useCallback((el) => {
    if (!el) return
    const ro = new ResizeObserver(([e]) => setAngosto(e.contentRect.width < 896))
    ro.observe(el)
  }, [])
  const traer = () => listar('parametros').then((f) => { setFilas(f); setError(null) }, setError)
  useEffect(() => { traer() }, [])

  const { porClave, grupos } = useMemo(() => {
    const porClave = {}
    for (const p of filas ?? []) (porClave[p.clave] ??= { clave: p.clave, ficha: p.ficha, unidad: p.unidad, por: {} }).por[p.escenario] = p
    const grupos = {}
    for (const x of Object.values(porClave).sort((a, b) => (a.ficha?.orden ?? 99) - (b.ficha?.orden ?? 99))) (grupos[x.ficha?.grupo ?? 'Otros'] ??= []).push(x)
    return { porClave, grupos }
  }, [filas])

  if (!filas) return error ? <Fallo error={error} reintentar={traer} que="los parámetros" /> : <EsqueletoAgronomia tipo="parametros" />
  const def = RECURSOS_CATALOGO.parametros
  const sel = porClave[clave] ?? Object.values(grupos)[0]?.[0]
  const distintos = Object.values(porClave).filter((x) => x.por.neutro && x.por.estudio && x.por.neutro.valor !== x.por.estudio.valor).length

  // Al editar, el valor NO va en la hoja: se mueve sobre la curva del laboratorio.
  const camposDe = (modo) => (modo === 'nuevo' ? def.camposAlta : def.campos.filter((c) => c.clave !== 'valor'))
  const abrirHoja = (modo, fila) => { setValores(valoresDe(camposDe(modo), fila ?? { escenario: esc })); setErrores({}); setHoja({ modo, fila }) }
  // Al elegir la clave de uno nuevo, su unidad sale de la que ya tiene en el otro escenario.
  const cambiarNuevo = (v) => setValores(v.clave !== valores.clave && !v.unidad && porClave[v.clave]?.unidad ? { ...v, unidad: porClave[v.clave].unidad } : v)
  const yaExiste = hoja?.modo === 'nuevo' && valores.clave && porClave[valores.clave]?.por[valores.escenario]
  const guardarHoja = async () => {
    const campos = camposDe(hoja.modo)
    if (yaExiste) { avisoError(`Ese número ya tiene valor en ${ETIQUETA_ESCENARIO[valores.escenario]}: cámbialo en su curva.`); return }
    const e = erroresDe(campos, valores); setErrores(e)
    if (Object.keys(e).length) return
    const datos = datosDe(campos, valores, hoja.modo === 'editar' ? hoja.fila : null)
    if (hoja.modo === 'editar' && !Object.keys(datos).length) { avisoInfo('No cambiaste nada.'); return }
    const ok = await confirmar({ titulo: hoja.modo === 'nuevo' ? '¿Agregar el parámetro?' : `¿Guardar ${def.tituloItem(hoja.fila)}?`, descripcion: 'Los cálculos nuevos lo usan desde ahora.', confirmar: 'Guardar', riesgo: 'alto', cambios: Object.entries(datos).map(([k, v]) => ({ etiqueta: k, antes: hoja.fila ? String(hoja.fila[k] ?? '—') : undefined, despues: String(v ?? '—') })) })
    if (!ok) return
    try { if (hoja.modo === 'nuevo') await crear('parametros', datos); else await actualizar('parametros', hoja.fila.id, datos); avisoOk('Guardado.'); setHoja(null); traer() } catch (err) { avisoError(err, 'No se pudo guardar.') }
  }
  const borrar = async (fila) => {
    const ok = await confirmar({ titulo: `¿Borrar ${def.tituloItem(fila)}?`, descripcion: 'No tiene papelera: el cálculo vuelve al valor de respaldo del código.', confirmar: 'Borrar', riesgo: 'maximo', cambios: [{ etiqueta: 'Se borra', antes: `${def.tituloItem(fila)} = ${fila.valor}` }] })
    if (!ok) return
    try { await eliminar('parametros', fila.id); avisoOk('Parámetro borrado.'); setHoja(null); traer() } catch (err) { avisoError(err, 'No se pudo borrar.') }
  }

  return (
    <>
      {/* Las dos tarjetas SON el selector de escenario */}
      <div role="radiogroup" aria-label="Escenario" className="grid gap-3 @3xl:grid-cols-2">
        {ESCENARIOS.map((e) => {
          const on = esc === e
          return (
            <button key={e} type="button" role="radio" aria-checked={on} onClick={() => setEsc(e)}
              className={cn('relative grid gap-1 rounded-2xl border p-4 text-left transition-[background-color,border-color,box-shadow]', on ? 'border-primary/50 bg-primary/5 ring-2 ring-primary/15' : 'bg-card hover:bg-accent/50')}>
              <span className="flex items-center gap-2 font-semibold text-[15px]">
                <span className={cn('grid size-4 place-items-center rounded-full border-2', on ? 'border-primary' : 'border-muted-foreground/40')}>{on && <motion.span layoutId="esc-punto" className="size-2 rounded-full bg-primary" />}</span>
                {ETIQUETA_ESCENARIO[e]}
                {e === 'neutro' && <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-[11px] text-primary">el que usa la app</span>}
              </span>
              <span className="text-muted-foreground text-sm">{EXPLICACION_ESCENARIO[e]}</span>
            </button>
          )
        })}
      </div>

      <div ref={medir} className="grid gap-3 @4xl:grid-cols-12 @4xl:items-start">
        {/* La comparación: la columna alzada es el escenario elegido; tocar un renglón lo lleva al laboratorio */}
        <section className="min-w-0 @4xl:col-span-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-1">
            <p className="me-auto text-muted-foreground text-sm">{distintos} de {Object.keys(porClave).length} números cambian entre escenarios. Toca uno para probarlo.</p>
            <Button size="sm" variant="outline" onClick={() => abrirHoja('nuevo')}><PlusIcon />Nuevo parámetro</Button>
          </div>
          <VersusTable encabezado="Parámetro" className="max-w-none"
            us={{ id: esc, name: ETIQUETA_ESCENARIO[esc], note: esc === 'neutro' ? 'el que usa la app' : 'el del estudio' }}
            them={[{ id: esc === 'neutro' ? 'estudio' : 'neutro', name: ETIQUETA_ESCENARIO[esc === 'neutro' ? 'estudio' : 'neutro'] }]}
            groups={Object.entries(grupos).map(([g, xs]) => ({
              name: g,
              rows: xs.map((x) => {
                const dist = x.por.neutro && x.por.estudio && x.por.neutro.valor !== x.por.estudio.valor
                const celda = (e) => {
                  const p = x.por[e]
                  if (!p) return '—'
                  const nuestro = e === esc
                  return <span className={cn('text-sm tabular-nums', nuestro ? 'font-semibold' : 'text-muted-foreground', nuestro && dist && 'text-primary')}>{conUnidad(p.valor, x.unidad, 4)}</span>
                }
                return { key: x.clave, label: x.ficha?.nombre ?? x.clave, hint: dist ? 'cambia entre escenarios' : undefined, activo: sel?.clave === x.clave, onClick: () => { setClave(x.clave); if (angosto) setLabAbierto(true) }, values: { neutro: celda('neutro'), estudio: celda('estudio') } }
              }),
            }))} />
        </section>

        {!angosto && <div ref={ancla.ref} style={ancla.style} className="min-w-0 @4xl:sticky @4xl:col-span-6">
          {sel?.por[esc] ? <Laboratorio key={`${sel.clave}-${esc}`} elegida={elegida} setElegida={setElegida} x={sel} esc={esc} alGuardar={traer} onEditar={() => abrirHoja('editar', sel.por[esc])} />
            : <div className="rounded-2xl border bg-card p-6"><Consejo animo="pensativo" titulo="Este número no tiene valor en este escenario">Agrégalo con «Nuevo» para que el cálculo deje de usar el de respaldo.</Consejo></div>}
        </div>}
      </div>

      {/* En pantalla angosta, el laboratorio del número tocado, en su hoja */}
      <Hoja abierta={angosto && labAbierto && Boolean(sel)} onCerrar={() => setLabAbierto(false)} titulo={sel ? `${sel.ficha?.nombre ?? sel.clave} (${ETIQUETA_ESCENARIO[esc]})` : ''}
        nota="Muévelo y mira cómo cambia la parcela. Nada se guarda hasta que lo uses.">
        {sel && (sel.por[esc] ? <Laboratorio key={`h-${sel.clave}-${esc}`} enHoja elegida={elegida} setElegida={setElegida} x={sel} esc={esc} alGuardar={traer} onEditar={() => { setLabAbierto(false); abrirHoja('editar', sel.por[esc]) }} />
          : <Consejo animo="pensativo" titulo="Este número no tiene valor en este escenario">Agrégalo con «Nuevo» para que el cálculo deje de usar el de respaldo.</Consejo>)}
      </Hoja>

      <Hoja abierta={Boolean(hoja)} onCerrar={() => setHoja(null)} titulo={hoja?.modo === 'nuevo' ? def.nuevoTitulo : hoja ? `Fuente y notas: ${def.tituloItem(hoja.fila)}` : ''}
        nota={hoja?.modo === 'editar' ? 'El número se cambia moviéndolo sobre su curva. Aquí queda de dónde sale y qué significa, para quien lo revise después.' : 'Solo para los números que el cálculo lee y que aún no tienen valor en un escenario.'}
        pie={hoja && <>{hoja.modo === 'editar' && <Button variant="destructive-outline" className="me-auto" onClick={() => borrar(hoja.fila)}><Trash2Icon />Borrar</Button>}<Button variant="ghost" onClick={() => setHoja(null)}>Cancelar</Button><Button disabled={Boolean(yaExiste)} onClick={guardarHoja}>Guardar</Button></>}>
        {hoja?.modo === 'nuevo' && <AyudaNuevo valores={valores} setValores={setValores} x={porClave[valores.clave]} opcion={def.camposAlta[0].opciones.find((o) => o.valor === valores.clave)}
          irA={() => { setClave(valores.clave); setEsc(valores.escenario); setHoja(null) }} />}
        {hoja && <Formulario campos={camposDe(hoja.modo)} valores={valores} onCambio={hoja.modo === 'nuevo' ? cambiarNuevo : setValores} errores={errores} />}
      </Hoja>
    </>
  )
}

/**
 * El laboratorio de UN número en UN escenario, con piezas de devl: la curva de la parcela a
 * lo largo del rango (metric-card: recorrerla da las cifras; tocar un punto lo elige) y lo
 * que cambia de hoy al valor elegido (since-you-left: bajar paneles, agua, carga o costo es
 * la buena noticia). Cada punto es una simulación real del servidor; nada se guarda.
 */
function Laboratorio({ x, esc, alGuardar, onEditar, enHoja = false, elegida, setElegida }) {
  const fila = x.por[esc]
  const otro = x.por[esc === 'neutro' ? 'estudio' : 'neutro']
  const { a, b, paso } = rangoDe(x)
  // La parcela con la que se prueba: de CUALQUIER persona (ElegirParcela). Vive en la pantalla,
  // no aquí: se queda la misma al pasar de un parámetro a otro.
  const parcelaId = elegida?.id ?? null
  const [valor, setValor] = useState(fila.valor)
  const [res, setRes] = useState({}) // valor -> resumen
  const [extras, setExtras] = useState([]) // valores probados a mano, fuera de los puntos de la curva
  const [simulando, setSimulando] = useState(false)
  const [parcela, setParcela] = useState(null)
  const [falla, setFalla] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const vivo = useRef(0)
  const fx = (v) => conUnidad(v, x.unidad, x.unidad === 'fracción' ? 2 : 3)
  // Los valores que se simulan: el rango repartido, más el de hoy y el del otro escenario.
  const xs = useMemo(() => {
    const r = Array.from({ length: PUNTOS }, (_, k) => Number((a + ((b - a) * k) / (PUNTOS - 1)).toPrecision(6)))
    return [...new Set([...r, fila.valor, ...(otro ? [otro.valor] : [])])].sort((p, q) => p - q)
  }, [a, b, fila.valor, otro])

  useEffect(() => {
    const yo = ++vivo.current
    setRes({}); setFalla(null)
    // Se espera a que el selector elija con qué parcela: sin ella el servidor buscaba una TUYA sembrada, respondía
    // «sin_parcela» y el aviso tapaba el selector antes de que llegaran las de los demás (se quedaba ahí).
    if (parcelaId == null) return
    ;(async () => {
      // Primero el de hoy (es la base), luego el resto en orden.
      for (const v of [fila.valor, ...xs.filter((v) => v !== fila.valor)]) {
        try {
          const r = await simularParametro({ clave: x.clave, escenario: esc, valor: v, parcelaId })
          if (yo !== vivo.current) return
          if (r?.parcela) setParcela(r.parcela)
          setRes((s) => ({ ...s, [v]: v === fila.valor && r?.antes ? r.antes : r?.nuevo }))
        } catch (err) { if (yo === vivo.current) setFalla(err); return }
      }
    })()
  }, [x.clave, esc, parcelaId, xs]) // eslint-disable-line react-hooks/exhaustive-deps

  const listos = [...new Set([...xs, ...extras])].filter((v) => res[v]).sort((p, q) => p - q)
  const decimales = Math.max(0, -Math.floor(Math.log10(paso)))
  // Un valor cualquiera (arrastrado o escrito): se simula al soltarlo y entra a la curva.
  const probar = async (bruto) => {
    const v = Number(Number(bruto).toFixed(Math.max(decimales, 4)))
    if (!Number.isFinite(v)) return
    setValor(v)
    if (res[v]) return
    setSimulando(true)
    try {
      const r = await simularParametro({ clave: x.clave, escenario: esc, valor: v, parcelaId })
      setRes((s) => ({ ...s, [v]: r?.nuevo })); setExtras((s) => [...s, v])
    } catch (err) { avisoError(err, 'No se pudo simular ese valor.') } finally { setSimulando(false) }
  }
  const hoy = res[fila.valor]
  const probado = res[valor] ?? hoy
  const etiqueta = (v) => `${fx(v)}${v === fila.valor ? ' (hoy)' : otro && v === otro.valor ? ` (${ETIQUETA_ESCENARIO[otro.escenario]})` : ''}`

  const guardar = async () => {
    const cambios = [{ etiqueta: `${x.ficha?.nombre ?? x.clave} (${ETIQUETA_ESCENARIO[esc]})`, antes: fx(fila.valor), despues: fx(valor) }]
    if (hoy && probado) for (const k of MEDIDAS) if (probado[k.value] !== hoy[k.value]) cambios.push({ etiqueta: `${k.label}${parcela ? ` en «${parcela.nombre}»` : ''}`, antes: conUnidad(hoy[k.value], k.unidad, k.d), despues: conUnidad(probado[k.value], k.unidad, k.d) })
    const ok = await confirmar({ titulo: `¿Usar ${fx(valor)} en ${ETIQUETA_ESCENARIO[esc]}?`, descripcion: esc === 'neutro' ? 'Es el escenario que usa la app: toda propuesta nueva sale con este número. Las guardadas no cambian hasta recalcularse.' : 'Cambia el escenario Optimista: las comparaciones nuevas salen con este número.', confirmar: 'Usar este valor', riesgo: 'alto', cambios })
    if (!ok) return
    setGuardando(true)
    try { await actualizar('parametros', fila.id, { valor }); avisoOk(`${x.ficha?.nombre ?? x.clave}: ahora ${fx(valor)}.`); alGuardar() } catch (err) { avisoError(err, 'No se pudo guardar.') } finally { setGuardando(false) }
  }

  const [vacia, setVacia] = useState(false)
  const sinParcela = vacia || falla?.data?.codigo === 'sin_parcela'
  // De hoy al valor elegido, pasando por los puntos de en medio (la línea de since-you-left).
  const camino = listos.filter((v) => (valor >= fila.valor ? v >= fila.valor && v <= valor : v <= fila.valor && v >= valor))
  const orden = valor >= fila.valor ? camino : [...camino].reverse()

  return (
    <section className="@container overflow-hidden rounded-2xl border bg-card">
      <header className="grid gap-1 border-b px-4 py-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="font-semibold text-lg leading-tight tracking-tight">{x.ficha?.nombre ?? x.clave}</h2>
          <span className="text-muted-foreground text-xs">{ETIQUETA_ESCENARIO[esc]}{x.ficha?.afecta ? ` · mueve ${x.ficha.afecta.toLowerCase()}` : ''}</span>
          <Button size="xs" variant="ghost" className="ms-auto" onClick={onEditar}><NotebookPenIcon />Fuente y notas</Button>
        </div>
        {x.ficha?.efecto && <p className="text-sm">{x.ficha.efecto}</p>}
      </header>

      {sinParcela ? <div className="p-5"><Consejo animo="pensativo" titulo="Aún no hay parcelas para probar">Para ver el efecto hace falta una parcela trazada y sembrada, de quien sea.</Consejo></div> : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-3">
          {/* Con qué parcela se prueba: la de cualquier persona, con el buscador de devl. */}
          <ElegirParcela elegida={elegida} onElegir={setElegida} onVacia={() => setVacia(true)} movil={enHoja} />
          {/* Mover el número: arrastrar o escribirlo; hoy contra el elegido, siempre a la vista */}
          {/* Mientras el selector elige, el deslizador también es esqueleto (antes se veía el campo suelto). */}
          {!elegida ? <SkeletonSweep aria-hidden className="rounded-xl bg-muted/40 p-3"><SkeletonSweepBlock className="h-11 w-full rounded-lg" /></SkeletonSweep> : (
          <div className="grid gap-3 rounded-xl bg-muted/40 p-3 @md:grid-cols-[auto_minmax(0,1fr)] @md:items-center">
            <div className="flex items-end gap-4">
              <span className="grid gap-0.5"><small className="text-muted-foreground text-xs">Hoy</small><b className="font-medium text-muted-foreground tabular-nums">{fx(fila.valor)}</b></span>
              <ArrowRightIcon className="mb-1 size-4 text-muted-foreground" />
              <label className="grid gap-0.5"><small className="text-muted-foreground text-xs">Después</small>
                <input key={valor} defaultValue={valor} inputMode="decimal" aria-label={`Nuevo valor de ${x.ficha?.nombre ?? x.clave}`}
                  onBlur={(e) => { const n = Number(e.target.value.replace(',', '.')); if (e.target.value !== '' && n !== valor) probar(n) }}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
                  className={cn('w-24 rounded-md border bg-card px-2 py-1 font-semibold tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring/30', valor !== fila.valor && 'text-primary')} />
              </label>
            </div>
            <LiquidSlider aria-label={`Mover ${x.ficha?.nombre ?? x.clave}`} min={a} max={b} step={paso} value={Math.min(b, Math.max(a, valor))}
              formatValue={fx} onValueChange={(v) => setValor(Number(v.toFixed(decimales)))} onValueCommit={probar} />
          </div>
          )}
          {simulando && <p className="px-1 text-muted-foreground text-xs">Calculando la parcela con {fx(valor)}…</p>}
          {/* Mientras llegan los primeros valores, el esqueleto con la forma de lo que viene; luego entra suave. */}
          {listos.length < 2 || !hoy ? (
            falla ? <Consejo animo="triste" titulo="No se pudo calcular la parcela">{falla?.data?.error ?? 'Vuelve a intentarlo en un momento.'}</Consejo> : (
              <SkeletonSweep className="grid gap-3 p-1" aria-label={`Calculando la parcela con ${listos.length + 1} de ${xs.length} valores`}>
                <SkeletonSweepBlock className="h-3.5 w-56 rounded-full" />
                <SkeletonSweepBlock className="h-9 w-40 rounded-lg" />
                <SkeletonSweepBlock className="h-3 w-32 rounded-full" />
                <div className="flex gap-1.5">{[0, 1, 2, 3].map((k) => <SkeletonSweepBlock key={k} className="h-8 w-20 rounded-lg" />)}</div>
                <SkeletonSweepBlock className="h-40 rounded-xl" />
                <SkeletonSweepBlock className="h-24 rounded-xl" />
              </SkeletonSweep>
            )
          ) : (
            <motion.div key={parcelaId ?? 'reciente'} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="grid grid-cols-[minmax(0,1fr)] gap-3">
            <MetricCard className="max-w-none border-0 p-1 shadow-none" defaultRange="potencia_fv_kwp" locale="es-MX" delta={false} format={{ maximumFractionDigits: 3 }}
              title={`${parcela ? `«${parcela.nombre}»` : 'La parcela'}, según ${x.ficha?.nombre?.toLowerCase() ?? x.clave}`}
              series={[{ name: ETIQUETA_ESCENARIO[esc] }]}
              foco={listos.indexOf(valor)} onElegir={(k) => setValor(listos[k])}
              ranges={MEDIDAS.map((k) => ({ id: k.value, label: k.label, unidad: k.unidad === 'MXN' ? '$' : k.unidad, caption: `con ${x.ficha?.nombre?.toLowerCase() ?? x.clave} así`, points: listos.map((v) => ({ label: etiqueta(v), values: [res[v][k.value] ?? 0] })) }))} />
            <SinceYouLeft className="max-w-none border-0 shadow-none" title={valor === fila.valor ? 'Toca un punto de la curva para probarlo' : `Si fuera ${fx(valor)}`}
              periods={[{ id: 'prueba', label: 'De hoy al valor elegido', caption: `De ${fx(fila.valor)} a ${fx(valor)}${parcela ? `, en «${parcela.nombre}»` : ''}` }]}
              metrics={MEDIDAS.map((k) => ({ id: k.value, label: k.label, good: 'down', format: (v) => conUnidad(v, k.unidad, k.d), series: { prueba: orden.length > 1 ? orden.map((v) => res[v][k.value] ?? 0) : [hoy[k.value] ?? 0, hoy[k.value] ?? 0] } }))} />
            </motion.div>
          )}
          <div className="flex flex-wrap items-center gap-2 px-1">
            <p className="me-auto text-muted-foreground text-xs">{valor === fila.valor ? 'Arrastra el número, escríbelo o toca un punto de la curva. Nada se guarda hasta que lo uses.' : `Probando ${fx(valor)}; hoy es ${fx(fila.valor)}.`}</p>
            {valor !== fila.valor && <Button size="sm" variant="ghost" onClick={() => setValor(fila.valor)}><RotateCcwIcon />Volver a {fx(fila.valor)}</Button>}
            <Button size="sm" disabled={valor === fila.valor || simulando} loading={guardando} onClick={guardar}>Usar {fx(valor)} <ArrowRightIcon /></Button>
          </div>
          {x.ficha?.grupo === 'Bomba y tubería' && <CargaTotal elegida={elegida} />}
          {fila.fuente && <p className="border-t px-1 pt-3 text-muted-foreground text-xs"><b className="font-medium text-foreground">De dónde sale: </b>{fila.fuente}</p>}
        </div>
      )}
    </section>
  )
}

/**
 * Los números de «Bomba y tubería» suman a la carga dinámica total: se explica sobre «Cómo se conecta»
 * del PDF, con sus cotas (la parcela de «Probar con», o un ejemplo si no se eligió). Plegado: el dibujo
 * se pide solo al abrirlo.
 */
function CargaTotal({ elegida }) {
  const [abierta, setAbierta] = useState(false)
  // Sin calcular (sin kWp) no hay medidas que dibujar: el ejemplo.
  const conDatos = elegida?.kwp != null
  const ruta = conDatos ? rutaDeParcela(elegida.id, 'sistema', elegida.actualizada_en) : rutaGenerica('sistema')
  return (
    <div className="rounded-xl border">
      <button type="button" onClick={() => setAbierta((a) => !a)} aria-expanded={abierta}
        className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left font-medium text-sm outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring">
        Dónde entra en la carga total
        <ChevronDownIcon className={cn('ms-auto size-4 text-muted-foreground transition-transform', abierta && 'rotate-180')} />
      </button>
      {abierta && (
        <div className="grid gap-3 px-3 pb-3">
          <p className="text-sm leading-relaxed">
            La <b className="font-medium">carga dinámica total</b> es la altura que vence la bomba: la profundidad hasta el agua, lo que el nivel baja al bombear (el abatimiento), la presión que piden la cinta o los aspersores al final, y el roce del agua en los metros de tubería y sus uniones. Más diámetro, menos roce; más uniones o más tubería, más.
          </p>
          <Ilustracion ruta={ruta} proporcion={527 / 176} titulo="Cómo se conecta"
            alt={`El sistema armado ${conDatos ? `de «${elegida.nombre}»` : 'de un ejemplo'}, con la profundidad al agua, lo que baja al bombear y los metros y el diámetro de la tubería`} />
          <p className="text-muted-foreground text-xs">{conDatos ? `Las medidas de «${elegida.nombre}» con los valores de hoy, no con los que estás probando.` : `Un ejemplo${elegida ? `: «${elegida.nombre}» aún no tiene cálculo` : ''}. Elige una parcela calculada en «Probar con» para verlo con sus medidas.`}</p>
        </div>
      )}
    </div>
  )
}

/**
 * Lo que hace falta saber para dar de alta un número: qué es, qué mueve del cálculo, qué
 * valor tiene ya en cada escenario y, si ya existe en el elegido, que se cambia en su curva.
 */
function AyudaNuevo({ valores, setValores, x, opcion, irA }) {
  if (!valores.clave) return <p className="rounded-xl border border-dashed p-3 text-muted-foreground text-sm">Elige abajo qué número es. Solo aparecen los que el cálculo sabe leer; uno inventado se guardaría sin que nada lo use.</p>
  const ya = x?.por[valores.escenario]
  const rango = x ? rangoDe(x) : null
  const fx = (v) => conUnidad(v, valores.unidad || x?.unidad, 4)
  return (
    <section className="grid gap-3 rounded-xl border p-3">
      <div className="grid gap-1">
        <h3 className="font-medium text-sm">{x?.ficha?.nombre ?? opcion?.label.split(':')[0]}</h3>
        <p className="text-muted-foreground text-sm">{x?.ficha?.efecto ?? opcion?.label}</p>
        {x?.ficha?.afecta && <p className="text-xs">Mueve <b className="font-medium">{x.ficha.afecta.toLowerCase()}</b>.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {ESCENARIOS.map((e) => (
          <span key={e} className={cn('rounded-lg border px-2.5 py-1.5 text-xs', e === valores.escenario && 'border-primary/40 bg-primary/5')}>
            {ETIQUETA_ESCENARIO[e]}: <b className="font-medium tabular-nums">{x?.por[e] ? fx(x.por[e].valor) : 'sin valor, usa el de respaldo del código'}</b>
          </span>
        ))}
      </div>
      {ya ? (
        <p className="flex flex-wrap items-center gap-2 rounded-lg bg-warning/10 p-2.5 text-sm"><AlertTriangleIcon className="size-4 shrink-0 text-warning-foreground" />
          <span className="min-w-0 flex-1">Ya tiene valor en {ETIQUETA_ESCENARIO[valores.escenario]}. No se agrega dos veces: se cambia moviéndolo en su curva.</span>
          <Button size="xs" variant="outline" onClick={irA}>Ir a su curva <ArrowRightIcon /></Button></p>
      ) : rango && (
        <LiquidSlider aria-label="Valor" min={rango.a} max={rango.b} step={rango.paso} value={Number(valores.valor) || rango.a} formatValue={fx}
          onValueChange={(v) => setValores({ ...valores, valor: String(Number(v.toFixed(6))) })} />
      )}
    </section>
  )
}
