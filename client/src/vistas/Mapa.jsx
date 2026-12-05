import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Recorrido, guiaVista, marcarGuiaVista } from '@/simdes/Recorrido'
import { Marcado } from '@/simdes/Marcado'
import { GestoModo } from '@/simdes/GestoGuia'
import { useModoEntrada } from '@/lib/modoEntrada'
import { AnimatePresence, motion, useMotionValue } from 'motion/react'
import { createPortal } from 'react-dom'
import { ArrowRightIcon, BookOpenIcon, BoxIcon, BuildingIcon, ChevronRightIcon, CopyrightIcon, CrosshairIcon, DropletsIcon, LayersIcon, LeafIcon, MapPinIcon, PanelLeftOpenIcon, RulerIcon, SearchIcon, SproutIcon, StoreIcon, TreesIcon, WavesIcon, XIcon } from 'lucide-react'
import { Badge } from '@/components/coss/badge'
import { Button } from '@/components/coss/button'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@/components/coss/tooltip'
import { ConnectorSearch } from '@/components/devl/connector-search'
import { DropletButton } from '@/components/devl/droplet-button'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { SeccionesDeslizables } from '@/simdes/SeccionesDeslizables'
import { LenteMapa, AnilloMapa } from '@/simdes/LenteMapa'
import { LeyendaViva } from '@/simdes/LeyendaViva'
import { InvitaParcela } from '@/simdes/InvitaParcela'
import { cn } from '@/lib/utils'
import { resortes } from '@/lib/resortes'
import { EQUIPO } from '@/lib/equipo'
import { useMisParcelas } from '@/lib/misParcelas'
import { usePreferencias } from '@/lib/preferencias'
import { Hojita } from '@/simdes/Hojita'
import { MapaVivo } from '@/mapa/MapaVivo'
import { HAY_WEBGL } from '@/mapa/webgl'
import { IndicadorGiro } from '@/mapa/IndicadorGiro'
import { AvisoPreparando3d } from '@/mapa/AvisoPreparando3d'
import { cuandoPinte, fotografiar } from '@/mapa/fotoMapa'
import { soltarReservado } from '@/mapa/motor'
import { useVista } from '@/mapa/vista'
import { SIN_ACEL, useGestoCerrar } from '@/lib/gestoCerrar'
import { PanelCapas } from '@/mapa/PanelCapas'
import { DIMENSIONES, mesDe } from '@/mapa/clima'
import { GRUPOS, grupoEnBase } from '@/mapa/estilo'
import { ZOOM, buscarLugares } from '@/mapa/Buscador'
import { BROTE, useGelatina } from '@/lib/resortes'
import { CajonMapa } from '@/mapa/CajonMapa'
import { BotonMapa, ColumnaMapa, botonMapa, botonesMapa } from '@/mapa/Brujula'
import { Creditos } from '@/mapa/Creditos'
import { Ilustracion } from '@/simdes/Ilustracion'
import { precargarIlustracion, rutaGenerica } from '@/lib/ilustraciones'

// Sin WebGL, el mapa básico en 2D (Leaflet): solo lo descarga quien lo necesita.
const MapaBasico = lazy(() => import('@/mapa/MapaBasico'))
const ElMapa = HAY_WEBGL ? MapaVivo : MapaBasico

// Los consejos del mapa (los de la gota de ayuda de la app).
// El consejo de Hojita NACE de Hojita y, al cerrarlo (× o lanzándolo), REGRESA a ella: crece y se encoge con su
// origen en el centro de Hojita (lo pone la medición de la unión), como gelatina (ancho y alto con resortes
// distintos, subamortiguados: llega pasándose y tiembla). La opacidad cambia rápido: lo que se lee es el rebote.
const OPACIDAD_LIQUIDA = { duration: 0.08 }
const TARJETA_CONSEJO = {
  brota: { scaleX: 0.05, scaleY: 0.05, opacity: 0 },
  vivo: { scaleX: 1, scaleY: 1, opacity: 1, transition: { scaleX: { type: 'spring', stiffness: 240, damping: 16 }, scaleY: { type: 'spring', stiffness: 320, damping: 19 }, opacity: OPACIDAD_LIQUIDA } },
  sale: { scaleX: 0.05, scaleY: 0.05, opacity: 0, transition: { scaleX: { type: 'spring', stiffness: 260, damping: 26 }, scaleY: { type: 'spring', stiffness: 200, damping: 24 }, opacity: { ...OPACIDAD_LIQUIDA, delay: 0.3 } } },
}
const CONTENIDO_CONSEJO = {
  brota: { opacity: 0 },
  vivo: { opacity: 1, transition: { duration: 0.12 } },
  sale: { opacity: 1 }, // se va entero con la tarjeta (apagarlo antes dejaba un bloque blanco vacío viajando a Hojita)
}
const CONSEJOS = [
  ['Toca una parcela', 'Su propuesta se abre en el panel: **potencia, costo** y si ya tiene pozo.'],
  ['Busca lo que sea', 'Tus parcelas, un pueblo, una comisaría o un negocio: **escríbelo arriba** de la hoja.'],
  ['Las capas', 'Relieve muestra el terreno y Clima cuánta agua pide el campo, cuánta llueve o cuánto sol hay. **Toca el mapa** para leer el valor.'],
  ['En 3D', 'Inclina el mapa con dos dedos (o el botón 3D): en Calles se levantan edificios y puentes, y en Relieve el terreno. **Plano gasta menos batería**.'],
  ['El punto azul', 'Es el pozo. Si falta, la parcela **queda en borrador** hasta que lo marques.'],
]
// La bienvenida (la de la app anterior, Bienvenida.jsx): qué es SIMDES y dónde está cada cosa.
// Cada paso que habla de una herramienta la SEÑALA y dice en una frase cómo se usa (reportado: el de
// «Busca» no enseñaba el buscador ni el botón de «mi ubicación»). `abrirBuscar`: en la computadora el
// buscador vive en el panel, que puede estar plegado o en otra pestaña.
const bienvenida = (movil, abrirBuscar) => {
  // «Cómo se conecta» del PDF, con un ejemplo: en el teléfono la forma angosta (letra más grande; en el
  // globo no hay cómo ampliarla). Se pide desde el saludo para que al llegar ya esté.
  const sistema = rutaGenerica('sistema', movil ? 'angosta' : undefined)
  return [
  { titulo: '¡Hola! Bienvenido a SIMDES', animo: 'saludo', tono: 'bien', alEntrar: () => precargarIlustracion(sistema), texto: 'Aquí **planeas el riego solar** de tu milpa: dibujas tu parcela, dices qué siembras y te digo **qué bomba y cuántos paneles** necesita, y cuánto cuesta.' },
  { titulo: 'Así funciona el riego solar', animo: 'contento', tono: 'info', ancho: 620,
    texto: 'El sol le da a **los paneles**, el controlador mueve **la bomba** dentro del pozo y el agua sube por la tubería hasta tus surcos: **riega mientras hay sol**. Este es un ejemplo; cuando calcules tu parcela, el dibujo sale con sus medidas.',
    dibujo: <Ilustracion ruta={sistema} ampliable={false} proporcion={movil ? 420 / 205 : 527 / 176}
      alt="Un sistema de riego solar armado: los paneles, el controlador, la bomba dentro del pozo bajo el nivel del agua y la tubería hasta los surcos con su cinta de goteo" /> },
  // Cómo moverse, según lo que la persona usa de verdad (dedo, ratón, teclado): modo de entrada, no el ancho de pantalla.
  { titulo: 'Cómo moverte por el mapa', animo: 'contento', tono: 'info',
    dibujo: () => <GestoModo gesto="mover" />,
    texto: (m) => (m.tactil
      ? '**Arrastra con un dedo** para moverte, **pellizca con dos** para acercar y **gíralos** para girar o inclinar el mapa. **Mantén presionado** para abrir un menú.'
      : `**Arrastra** para moverte, usa **la rueda del ratón** para acercar y **clic derecho** (o **Ctrl** y arrastrar) para girar e inclinar. Los botones **+ y −** también acercan.${m.teclado ? ' Con el teclado: **flechas** para moverte, **+ y −** para acercar.' : ''}`) },
  { objetivo: movil ? '#cabecera-mapa' : 'input[placeholder^="Buscar"]', bloquear: false, alTocar: 'minimizar', alEntrar: movil ? undefined : abrirBuscar, titulo: 'Busca tu terreno',
    texto: 'Toca **este buscador** y escribe el nombre de **tu pueblo, tu comisaría o un negocio** cercano. Elige uno de la lista y el mapa te lleva; mientras buscas me hago a un lado. Tus parcelas también salen aquí.' },
  { objetivo: '[aria-label="Mi ubicación"]', tocable: true, titulo: 'O ve a donde estás', tono: 'info',
    texto: 'Toca **este botón** y el mapa se va a donde estás (sirve si estás en tu terreno). El navegador te pedirá **permiso para ver tu ubicación**: elige **Permitir**.' },
  { objetivo: '[aria-label="Capas del mapa"]', titulo: 'Las capas', texto: 'Con **este botón** cambias a **Satélite** para reconocer tu terreno, o ves **el relieve, la lluvia y el sol** de cada lugar.' },
  { objetivo: 'nav-parcelas', titulo: 'Mis parcelas', texto: 'Aquí ves lo que trazas: **se queda guardado**, con su propuesta, su pozo y lo que le falta.' },
  { objetivo: 'nav-resumen', titulo: 'Mi resumen', texto: 'Aquí ves lo que le falta a cada parcela, sus propuestas y **los PDF** para llevar al banco o a la reunión del ejido.' },
  { objetivo: 'hojita', titulo: 'Si te atoras, tócame', animo: 'feliz', tono: 'bien', texto: 'Cuando te atores, **tócame** y te doy **consejos de lo que estás viendo**; desde ahí repites esta guía con **Guíame paso a paso**.' },
  { objetivo: 'nav-nueva', titulo: '¿Marcamos tu primera parcela?', animo: 'festejando', tono: 'bien', alTocar: true, boton: 'Ahora no', texto: 'Toca **Nueva parcela**: marcas las esquinas de tu terreno y en cinco pasos sale su riego. Te acompaño.' },
  ]
}
const ESTADOS_PARCELA = [['var(--chart-1)', 'Con propuesta'], ['var(--chart-3)', 'Borrador, sin pozo'], ['var(--agua)', 'Pozo', 'punto']]
const num = (v, d = 0) => Number(v).toLocaleString('es-MX', { maximumFractionDigits: d })
// La regla de «Qué ver» de estilo.js (soloEn / noEn) por id de grupo, para la leyenda.
export const grupoIdEnBase = (id, base) => { const g = GRUPOS.find((x) => x.id === id); return g ? grupoEnBase(g, base) : true }
// El consejo de Hojita y la tarjeta del mapa conviven mientras no se encimen; si se enciman, cede
// la más antigua (la regla de las piezas flotantes del mapa viejo).
const caja = (sel) => document.querySelector(sel)?.getBoundingClientRect()
function seEnciman() {
  const a = caja('[data-tarjeta-hud]'), b = caja('.popup-simdes:not(.popup-tapada) .maplibregl-popup-content')
  return Boolean(a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)
}
const PESTANAS = [{ value: 'buscar', label: <><MapPinIcon className="size-3.5" />Parcelas y lugares</> }, { value: 'capas', label: <><LayersIcon className="size-3.5" />Capas</> }, { value: 'leyenda', label: <><BookOpenIcon className="size-3.5" />Leyenda</> }]
// Cuando no caben las tres (teléfono, ventana angosta o letra grande; la Leyenda se salía) se compactan
// por pasos SOLO si hace falta, midiendo el ancho real (usePestanasQueQuepan): 0 = completas; 1 = Leyenda
// solo ícono; 2 = las otras sin ícono; 3 = «Buscar» en vez de «Parcelas y lugares»; 4 = las tres solo
// ícono. El nombre queda para el lector de pantalla y, con cursor, en un globo al pasar encima.
const soloIcono = (Icono, nombre) => (
  <Tooltip>
    <TooltipTrigger render={<span className="-mx-3 grid h-7 place-items-center px-3" />}><Icono className="size-4" /><span className="sr-only">{nombre}</span></TooltipTrigger>
    <TooltipPopup sideOffset={8}>{nombre}</TooltipPopup>
  </Tooltip>
)
export const PESTANAS_NIVELES = [PESTANAS, ...[
  [{ value: 'buscar', label: <><MapPinIcon className="size-3.5" />Parcelas y lugares</> }, { value: 'capas', label: <><LayersIcon className="size-3.5" />Capas</> }],
  [{ value: 'buscar', label: 'Parcelas y lugares' }, { value: 'capas', label: 'Capas' }],
  [{ value: 'buscar', label: <><MapPinIcon className="size-3.5" />Buscar</> }, { value: 'capas', label: 'Capas' }],
  [{ value: 'buscar', label: soloIcono(MapPinIcon, 'Parcelas y lugares') }, { value: 'capas', label: soloIcono(LayersIcon, 'Capas') }],
].map((dos) => [...dos, { value: 'leyenda', label: soloIcono(BookOpenIcon, 'Leyenda') }])]
/** Las opciones de PESTANAS_NIVELES que caben en la barra (`ref` va en su caja); mide el ancho real, no la ventana. */
export function usePestanasQueQuepan(niveles = PESTANAS_NIVELES) {
  const [caja, ref] = useState(null)
  const [nivel, setNivel] = useState(0)
  useLayoutEffect(() => {
    const g = caja?.querySelector('[role=radiogroup]')
    if (g && g.clientWidth > 0 && g.scrollWidth > g.clientWidth + 1 && nivel < niveles.length - 1) setNivel(nivel + 1)
  })
  // Si la barra cambia de ancho (ventana, panel, giro), se vuelve a empezar desde la más amplia.
  useEffect(() => {
    if (!caja) return undefined
    let ancho = caja.clientWidth
    const ro = new ResizeObserver(() => { if (Math.abs(caja.clientWidth - ancho) > 2) { ancho = caja.clientWidth; setNivel(0) } })
    ro.observe(caja)
    return () => ro.disconnect()
  }, [caja])
  return [ref, niveles[nivel]]
}

// Del mundo de SIMDES a lo que entiende el buscador de devl (connector-search).
export const deParcela = (p) => ({
  id: `p:${p.id}`, tipo: 'parcela', name: p.nombre, icon: SproutIcon, tone: p.cifras ? 'success' : 'warning', datos: p,
  category: [p.municipio, p.areaM2 ? `${num(p.areaM2 / 10000, 2)} ha` : null, p.estado].filter(Boolean).join(', '),
})
export const deLugar = (x, k) => ({
  id: `l:${k}:${x.lat}:${x.lng}`, tipo: x.clase === 'negocio' ? 'negocio' : 'lugar', name: x.nombre, category: x.sub ?? '',
  icon: x.clase === 'negocio' ? StoreIcon : ['city', 'town'].includes(x.clase) ? BuildingIcon : MapPinIcon, tone: x.clase === 'negocio' ? 'warning' : 'info',
  datos: { lng: x.lng, lat: x.lat, zoom: ZOOM[x.clase] ?? 15, nombre: x.nombre, sub: x.sub },
})

/** ¿Teléfono? Primero QUÉ aparato es (lib/equipo.js: iPhone, Android con «Mobile»; el iPad y la tableta Android no, y
 *  una ventana angosta de computadora tampoco); solo si el sistema no se reconoce decide el ancho (<768 px). */
function useTelefono() {
  const sabe = EQUIPO.sistema.nombre !== 'desconocido'
  const [angosto, setAngosto] = useState(() => matchMedia('(max-width: 767px)').matches)
  useEffect(() => {
    if (sabe) return undefined
    const m = matchMedia('(max-width: 767px)')
    const f = () => setAngosto(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [sabe])
  return sabe ? EQUIPO.forma === 'telefono' : angosto
}

/**
 * El mapa, con todo lo suyo en UNA hoja (como Apple o Google Maps): en el teléfono sube por
 * escalones desde abajo, en la computadora es un panel a la izquierda. Dentro, con piezas de devl:
 * el buscador (connector-search: tus parcelas, pueblos y negocios, y el detalle de cada uno), las
 * capas y la leyenda. Sobre el mapa solo queda Hojita y la columna de controles, que es líquida.
 */
export default function Mapa({ movil, abrirParcela, abrirNueva, parcelaInicial = null, suelto = false }) {
  const { datos: misParcelas } = useMisParcelas()
  const parcelas = misParcelas?.parcelas
  const [selId, setSelId] = useState(null)
  // Llegando de «Ver en el mapa» (/mapa/<id>): la cámara ya nació sobre ella (camaraEnParcela); aquí
  // solo se ELIGE en cuanto llegan los datos, una vez, sin volar.
  const elegidaDeRuta = useRef(null)
  useEffect(() => {
    if (!parcelaInicial || !parcelas?.length || elegidaDeRuta.current === parcelaInicial) return
    const p = parcelas.find((x) => String(x.id) === String(parcelaInicial))
    if (!p) return
    elegidaDeRuta.current = parcelaInicial
    setSelId(p.id)
  }, [parcelaInicial, parcelas])
  // Base, datos del estado y «Qué ver»: la vista COMPARTIDA con el asistente de la parcela nueva (mapa/vista.js).
  const [{ capa, datos, grupos, mes: mesVista }] = useVista()
  const [clima, setClima] = useState(null) // lo que dijo el mapa al pintar el dato (la leyenda viva lo lee)
  const [en3d, setEn3d] = useState(false)
  // El tema industrial vive en Preferencias (lib/preferencias.js), no en el panel del mapa.
  const [{ mapaIndustrial: industrial, consejos }] = usePreferencias()
  // Escritorio: el buscador es una barra siempre a la vista que se abre al tocarla o con Ctrl K (⌘K en Mac).
  const [buscadorAbierto, setBuscadorAbierto] = useState(false)
  // La lente (abajo a la derecha) abre el anillo de las bases y las familias de «lo que ves».
  const [anillo, setAnillo] = useState(false)
  // Teléfono (<768 px): el panel de antes, un cajón lateral con «Parcelas y lugares», «Capas» y «Leyenda».
  const telefono = useTelefono()
  const entrada = useModoEntrada()
  const [pestana, setPestana] = useState('buscar')
  const [cajon, setCajon] = useState(false)
  const abrirCajon = (tab) => { if (tab) setPestana(tab); setCajon(true) }
  const [cajaPestanas, opcionesPestanas] = usePestanasQueQuepan()
  const [ayuda, setAyuda] = useState(false)
  const { gesto: gestoConsejo } = useGestoCerrar(() => setAyuda(false)) // lanzarlo hacia cualquier lado = ✕ (regresa a Hojita)
  const [consejo, setConsejo] = useState(0)
  // El consejo se abre o se cierra: las banderitas del clima se apartan de él (al terminar de entrar).
  useEffect(() => { const t = setTimeout(() => mapa.current?.recolocarTarjetas?.(), 260); return () => clearTimeout(t) }, [ayuda])
  const mapa = useRef(null)
  const rumbo = useMotionValue(0) // el giro del mapa, sin volver a pintar la vista
  const dameMapa = useCallback(() => mapa.current?.mapa(), [])
  // Con el asistente de la parcela nueva abierto, App.jsx pide soltar el mapa (`suelto`) para no
  // tener dos WebGL vivos. Solo se suelta el MapaVivo: esta vista sigue montada y al volver conserva
  // la parcela elegida, el panel, la búsqueda y la tarjeta abierta. Mientras el mapa renace se ve la
  // foto de su último cuadro, que se desvanece cuando el nuevo ya pintó sus teselas.
  const [vivo, setVivo] = useState(!suelto)
  const [foto, setFoto] = useState(null)
  const tarjetaGuardada = useRef(null)
  useEffect(() => {
    if (!suelto) {
      // Renace en cuanto el mapa del asistente se fue (nunca dos WebGL a la vez), con tope por si acaso. Si el del
      // asistente quedó en reserva (mapa/motor.js), muere ya: si no, su lienzo haría esperar el tope entero.
      if (vivo) return undefined
      soltarReservado()
      const t0 = performance.now()
      let cuadro = 0
      const intentar = () => { if (!document.querySelector('.maplibregl-canvas') || performance.now() - t0 > 1500) setVivo(true); else cuadro = requestAnimationFrame(intentar) }
      intentar()
      return () => cancelAnimationFrame(cuadro)
    }
    tarjetaGuardada.current = mapa.current?.tarjeta?.() ?? null
    setFoto(fotografiar(mapa.current?.mapa()))
    setVivo(false)
    // Soltarlo a propósito (el asistente trae SU mapa) no es esconderlo: no queda en reserva, muere en cuanto
    // MapaVivo se desmonta (el siguiente tick, tras su limpieza). Nunca dos mapas vivos en un equipo viejo.
    const t = setTimeout(soltarReservado, 0)
    return () => clearTimeout(t)
  }, [suelto]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!vivo || !foto) return undefined
    let soltar = () => {}
    // Un turno después: en desarrollo StrictMode crea el mapa dos veces y el primero ya no existe.
    const t = setTimeout(() => { const m = mapa.current?.mapa(); if (m) soltar = cuandoPinte(m, () => setFoto(null)); else setFoto(null) })
    return () => { clearTimeout(t); soltar() }
  }, [vivo]) // eslint-disable-line react-hooks/exhaustive-deps
  const inclinacion = useMotionValue(0)
  const [hueco, setHueco] = useState(null) // teléfono: el sitio del buscador en la cabecera
  useEffect(() => { setHueco(movil ? document.getElementById('cabecera-mapa') : null) }, [movil])
  const [creditos, setCreditos] = useState(false)
  // Sin WebGL, el aviso de «Modo básico» va en la fila de «Créditos» (MapaBasico lo pone aquí).
  const [huecoBasico, setHuecoBasico] = useState(null)
  // Lo que se escribe para buscar: el campo de la cabecera (teléfono) o el de la barra (computadora).
  const [consulta, setConsulta] = useState('')
  const [altoMapa, setAltoMapa] = useState(800)
  const caja = useRef(null)
  useEffect(() => { const el = caja.current; if (!el) return undefined; const ro = new ResizeObserver(() => setAltoMapa(el.clientHeight)); ro.observe(el); return () => ro.disconnect() }, [])
  // Se abre el menú de rendimiento (panelRendimiento.js): si se encima con el consejo, el consejo se guarda
  // (lo nuevo gana). En el teléfono siempre: al salir la pastilla de la fila el consejo vuelve a subir, justo
  // donde abre el menú.
  useEffect(() => {
    const el = caja.current
    if (!el) return undefined
    const ceder = (e) => {
      const a = e.detail, b = el.querySelector('[data-tarjeta-hud]')?.getBoundingClientRect()
      if (b && (movil || (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top))) setAyuda(false)
    }
    el.addEventListener('simdes:pieza-abre', ceder)
    return () => el.removeEventListener('simdes:pieza-abre', ceder)
  }, [movil])
  const dockPx = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--alto-dock')) || 92

  // El mapa centra lo que se busca en la parte libre: arriba del panel (teléfono) o a su derecha (computadora).
  // Lo que tapará el panel en el escalón al que VA (no lo que tapa a medio camino).
  // En el teléfono el panel se cierra antes de volar: abajo solo tapa el Dock.
  // La columna de controles (derecha) también tapa: lo flotante del mapa (banderitas) no se mete debajo.
  const tapadoEn = () => (movil ? { bottom: Math.round(dockPx() + 8), right: 60 } : { left: 0, right: 64 })
  useEffect(() => { mapa.current?.tapado(tapadoEn()) }, [movil, altoMapa, vivo]) // eslint-disable-line react-hooks/exhaustive-deps
  // El mapa básico llega tarde (carga perezosa): lo tapado se le da en cuanto existe.
  const tapadoAhora = useRef(null)
  tapadoAhora.current = tapadoEn()
  const ponerMapa = useCallback((m) => { mapa.current = m; m?.tapado(tapadoAhora.current) }, [])
  // La bienvenida (como Bienvenida.jsx de la app anterior): la 1a vez que se abre el mapa, cuando ya se ve.
  const [guia, setGuia] = useState(false)
  // Con los consejos de Hojita apagados (Preferencias) no arranca sola; «Guíame paso a paso» la sigue llamando.
  useEffect(() => { if (!consejos || guiaVista('bienvenida')) return undefined; const t = setTimeout(() => setGuia(true), 1500); return () => clearTimeout(t) }, [consejos])
  const terminarGuia = useCallback(() => { setGuia(false); marcarGuiaVista('bienvenida') }, [])
  // «Guíame paso a paso» con la guía minimizada: la retoma en su paso (con `guia` ya en true no pasaba nada).
  const [llamarGuia, setLlamarGuia] = useState(0)
  const pasosGuia = useMemo(() => bienvenida(movil, () => setBuscadorAbierto(true)), [movil])
  // Como la gota de la app: si te quedas quieto un rato, Hojita ofrece ayuda (no mientras guía).
  useEffect(() => { if (movil || guia) return undefined; const t = setTimeout(() => setAyuda(true), 6000); return () => clearTimeout(t) }, [movil, guia])

  // ── El buscador de devl con lo nuestro ─────────────────────────────────
  const items = useMemo(() => (parcelas ?? []).map(deParcela), [parcelas])
  // Lo que abriste hace poco (pueblos, lugares, negocios), para volver de un toque. Solo en este aparato.
  const [recientes, setRecientes] = useState(() => { try { return JSON.parse(localStorage.getItem('simdes:mapa-recientes')) ?? [] } catch { return [] } })
  const buscar = useCallback(async (q) => {
    const t = q.toLowerCase()
    const propias = t ? items.filter((i) => `${i.name} ${i.category} ${i.datos.cultivo ?? ''}`.toLowerCase().includes(t)) : items
    const visitados = recientes.filter((r) => !t || `${r.name} ${r.category}`.toLowerCase().includes(t)).map((r) => ({ ...r, id: `r:${r.id}`, reciente: true, icon: r.tipo === 'negocio' ? StoreIcon : MapPinIcon }))
    return [...visitados, ...propias, ...(await buscarLugares(q)).map(deLugar)]
  }, [items, recientes])
  const grupos3 = useCallback((hits) => [
    { label: 'Visitados hace poco', items: hits.filter((i) => i.reciente) },
    { label: 'Tus parcelas', items: hits.filter((i) => i.tipo === 'parcela') },
    { label: 'Pueblos y lugares', items: hits.filter((i) => i.tipo === 'lugar' && !i.reciente) },
    { label: 'Negocios', items: hits.filter((i) => i.tipo === 'negocio' && !i.reciente) },
  ], [])
  const alAbrir = (item) => {
    if (!item) return
    // En el teléfono el panel se cierra (el mapa vuelve a su lugar) y luego vuela.
    if (movil) { setBuscadorAbierto(false); setCajon(false) }
    if (item.tipo === 'parcela') { setSelId(item.datos.id); mapa.current?.irA(item.datos) } else {
      mapa.current?.volarA(item.datos)
      const { icon, reciente, ...guardable } = item // eslint-disable-line no-unused-vars
      const limpio = { ...guardable, id: String(item.id).replace(/^r:/, '') }
      setRecientes((rs) => {
        const nuevos = [limpio, ...rs.filter((r) => r.id !== limpio.id)].slice(0, 8)
        try { localStorage.setItem('simdes:mapa-recientes', JSON.stringify(nuevos)) } catch { /* solo esta visita */ }
        return nuevos
      })
    }
  }
  const detalle = (item) => (item.tipo === 'parcela' ? <DetalleParcela p={item.datos} abrir={() => abrirParcela(item.datos.id)} ver={() => mapa.current?.irA(item.datos)} />
    : <DetalleLugar l={item} ir={() => mapa.current?.volarA(item.datos)} />)
  const meta = (item) => (item.tipo === 'parcela'
    ? <span className={cn('text-xs tabular-nums', item.datos.cifras ? 'text-muted-foreground' : 'text-warning-foreground')}>{item.datos.cifras?.kwp != null ? `${num(item.datos.cifras.kwp, 2)} kWp` : 'Borrador'}</span>
    : null)

  // Tocar una parcela en el mapa: la hoja sube con su ficha abierta.
  const alTocarParcela = (id) => { setSelId(id); if (telefono) abrirCajon('buscar'); else setBuscadorAbierto(true) }
  // Ctrl K (⌘K en Mac) abre el buscador; Esc o tocar fuera lo cierra (escritorio).
  const cajaBuscador = useRef(null)
  useEffect(() => {
    if (telefono) return undefined // el atajo es de computadora y tableta
    const tecla = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k') return
      e.preventDefault()
      setBuscadorAbierto(true)
      // Teléfono: el campo es el de la cabecera de la app; computadora: el de la barra.
      requestAnimationFrame(() => (movil ? document.querySelector('#cabecera-mapa input') : cajaBuscador.current?.querySelector('input'))?.focus())
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [movil, telefono])
  useEffect(() => {
    if (!buscadorAbierto) return undefined
    // Teléfono: tocar el campo de la cabecera tampoco cierra.
    const fuera = (e) => { if (!cajaBuscador.current?.contains(e.target) && !(movil && e.target.closest?.('#cabecera-mapa'))) setBuscadorAbierto(false) }
    document.addEventListener('pointerdown', fuera)
    return () => document.removeEventListener('pointerdown', fuera)
  }, [movil, buscadorAbierto])
  // Sin parcelas (ya cargadas) y sin escribir nada, el buscador invita a trazar la primera.
  const dameCentro = useCallback(() => mapa.current?.mapa()?.getCenter?.(), [])
  const invitacion = (q) => (parcelas?.length === 0 && !q.trim()
    ? <InvitaParcela centro={dameCentro} irA={(l) => { if (movil) setBuscadorAbierto(false); mapa.current?.volarA(l) }}
      abrirNueva={() => { setBuscadorAbierto(false); abrirNueva?.() }} /> : null)
  const atajo = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'


  // Computadora angosta (barra lateral + ventana de menos de ~1000 px): a la derecha de Hojita no cabe el
  // consejo (a 860 px se salía 148 px del mapa). Entonces baja DEBAJO de ella, unido con su cola hacia
  // arriba y del ancho del hueco que queda hasta la orilla; si ni así cabe, se corre a la izquierda sobre
  // el panel. Se mide al abrirlo y cuando el mapa cambia de tamaño (no en cada cuadro).
  const cajaHojita = useRef(null)
  const [bajo, setBajo] = useState(null) // null = a la derecha de Hojita; { ancho, corre } = debajo
  useLayoutEffect(() => {
    if (movil || !ayuda) return undefined
    const medir = () => {
      const m = caja.current?.getBoundingClientRect(), h = cajaHojita.current?.getBoundingClientRect()
      if (!m || !h) return
      const hueco = m.right - 16 - h.left
      if (hueco - 70 >= 290) { setBajo(null); return }
      const ancho = Math.round(Math.max(220, Math.min(290, hueco)))
      setBajo((b) => (b?.ancho === ancho ? b : { ancho, corre: Math.min(0, Math.round(hueco - ancho)) }))
    }
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(caja.current)
    return () => ro.disconnect()
  }, [movil, ayuda])
  const abajo = !movil && bajo
  // Teléfono: el consejo va entre el botón del panel y la columna de botones. Si ese hueco mide menos de ~17rem (letra
  // grande, 320 px) se MIDE y la tarjeta pasa bajo la fila de arriba, a todo el ancho pero sin llegar a la columna de botones
  // (que no debe quedar tapada); `null` = se queda en su lugar de siempre.
  const [apilada, setApilada] = useState(null)
  useLayoutEffect(() => {
    if (!movil || !ayuda) { setApilada(null); return undefined }
    const medir = () => {
      const f = filaArribaCaja.current, a = filaArriba.current
      if (!f || !a) return
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      const F = f.getBoundingClientRect()
      const hueco = F.width - (3.25 * rem + 8) - (parseFloat(a.style.getPropertyValue('--ancho-hojita')) || 54)
      if (hueco >= 17 * rem) { setApilada(null); return }
      const col = document.querySelector('[data-columna-controles]')?.firstElementChild?.getBoundingClientRect()
      const right = col && col.width > 0 ? Math.max(0, Math.round(F.right - col.left + 8)) : 0
      setApilada((v) => (v?.right === right ? v : { right }))
    }
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(filaArribaCaja.current)
    window.addEventListener('resize', medir)
    return () => { ro.disconnect(); window.removeEventListener('resize', medir) }
  }, [movil, ayuda])
  // Hojita va fuera del líquido, encima de la fila: la fila le guarda su lugar (y el consejo «abajo» se pone
  // bajo ella) con su medida, que cambia con el tamaño de texto.
  const filaArriba = useRef(null)
  useLayoutEffect(() => {
    const h = cajaHojita.current, f = filaArriba.current
    if (!h || !f) return undefined
    const medir = () => { f.style.setProperty('--ancho-hojita', `${h.offsetWidth + (movil ? 8 : 16)}px`); f.style.setProperty('--alto-hojita', `${h.offsetHeight}px`) }
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(h)
    return () => ro.disconnect()
  }, [movil])
  // El consejo se arrastra con gelatina (lib/resortes.js) y nace de Hojita y regresa a ella: su origen de escala es el
  // centro de Hojita (se mide al abrirse y si algo cambia de tamaño, nunca por cuadro).
  const cxConsejo = useMotionValue(0), cyConsejo = useMotionValue(0)
  const gelConsejo = useGelatina(cxConsejo, cyConsejo, undefined, useMotionValue(SIN_ACEL ? 0 : 1)) // sin aceleración, sin gelatina
  const tarjetaConsejo = useRef(null), filaArribaCaja = useRef(null)
  useLayoutEffect(() => {
    if (!ayuda) return undefined
    const medir = () => {
      const f = filaArribaCaja.current, c = tarjetaConsejo.current, h = cajaHojita.current
      if (!f || !c || !h) return
      const F = f.getBoundingClientRect(), H = h.getBoundingClientRect()
      c.style.transformOrigin = `${H.left + H.width / 2 - F.left - c.offsetLeft}px ${H.top + H.height / 2 - F.top - c.offsetTop}px`
    }
    medir()
    const ro = new ResizeObserver(medir)
    for (const el of [tarjetaConsejo.current, cajaHojita.current]) if (el) ro.observe(el)
    return () => ro.disconnect()
  }, [ayuda, movil, abajo])
  const consejoUI = (
    <AnimatePresence>
      {ayuda && (
        // Afuera: dónde va y cómo nace de Hojita y regresa a ella. Adentro: la tarjeta que se arrastra, con gelatina.
        <motion.div ref={tarjetaConsejo} role="status" data-tarjeta-hud=""
          variants={TARJETA_CONSEJO} initial="brota" animate="vivo" exit="sale"
          style={abajo ? { top: 'calc(var(--alto-hojita, 64px) + 8px)', left: abajo.corre, width: abajo.ancho } : apilada ? { top: 'calc(var(--alto-hojita, 64px) + 8px)', left: 0, right: apilada.right } : undefined}
          layout="position" transition={{ layout: resortes.asienta }}
          // Teléfono: Hojita a la derecha, el consejo junto al botón del panel y sin llegar a la columna de botones
          // (bajo Hojita: su mismo ancho). Con la pastilla de rendimiento en su hueco, baja bajo ella sin taparla.
          // Computadora: Hojita junto al panel, el consejo hacia el mapa.
          className={cn('pointer-events-auto absolute top-1 z-10', movil ? 'right-[var(--ancho-hojita,54px)] left-[calc(3.25rem+8px)] group-has-[[data-hueco-rendimiento]>*]/fila:top-[calc(2.75rem+8px)]' : 'top-3 left-[70px] w-[min(290px,calc(100vw-96px))]')}>
          {/* Lanzarlo hacia cualquier lado (lib/gestoCerrar.js) o la × lo cierran: regresa a Hojita. */}
          <motion.div {...gestoConsejo} style={{ x: cxConsejo, y: cyConsejo, ...gelConsejo }} className={cn('relative rounded-2xl border bg-card p-3 text-sm shadow-lg/10', apilada && 'max-h-[calc(100dvh-var(--alto-hojita,64px)-var(--alto-dock,92px)-3rem)] overflow-y-auto')}>
          <motion.div variants={CONTENIDO_CONSEJO}>
          {/* Una fila: el consejo (que se parte por palabras) y, en su propia columna, la × (2.75rem con el dedo). */}
          <div className="flex flex-wrap items-start gap-x-2">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={consejo} className="min-w-[min(5rem,100%)] flex-1 wrap-break-word" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} transition={{ duration: 0.18 }}>
                <p className="font-medium">{CONSEJOS[consejo][0]}</p>
                <p className="mt-0.5 text-muted-foreground"><Marcado texto={CONSEJOS[consejo][1]} tono="bien" /></p>
              </motion.div>
            </AnimatePresence>
            <button type="button" onClick={() => setAyuda(false)} aria-label="Cerrar el consejo de Hojita" className={cn('-me-1.5 -mt-1.5 ms-auto grid shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent', entrada.tactil ? 'size-11' : 'size-7')}><XIcon className="size-3.5" /></button>
          </div>
          <div className="mt-2 flex items-center gap-1">
            {CONSEJOS.map((_, k) => <button key={k} type="button" onClick={() => setConsejo(k)} aria-label={`Consejo ${k + 1}`} className="grid size-6 place-items-center"><span className={cn('h-1.5 rounded-full transition-all', k === consejo ? 'w-4 bg-primary' : 'w-1.5 bg-muted-foreground/35')} /></button>)}
            <button type="button" onClick={() => setConsejo((c) => (c + 1) % CONSEJOS.length)} className="ms-auto flex h-7 items-center gap-1 rounded-full px-2 text-primary text-xs hover:bg-accent">Otro<ChevronRightIcon className="size-3.5" /></button>
          </div>
          <div className="mt-1 border-t pt-2">
            <button type="button" onClick={() => { setAyuda(false); setGuia(true); setLlamarGuia((n) => n + 1) }} className="flex h-7 items-center gap-1.5 rounded-full px-2 font-medium text-primary text-xs hover:bg-accent">Guíame paso a paso<ChevronRightIcon className="size-3.5" /></button>
          </div>
          </motion.div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )

  // Sin transición CSS de `transform` ni active:scale: el prensado lo hace motion (BotonMapa), y las
  // dos a la vez suavizaban cada cuadro dos veces (se sentía lento, como si respirara).
  // Los redondos del mapa con la misma textura que los botones de la app (coss/button.jsx): blancos como un
  // objeto claro de los dibujos de devl; el encendido, con el relieve del principal.
  const boton = botonMapa
  const buscador = (extra) => (
    <ConnectorSearch key={`b-${selId ?? 'nada'}`} defaultOpenId={selId != null ? `p:${selId}` : undefined} sinLayout
      buscar={buscar} grupos={grupos3} renderDetalle={detalle} renderMeta={meta} alAbrir={alAbrir} consulta={consulta} onConsulta={setConsulta} vacioNodo={telefono ? undefined : invitacion}
      textos={{ raiz: 'Mapa', buscar: movil ? 'Parcela, pueblo o negocio' : 'Buscar una parcela, un pueblo o un negocio', vacio: (q) => `No encontré «${q}»`, vacioNota: 'Escribe el nombre de una parcela, un pueblo o un negocio.', contador: (n) => `${n} ${n === 1 ? 'resultado' : 'resultados'}`, ...extra?.textos }}
      {...extra?.props} />
  )
  // Teléfono: SIN campo propio (el campo es el de la cabecera de la app) y la hoja cae encima del mapa, que no se mueve.
  // Computadora: la barra siempre a la vista y la hoja que cae debajo.
  const hojaMovil = buscador({ props: { popover: true, sinCampo: true, abierto: buscadorAbierto, sinPie: true } })
  const barraBuscador = buscador({ textos: { insignia: () => atajo }, props: { popover: true, abierto: buscadorAbierto, onFocusBuscar: () => setBuscadorAbierto(true) } })
  const anilloUI = telefono ? null : <AnilloMapa abierto={anillo} onCerrar={() => setAnillo(false)} mapa={dameMapa} basico={!HAY_WEBGL} movil={movil} />
  const pestanas = (
    <div ref={cajaPestanas} className="min-w-0">
      <LiquidSegments size="sm" aria-label="Qué ver en el panel" value={pestana} fullWidth onValueChange={setPestana} options={opcionesPestanas} />
    </div>
  )
  const cuerpo = (
    <SeccionesDeslizables valor={pestana} valores={PESTANAS.map((x) => x.value)} onCambiar={setPestana}>
      {pestana === 'buscar' && (
        <ConnectorSearch key={`b-${selId ?? 'nada'}`} defaultOpenId={selId != null ? `p:${selId}` : undefined}
          className="max-w-none rounded-none border-0 bg-transparent shadow-none" sinPie sinLayout
          buscar={buscar} grupos={grupos3} renderDetalle={detalle} renderMeta={meta} alAbrir={alAbrir} consulta={consulta} onConsulta={setConsulta}
          textos={{ raiz: 'Mapa', buscar: 'Parcela, pueblo o negocio', vacio: (q) => `No encontré «${q}»`, vacioNota: 'Escribe el nombre de una parcela, un pueblo o un negocio.', contador: (n) => `${n} ${n === 1 ? 'resultado' : 'resultados'}` }} />
      )}
      {pestana === 'capas' && <PanelCapas />}
      {pestana === 'leyenda' && <Leyenda capa={capa} grupos={grupos} clima={clima} datos={datos} industrial={industrial} onCreditos={() => setCreditos(true)} />}
    </SeccionesDeslizables>
  )
  const mapaVivo = (<>
    {vivo && <Suspense fallback={null}><ElMapa ref={ponerMapa} acercarAlTocar tarjetaInicial={tarjetaGuardada.current} huecoLetrero={huecoBasico} className="absolute inset-0" base={capa} grupos={grupos} datos={datos} parcelas={parcelas} selId={selId}
      industrial={industrial} onSel={alTocarParcela} onClima={setClima} onInclinado={setEn3d} onRumbo={(b) => rumbo.set(b)} onInclinacion={(x) => inclinacion.set(x)}
      // Se revisa varias veces: la tarjeta entra con resorte y crece (y se reacomoda) cuando llegan los
      // datos de su riego, así que a los 80 ms todavía no se sabe dónde va a quedar.
      onTarjeta={() => [80, 450, 1000].forEach((ms) => setTimeout(() => { if (seEnciman()) setAyuda(false) }, ms))}
      renderParcela={(p, { fija, cerrar }) => p && <TarjetaParcela p={p} fija={fija} cerrar={cerrar} detalle={() => { cerrar(); alTocarParcela(p.id) }} abrir={() => abrirParcela(p.id)} />} /></Suspense>}
    {/* La foto va sobre el lienzo y bajo la bruma, las tarjetas y los controles; no atrapa toques. */}
    <AnimatePresence>
      {(foto || !vivo) && <motion.div key="foto" aria-hidden="true" className="pointer-events-none absolute inset-0 z-(--z-mapa) bg-muted" ref={(el) => { if (el && foto && el.firstChild !== foto) el.replaceChildren(foto) }}
        exit={{ opacity: 0 }} transition={{ duration: 0.3, ease: 'easeOut' }} />}
    </AnimatePresence>
  </>)
  // Al girar o inclinar: cuántos grados y hacia dónde (pedido), arriba al centro del mapa.
  const indicadorGiro = vivo && HAY_WEBGL && <IndicadorGiro mapa={dameMapa} className="absolute bottom-4 left-1/2 z-(--z-hud) -translate-x-1/2 max-sm:bottom-[calc(var(--alto-dock,92px)+16px)]" />
  // Una pastilla chica, solo si preparar el 3D tarda y es la primera vez en este aparato (mapa/AvisoPreparando3d.jsx).
  const avisoPreparando = vivo && HAY_WEBGL && <div data-tapa-mapa="" className="pointer-events-none absolute bottom-16 left-1/2 z-(--z-hud) -translate-x-1/2 max-sm:bottom-[calc(var(--alto-dock,92px)+64px)]"><AvisoPreparando3d /></div>
  // La columna de controles (la misma en el teléfono y en la computadora), fundida en líquido.
  // + y −: un toque da un paso; dejarlos presionados acerca o aleja sin parar.
  // Hojita y su consejo, arriba y a la vista: en el teléfono a la derecha; en la computadora junto a
  // la barra del panel (Parcelas y lugares · Capas · Leyenda).
  // En la computadora, del alto de la barra del panel (se lee alineada con ella); en el teléfono, del
  // tamaño de los botones.
  const hojita = (
    // Escritorio: una caja del alto de la barra del buscador (48 px) con Hojita centrada: queda a la altura de la barra
    // sin cortarse arriba (con el mapa a 64 px de ella quedaba 9 px más abajo).
    <div ref={cajaHojita} className={cn('relative', !movil && 'flex h-12 items-center pt-1')}>
      <div data-guia="hojita">
      {/* Pedirle ayuda cierra la tarjeta del mapa que esté abierta (no se enciman: cede la más antigua). */}
      <Hojita tam={movil ? 46 : 56} animo={ayuda ? 'pensativo' : 'contento'} señala={ayuda ? 'izquierda' : null} onClick={() => { const abre = !ayuda; setAyuda(abre); if (abre) setTimeout(() => { if (seEnciman()) mapa.current?.cerrarTarjeta() }, 320) }} className="-mx-[3px] drop-shadow-sm" />
      </div>
    </div>
  )
  const controles = (conHojita) => (
    <div className="pointer-events-none flex h-full flex-col justify-end">
      {/* La columna no se funde entre sí (pedido): sin líquido. Si no cabe en el alto (teléfono con la
          letra grande: llegaba hasta Hojita y la tapaba), lo que sobra sigue en otra columna a su izquierda.
          Los botones son los mismos y en el mismo orden que en el asistente de la parcela (mapa/Brujula.jsx). */}
      <ColumnaMapa>
        {conHojita && hojita}
        {botonesMapa({ mapaRef: mapa, rumbo, inclinacion, en3d, webgl: HAY_WEBGL, variants: BROTE, clase: boton,
          final: telefono ? [
            ['capas', <BotonMapa key="capas" variants={BROTE} aria-label="Capas del mapa" aria-pressed={cajon && pestana === 'capas'} onClick={() => abrirCajon('capas')} className={boton(cajon && pestana === 'capas')}><LayersIcon className="size-4" /></BotonMapa>],
            ['leyenda', <BotonMapa key="leyenda" variants={BROTE} aria-label="Leyenda del mapa" aria-pressed={cajon && pestana === 'leyenda'} onClick={() => abrirCajon('leyenda')} className={boton(cajon && pestana === 'leyenda')}><BookOpenIcon className="size-4" /></BotonMapa>],
          ] : [['lente', <LenteMapa key="lente" variants={BROTE} mapa={dameMapa} abierto={anillo} onClick={() => { setAnillo((a) => !a); setAyuda(false) }} />]] }).map(([, nodo]) => nodo)}
      </ColumnaMapa>
    </div>
  )
  // La leyenda de lo que se ve (abajo a la izquierda); «Créditos y fuentes» queda al final de lo desplegado.
  const leyenda = telefono ? null : <LeyendaViva mapa={dameMapa} vivo={vivo} basico={!HAY_WEBGL} movil={movil} base={capa} grupos={grupos} datos={datos} clima={clima} mes={mesDe({ mes: mesVista })} parcelas={parcelas} enBase={grupoIdEnBase} onCreditos={() => setCreditos(true)} />
  // Créditos: dentro de «Lo que ves» (o la pestaña Leyenda en el teléfono) y en Preferencias > Acerca de SIMDES.
  const hojaCreditos = <Creditos abierta={creditos} onCerrar={() => setCreditos(false)} base={capa} />

  // ── Teléfono: el mapa dentro del cajón; el buscador de la cabecera abre el panel ──
  if (movil) {
    const elegida = parcelas?.find((x) => x.id === selId)
    const interior = (
        <>
          {mapaVivo}{indicadorGiro}{avisoPreparando}{anilloUI}
          <Recorrido pasos={pasosGuia} activo={guia} onTerminar={terminarGuia} llamada={llamarGuia} etiqueta="Bienvenida" />
          {/* Hojita arriba a la derecha; el menú del panel arriba a la izquierda; los controles abajo,
              encima del Dock; los créditos abajo a la izquierda. */}
          {/* La fila de arriba: el botón del panel, la pastilla de rendimiento (si está encendida, panelRendimiento.js
              la mete en su hueco) y el consejo; Hojita va encima, a la derecha (la fila le guarda su lugar). */}
          {/* El consejo de Hojita va arriba de la columna de botones (HUD), igual que en la computadora. */}
          <div ref={filaArriba} className="pointer-events-none absolute inset-x-3 top-3 z-(--z-consejo)">
            <div ref={filaArribaCaja} className="group/fila pointer-events-none relative flex items-start pe-[var(--ancho-hojita,54px)]">
              {/* El hueco toma lo que queda hasta Hojita (es contenedor: con poco sitio, la letra grande, la
                  pastilla deja solo los cuadros por segundo; panelRendimiento.js) y nunca se le encima. */}
              <div className="ms-2 flex min-w-0 flex-1 items-start gap-2">
                {/* Teléfono: el botón del panel brota con rebote; con el cajón abierto sobra (el panel ya está abierto y se cierra con ×): se recoge. */}
                {telefono && <motion.div initial={BROTE.oculto} animate={cajon ? { opacity: 0, scale: 0.5 } : BROTE.visible} transition={cajon ? resortes.gota : undefined} inert={cajon} className="pointer-events-auto">
                  <BotonMapa aria-label="Abrir el panel del mapa: parcelas, capas y leyenda" aria-expanded={cajon} onClick={() => abrirCajon()} className={cn(boton(false), 'size-11')}><PanelLeftOpenIcon className="size-[18px]" /></BotonMapa>
                </motion.div>}
                <div data-hueco-rendimiento="" className="@container pointer-events-auto min-w-0 flex-1" />
              </div>
              {consejoUI}
            </div>
            <div className="pointer-events-auto absolute top-0 right-0">{hojita}</div>
          </div>
          {/* Arriba se detiene bajo la fila de Hojita. */}
          <div data-columna-controles="" className="pointer-events-none absolute top-[calc(1.25rem+max(2.75rem,56px))] right-3 bottom-[calc(var(--alto-dock,92px)+12px)] z-(--z-hud)">{controles(false)}</div>
          {/* Con la letra grande, si no caben juntos, el aviso del modo básico sube sobre «Créditos». */}
          <div className="pointer-events-none absolute bottom-[calc(var(--alto-dock,92px)+14px)] left-5 z-(--z-hud) flex max-w-[calc(100%-5.5rem)] flex-wrap-reverse items-center gap-2">{leyenda && <div className="pointer-events-none">{leyenda}</div>}{!HAY_WEBGL && <div ref={setHuecoBasico} className="contents" />}</div>
          {/* La hoja del buscador cae sobre el mapa (no lo empuja) y mide lo que mide su contenido; Hojita queda arriba, sobre ella. */}
          {!telefono && <div ref={cajaBuscador} className="pointer-events-auto absolute inset-x-3 top-[4.5rem] z-(--z-panel)" style={{ '--alto-hoja': 'calc(100dvh - 11rem - var(--alto-dock, 92px))' }}>{hojaMovil}</div>}
        </>
    )
    return (
      <div ref={caja} data-vista-mapa="" className="relative h-full min-h-[480px] overflow-hidden">
        {telefono ? <CajonMapa abierto={cajon} setAbierto={setCajon} titulo="Panel del mapa" cabecera={pestanas} panel={cuerpo}>{interior}</CajonMapa> : interior}
        {/* Lo que abre el panel (buscar, capas y leyenda, o la parcela elegida) va en la cabecera de
            la app, como un buscador: App.jsx deja el hueco #cabecera-mapa. */}
        {hueco && createPortal(
          // Un CAMPO de verdad (antes un botón): tocarlo abre el teclado ahí mismo (en iPhone el
          // teclado solo sale con el toque directo, no con un foco diferido) y el panel con los
          // resultados; lo escrito es el mismo texto que el campo del panel (`consulta`).
          <label className="flex h-9 w-full min-w-0 max-w-80 items-center gap-2 rounded-full border bg-muted/60 px-3 text-muted-foreground text-sm focus-within:border-primary/50 focus-within:bg-card">
            <SearchIcon className="size-4 shrink-0" />
            <input type="search" enterKeyHint="search" autoComplete="off" aria-label="Buscar una parcela, un pueblo o un negocio"
              value={consulta} placeholder={elegida ? elegida.nombre : 'Parcelas y lugares'}
              onFocus={() => (telefono ? abrirCajon('buscar') : setBuscadorAbierto(true))} onChange={(e) => { setConsulta(e.target.value); if (telefono) { if (!cajon || pestana !== 'buscar') abrirCajon('buscar') } else setBuscadorAbierto(true) }}
              className={cn('h-full min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden', elegida && 'placeholder:font-medium placeholder:text-foreground')} />
            {consulta && <button type="button" aria-label="Borrar la búsqueda" onClick={() => setConsulta('')} className="-me-1 grid size-6 shrink-0 place-items-center rounded-full hover:bg-accent"><XIcon className="size-3.5" /></button>}
          </label>, hueco)}
        {hojaCreditos}
      </div>
    )
  }

  // ── Computadora: el panel a la izquierda, el mapa y la columna de controles ──
  return (
    <div ref={caja} data-vista-mapa="" className="relative h-full min-h-[480px] overflow-hidden bg-background">
      {mapaVivo}{indicadorGiro}{avisoPreparando}{anilloUI}
      <Recorrido pasos={pasosGuia} activo={guia} onTerminar={terminarGuia} llamada={llamarGuia} etiqueta="Bienvenida" />
      {/* La columna de controles abajo a la derecha, como en el teléfono (pedido). */}
      <div data-tapa-mapa="" className="pointer-events-none absolute right-4 bottom-4 z-(--z-hud)">{controles(false)}</div>
      {/* La fila de arriba, de la orilla del panel a la derecha: Hojita y, al otro lado, la pastilla de rendimiento.
          El consejo y la pastilla son UN líquido (lib/liquido.jsx): en una ventana angosta se unen; Hojita va
          encima, fuera de él. Lo que tapa el mapa son las piezas, no la fila. */}
      <div ref={filaArriba} className="pointer-events-none absolute top-[17px] right-4 z-(--z-consejo)" style={{ left: 'calc(clamp(360px, 30vw, 440px) + 28px)' }}>
        <div ref={filaArribaCaja} className="pointer-events-none relative flex items-start justify-end ps-[var(--ancho-hojita,80px)]">
          {consejoUI}
          <div data-tapa-mapa="" data-hueco-rendimiento="" className="pointer-events-auto shrink-0" />
        </div>
        <div data-tapa-mapa="" className="pointer-events-auto absolute top-0 left-0">{hojita}</div>
      </div>
      <div data-tapa-mapa="" className="pointer-events-none absolute right-[72px] bottom-4 z-(--z-hud) flex flex-row-reverse items-center gap-2">{!HAY_WEBGL && <div ref={setHuecoBasico} className="contents" />}</div>
      <div data-tapa-mapa="" className="pointer-events-none absolute bottom-4 left-4 z-(--z-hud)">{leyenda}</div>
      {hojaCreditos}
      {/* El buscador de la computadora: la barra siempre a la vista; la lista y el detalle caen debajo al abrirla. */}
      <div ref={cajaBuscador} data-tapa-mapa="" onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented && buscadorAbierto) { setBuscadorAbierto(false); e.target.blur?.() } }}
        className="pointer-events-auto absolute top-4 left-4 z-(--z-panel) w-[clamp(360px,30vw,440px)]">{barraBuscador}</div>
    </div>
  )
}

/**
 * La tarjeta de una parcela en su popup del mapa, con la misma cara que su detalle en el buscador
 * (devl): ícono tintado, nombre y estado, y la potencia en grande. Al pasar el cursor solo se
 * asoma; fija (un toque en el teléfono) trae «Ver detalle» y «Abrir».
 */
function TarjetaParcela({ p, fija, cerrar, detalle, abrir }) {
  const kwp = p.cifras?.kwp
  return (
    <div className="grid w-[17rem] gap-3">
      <div className="flex items-start gap-2.5">
        <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl shadow-xs/5', p.cifras ? 'bg-success/14 text-success-foreground' : 'bg-warning/16 text-warning-foreground')}><SproutIcon className="size-[18px]" /></span>
        <div className="min-w-0 flex-1">
          <b className="block truncate font-medium text-sm leading-snug">{p.nombre}</b>
          <small className="block truncate text-muted-foreground text-xs">{[p.municipio, p.areaM2 ? `${num(p.areaM2 / 10000, 2)} ha` : null].filter(Boolean).join(', ')}</small>
        </div>
        {fija && <button type="button" onClick={cerrar} aria-label="Cerrar" className="-me-1 -mt-1 grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"><XIcon className="size-3.5" /></button>}
      </div>
      <div className="flex items-end justify-between gap-3 rounded-xl border bg-background px-3 py-2.5 dark:bg-input/16">
        <div className="min-w-0">
          <small className="block font-medium text-muted-foreground text-xs">Potencia</small>
          <b className="block font-semibold text-[19px] leading-tight tracking-tight tabular-nums">{kwp != null ? `${num(kwp, 2)} kWp` : 'Sin calcular'}</b>
        </div>
        <Badge size="sm" variant={p.tono === 'success' ? 'success' : p.tono === 'info' ? 'info' : 'warning'} className="shrink-0">{p.estado}</Badge>
      </div>
      {fija ? (
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" className="flex-1" onClick={detalle}>Ver detalle</Button>
          <DropletButton size="sm" className="flex-1" onClick={abrir}>Abrir <ArrowRightIcon /></DropletButton>
        </div>
      ) : null}
    </div>
  )
}

/**
 * La ficha de una parcela dentro del buscador. Con jerarquía (pedido: «se ve muy plano, no se sabe
 * qué es importante»): primero en qué va (su estado y qué falta), luego la cifra que decide (la
 * potencia, en grande, con el costo al lado), lo demás en chico, y una sola acción principal.
 */
function DetalleParcela({ p, abrir, ver }) {
  const listo = p.tono === 'success'
  // En cuántas zonas de riego se dividió (cada una con su pozo y su bomba): las cifras las suman.
  const zonas = (p.zonas ?? []).filter((z) => z.punto_equipo).length
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span className={cn('grid size-11 shrink-0 place-items-center rounded-2xl shadow-xs/5', p.cifras ? 'bg-success/14 text-success-foreground' : 'bg-warning/16 text-warning-foreground')}><SproutIcon className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold text-base leading-tight tracking-tight">{p.nombre}</h3>
          <p className="truncate text-muted-foreground text-xs">{[p.municipio, p.cultivo].filter(Boolean).join(', ')}</p>
        </div>
      </div>
      {/* En qué va: el estado con lo que sigue, tintado como su tono */}
      <div className={cn('flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-sm', listo ? 'bg-success/10' : p.tono === 'info' ? 'bg-info/10' : 'bg-warning/12')}>
        <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', listo ? 'bg-success' : p.tono === 'info' ? 'bg-info' : 'bg-warning')} />
        <span className="min-w-0"><b className="block font-medium">{p.estado}</b>{p.detalle && <small className="block text-muted-foreground text-xs">{p.detalle}</small>}</span>
      </div>
      {/* La cifra que decide, en grande; el costo, su segunda */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 rounded-2xl border bg-background p-4 dark:bg-input/16">
        <div className="min-w-0">
          <small className="block font-medium text-muted-foreground text-xs">Potencia de paneles{zonas > 1 ? `, las ${zonas} zonas` : ''}</small>
          <b className="block truncate font-semibold text-[28px] leading-none tracking-tight tabular-nums">{p.cifras?.kwp != null ? <>{num(p.cifras.kwp, 2)}<span className="ms-1 font-medium text-base text-muted-foreground">kWp</span></> : <span className="text-lg text-muted-foreground">Sin calcular</span>}</b>
        </div>
        {p.cifras?.costo != null && <div className="text-right"><small className="block text-muted-foreground text-xs">Costo</small><b className="font-semibold text-lg tabular-nums leading-tight">${num(p.cifras.costo)}</b></div>}
      </div>
      {zonas > 1 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-dashed px-3 py-2.5 text-sm">
          <span aria-hidden className="mt-0.5 flex shrink-0 -space-x-1.5">
            {Array.from({ length: Math.min(zonas, 4) }, (_, i) => <span key={i} className="grid size-5 place-items-center rounded-full bg-info/14 font-semibold text-[10px] text-info-foreground ring-2 ring-popover">{i + 1}</span>)}
          </span>
          <span className="min-w-0"><b className="block font-medium">Dividida en {zonas} zonas de riego</b>
            <small className="block text-muted-foreground text-xs">Cada una con su pozo y su bomba. La potencia y el costo son de las {zonas} juntas.</small></span>
        </div>
      )}
      {/* Lo demás, en chico */}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 px-1 text-sm">
        <div className="flex items-center gap-2"><RulerIcon className="size-3.5 shrink-0 text-muted-foreground" /><dt className="sr-only">Superficie</dt><dd className="tabular-nums">{p.areaM2 ? `${num(p.areaM2 / 10000, 2)} ha` : '—'}</dd></div>
        <div className="flex items-center gap-2"><DropletsIcon className="size-3.5 shrink-0 text-muted-foreground" /><dt className="sr-only">Agua al día</dt><dd className="tabular-nums">{p.cifras?.deficit != null ? `${num(p.cifras.deficit, 1)} m³ al día` : '—'}</dd></div>
      </dl>
      <div className="grid gap-2">
        <DropletButton className="w-full" onClick={abrir}>Abrir la parcela <ArrowRightIcon /></DropletButton>
        <Button variant="ghost" className="w-full text-muted-foreground" onClick={ver}><CrosshairIcon />Ver en el mapa</Button>
      </div>
    </div>
  )
}

function DetalleLugar({ l, ir }) {
  const I = l.icon
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl shadow-xs/5', l.tipo === 'negocio' ? 'bg-warning/16 text-warning-foreground' : 'bg-info/14 text-info-foreground')}><I className="size-5" /></span>
        <div className="min-w-0"><h3 className="truncate font-medium text-sm">{l.name}</h3><p className="truncate text-muted-foreground text-xs">{l.category}</p></div>
      </div>
      <Button className="w-full" onClick={ir}><CrosshairIcon />Ir ahí en el mapa</Button>
    </div>
  )
}


/**
 * La leyenda de lo que está a la vista (como las del mapa viejo: LeyendaVegetacion, LeyendaRaster,
 * LeyendaRiego): la base, cada grupo de «Qué ver» prendido y, si hay, los datos del estado con su
 * escala y su mínimo y máximo. Solo sale lo que se ve.
 */
const L = {
  calle: ['var(--card)', 'Calle o carretera', 'linea'], agua: ['color-mix(in srgb, var(--agua) 35%, var(--background))', 'Agua, mar y cenotes'],
  manglar: ['var(--map-ciudad-manglar)', 'Manglar'], cienaga: ['var(--map-ciudad-cienaga)', 'Ciénaga'], marisma: ['var(--map-ciudad-marisma)', 'Marisma'],
  matorral: ['rgb(128, 140, 70)', 'Matorral'], pastizal: ['rgb(222, 196, 92)', 'Pastizal'], agricola: ['rgb(196, 142, 84)', 'Agrícola'], desnudo: ['rgb(206, 170, 120)', 'Suelo desnudo'],
  edificio: ['color-mix(in srgb, var(--card) 86%, var(--tierra))', 'Edificio'], sombra: ['color-mix(in srgb, var(--tierra) 60%, transparent)', 'Sombra del terreno', 'linea'],
}
const FAMILIAS = [['comida', 'Comida'], ['tienda', 'Tiendas'], ['salud', 'Salud'], ['agro', 'Campo'], ['auto', 'Autos'], ['servicios', 'Servicios'], ['gobierno', 'Gobierno'], ['educacion', 'Escuelas'], ['transporte', 'Transporte']]

export function Leyenda({ capa, grupos, clima, datos, industrial, onCreditos }) {
  const ve = (id) => grupos.includes(id) && grupoEnBase(GRUPOS.find((g) => g.id === id), capa)
  // [ícono, título, nota corta, tono, piezas]: solo lo que se ve; lo tuyo (parcelas, riego) primero.
  const secciones = [
    [SproutIcon, 'Tus parcelas', 'Su estado en el mapa', 'success', ve('parcelas') && ESTADOS_PARCELA],
    [DropletsIcon, 'Riego', 'Al acercarte a una parcela', 'info', (ve('riego') || ve('equipo')) && [['color-mix(in srgb, var(--foreground) 70%, var(--agua))', 'Tubería', 'linea'], ['var(--oro)', 'Cable', 'linea'], ['var(--agua)', 'Aspersor', 'punto'], ['var(--success)', 'Cinta de goteo', 'linea']]],
    [MapPinIcon, { satelite: 'Satélite', relieve: 'Relieve', ciudad: 'Calles' }[capa], 'La base del mapa', 'neutral', capa === 'ciudad' ? [L.calle, L.agua, L.edificio] : capa === 'relieve' ? [L.sombra] : null],
    [WavesIcon, 'Humedales', 'ESA WorldCover y OSM', 'info', capa === 'ciudad' && [L.manglar, L.cienaga, L.marisma]],
    [LeafIcon, 'Uso de suelo', 'Maleza, pastizal y cultivo, de cerca y de lejos', 'warning', capa === 'ciudad' && [L.matorral, L.pastizal, L.agricola, L.desnudo]],
    [LayersIcon, 'Tipo de suelo', 'Estimado a ~500 m: orienta, no sustituye medir', 'warning', ve('suelo') && [['repeating-linear-gradient(45deg, rgb(110,40,30) 0 3px, rgb(255,248,232) 3px 6px)', 'Rayas: tierra arcillosa (roja)'], ['radial-gradient(circle, rgb(30,28,22) 1.5px, rgb(255,248,232) 2px 3px, transparent 3.5px) 0 0 / 7px 7px, rgb(238,232,214)', 'Puntos: tierra arenosa (clara)']]],
    [WavesIcon, 'Agua', 'Cenotes, lagunas y humedales', 'info', capa === 'relieve' && ve('agua') && [L.agua, L.manglar]],
    [RulerIcon, 'Límites', 'INEGI', 'neutral', ve('limites') && [['color-mix(in srgb, var(--foreground) 55%, transparent)', 'Municipio', 'guiones'], ['color-mix(in srgb, var(--foreground) 80%, transparent)', 'Estado', 'linea']]],
    [StoreIcon, 'Negocios y tiendas', 'Su insignia, por giro', 'warning', ve('negocios') && FAMILIAS.map(([f, t]) => [`var(--map-poi-${f})`, t, 'punto'])],
  ].filter(([, , , , items]) => items?.length)
  const todos = clima?.todos ?? []
  const TONO = { success: 'bg-success/14 text-success-foreground', info: 'bg-info/14 text-info-foreground', warning: 'bg-warning/16 text-warning-foreground', neutral: 'bg-muted text-muted-foreground' }
  const muestra = (color, forma) => (
    <span aria-hidden className={cn('shrink-0', forma === 'linea' ? 'h-1.5 w-5 rounded-full' : forma === 'guiones' ? 'h-0 w-5 border-t-2 border-dashed' : forma === 'punto' ? 'size-3 rounded-full ring-2 ring-card' : 'size-4 rounded-md ring-1 ring-foreground/10')}
      style={forma === 'guiones' ? { borderColor: color } : { background: color }} />
  )
  return (
    <div className="grid gap-3 p-3 text-xs">
      {industrial && <p className="flex items-center gap-2 rounded-xl bg-muted/60 px-3 py-2 text-muted-foreground"><BoxIcon className="size-3.5" />Tema industrial: curvas de nivel, retícula y placas (se cambia en Preferencias).</p>}
      {/* Lo más importante: los datos que pintaste, grandes, con su escala del estado. */}
      {datos.length > 0 && (
        <section className="grid gap-3 rounded-2xl border bg-background p-3.5 shadow-xs/5 dark:bg-input/16">
          <header className="flex items-center gap-2"><span className="grid size-7 place-items-center rounded-lg bg-primary/12 text-primary"><LayersIcon className="size-3.5" /></span>
            <span className="min-w-0 flex-1"><b className="block font-semibold text-[13px]">Datos del estado</b><small className="text-muted-foreground">Toca el mapa para leer el valor</small></span></header>
          {clima?.estado === 'error' && <p className="text-destructive-foreground">No se pudo traer: {clima.error}</p>}
          {datos.map((id, k) => {
            const d = DIMENSIONES.find((x) => x.id === id)
            const t = todos.find((x) => x.dim.id === id)
            if (!d) return null
            return (
              <div key={id} className="grid gap-1.5">
                <span className="flex items-baseline gap-2"><b className={cn('font-medium', k === 0 ? 'text-[13px]' : 'text-xs text-muted-foreground')}>{d.label}</b>
                  {k === 0 ? <span className="rounded-full bg-primary px-1.5 py-px text-[10px] text-primary-foreground">en el mapa</span> : <span className="text-[10px] text-muted-foreground">en la tarjeta</span>}</span>
                <span className={cn('relative block overflow-hidden rounded-full', k === 0 ? 'h-3' : 'h-1.5', !t && clima && 'animate-pulse')} style={{ background: `linear-gradient(to right, ${d.stops.join(', ')})` }} />
                <span className="flex justify-between text-muted-foreground tabular-nums">{t ? <><span>{num(t.min, d.d)} {d.unidad}</span><span className="text-[10.5px]">menos ← → más</span><span>{num(t.max, d.d)} {d.unidad}</span></> : clima ? <span>Pintando el estado…</span> : null}</span>
              </div>
            )
          })}
        </section>
      )}
      {ve('vegetacion') && (
        <section className="grid gap-2 rounded-2xl border bg-background p-3.5 dark:bg-input/16">
          <header className="flex items-center gap-2"><span className={cn('grid size-7 place-items-center rounded-lg', TONO.success)}><TreesIcon className="size-3.5" /></span>
            <span className="min-w-0 flex-1"><b className="block font-semibold text-[13px]">Vegetación</b><small className="text-muted-foreground">Altura de las copas, árboles en 3D de cerca</small></span></header>
          <span className="block h-3 rounded-full" style={{ background: 'linear-gradient(to right, color-mix(in srgb, var(--success) 40%, var(--card)), color-mix(in srgb, var(--success) 65%, var(--card)), color-mix(in srgb, var(--success) 85%, black), color-mix(in srgb, var(--success) 65%, black))' }} />
          <span className="flex justify-between text-muted-foreground tabular-nums"><span>3 m, matorral</span><span>25 m, selva alta</span></span>
        </section>
      )}
      {secciones.map(([I, titulo, nota, tono, items]) => (
        <section key={titulo} className="grid gap-2.5 rounded-2xl border bg-background p-3.5 dark:bg-input/16">
          <header className="flex items-center gap-2"><span className={cn('grid size-7 place-items-center rounded-lg', TONO[tono])}><I className="size-3.5" /></span>
            <span className="min-w-0 flex-1"><b className="block font-semibold text-[13px]">{titulo}</b><small className="text-muted-foreground">{nota}</small></span></header>
          <ul className="grid grid-cols-2 gap-1.5">
            {items.map(([color, texto, forma]) => (
              <li key={texto} className="flex min-w-0 items-center gap-2 rounded-lg bg-muted/50 px-2 py-1.5">{muestra(color, forma)}<span className="truncate">{texto}</span></li>
            ))}
          </ul>
        </section>
      ))}
      {/* Los créditos de las fuentes (obligatorios por licencia), en su hoja. */}
      <button type="button" onClick={onCreditos} className="flex items-center gap-2 rounded-xl border bg-background px-3 py-2.5 text-left transition-colors hover:bg-accent active:scale-[0.99]">
        <CopyrightIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1"><b className="block font-medium text-[13px]">Créditos y fuentes</b><small className="block truncate text-muted-foreground">Esri, OpenStreetMap, INEGI, NASA y más</small></span>
        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </div>
  )
}
