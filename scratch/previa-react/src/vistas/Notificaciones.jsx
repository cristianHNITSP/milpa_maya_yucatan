import { useState } from 'react'
import { motion } from 'motion/react'
import { cn } from '@/lib/utils'
import { BellQuiet } from '@/components/devl/bell-quiet'
import { NOTIFICACIONES } from '@/simdes/datos'
import { ent } from '@/simdes/Tarjeta'

const TONO = { warning: 'bg-warning', success: 'bg-success', info: 'bg-info' }

/** Todas las notificaciones, con paginado por cursor ("Cargar más"). */
export default function Notificaciones() {
  const [cuantas, setCuantas] = useState(6)
  const [archivadas, setArchivadas] = useState(false)
  const lista = archivadas ? [] : NOTIFICACIONES.slice(0, cuantas)
  if (archivadas) return (
    <div className="mx-auto grid max-w-3xl gap-3 p-3 @xl:p-6">
      <BellQuiet hue="emerald" className="mx-auto" title="Estás al día" description="Cuando pase algo en tus parcelas, sonará aquí." />
      <button type="button" onClick={() => setArchivadas(false)} className="mx-auto h-9 rounded-full px-4 text-muted-foreground text-sm hover:bg-accent">Deshacer</button>
    </div>
  )
  return (
    <div className="mx-auto grid max-w-3xl gap-3 p-3 @xl:p-6">
      <div className="flex justify-end"><button type="button" onClick={() => setArchivadas(true)} className="h-9 rounded-full px-3 text-muted-foreground text-sm hover:bg-accent">Archivar todas</button></div>
      <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
        {lista.map((n, k) => (
          <motion.li key={n.id} {...ent(k % 6)} className="flex gap-3 p-4">
            <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.leida ? 'bg-input' : TONO[n.tone])} />
            <div className="min-w-0 flex-1">
              <b className={cn('block text-sm', n.leida ? 'font-normal' : 'font-semibold')}>{n.title}</b>
              <p className="text-muted-foreground text-sm">{n.body}</p>
            </div>
            <small className="shrink-0 text-muted-foreground text-xs">{n.time}</small>
          </motion.li>
        ))}
      </ul>
      {cuantas < NOTIFICACIONES.length
        ? <button type="button" onClick={() => setCuantas((c) => c + 6)} className="h-10 rounded-xl border bg-card text-sm hover:bg-accent">Cargar más</button>
        : <p className="text-center text-muted-foreground text-xs">No hay más notificaciones.</p>}
    </div>
  )
}
