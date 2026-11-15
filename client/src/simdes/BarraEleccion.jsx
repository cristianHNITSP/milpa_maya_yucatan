import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { CheckIcon, ListChecksIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { avisoError } from '@/lib/avisos'
import { cn } from '@/lib/utils'

/** Elegir varias: el conjunto, alternar uno, todos y salir. */
export function useEleccion() {
  const [activa, setActiva] = useState(false)
  const [ids, setIds] = useState(() => new Set())
  const alternar = (id) => setIds((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const salir = () => { setActiva(false); setIds(new Set()) }
  return { activa, ids, alternar, salir, entrar: () => setActiva(true), poner: (lista) => setIds(new Set(lista)) }
}

/** El botón «Elegir / Listo» de la barra de herramientas. */
export function BotonElegir({ e }) {
  return (
    <Button size="sm" variant={e.activa ? 'default' : 'ghost'} aria-pressed={e.activa} onClick={() => (e.activa ? e.salir() : e.entrar())}>
      <ListChecksIcon />{e.activa ? 'Listo' : 'Elegir'}
    </Button>
  )
}

/** El circulito de la esquina de lo que se puede elegir. */
export function MarcaEleccion({ elegida, className }) {
  return (
    <span aria-hidden="true" className={cn('grid size-6 shrink-0 place-items-center rounded-full border-2 transition-colors', elegida ? 'border-primary bg-primary text-primary-foreground' : 'border-foreground/30 bg-background/90', className)}>
      {elegida && <CheckIcon className="size-3.5" strokeWidth={3} />}
    </span>
  )
}

/**
 * La barra de lo elegido: flota abajo, con el vidrio del Dock (lo que flota en la app).
 * `femenino`: «elegidas» (parcelas, propuestas) o «elegidos» (documentos).
 */
export function BarraEleccion({ e, todos, femenino = true, children }) {
  const n = e.ids.size, o = femenino ? 'a' : 'o'
  const completos = todos.length > 0 && n === todos.length
  return (
    <AnimatePresence>
      {e.activa && (
        <motion.div key="lote" role="toolbar" aria-label="Lo elegido" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          className="fixed inset-x-3 bottom-[calc(var(--alto-dock,0px)+16px)] z-40 mx-auto flex max-w-xl flex-wrap items-center gap-2 rounded-2xl border bg-background/90 p-2 shadow-lg/10 backdrop-blur-xl">
          <span className="px-2 font-medium text-sm tabular-nums">{n ? `${n} ${n === 1 ? `elegid${o}` : `elegid${o}s`}` : `Toca l${o}s que quieras`}</span>
          <button type="button" onClick={() => e.poner(completos ? [] : todos)} className="rounded-md px-2 py-1 font-medium text-primary text-sm hover:bg-primary/8">
            {completos ? `Ningun${o}` : `Elegir tod${o}s`}
          </button>
          <span className="ms-auto flex gap-1.5">
            {children}
            <Button size="icon-sm" variant="ghost" aria-label="Dejar de elegir" onClick={e.salir}><XIcon /></Button>
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/**
 * Lo que el servidor no pudo hacer en un lote (`fallidos: [{id, error, bloqueado_por}]`),
 * agrupado por motivo como en la app anterior (utils/accionMasiva.js): «3 no se pudieron: tienen
 * un cálculo guardado». Si todas las bloquea lo mismo, el aviso lleva a donde se arregla.
 */
export function avisarFallidos(fallidos, irA) {
  if (!fallidos?.length) return
  const motivos = new Map()
  for (const f of fallidos) {
    const m = f.bloqueado_por?.tipo === 'proyecto' ? 'tienen un cálculo guardado' : (f.error || 'no se pudo')
    motivos.set(m, (motivos.get(m) ?? 0) + 1)
  }
  const texto = fallidos.length === 1
    ? fallidos[0].error || 'No se pudo completar.'
    : [...motivos].map(([m, k]) => `${k} ${k === 1 ? 'no se pudo' : 'no se pudieron'}: ${m}`).join('. ')
  const rutas = new Set(fallidos.map((f) => f.bloqueado_por?.ruta).filter(Boolean))
  const accion = rutas.size === 1 && irA ? { accion: { label: 'Ver dónde está', onClick: () => irA([...rutas][0]) } } : undefined
  avisoError(texto, 'No se pudo completar.', accion)
}
