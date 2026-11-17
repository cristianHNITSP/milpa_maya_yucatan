import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { RotateCwIcon } from 'lucide-react'
import { DropletButton } from '@/components/devl/droplet-button'
import { Unplugged } from '@/components/devl/unplugged'
import { mensajeDeError } from '@/lib/avisos'
import { Hojita } from './Hojita'
import { reportar } from './LimiteDeError'

const caido = (e) => e?.sinRespuesta || e instanceof TypeError || [502, 503, 504].includes(e?.status) || /^Error 50[234]$/.test(e?.message ?? '')

/**
 * Cuando algo no carga. Si el servidor no contesta (502/503/504, sin red), el
 * enchufe de devl: al reintentar se conecta y, si sigue sin contestar, se vuelve
 * a desenchufar. Si contestó con un "no" (sin permiso, no existe…), Hojita
 * triste con lo que dijo el servidor, en palabras.
 * `reintentar`: puede devolver una promesa (se espera para soltar el enchufe).
 */
export function Fallo({ error, reintentar, que = 'esto' }) {
  const [estado, setEstado] = useState('offline')
  const otraVez = async () => {
    setEstado('connecting')
    try { await reintentar?.() } finally { setEstado('offline') }
  }
  // Lo que de verdad pasó llega al log del servidor (`[fallo-cliente]`): con el plano «sin conexión» no se
  // sabía si fue la red, un reinicio o un error de código (reportado en Mi resumen, sin poder reproducirlo).
  useEffect(() => {
    if (!caido(error)) return
    reportar(`sin-conexion:${que}`, `${error?.name ?? 'Error'}: ${error?.message ?? ''} [status ${error?.status ?? '-'}${error?.sinRespuesta ? ', sin respuesta' : ''}, en línea ${navigator.onLine}]`)
  }, [error, que])
  if (caido(error)) {
    return (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mx-auto w-full max-w-md py-4">
        <Unplugged hue="simdes" status={estado} onReconnect={otraVez}
          title="El servidor no contesta" description={`No pudimos traer ${que}. Suele ser un momento: puede estar reiniciándose.`}
          onlineTitle="Ya contestó" onlineDescription="Volviendo a cargar…" actionLabel="Reintentar" />
      </motion.div>
    )
  }
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
      className="grid justify-items-center gap-3 rounded-2xl border bg-card p-8 text-center">
      <Hojita animo="triste" tam={72} />
      <p className="font-medium">No pudimos traer {que}</p>
      <p className="max-w-sm text-muted-foreground text-sm">{mensajeDeError(error, 'Algo salió mal. Intenta de nuevo.')}</p>
      <DropletButton size="sm" tone="neutral" onClick={otraVez}><RotateCwIcon /> Reintentar</DropletButton>
    </motion.div>
  )
}
