import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import { isPlatform } from '@ionic/react'
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'motion/react'
import { BarChart3Icon, ChevronRightIcon, GaugeIcon, MonitorIcon, MoonIcon, SunIcon, LogOutIcon, MapIcon, PlusIcon, SproutIcon, XIcon } from 'lucide-react'
import { DripBadge } from '@/components/devl/drip-badge'
import { DropletButton } from '@/components/devl/droplet-button'
import { MagnifyDock } from '@/components/devl/magnify-dock'
import { cn } from '@/lib/utils'
import Avisos from '@/simdes/Avisos'
import Barra from '@/simdes/Barra'
import { Mata } from '@/simdes/Marca'
import { Hojita } from '@/simdes/Hojita'
import { SinConexion } from '@/simdes/SinConexion'
import { useEscalaTexto } from '@/simdes/escala'
import Preferencias from '@/simdes/Preferencias'
import { NOMBRE, ORDEN } from '@/simdes/navegacion'
import { cambiarTema } from '@/simdes/tema'
const Acceso = lazy(() => import('@/vistas/Acceso'))
const Administracion = lazy(() => import('@/vistas/Administracion'))
const Mapa = lazy(() => import('@/vistas/Mapa'))
const NoExiste = lazy(() => import('@/vistas/NoExiste'))
const MuestraHojita = lazy(() => import('@/vistas/MuestraHojita'))
const NuevaParcela = lazy(() => import('@/vistas/NuevaParcela'))
const Notificaciones = lazy(() => import('@/vistas/Notificaciones'))
const Parcelas = lazy(() => import('@/vistas/Parcelas'))
const Perfil = lazy(() => import('@/vistas/Perfil'))
const Resumen = lazy(() => import('@/vistas/Resumen'))

const leerHash = () => { const [v, p] = location.hash.replace('#/', '').split('?')[0].split('/'); return { vista: !v ? 'admin' : NOMBRE[v] || v === 'acceso' || v === 'registro' ? v : 'no-existe', parcela: p || null } }

/** ¿Teléfono? Ionic sabe si lo es de verdad (iOS, Android, Capacitor); el ancho cubre la ventana angosta. */
function useMovil(forzado) {
  const [angosto, setAngosto] = useState(() => matchMedia('(max-width: 767px)').matches)
  useEffect(() => {
    const m = matchMedia('(max-width: 767px)')
    const f = () => setAngosto(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return forzado || angosto || isPlatform('mobile')
}

export default function App() {
  const [{ vista, parcela }, setRuta] = useState(leerHash)
  const [direccion, setDireccion] = useState(1)
  const [plegada, setPlegada] = useState(false)
  const [sub, setSub] = useState(false)
  const [menuAbierto, setMenuAbierto] = useState(false)
  const [nueva, setNueva] = useState(false)
  const [avisosAbiertos, setAvisosAbiertos] = useState(false)
  const [sinLeer, setSinLeer] = useState(4)
  const [modo, setModoEstado] = useState('sistema')
  const enMarco = new URLSearchParams(location.search).has('telefono')
  const escala = useEscalaTexto()
  const movil = useMovil(enMarco)

  const oscuroDe = (m) => (m === 'sistema' ? matchMedia('(prefers-color-scheme: dark)').matches : m === 'oscuro')
  const [oscuro, setOscuro] = useState(() => oscuroDe('sistema'))
  useEffect(() => { document.documentElement.classList.toggle('dark', oscuro) }, [oscuro])
  const setModo = (m) => {
    const nuevo = oscuroDe(m)
    setModoEstado(m)
    if (nuevo !== oscuro) cambiarTema(nuevo, () => { setOscuro(nuevo); document.documentElement.classList.toggle('dark', nuevo) })
  }
  const tema = { modo, setModo }

  const ir = useCallback((v, p = null) => {
    setDireccion(ORDEN.indexOf(v) >= ORDEN.indexOf(leerHash().vista) ? 1 : -1)
    location.hash = `/${v}${p ? `/${p}` : ''}`
  }, [])
  useEffect(() => {
    const f = () => setRuta(leerHash())
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') setSub(false); if (e.key === '[' && !e.target.closest('input, textarea')) setPlegada((x) => !x) }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [])

  if (vista === 'acceso' || vista === 'registro') { try { sessionStorage.setItem('simdes-sesion', 'fuera') } catch { /* sin almacenamiento */ } }
  const conSesion = (() => { try { return sessionStorage.getItem('simdes-sesion') !== 'fuera' } catch { return true } })()
  if (vista === 'acceso' || vista === 'registro') return <Suspense fallback={<Cargando />}><Acceso registro={vista === 'registro'} ir={ir} entrar={() => { try { sessionStorage.removeItem('simdes-sesion') } catch { /* nada */ } ir('admin') }} tema={tema} oscuro={oscuro} /></Suspense>
  // Una dirección que no existe, sin sesión (vienes del login): la 404 sola, sin el panel.
  if (vista === 'no-existe' && !conSesion) return <Suspense fallback={<Cargando />}><NoExiste ir={ir} conSesion={false} /></Suspense>

  const contenido = {
    mapa: <Mapa movil={movil} abrirParcela={(id) => ir('parcelas', id)} />,
    parcelas: <Parcelas movil={movil} abierta={parcela} setAbierta={(id) => ir('parcelas', id)} />,
    resumen: <Resumen ir={ir} />,
    admin: <Administracion movil={movil} />,
    perfil: <Perfil />,
    notificaciones: <Notificaciones />,
    hojita: <MuestraHojita />,
    'no-existe': <NoExiste ir={ir} />,
  }[vista]
  const pantalla = (
    <AnimatePresence mode="popLayout" initial={false} custom={direccion}>
      <motion.div key={vista} custom={direccion} className={cn('@container', vista === 'mapa' ? 'h-full' : 'min-h-full')}
        variants={{ entra: (d) => ({ opacity: 0, y: d * 24 }), quieta: { opacity: 1, y: 0 }, sale: (d) => ({ opacity: 0, y: d * -24 }) }}
        initial="entra" animate="quieta" exit="sale" transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}>
        <Suspense fallback={<Cargando />}>{contenido}</Suspense>
      </motion.div>
    </AnimatePresence>
  )
  const boton = 'grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground'
  // UN solo botón para los tres modos (pedido): cada toque pasa al siguiente
  // (claro → oscuro → sistema) y el icono gira al cambiar.
  const SIGUE = { claro: 'oscuro', oscuro: 'sistema', sistema: 'claro' }
  const ICONO_TEMA = { claro: SunIcon, oscuro: MoonIcon, sistema: MonitorIcon }
  const IconoTema = ICONO_TEMA[modo]
  const accionTema = (
    <button type="button" onClick={() => setModo(SIGUE[modo])} aria-label={`Tema ${modo}. Cambiar a ${SIGUE[modo]}`} title={`Tema ${modo}`} className={cn(boton, 'relative overflow-hidden')}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={modo} className="grid place-items-center" initial={{ rotate: -90, scale: 0.4, opacity: 0 }} animate={{ rotate: 0, scale: 1, opacity: 1 }} exit={{ rotate: 90, scale: 0.4, opacity: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 22 }}>
          <IconoTema className="size-[18px]" />
        </motion.span>
      </AnimatePresence>
    </button>
  )
  const campana = <Avisos verMas={() => ir('notificaciones')} />
  const comunes = (
    <>
      <SinConexion />
      {nueva && <Suspense fallback={null}><NuevaParcela abierta={nueva} onCerrar={() => setNueva(false)} movil={movil} verPropuesta={() => ir('parcelas', 'valladolid')} /></Suspense>}
    </>
  )

  if (movil) {
    return (
      <>
        <CajonMovil abierto={menuAbierto} setAbierto={setMenuAbierto} ir={ir} tema={tema}>
          <div className={cn('flex h-full justify-center', enMarco && 'items-center bg-sidebar')}>
            <Telefono enMarco={enMarco} vista={vista} ir={ir} campana={campana} accionTema={accionTema} onPrefs={() => setMenuAbierto(true)} onNueva={() => setNueva(true)} pantalla={pantalla} />
          </div>
        </CajonMovil>
        {comunes}
      </>
    )
  }

  // Escritorio: la barra lateral va sobre el suelo y el contenido es su propia hoja
  // (un panel aparte que flota al lado), como en el panel de reservas.
  return (
    <div className="h-full bg-sidebar">
      {/* Como Frida: al alejar (pantallas anchas) el armazón no pasa de 1480 px y se centra sobre el fondo */}
      <div className="mx-auto flex h-full max-w-[1480px]">
        <motion.aside animate={{ width: plegada ? 60 : 252 }} initial={false} transition={{ type: 'spring', stiffness: 420, damping: 40 }} className="relative h-full shrink-0 overflow-hidden">
          <Barra vista={vista} ir={ir} plegada={plegada} onPlegar={() => setPlegada((p) => !p)} sub={sub} setSub={setSub} />
        </motion.aside>
        {/* Preferencias se despliega como un segundo panel junto a la barra y
            EMPUJA la hoja de contenido hacia la derecha (como al abrir la barra). */}
        <AnimatePresence initial={false}>
          {sub && (
            <motion.section key="prefs" aria-label="Preferencias" className="h-full shrink-0 overflow-hidden"
              initial={{ width: 0, opacity: 0 }} animate={{ width: 340 * escala, opacity: 1 }} exit={{ width: 0, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 40 }}>
              <div className="flex h-full flex-col" style={{ width: 340 * escala }}>
                <div className="flex h-16 shrink-0 items-center gap-2 px-4">
                  <b className="font-semibold text-[17px] tracking-tight">Preferencias</b>
                  <button type="button" onClick={() => setSub(false)} aria-label="Cerrar preferencias" className="ms-auto grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"><XIcon className="size-4" /></button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 [scrollbar-width:thin]"><Preferencias tema={tema} /></div>
              </div>
            </motion.section>
          )}
        </AnimatePresence>
        <main className="my-2 me-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl bg-background shadow-[0_0_0_1px_var(--border),0_1px_2px_color-mix(in_srgb,var(--foreground)_5%,transparent)]">
          <header className="flex h-14 shrink-0 items-center gap-2 border-b px-5">
            <nav aria-label="Ruta" className="flex min-w-0 items-center gap-1.5 text-sm">
              <span className="text-muted-foreground">SIMDES</span><ChevronRightIcon className="size-3.5 text-muted-foreground/60" />
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.b key={vista} className="font-medium" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>{NOMBRE[vista]}</motion.b>
              </AnimatePresence>
            </nav>
            <div className="ms-auto flex items-center gap-1">
              {campana}{accionTema}
              <DropletButton className="ms-2" onClick={() => setNueva(true)}><PlusIcon /> Nueva parcela</DropletButton>
            </div>
          </header>
          <div className={cn('relative min-h-0 flex-1 surcos', vista === 'mapa' ? 'overflow-hidden' : 'overflow-y-auto')}>{pantalla}</div>
        </main>
      </div>
      {comunes}
    </div>
  )
}

/** El teléfono: título grande que se encoge al desplazar (como iOS), el contenido y el magnify-dock abajo. */
function Telefono({ enMarco, vista, ir, campana, accionTema, onPrefs, onNueva, pantalla }) {
  const [encogido, setEncogido] = useState(false)
  const apps = [
    { id: 'mapa', name: 'Mapa', icon: <MapIcon />, tile: 'bg-[color-mix(in_srgb,var(--chart-2)_16%,var(--card))] text-info-foreground' },
    { id: 'parcelas', name: 'Mis parcelas', icon: <SproutIcon />, tile: 'bg-[color-mix(in_srgb,var(--chart-1)_16%,var(--card))] text-success-foreground' },
    { id: 'nueva', name: 'Nueva parcela', icon: <PlusIcon />, tile: 'bg-primary text-primary-foreground rounded-full' },
    { id: 'resumen', name: 'Mi resumen', icon: <GaugeIcon />, tile: 'bg-[color-mix(in_srgb,var(--chart-3)_22%,var(--card))] text-warning-foreground' },
    { id: 'admin', name: 'Administración', icon: <BarChart3Icon />, tile: 'bg-[color-mix(in_srgb,var(--chart-4)_18%,var(--card))] text-foreground', badge: 193 },
  ].map((a) => ({ ...a, running: a.id === vista }))
  return (
    <div className={cn('relative flex h-full w-full flex-col overflow-hidden bg-background', enMarco && 'h-[min(844px,calc(100vh-32px))] w-[390px] rounded-[46px] border-[10px] border-foreground/85 shadow-2xl')}>
      <header className={cn('z-20 shrink-0 border-b bg-background/95 px-4 pt-[max(12px,env(safe-area-inset-top))] transition-[padding] duration-300', encogido ? 'pb-2' : 'pb-1')}>
        <div className="flex h-9 items-center gap-1">
          <Mata className="size-7" />
          <AnimatePresence>{encogido && vista !== 'mapa' && <motion.b initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="ms-2 font-semibold">{NOMBRE[vista]}</motion.b>}</AnimatePresence>
          <span className="ms-auto flex items-center">{campana}{accionTema}
            <button type="button" onClick={onPrefs} aria-label="Tu cuenta y preferencias" className="ms-1 grid size-8 place-items-center rounded-full bg-info/14 font-semibold text-[11px] text-info-foreground">TD</button>
          </span>
        </div>
        <motion.h1 initial={false} animate={{ height: encogido || vista === 'mapa' ? 0 : 44, opacity: encogido || vista === 'mapa' ? 0 : 1 }} className="overflow-hidden font-semibold text-[30px] leading-[44px] tracking-tight">{NOMBRE[vista]}</motion.h1>
      </header>
      <div onScroll={(e) => setEncogido(e.currentTarget.scrollTop > 24)} className={cn('relative min-h-0 flex-1 surcos', vista === 'mapa' ? 'overflow-hidden' : 'overflow-y-auto pb-32')}>{pantalla}</div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center pb-[max(14px,env(safe-area-inset-bottom))]">
        <div className="pointer-events-auto"><MagnifyDock apps={apps} size={46} magnification={60} onOpen={(a) => (a.id === 'nueva' ? onNueva() : ir(a.id))} /></div>
      </div>
    </div>
  )
}

/**
 * El menú del teléfono (cuenta y Preferencias). La pantalla se encoge, se
 * redondea y se corre a la izquierda y el menú aparece debajo, a la derecha.
 * Todo sigue al dedo: se abre arrastrando desde la orilla derecha y se cierra
 * arrastrando la pantalla de vuelta (o tocándola). Un solo valor, `p` (0 a 1),
 * mueve todo; al soltar, un resorte decide según la posición y la velocidad.
 */
function CajonMovil({ abierto, setAbierto, ir, tema, children }) {
  const letra = useEscalaTexto()
  const ancho = typeof window === 'undefined' ? 320 : Math.min(window.innerWidth * (letra > 1.15 ? 0.92 : 0.84), 380 * letra)
  const p = useMotionValue(0)
  const x = useTransform(p, [0, 1], [0, -ancho])
  const escala = useTransform(p, [0, 1], [1, 0.9])
  const radio = useTransform(p, [0, 1], [0, 28])
  const sombra = useTransform(p, [0, 1], ['0 0 0 0 rgb(0 0 0 / 0)', '0 30px 60px -20px rgb(0 0 0 / 0.45)'])
  const menuX = useTransform(p, [0, 1], [ancho * 0.25, 0])
  const menuOp = useTransform(p, [0, 0.35, 1], [0, 0.6, 1])
  const resorte = { type: 'spring', stiffness: 360, damping: 36, mass: 0.9 }
  useEffect(() => { animate(p, abierto ? 1 : 0, resorte) }, [abierto]) // eslint-disable-line react-hooks/exhaustive-deps
  const soltar = (_, i) => {
    const v = p.get()
    const abre = i.velocity.x < -350 || (i.velocity.x < 350 && v > 0.45)
    setAbierto(abre)
    animate(p, abre ? 1 : 0, resorte)
  }
  const cerrar = () => setAbierto(false)
  return (
    <div className="relative h-full overflow-hidden bg-sidebar">
      <motion.nav aria-label="Menú de la cuenta" style={{ x: menuX, opacity: menuOp, width: ancho }}
        className="absolute inset-y-0 right-0 flex flex-col" inert={!abierto ? '' : undefined}>
        <div className="flex items-center gap-3 px-4 pt-[max(18px,env(safe-area-inset-top))] pb-4">
          {/* Tocar tu foto o tu nombre lleva a tu perfil */}
          <button type="button" onClick={() => { cerrar(); ir('perfil') }} className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-1 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-info/14 font-semibold text-info-foreground">TD</span>
            <span className="grid min-w-0 flex-1 leading-tight"><b className="truncate font-semibold text-[17px]">Técnico Demo</b><small className="truncate text-muted-foreground text-xs">Ver mi perfil</small></span>
          </button>
          <button type="button" onClick={cerrar} aria-label="Cerrar el menú" className="grid size-10 place-items-center rounded-full hover:bg-accent"><XIcon className="size-4" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="mb-5 divide-y overflow-hidden rounded-2xl border bg-card">
            <button type="button" onClick={() => { cerrar(); ir('acceso') }} className="flex w-full items-center gap-3 px-3.5 py-3.5 text-left text-destructive-foreground text-sm active:bg-accent"><LogOutIcon className="size-4" />Salir</button>
          </div>
          {abierto && <Preferencias tema={tema} />}
        </div>
      </motion.nav>

      <motion.div style={{ x, scale: escala, borderRadius: radio, boxShadow: sombra, transformOrigin: '100% 50%' }} className="absolute inset-0 overflow-hidden bg-background">
        {children}
        {/* Abierto: la pantalla entera se toca para cerrar o se arrastra de vuelta */}
        {abierto && <motion.div className="absolute inset-0 z-40 touch-none" onTap={cerrar}
          onPan={(_, i) => p.set(Math.max(0, Math.min(1, 1 - i.offset.x / ancho)))} onPanEnd={soltar} />}
      </motion.div>
      {/* Cerrado: la orilla derecha abre el menú siguiendo al dedo */}
      {!abierto && <motion.div aria-hidden="true" className="absolute inset-y-0 right-0 z-40 w-4 touch-none"
        onPan={(_, i) => p.set(Math.max(0, Math.min(1, -i.offset.x / ancho)))} onPanEnd={soltar} />}
    </div>
  )
}

/** Mientras llega el código de una pantalla: Hojita y nada más (aparece solo si tarda). */
function Cargando() {
  return (
    <motion.div className="grid h-full min-h-[300px] place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.25 }}>
      <span className="grid justify-items-center gap-2 text-muted-foreground text-sm"><Hojita animo="pensativo" tam={48} />Abriendo…</span>
    </motion.div>
  )
}
