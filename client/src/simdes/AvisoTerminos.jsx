import { useState } from 'react'
import { ExternalLinkIcon } from 'lucide-react'
import { AlertDialog, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from '@/components/coss/alert-dialog'
import { Button } from '@/components/coss/button'
import { DropletButton } from '@/components/devl/droplet-button'
import { avisoError } from '@/lib/avisos'
import { rutaLegal } from '@/lib/ruta'
import { useAuth } from '@/lib/sesion'
import { CAMBIOS_TERMINOS, debeAceptarTerminos } from '@/lib/terminos'
import { Hojita } from '@/simdes/Hojita'

/**
 * Cambió la versión de Términos y Privacidad: quien ya tiene cuenta los acepta de nuevo al entrar.
 * No se cierra (ni con Escape ni con clic fuera): se acepta o se sale. El texto completo se abre en
 * otra pestaña para no perder la ventana.
 */
export function AvisoTerminos() {
  const { sesion, aceptarTerminos, cerrarSesion } = useAuth()
  const [enviando, setEnviando] = useState(false)
  // En la pestaña de /terminos o /privacidad no se tapa lo que se está leyendo.
  const abierto = debeAceptarTerminos(sesion) && !rutaLegal()

  const aceptar = async () => {
    setEnviando(true)
    try { await aceptarTerminos() } catch (e) { avisoError(e, 'No se pudo guardar tu aceptación. Intenta de nuevo.') } finally { setEnviando(false) }
  }

  return (
    <AlertDialog open={abierto} onOpenChange={() => {}}>
      <AlertDialogPopup data-terminos="" className="max-w-md max-sm:h-full max-sm:max-h-full max-sm:pb-[env(safe-area-inset-bottom)]">
        <AlertDialogHeader className="overflow-y-auto">
          <Hojita animo="contento" tam={48} sombra={false} />
          <AlertDialogTitle>Actualizamos los Términos y el Aviso de Privacidad</AlertDialogTitle>
          <AlertDialogDescription>Cambió esto:</AlertDialogDescription>
          <ul className="list-disc space-y-1.5 pl-5 text-sm">{CAMBIOS_TERMINOS.map((c) => <li key={c}>{c}</li>)}</ul>
          <a href="/terminos" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 self-start font-medium text-primary text-sm underline-offset-4 hover:underline">
            Leer el texto completo <ExternalLinkIcon className="size-3.5" />
          </a>
        </AlertDialogHeader>
        <AlertDialogFooter className="max-sm:mt-auto max-sm:gap-2 max-sm:[&>*]:h-11 max-sm:[&>*]:w-full">
          <Button variant="ghost" onClick={cerrarSesion} disabled={enviando}>Cerrar sesión</Button>
          <DropletButton onClick={aceptar} disabled={enviando}>Acepto</DropletButton>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}
