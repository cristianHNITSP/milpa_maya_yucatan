import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { LocateFixedIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { DropletButton } from '@/components/devl/droplet-button'
import { apiFetch } from '@/lib/apiCliente'
import { avisoError, avisoOk } from '@/lib/avisos'
import { useAuth } from '@/lib/sesion'
import { Hojita } from '@/simdes/Hojita'

// Topes como en la app anterior (utils/ubicarUsuario.js): si el navegador cierra su pregunta sin
// contestar (Firefox), la promesa no vuelve nunca y el botón se quedaba «trabajando».
const conTope = (p, ms, valor) => Promise.race([p, new Promise((ok) => setTimeout(() => ok(valor), ms))])
const posicion = () => new Promise((ok) => {
  if (!navigator.geolocation) return ok({ estado: 'no-disponible' })
  navigator.geolocation.getCurrentPosition((p) => ok({ estado: 'ok', punto: { lng: p.coords.longitude, lat: p.coords.latitude } }),
    (e) => ok({ estado: e.code === 1 ? 'denegado' : 'sin-senal' }), { enableHighAccuracy: false, timeout: 20000, maximumAge: 600000 })
})

/**
 * «¿En qué municipio estás?» (AvisoUbicacion de la app anterior): solo donde cambia lo que se
 * ve (Mis parcelas, Mi resumen, Mi perfil, Administración), nunca al abrir la app, y el diálogo
 * del sistema lo dispara un toque. El punto se guarda en la cuenta y el servidor saca el
 * municipio (PATCH /api/auth/me); «No, gracias» también se guarda en la cuenta.
 */
export function AvisoUbicacion({ ir }) {
  const { perfil, esInvitado, actualizarPerfil } = useAuth()
  const [estado, setEstado] = useState('pregunta') // pregunta · trabajando · denegado · sin-senal · no-disponible
  const [oculto, setOculto] = useState(false)
  if (!perfil || esInvitado || perfil.ubicacion || perfil.ubicacion_decision === 'rechazada' || oculto) return null

  const guardar = async (cuerpo) => { const { user } = await apiFetch('/api/auth/me', { method: 'PATCH', body: JSON.stringify(cuerpo) }); if (user) actualizarPerfil(user); return user }
  const usar = async () => {
    setEstado('trabajando')
    const r = await conTope(posicion(), 35000, { estado: 'sin-senal' })
    if (r.estado !== 'ok') { setEstado(r.estado); return }
    try {
      const user = await guardar({ ubicacion: r.punto })
      avisoOk(user?.municipio ? `Ubicación guardada. Tu municipio es ${user.municipio}.` : 'Ubicación guardada.')
    } catch (err) { setEstado('pregunta'); avisoError(err, 'No se pudo guardar tu ubicación. Inténtalo otra vez en un rato.') }
  }
  const noGracias = async () => { setOculto(true); try { await guardar({ ubicacion_decision: 'rechazada' }) } catch { /* solo esta visita */ } }

  const TEXTO = {
    pregunta: ['¿En qué municipio estás?', 'Con tu ubicación lleno tu municipio, el mapa abre cerca de ti y te enseño el clima de tu zona.'],
    trabajando: ['Buscando dónde estás…', 'Si tu navegador pregunta, elige «Permitir».'],
    denegado: ['Tu navegador no deja ver la ubicación', 'Actívala en el candado junto a la dirección de la página, o elige tu municipio a mano en tu perfil.'],
    'sin-senal': ['Tu aparato no dio ninguna posición', 'En un teléfono suele ser el techo; en una computadora, que no tiene GPS. Puedes elegir tu municipio a mano.'],
    'no-disponible': ['Este aparato no da ubicación', 'Elige tu municipio a mano en tu perfil.'],
  }[estado]

  return (
    <AnimatePresence>
      <motion.aside role="status" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
        className="relative mx-3 mt-3 flex flex-wrap items-start gap-3 rounded-2xl border bg-info/8 p-3 pe-10 @xl:mx-4 @3xl:mx-6">
        <Hojita animo={estado === 'pregunta' || estado === 'trabajando' ? 'pensativo' : 'preocupado'} tam={40} sombra={false} />
        <div className="min-w-[min(100%,16rem)] flex-1">
          <p className="font-medium text-sm">{TEXTO[0]}</p>
          <p className="mt-0.5 text-muted-foreground text-sm">{TEXTO[1]}</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {(estado === 'pregunta' || estado === 'trabajando' || estado === 'sin-senal') && (
              <DropletButton size="sm" disabled={estado === 'trabajando'} onClick={usar}><LocateFixedIcon />{estado === 'trabajando' ? 'Buscando…' : estado === 'sin-senal' ? 'Intentar otra vez' : 'Usar mi ubicación'}</DropletButton>
            )}
            {estado !== 'pregunta' && estado !== 'trabajando' && <Button size="sm" variant="outline" onClick={() => ir('perfil')}>Elegir mi municipio</Button>}
            {estado === 'pregunta' && <Button size="sm" variant="ghost" onClick={noGracias}>No, gracias</Button>}
          </div>
        </div>
        <button type="button" onClick={() => setOculto(true)} aria-label="Ahora no" title="Ahora no" className="absolute top-2 right-2 grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-accent"><XIcon className="size-3.5" /></button>
      </motion.aside>
    </AnimatePresence>
  )
}
