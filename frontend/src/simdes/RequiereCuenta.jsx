import { Button } from '@/components/coss/button'
import { DropletButton } from '@/components/devl/droplet-button'
import { useAuth } from '@/context/AuthContext'
import { useLogoutConfirm } from '@/utils/useLogoutConfirm'
import { pedirRegistro } from '@/utils/accesoInicial'
import { Hojita } from './Hojita'

/**
 * La pantalla de "esto pide una cuenta" (o un permiso): Hojita, lo que falta y
 * la salida. Sustituye a components/ui/RequiereCuenta.
 *
 * `accion={false}` la deja sin botones (el permiso no se arregla con la sesión).
 * Al INVITADO se le ofrece crear la cuenta PRIMERO: con la sesión puesta, su
 * trabajo pasa a la cuenta nueva. "Entrar con mi cuenta" cerraba su sesión sin
 * decirle que así lo perdía; ahora «Ya tengo cuenta» pasa por la misma pregunta
 * que «Salir» (useLogoutConfirm). `cerrarSesion` devuelve a la pantalla de
 * acceso, de donde salen el login y el modo invitado: no hay una ruta /login.
 */
export default function RequiereCuenta({
  titulo = 'Necesitas una cuenta',
  mensaje = 'Entra con tu cuenta para ver esta sección.',
  accion = true,
}) {
  const { cerrarSesion, esInvitado } = useAuth()
  const confirmarSalida = useLogoutConfirm()
  return (
    <div className="sd grid min-h-[min(520px,70dvh)] place-items-center px-6 py-10">
      <div className="grid max-w-sm justify-items-center gap-1 text-center">
        <Hojita animo="pensativo" tam={96} />
        <h3 className="mt-3 text-balance font-semibold text-lg tracking-tight">{titulo}</h3>
        <p className="text-pretty text-muted-foreground text-sm">{mensaje}</p>
        {accion && esInvitado && (
          <div className="mt-4 grid w-full gap-1.5">
            <DropletButton size="lg" className="w-full" onClick={pedirRegistro}>Crear mi cuenta</DropletButton>
            <Button variant="ghost" size="lg" className="w-full" onClick={confirmarSalida}>Ya tengo cuenta</Button>
          </div>
        )}
        {accion && !esInvitado && (
          <Button variant="outline" size="lg" className="mt-4" onClick={cerrarSesion}>Entrar con mi cuenta</Button>
        )}
      </div>
    </div>
  )
}
