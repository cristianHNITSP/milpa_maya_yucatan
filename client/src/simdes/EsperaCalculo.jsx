import { useEffect, useState } from 'react'
import { StatusPill } from '@/components/devl/status-pill'
import { segundos } from '@/components/devl/deploy-pipeline'
import { apiFetch } from '@/lib/apiCliente'
import { cn } from '@/lib/utils'

/**
 * Mientras se calcula el riego (Status Pill de devl): por lo que va pasando, un reloj y, si hay
 * varios cálculos a la vez, que se diga (GET /api/calculos/ocupacion, cada 2 s). Las etapas son las
 * del motor en su orden; el servidor no las va publicando, así que la píldora las recorre en ciclo.
 */
const ETAPAS = ['Leyendo el clima de tu municipio', 'Calculando el agua que piden tus cultivos', 'Eligiendo la bomba y los paneles', 'Sumando tubería y costos']

export function EsperaCalculo({ activo, className }) {
  const [desde] = useState(() => Date.now())
  const [ahora, setAhora] = useState(desde)
  const [otros, setOtros] = useState(null)
  useEffect(() => {
    if (!activo) return undefined
    let vivo = true
    const reloj = setInterval(() => setAhora(Date.now()), 1000)
    const preguntar = () => apiFetch('/api/calculos/ocupacion').then((r) => vivo && setOtros(r?.calculando == null ? null : Math.max(0, r.calculando - 1))).catch(() => {})
    const t = setTimeout(preguntar, 600) // lo que tarda menos de eso ni pregunta
    const cada = setInterval(preguntar, 2000)
    return () => { vivo = false; clearInterval(reloj); clearTimeout(t); clearInterval(cada) }
  }, [activo])
  if (!activo) return null
  const ms = ahora - desde
  return (
    <div role="status" aria-live="polite" className={cn('grid gap-1.5', className)}>
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill size="sm" loop phases={ETAPAS} interval={1800} doneLabel="Listo" />
        <span className="num text-muted-foreground text-xs">{segundos(ms)}</span>
      </div>
      {otros > 0 ? (
        <p className="text-pretty text-muted-foreground text-xs">Hay {otros === 1 ? 'otro cálculo' : `${otros} cálculos más`} al mismo tiempo que el tuyo: puede tardar un poco más. No cierres esta pantalla.</p>
      ) : ms > 8000 ? (
        <p className="text-pretty text-muted-foreground text-xs">Las parcelas con varias zonas tardan más: cada zona se calcula por separado.</p>
      ) : null}
    </div>
  )
}
