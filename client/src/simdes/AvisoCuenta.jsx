import { UserPlusIcon } from 'lucide-react'
import { DropletButton } from '@/components/devl/droplet-button'
import { useAuth } from '@/lib/sesion'
import { Hojita } from '@/simdes/Hojita'
import { cn } from '@/lib/utils'

/**
 * Sin cuenta, SIEMPRE (como MecateCard de la app anterior): lo trazado se borra al caducar la
 * sesión, y al crear la cuenta se queda todo como está (el servidor pasa las parcelas del invitado).
 */
export function AvisoCuenta({ que = 'tus parcelas', className }) {
  const { esInvitado, pedirRegistro } = useAuth()
  if (!esInvitado) return null
  return (
    <aside role="note" className={cn('flex flex-wrap items-center gap-3 rounded-2xl border bg-primary/8 p-3', className)}>
      <Hojita animo="preocupado" tam={40} sombra={false} />
      <div className="min-w-[min(100%,16rem)] flex-1">
        <p className="font-medium text-sm">Crea una cuenta para guardar {que}</p>
        <p className="mt-0.5 text-muted-foreground text-sm">Sin cuenta se borra cuando caduca tu sesión. Al crearla se queda todo tal como está: no hay que volver a trazar ni a calcular.</p>
      </div>
      <DropletButton size="sm" onClick={pedirRegistro}><UserPlusIcon />Crear mi cuenta</DropletButton>
    </aside>
  )
}
