import { useEffect, useId, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, animate, motion, useDragControls, useMotionValue, useTransform } from 'motion/react'
import { ExternalLinkIcon, PlusIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { Input } from '@/components/coss/input'
import { Textarea } from '@/components/coss/textarea'
import { LiquidSwitch } from '@/components/devl/liquid-switch'
import { cn } from '@/lib/utils'

/**
 * La hoja que se abre al lado (en el teléfono, desde abajo) para ver, crear o editar
 * una fila del catálogo, un cultivo, un método de riego o un parámetro del cálculo.
 * Va por portal al body: así no la recorta ningún contenedor con overflow.
 */
export function Hoja({ abierta, onCerrar, titulo, nota, encabezado, pie, children }) {
  return createPortal(
    <AnimatePresence>{abierta && <HojaAbierta onCerrar={onCerrar} titulo={titulo} nota={nota} encabezado={encabezado} pie={pie}>{children}</HojaAbierta>}</AnimatePresence>,
    document.body,
  )
}

/**
 * Se cierra como llegó: arrastrándola a la derecha (o hacia abajo, en el teléfono). El gesto nace
 * en la cabecera o en la orilla izquierda (como el gesto de iOS), no en el contenido: ahí viven
 * deslizadores, tablas y desplazamientos que no deben pelear con él. Soltada antes del umbral,
 * vuelve a su lugar con un resorte; el fondo se aclara conforme se aleja.
 */
function HojaAbierta({ onCerrar, titulo, nota, encabezado, pie, children }) {
  const caja = useRef(null)
  const arrastre = useDragControls()
  const x = useMotionValue(0), y = useMotionValue(0)
  const fondo = useTransform([x, y], ([a, b]) => 1 - Math.min(1, Math.max(a / (caja.current?.offsetWidth || 400), b / (caja.current?.offsetHeight || 700)) * 1.4))
  const empezar = (e) => arrastre.start(e)
  const soltar = (_, i) => {
    const w = caja.current?.offsetWidth || 400, h = caja.current?.offsetHeight || 700
    if (i.offset.x > w * 0.28 || i.velocity.x > 600 || i.offset.y > h * 0.22 || i.velocity.y > 700) onCerrar()
    else { animate(x, 0, { type: 'spring', stiffness: 420, damping: 36 }); animate(y, 0, { type: 'spring', stiffness: 420, damping: 36 }) }
  }
  // Solo existe abierta: Escape la cierra (salvo que haya una confirmación encima).
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !document.querySelector('[data-confirmar]')) onCerrar() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [onCerrar])
  return (
        <div className="fixed inset-0 z-[70]">
          <motion.div className="absolute inset-0" style={{ opacity: fondo }}>
            <motion.button type="button" aria-label="Cerrar" onClick={onCerrar} className="absolute inset-0 bg-foreground/20"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          </motion.div>
          <motion.aside ref={caja} role="dialog" aria-modal="true" aria-label={titulo}
            // En píxeles, no en '100%': con porcentaje el valor quedaba en '0%' y el arrastre no podía sumarle píxeles.
            initial={{ x: innerWidth }} animate={{ x: 0 }} exit={{ x: innerWidth }} transition={{ type: 'spring', stiffness: 380, damping: 38 }}
            drag dragControls={arrastre} dragListener={false} dragDirectionLock dragConstraints={{ left: 0, top: 0 }}
            dragElastic={{ left: 0, top: 0, right: 1, bottom: 1 }} dragMomentum={false} onDragEnd={soltar} style={{ x, y }}
            className="absolute inset-y-0 right-0 flex w-full flex-col bg-card shadow-2xl/10 sm:w-[min(600px,100vw)] sm:rounded-l-3xl sm:border-l">
            {/* La orilla para arrastrarla, y la manija que lo dice */}
            <span aria-hidden onPointerDown={empezar} className="absolute inset-y-0 left-0 z-10 w-4 touch-none" />
            <header onPointerDown={empezar} className="relative flex touch-none items-start gap-3 border-b px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-4">
              <span aria-hidden className="absolute top-1.5 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-foreground/15 sm:hidden" />
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold text-lg leading-tight tracking-tight">{titulo}</h2>
                {nota && <p className="mt-0.5 text-muted-foreground text-sm">{nota}</p>}
                {encabezado}
              </div>
              <Button size="icon-sm" variant="ghost" aria-label="Cerrar" onClick={onCerrar} onPointerDown={(e) => e.stopPropagation()}><XIcon /></Button>
            </header>
            <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start overflow-y-auto overflow-x-hidden px-5 py-4">{children}</div>
            {pie && <footer className="flex flex-wrap items-center justify-end gap-2 border-t px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{pie}</footer>}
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
    if (c.requerido && c.tipo !== 'toggle' && vacio(v)) e[c.clave] = 'Hace falta'
    else if (c.tipo === 'numero' && !vacio(v) && Number.isNaN(Number(String(v).replace(',', '.')))) e[c.clave] = 'Tiene que ser un número'
  }
  return e
}

const control = 'h-9 w-full rounded-lg border border-input bg-background px-3 text-sm shadow-xs/5 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/24 aria-invalid:border-destructive/40'

/** El formulario, armado desde las definiciones de campos (lib/catalogoCampos.js). */
export function Formulario({ campos, valores, onCambio, errores = {}, soloLectura = [], resaltar = [] }) {
  const set = (k) => (v) => onCambio({ ...valores, [k]: v })
  const uid = useId()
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
              <span className="min-w-0">{c.label}{c.requerido && <span className="text-destructive-foreground" aria-hidden>*</span>}</span>
              {nuevo && <span className="shrink-0 whitespace-nowrap rounded-full bg-primary/10 px-1.5 py-0.5 font-normal text-[11px] text-primary leading-none">de la tienda</span>}
            </span>
            {c.tipo === 'derivado' ? (
              <span className="flex h-9 items-center rounded-lg border border-dashed px-3 font-mono text-muted-foreground text-xs">{valores[c.clave] || slug(valores[c.derivarDe]) || 'se genera del nombre'}</span>
            ) : c.tipo === 'textarea' ? (
              <Textarea id={id} value={valores[c.clave]} onChange={(e) => set(c.clave)(e.target.value)} rows={3} aria-invalid={Boolean(err) || undefined} disabled={bloqueado} />
            ) : c.tipo === 'select' ? (
              <select id={id} value={valores[c.clave]} onChange={(e) => set(c.clave)(e.target.value)} aria-invalid={Boolean(err) || undefined} disabled={bloqueado} className={control}>
                <option value="">{c.placeholder ?? 'Elige una opción'}</option>
                {c.opciones.map((o) => <option key={o.valor} value={o.valor}>{o.label}</option>)}
              </select>
            ) : c.tipo === 'tabla' ? (
              <TablaCampo c={c} filas={valores[c.clave]} onCambio={set(c.clave)} />
            ) : (
              <Input id={id} value={valores[c.clave]} onChange={(e) => set(c.clave)(e.target.value)} inputMode={c.tipo === 'numero' ? 'decimal' : undefined} type={c.tipo === 'fecha' ? 'date' : undefined}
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
  // `fuera`: los datos que ya se editan en otra parte (sobre el dibujo del equipo).
  const campos = todos.filter((c) => !fuera.includes(c.clave))
  const esenciales = campos.filter((c) => c.requerido || ademas.includes(c.clave))
  const resto = campos.filter((c) => !esenciales.includes(c))
  const conError = resto.some((c) => errores[c.clave])
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      {esenciales.length > 0 && <Formulario campos={esenciales} valores={valores} onCambio={onCambio} errores={errores} resaltar={resaltar} />}
      {resto.length > 0 && (
        <details open={conError || undefined} className="group rounded-xl border">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 font-medium text-sm [&::-webkit-details-marker]:hidden">
            Todos los datos<span className="font-normal text-muted-foreground text-xs">{resto.length} más{conError ? ', uno por corregir' : ''} <span className="inline-block transition-transform group-open:rotate-180">⌄</span></span>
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
