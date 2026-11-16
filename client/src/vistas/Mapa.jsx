import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Recorrido, guiaVista, marcarGuiaVista } from '@/simdes/Recorrido'
import { Marcado } from '@/simdes/Marcado'
import { AnimatePresence, motion, useMotionValue } from 'motion/react'
import { createPortal } from 'react-dom'
import { ArrowRightIcon, BookOpenIcon, BoxIcon, BuildingIcon, ChevronRightIcon, CopyrightIcon, CrosshairIcon, DropletsIcon, LayersIcon, LeafIcon, LocateFixedIcon, MapPinIcon, MinusIcon, PanelLeftOpenIcon, PlusIcon, RulerIcon, SearchIcon, SproutIcon, StoreIcon, TreesIcon, WavesIcon, XIcon } from 'lucide-react'
import { Badge } from '@/components/coss/badge'
import { Button } from '@/components/coss/button'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@/components/coss/tooltip'
import { ConnectorSearch } from '@/components/devl/connector-search'
import { DropletButton } from '@/components/devl/droplet-button'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { SeccionesDeslizables } from '@/simdes/SeccionesDeslizables'
import { cn } from '@/lib/utils'
import { avisoError } from '@/lib/avisos'
import { useMisParcelas } from '@/lib/misParcelas'
import { usePreferencias } from '@/lib/preferencias'
import { Hojita } from '@/simdes/Hojita'
import { MapaVivo } from '@/mapa/MapaVivo'
import { HAY_WEBGL } from '@/mapa/webgl'
import { IndicadorGiro } from '@/mapa/IndicadorGiro'
import { cuandoPinte, fotografiar } from '@/mapa/fotoMapa'
import { BASES, guardarVista, leerVista } from '@/mapa/vista'
import { DIMENSIONES } from '@/mapa/clima'
import { GRUPOS, GRUPOS_POR_DEFECTO, grupoEnBase } from '@/mapa/estilo'
import { ZOOM, buscarLugares } from '@/mapa/Buscador'
import { HudLiquido, Pieza } from '@/mapa/HudLiquido'
import { HojaEscalones } from '@/mapa/HojaEscalones'
import { CajonMapa } from '@/mapa/CajonMapa'
import { QueVer } from '@/mapa/QueVer'
import { BotonMantener, BotonMapa, Brujula } from '@/mapa/Brujula'
import { Creditos } from '@/mapa/Creditos'

// Sin WebGL, el mapa básico en 2D (Leaflet): solo lo descarga quien lo necesita.
const MapaBasico = lazy(() => import('@/mapa/MapaBasico'))
const ElMapa = HAY_WEBGL ? MapaVivo : MapaBasico

// Los consejos del mapa (los de la gota de ayuda de la app).
const CONSEJOS = [
  ['Toca una parcela', 'Su propuesta se abre en el panel: **potencia, costo** y si ya tiene pozo.'],
  ['Busca lo que sea', 'Tus parcelas, un pueblo, una comisaría o un negocio: **escríbelo arriba** de la hoja.'],
  ['Las capas', 'Relieve muestra el terreno y Clima cuánta agua pide el campo, cuánta llueve o cuánto sol hay. **Toca el mapa** para leer el valor.'],
  ['En 3D', 'Inclina el mapa con dos dedos (o el botón 3D): en Calles se levantan edificios y puentes, y en Relieve el terreno. **Plano gasta menos batería**.'],
  ['El punto azul', 'Es el pozo. Si falta, la parcela **queda en borrador** hasta que lo marques.'],
]
// La bienvenida (la de la app anterior, Bienvenida.jsx): qué es SIMDES y dónde está cada cosa.
const BIENVENIDA = [
  { titulo: '¡Hola! Bienvenido a SIMDES', animo: 'saludo', tono: 'bien', texto: 'Aquí **planeas el riego solar** de tu milpa: dibujas tu parcela, dices qué siembras y te digo **qué bomba y cuántos paneles** necesita, y cuánto cuesta.' },
  { objetivo: ['#cabecera-mapa', 'input[placeholder^="Buscar"]'], bloquear: false, titulo: 'Busca tu terreno', texto: 'Escribe **un pueblo, una comisaría o un negocio** cercano y el mapa te lleva. Tus parcelas también salen aquí.' },
  { objetivo: '[aria-label="Capas del mapa"]', titulo: 'Las capas', texto: 'Cambia a **Satélite** para reconocer tu terreno, o mira el **relieve, la lluvia y el sol** de cada lugar.' },
  { objetivo: 'nav-parcelas', titulo: 'Mis parcelas', texto: 'Lo que trazas **se queda guardado** aquí: su propuesta, su pozo y lo que le falta.' },
  { objetivo: 'nav-resumen', titulo: 'Mi resumen', texto: 'Lo que le falta a cada parcela, sus propuestas y **los PDF** para llevar al banco o a la reunión del ejido.' },
  { objetivo: 'hojita', titulo: 'Si te atoras, tócame', animo: 'feliz', tono: 'bien', texto: 'Te doy **consejos de lo que estás viendo** y desde ahí repites esta guía.' },
  { objetivo: 'nav-nueva', titulo: '¿Marcamos tu primera parcela?', animo: 'festejando', tono: 'bien', alTocar: true, boton: 'Ahora no', texto: 'Toca **Nueva parcela**: marcas las esquinas de tu terreno y en cinco pasos sale su riego. Te acompaño.' },
]
const ESTADOS_PARCELA = [['var(--chart-1)', 'Con propuesta'], ['var(--chart-3)', 'Borrador, sin pozo'], ['var(--agua)', 'Pozo', 'punto']]
const num = (v, d = 0) => Number(v).toLocaleString('es-MX', { maximumFractionDigits: d })
// El consejo de Hojita y la tarjeta del mapa conviven mientras no se encimen; si se enciman, cede
// la más antigua (la regla de las piezas flotantes del mapa viejo).
const caja = (sel) => document.querySelector(sel)?.getBoundingClientRect()
function seEnciman() {
  const a = caja('[data-tarjeta-hud]'), b = caja('.popup-simdes:not(.popup-tapada) .maplibregl-popup-content')
  return Boolean(a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)
}
const DIM_CLIMA = ['et0', 'precipitacion', 'irradiacion', 'evaporacion', 'aptitud']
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

/**
 * El mapa, con todo lo suyo en UNA hoja (como Apple o Google Maps): en el teléfono sube por
 * escalones desde abajo, en la computadora es un panel a la izquierda. Dentro, con piezas de devl:
 * el buscador (connector-search: tus parcelas, pueblos y negocios, y el detalle de cada uno), las
 * capas y la leyenda. Sobre el mapa solo queda Hojita y la columna de controles, que es líquida.
 */
export default function Mapa({ movil, abrirParcela, parcelaInicial = null, suelto = false }) {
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
  const [inicial] = useState(leerVista)
  const [capa, setCapa] = useState(inicial.capa)
  // Los datos de clima y suelo elegidos, en orden: el primero se pinta, las tarjetas dicen todos.
  const [datos, setDatos] = useState(inicial.datos)
  const alternarDato = (id) => setDatos((ds) => (ds.includes(id) ? ds.filter((x) => x !== id) : [...ds, id]))
  const [clima, setClima] = useState(null)
  const [en3d, setEn3d] = useState(false)
  const [grupos, setGrupos] = useState(inicial.grupos)
  useEffect(() => { guardarVista({ capa, datos, grupos }) }, [capa, datos, grupos])
  // El tema industrial vive en Preferencias (lib/preferencias.js), no en el panel del mapa.
  const [{ mapaIndustrial: industrial }] = usePreferencias()
  const [pestana, setPestana] = useState('buscar')
  // El panel de la computadora recuerda si lo dejaste plegado o abierto (al volver, nace así).
  const [escalon, setEscalon] = useState(() => { if (movil) return 'asomada'; try { const e = localStorage.getItem('simdes:mapa-panel'); return e === 'asomada' || e === 'media' || e === 'completa' ? e : 'media' } catch { return 'media' } })
  useEffect(() => { if (!movil) try { localStorage.setItem('simdes:mapa-panel', escalon) } catch { /* solo esta visita */ } }, [escalon, movil])
  const [ayuda, setAyuda] = useState(false)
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
      // Renace en cuanto el mapa del asistente se fue (nunca dos WebGL a la vez), con tope por si acaso.
      if (vivo) return undefined
      const t0 = performance.now()
      let cuadro = 0
      const intentar = () => { if (!document.querySelector('.maplibregl-canvas') || performance.now() - t0 > 1500) setVivo(true); else cuadro = requestAnimationFrame(intentar) }
      intentar()
      return () => cancelAnimationFrame(cuadro)
    }
    tarjetaGuardada.current = mapa.current?.tarjeta?.() ?? null
    setFoto(fotografiar(mapa.current?.mapa()))
    setVivo(false)
    return undefined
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
  // Teléfono: el panel lateral (empuja el mapa a la derecha, como Preferencias).
  const [cajon, setCajon] = useState(false)
  const [creditos, setCreditos] = useState(false)
  const abrirCajon = (tab) => { if (tab) setPestana(tab); setCajon(true) }
  // Cuánto se compactan las pestañas (teléfono y computadora): las que caben en el ancho real.
  const [cajaPestanas, opcionesPestanas] = usePestanasQueQuepan()
  // Lo que se escribe para buscar: UNO para la barra de arriba (teléfono) y el campo del panel.
  const [consulta, setConsulta] = useState('')
  const [altoMapa, setAltoMapa] = useState(800)
  const caja = useRef(null)
  useEffect(() => { const el = caja.current; if (!el) return undefined; const ro = new ResizeObserver(() => setAltoMapa(el.clientHeight)); ro.observe(el); return () => ro.disconnect() }, [])
  const dockPx = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--alto-dock')) || 92

  // El mapa centra lo que se busca en la parte libre: arriba del panel (teléfono) o a su derecha (computadora).
  // Lo que tapará el panel en el escalón al que VA (no lo que tapa a medio camino).
  // En el teléfono el panel se cierra antes de volar: abajo solo tapa el Dock.
  // La columna de controles (derecha) también tapa: lo flotante del mapa (banderitas) no se mete debajo.
  const tapadoEn = (e) => (movil ? { bottom: Math.round(dockPx() + 8), right: 60 } : { left: e === 'asomada' ? 0 : Math.round(Math.min(Math.max(innerWidth * 0.3, 360), 440) + 16), right: 64 })
  useEffect(() => { mapa.current?.tapado(tapadoEn(escalon)) }, [escalon, movil, altoMapa, vivo]) // eslint-disable-line react-hooks/exhaustive-deps
  // El mapa básico llega tarde (carga perezosa): lo tapado se le da en cuanto existe.
  const tapadoAhora = useRef(null)
  tapadoAhora.current = tapadoEn(escalon)
  const ponerMapa = useCallback((m) => { mapa.current = m; m?.tapado(tapadoAhora.current) }, [])
  // La bienvenida (como Bienvenida.jsx de la app anterior): la 1a vez que se abre el mapa, cuando ya se ve.
  const [guia, setGuia] = useState(false)
  useEffect(() => { if (guiaVista('bienvenida')) return undefined; const t = setTimeout(() => setGuia(true), 1500); return () => clearTimeout(t) }, [])
  const terminarGuia = useCallback(() => { setGuia(false); marcarGuiaVista('bienvenida') }, [])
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
    if (movil) setCajon(false)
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
  const alTocarParcela = (id) => { setSelId(id); setPestana('buscar'); if (movil) setCajon(true); else setEscalon((e) => (e === 'asomada' ? 'media' : e)) }

  const consejoUI = (
    <AnimatePresence>
      {ayuda && (
        <motion.div role="status" data-tarjeta-hud="" initial={{ opacity: 0, scale: 0.9, x: movil ? 8 : -8 }} animate={{ opacity: 1, scale: 1, x: 0 }} exit={{ opacity: 0, scale: 0.9, x: movil ? 8 : -8 }}
          transition={{ type: 'spring', stiffness: 420, damping: 30 }} style={{ transformOrigin: movil ? '100% 20px' : '0% 20px' }}
          // Teléfono: deslizarlo hacia ARRIBA lo guarda en Hojita (como el consejo del asistente); sigue al
          // dedo y regresa con resorte si no llega. De lado sigue pasando de consejo (el bloque de adentro).
          drag={movil ? 'y' : false} dragDirectionLock dragSnapToOrigin dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0.7, bottom: 0.08 }}
          whileDrag={{ scale: 0.97 }} onDragEnd={(_, i) => { if (i.offset.y < -48 || i.velocity.y < -450) setAyuda(false) }}
          // Teléfono: Hojita a la derecha, el consejo a su izquierda. Computadora: Hojita junto al panel, el consejo hacia el mapa.
          // Brota de Hojita (su gota escondida) y se queda unido a ella por un cuello, como un globo
          // de diálogo; sin tocar el botón del panel.
          className={cn('absolute top-1 z-10 rounded-2xl border bg-popover p-3 text-sm shadow-lg/10', movil ? 'right-[50px] w-[min(290px,calc(100vw-150px))]' : 'top-3 left-[70px] w-[min(290px,calc(100vw-96px))]')}>
          <button type="button" onClick={() => setAyuda(false)} aria-label="Cerrar el consejo de Hojita" className="absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-accent"><XIcon className="size-3.5" /></button>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={consejo} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} transition={{ duration: 0.18 }}
              drag="x" dragDirectionLock dragConstraints={{ left: 0, right: 0 }} dragElastic={0.3} onDragEnd={(_, i) => { if (Math.abs(i.offset.x) > 50) setConsejo((c) => (c + (i.offset.x < 0 ? 1 : CONSEJOS.length - 1)) % CONSEJOS.length) }}>
              <p className="pe-6 font-medium">{CONSEJOS[consejo][0]}</p>
              <p className="mt-0.5 text-muted-foreground"><Marcado texto={CONSEJOS[consejo][1]} tono="bien" /></p>
            </motion.div>
          </AnimatePresence>
          <div className="mt-2 flex items-center gap-1">
            {CONSEJOS.map((_, k) => <button key={k} type="button" onClick={() => setConsejo(k)} aria-label={`Consejo ${k + 1}`} className="grid size-6 place-items-center"><span className={cn('h-1.5 rounded-full transition-all', k === consejo ? 'w-4 bg-primary' : 'w-1.5 bg-muted-foreground/35')} /></button>)}
            <button type="button" onClick={() => setConsejo((c) => (c + 1) % CONSEJOS.length)} className="ms-auto flex h-7 items-center gap-1 rounded-full px-2 text-primary text-xs hover:bg-accent">Otro<ChevronRightIcon className="size-3.5" /></button>
          </div>
          <div className="mt-1 border-t pt-2">
            <button type="button" onClick={() => { setAyuda(false); setGuia(true) }} className="flex h-7 items-center gap-1.5 rounded-full px-2 font-medium text-primary text-xs hover:bg-accent">Guíame paso a paso<ChevronRightIcon className="size-3.5" /></button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )

  // Sin transición CSS de `transform` ni active:scale: el prensado lo hace motion (BotonMapa), y las
  // dos a la vez suavizaban cada cuadro dos veces (se sentía lento, como si respirara).
  const boton = (activo) => cn('grid size-10 place-items-center rounded-full border shadow-sm transition-colors', activo ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-accent')
  const pestanas = (
    <div ref={cajaPestanas} className="min-w-0">
      <LiquidSegments size={movil ? 'sm' : 'default'} aria-label="Qué ver en el panel" value={pestana} fullWidth
        onValueChange={(v) => { setPestana(v); if (!movil) setEscalon((e) => (e === 'asomada' ? 'media' : e)) }} options={opcionesPestanas} />
    </div>
  )
  const cuerpo = (
        <SeccionesDeslizables modo="wait" valor={pestana} valores={PESTANAS.map((x) => x.value)} onCambiar={(v) => { setPestana(v); if (!movil) setEscalon((e) => (e === 'asomada' ? 'media' : e)) }}>
            {pestana === 'buscar' && (
              <ConnectorSearch key={`b-${selId ?? 'nada'}`} defaultOpenId={selId != null ? `p:${selId}` : undefined}
                className="max-w-none rounded-none border-0 bg-transparent shadow-none" sinPie={movil} sinLayout
                buscar={buscar} grupos={grupos3} renderDetalle={detalle} renderMeta={meta} alAbrir={alAbrir} consulta={consulta} onConsulta={setConsulta}
                textos={{ raiz: 'Mapa', buscar: movil ? 'Parcela, pueblo o negocio' : 'Buscar una parcela, un pueblo o un negocio', vacio: (q) => `No encontré «${q}»`, vacioNota: 'Escribe el nombre de una parcela, un pueblo o un negocio.', contador: (n) => `${n} ${n === 1 ? 'resultado' : 'resultados'}` }} />
            )}
            {pestana === 'capas' && (
              <div className="grid gap-3 p-3">
                <div role="radiogroup" aria-label="Mapa base" className="grid grid-cols-3 gap-1.5">
                  {BASES.map((b) => (
                    <button key={b.value} type="button" role="radio" aria-checked={capa === b.value} onClick={() => setCapa(b.value)}
                      className={cn('grid gap-1 rounded-xl border p-1.5 text-left transition-[border-color,box-shadow]', capa === b.value ? 'border-primary ring-2 ring-primary/20' : 'hover:border-foreground/20')}>
                      <span className="block aspect-[2/1] rounded-lg" style={{ background: b.muestra }} />
                      <span className="px-0.5 font-medium text-xs">{b.label}</span>
                      <span className="px-0.5 text-[10.5px] text-muted-foreground leading-tight">{b.nota}</span>
                    </button>
                  ))}
                </div>
                {/* Datos del estado: VARIOS a la vez y sobre cualquier base. El primero que se elige
                    se pinta (1); los demás se leen en la tarjeta del punto. El mapa básico no los pinta. */}
                {HAY_WEBGL && <div className="grid gap-2 border-t pt-2.5">
                  <div className="flex items-baseline justify-between gap-2"><span className="text-muted-foreground text-xs">Datos del estado</span>
                    {datos.length > 0 && <button type="button" onClick={() => setDatos([])} className="text-primary text-xs hover:underline">Quitar todos</button>}</div>
                  {[['Clima', DIMENSIONES.filter((d) => DIM_CLIMA.includes(d.id))], ['Suelo y agua', DIMENSIONES.filter((d) => !DIM_CLIMA.includes(d.id))]].map(([titulo, lista]) => (
                    <div key={titulo} className="grid gap-1">
                      <span className="text-[11px] text-muted-foreground">{titulo}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {lista.map((d) => {
                          const k = datos.indexOf(d.id)
                          return (
                            <motion.button key={d.id} type="button" aria-pressed={k >= 0} onClick={() => alternarDato(d.id)} whileTap={{ scale: 0.92 }} transition={{ type: 'spring', stiffness: 700, damping: 30 }}
                              title={k === 0 ? 'Este se pinta en el mapa' : k > 0 ? 'Se lee en la tarjeta del punto' : undefined}
                              className={cn('flex h-8 items-center gap-1.5 rounded-full px-3 font-medium text-xs transition-colors', k === 0 ? 'bg-primary text-primary-foreground' : k > 0 ? 'bg-primary/14 text-primary ring-1 ring-primary/30' : 'bg-muted text-muted-foreground hover:bg-accent hover:text-foreground')}>
                              <span className="size-2 shrink-0 rounded-full" style={{ background: `linear-gradient(90deg, ${d.stops[1]}, ${d.stops[3]})` }} />
                              {d.corto}
                              {k >= 0 && <span className={cn('grid size-4 place-items-center rounded-full text-[10px] tabular-nums', k === 0 ? 'bg-primary-foreground/20' : 'bg-primary/15')}>{k + 1}</span>}
                            </motion.button>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                  {datos.length > 1 && <p className="text-[11px] text-muted-foreground">En el mapa se pinta el 1; toca un punto para leer los {datos.length}.</p>}
                </div>}
                {HAY_WEBGL && <QueVer capa={capa} grupos={grupos} setGrupos={setGrupos} />}
              </div>
            )}
            {pestana === 'leyenda' && <Leyenda capa={capa} grupos={grupos} clima={clima} datos={datos} industrial={industrial} onCreditos={() => setCreditos(true)} />}
        </SeccionesDeslizables>
  )
  const mapaVivo = (<>
    {vivo && <Suspense fallback={null}><ElMapa ref={ponerMapa} acercarAlTocar tarjetaInicial={tarjetaGuardada.current} className="absolute inset-0" base={capa} grupos={grupos} datos={datos} parcelas={parcelas} selId={selId}
      industrial={industrial} onSel={alTocarParcela} onClima={setClima} onInclinado={setEn3d} onRumbo={(b) => rumbo.set(b)} onInclinacion={(x) => inclinacion.set(x)}
      // Se revisa varias veces: la tarjeta entra con resorte y crece (y se reacomoda) cuando llegan los
      // datos de su riego, así que a los 80 ms todavía no se sabe dónde va a quedar.
      onTarjeta={() => [80, 450, 1000].forEach((ms) => setTimeout(() => { if (seEnciman()) setAyuda(false) }, ms))}
      renderParcela={(p, { fija, cerrar }) => p && <TarjetaParcela p={p} fija={fija} cerrar={cerrar} detalle={() => { cerrar(); alTocarParcela(p.id) }} abrir={() => abrirParcela(p.id)} />} /></Suspense>}
    {/* La foto va sobre el lienzo y bajo la bruma, las tarjetas y los controles; no atrapa toques. */}
    <AnimatePresence>
      {(foto || !vivo) && <motion.div key="foto" aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 bg-muted" ref={(el) => { if (el && foto && el.firstChild !== foto) el.replaceChildren(foto) }}
        exit={{ opacity: 0 }} transition={{ duration: 0.3, ease: 'easeOut' }} />}
    </AnimatePresence>
  </>)
  // Al girar o inclinar: cuántos grados y hacia dónde (pedido), arriba al centro del mapa.
  const indicadorGiro = vivo && HAY_WEBGL && <IndicadorGiro mapa={dameMapa} className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2 max-sm:bottom-[calc(var(--alto-dock,92px)+16px)]" />
  // La columna de controles (la misma en el teléfono y en la computadora), fundida en líquido.
  // + y −: un toque da un paso; dejarlos presionados acerca o aleja sin parar.
  const activa = (tab) => (movil ? cajon && pestana === tab : pestana === tab && escalon !== 'asomada')
  const abrirTab = (tab) => (movil ? abrirCajon(tab) : (setPestana(tab), setEscalon((e) => (e === 'asomada' ? 'media' : e))))
  // Hojita y su consejo, arriba y a la vista: en el teléfono a la derecha; en la computadora junto a
  // la barra del panel (Parcelas y lugares · Capas · Leyenda).
  // En la computadora, del alto de la barra del panel (se lee alineada con ella); en el teléfono, del
  // tamaño de los botones.
  const hojita = (
    <div className="relative">
      {/* Hojita fuera del líquido (respira); su consejo SÍ entra: se funde con lo que tenga cerca. */}
      <div data-sin-liquido="" data-gota="" data-guia="hojita">
      {/* Pedirle ayuda cierra la tarjeta del mapa que esté abierta (no se enciman: cede la más antigua). */}
      <Hojita tam={movil ? 46 : 64} animo={ayuda ? 'pensativo' : 'contento'} señala={ayuda ? 'izquierda' : null} onClick={() => { const abre = !ayuda; setAyuda(abre); if (abre) setTimeout(() => { if (seEnciman()) mapa.current?.cerrarTarjeta() }, 320) }} className="-mx-[3px] drop-shadow-sm" />
      </div>
      {consejoUI}
    </div>
  )
  const controles = (conHojita) => (
    <HudLiquido className="pointer-events-none">
      {/* La columna no se funde entre sí (pedido): fuera del líquido. */}
      <Pieza data-sin-liquido="" className="pointer-events-auto relative grid gap-1.5">
        {conHojita && hojita}
        <BotonMantener aria-label="Acercar (déjalo presionado para seguir)" paso={() => mapa.current?.acercar()} seguido={() => mapa.current?.zoomSeguido(1) ?? (() => {})} className={boton(false)}><PlusIcon className="size-4" /></BotonMantener>
        <BotonMantener aria-label="Alejar (déjalo presionado para seguir)" paso={() => mapa.current?.alejar()} seguido={() => mapa.current?.zoomSeguido(-1) ?? (() => {})} className={boton(false)}><MinusIcon className="size-4" /></BotonMantener>
        {HAY_WEBGL && <Brujula rumbo={rumbo} inclinacion={inclinacion} orientar={(r, i) => mapa.current?.orientar(r, i)} alNorte={() => mapa.current?.alNorte()} />}
        <BotonMapa aria-label="Mi ubicación" onClick={() => mapa.current?.ubicar().catch((e) => avisoError(e.message))} className={boton(false)}><LocateFixedIcon className="size-4" /></BotonMapa>
        <BotonMapa aria-label="Capas del mapa" aria-pressed={activa('capas')} onClick={() => abrirTab('capas')} className={boton(activa('capas'))}><LayersIcon className="size-4" /></BotonMapa>
        <BotonMapa aria-label="Leyenda del mapa" aria-pressed={activa('leyenda')} onClick={() => abrirTab('leyenda')} className={boton(activa('leyenda'))}><BookOpenIcon className="size-4" /></BotonMapa>
        {/* Plano o en 3D: inclinado se levantan edificios y puentes (y gasta más batería). */}
        {HAY_WEBGL && <BotonMapa aria-pressed={en3d} aria-label={en3d ? 'Ver plano' : 'Ver en 3D'} onClick={() => mapa.current?.inclinar()} className={boton(en3d)}>
          {en3d ? <b className="font-semibold text-[11px]">2D</b> : <BoxIcon className="size-4" />}
        </BotonMapa>}
      </Pieza>
    </HudLiquido>
  )
  // Los créditos son obligatorios por licencia (OSM, Esri, OpenTopoMap): siempre a la vista.
  const botonCreditos = (
    <BotonMapa aria-label="Créditos del mapa" onClick={() => setCreditos(true)}
      className="pointer-events-auto flex h-7 items-center gap-1 rounded-full border bg-card/90 px-2.5 text-[11px] text-muted-foreground shadow-sm backdrop-blur hover:text-foreground">
      <CopyrightIcon className="size-3" />Créditos
    </BotonMapa>
  )
  const hojaCreditos = <Creditos abierta={creditos} onCerrar={() => setCreditos(false)} base={capa} />

  // ── Teléfono: el mapa dentro del cajón; el buscador de la cabecera abre el panel ──
  if (movil) {
    const elegida = parcelas?.find((x) => x.id === selId)
    return (
      <div ref={caja} className="relative h-full min-h-[480px] overflow-hidden">
        <CajonMapa abierto={cajon} setAbierto={setCajon} titulo="Panel del mapa" cabecera={pestanas} panel={cuerpo}>
          {mapaVivo}{indicadorGiro}
          <Recorrido pasos={BIENVENIDA} activo={guia} onTerminar={terminarGuia} etiqueta="Bienvenida" />
          {/* Hojita arriba a la derecha; el menú del panel arriba a la izquierda; los controles abajo,
              encima del Dock; los créditos abajo a la izquierda. */}
          {/* La fila de arriba es UN líquido: el botón del panel y Hojita con su consejo; cuando el
              consejo se acerca al botón, se unen en vez de encimarse. */}
          <div className="pointer-events-none absolute inset-x-3 top-3 z-[11]">
            <HudLiquido className="pointer-events-none relative flex items-start justify-between">
              <div className="pointer-events-auto ms-2">
                <BotonMapa aria-label="Abrir el panel del mapa: parcelas, capas y leyenda" aria-expanded={cajon} onClick={() => abrirCajon()} className={cn(boton(false), 'size-11')}><PanelLeftOpenIcon className="size-[18px]" /></BotonMapa>
              </div>
              <Pieza className="pointer-events-auto relative">{hojita}</Pieza>
            </HudLiquido>
          </div>
          <div className="pointer-events-none absolute right-3 bottom-[calc(var(--alto-dock,92px)+12px)] z-[11]">{controles(false)}</div>
          <div className="pointer-events-none absolute bottom-[calc(var(--alto-dock,92px)+14px)] left-5 z-[11]">{botonCreditos}</div>
        </CajonMapa>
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
              onFocus={() => abrirCajon('buscar')} onChange={(e) => { setConsulta(e.target.value); if (!cajon || pestana !== 'buscar') abrirCajon('buscar') }}
              className={cn('h-full min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden', elegida && 'placeholder:font-medium placeholder:text-foreground')} />
            {consulta && <button type="button" aria-label="Borrar la búsqueda" onClick={() => setConsulta('')} className="-me-1 grid size-6 shrink-0 place-items-center rounded-full hover:bg-accent"><XIcon className="size-3.5" /></button>}
          </label>, hueco)}
        {hojaCreditos}
      </div>
    )
  }

  // ── Computadora: el panel a la izquierda, el mapa y la columna de controles ──
  return (
    <div ref={caja} className="relative h-full min-h-[480px] overflow-hidden bg-background">
      {mapaVivo}{indicadorGiro}
      <Recorrido pasos={BIENVENIDA} activo={guia} onTerminar={terminarGuia} etiqueta="Bienvenida" />
      {/* La columna de controles abajo a la derecha, como en el teléfono (pedido). */}
      <div className="pointer-events-none absolute right-4 bottom-4 z-[11]">{controles(false)}</div>
      <div className="pointer-events-none absolute top-[17px] z-[11]" style={{ left: 'calc(clamp(360px, 30vw, 440px) + 28px)' }}>
        {/* También aquí el consejo brota de Hojita como líquido. */}
        <HudLiquido className="pointer-events-none relative"><Pieza className="pointer-events-auto relative">{hojita}</Pieza></HudLiquido>
      </div>
      <div className="pointer-events-none absolute right-[72px] bottom-4 z-[11]">{botonCreditos}</div>
      {hojaCreditos}
      <HojaEscalones movil={false} escalon={escalon} setEscalon={setEscalon} cabecera={<div className="py-3 ps-3 pe-14">{pestanas}</div>}>
        {cuerpo}
      </HojaEscalones>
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
          <small className="block font-medium text-muted-foreground text-xs">Potencia de paneles</small>
          <b className="block truncate font-semibold text-[28px] leading-none tracking-tight tabular-nums">{p.cifras?.kwp != null ? <>{num(p.cifras.kwp, 2)}<span className="ms-1 font-medium text-base text-muted-foreground">kWp</span></> : <span className="text-lg text-muted-foreground">Sin calcular</span>}</b>
        </div>
        {p.cifras?.costo != null && <div className="text-right"><small className="block text-muted-foreground text-xs">Costo</small><b className="font-semibold text-lg tabular-nums leading-tight">${num(p.cifras.costo)}</b></div>}
      </div>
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
                <span className={cn('relative block overflow-hidden rounded-full', k === 0 ? 'h-3' : 'h-1.5', !t && 'animate-pulse')} style={{ background: `linear-gradient(to right, ${d.stops.join(', ')})` }} />
                <span className="flex justify-between text-muted-foreground tabular-nums">{t ? <><span>{num(t.min, d.d)} {d.unidad}</span><span className="text-[10.5px]">menos ← → más</span><span>{num(t.max, d.d)} {d.unidad}</span></> : <span>Pintando el estado…</span>}</span>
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
