import { useEffect, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ArrowRightIcon, LogInIcon } from 'lucide-react'
import { DropletButton } from '@/components/devl/droplet-button'
import { Hojita } from '@/simdes/Hojita'
import { Mata } from '@/simdes/Marca'

/**
 * La página que no existe (404), con Hojita en el estilo de los dibujos de
 * devl: busca la dirección mirando a un lado y al otro y, al no hallarla, se
 * sorprende. Con sesión vive dentro del panel; sin sesión (vienes del login)
 * sale sola, sin barra lateral, y te regresa a entrar.
 */
export default function NoExiste({ ir, conSesion = true }) {
  const reduce = useReducedMotion()
  const [paso, setPaso] = useState(0) // 0 mira a la izquierda, 1 a la derecha, 2 se rinde
  useEffect(() => {
    if (reduce) { setPaso(2); return }
    const t = setInterval(() => setPaso((p) => (p + 1) % 3), 1400)
    return () => clearInterval(t)
  }, [reduce])
  const mirar = paso === 0 ? { x: -9999, y: innerHeight / 2 } : paso === 1 ? { x: 9999, y: innerHeight / 2 } : null
  const tarjeta = (
    <div className="relative w-full max-w-[420px] overflow-hidden rounded-2xl border bg-card p-6 shadow-xs/5">
      <div aria-hidden="true" className="dot-grid pointer-events-none absolute inset-0 opacity-50 [mask-image:radial-gradient(closest-side,black,transparent)]" />
      <div className="relative mx-auto grid h-44 w-44 place-items-center">
        <AnimatePresence>
          {paso === 2 && ['?', '?'].map((q, k) => (
            <motion.span key={k} aria-hidden="true" className="absolute font-semibold text-green-600 dark:text-lime-300" style={{ fontSize: 20 - k * 4, top: 18 + k * 18, right: 10 + k * 22 }}
              initial={{ opacity: 0, y: 6, scale: 0.6 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0 }} transition={{ delay: k * 0.12, type: 'spring', stiffness: 400, damping: 16 }}>{q}</motion.span>
          ))}
        </AnimatePresence>
        <Hojita tam={128} animo={paso === 2 ? 'sorprendido' : 'pensativo'} mirar={mirar} señala={paso === 0 ? 'izquierda' : paso === 1 ? 'derecha' : 'arriba'} />
      </div>
      <div className="relative mt-3 text-center">
        <p className="text-balance font-medium text-foreground">Esta página no existe</p>
        <p className="mx-auto mt-1 max-w-[34ch] text-pretty text-muted-foreground text-sm">El enlace está mal escrito o la página se movió. Revisa la dirección o vuelve a un lugar conocido.</p>
      </div>
    </div>
  )
  const accion = conSesion
    ? <DropletButton onClick={() => ir('mapa')}>Volver al mapa <ArrowRightIcon /></DropletButton>
    : <DropletButton onClick={() => ir('acceso')}><LogInIcon /> Ir a entrar</DropletButton>
  if (conSesion) return <div className="grid min-h-full place-items-center p-6"><div className="grid w-full justify-items-center gap-4">{tarjeta}{accion}</div></div>
  return (
    <div className="surcos relative grid h-full place-items-center overflow-y-auto bg-background p-6">
      <div className="absolute top-5 left-5 flex items-center gap-2.5"><Mata className="size-9" /><b className="font-semibold text-xl tracking-tight">SIM<span className="text-primary">DES</span></b></div>
      <div className="grid w-full justify-items-center gap-4">{tarjeta}{accion}</div>
    </div>
  )
}
