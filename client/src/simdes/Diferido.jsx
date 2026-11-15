import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { SkeletonSweep, SkeletonSweepBlock } from '@/components/devl/skeleton-sweep'
import { cn } from '@/lib/utils'

/**
 * Carga progresiva de una pieza pesada (una gráfica): se monta cuando está
 * por entrar en pantalla (200 px antes) Y el navegador tiene un respiro
 * (requestIdleCallback). Mientras, su esqueleto de devl (skeleton-sweep) con
 * la MISMA altura, para que el mosaico no salte. `orden` escalona las que ya
 * están a la vista, una tras otra, en vez de montar todas en el mismo cuadro.
 */
export function Diferido({ alto = 280, orden = 0, className, children }) {
  const ref = useRef(null)
  const [listo, setListo] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let idle, t
    const montar = () => {
      const pedir = window.requestIdleCallback ?? ((f) => setTimeout(f, 1))
      t = setTimeout(() => { idle = pedir(() => setListo(true), { timeout: 600 }) }, orden * 90)
    }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); montar() } }, { rootMargin: '200px' })
    io.observe(el)
    return () => { io.disconnect(); clearTimeout(t); window.cancelIdleCallback?.(idle) }
  }, [orden])
  return (
    <div ref={ref} className={cn('min-w-0', className)}>
      {listo ? (
        <motion.div className="h-full" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>{children}</motion.div>
      ) : (
        <SkeletonSweep className="grid h-full content-start gap-3 rounded-2xl border bg-card p-5" style={{ minHeight: alto }} aria-busy="true" aria-label="Cargando">
          <SkeletonSweepBlock className="h-4 w-3/5" />
          <SkeletonSweepBlock className="h-3 w-2/5" />
          <SkeletonSweepBlock className="mt-3 w-full flex-1 rounded-xl" style={{ height: Math.max(60, alto - 110) }} />
        </SkeletonSweep>
      )}
    </div>
  )
}
