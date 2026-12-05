import { Activity, Suspense, useCallback, useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { perezoso } from '@/lib/perezoso'
import { avisoInfo } from '@/lib/avisos'
import { AvisoUbicacion } from '@/simdes/AvisoUbicacion'
import { LimiteDeError } from '@/simdes/LimiteDeError'
import { isPlatform } from '@ionic/react'
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'motion/react'
import { BarChart3Icon, UserRoundIcon, ChevronRightIcon, GaugeIcon, MonitorIcon, MoonIcon, SunIcon, LogOutIcon, MapIcon, PlusIcon, SproutIcon, XIcon } from 'lucide-react'
import { DripBadge } from '@/components/devl/drip-badge'
import { DropletButton } from '@/components/devl/droplet-button'
import { MagnifyDock } from '@/components/devl/magnify-dock'
import { cn } from '@/lib/utils'
import Avisos from '@/simdes/Avisos'
import Barra from '@/simdes/Barra'
import { Sello } from '@/simdes/Marca'
import { Hojita } from '@/simdes/Hojita'
import { SinConexion } from '@/simdes/SinConexion'
import { useEscalaTexto } from '@/simdes/escala'
import Preferencias from '@/simdes/Preferencias'
import { NOMBRE, ORDEN } from '@/simdes/navegacion'
import { useAuth, useCuenta } from '@/lib/sesion'
import { useConteos, useConteosVivos } from '@/lib/conteos'
import { leerRuta, navegar, rutaLegal } from '@/lib/ruta'
import { useSeccionVista } from '@/lib/seccionVista'
import { Carga } from '@/simdes/Carga'
import { mapaEnTransicion, useMapaEnTransicion } from '@/mapa/transicion'
import { cajonMapa } from '@/mapa/CajonMapa'
import { cambiarTema } from '@/simdes/tema'
import { PALETAS, esOscuro, obtenerPreferencias, usePreferencias } from '@/lib/preferencias'
import { resortes } from '@/lib/resortes'
import { avisarSinLugar, useCupo } from '@/lib/misParcelas'
const Acceso = perezoso(() => import('@/vistas/Acceso'))
const Administracion = perezoso(() => import('@/vistas/Administracion'))
const Legal = perezoso(() => import('@/vistas/Legal'))
const Mapa = perezoso(() => import('@/vistas/Mapa'))
const NoExiste = perezoso(() => import('@/vistas/NoExiste'))
const CLAVE_ULTIMA = 'simdes:ultima-seccion'
const MuestraHojita = perezoso(() => import('@/vistas/MuestraHojita'))
const cargarNueva = () => import('@/vistas/NuevaParcela')
const NuevaParcela = perezoso(cargarNueva)
// En un rato libre se baja el asistente: si no, el primer toque a «Nueva parcela» esperaba el
// archivo y la pantalla aparecía de golpe, sin crecer desde el botón.
if (typeof window !== 'undefined') (window.requestIdleCallback ?? ((f) => setTimeout(f, 2500)))(() => cargarNueva().catch(() => {}))
const Notificaciones = perezoso(() => import('@/vistas/Notificaciones'))
const Parcelas = perezoso(() => import('@/vistas/Parcelas'))
const Perfil = perezoso(() => import('@/vistas/Perfil'))
const Resumen = perezoso(() => import('@/vistas/Resumen'))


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
  const { cargando, sesion, haySesion, esInvitado, puedeAdministrar, inicio, inicioExterno, salir, enRegistro, pedirRegistro, cancelarRegistro } = useAuth()
  const [{ vista: vistaHash, parcela }, setRuta] = useState(() => leerRuta(NOMBRE))
  // Sin dirección en la URL, cada rol aterriza donde le toca (técnico: administración).
  const vista = vistaHash || inicio
  const legal = rutaLegal() // /terminos y /privacidad: ni la sesión ni la 404 los tocan
  // Las pantallas ya visitadas se quedan montadas y OCULTAS (<Activity mode="hidden">, React 19.2): al
  // volver está todo como lo dejaste (filtro, pestaña, búsqueda, desplazamiento) y no se vuelve a pedir
  // todo al servidor (useDatos y misParcelas solo revalidan si el hub avisó de algo o ya es viejo).
  // Oculta, React le quita sus efectos (escuchas, relojes, el MapLibre del mapa: se suelta como antes al
  // salir) y la pinta con display: none; solo se vuelve a renderizar, con baja prioridad, si cambian sus
  // props. Por cuenta: al cambiar quién está dentro, nada de la anterior se queda montado.
  // https://react.dev/reference/react/Activity
  const quien = sesion ? `${sesion.tipo}:${sesion.perfil?.id ?? ''}` : null
  const [visitadas, setVisitadas] = useState({ quien, vistas: [] })
  if (haySesion && (visitadas.quien !== quien || !visitadas.vistas.includes(vista))) {
    setVisitadas({ quien, vistas: visitadas.quien !== quien ? [vista] : [...visitadas.vistas, vista] })
  }
  const [direccion, setDireccion] = useState(1)
  // La barra plegada se recuerda en este aparato (si el navegador no deja guardar, arranca abierta).
  const [plegada, setPlegadaCruda] = useState(() => { try { return localStorage.getItem('simdes:barra-plegada') === '1' } catch { return false } })
  const setPlegada = (v) => setPlegadaCruda((x) => { const n = typeof v === 'function' ? v(x) : v; try { localStorage.setItem('simdes:barra-plegada', n ? '1' : '0') } catch { /* sin almacenamiento: solo esta visita */ } return n })
  const [sub, setSub] = useState(false)
  const [menuAbierto, setMenuAbierto] = useState(false)
  const [nueva, setNueva] = useState(false)
  // Se queda montado tras abrirse una vez: así, al cerrar, puede animar su salida (regresar al botón)
  // en vez de quitarse de golpe. Por dentro suelta el mapa al terminar de cerrar.
  const [nuevaMontada, setNuevaMontada] = useState(false)
  // Mientras el asistente se encoge de vuelta al «+», otro toque no lo reabre: tocar rápido abrir y
  // cerrar lo dejaba trabado a medio camino (reportado).
  const cerradaEn = useRef(0)
  // El tope del piloto (12 calculadas): sin lugar, «Nueva parcela» avisa antes de trazar y deja ir a borrar una.
  const cupo = useCupo()
  const cupoRef = useRef(cupo)
  cupoRef.current = cupo
  // Mientras un mapa nace (mapa/transicion.js) no se abre ni se edita el trazado: con spam se creaban y destruían
  // mapas sin parar. Aquí, y no solo en los botones: por aquí pasan todos (y el teclado).
  const abrirNueva = useCallback(() => {
    if (performance.now() - cerradaEn.current <= 480 || mapaEnTransicion()) return
    const c = cupoRef.current
    if (c?.restantes === 0) avisarSinLugar(c).then((trazar) => { if (trazar) setNueva(true) })
    else setNueva(true)
  }, [])
  // Editar una parcela existente: el mismo asistente, con ella cargada y en el paso pedido.
  const [editando, setEditando] = useState(null) // { p, paso }
  const mapaNaciendo = useMapaEnTransicion() // los botones de trazar, deshabilitados mientras nace un mapa
  const editarParcela = useCallback((p, paso, zona = 1) => { if (mapaEnTransicion()) return; setEditando({ p, paso, zona }); setNueva(true) }, [])
  useEffect(() => { if (nueva) setNuevaMontada(true) }, [nueva])
  // El asistente trae SU mapa: mientras está abierto, el grande (que queda tapado detrás) se suelta
  // en vez de seguir vivo (dos MapLibre con relieve, árboles y teselas a la vez). Se suelta ANTES de que
  // el asistente monte el suyo (420 ms en la computadora, 600 en el teléfono): detrás queda la foto de
  // su último cuadro, idéntica, así que no se nota. Al cerrar se pide de vuelta al momento y Mapa.jsx
  // espera a que el del asistente se haya ido para renacer (la cámara la guarda mapa/vista.js).
  const [mapaSuelto, setMapaSuelto] = useState(false)
  useEffect(() => { const t = setTimeout(() => setMapaSuelto(nueva), nueva ? 300 : 0); return () => clearTimeout(t) }, [nueva])
  const [avisosAbiertos, setAvisosAbiertos] = useState(false)
  const [sinLeer, setSinLeer] = useState(4)
  // Tema y paleta: lib/preferencias.js (guardados y aplicados en <html>).
  const [prefs, fijarPref] = usePreferencias()
  const modo = prefs.modo
  const temaFijo = PALETAS.find((x) => x.valor === prefs.paleta)?.oscura
  const enMarco = new URLSearchParams(location.search).has('telefono')
  const escala = useEscalaTexto()
  const movil = useMovil(enMarco)
  useConteosVivos(haySesion, puedeAdministrar)

  // El cambio se derrama como una gota (tema.js) solo si de verdad pasa de claro a oscuro.
  const setModo = (m) => {
    const antes = esOscuro()
    const despues = esOscuro({ ...obtenerPreferencias(), modo: m })
    if (antes !== despues) cambiarTema(despues, () => fijarPref('modo', m))
    else fijarPref('modo', m)
  }
  const tema = { modo, setModo }

  // La `?pestana=…` con la que dejaste cada pantalla: oculta, conserva su pestaña, así que al volver por
  // el menú la dirección la repite (si no, decía /admin mostrando Auditoría y recargar te cambiaba de sección).
  const busquedas = useRef({})
  const ir = useCallback((v, p = null) => {
    const actual = leerRuta(NOMBRE).vista
    busquedas.current[actual] = location.search
    setDireccion(ORDEN.indexOf(v) >= ORDEN.indexOf(actual) ? 1 : -1)
    navegar(`/${v}${p ? `/${encodeURIComponent(p)}` : v !== actual ? busquedas.current[v] ?? '' : ''}`)
  }, [])
  useEffect(() => {
    const f = () => setRuta(leerRuta(NOMBRE))
    addEventListener('popstate', f)
    return () => removeEventListener('popstate', f)
  }, [])
  // La sección que se ve queda en la auditoría (con cuenta). Administración la informa ella, por pestaña.
  useSeccionVista(vista === 'admin' || vista === 'no-existe' ? null : vista === 'parcelas' && parcela ? 'detalle' : vista)
  // En "/" con sesión, la dirección dice a dónde aterrizaste (/mapa, /admin).
  useEffect(() => {
    if (haySesion && !vistaHash && !inicioExterno) navegar(`/${inicio}`, { reemplazar: true })
  }, [haySesion, vistaHash, inicio, inicioExterno])
  // Una dirección que no es de la app (o la de administración sin ser técnico) ya no deja en «Esta
  // página no existe» (pedido): lleva a la ÚLTIMA sección donde estuviste, o a tu inicio, y lo dice.
  useEffect(() => {
    if (!haySesion || inicioExterno || legal) return
    const prohibida = vista === 'admin' && !puedeAdministrar
    if (vista !== 'no-existe' && !prohibida) { try { localStorage.setItem(CLAVE_ULTIMA, vista) } catch { /* nada */ } return }
    let ultima = null
    try { ultima = localStorage.getItem(CLAVE_ULTIMA) } catch { /* nada */ }
    const destino = ultima && NOMBRE[ultima] && ultima !== 'no-existe' && (ultima !== 'admin' || puedeAdministrar) ? ultima : inicio
    navegar(`/${destino}`, { reemplazar: true })
    avisoInfo(prohibida ? 'Esa sección es solo para técnicos.' : 'Esa dirección no existe en SIMDES.', { descripcion: `Te llevé a ${NOMBRE[destino] ?? 'tu inicio'}.` })
  }, [haySesion, vista, puedeAdministrar, inicio, inicioExterno, legal])
  useEffect(() => {
    // `[` o Ctrl+B (⌘B en Mac) pliegan la barra; no cuentan si se está escribiendo (campo, área de texto o contenteditable).
    const k = (e) => {
      if (e.key === 'Escape') setSub(false)
      const escribiendo = e.target.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]')
      const pliega = (e.key === '[' && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b')
      if (!pliega || escribiendo) return
      if (e.key !== '[') e.preventDefault() // Ctrl+B abre los marcadores del navegador
      setPlegada((x) => !x)
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [])

  // Sin sesión (o un invitado que pidió crear su cuenta): el acceso, con la sesión REAL.
  // El panel de administración de Flask (admin) está fuera de esta app: se sale a él.
  // Sin sesión, el acceso sigue montado (oculto) mientras se leen los términos o el aviso: al volver
  // sigue lo escrito y la tarjeta en la que ibas (entrar sin cuenta, crear cuenta).
  const enAcceso = !cargando && (!haySesion || (esInvitado && enRegistro))
  const acceso = <Acceso enRegistro={enRegistro} onRegistro={pedirRegistro} onVolver={cancelarRegistro} />
  // La página legal, con SU Suspense: si cargara dentro del del acceso, React ocultaría y volvería a
  // mostrar todo al llegar su archivo, y en ese ir y venir la gota de las pestañas (DripTabs) quedaba en 0 px.
  const paginaLegal = legal && <Suspense fallback={<Carga entera />}><Legal doc={legal} /></Suspense>
  if (legal && !enAcceso) return paginaLegal
  if (cargando) return <Carga entera texto="Revisando tu sesión" />
  if (enAcceso) return <Suspense fallback={<Carga entera />}><Activity mode={legal ? 'hidden' : 'visible'}>{acceso}</Activity>{paginaLegal}</Suspense>
  if (inicioExterno) { location.replace(inicio); return <Carga entera texto="Abriendo el panel de administración" /> }

  // La dirección (`parcela`) es de la pantalla que se ve: una oculta no abre el detalle de /mapa/<id>.
  const vistaDe = (v) => ({
    // Suelto, el mapa se va pero la vista sigue montada (lo elegido y la tarjeta vuelven; ver Mapa.jsx).
    mapa: <Mapa movil={movil} suelto={mapaSuelto} abrirParcela={(id) => ir('parcelas', id)} abrirNueva={abrirNueva} parcelaInicial={vistaHash === 'mapa' ? parcela : null} />,
    parcelas: <Parcelas movil={movil} abierta={vista === 'parcelas' ? parcela : null} setAbierta={(id) => ir('parcelas', id)} onNueva={abrirNueva} onEditar={editarParcela} />,
    resumen: <Resumen ir={ir} onNueva={abrirNueva} />,
    admin: puedeAdministrar ? <Administracion movil={movil} /> : <NoExiste ir={ir} />,
    perfil: <Perfil />,
    notificaciones: <Notificaciones />,
    hojita: <MuestraHojita />,
    'no-existe': <NoExiste ir={ir} />,
  }[v])
  const pantalla = visitadas.vistas.map((v) => (
    <Activity key={v} mode={v === vista ? 'visible' : 'hidden'}>
      <Entrada direccion={direccion} className={cn('@container', v === 'mapa' ? 'h-full' : 'min-h-full')}>
        {/* «¿En qué municipio estás?»: solo donde cambia lo que se ve (como en la app anterior). */}
        {['parcelas', 'resumen', 'perfil', 'admin'].includes(v) && !(v === vista && parcela) && <AvisoUbicacion ir={ir} />}
        <LimiteDeError donde={`vista:${v}`} llave={v} onSalir={v !== 'mapa' ? () => ir('mapa') : undefined}><Suspense fallback={<Carga />}>{vistaDe(v)}</Suspense></LimiteDeError>
      </Entrada>
    </Activity>
  ))
  const boton = 'grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground'
  // UN solo botón para los tres modos (pedido): cada toque pasa al siguiente
  // (claro → oscuro → sistema) y el icono gira al cambiar.
  const SIGUE = { claro: 'oscuro', oscuro: 'sistema', sistema: 'claro' }
  const ICONO_TEMA = { claro: SunIcon, oscuro: MoonIcon, sistema: MonitorIcon }
  const IconoTema = ICONO_TEMA[modo]
  const accionTema = temaFijo ? null : (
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
      {(nueva || nuevaMontada) && <LimiteDeError donde="asistente" llave={nueva}><Suspense fallback={null}><NuevaParcela abierta={nueva} editar={editando} onCerrar={() => { cerradaEn.current = performance.now(); setNueva(false); setTimeout(() => setEditando(null), 450) }} movil={movil} verParcela={(id) => ir('parcelas', id)} /></Suspense></LimiteDeError>}
    </>
  )

  if (movil) {
    return (
      <>
        <CajonMovil abierto={menuAbierto} setAbierto={setMenuAbierto} ir={ir} tema={tema} salir={salir}>
          <div className={cn('flex h-full justify-center', enMarco && 'items-center bg-sidebar')}>
            <Telefono enMarco={enMarco} vista={vista} ir={ir} campana={campana} accionTema={accionTema} onPrefs={() => setMenuAbierto(true)} onNueva={abrirNueva} pantalla={pantalla} />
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
      {/* Como Frida: en pantallas anchas el armazón se centra sobre el fondo, con un margen que CRECE
          con la pantalla (92 % del ancho, entre 1 480 y 2 560 px): en 1 920 deja ~77 px por lado en
          vez de los ~220 del tope fijo de antes (reportado); en pantallas chicas llena todo. */}
      <div className="mx-auto flex h-full max-w-[clamp(1480px,92vw,2560px)]">
        {/* Plegada mide JUSTO la celda del ícono más su margen (Barra.jsx: px-2 + size-10 = 3.5rem) y crece con
            la letra (× escala). Con 60 px fijos los íconos quedaban 2 px a la izquierda del centro y, al 140 %,
            9 px corridos con el sello y las iniciales cortados (las celdas miden en rem). Así quedan al centro
            a cualquier tamaño y en la misma columna al plegar y desplegar. Desplegada mide 252 × escala (15.75rem): también crece con la letra. */}
        <motion.aside animate={{ width: (plegada ? 56 : 252) * escala }} initial={false} transition={resortes.firme} className="relative h-full shrink-0 overflow-hidden supports-[overflow:clip]:overflow-clip">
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
        <main className="relative my-2 me-2 flex min-w-0 flex-1 flex-col overflow-hidden supports-[overflow:clip]:overflow-clip rounded-2xl bg-background shadow-[0_0_0_1px_var(--border),0_1px_2px_color-mix(in_srgb,var(--foreground)_5%,transparent)]">
          <header className="flex h-14 shrink-0 items-center gap-2 border-b px-5">
            <nav aria-label="Ruta" className="flex min-w-0 items-center gap-1.5 text-sm">
              <span className="text-muted-foreground">SIMDES</span><ChevronRightIcon className="size-3.5 text-muted-foreground/60" />
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.b key={vista} className="font-medium" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>{NOMBRE[vista]}</motion.b>
              </AnimatePresence>
            </nav>
            <div className="ms-auto flex items-center gap-1">
              {campana}{accionTema}
              {/* El asistente crece desde este botón y regresa a él (ver NuevaParcela: `data-origen-nueva`). */}
              <span data-origen-nueva="" data-guia="nav-nueva" className="group/nueva ms-2 inline-flex rounded-full shadow-[0_1px_1px_color-mix(in_srgb,var(--primary)_40%,transparent),0_3px_6px_-1px_color-mix(in_srgb,var(--primary)_30%,transparent),0_8px_16px_-6px_color-mix(in_srgb,var(--primary)_35%,transparent)] transition-transform duration-300 ease-(--resorte) hover:scale-[1.04] active:scale-[0.97] motion-reduce:transition-none">
                {/* La acción principal de la app: relleno primario sólido, sombra en capas y un «+» con su propio disco que da un cuarto de vuelta con rebote al pasar. */}
                <DropletButton onClick={abrirNueva} disabled={mapaNaciendo} title={mapaNaciendo ? 'Preparando el mapa…' : undefined} className="h-10 ps-2 pe-4 font-semibold">
                  <span className="grid size-6 place-items-center rounded-full bg-primary-foreground/20 transition-transform duration-500 ease-(--resorte) group-hover/nueva:rotate-90 motion-reduce:transition-none"><PlusIcon className="size-4" /></span>
                  Nueva parcela{cupo?.restantes === 0 && <span className="font-normal opacity-80">, {cupo.usados} de {cupo.limite}</span>}
                </DropletButton>
              </span>
            </div>
          </header>
          {/* El mapa (WebGL) no respeta el border-radius + overflow del panel mientras se compone: sus
              esquinas de abajo salían cuadradas. clip-path sí lo recorta (y aquí, no en <main>, que
              perdería su filo de sombra). */}
          {/* layoutScroll: motion sabe que este contenedor se desplaza. Sin él, lo que se desliza con
              layoutId (el subrayado de las pestañas) medía mal tras bajar y caía desde arriba. */}
          <motion.div layoutScroll data-scroll-app="" className={cn('relative isolate min-h-0 flex-1 surcos', vista === 'mapa' ? 'overflow-hidden supports-[overflow:clip]:overflow-clip [clip-path:inset(0_round_0_0_var(--radius-2xl)_var(--radius-2xl))]' : 'overflow-x-hidden overflow-y-auto')}>{pantalla}</motion.div>
          {/* Lo que se abre ENCIMA del contenido (el detalle de una parcela) se pinta
              aquí, por portal: cubre el área visible de la hoja, bajo el encabezado,
              sin importar cuánto mida la lista ni por dónde vaya el scroll. */}
          <div id="capa-hoja" className="pointer-events-none absolute inset-x-0 top-14 bottom-0 z-(--z-panel)" />
        </main>
      </div>
      {comunes}
    </div>
  )
}

/**
 * Cada pantalla entra subiendo o bajando según hacia dónde quedó (la dirección del menú), y al volver a
 * una que estaba oculta regresa al desplazamiento donde la dejaste. Con <Activity> ya no hay salida
 * animada (la que se va se oculta de golpe): queda la entrada, que es la que se mira.
 *
 * Los efectos de layout se quitan al ocultarse y vuelven al mostrarse (https://react.dev/reference/react/Activity),
 * así que este corre en CADA entrada. La animación es del navegador (WAAPI), sin estado de React ni
 * cuadros después de terminar. La primera pantalla de la app no anima (como antes, `initial={false}`).
 */
let primeraPantalla = true
function Entrada({ direccion, className, children }) {
  const caja = useRef(null)
  const desplazado = useRef(0)
  const dir = useRef(direccion)
  dir.current = direccion
  useLayoutEffect(() => {
    const el = caja.current
    const lienzo = el?.closest('[data-scroll-app]')
    if (lienzo) lienzo.scrollTop = desplazado.current
    const quieto = document.documentElement.classList.contains('sin-movimiento') || matchMedia('(prefers-reduced-motion: reduce)').matches
    if (primeraPantalla) primeraPantalla = false
    else if (!quieto) el?.animate([{ opacity: 0, transform: `translateY(${dir.current * 24}px)` }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' })
    // Al ocultarse: dónde ibas (se lee ANTES de que React la oculte, todavía con su alto).
    return () => { if (lienzo) desplazado.current = lienzo.scrollTop }
  }, [])
  return <div ref={caja} className={className}>{children}</div>
}

/**
 * El Dock se aparta al bajar y vuelve al subir, como en las apps del teléfono.
 *
 * Los umbrales son GRANDES a propósito: con unos pocos píxeles el Dock bailaría
 * en cada rebote del dedo, que es justo lo que molesta de las barras que se
 * esconden mal. Se mide el recorrido SEGUIDO en una dirección, no el último
 * movimiento, y volver cuesta la mitad que irse: aparecer de más estorba menos
 * que desaparecer de más.
 */
const OCULTAR_TRAS = 96   // px seguidos hacia abajo para que se vaya
const MOSTRAR_TRAS = 48   // px seguidos hacia arriba para que vuelva
const NUNCA_ANTES_DE = 140 // arriba del todo siempre está a la vista

function useDockQueSeAparta(refLienzo, vista) {
  const [oculto, setOculto] = useState(false)
  // Al cambiar de pantalla vuelve: el recorrido de la anterior no dice nada de esta.
  useEffect(() => setOculto(false), [vista])
  useEffect(() => {
    const lienzo = refLienzo.current
    if (!lienzo) return undefined
    // No solo la pantalla: también lo que se desplaza a pantalla completa encima de ella (el detalle de una
    // parcela, `data-scroll-detalle`). Antes al bajar por el detalle el Dock se quedaba encima (reportado).
    // `scroll` no burbujea, pero sí se ve en la fase de captura del documento: un solo oyente para todos.
    const cuenta = (el) => el === lienzo || el.matches?.('[data-scroll-detalle]')
    const anteriores = new WeakMap()
    let seguido = 0
    const alDesplazar = (e) => {
      const el = e.target
      if (!cuenta(el)) return
      const y = Math.max(0, el.scrollTop) // iOS rebota a negativo al estirar
      const d = y - (anteriores.get(el) ?? y)
      anteriores.set(el, y)
      if (Math.abs(d) < 2) return // ruido del dedo quieto
      // Pantalla que apenas se desplaza: esconder el Dock ahí solo despista.
      if (el.scrollHeight - el.clientHeight < el.clientHeight) { setOculto(false); return }
      seguido = Math.sign(d) === Math.sign(seguido) ? seguido + d : d
      if (y < NUNCA_ANTES_DE) { setOculto(false); return }
      if (seguido > OCULTAR_TRAS) setOculto(true)
      else if (seguido < -MOSTRAR_TRAS) setOculto(false)
    }
    // Lo que se cierra (el detalle) devuelve el Dock: su desplazable ya no existe para decir «subí».
    const ver = () => { seguido = 0; setOculto(false) }
    document.addEventListener('scroll', alDesplazar, { capture: true, passive: true })
    addEventListener('simdes:ver-dock', ver)
    return () => { document.removeEventListener('scroll', alDesplazar, { capture: true }); removeEventListener('simdes:ver-dock', ver) }
  }, [refLienzo, vista])
  return oculto
}

/** El teléfono: título grande que se encoge al desplazar (como iOS), el contenido y el magnify-dock abajo. */
function Telefono({ enMarco, vista, ir, campana, accionTema, onPrefs, onNueva, pantalla }) {
  const cuenta = useCuenta()
  const mapaNaciendo = useMapaEnTransicion()
  const { puedeAdministrar } = useAuth()
  const conteos = useConteos()
  const [encogido, setEncogido] = useState(false)
  // El título grande va DENTRO de lo que se desplaza (se mueve y rebota con el contenido, como en iOS):
  // antes se encogía su alto al pasar 24 px y el contenido daba un salto de 44 px, que en el rebote parpadeaba.
  // El chico de la barra aparece cuando el grande sale de la vista (IntersectionObserver: sin umbrales que tiemblen).
  const titulo = useRef(null)
  const lienzo = useRef(null)
  useEffect(() => {
    const el = titulo.current, raiz = lienzo.current
    if (!el || !raiz) { setEncogido(false); return undefined }
    const io = new IntersectionObserver(([e]) => setEncogido(!e.isIntersecting), { root: raiz, threshold: 0, rootMargin: '-8px 0px 0px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [vista])
  // El alto REAL del Dock (con la zona segura del iPhone) para lo que flota encima, como el mapa.
  const dock = useRef(null)
  const dockOculto = useDockQueSeAparta(lienzo, vista)
  // Con el cajón del mapa abierto, el Dock va CON el mapa (que se encoge a 0.9 desde la orilla izquierda y se corre a la
  // derecha): la misma transformación, aplicada a su centro. Antes se quedaba quieto encima del panel de capas (reportado).
  const dockS = useTransform(cajonMapa.p, (v) => 1 - 0.1 * v)
  const dockX = useTransform(cajonMapa.p, (v) => {
    const r = dock.current?.getBoundingClientRect()
    return v * cajonMapa.ancho - 0.1 * v * (r ? r.left + r.width / 2 : window.innerWidth / 2)
  })
  const dockY = useTransform(cajonMapa.p, (v) => {
    const r = dock.current?.getBoundingClientRect()
    return 0.1 * v * (window.innerHeight / 2 - (r ? r.top + r.height / 2 : window.innerHeight - 50))
  })
  useEffect(() => {
    const el = dock.current
    if (!el) return undefined
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--alto-dock', `${Math.ceil(el.getBoundingClientRect().height)}px`))
    ro.observe(el)
    return () => { ro.disconnect(); document.documentElement.style.removeProperty('--alto-dock') }
  }, [])
  const apps = [
    { id: 'mapa', running: vista === 'mapa', name: 'Mapa', icon: <MapIcon />, tile: 'bg-[color-mix(in_srgb,var(--chart-2)_16%,var(--card))] text-info-foreground' },
    { id: 'parcelas', running: vista === 'parcelas', name: 'Mis parcelas', icon: <SproutIcon />, tile: 'bg-[color-mix(in_srgb,var(--chart-1)_16%,var(--card))] text-success-foreground' },
    // El asistente se abre creciendo desde aquí hacia arriba y al cerrar regresa (`origen`).
    { id: 'nueva', name: 'Nueva parcela', icon: <PlusIcon />, tile: 'bg-primary text-primary-foreground', principal: true, origen: true, deshabilitada: mapaNaciendo, motivo: 'preparando el mapa' },
    { id: 'resumen', running: vista === 'resumen', name: 'Mi resumen', icon: <GaugeIcon />, tile: 'bg-[color-mix(in_srgb,var(--chart-3)_22%,var(--card))] text-warning-foreground' },
    // Solo el técnico ve Administración; los demás (agricultor, invitado), en ese lugar, su perfil:
    // abre el menú de cuenta y Preferencias.
    puedeAdministrar
      ? { id: 'admin', running: vista === 'admin', name: 'Administración', icon: <BarChart3Icon />, tile: 'bg-[color-mix(in_srgb,var(--chart-4)_18%,var(--card))] text-foreground', badge: conteos.pendientes || undefined }
      : { id: 'perfil', running: vista === 'perfil', name: 'Mi perfil', icon: <UserRoundIcon />, tile: 'bg-[color-mix(in_srgb,var(--chart-2)_14%,var(--card))] text-info-foreground' },
  ].map((a) => ({ ...a, running: a.id === vista }))
  return (
    <div className={cn('relative flex h-full w-full flex-col overflow-hidden supports-[overflow:clip]:overflow-clip bg-background', enMarco && 'h-[min(844px,calc(100vh-32px))] w-[390px] rounded-[46px] border-[10px] border-foreground/85 shadow-2xl')}>
      <header className={cn('z-(--z-barra) shrink-0 bg-background/95 px-4 pt-[max(12px,env(safe-area-inset-top))] pb-2 transition-[border-color] duration-200', encogido || vista === 'mapa' ? 'border-b' : 'border-b border-transparent')}>
        <div className="flex h-9 items-center gap-1">
          <Sello className="size-7" tecnico={puedeAdministrar} />
          <AnimatePresence>{encogido && vista !== 'mapa' && <motion.b initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="ms-2 font-semibold">{NOMBRE[vista]}</motion.b>}</AnimatePresence>
          {/* En el mapa, su buscador (vistas/Mapa.jsx lo pone aquí con un portal). */}
          {/* Siempre montado (oculto fuera del mapa): el mapa se queda montado y oculto (<Activity>) con su
              portal aquí, y un hueco nuevo en cada visita dejaba un cuadro sin buscador al volver. */}
          <div id="cabecera-mapa" className={cn('mx-2 flex min-w-0 flex-1', vista !== 'mapa' && 'hidden')} />
          <span className="ms-auto flex shrink-0 items-center">{campana}{accionTema}
            <button type="button" onClick={onPrefs} aria-label="Tu cuenta y preferencias" className="ms-1 grid size-8 place-items-center rounded-full bg-info/14 font-semibold text-[11px] text-info-foreground">{cuenta.iniciales}</button>
          </span>
        </div>
      </header>
      {/* isolate: lo de adentro (columnas alzadas, encabezados pegajosos) nunca sube encima del Dock. */}
      {/* overflow-x-hidden: nada que se pase de ancho deja recorrer la pantalla de lado (Mi resumen se movía). */}
      {/* En el marco de teléfono, el mapa redondeado con el marco (clip-path: el WebGL se salía del radio). */}
      <div className="relative flex min-h-0 flex-1 flex-col">
      <motion.div layoutScroll ref={lienzo} data-scroll-app="" className={cn('relative isolate min-h-0 flex-1 surcos', vista === 'mapa' ? 'overflow-hidden supports-[overflow:clip]:overflow-clip' : 'overflow-x-hidden overflow-y-auto overscroll-y-contain pb-[calc(var(--alto-dock,5rem)+1.5rem)]', vista === 'mapa' && enMarco && '[clip-path:inset(0_round_0_0_36px_36px)]')}>
        {vista !== 'mapa' && <h1 ref={titulo} key={vista} className="px-4 pt-1 font-semibold text-[30px] leading-[44px] tracking-tight">{NOMBRE[vista]}</h1>}
        {pantalla}
      </motion.div>
      {/* Lo que se abre ENCIMA del contenido (el detalle de una parcela, la edición del perfil), justo bajo la
          cabecera: como `fixed` dentro de la pantalla quedaba DEBAJO de la cabecera y sus botones no se veían
          hasta jalar hacia abajo (reportado). Es un panel: va encima del Dock (z-panel, ver index.css); el Dock
          vuelve al cerrarlo. */}
      <div id="capa-hoja" className="pointer-events-none absolute inset-0 z-(--z-panel)" />
      </div>
      <motion.div ref={dock} animate={{ y: dockOculto ? '135%' : '0%' }} transition={resortes.asienta}
        className="pointer-events-none absolute inset-x-0 bottom-0 z-(--z-barra) flex justify-center pb-[max(14px,env(safe-area-inset-bottom))]">
        <motion.div style={{ x: dockX, y: dockY, scale: dockS }} className="pointer-events-auto"><MagnifyDock apps={apps} size={46} magnification={60} onOpen={(a) => (a.id === 'nueva' ? onNueva() : ir(a.id))} /></motion.div>
      </motion.div>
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
function CajonMovil({ abierto, setAbierto, ir, tema, salir, children }) {
  const cuenta = useCuenta()
  const enMenu = useDeferredValue(abierto)
  const letra = useEscalaTexto()
  const ancho = typeof window === 'undefined' ? 320 : Math.min(window.innerWidth * (letra > 1.15 ? 0.92 : 0.84), 380 * letra)
  const p = useMotionValue(0)
  const x = useTransform(p, [0, 1], [0, -ancho])
  const escala = useTransform(p, [0, 1], [1, 0.9])
  const tapon = useTransform(p, (v) => (v > 0 ? (28 * v + 1) / 29 : 0)) // 29 px fijos y `scale` (compositor), no width/height por cuadro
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
    // `overflow: clip` (no `hidden`): un contenedor `hidden` sigue siendo desplazable por código, y un foco o un
    // scrollIntoView sobre algo fuera de la vista (el «Salir» del menú cerrado, una guía) lo corría de lado:
    // la app entera quedaba movida ~70 px a la izquierda, sin que nadie deslizara (reportado en 390 px).
    // `clip` recorta igual pero no se deja desplazar. Donde no existe (Safari < 16) queda `hidden`.
    <div className="relative h-full overflow-hidden supports-[overflow:clip]:overflow-clip bg-sidebar">
      <motion.nav aria-label="Menú de la cuenta" style={{ x: menuX, opacity: menuOp, width: ancho }}
        // `isolate`: abierto, el menú queda sin transformación ni opacidad (sin contexto de apilamiento propio)
        // y el z-10 de la barra fija de Preferencias le pintaba ENCIMA a la sombra de la app: la cortaba.
        className="absolute inset-y-0 right-0 isolate flex flex-col" inert={!abierto}>
        <div className="flex items-center gap-3 px-4 pt-[max(18px,env(safe-area-inset-top))] pb-4">
          {/* Tocar tu foto o tu nombre lleva a tu perfil */}
          <button type="button" onClick={() => { cerrar(); ir('perfil') }} className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-1 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-info/14 font-semibold text-info-foreground">{cuenta.iniciales}</span>
            <span className="grid min-w-0 flex-1 leading-tight"><b className="truncate font-semibold text-[17px]">{cuenta.nombre}</b><small className="truncate text-muted-foreground text-xs">Ver mi perfil</small></span>
          </button>
          <button type="button" onClick={cerrar} aria-label="Cerrar el menú" className="grid size-10 place-items-center rounded-full hover:bg-accent"><XIcon className="size-4" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="mb-5 divide-y overflow-hidden rounded-2xl border bg-card">
            <button type="button" onClick={() => { cerrar(); salir() }} className="flex w-full items-center gap-3 px-3.5 py-3.5 text-left text-destructive-foreground text-sm active:bg-accent"><LogOutIcon className="size-4" />Salir</button>
          </div>
          {/* Diferido: montar todas las Preferencias en el mismo cuadro que arranca el resorte lo congelaba (~0.2 s);
              así React las dibuja por rebanadas, con el menú ya deslizándose. */}
          {enMenu && <Preferencias tema={tema} />}
        </div>
      </motion.nav>

      <motion.div style={{ x, scale: escala, transformOrigin: '100% 50%' }} className="absolute inset-0 overflow-hidden supports-[overflow:clip]:overflow-clip bg-background">
        {children}
        {/* Esquinas tapadas (no recortadas): el mapa WebGL se salía del radio al transformarse. */}
        {/* 1 px más afuera que la tarjeta: el lienzo escalado se suaviza un píxel más allá de su orilla y asomaba
            como un filo oscuro junto a la esquina (ese píxel de más queda bajo la sombra, que va encima). */}
        {[['-top-px -left-px', '100% 100%', '0% 0%'], ['-top-px -right-px', '0% 100%', '100% 0%'], ['-bottom-px -left-px', '100% 0%', '0% 100%'], ['-bottom-px -right-px', '0% 0%', '100% 100%']].map(([sitio, centro, origen]) => (
          <motion.span key={sitio} aria-hidden="true" className={`pointer-events-none absolute z-50 size-[29px] ${sitio}`}
            style={{ scale: tapon, transformOrigin: origen, background: `radial-gradient(ellipse farthest-side at ${centro}, transparent 98%, var(--sidebar) 100%)` }} />
        ))}
        {/* Abierto: la pantalla entera se toca para cerrar o se arrastra de vuelta */}
        {abierto && <motion.div className="absolute inset-0 z-40 touch-none" onTap={cerrar}
          onPan={(_, i) => p.set(Math.max(0, Math.min(1, 1 - i.offset.x / ancho)))} onPanEnd={soltar} />}
      </motion.div>
      {/* La sombra va EN UNA CAPA ENCIMA, con la misma transformación: las esquinas se tapan con el color
          plano del fondo y, con la sombra en la tarjeta (debajo de los tapones), ahí el fondo sombreado
          quedaba cortado por una esquina clara (reportado: «se queda con una franjita blanca»). Una sombra
          solo se pinta por fuera de su forma redondeada, así que encima no tapa nada del contenido. */}
      <motion.div aria-hidden="true" style={{ x, scale: escala, opacity: p, transformOrigin: '100% 50%' }} className="pointer-events-none absolute inset-0 rounded-[28px] shadow-[0_30px_60px_-20px_rgb(0_0_0/0.45)]" />
      {/* Cerrado: la orilla derecha abre el menú siguiendo al dedo. Va DEBAJO de lo que se abre a pantalla
          completa (#capa-hoja, un panel: más arriba en la escala de index.css): con z-40 quedaba encima del
          detalle de una parcela o de la ficha de una cuenta, y deslizar desde la orilla para pasar a SU pestaña
          vecina abría este menú del armazón, el que está detrás (reportado). Encima de la pantalla normal sí
          queda: lo que ella tiene adentro vive en su propio `isolate`. */}
      {!abierto && <motion.div aria-hidden="true" className="absolute inset-y-0 right-0 z-[18] w-4 touch-none"
        onPan={(_, i) => p.set(Math.max(0, Math.min(1, -i.offset.x / ancho)))} onPanEnd={soltar} />}
    </div>
  )
}

