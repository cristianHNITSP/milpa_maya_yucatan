import { Hojita } from '@/simdes/Hojita'

/**
 * La espera genérica (la sesión que se resuelve, una pantalla que baja su código):
 * Hojita pensativa, animada, y una barra fina que avanza sin fin. Sustituye al
 * LatticeLoader de antes en estas esperas.
 */
export default function Cargando({ texto = 'Cargando', entera = true }) {
  return (
    <div role="status" aria-live="polite" className={`sd grid place-items-center bg-background ${entera ? 'h-full min-h-dvh' : 'h-full'}`}>
      <div className="grid justify-items-center gap-3">
        <Hojita animo="pensativo" tam={88} />
        <p className="font-medium text-muted-foreground text-sm">{texto}</p>
        <span className="relative h-0.5 w-28 overflow-hidden rounded-full bg-primary/15"><span className="sd-progreso absolute inset-y-0 w-2/5 rounded-full bg-primary" /></span>
      </div>
    </div>
  )
}
