import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Popover } from '@base-ui/react/popover'
import { ShieldAlertIcon, ShieldCheckIcon, ShieldIcon, ShieldXIcon } from 'lucide-react'
import { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from '@/components/coss/alert-dialog'
import { Badge } from '@/components/coss/badge'
import { Button } from '@/components/coss/button'
import { Kbd } from '@/components/coss/kbd'
import { cn } from '@/lib/utils'

/**
 * Confirmar antes de cualquier acción, vestido como el go-no-go de devl: cuánto
 * riesgo tiene, QUÉ cambia exactamente (antes → después, como un diff) y S / N.
 *
 *   if (await confirmar({ titulo, descripcion, confirmar: 'Guardar', riesgo: 'medio',
 *        cambios: [{ etiqueta: 'Rol', antes: 'Sin rol', despues: 'Agricultor' }] })) …
 *
 * En escritorio sale como POPOVER pegado al botón que lo pidió (se toma solo: el
 * último elemento tocado, o `ancla` si se pasa); en el teléfono, como hoja modal
 * desde abajo.
 *
 * `riesgo`: 'bajo' | 'medio' | 'alto' (con `peligro: true` es 'alto' y el botón va en rojo) | 'maximo'.
 * 'maximo' es para lo que se pierde PARA SIEMPRE (borrar sin papelera, vaciarla, salir del modo invitado):
 * siempre hoja centrada, el aviso de que no hay vuelta atrás y se confirma MANTENIENDO presionado (pedido:
 * «dile que es una acción de máximo riesgo… globalmente»). Sin el atajo S: no se borra nada de un teclazo.
 * `cambios`: sin `antes` es algo nuevo (+); sin `despues`, algo que se va (−).
 * Devuelve `true` (sí), `false` (no o cerró) o el `valor` de `extra`, un tercer
 * botón opcional (`{ etiqueta, valor }`). <ConfirmarRaiz /> va una vez en la raíz.
 */
let abrir = null

// El último botón tocado: es donde se ancla el popover.
let toque = { el: null, t: 0 }
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest?.('button, a, [role="switch"], [role="button"], [role="menuitem"], label') ?? e.target
    // Dentro de un menú, el botón que lo abrió (al presionar, el menú todavía está abierto).
    const menu = el.closest?.('[role="menu"]') ? document.querySelector('[aria-haspopup="menu"][aria-expanded="true"]') : null
    toque = { el, menu, t: performance.now() }
  }, true)
}
const anclaPorOmision = () => {
  const reciente = performance.now() - toque.t < 2000
  if (reciente && toque.menu?.isConnected) return toque.menu
  let el = reciente && toque.el?.isConnected ? toque.el : document.activeElement
  if (!el || el === document.body) return null
  // Un renglón de menú desaparece al cerrarse el menú (el popover caía en la esquina):
  // se ancla al botón que abrió ese menú; si no hay, va el diálogo centrado.
  if (el.closest?.('[role="menu"], [role="menuitem"]')) el = toque.menu ?? document.querySelector('[aria-haspopup="menu"][aria-expanded="true"]')
  return el
}
/** ¿Sigue en la página y se ve? (si no, el popover no tiene a qué pegarse) */
const visible = (el) => { if (!el?.isConnected) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 }

const RIESGOS = {
  bajo: { label: 'Riesgo bajo', variant: 'success', Icon: ShieldCheckIcon },
  medio: { label: 'Riesgo medio', variant: 'warning', Icon: ShieldIcon },
  alto: { label: 'Riesgo alto', variant: 'error', Icon: ShieldAlertIcon },
  maximo: { label: 'Riesgo máximo: es permanente', variant: 'error', Icon: ShieldXIcon },
}
const MANTENER_MS = 1200

/** El botón de lo permanente: se llena mientras se mantiene presionado (dedo, ratón, Enter o espacio) y
 *  confirma al llenarse. Soltar antes lo vacía sin hacer nada. */
function BotonMantener({ children, onConfirmar, className }) {
  const [lleno, setLleno] = useState(false)
  const reloj = useRef(null)
  const empezar = () => { if (reloj.current) return; setLleno(true); reloj.current = setTimeout(() => { reloj.current = null; navigator.vibrate?.(30); onConfirmar() }, MANTENER_MS) }
  const soltar = () => { clearTimeout(reloj.current); reloj.current = null; setLleno(false) }
  useEffect(() => soltar, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Button variant="destructive" className={cn('relative overflow-hidden', className)} aria-describedby="confirmar-mantener"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); empezar() }} onPointerUp={soltar} onPointerCancel={soltar} onLostPointerCapture={soltar}
      onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); empezar() } }}
      onKeyUp={(e) => { if (e.key === 'Enter' || e.key === ' ') soltar() }} onContextMenu={(e) => e.preventDefault()}>
      <span aria-hidden className="absolute inset-0 origin-left bg-black/25 ease-linear" style={{ scale: lleno ? '1 1' : '0 1', transitionProperty: 'scale', transitionDuration: lleno ? `${MANTENER_MS}ms` : '150ms' }} />
      <span className="relative">{lleno ? 'Sigue presionando…' : children}</span>
    </Button>
  )
}
const vacio = (v) => v == null || v === ''

const ESCRITORIO = '(min-width: 640px)'
const suscribirMedio = (fn) => { const m = matchMedia(ESCRITORIO); m.addEventListener('change', fn); return () => m.removeEventListener('change', fn) }
const useEscritorio = () => useSyncExternalStore(suscribirMedio, () => matchMedia(ESCRITORIO).matches, () => true)

export function confirmar(opciones) {
  return new Promise((resolver) => (abrir
    ? abrir({ ...opciones, ancla: opciones.ancla ?? anclaPorOmision(), resolver })
    : resolver(window.confirm(opciones.descripcion ?? opciones.titulo))))
}

/** Lo que cambia, como un diff: − lo de antes, + lo de después. */
function Cambios({ cambios }) {
  if (!cambios?.length) return null
  return (
    <div className="overflow-hidden rounded-lg border text-left font-mono text-xs">
      {cambios.map((c, k) => (
        <div key={k} className="border-b py-1 last:border-b-0">
          {!vacio(c.antes) && <p className="whitespace-pre-wrap break-words bg-destructive/10 px-3 py-px text-destructive-foreground"><span className="mr-2 select-none opacity-60">−</span><span className="opacity-70">{c.etiqueta}:</span> {String(c.antes)}</p>}
          {!vacio(c.despues) && <p className="whitespace-pre-wrap break-words bg-success/10 px-3 py-px text-success-foreground"><span className="mr-2 select-none opacity-60">+</span><span className="opacity-70">{c.etiqueta}:</span> {String(c.despues)}</p>}
        </div>
      ))}
    </div>
  )
}

export function ConfirmarRaiz() {
  const [pedido, setPedido] = useState(null)
  const [abierto, setAbierto] = useState(false)
  const si = useRef(null)
  const escritorio = useEscritorio()
  useEffect(() => { abrir = (p) => { setPedido(p); setAbierto(true) }; return () => { abrir = null } }, [])
  // Se responde al momento; el pedido se suelta cuando terminó de cerrarse (así hay animación de salida).
  const responder = (valor) => { if (!abierto) return; pedido?.resolver(valor); setAbierto(false) }
  const alCerrar = (o) => { if (!o) setPedido(null) }

  const riesgo = RIESGOS[pedido?.riesgo ?? (pedido?.peligro ? 'alto' : null)]
  const maximo = pedido?.riesgo === 'maximo'
  const alto = pedido?.peligro || pedido?.riesgo === 'alto' || maximo
  const teclas = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea')) return
    if (maximo) { if (e.key.toLowerCase() === 'n') { e.preventDefault(); responder(false) } return }
    const k = e.key.toLowerCase()
    if (k === 's' || k === 'y') { e.preventDefault(); responder(true) } else if (k === 'n') { e.preventDefault(); responder(false) }
  }
  const insignia = riesgo && <Badge className="w-fit max-sm:mx-auto" size="sm" variant={riesgo.variant}><riesgo.Icon />{riesgo.label}</Badge>
  const botonSi = (clase) => (maximo ? <BotonMantener className={cn('sm:order-first sm:basis-full', clase)} onConfirmar={() => responder(true)}>Mantén presionado: {pedido?.confirmar ?? 'Borrar para siempre'}</BotonMantener> : (
    <Button ref={si} className={clase} variant={alto ? 'destructive' : 'default'} onClick={() => responder(true)}>
      {pedido?.confirmar ?? 'Aceptar'}<Kbd className="bg-current/20 text-current opacity-70 max-sm:hidden">S</Kbd>
    </Button>
  ))
  // Lo permanente lo dice con todas sus letras, además de la descripción de cada caso.
  const permanente = maximo && (
    <p id="confirmar-mantener" className="rounded-xl bg-destructive/10 px-3 py-2 text-left font-medium text-destructive-foreground text-sm">
      Se perderá para siempre. No hay papelera ni forma de recuperarlo: no hay vuelta atrás.
    </p>
  )

  // Escritorio: popover pegado al botón que lo pidió.
  // Lo permanente no va en un popover pequeño: siempre la hoja centrada, que pide atención.
  if (escritorio && !maximo && visible(pedido?.ancla)) {
    return (
      <Popover.Root open={abierto} onOpenChange={(o) => { if (!o) responder(false) }} onOpenChangeComplete={alCerrar} modal="trap-focus">
        <Popover.Portal>
          <Popover.Positioner anchor={pedido.ancla} side="top" align="center" sideOffset={10} collisionPadding={12} className="z-[80]">
            <Popover.Popup data-confirmar="" initialFocus={si} onKeyDown={teclas}
              className="grid w-[min(360px,calc(100vw-24px))] origin-(--transform-origin) gap-3 rounded-2xl border bg-popover p-4 text-popover-foreground shadow-lg/10 outline-none transition-[scale,opacity] duration-150 ease-out data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
              <Popover.Arrow className="data-[side=bottom]:-top-2 data-[side=top]:-bottom-2 data-[side=top]:rotate-180">
                <svg width="16" height="8" viewBox="0 0 16 8" aria-hidden><path d="M0 8 8 0l8 8" className="fill-popover stroke-border" /></svg>
              </Popover.Arrow>
              <div className="grid gap-1.5">
                <Popover.Title className="font-medium text-[15px] leading-snug">{pedido.titulo}</Popover.Title>
                {insignia}
                {pedido.descripcion && <Popover.Description className="text-muted-foreground text-sm">{pedido.descripcion}</Popover.Description>}
              </div>
              <Cambios cambios={pedido.cambios} />
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => responder(false)}>{pedido.cancelar ?? 'Cancelar'}<Kbd className="opacity-60">N</Kbd></Button>
                {pedido.extra && <Button variant="outline" size="sm" onClick={() => responder(pedido.extra.valor)}>{pedido.extra.etiqueta}</Button>}
                {botonSi('h-8')}
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    )
  }

  // Teléfono (o sin botón al cual pegarse): hoja modal desde abajo.
  return (
    <AlertDialog open={abierto} onOpenChange={(o) => { if (!o) responder(false) }} onOpenChangeComplete={alCerrar}>
      <AlertDialogPopup data-confirmar="" className="max-w-md max-sm:rounded-t-3xl max-sm:pb-[env(safe-area-inset-bottom)]" onKeyDown={teclas}>
        <span aria-hidden className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-foreground/20 sm:hidden" />
        <AlertDialogHeader>
          <AlertDialogTitle>{pedido?.titulo}</AlertDialogTitle>
          {insignia}
          {pedido?.descripcion && <AlertDialogDescription>{pedido.descripcion}</AlertDialogDescription>}
          {permanente}
          <Cambios cambios={pedido?.cambios} />
        </AlertDialogHeader>
        {/* Con tres botones la fila no cabía y se salía por la izquierda (reportado): que baje de renglón. En
            lo permanente, el botón de mantener va solo y a todo lo ancho, arriba de los demás. */}
        <AlertDialogFooter className="max-sm:gap-2 max-sm:[&>*]:h-11 max-sm:[&>*]:w-full sm:flex-wrap">
          <AlertDialogClose render={<Button variant="ghost" />}>{pedido?.cancelar ?? 'Cancelar'}<Kbd className="opacity-60 max-sm:hidden">N</Kbd></AlertDialogClose>
          {pedido?.extra && <Button variant="outline" onClick={() => responder(pedido.extra.valor)}>{pedido.extra.etiqueta}</Button>}
          {botonSi()}
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}
