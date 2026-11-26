import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { Button } from '@/components/coss/button'
import { BellQuiet } from '@/components/devl/bell-quiet'
import { cn } from '@/lib/utils'
import { navegar } from '@/lib/ruta'
import { useAuth } from '@/lib/sesion'
import { traerReportes, useAvisosUsuario } from '@/lib/avisosUsuario'
import { avisoError } from '@/lib/avisos'
import { Hojita } from '@/simdes/Hojita'
import { Carga } from '@/simdes/Carga'
import { ent } from '@/simdes/Tarjeta'

// La cara de cada tipo (las mismas tintas que la campana).
const TONO = {
  emerald: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  sky: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  rose: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
}

/**
 * Todas las notificaciones (la campana enseña solo lo reciente): las mismas de
 * lib/avisosUsuario.js y, abajo, los reportes anteriores por páginas
 * ("Cargar más", GET /api/reportes?pagina=N). Tocar una lleva a lo que avisa.
 */
export default function Notificaciones() {
  const { items, totalReportes, cargando, apagados } = useAvisosUsuario()
  const { pedirRegistro } = useAuth()
  const [mas, setMas] = useState([])
  const [pagina, setPagina] = useState(1)
  const [trayendo, setTrayendo] = useState(false)
  // Si cambian los avisos (se recargaron), las páginas extra se vuelven a pedir.
  useEffect(() => { setMas([]); setPagina(1) }, [totalReportes])

  const lista = [...items, ...mas.filter((m) => !items.some((i) => i.id === m.id))]
  const reportesVistos = lista.filter((n) => n.id.startsWith('reporte-')).length
  const hayMas = reportesVistos < totalReportes

  const cargarMas = async () => {
    setTrayendo(true)
    try {
      const { avisos } = await traerReportes(pagina + 1)
      setMas((m) => [...m, ...avisos])
      setPagina((p) => p + 1)
    } catch (err) { avisoError(err, 'No se pudieron traer más notificaciones.') } finally { setTrayendo(false) }
  }
  const abrir = (n) => { if (n.ir === 'registro') pedirRegistro(); else if (n.ir) navegar(n.ir) }

  // Esperar avisos no tiene forma conocida: Hojita con su entrada (no un esqueleto).
  if (cargando && lista.length === 0) return <Carga texto="Trayendo tus avisos" />
  if (!cargando && lista.length === 0) {
    return (
      <div className="mx-auto grid max-w-3xl gap-3 p-3 @xl:p-6">
        <BellQuiet hue="emerald" className="mx-auto" title={apagados ? 'Tienes los avisos apagados' : 'Estás al día'}
          description={apagados ? 'Enciéndelos en Preferencias, en General.' : 'Cuando pase algo en tus parcelas, sonará aquí.'} />
      </div>
    )
  }
  return (
    <div className="mx-auto grid max-w-3xl gap-3 p-3 @xl:p-6">
      <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
        {lista.map((n, k) => (
          <motion.li key={n.id} {...ent(k % 6)}>
            <button type="button" onClick={() => abrir(n)} className="flex w-full gap-3 p-4 text-left outline-none hover:bg-accent/60 focus-visible:bg-accent/60">
              <span className="shrink-0">{n.actor.hojita
                ? <Hojita animo={n.actor.animo ?? 'contento'} tam={32} sombra={false} />
                : <span className={cn('grid size-8 place-items-center rounded-full [&_svg]:size-4', TONO[n.actor.tone] ?? TONO.sky)}>{n.actor.icono}</span>}</span>
              <span className="min-w-0 flex-1">
                <span className={cn('block text-sm', n.read ? 'text-muted-foreground' : 'text-foreground')}>
                  <b className="font-medium text-foreground">{n.actor.name}</b> {n.action} <b className="font-medium text-foreground">{n.target}</b>
                </span>
                {n.snippet && <span className="mt-0.5 block text-muted-foreground text-sm">{n.snippet}</span>}
                {(n.time || n.place) && <small className="mt-1 block text-muted-foreground text-xs">{[n.time, n.place].filter(Boolean).join(' · ')}</small>}
              </span>
              {!n.read && <span aria-label="Sin leer" className="mt-1.5 size-2 shrink-0 rounded-full bg-info" />}
            </button>
          </motion.li>
        ))}
      </ul>
      {hayMas
        ? <Button variant="outline" className="h-10 rounded-xl" loading={trayendo} onClick={cargarMas}>Cargar más</Button>
        : <p className="text-center text-muted-foreground text-xs">No hay más notificaciones.</p>}
    </div>
  )
}
