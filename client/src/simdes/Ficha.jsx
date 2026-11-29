import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, animate, motion, useDragControls, useMotionValue, useTransform } from 'motion/react'
import { useGelatina } from '@/lib/resortes'
import { ExternalLinkIcon, PlusIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { Input } from '@/components/coss/input'
import { Textarea } from '@/components/coss/textarea'
import { LiquidSwitch } from '@/components/devl/liquid-switch'
import { SkeletonSweep, SkeletonSweepBlock } from '@/components/devl/skeleton-sweep'
import { cn } from '@/lib/utils'
import { useArrastreDeLado, usaArrastreLateral } from '@/simdes/SeccionesDeslizables'
import { Popover, PopoverPopup, PopoverTrigger } from '@/components/coss/popover'
import { aLaVista, ejemploDe, esRequerido, estimadosVigentes, motivoSinEstimar, motorDe, porInvestigar, sigueEstimado, sugerirInterior, unidadDe, vaciasDelCalculo } from '@/lib/catalogoCampos'
import { RECURSOS, estimar } from '@/lib/catalogo'
import { confirmar } from '@/lib/confirmar'
import { convertir, diccionario, limpiarUnidad, unidadConGrafia, unidadesDe } from '@/lib/diccionario'

/**
 * La hoja que se abre al lado (en el teléfono, desde abajo) para ver, crear o editar
 * una fila del catálogo, un cultivo, un método de riego o un parámetro del cálculo.
 * Va por portal al body: así no la recorta ningún contenedor con overflow.
 *
 * Es el Sheet de devl (coss ui) en columna: cabecera fija, cuerpo con SU scroll y pie fijo.
 * El pie es hermano del cuerpo, nunca hijo: el contenido termina antes de él y no asoma nada
 * por debajo (antes la ficha del candidato pegaba su propio pie `sticky` DENTRO del scroll
 * y por debajo se veía la tarjeta siguiente).
 *
 * `ajustada`: en el teléfono no ocupa toda la pantalla, sino lo que mide su contenido, pegada abajo
 * y subiendo desde ahí (una ilustración no deja media pantalla en blanco). En computadora es igual.
 */
export function Hoja({ abierta, onCerrar, titulo, nota, encabezado, pie, ajustada, children }) {
  return createPortal(
    <AnimatePresence>{abierta && <HojaAbierta onCerrar={onCerrar} titulo={titulo} nota={nota} encabezado={encabezado} pie={pie} ajustada={ajustada}>{children}</HojaAbierta>}</AnimatePresence>,
    document.body,
  )
}

// undefined: no hay hoja alrededor; null: la hoja aún no monta su pie.
const PieContexto = createContext(undefined)

/**
 * Para los botones que nacen DENTRO del contenido (los de la ficha del candidato, que dependen
 * de lo que se corrigió en ella): se van al pie de la hoja más cercana. Fuera de una hoja se
 * pintan donde están.
 */
export function PieDeHoja({ children }) {
  const nodo = useContext(PieContexto)
  if (nodo === undefined) return children
  return nodo && createPortal(children, nodo)
}

/**
 * El alto es el de lo que de verdad se ve. En el iPhone `fixed; inset: 0` mide la pantalla
 * entera aunque la barra de Safari o el teclado tapen el fondo, y el pie quedaba debajo de
 * ellos. `100dvh` cubre la barra; el teclado solo lo dice visualViewport (con el teclado
 * abierto, iOS además desplaza la vista: por eso también `top`). Se escribe en el estilo,
 * sin pasar por React, y solo cuando el navegador avisa: en reposo no cuesta nada.
 */
function useAltoVisible(ref) {
  useLayoutEffect(() => {
    const vv = window.visualViewport, el = ref.current
    if (!vv || !el) return undefined
    const ajustar = () => {
      // Con zoom de dos dedos la vista visible es un recorte: ahí manda el CSS.
      const zoom = Math.abs(vv.scale - 1) > 0.01
      el.style.top = zoom ? '' : `${vv.offsetTop}px`
      el.style.height = zoom ? '' : `${vv.height}px`
    }
    ajustar()
    vv.addEventListener('resize', ajustar); vv.addEventListener('scroll', ajustar)
    return () => { vv.removeEventListener('resize', ajustar); vv.removeEventListener('scroll', ajustar) }
  }, [ref])
}

/**
 * El pie lleva línea y sombra solo si hay contenido DEBAJO de él (falta desplazar); al llegar
 * al final se funde con la hoja. Atributo puesto a mano al cruzar el umbral: ni un render por scroll.
 */
function useContenidoDetras(cuerpo, contenido, pie) {
  useEffect(() => {
    const c = cuerpo.current
    if (!c || !pie) return undefined
    const medir = () => pie.toggleAttribute('data-detras', c.scrollHeight - c.scrollTop - c.clientHeight > 1)
    medir()
    c.addEventListener('scroll', medir, { passive: true })
    const ro = new ResizeObserver(medir)
    ro.observe(c); if (contenido.current) ro.observe(contenido.current)
    return () => { c.removeEventListener('scroll', medir); ro.disconnect() }
  }, [cuerpo, contenido, pie])
}

/**
 * Se cierra como llegó: arrastrándola a la derecha (o hacia abajo, en el teléfono). El gesto nace
 * en la cabecera o en la orilla izquierda (como el gesto de iOS), no en el contenido: ahí viven
 * deslizadores, tablas y desplazamientos que no deben pelear con él. Soltada antes del umbral,
 * vuelve a su lugar con un resorte; el fondo se aclara conforme se aleja.
 */
function HojaAbierta({ onCerrar, titulo, nota, encabezado, pie, ajustada, children }) {
  const abajo = Boolean(ajustada) && innerWidth < 640 // en el teléfono, ajustada: sube desde abajo
  const raiz = useRef(null), caja = useRef(null), cuerpo = useRef(null), contenido = useRef(null)
  // El nodo del pie en estado (no en ref): PieDeHoja necesita re-pintarse cuando ya existe.
  const [nodoPie, setNodoPie] = useState(null)
  useAltoVisible(raiz)
  useContenidoDetras(cuerpo, contenido, nodoPie)
  const arrastre = useDragControls()
  const x = useMotionValue(0), y = useMotionValue(0)
  // Gelatina SOLO mientras la arrastran (y al soltarla): al entrar y salir por sí sola no se estira. Suave: es una hoja grande.
  const arrastrada = useMotionValue(0)
  const gel = useGelatina(x, y, 0.03, arrastrada)
  const fondo = useTransform([x, y], ([a, b]) => 1 - Math.min(1, Math.max(a / (caja.current?.offsetWidth || 400), b / (caja.current?.offsetHeight || 700)) * 1.4))
  // Con ratón, arrastrar la cabecera seleccionaba el texto de la hoja (WebKit aun con select-none) y el siguiente
  // arrastre movía esa selección en vez de la hoja: el botón del ratón no empieza selección aquí.
  const empezar = (e) => { if (e.pointerType === 'mouse') e.preventDefault(); arrastre.start(e) }
  // De lado (hoja que viene de la derecha) también se cierra deslizando a la derecha desde el contenido, no solo
  // desde la orilla de 16 px, que con el pulgar casi nunca se atina. El eje lo decide gestoLateral.js (el scroll
  // vertical queda intacto). No dentro de unas secciones (ahí la derecha es la sección anterior), ni sobre lo que
  // ya usa el gesto de lado. En la hoja que sube desde abajo se cierra bajando por la cabecera, como antes.
  const gestoCuerpo = useArrastreDeLado(arrastre, (e) => !abajo && !e.target.closest('[data-secciones]') && !usaArrastreLateral(e.target, e.currentTarget), 1)
  const engancharGesto = gestoCuerpo.ref
  const refContenido = useCallback((el) => { contenido.current = el; return engancharGesto(el) }, [engancharGesto])
  const soltar = (e, i) => {
    if (e.type === 'pointercancel') return // el navegador se llevó el toque: no es un «soltar»
    // El gesto va por donde la hoja sale: la de lado se cierra a la derecha y la que sube desde abajo, bajándola.
    // Antes las dos aceptaban ambos ejes: bajar la de lado la cerraba y salía hacia la derecha (reportado: «se ve raro»).
    const w = caja.current?.offsetWidth || 400, h = caja.current?.offsetHeight || 700
    if (abajo ? i.offset.y > h * 0.22 || i.velocity.y > 700 : i.offset.x > w * 0.28 || i.velocity.x > 600) onCerrar()
    else { animate(x, 0, { type: 'spring', stiffness: 420, damping: 36 }); animate(y, 0, { type: 'spring', stiffness: 420, damping: 36 }) }
  }
  // Solo existe abierta: Escape la cierra (salvo que haya una confirmación encima).
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !document.querySelector('[data-confirmar]')) onCerrar() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [onCerrar])
  return (
        <div ref={raiz} className="fixed inset-x-0 top-0 z-(--z-hoja) h-dvh">
          <motion.div className="absolute inset-0" style={{ opacity: fondo }}>
            <motion.button type="button" aria-label="Cerrar" onClick={onCerrar} className="absolute inset-0 bg-foreground/20"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          </motion.div>
          <motion.aside ref={caja} role="dialog" aria-modal="true" aria-label={titulo}
            // En píxeles, no en '100%': con porcentaje el valor quedaba en '0%' y el arrastre no podía sumarle píxeles.
            initial={abajo ? { y: innerHeight } : { x: innerWidth }} animate={abajo ? { y: 0 } : { x: 0 }} exit={abajo ? { y: innerHeight } : { x: innerWidth }} transition={{ type: 'spring', stiffness: 380, damping: 38 }}
            drag={abajo ? 'y' : 'x'} dragControls={arrastre} dragListener={false} dragConstraints={{ left: 0, top: 0 }}
            dragElastic={abajo ? { top: 0, bottom: 1 } : { left: 0, right: 1 }} dragMomentum={false} onDragStart={() => arrastrada.set(1)} onDragEnd={soltar} style={{ x, y, ...gel, transformOrigin: abajo ? '50% 0%' : '0% 50%' }}
            className={cn('absolute right-0 flex w-full flex-col overflow-hidden bg-card shadow-2xl/10 sm:inset-y-0 sm:w-[min(600px,100vw)] sm:rounded-l-3xl sm:border-l', abajo ? 'bottom-0 max-h-full rounded-t-3xl border-t' : 'inset-y-0')}>
            {/* La orilla para arrastrarla (la de lado), y la manija (solo la que sube desde abajo: dice «bájame») */}
            {!abajo && <span aria-hidden onPointerDown={empezar} className="absolute inset-y-0 left-0 z-10 w-4 touch-none" />}
            <header onPointerDown={empezar} className="relative flex shrink-0 touch-none items-start gap-3 border-b px-5 select-none pt-[max(1rem,env(safe-area-inset-top))] pb-4">
              {abajo && <span aria-hidden className="absolute top-1.5 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-foreground/15" />}
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold text-lg leading-tight tracking-tight">{titulo}</h2>
                {nota && <p className="mt-0.5 text-muted-foreground text-sm">{nota}</p>}
                {encabezado}
              </div>
              <Button size="icon-sm" variant="ghost" aria-label="Cerrar" onClick={onCerrar} onPointerDown={(e) => e.stopPropagation()}><XIcon /></Button>
            </header>
            <div ref={cuerpo} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
              <div ref={refContenido} onPointerDown={gestoCuerpo.onPointerDown} className="grid min-h-full grid-cols-[minmax(0,1fr)] content-start px-5 py-4">
                <PieContexto.Provider value={nodoPie}>{children}</PieContexto.Provider>
              </div>
            </div>
            {/* El pie de devl (SheetFooter): a la derecha en computadora; en el teléfono los
                botones se reparten la fila según lo que dicen y, si no caben (letra al 140 %),
                bajan de renglón enteros. Vacío (sin `pie` ni PieDeHoja) no ocupa nada. */}
            <footer ref={setNodoPie}
              className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-transparent bg-card px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-[border-color,box-shadow] duration-200 empty:hidden max-sm:*:grow data-detras:border-border data-detras:shadow-[0_-10px_20px_-14px_color-mix(in_oklab,var(--foreground)_30%,transparent)]">
              {pie}
            </footer>
          </motion.aside>
        </div>
  )
}

/**
 * Los enlaces que trae un campo de texto (la ficha técnica del fabricante, la fuente de
 * las especificaciones…). Pueden ser varios en un mismo campo, así que se enseñan TODOS:
 * el recuadro los recorta y no había forma de abrirlos ni de saber cuántos eran.
 */
const enlacesDe = (v) => [...String(v ?? '').matchAll(/https?:\/\/[^\s,;]+/g)].map((m) => m[0])
const sitioDe = (u) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return u } }

const slug = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
const vacio = (v) => v == null || v === ''
const aTexto = (v) => (v == null ? '' : String(v))

/** Valores iniciales del formulario: los de la fila, o vacíos (los toggles en su valor). */
export function valoresDe(campos, fila = {}) {
  const v = {}
  for (const c of campos) {
    const x = fila?.[c.clave]
    v[c.clave] = c.tipo === 'toggle' ? Boolean(x ?? (c.clave === 'activo')) : c.tipo === 'tabla' ? (Array.isArray(x) ? x : []) : aTexto(x)
  }
  v.estimados = fila?.estimados ?? {} // los datos que el asistente estimó (no es un campo del formulario)
  return v
}

/** Lo que se manda: números como números, vacíos como null; con `antes`, solo lo que cambió. */
export function datosDe(campos, valores, antes = null) {
  const out = {}
  for (const c of campos) {
    if (c.tipo === 'derivado') { if (!antes) out[c.clave] = slug(valores[c.derivarDe]); continue }
    let v = valores[c.clave]
    if (c.tipo === 'numero') v = vacio(v) ? null : Number(String(v).replace(',', '.'))
    else if (c.tipo === 'texto' || c.tipo === 'textarea' || c.tipo === 'select' || c.tipo === 'fecha') v = vacio(v) ? null : String(v).trim()
    else if (c.tipo === 'tabla') v = (v ?? []).filter((r) => Object.values(r).some((x) => !vacio(x))).map((r) => Object.fromEntries(Object.entries(r).map(([k, x]) => [k, vacio(x) ? null : Number(x)])))
    if (antes) {
      const a = antes[c.clave]
      const igual = c.tipo === 'tabla' ? JSON.stringify(a ?? []) === JSON.stringify(v) : (a ?? null) === v || (c.tipo === 'toggle' && Boolean(a) === v)
      if (igual) continue
    }
    out[c.clave] = v
  }
  return out
}

/** Qué falta o está mal: { clave: 'mensaje' } */
export function erroresDe(campos, valores) {
  const e = {}
  for (const c of campos) {
    const v = valores[c.clave]
    if (esRequerido(c, valores) && c.tipo !== 'toggle' && vacio(v)) e[c.clave] = motorDe(c, valores)?.indispensable ? 'Hace falta: sin este dato el cálculo no usa el producto' : 'Hace falta'
    else if (c.tipo === 'numero' && !vacio(v) && Number.isNaN(Number(String(v).replace(',', '.')))) e[c.clave] = 'Tiene que ser un número'
    else if (c.tipo === 'numero' && !vacio(v) && c.min != null && (Number(String(v).replace(',', '.')) < c.min || Number(String(v).replace(',', '.')) > (c.max ?? Infinity))) e[c.clave] = `Va de ${c.min} a ${c.max}`
  }
  return e
}

/**
 * Antes de guardar: si lo único que falta son datos que la base exige, se le pide al asistente su estimado.
 * Si TODOS los faltantes tienen uno, el técnico lo confirma (es su decisión) y sale con los valores llenos y
 * `estimados`; si alguno no tiene base para estimarse, se bloquea y se dice cuál. Los errores de formato
 * bloquean siempre. `extra`: más renglones para el mismo aviso (tiendas que se suman, etc.).
 * Devuelve { errores, aviso } (bloqueado), { cancelado } o { valores, estimados, confirmado }.
 */
export async function conEstimados({ tipo, campos, valores, boton = 'Guardar con estimados', extra = [] }) {
  const e = erroresDe(campos, valores)
  const claves = Object.keys(e)
  const vigentes = estimadosVigentes(valores)
  const faltan = claves.filter((k) => e[k].startsWith('Hace falta'))
  if (!faltan.length || faltan.length < claves.length || !tipo) return { errores: e, estimados: vigentes, valores }
  let est = {}
  try { est = (await estimar(tipo, datosDe(campos, valores)))?.estimados ?? {} } catch { est = {} }
  const nombre = (k) => campos.find((c) => c.clave === k)?.label.replace(/ \(.*\)$/, '') ?? k
  const sin = faltan.filter((k) => vacio(est[k]?.valor))
  if (sin.length) {
    // Lo que nunca se estima (clave, marca, modelo: no los lee el cálculo) se escribe; lo demás no tuvo base.
    const escribir = sin.filter((k) => !campos.find((c) => c.clave === k)?.motor), sinBase = sin.filter((k) => !escribir.includes(k))
    const aviso = [escribir.length && `Escribe ${escribir.map(nombre).join(', ')}`, sinBase.length && `el asistente no tiene con qué estimar ${sinBase.map(nombre).join(', ')}`].filter(Boolean).join('; ')
    return { errores: Object.fromEntries(sin.map((k) => [k, escribir.includes(k) ? 'Hace falta' : 'Hace falta, y el asistente no tiene con qué estimarlo'])), aviso: `${aviso.charAt(0).toUpperCase()}${aviso.slice(1)}.` }
  }
  const n = faltan.length
  const ok = await confirmar({
    titulo: `Hay ${n} ${n === 1 ? 'dato que estimará' : 'datos que estimará'} el asistente`,
    descripcion: 'Es tu decisión después de revisarlo. Quedarán marcados como «por investigar» hasta que se confirmen, y el bot seguirá buscándolos.',
    confirmar: boton, riesgo: 'medio',
    cambios: [...faltan.map((k) => ({ etiqueta: nombre(k), despues: `≈ ${est[k].valor} (${est[k].metodo})` })), ...extra],
  })
  if (!ok) return { cancelado: true }
  return {
    errores: {}, confirmado: true,
    valores: { ...valores, ...Object.fromEntries(faltan.map((k) => [k, String(est[k].valor)])) },
    estimados: { ...vigentes, ...Object.fromEntries(faltan.map((k) => [k, est[k]])) },
  }
}

const SIN_SUGERENCIAS = { estimados: {}, sin_estimar: {}, deducidos: {} }
/** Lo que el asistente estimaría para las casillas vacías del cálculo; consulta con antirrebote y descarta respuestas viejas. */
export function useEstimados(tipo, campos, valores) {
  const [sug, setSug] = useState(SIN_SUGERENCIAS)
  // `lista` = la clave a la que corresponde `sug`: mientras no coincida con la actual, se está calculando.
  const [lista, setLista] = useState('')
  const clave = tipo && vaciasDelCalculo(campos, valores).length ? JSON.stringify(datosDe(campos, valores)) : ''
  useEffect(() => {
    let vivo = true
    if (!clave) { setSug(SIN_SUGERENCIAS); setLista(''); return undefined }
    const t = setTimeout(() => {
      // Si el servidor aún no manda `sin_estimar` ni `deducidos`, quedan vacíos.
      const listo = (r) => { if (vivo) { setSug(r ? { estimados: r.estimados ?? {}, sin_estimar: r.sin_estimar ?? {}, deducidos: r.deducidos ?? {} } : SIN_SUGERENCIAS); setLista(clave) } }
      estimar(tipo, JSON.parse(clave)).then(listo, () => listo(null))
    }, 400)
    return () => { vivo = false; clearTimeout(t) }
  }, [tipo, clave])
  return { sug, cargando: Boolean(clave) && lista !== clave }
}

const CtxEstimados = createContext(null)
/** Reparte la sugerencia en vivo a los campos de adentro (el formulario y el dibujo). `recurso`: 'bombas', 'paneles'… */
export function ProveedorEstimados({ recurso, campos, valores, setValores, tiendas = false, children }) {
  const { sug, cargando } = useEstimados(RECURSOS[recurso]?.tipo, campos, valores)
  // Un deducido sale del nombre del producto: es dato real, no se marca como estimado.
  const ctx = useMemo(() => ({ sug, cargando, tiendas, usar: (k, e, deducido) => setValores((s) => (deducido ? { ...s, [k]: String(e.valor) } : { ...s, [k]: String(e.valor), estimados: { ...s.estimados, [k]: e } })) }), [sug, cargando, tiendas, setValores])
  return <CtxEstimados.Provider value={ctx}>{children}</CtxEstimados.Provider>
}

/** «estimado» sobre un dato que llenó el asistente; el método sale en un globo (y en `title`, para el puntero). */
export function MarcaEstimado({ clave, valores }) {
  if (!sigueEstimado(valores, clave)) return null
  const e = valores.estimados[clave]
  return (
    <Popover>
      <PopoverTrigger type="button" title={e.metodo} aria-label={`estimado: ${e.metodo}`} onClick={(ev) => ev.preventDefault()}
        className="shrink-0 whitespace-nowrap rounded-full bg-warning/12 px-1.5 py-0.5 font-normal text-[11px] text-warning-foreground leading-none">estimado</PopoverTrigger>
      <PopoverPopup tooltipStyle className="max-w-72 px-3 py-2">
        <p className="grid gap-1 text-xs"><span>Estimado: {e.metodo}.</span><span className="text-muted-foreground">Queda por investigar hasta que se confirme.</span></p>
      </PopoverPopup>
    </Popover>
  )
}

/** Una línea discreta: el producto cumple lo indispensable pero faltan datos que el cálculo usa; el detalle, en un globo. */
export function AvisoDatosFaltantes({ campos, valores }) {
  const faltan = porInvestigar(campos, valores)
  if (!faltan?.length) return null
  const n = faltan.length
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 rounded-lg bg-muted/60 px-3 py-2 text-muted-foreground text-xs">
      <span>Cumple lo indispensable. {n === 1 ? 'Falta 1 dato que usa' : `Faltan ${n} datos que usan`} el cálculo; se recomienda {n === 1 ? 'investigarlo' : 'investigarlos'}.</span>
      <Popover>
        <PopoverTrigger type="button" aria-label="Ver qué datos faltan" className="shrink-0 rounded-full px-1 text-primary underline decoration-dotted underline-offset-2">ver cuáles</PopoverTrigger>
        <PopoverPopup tooltipStyle className="max-w-80 px-3 py-2">
          <ul className="grid gap-1 text-xs">{faltan.map((f) => <li key={f.clave}><b className="font-medium">{f.label}</b>: {f.para}</li>)}</ul>
        </PopoverPopup>
      </Popover>
    </p>
  )
}

/** «≈ valor  Usar» junto a una casilla vacía que el cálculo usa. `compacta`: sin la explicación, para el dibujo. */
export function SugerenciaEstimada({ c, valores, compacta }) {
  const ctx = useContext(CtxEstimados)
  // Solo las casillas vacías que el cálculo pide; para ellas el renglón se reserva SIEMPRE (esqueleto, sugerencia o
  // «sin base»), así la ficha nace con su tamaño final y no salta cuando llega la respuesta (reportado).
  if (!ctx || !vacio(valores[c.clave]) || !aLaVista(c, valores) || !['numero', 'texto'].includes(c.tipo)) return null
  const deducido = ctx.sug.deducidos[c.clave]
  const e = ctx.sug.estimados[c.clave] ?? deducido
  const caja = cn('flex min-w-0 items-center gap-x-1.5 rounded-lg text-xs', compacta ? 'h-5 px-1.5 text-[10.5px]' : 'h-8 px-2.5')
  // Calculando: la silueta de «≈ valor  ?  Usar» con el barrido de los demás esqueletos (con una anterior, se queda esa).
  if (ctx.cargando && !e) {
    return (
      <SkeletonSweep aria-label="Calculando el estimado" className={cn(caja, 'bg-primary/5')}>
        <SkeletonSweepBlock className={compacta ? 'h-2 w-9' : 'h-2.5 w-14'} />
        <SkeletonSweepBlock className={compacta ? 'h-2 w-2.5' : 'h-2.5 w-16'} />
        <SkeletonSweepBlock className={compacta ? 'h-3 w-7' : 'h-4 w-10'} />
      </SkeletonSweep>
    )
  }
  if (!e || vacio(e.valor)) {
    const verTiendas = c.clave === 'precio_mxn' && ctx.tiendas
    return (
      <span className={cn(caja, 'h-auto min-h-5 flex-wrap py-0.5 text-muted-foreground/80')}>
        {compacta && 'sin estimado: '}{motivoSinEstimar(c.clave, ctx.sug.sin_estimar[c.clave], compacta)}
        {verTiendas && <button type="button" onClick={(ev) => { ev.preventDefault(); document.getElementById('tiendas-revisadas')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }}
          className="shrink-0 rounded-full px-1 text-primary underline decoration-dotted underline-offset-2">Ver tiendas revisadas</button>}
      </span>
    )
  }
  const u = unidadDe(c, valores)
  return (
    <span className={cn(caja, 'bg-primary/5')}>
      <span className="min-w-0 text-muted-foreground tabular-nums" title={e.metodo}>{deducido && !ctx.sug.estimados[c.clave] ? '=' : '≈'} {e.valor}{u ? ` ${u}` : ''}{deducido && !ctx.sug.estimados[c.clave] ? ', dicho en el nombre' : ''}</span>
      <Popover>
        <PopoverTrigger type="button" title={e.metodo} aria-label={`De dónde sale el estimado: ${e.metodo}`} onClick={(ev) => ev.preventDefault()}
          className="shrink-0 rounded-full px-1 text-primary underline decoration-dotted underline-offset-2">{compacta ? '?' : 'de dónde sale'}</PopoverTrigger>
        <PopoverPopup tooltipStyle className="max-w-72 px-3 py-2"><p className="text-xs">{e.metodo}</p></PopoverPopup>
      </Popover>
      <button type="button" onClick={(ev) => { ev.preventDefault(); ctx.usar(c.clave, e, Boolean(deducido) && !ctx.sug.estimados[c.clave]) }}
        className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary transition-colors hover:bg-primary/15">Usar</button>
    </span>
  )
}

const control = 'h-9 w-full rounded-lg border border-input bg-background px-3 text-sm shadow-xs/5 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/24 aria-invalid:border-destructive/40'

/** El diccionario de unidades, una vez por sesión; null mientras llega o si la API no contesta (sin selector). */
export function useDiccionario() {
  const [d, setD] = useState(null)
  useEffect(() => { let vivo = true; diccionario().then((x) => vivo && setD(x)); return () => { vivo = false } }, [])
  return d
}

/** Lo que el cálculo hace con el dato, como chip tintado; el motivo sale en un globo. Sin mapa del motor no pinta nada. */
export function MarcaMotor({ c, valores }) {
  const m = motorDe(c, valores)
  if (!m) return null
  const [texto, tono] = !m.usa ? ['no lo usa el cálculo', 'bg-muted text-muted-foreground']
    : m.indispensable ? ['indispensable para el cálculo', 'bg-warning/12 text-warning-foreground']
      : m.pendiente ? ['lo usa el cálculo', 'bg-primary/10 text-primary']
        : ['lo usa el cálculo', 'bg-primary/10 text-primary']
  return (
    <Popover>
      <PopoverTrigger type="button" aria-label={`${texto}: ver por qué`} onClick={(e) => e.preventDefault()}
        className={cn('shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 font-normal text-[11px] leading-none', tono)}>{texto}</PopoverTrigger>
      <PopoverPopup tooltipStyle className="max-w-72 px-3 py-2">
        <p className="grid gap-1 text-xs"><span>{m.para}</span>{m.usa && m.cuando && <span className="text-muted-foreground">Indispensable {m.cuando}.</span>}</p>
      </PopoverPopup>
    </Popover>
  )
}

/** La unidad canónica siempre a la vista. */
export const Unidad = ({ c, valores }) => { const u = unidadDe(c, valores); return u ? <span className="shrink-0 whitespace-nowrap text-muted-foreground text-xs">{u}</span> : null }

/**
 * Un número con selector de unidad (si el campo tiene magnitud y el diccionario ya llegó): escribes «3», eliges «l/s»
 * y se guarda en la unidad del motor, con la conversión a la vista. Sin diccionario es el Input de siempre.
 */
function CampoNumero({ c, valores, id, value, onChange, invalido, bloqueado, dic }) {
  const unidades = useMemo(() => (c.magnitud ? unidadesDe(dic, c.magnitud) : []), [dic, c.magnitud])
  const destino = unidades.length ? unidadConGrafia(unidades, c.base ?? limpiarUnidad(c.unidad)) : null
  const [eleg, setEleg] = useState(null) // la unidad en que se escribe (null = la del motor)
  const [crudo, setCrudo] = useState('')
  // Si el valor cambia desde fuera («Usar» un estimado, una sugerencia), se vuelve a la unidad del cálculo:
  // si no, la casilla seguiría enseñando lo que se escribió en la otra unidad.
  const emitido = useRef(value)
  useEffect(() => {
    if (value !== emitido.current) { emitido.current = value; setEleg(null); setCrudo('') }
  }, [value])
  const emitir = (v) => { emitido.current = v; onChange(v) }
  const desde = eleg != null ? unidades[eleg] : null
  const ok = desde && destino && desde !== destino
  const num = Number(String(crudo).replace(',', '.'))
  const conv = ok && crudo !== '' ? convertir(num, desde, destino) : null
  const unidad = unidadDe(c, valores)
  return (
    <>
      <span className="flex items-center gap-2">
        <Input id={id} value={ok ? crudo : value} inputMode="decimal" className="tabular-nums" aria-invalid={invalido || undefined} disabled={bloqueado}
          onChange={(e) => {
            if (!ok) return emitir(e.target.value)
            setCrudo(e.target.value)
            const n = Number(e.target.value.replace(',', '.'))
            emitir(e.target.value === '' ? '' : String(convertir(n, desde, destino) ?? ''))
          }} />
        {unidades.length > 1 ? (
          <select aria-label={`Unidad de ${c.label}`} value={eleg ?? unidades.indexOf(destino)} disabled={bloqueado}
            onChange={(e) => { const i = Number(e.target.value); setEleg(unidades[i] === destino ? null : i); setCrudo('') }}
            className="h-9 max-w-[45%] shrink-0 rounded-lg border border-input bg-background px-2 text-xs">
            {unidades.map((u, i) => <option key={u.etiqueta} value={i}>{u === destino ? (c.unidad ?? u.grafias[0]) : u.grafias[0]}</option>)}
          </select>
        ) : <Unidad c={c} valores={valores} />}
      </span>
      {ok && <small className="text-muted-foreground text-xs">{conv == null ? `Escribe un número en ${desde.grafias[0]}` : `= ${conv.toLocaleString('es-MX')} ${unidad}, que es lo que usa el cálculo`}</small>}
    </>
  )
}

/** El interior que dice la tabla del fabricante para este material, nominal y clase: se ofrece, no se pone solo. */
function SugerenciaInterior({ dic, valores, onAceptar, bloqueado }) {
  const s = sugerirInterior(dic, valores)
  if (!s || Number(String(valores.diametro_interior_mm).replace(',', '.')) === s.interior_mm) return null
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-primary/5 px-2.5 py-1.5 text-xs">
      <span className="min-w-0 text-muted-foreground">Sugerido {s.texto}</span>
      <button type="button" disabled={bloqueado} onClick={() => onAceptar(String(s.interior_mm))}
        className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary transition-colors hover:bg-primary/15 disabled:opacity-50">Usar {s.interior_mm} mm</button>
    </span>
  )
}

/** El formulario, armado desde las definiciones de campos (lib/catalogoCampos.js). */
export function Formulario({ campos, valores, onCambio, errores = {}, soloLectura = [], resaltar = [] }) {
  const set = (k) => (v) => onCambio({ ...valores, [k]: v })
  const uid = useId()
  const dic = useDiccionario()
  const ordenados = useMemo(() => [...campos.filter((c) => c.requerido), ...campos.filter((c) => !c.requerido)], [campos])
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-x-4 gap-y-3.5 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
      {ordenados.map((c) => {
        const ancho = c.tipo === 'textarea' || c.tipo === 'tabla' || c.tipo === 'toggle' || c.label.length > 42
        const err = errores[c.clave]
        const id = `${uid}-${c.clave}`
        const bloqueado = soloLectura.includes(c.clave)
        const nuevo = resaltar.includes(c.clave)
        const enlaces = c.tipo === 'texto' || c.tipo === 'textarea' ? enlacesDe(valores[c.clave]) : []
        if (c.tipo === 'toggle') {
          return (
            <div key={c.clave} className={cn('rounded-xl border px-3 py-2.5', ancho && 'sm:col-span-2', nuevo && 'border-primary/40 bg-primary/5')}>
              <LiquidSwitch size="sm" checked={Boolean(valores[c.clave])} onCheckedChange={set(c.clave)} label={c.label} disabled={bloqueado} />
            </div>
          )
        }
        return (
          <label key={c.clave} htmlFor={id} className={cn('grid content-start gap-1.5', ancho && 'sm:col-span-2')}>
            {/* flex-wrap y el chip entero: sin esto se encogía y quedaba en dos renglones. */}
            <span className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 font-medium text-[13px]">
              <span className="min-w-0">{c.label}{esRequerido(c, valores) && <span className="text-destructive-foreground" aria-hidden>*</span>}</span>
              <MarcaMotor c={c} valores={valores} />
              <MarcaEstimado clave={c.clave} valores={valores} />
              {nuevo && <span className="shrink-0 whitespace-nowrap rounded-full bg-primary/10 px-1.5 py-0.5 font-normal text-[11px] text-primary leading-none">de la tienda</span>}
            </span>
            {c.tipo === 'derivado' ? (
              <span className="flex h-9 items-center rounded-lg border border-dashed px-3 font-mono text-muted-foreground text-xs">{valores[c.clave] || slug(valores[c.derivarDe]) || 'se genera del nombre'}</span>
            ) : c.tipo === 'textarea' ? (
              <Textarea id={id} value={valores[c.clave]} onChange={(e) => set(c.clave)(e.target.value)} rows={3} placeholder={ejemploDe(c) ?? undefined} aria-invalid={Boolean(err) || undefined} disabled={bloqueado} />
            ) : c.tipo === 'select' ? (
              <select id={id} value={valores[c.clave]} onChange={(e) => set(c.clave)(e.target.value)} aria-invalid={Boolean(err) || undefined} disabled={bloqueado} className={control}>
                <option value="">{c.placeholder ?? 'Elige una opción'}</option>
                {/* Un valor que no está en la lista se enseña tal cual: si no, el select muestra la primera opción y miente. */}
                {valores[c.clave] && !c.opciones.some((o) => String(o.valor) === String(valores[c.clave])) && <option value={valores[c.clave]}>{valores[c.clave]}, no está en la lista</option>}
                {c.opciones.map((o) => <option key={o.valor} value={o.valor}>{o.label}</option>)}
              </select>
            ) : c.tipo === 'tabla' ? (
              <TablaCampo c={c} filas={valores[c.clave]} onCambio={set(c.clave)} />
            ) : c.tipo === 'numero' && (c.unidad || c.magnitud) ? (
              <CampoNumero c={c} valores={valores} id={id} value={valores[c.clave]} onChange={set(c.clave)} invalido={Boolean(err)} bloqueado={bloqueado} dic={dic} />
            ) : (
              <Input id={id} value={valores[c.clave]} onChange={(e) => set(c.clave)(e.target.value)} placeholder={ejemploDe(c) ?? undefined} inputMode={c.tipo === 'numero' ? 'decimal' : undefined} type={c.tipo === 'fecha' ? 'date' : undefined}
                aria-invalid={Boolean(err) || undefined} disabled={bloqueado} className={cn(c.tipo === 'numero' && 'tabular-nums')} />
            )}
            {enlaces.length > 0 && (
              <span className="flex flex-wrap items-center gap-1.5">
                {enlaces.map((u) => (
                  <a key={u} href={u} target="_blank" rel="noreferrer noopener" title={u}
                    className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-primary text-xs transition-colors hover:bg-primary/8">
                    <ExternalLinkIcon className="size-3 shrink-0" /><span className="truncate">{enlaces.length > 1 ? sitioDe(u) : 'Abrir'}</span>
                  </a>
                ))}
              </span>
            )}
            <SugerenciaEstimada c={c} valores={valores} />
            {c.clave === 'diametro_interior_mm' && <SugerenciaInterior dic={dic} valores={valores} onAceptar={set(c.clave)} bloqueado={bloqueado} />}
            {err ? <small className="text-destructive-foreground text-xs">{err}</small> : c.ayuda && <small className="text-muted-foreground text-xs leading-snug">{c.ayuda}</small>}
          </label>
        )
      })}
    </div>
  )
}

/**
 * El formulario con lo esencial a la vista y lo demás plegado en «Todos los datos»
 * (se abre solo si ahí hay algo que corregir). Lo esencial: lo requerido y `ademas`.
 */
export function FormularioPlegado({ campos: todos, ademas = [], fuera = [], valores, onCambio, errores = {}, resaltar = [] }) {
  // `fuera`: los datos que ya se editan en otra parte (sobre el dibujo del equipo); puede depender de los valores.
  const yaFuera = typeof fuera === 'function' ? fuera(valores) : fuera
  const campos = todos.filter((c) => !yaFuera.includes(c.clave))
  const esenciales = campos.filter((c) => aLaVista(c, valores) || ademas.includes(c.clave))
  const resto = campos.filter((c) => !esenciales.includes(c))
  const conError = resto.some((c) => errores[c.clave])
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      {esenciales.length > 0 && <Formulario campos={esenciales} valores={valores} onCambio={onCambio} errores={errores} resaltar={resaltar} />}
      {resto.length > 0 && (
        <details open={conError || undefined} className="group rounded-xl border">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 font-medium text-sm [&::-webkit-details-marker]:hidden">
            Datos adicionales<span className="font-normal text-muted-foreground text-xs">{resto.length} que el cálculo no usa{conError ? ', uno por corregir' : ''} <span className="inline-block transition-transform group-open:rotate-180">⌄</span></span>
          </summary>
          <div className="border-t p-3"><Formulario campos={resto} valores={valores} onCambio={onCambio} errores={errores} resaltar={resaltar} /></div>
        </details>
      )}
    </div>
  )
}

function TablaCampo({ c, filas = [], onCambio }) {
  const vacia = Object.fromEntries(c.columnas.map((k) => [k.clave, '']))
  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="grid grid-cols-[repeat(3,minmax(0,1fr))_2rem] gap-px bg-muted/60 px-2 py-1.5 font-medium text-[11px] text-muted-foreground">
        {c.columnas.map((k) => <span key={k.clave}>{k.label}</span>)}<span />
      </div>
      {filas.map((f, i) => (
        <div key={i} className="grid grid-cols-[repeat(3,minmax(0,1fr))_2rem] items-center gap-1.5 border-t px-2 py-1.5">
          {c.columnas.map((k) => (
            <Input key={k.clave} size="sm" inputMode="decimal" value={aTexto(f[k.clave])} className="tabular-nums"
              onChange={(e) => onCambio(filas.map((x, j) => (j === i ? { ...x, [k.clave]: e.target.value } : x)))} />
          ))}
          <Button size="icon-xs" variant="ghost" aria-label="Quitar renglón" onClick={() => onCambio(filas.filter((_, j) => j !== i))}><XIcon /></Button>
        </div>
      ))}
      <button type="button" onClick={() => onCambio([...filas, vacia])} className="flex h-8 w-full items-center justify-center gap-1 border-t text-muted-foreground text-xs hover:bg-accent hover:text-foreground"><PlusIcon className="size-3.5" />Agregar renglón</button>
    </div>
  )
}
