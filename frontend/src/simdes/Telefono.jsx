import { lazy, Suspense, useEffect, useState } from 'react'
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'motion/react'
import { BarChart3Icon, GaugeIcon, MapIcon, PlusIcon, SearchIcon, SproutIcon, UserRoundIcon, XIcon } from 'lucide-react'
import { MagnifyDock } from '@/components/devl/magnify-dock'
import { cn } from '@/lib/utils'
import { BOTON, BotonAvisos, BotonTema } from './CabeceraHoja'
import { CaraCuenta } from './Barra'
import { Mata } from './Marca'
import { useEscalaTexto } from './escala'
import { EsqueletoPrefs, precargarPrefs } from './Armazon'

const PanelPreferencias = lazy(precargarPrefs)

/**
 * El teléfono: cabecera con la mata, el título de la pantalla, la lupa (solo
 * donde la pantalla la ofrece), los avisos, el tema y tu cara, que abre el
 * cajón de cuenta y preferencias. Una barra de progreso fina pegada abajo
 * avisa cuando la pantalla está recargando (utils/cargaPantalla.js).
 */
export function CabeceraTelefono({ titulo, cargando, onBuscar, avisos, tema, cuenta, onCuenta }) {
  return (
    <header className="sd relative z-[950] flex shrink-0 items-center gap-0.5 border-b bg-background px-3 pt-[max(8px,env(safe-area-inset-top))] pb-2">
      <Mata className="size-8 shrink-0" />
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.b key={titulo} className="ms-2 min-w-0 flex-1 truncate font-semibold text-lg tracking-tight" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>{titulo}</motion.b>
      </AnimatePresence>
      {onBuscar && <button type="button" onClick={onBuscar} aria-label="Buscar en el mapa" className={BOTON}><SearchIcon className="size-[18px]" /></button>}
      <BotonAvisos avisos={avisos} />
      <BotonTema tema={tema} />
      <button type="button" onClick={onCuenta} aria-label="Tu cuenta y preferencias" className="ms-1 grid size-9 shrink-0 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <CaraCuenta cuenta={cuenta} className="size-8" />
      </button>
      {cargando && <span role="progressbar" aria-label="Actualizando" className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-primary/15"><span className="sd-progreso absolute inset-y-0 w-2/5 rounded-full bg-primary" /></span>}
    </header>
  )
}

/**
 * El dock de abajo (magnify-dock de devl): flota sobre el contenido y se
 * esconde con el teclado y al trazar una parcela (`body.trazando`), como el de
 * antes. Navega en el acto (`instant`) y marca la pantalla actual.
 */
const TILES = {
  map: { icon: <MapIcon />, tile: 'bg-info/20 text-info' },
  Parcelas: { icon: <SproutIcon />, tile: 'bg-success/20 text-success' },
  nueva: { icon: <PlusIcon />, tile: 'bits-dock__item--destacado rounded-full bg-primary text-primary-foreground' },
  miresumen: { icon: <GaugeIcon />, tile: 'bg-warning/20 text-warning' },
  admin: { icon: <BarChart3Icon />, tile: 'bg-oro/25 text-foreground' },
  perfil: { icon: <UserRoundIcon />, tile: 'bg-muted text-foreground' },
}

/** `items`: [{ id, label, activo, onClick }] (los destinos y el «+» de nueva parcela). */
export function DockTelefono({ apps: items, onOpen }) {
  const apps = items.map((i) => ({ ...i, name: i.label, running: i.activo, ...TILES[i.id] }))
  const [teclado, setTeclado] = useState(false)
  const [trazando, setTrazando] = useState(() => document.body.classList.contains('trazando'))
  useEffect(() => {
    // Solo si de verdad se está escribiendo: Ionic avisa "teclado" también cuando
    // la ventana pierde alto de golpe (barras del navegador, girar).
    const abierto = () => { if (document.activeElement?.closest?.('input, textarea, select, [contenteditable="true"]')) setTeclado(true) }
    const cerrado = () => setTeclado(false)
    window.addEventListener('ionKeyboardDidShow', abierto)
    window.addEventListener('ionKeyboardDidHide', cerrado)
    const o = new MutationObserver(() => setTrazando(document.body.classList.contains('trazando')))
    o.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    return () => { window.removeEventListener('ionKeyboardDidShow', abierto); window.removeEventListener('ionKeyboardDidHide', cerrado); o.disconnect() }
  }, [])
  const oculto = teclado || trazando
  return (
    <div className={cn('bits-dock sd pointer-events-none absolute inset-x-0 bottom-0 z-[900] flex justify-center pb-[max(14px,env(safe-area-inset-bottom))] transition-[opacity,translate] duration-200', oculto && 'translate-y-6 opacity-0')} inert={oculto}>
      <div className="pointer-events-auto"><MagnifyDock apps={apps} instant size={46} magnification={60} onOpen={onOpen} /></div>
    </div>
  )
}

/**
 * El cajón del teléfono (cuenta y Preferencias). La pantalla se encoge, se
 * redondea y se corre a la izquierda y el menú aparece debajo, a la derecha.
 * Todo sigue al dedo: se abre arrastrando desde la orilla derecha y se cierra
 * arrastrando la pantalla de vuelta (o tocándola). Un solo valor, `p` (0 a 1),
 * mueve todo; al soltar, un resorte decide según la posición y la velocidad.
 * La orilla izquierda queda libre para el gesto de "atrás" de iOS.
 */
export function CajonMovil({ abierto, setAbierto, cuenta, onPerfil, children }) {
  const letra = useEscalaTexto()
  const ancho = Math.min(window.innerWidth * (letra > 1.15 ? 0.92 : 0.84), 380 * letra)
  const p = useMotionValue(0)
  const x = useTransform(p, [0, 1], [0, -ancho])
  const escala = useTransform(p, [0, 1], [1, 0.9])
  const radio = useTransform(p, [0, 1], [0, 28])
  const sombra = useTransform(p, [0, 1], ['0 0 0 0 rgb(0 0 0 / 0)', '0 30px 60px -20px rgb(0 0 0 / 0.45)'])
  const menuX = useTransform(p, [0, 1], [ancho * 0.25, 0])
  const menuOp = useTransform(p, [0, 0.35, 1], [0, 0.6, 1])
  const resorte = { type: 'spring', stiffness: 360, damping: 36, mass: 0.9 }
  // El panel se baja la primera vez que se abre y se queda montado.
  const [visto, setVisto] = useState(abierto)
  if (abierto && !visto) setVisto(true)
  useEffect(() => { animate(p, abierto ? 1 : 0, resorte) }, [abierto]) // eslint-disable-line react-hooks/exhaustive-deps
  const soltar = (_, i) => {
    const abre = i.velocity.x < -350 || (i.velocity.x < 350 && p.get() > 0.45)
    setAbierto(abre)
    animate(p, abre ? 1 : 0, resorte)
  }
  const cerrar = () => setAbierto(false)
  return (
    <div className="sd absolute inset-0 overflow-hidden bg-sidebar">
      <motion.nav aria-label="Cuenta y preferencias" style={{ x: menuX, opacity: menuOp, width: ancho }} className="absolute inset-y-0 right-0 flex flex-col" inert={!abierto}>
        <div className="flex h-14 shrink-0 items-center gap-2 px-4 pt-[env(safe-area-inset-top)]">
          <b className="font-semibold text-[17px] tracking-tight">Preferencias</b>
          <button type="button" onClick={cerrar} aria-label="Cerrar" className="ms-auto grid size-10 cursor-pointer place-items-center rounded-full hover:bg-accent"><XIcon className="size-4" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {visto && <Suspense fallback={<EsqueletoPrefs />}><PanelPreferencias cuenta={cuenta} onPerfil={() => { cerrar(); onPerfil() }} /></Suspense>}
        </div>
      </motion.nav>

      <motion.div style={{ x, scale: escala, borderRadius: radio, boxShadow: sombra, transformOrigin: '100% 50%' }} className="absolute inset-0 overflow-hidden bg-background">
        {children}
        {/* Abierto: la pantalla entera se toca para cerrar o se arrastra de vuelta */}
        {abierto && <motion.div className="absolute inset-0 z-[1000] touch-none" onTap={cerrar}
          onPan={(_, i) => p.set(Math.max(0, Math.min(1, 1 - i.offset.x / ancho)))} onPanEnd={soltar} />}
      </motion.div>
      {/* Cerrado: la orilla derecha abre el cajón siguiendo al dedo */}
      {!abierto && <motion.div aria-hidden="true" className="absolute inset-y-0 right-0 z-[1000] w-4 touch-none"
        onPan={(_, i) => p.set(Math.max(0, Math.min(1, -i.offset.x / ancho)))} onPanEnd={soltar} />}
    </div>
  )
}
