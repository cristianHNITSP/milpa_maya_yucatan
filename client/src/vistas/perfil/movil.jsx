import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, useDragControls, useReducedMotion } from 'motion/react'
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, PencilIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { ent } from '@/simdes/Tarjeta'
import { useArrastreDeLado, usaArrastreLateral } from '@/simdes/SeccionesDeslizables'
import { cn } from '@/lib/utils'

/**
 * Mi perfil en el teléfono: cada grupo se LEE como una lista (etiqueta y valor) y se edita en
 * una pantalla aparte que entra empujando desde la derecha, como los ajustes de iOS. Pedido:
 * los formularios abiertos saturaban la pantalla chica y el teclado tapaba la mitad.
 */

/**
 * Un renglón de la sección: la etiqueta arriba y el valor abajo (apilados: con letra al 140 %
 * lado a lado no cabían). Si se puede editar, todo el renglón es un botón que abre la edición.
 */
export function Fila({ etiqueta, valor, vacio = 'Sin dato', nota, onEditar }) {
  const contenido = (
    <>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-muted-foreground text-xs">{etiqueta}</span>
        <span className={cn('text-sm', !valor && 'text-muted-foreground')}>{valor || vacio}</span>
        {nota && <small className="text-muted-foreground text-xs">{nota}</small>}
      </span>
      {onEditar && <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
    </>
  )
  const clase = 'flex w-full items-center gap-3 px-4 py-3 text-left'
  return onEditar
    ? <li><button type="button" onClick={onEditar} className={cn(clase, 'outline-none transition-colors active:bg-accent focus-visible:bg-accent')}>{contenido}</button></li>
    : <li className={clase}>{contenido}</li>
}

/**
 * Una sección de solo lectura: el título, para qué es, el lápiz y la lista de renglones (con el
 * mismo cuadro que el menú de la cuenta). El lápiz va en su propia columna y no baja de renglón:
 * con la cabecera de Tarjeta, a letra grande, caía debajo del texto y se veía suelto.
 */
export function Seccion({ i = 0, titulo, nota, onEditar, etiquetaEditar, children }) {
  return (
    <motion.section {...ent(i)} className="min-w-0 overflow-hidden rounded-2xl border bg-card">
      <header className="flex items-start gap-3 p-4">
        <div className="min-w-0 flex-1"><h2 className="font-medium text-[15px] leading-snug">{titulo}</h2>{nota && <p className="mt-0.5 text-pretty text-muted-foreground text-xs">{nota}</p>}</div>
        {onEditar && <Button type="button" variant="ghost" size="xs" aria-label={etiquetaEditar} onClick={onEditar} className="-me-1.5 -mt-0.5"><PencilIcon />Editar</Button>}
      </header>
      <ul className="divide-y border-t">{children}</ul>
    </motion.section>
  )
}

const RESORTE = { type: 'spring', stiffness: 380, damping: 38 }
const LISTO_MS = 650

/**
 * La pantalla de edición. Va por portal a la capa de hojas del teléfono (#capa-hoja, bajo la
 * cabecera y encima del Dock) y entra desde la derecha. Se regresa con «Atrás», arrastrando desde
 * la orilla izquierda o con el «atrás» del navegador (quien la abre mete una entrada al historial).
 * «Guardar» va ARRIBA: abajo lo taparía el teclado.
 *
 *   onGuardar(): promesa con true si se guardó (los errores los pinta el formulario)
 *   Montarla dentro de <AnimatePresence> para que salga deslizándose.
 */
export function SubPantalla({ titulo, nota, onCerrar, onGuardar, etiquetaGuardar = 'Guardar', children }) {
  const reducir = useReducedMotion()
  const arrastre = useDragControls()
  // Regresar también se logra deslizando a la derecha desde el cuerpo (no solo desde la orilla de 16 px,
  // que con el pulgar casi nunca se atina): el eje lo decide gestoLateral.js y el scroll vertical queda intacto.
  const cuerpo = useArrastreDeLado(arrastre, (e) => !reducir && !usaArrastreLateral(e.target, e.currentTarget), 1)
  const formId = useId()
  const [estado, setEstado] = useState('quieto')
  const reloj = useRef(null)
  // Si la pantalla se va antes de tiempo (el Dock llevó a otra vista), el regreso pendiente no
  // debe ejecutarse: haría «atrás» en el historial desde la vista nueva.
  useEffect(() => () => clearTimeout(reloj.current), [])

  const guardar = async (e) => {
    e.preventDefault()
    if (estado !== 'quieto') return
    setEstado('guardando')
    const ok = await onGuardar()
    if (!ok) { setEstado('quieto'); return }
    // Un instante de «Listo» para que se vea que sí se guardó, y de vuelta a la sección.
    setEstado('listo')
    reloj.current = setTimeout(onCerrar, LISTO_MS)
  }

  const capa = document.getElementById('capa-hoja')
  const pantalla = (
    <motion.div role="dialog" aria-modal="true" aria-label={titulo}
      initial={reducir ? { opacity: 0 } : { x: '100%' }} animate={reducir ? { opacity: 1 } : { x: 0 }} exit={reducir ? { opacity: 0 } : { x: '100%' }} transition={RESORTE}
      drag={reducir ? false : 'x'} dragListener={false} dragControls={arrastre} dragConstraints={{ left: 0, right: 0 }} dragElastic={{ left: 0, right: 1 }}
      onDragEnd={(e, i) => { if (e.type !== 'pointercancel' && (i.offset.x > 90 || i.velocity.x > 500)) onCerrar() }}
      className={cn('pointer-events-auto inset-0 z-30 flex flex-col bg-background shadow-[-12px_0_32px_-16px_rgb(0_0_0/0.35)]', capa ? 'absolute' : 'fixed')}>
      <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCerrar} className="-ms-1 ps-1"><ChevronLeftIcon />Atrás</Button>
        <Button type="submit" form={formId} size="sm" loading={estado === 'guardando'} className="ms-auto min-w-20">
          {estado === 'listo' ? <><CheckIcon />Listo</> : etiquetaGuardar}
        </Button>
      </div>
      <div className="relative min-h-0 flex-1">
        {/* El scroll va en un hijo sin transformación (la lleva el padre): en WebKit un desplazable
            transformado movía su barra sin repintar el contenido. */}
        <div ref={cuerpo.ref} onPointerDown={cuerpo.onPointerDown} className="absolute inset-0 overflow-y-auto overflow-x-hidden overscroll-contain px-4 pt-5 pb-[calc(var(--alto-dock,92px)+24px)]">
          <h2 className="font-semibold text-2xl tracking-tight">{titulo}</h2>
          {nota && <p className="mt-1 text-pretty text-muted-foreground text-sm">{nota}</p>}
          <form id={formId} onSubmit={guardar} className="mt-5 grid gap-4">{children}</form>
        </div>
        {/* La orilla para regresar arrastrando, como en iOS: solo desde aquí (bajo la barra, para no
            comerse el «Atrás»), y angosta, para que los campos no se lleven la pantalla al tocarlos. */}
        {!reducir && <span aria-hidden onPointerDown={(e) => arrastre.start(e)} className="absolute inset-y-0 left-0 w-4 touch-none" />}
      </div>
    </motion.div>
  )
  return capa ? createPortal(pantalla, capa) : pantalla
}
