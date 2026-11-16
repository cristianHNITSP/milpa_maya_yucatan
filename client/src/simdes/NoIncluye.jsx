import { useEffect, useState } from 'react'
import { InfoIcon } from 'lucide-react'
import { apiFetch } from '@/lib/apiCliente'
import { cn } from '@/lib/utils'

/**
 * «Este presupuesto no incluye»: lo que el cálculo no cotiza porque no hay con qué (conexiones, mano
 * de obra, pozo, trámites, IVA, apoyos). A la vista y no en letra chica: un instalador suma esas
 * partidas, y sin decirlo el total se lee como el precio de la obra entera. La lista vive en la base
 * (`calculos.nota_presupuesto`, editable por el técnico) y es la MISMA que imprime el PDF.
 * Se pide una vez por sesión.
 */
let pedida = null
const notasDelServidor = () => {
  pedida ??= apiFetch('/api/calculos/no-incluye').then((r) => r?.notas ?? []).catch(() => { pedida = null; return [] })
  return pedida
}

export function NoIncluye({ className }) {
  const [notas, setNotas] = useState([])
  useEffect(() => {
    let vivo = true
    notasDelServidor().then((n) => vivo && setNotas(n))
    return () => { vivo = false }
  }, [])
  if (!notas.length) return null
  return (
    <section aria-labelledby="no-incluye-titulo" className={cn('rounded-2xl border border-warning/30 bg-warning/6 p-4 @xl:p-5', className)}>
      <h2 id="no-incluye-titulo" className="flex items-center gap-2 font-medium text-[15px]">
        <span className="grid size-7 place-items-center rounded-full bg-warning/16 text-warning-foreground"><InfoIcon className="size-4" aria-hidden="true" /></span>
        Este presupuesto no incluye
      </h2>
      <p className="mt-1 text-muted-foreground text-xs">Lo suma quien instala; el total de arriba es solo del equipo y los materiales.</p>
      <ul className="mt-3 grid gap-1.5 text-sm leading-relaxed @2xl:grid-cols-2">
        {notas.map((n) => (
          <li key={n} className="flex items-start gap-2"><span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-warning-foreground/60" />{n}</li>
        ))}
      </ul>
    </section>
  )
}
