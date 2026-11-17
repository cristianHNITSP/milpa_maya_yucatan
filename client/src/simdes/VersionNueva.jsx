import { useEffect } from 'react'
import { avisoInfo } from '@/lib/avisos'
import { suscribir } from '@/lib/hub'
import { enMantenimiento } from '@/lib/apiCliente'

// La versión con la que se construyó ESTA pestaña (vite.config.js); vacía en desarrollo.
// eslint-disable-next-line no-undef
const MIA = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : ''

/**
 * «Salió una versión nueva»: cada despliegue recrea el hub, así que toda pestaña abierta se reconecta y
 * su BIENVENIDA trae la versión que está en el servidor. Si no es la de esta pestaña, se avisa con un botón
 * «Actualizar» (nunca recarga sola: puede haber un trazo a medias). Una vez por versión.
 */
export function VersionNueva() {
  useEffect(() => {
    let avisada = null
    return suscribir('BIENVENIDA', ({ version }) => {
      // Con la pantalla de mantenimiento a la vista no: esa recarga sola al terminar (y el aviso salía encima).
      if (!MIA || !version || version === MIA || version === avisada || enMantenimiento()) return
      avisada = version
      avisoInfo('Salió una versión nueva de SIMDES', {
        descripcion: 'Actualiza cuando termines lo que traes; lo que ya guardaste no se pierde.',
        duracion: Infinity,
        accion: { label: 'Actualizar', onClick: () => location.reload() },
      })
    })
  }, [])
  return null
}
