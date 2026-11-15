import { lazy, Suspense, useEffect, useState } from 'react'
import { useIonAlert } from '@ionic/react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronRightIcon, CloudDownloadIcon, InfoIcon, LayersIcon, LogOutIcon, MonitorIcon, MoonIcon, RefreshCwIcon, SunIcon } from 'lucide-react'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { LiquidSlider } from '@/components/devl/liquid-slider'
import { LiquidSwitch } from '@/components/devl/liquid-switch'
import { Button } from '@/components/coss/button'
import { useTheme } from '@/context/ThemeContext'
import { PALETAS } from '@/context/themeOptions'
import { useAccessibility, ESCALA_MIN, ESCALA_MAX, ESCALA_PASO } from '@/context/AccessibilityContext'
import usePreferenciasGenerales from '@/hooks/usePreferenciasGenerales'
import { usarSoloDescargas, establecerUsarSoloDescargas } from '@/hooks/useNetworkStatus'
import { alCambiarConsejosSolos, consejosSolos, fijarConsejosSolos } from '@/utils/consejosSolos'
import { alCambiarVoz, fijarVoz, vozActiva } from '@/utils/vozHojita'
import { useLogoutConfirm } from '@/utils/useLogoutConfirm'
import { presentarAviso, AVISO_DESCARTABLE } from '@/utils/avisos'
import { CaraCuenta } from './Barra'
import { cambiarTema } from './tema'

// Las hojas se bajan la primera vez que se abren (la de descargas arrastra el mapa).
const AcercaDeModal = lazy(() => import('@/components/AcercaDeModal'))
const AjustesMapaModal = lazy(() => import('@/components/AjustesMapaModal'))
const DescargasRelieveModal = lazy(() => import('@/components/DescargasRelieveModal'))

const IDIOMAS = [
  { value: 'es-MX', label: 'Español' },
  { value: 'en', label: 'English', disabled: true },
  { value: 'yua', label: 'Maya', disabled: true },
]
const MODOS = [
  { value: 'claro', label: 'Claro', icon: <SunIcon /> },
  { value: 'oscuro', label: 'Oscuro', icon: <MoonIcon /> },
  { value: 'sistema', label: 'Sistema', icon: <MonitorIcon /> },
]
const oscuroDe = (m) => (m === 'sistema' ? window.matchMedia('(prefers-color-scheme: dark)').matches : m === 'oscuro')

// OJO: estos componentes van FUERA de PanelPreferencias. Definidos dentro, cada
// cambio creaba un tipo nuevo, React desmontaba el grupo y el deslizador
// arrancaba otra vez desde 0.
function Grupo({ titulo, pie, accion, children }) {
  return (
    <section className="mb-5">
      <div className="flex min-h-6 items-center justify-between px-3 pb-1.5">
        <h3 className="text-muted-foreground text-xs">{titulo}</h3>{accion}
      </div>
      <div className="divide-y overflow-hidden rounded-2xl border bg-card">{children}</div>
      {pie && <p className="px-3 pt-1.5 text-muted-foreground text-xs">{pie}</p>}
    </section>
  )
}
const Renglon = ({ children }) => <div className="px-3.5 py-3">{children}</div>
const Interruptor = ({ label, description, checked, onCheckedChange }) => (
  <Renglon><LiquidSwitch size="sm" label={label} description={description} className="w-full justify-between" checked={checked} onCheckedChange={onCheckedChange} /></Renglon>
)
function Fila({ icon: Icono, children, detalle, onClick, destructiva }) {
  return (
    <button type="button" onClick={onClick} className={`flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-3 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${destructiva ? 'text-destructive-foreground' : ''}`}>
      <Icono className={`size-4 shrink-0 ${destructiva ? '' : 'text-muted-foreground'}`} />
      <span className="grid min-w-0 flex-1 leading-snug">{children}{detalle && <small className="text-muted-foreground text-xs">{detalle}</small>}</span>
      {!destructiva && <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />}
    </button>
  )
}

/**
 * El tamaño de texto. Mientras arrastras, el cambio se ve SOLO en la muestra
 * de abajo (la pantalla no se mueve y no pierdes el deslizador); al soltar,
 * se aplica a toda la app (AccessibilityContext).
 */
function TamanoTexto() {
  const { escalaTexto, setEscalaTexto } = useAccessibility()
  const aplicado = Math.round(escalaTexto * 100)
  const [valor, setValor] = useState(aplicado)
  const pendiente = valor !== aplicado
  return (
    <Renglon>
      <LiquidSlider label="Tamaño de texto" min={Math.round(ESCALA_MIN * 100)} max={Math.round(ESCALA_MAX * 100)} step={Math.round(ESCALA_PASO * 100)}
        value={valor} onValueChange={setValor} onValueCommit={(v) => setEscalaTexto(v / 100)} formatValue={(v) => `${v}%`} />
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
 * Las preferencias de SIMDES con sus ajustes reales (los mismos de
 * PreferenciasMenu.jsx: paleta, tema, idioma, avisos, mapa y descargas, ayuda,
 * accesibilidad, información y salir), con las piezas liquid de devl.
 * `cuenta` y `onPerfil` vienen de MainTabs (es la tarjeta de arriba).
 */
export default function PanelPreferencias({ cuenta, onPerfil }) {
  const { modo, setModo, dark, paleta, setPaleta, paletaFijaModo } = useTheme()
  const { altoContraste, setAltoContraste, negrita, setNegrita, reducirMovimiento, setReducirMovimiento, restablecer, enDefecto, reinicioPendiente } = useAccessibility()
  const [general, setGeneral] = usePreferenciasGenerales()
  const [presentAlert] = useIonAlert()
  const confirmarSalida = useLogoutConfirm()
  const [soloDescargas, setSoloDescargas] = useState(usarSoloDescargas)
  const [consejos, setConsejos] = useState(consejosSolos)
  useEffect(() => alCambiarConsejosSolos(setConsejos), [])
  const [voz, setVoz] = useState(vozActiva)
  useEffect(() => alCambiarVoz(setVoz), [])
  const [hojas, setHojas] = useState({ acerca: false, mapa: false, descargas: false })
  const [vistas, setVistas] = useState({})
  const abrir = (k) => { setVistas((v) => ({ ...v, [k]: true })); setHojas((h) => ({ ...h, [k]: true })) }
  const cerrar = (k) => setHojas((h) => ({ ...h, [k]: false }))

  const confirmarRestablecer = () => presentAlert({
    header: 'Restablecer accesibilidad',
    message: 'Los ajustes de texto, contraste y movimiento vuelven a sus valores por defecto. El tema no cambia.',
    buttons: [
      { text: 'Cancelar', role: 'cancel' },
      { text: 'Restablecer', handler: () => { restablecer(); presentarAviso({ message: 'Ajustes de accesibilidad restablecidos.', duration: 2200, position: 'top', color: 'success', ...AVISO_DESCARTABLE }) } },
    ],
  })

  return (
    <div className="whitespace-normal">
      <button type="button" onClick={onPerfil} className="mb-5 flex w-full cursor-pointer items-center gap-3 rounded-2xl border bg-card p-3 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
        <CaraCuenta cuenta={cuenta} className="size-12 text-sm" />
        <span className="grid min-w-0 flex-1 leading-tight"><b className="truncate font-semibold">{cuenta.nombre}</b><small className="truncate text-muted-foreground text-xs">{cuenta.invitado ? 'Crea tu cuenta para conservar tus parcelas y cálculos' : cuenta.correo}</small></span>
        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
      </button>

      <Grupo titulo="Apariencia" pie={paletaFijaModo
        ? `El tema ${PALETAS.find((x) => x.valor === paleta)?.label ?? ''} es oscuro nativo: el modo claro/oscuro no aplica.`
        : modo === 'sistema' ? `Sigue al dispositivo, que ahora pide tema ${dark ? 'oscuro' : 'claro'}.` : `Siempre en tema ${modo}, sin importar el ajuste del dispositivo.`}>
        <Renglon><span className="mb-2 block text-sm">Paleta</span>
          <LiquidSegments fullWidth size="sm" aria-label="Paleta" value={paleta} onValueChange={setPaleta}
            options={PALETAS.map((p) => ({ value: p.valor, label: p.label.replace('SIMDES ', '') }))} />
          <small className="mt-1.5 block text-muted-foreground text-xs">{PALETAS.find((p) => p.valor === paleta)?.nota}</small></Renglon>
        <Renglon><span className="mb-2 block text-sm">Tema</span>
          <LiquidSegments fullWidth size="sm" aria-label="Tema" disabled={paletaFijaModo} value={paletaFijaModo ? 'oscuro' : modo}
            onValueChange={(m) => cambiarTema(oscuroDe(m), () => setModo(m))} options={MODOS} /></Renglon>
      </Grupo>

      <Grupo titulo="General" pie={general.notif ? 'Los avisos que recibas se leen en la campana de arriba.' : 'Con los avisos apagados no te llegará nada, ni de mantenimiento ni de propuestas nuevas.'}>
        <Renglon><span className="mb-2 block text-sm">Idioma</span>
          <LiquidSegments fullWidth size="sm" aria-label="Idioma" value={general.idioma} onValueChange={(v) => setGeneral((g) => ({ ...g, idioma: v }))} options={IDIOMAS} /></Renglon>
        <Interruptor label="Notificaciones" description="Avisos de mantenimiento estimado y nuevas propuestas." checked={general.notif} onCheckedChange={(v) => setGeneral((g) => ({ ...g, notif: v }))} />
      </Grupo>

      <Grupo titulo="Mapa y datos">
        <Fila icon={LayersIcon} detalle="Cómo se ve la vegetación y qué datos se pintan encima." onClick={() => abrir('mapa')}>Ajustes avanzados del mapa</Fila>
        <Fila icon={CloudDownloadIcon} detalle="Vegetación, Ciudad 3D, negocios y capas de datos de todo el estado." onClick={() => abrir('descargas')}>Descargas para trabajar sin internet</Fila>
        <Interruptor label="Usar solo lo descargado" description="Para probar el mapa sin internet, sin desconectarte de verdad." checked={soloDescargas}
          onCheckedChange={(v) => { establecerUsarSoloDescargas(v); setSoloDescargas(v) }} />
      </Grupo>

      <Grupo titulo="Ayuda">
        <Interruptor label="Consejos automáticos" description="El asistente abre consejos solo cuando te quedas quieto. Apagado, solo salen al tocar." checked={consejos} onCheckedChange={(v) => { fijarConsejosSolos(v); setConsejos(v) }} />
        <Interruptor label="El asistente habla en voz alta" description="Lee las guías y los consejos. Apagado, queda en silencio." checked={voz} onCheckedChange={(v) => { fijarVoz(v); setVoz(v) }} />
      </Grupo>

      <Grupo titulo="Accesibilidad" accion={!enDefecto && <Button variant="ghost" size="icon-xs" className="w-auto gap-1 px-1.5 text-xs" onClick={confirmarRestablecer}><RefreshCwIcon className="size-3" />Restablecer</Button>}>
        <TamanoTexto />
        <Interruptor label="Alto contraste" description="Colores más marcados y sin efectos de cristal." checked={altoContraste} onCheckedChange={setAltoContraste} />
        <Interruptor label="Texto en negrita" description="Engrosa la letra de toda la app sin cambiar su tamaño." checked={negrita} onCheckedChange={setNegrita} />
        <Interruptor label="Reducir movimiento" description="Quita las animaciones de entrada y las transiciones entre pantallas." checked={reducirMovimiento} onCheckedChange={setReducirMovimiento} />
        {reinicioPendiente && (
          <div className="grid gap-2 bg-warning/8 px-3.5 py-3 text-sm">
            <b className="font-medium">Hace falta recargar</b>
            <p className="text-muted-foreground text-xs">«Reducir movimiento» se aplica del todo hasta que recargues la app, igual que las animaciones propias de Ionic (ventanas y avisos emergentes).</p>
            <Button size="sm" className="justify-self-start" onClick={() => window.location.reload()}><RefreshCwIcon />Recargar ahora</Button>
          </div>
        )}
      </Grupo>

      <Grupo titulo="Información">
        <Fila icon={InfoIcon} onClick={() => abrir('acerca')}>Acerca de SIMDES</Fila>
      </Grupo>
      <div className="mb-5 overflow-hidden rounded-2xl border bg-card">
        <Fila icon={LogOutIcon} destructiva onClick={() => confirmarSalida()}>Salir</Fila>
      </div>
      <p className="pb-2 text-center text-muted-foreground text-xs">SIMDES versión <span className="font-mono">1.0.0</span></p>

      <Suspense fallback={null}>
        {vistas.acerca && <AcercaDeModal isOpen={hojas.acerca} onDidDismiss={() => cerrar('acerca')} />}
        {vistas.mapa && <AjustesMapaModal isOpen={hojas.mapa} onDidDismiss={() => cerrar('mapa')} />}
        {vistas.descargas && <DescargasRelieveModal isOpen={hojas.descargas} onDidDismiss={() => cerrar('descargas')} />}
      </Suspense>
    </div>
  )
}
