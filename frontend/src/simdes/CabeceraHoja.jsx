import { AnimatePresence, motion } from 'motion/react'
import { ChevronRightIcon, MonitorIcon, MoonIcon, PlusIcon, SunIcon } from 'lucide-react'
import { DropletButton } from '@/components/devl/droplet-button'
import { cambiarTema } from './tema'
import CentroAvisos from './CentroAvisos'

export const BOTON = 'relative grid size-9 place-items-center overflow-hidden rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground'
const SIGUE = { claro: 'oscuro', oscuro: 'sistema', sistema: 'claro' }
const ICONO = { claro: SunIcon, oscuro: MoonIcon, sistema: MonitorIcon }

/** La campana: abre el centro de avisos (simdes/CentroAvisos.jsx). */
export function BotonAvisos({ avisos }) {
  return <CentroAvisos {...avisos} />
}

/**
 * Un solo botón para los tres modos: cada toque pasa al siguiente (claro →
 * oscuro → sistema) y el cambio se derrama como una gota desde el botón
 * (tema.js). Con una paleta que fija el modo (deep) no se muestra.
 */
export function BotonTema({ tema }) {
  if (tema.fijo) return null
  const Icono = ICONO[tema.modo]
  const siguiente = SIGUE[tema.modo]
  return (
    <button type="button" onClick={() => cambiarTema(tema.oscuroDe(siguiente), () => tema.setModo(siguiente))} aria-label={`Tema ${tema.modo}. Cambiar a ${siguiente}`} title={`Tema ${tema.modo}`} className={BOTON}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={tema.modo} className="grid place-items-center" initial={{ rotate: -90, scale: 0.4, opacity: 0 }} animate={{ rotate: 0, scale: 1, opacity: 1 }} exit={{ rotate: 90, scale: 0.4, opacity: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 22 }}>
          <Icono className="size-[18px]" />
        </motion.span>
      </AnimatePresence>
    </button>
  )
}

/**
 * El encabezado de la hoja de contenido (escritorio): dónde estás, los avisos,
 * el tema y "Nueva parcela". Es de presentación; MainTabs le da los datos.
 */
export default function CabeceraHoja({ titulo, avisos, tema, onNueva }) {
  return (
    <header className="sd flex h-14 shrink-0 items-center gap-2 border-b px-5">
      <nav aria-label="Ruta" className="flex min-w-0 items-center gap-1.5 text-sm">
        <span className="text-muted-foreground">SIMDES</span><ChevronRightIcon className="size-3.5 text-muted-foreground/60" />
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.b key={titulo} className="truncate font-medium" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>{titulo}</motion.b>
        </AnimatePresence>
      </nav>
      <div className="ms-auto flex items-center gap-1">
        <BotonAvisos avisos={avisos} />
        <BotonTema tema={tema} />
        <DropletButton className="nueva-parcela-boton ms-2" onClick={onNueva}><PlusIcon /> Nueva parcela</DropletButton>
      </div>
    </header>
  )
}
