import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { RefreshCwIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { DripLoader } from '@/components/devl/drip-loaders'
import { Hojita } from '@/simdes/Hojita'
import { alEntrarEnMantenimiento, apiFetch, marcarMantenimiento } from '@/lib/apiCliente'
import { suscribir } from '@/lib/hub'

const DEFECTO = 'Estamos actualizando SIMDES. En unos minutos vuelve sola; lo que ya guardaste no se pierde.'
const ESTADO = '/api/estado/mantenimiento' // público, sin base de datos: contesta 200 siempre

/**
 * Mantenimiento, como en la app anterior (PantallaMantenimiento + AvisoMantenimientoProximo):
 *  1. AVISO PREVIO: el servidor publica `MANTENIMIENTO_PROXIMO {segundos, mensaje?}` por el hub
 *     (scripts/deploy.sh antes de cambiar de versión; la climatología mensual en tasks.py). Sale
 *     una cuenta atrás que pide guardar lo que se tenga a medias.
 *  2. BLOQUEO: al llegar a 0, al arrancar si ya está en curso, o si una ruta protegida contesta
 *     503 de mantenimiento. Pregunta cada 5 s y, cuando termina, RECARGA: tras un despliegue
 *     así se baja la versión nueva de la app, no se sigue con la vieja.
 */
export function Mantenimiento() {
  const [faltan, setFaltan] = useState(null)
  const [mensaje, setMensaje] = useState(null)
  const [revisando, setRevisando] = useState(false)
  const [proximo, setProximo] = useState(null) // el mensaje que trajo el aviso previo
  const revisarAMano = useRef(null)

  useEffect(() => { apiFetch(ESTADO).then((e) => { if (e?.mantenimiento) setMensaje(e.mensaje || DEFECTO) }).catch(() => {}) }, [])
  useEffect(() => alEntrarEnMantenimiento(({ mensaje: m }) => { setFaltan(null); setMensaje(m || DEFECTO) }), [])
  useEffect(() => suscribir('MANTENIMIENTO_PROXIMO', ({ segundos, mensaje: m }) => { setFaltan(Math.max(1, Number(segundos) || 60)); if (m) setProximo(m) }), [])

  useEffect(() => {
    if (faltan == null) return
    if (faltan <= 0) { setFaltan(null); setMensaje((m) => m ?? proximo ?? DEFECTO); return }
    const t = setTimeout(() => setFaltan((f) => (f == null ? f : f - 1)), 1000)
    return () => clearTimeout(t)
  }, [faltan, proximo])

  // Mientras dure: ¿ya terminó? El servidor caído (se está recreando) cuenta como «sigue».
  // Si contesta «no hay» sin haberlo visto activo, se espera 20 s: la cuenta atrás de aquí y la
  // del servidor no van al mismo segundo.
  useEffect(() => { marcarMantenimiento(Boolean(mensaje)) }, [mensaje])
  useEffect(() => {
    if (!mensaje) return
    const desde = Date.now()
    let visto = false
    const revisar = async (aMano) => {
      if (aMano) setRevisando(true)
      try {
        const e = await apiFetch(ESTADO)
        if (e?.mantenimiento) visto = true
        else if (visto || aMano || Date.now() - desde > 20000) location.reload()
      } catch { visto = true } finally { if (aMano) setRevisando(false) }
    }
    revisarAMano.current = () => revisar(true)
    const id = setInterval(() => revisar(false), 5000)
    return () => clearInterval(id)
  }, [mensaje])

  const mmss = faltan == null ? '' : `${Math.floor(faltan / 60)}:${String(faltan % 60).padStart(2, '0')}`
  return (
    <>
      <AnimatePresence>
        {faltan != null && !mensaje && (
          <motion.div key="proximo" role="status" aria-live="polite" initial={{ opacity: 0, y: -24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -24 }} transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            className="fixed inset-x-3 top-[max(12px,env(safe-area-inset-top))] z-(--z-aviso) mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-warning/50 bg-[color-mix(in_srgb,var(--warning)_14%,var(--background))] p-3 shadow-lg/10 backdrop-blur-xl">
            <Hojita animo="preocupado" tam={40} sombra={false} />
            <div className="min-w-0 flex-1 text-sm">
              <b className="font-semibold">SIMDES se actualiza en <span className="tabular-nums">{mmss}</span></b>
              <p className="text-muted-foreground">Guarda lo que estés haciendo. Vuelve sola en unos minutos.</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {mensaje && (
          <motion.div key="bloqueo" role="alertdialog" aria-modal="true" aria-labelledby="mant-titulo" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-(--z-bloqueo) grid place-items-center bg-background p-6 text-center">
            <div className="grid max-w-sm justify-items-center gap-4">
              <Hojita animo="pensativo" tam={96} />
              <h1 id="mant-titulo" className="font-semibold text-xl">Estamos en mantenimiento</h1>
              <p className="text-muted-foreground text-sm">{mensaje}</p>
              <span className="flex items-center gap-2 text-muted-foreground text-xs"><DripLoader variant="split" size={16} label="Revisando" siempre className="text-primary" />Reviso solo cada 5 segundos</span>
              <Button variant="outline" loading={revisando} onClick={() => revisarAMano.current?.()}><RefreshCwIcon /> Revisar ahora</Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
