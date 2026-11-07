import { useState } from 'react'
import { InfoIcon, MonitorIcon, MoonIcon, SunIcon } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { LiquidSlider } from '@/components/devl/liquid-slider'
import { LiquidSwitch } from '@/components/devl/liquid-switch'

// Lo de accesibilidad se aplica en <html> (y se lee de ahí mismo al volver a
// abrir el menú).
const raiz = () => document.documentElement
const CLASE = { contraste: 'alto-contraste', negrita: 'negrita', movimiento: 'sin-movimiento' }

// OJO: estos tres van FUERA de Preferencias. Definidos dentro, cada cambio
// creaba un tipo de componente nuevo, React desmontaba y volvía a montar todo
// el grupo, y el deslizador arrancaba otra vez desde 0 y los interruptores
// perdían su animación (reportado).
function Grupo({ titulo, pie, children }) {
  return (
    <section className="mb-5">
      <h3 className="px-3 pb-1.5 text-muted-foreground text-xs">{titulo}</h3>
      <div className="divide-y overflow-hidden rounded-2xl border bg-card">{children}</div>
      {pie && <p className="px-3 pt-1.5 text-muted-foreground text-xs">{pie}</p>}
    </section>
  )
}
function Renglon({ children }) {
  return <div className="px-3.5 py-3">{children}</div>
}
function Interruptor({ label, description, checked, onCheckedChange }) {
  return <Renglon><LiquidSwitch size="sm" label={label} description={description} className="w-full justify-between" checked={checked} onCheckedChange={onCheckedChange} /></Renglon>
}

/**
 * El tamaño de texto. Mientras arrastras, el cambio se ve SOLO en la muestra
 * de abajo (la pantalla no se mueve y no pierdes el deslizador); al soltar,
 * se aplica a toda la app.
 */
function TamanoTexto() {
  const [valor, setValor] = useState(() => Number.parseInt(raiz().style.fontSize, 10) || 100)
  const [aplicado, setAplicado] = useState(valor)
  const aplicar = (v) => { setAplicado(v); raiz().style.fontSize = v === 100 ? '' : `${v}%` }
  const pendiente = valor !== aplicado
  return (
    <Renglon>
      <LiquidSlider label="Tamaño de texto" min={85} max={140} step={5} value={valor} onValueChange={setValor} onValueCommit={aplicar} formatValue={(v) => `${v}%`} />
      <div className="mt-2 overflow-hidden rounded-xl bg-muted/60 px-3 py-2">
        <p className="text-muted-foreground leading-snug transition-[font-size] duration-150" style={{ fontSize: `${(valor / aplicado) * 0.875}rem` }}>
          Milpa de Valladolid: 0.45 kWp para regar 0.23 ha.
        </p>
      </div>
      <AnimatePresence>
        {pendiente && <motion.small initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="block overflow-hidden pt-1.5 text-muted-foreground text-xs">Suelta para aplicarlo a toda la app.</motion.small>}
      </AnimatePresence>
    </Renglon>
  )
}

/**
 * Las preferencias de SIMDES (PreferenciasMenu.jsx de la app), con las mismas
 * secciones y textos. Las opciones múltiples son el liquid-segments de devl
 * (el tema con iconos, como el de devl.dev) y los sí/no, el liquid-switch.
 */
export default function Preferencias({ tema }) {
  const [paleta, setPaleta] = useState('selva')
  const [idioma, setIdioma] = useState('es')
  const [sw, setSw] = useState(() => ({ descargado: false, consejos: true, voz: true, avisos: true,
    ...Object.fromEntries(Object.entries(CLASE).map(([k, c]) => [k, raiz().classList.contains(c)])) }))
  const t = (k) => ({ checked: sw[k], onCheckedChange: (v) => { setSw((s) => ({ ...s, [k]: v })); if (CLASE[k]) raiz().classList.toggle(CLASE[k], v) } })
  return (
    <div className="whitespace-normal">
      <Grupo titulo="Apariencia" pie={tema.modo === 'sistema' ? 'Sigue al tema del dispositivo.' : `Siempre en tema ${tema.modo}.`}>
        <Renglon><span className="mb-2 block text-sm">Tema</span>
          <LiquidSegments fullWidth size="sm" aria-label="Tema" value={tema.modo} onValueChange={tema.setModo}
            options={[{ value: 'claro', label: 'Claro', icon: <SunIcon /> }, { value: 'oscuro', label: 'Oscuro', icon: <MoonIcon /> }, { value: 'sistema', label: 'Sistema', icon: <MonitorIcon /> }]} /></Renglon>
        <Renglon><span className="mb-2 block text-sm">Paleta</span>
          <LiquidSegments fullWidth size="sm" aria-label="Paleta" value={paleta} onValueChange={setPaleta}
            options={[{ value: 'default', label: 'Default' }, { value: 'deep', label: 'Deep' }, { value: 'selva', label: 'Selva' }]} /></Renglon>
      </Grupo>
      <Grupo titulo="General">
        <Renglon><span className="mb-2 block text-sm">Idioma</span>
          <LiquidSegments fullWidth size="sm" aria-label="Idioma" value={idioma} onValueChange={setIdioma}
            options={[{ value: 'es', label: 'Español' }, { value: 'en', label: 'English', disabled: true }, { value: 'yua', label: 'Maya', disabled: true }]} /></Renglon>
        <Interruptor label="Notificaciones" description="Mantenimiento estimado y propuestas nuevas." {...t('avisos')} />
      </Grupo>
      <Grupo titulo="Mapa y datos">
        <Interruptor label="Usar solo lo descargado" description="Para probar el mapa sin internet." {...t('descargado')} />
      </Grupo>
      <Grupo titulo="Ayuda">
        <Interruptor label="Consejos de Hojita" description="Aparecen cuando te quedas quieto en el mapa." {...t('consejos')} />
        <Interruptor label="Hojita habla en voz alta" description="Lee las guías y los consejos." {...t('voz')} />
      </Grupo>
      <Grupo titulo="Accesibilidad">
        <TamanoTexto />
        <Interruptor label="Alto contraste" description="Colores más marcados." {...t('contraste')} />
        <Interruptor label="Texto en negrita" description="Engrosa la letra sin cambiar su tamaño." {...t('negrita')} />
        <Interruptor label="Reducir movimiento" description="Quita las animaciones." {...t('movimiento')} />
      </Grupo>
      <Grupo titulo="Información">
        <button type="button" className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left text-sm hover:bg-accent"><InfoIcon className="size-4 text-muted-foreground" />Acerca de SIMDES<span className="num ms-auto text-muted-foreground text-xs">1.0.0</span></button>
      </Grupo>
    </div>
  )
}
