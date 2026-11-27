import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import './mapaBasico.css'
import { MonitorIcon } from 'lucide-react'
import { Hoja } from '@/simdes/Ficha'
import { GRUPOS_POR_DEFECTO, cajaDe, geoParcelas } from './estilo'
import { geoRiego } from './riego'
import { ZOOM_CALLE, traerCultivos } from './MapaVivo'
import { paletaMarcas, paletaPozo, svg, svgPozo } from './marcaParcela'
import { TarjetaMapa } from './TarjetaMapa'
import { crecerConResorte } from './crecerConResorte'
import { HojaMapa } from './HojaMapa'
import { GAMA } from './gama'
import { leerCamara } from './vista'
import { SIN_GRIS, ampliarPadre, esFotoEsri, traerDeRed } from './fotoEsri'
import { usePreferencias } from '@/lib/preferencias'

/**
 * El mapa BÁSICO, en 2D, para quien no tiene WebGL (aceleración gráfica apagada o equipo viejo):
 * Leaflet con las mismas teselas de foto, relieve y calles, las parcelas, sus pozos y su tubería.
 * Misma interfaz que MapaVivo (props y ref) para que Mapa.jsx y el asistente no sepan cuál tienen;
 * lo que es de 3D (girar, inclinar, aplastar árboles) no hace nada. Se carga perezoso: solo lo
 * descarga quien no tiene WebGL.
 *
 * Zoom: Leaflet cuenta con teselas de 256 px y MapLibre con 512, así que el mismo encuadre es un
 * nivel más aquí (Z). La cámara se guarda en la escala de MapLibre para que pasar de uno a otro
 * no cambie de lugar.
 */
const Z = 1
// Tope de zoom de un encuadre, entero (con zoom fraccionario Leaflet deja rayas finas entre teselas).
const tope = (z) => Math.floor(z + Z)
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services'
const BASES = {
  satelite: [
    [`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}${SIN_GRIS}`, { maxNativeZoom: 18 }],
    [`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { maxNativeZoom: 17 }],
  ],
  relieve: [['https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxNativeZoom: 17, subdomains: 'abc' }]],
  ciudad: [['https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxNativeZoom: 19 }]],
}
// Desde qué zoom (de MapLibre) sale cada cosa, como en el mapa normal (estilo.js).
const ZOOM_POZOS = 12, ZOOM_MARCAS_HASTA = 14.5, ZOOM_TUBERIA = 15
const CAMARA = 'simdes:mapa-camara'
// Con densidad de pantalla fraccionaria (1.25, 1.5: Windows, Linux, zoom del navegador) el borde de cada tesela cae a
// media casilla de pantalla y deja pasar el fondo: un hilo claro cada 256 px. Cada tesela se encima 1 px sobre la
// siguiente (la de arriba tapa el sobrante). Con densidad entera no hace falta y estirar solo borraría la imagen.
// ponytail: se decide al crear cada tesela; si cambia el zoom del navegador, las nuevas lo toman y las viejas, al recargar.
const TeselaSolapada = L.TileLayer.extend({
  _initTile(tile) {
    L.TileLayer.prototype._initTile.call(this, tile)
    if (window.devicePixelRatio % 1 === 0) return
    const t = this.getTileSize()
    tile.style.width = `${t.x + 1}px`; tile.style.height = `${t.y + 1}px`
  },
})
const ll = ([lng, lat]) => [lat, lng]
// La foto que Esri no tiene en ese nivel (404, ver fotoEsri.js): el pedazo ampliado del nivel de arriba.
const conPadre = (Capa) => Capa.extend({
  _tileOnError(done, tile, e) {
    if (!esFotoEsri(tile.src) || tile.dataset.ampliada) return Capa.prototype._tileOnError.call(this, done, tile, e)
    tile.dataset.ampliada = '1'
    ampliarPadre(tile.src, traerDeRed).then((datos) => {
      const u = URL.createObjectURL(new Blob([datos], { type: 'image/jpeg' }))
      tile.addEventListener('load', () => URL.revokeObjectURL(u), { once: true })
      tile.src = u // su `load` llama a `done` como cualquier tesela
    }, () => Capa.prototype._tileOnError.call(this, done, tile, e))
  },
})
const TeselaBase = conPadre(TeselaSolapada)

function guardar(m) {
  try {
    const { lng, lat } = m.getCenter(), previa = leerCamara()
    localStorage.setItem(CAMARA, JSON.stringify({ center: [lng, lat], zoom: m.getZoom() - Z, bearing: previa?.bearing ?? 0, pitch: previa?.pitch ?? 0 }))
  } catch { /* sin almacenamiento: solo esta visita */ }
}

export const MapaBasico = forwardRef(function MapaBasico({ base = 'satelite', grupos = GRUPOS_POR_DEFECTO, parcelas, selId, onSel, renderParcela, onTarjeta, tarjetaInicial = null, acercarAlTocar = false, className, children, claseLetrero, huecoLetrero = null, onListo }, ref) {
  const caja = useRef(null)
  const mapa = useRef(null)
  const [listo, setListo] = useState(false)
  const capas = useRef({})
  const flota = useRef(null) // la tarjeta de la computadora (fuera del mapa: ver «La tarjeta»)
  const [tarjeta, setTarjeta] = useState(tarjetaInicial)
  const enHoja = GAMA.tactil || (typeof matchMedia !== 'undefined' && matchMedia('(max-width: 640px)').matches)
  const ultimaHoja = useRef(null)
  const relleno = useRef({ top: 0, right: 0, bottom: 0, left: 0 })
  const props = useRef({})
  props.current = { onSel, onTarjeta, tarjeta, parcelas, acercarAlTocar, base, grupos }
  const encuadradas = useRef(false)

  // ── Montar una vez ──
  useEffect(() => {
    const cam = leerCamara()
    if (cam) encuadradas.current = true
    const m = L.map(caja.current, {
      zoomControl: false, attributionControl: false, // los botones y los créditos son los de la app
      // Zoom entero: con zoom fraccionario Leaflet deja rayas finas entre teselas.
      minZoom: 7 + Z, maxZoom: 20, zoomSnap: 1, wheelPxPerZoomLevel: 90,
      maxBounds: [[18.8, -91.35], [22.5, -86.55]], maxBoundsViscosity: 0.8,
    })
    m.setView(cam ? ll(cam.center) : [20.85, -89.0], cam ? cam.zoom + Z : 7.6 + Z)
    m.on('moveend', () => guardar(m))
    // Como el mapa normal: tocar un punto vacío acerca hasta las calles (si no solo cerraba una tarjeta).
    m.on('click', (e) => {
      const habia = props.current.tarjeta?.fija
      setTarjeta(null)
      if (props.current.acercarAlTocar && !habia && m.getZoom() < tope(ZOOM_CALLE) - 0.5) m.flyTo(e.latlng, tope(ZOOM_CALLE), { duration: 1.1 })
    })
    // Una tarjeta fija se cierra cuando su punto sale de la vista (como en el mapa normal).
    m.on('moveend', () => setTarjeta((t) => (t && !m.getBounds().contains([t.lngLat.lat, t.lngLat.lng]) ? null : t)))
    // Lo de encima, en su orden: parcelas, tubería, chinchetas.
    for (const [nombre, z] of [['parcelas', 410], ['tuberia', 420]]) m.createPane(nombre).style.zIndex = z
    capas.current = { base: L.layerGroup().addTo(m), parcelas: L.layerGroup().addTo(m), tuberia: L.layerGroup(), marcas: L.layerGroup(), pozos: L.layerGroup() }
    // Lo que depende del zoom: chinchetas de lejos, pozos y tubería de cerca.
    const porZoom = () => {
      const z = m.getZoom() - Z, c = capas.current
      const ver = (capa, si) => (si ? capa.addTo(m) : capa.remove())
      ver(c.marcas, z < ZOOM_MARCAS_HASTA); ver(c.pozos, z >= ZOOM_POZOS); ver(c.tuberia, z >= ZOOM_TUBERIA)
    }
    m.on('zoomend', porZoom)
    porZoom()
    // La caja cambia de tamaño (panel, giro del teléfono): Leaflet no se entera solo.
    const roCaja = new ResizeObserver(() => m.invalidateSize({ pan: false }))
    roCaja.observe(caja.current)
    mapa.current = m
    setListo(true)
    onListo?.(m) // quien dibuja encima (el asistente) recibe el Leaflet ya creado
    if (import.meta.env.DEV) window.__mapaBasico = m // solo en desarrollo: para el arnés
    // La telemetría de rendimiento del mapa (cuadros solo al moverse, base, zoom, teselas): se descarga aparte.
    let vivo = true, quitarTelemetria = null
    import('./telemetriaMapaBasico').then(({ conectarTelemetriaMapaBasico }) => { if (vivo) quitarTelemetria = conectarTelemetriaMapaBasico(m, () => ({ base: props.current.base, grupos: props.current.grupos }), Z) })
    return () => { vivo = false; quitarTelemetria?.(); roCaja.disconnect(); m.remove(); mapa.current = null }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Panel de rendimiento (Preferencias → Mapa, o `?rendimiento`), igual que en el mapa normal: la
  // pastilla con los cuadros que mueve Leaflet y la RAM, en su hueco del HUD. Antes solo existía con MapLibre
  // y en el modo básico (Brave sin aceleración) no salía (reportado).
  const [prefs, fijarPref] = usePreferencias()
  useEffect(() => { if (new URLSearchParams(location.search).has('rendimiento')) fijarPref('mapaRendimiento', true) }, [fijarPref])
  useEffect(() => {
    const m = mapa.current
    if (!listo || !m || !prefs.mapaRendimiento) return undefined
    let quitar = null, vivo = true
    import('./panelRendimiento').then(({ montarPanelRendimiento }) => { if (vivo && mapa.current === m) quitar = montarPanelRendimiento(m) })
    return () => { vivo = false; quitar?.() }
  }, [listo, prefs.mapaRendimiento])

  // ── Base ──
  useEffect(() => {
    const g = capas.current.base
    if (!listo || !g) return
    g.clearLayers()
    for (const [url, op] of BASES[base] ?? BASES.satelite) new TeselaBase(url, { maxZoom: 20, crossOrigin: false, ...op }).addTo(g)
  }, [base, listo])

  // ── Parcelas, chinchetas, pozos y tubería ──
  const poligonos = useRef(new Map())
  const verParcelas = grupos.includes('parcelas')
  useEffect(() => {
    const m = mapa.current, c = capas.current
    if (!m) return
    for (const k of ['parcelas', 'marcas', 'pozos', 'tuberia']) c[k].clearLayers()
    poligonos.current = new Map()
    if (!parcelas || !verParcelas) return
    const g = geoParcelas(parcelas)
    const centro = new Map(g.puntos.features.map((f) => [f.id, f.geometry.coordinates]))
    const tocar = (pid, e) => {
      L.DomEvent.stopPropagation(e)
      // Como el mapa normal: en el teléfono, su tarjeta; en la computadora, directo al panel.
      if (GAMA.tactil) setTarjeta({ tipo: 'parcela', id: pid, lngLat: lngLatDe(centro.get(pid)), fija: true })
      else { setTarjeta(null); props.current.onSel?.(pid) }
    }
    for (const f of g.parcelas.features) {
      const pid = f.id
      const p = L.polygon(f.geometry.coordinates[0].map(ll), { pane: 'parcelas', className: `mb-parcela mb-parcela--${f.properties.estado}`, weight: 1.8, fillOpacity: 0.28 })
      p.on('click', (e) => tocar(pid, e))
      if (!GAMA.tactil) {
        // Pasar el cursor asoma su tarjeta (sin atrapar el ratón), como en el mapa normal.
        p.on('mouseover', () => setTarjeta((t) => (t?.fija ? t : { tipo: 'parcela', id: pid, lngLat: lngLatDe(centro.get(pid)), fija: false })))
        p.on('mouseout', () => setTarjeta((t) => (t?.fija ? t : null)))
      }
      p.addTo(c.parcelas)
      poligonos.current.set(pid, p)
    }
    // ponytail: una chincheta por parcela, sin agrupar; agrupar (como el mapa normal) si alguien tiene cientos.
    const paleta = paletaMarcas()
    for (const f of g.puntos.features) {
      const icon = L.divIcon({ className: 'mb-marca', html: svg(f.properties.etapa, paleta), iconSize: [34, 43], iconAnchor: [17, 43] })
      L.marker(ll(f.geometry.coordinates), { icon, keyboard: false })
        .on('click', (e) => { m.flyTo(ll(f.geometry.coordinates), Math.max(m.getZoom(), tope(16.5)), { duration: 0.9 }); tocar(f.id, e) })
        .addTo(c.marcas)
    }
    const pp = paletaPozo()
    for (const f of g.pozos.features) {
      const icon = L.divIcon({ className: 'mb-marca', html: svgPozo(pp, 30), iconSize: [30, 38], iconAnchor: [15, 38] })
      L.marker(ll(f.geometry.coordinates), { icon, keyboard: false, interactive: false }).addTo(c.pozos)
    }
    // De cerca, como el mapa normal: los mecates sembrados del color de su cultivo y la tubería.
    let vivo = true
    traerCultivos().then((colores) => {
      if (!vivo) return
      const r = geoRiego(parcelas, (id) => colores.get(id) ?? null)
      L.geoJSON(r.celdas, { pane: 'parcelas', interactive: false, style: (f) => ({ stroke: false, fillColor: f.properties.color, fillOpacity: 0.42 }) }).addTo(c.tuberia)
      L.geoJSON(r.tuberia, { pane: 'tuberia', interactive: false, style: { className: 'mb-tuberia', weight: 3, lineCap: 'round', lineJoin: 'round' } }).addTo(c.tuberia)
    })
    const b = cajaDe(parcelas)
    if (b && !encuadradas.current) { encuadradas.current = true; m.fitBounds([ll(b[0]), ll(b[1])], { padding: [72, 72], maxZoom: tope(16.5), animate: false }) }
    return () => { vivo = false }
  }, [parcelas, verParcelas, listo])

  // ── Selección ──
  useEffect(() => {
    for (const [pid, p] of poligonos.current) {
      const sel = pid === selId
      p.setStyle({ weight: sel ? 3.2 : 1.8, fillOpacity: sel ? 0.5 : 0.28 })
      if (sel) p.bringToFront()
    }
  }, [selId, parcelas, listo])

  // ── La tarjeta: en la computadora, flotando sobre su punto; en el teléfono, hoja abajo ──
  // No es un L.popup: el mapa va aislado (sus capas no tapan el panel) y la tarjeta, como la del mapa
  // normal (z 12), sí tiene que ir encima del panel. Se acomoda arriba del punto o, si no cabe, abajo;
  // de lado se recorre para no salirse. Mientras el zoom anima, viaja con él.
  useEffect(() => {
    if (tarjeta) props.current.onTarjeta?.(tarjeta)
  }, [tarjeta])
  useLayoutEffect(() => {
    const m = mapa.current, el = flota.current
    if (!m || !el || !tarjeta || enHoja) return undefined
    const tarj = el.firstChild
    const poner = () => {
      const q = m.latLngToContainerPoint([tarjeta.lngLat.lat, tarjeta.lngLat.lng]), W = m.getSize().x
      const w = tarj.offsetWidth, h = tarj.offsetHeight
      const abajo = q.y - h - 22 < 8
      // Sin meterse bajo el panel (lo tapado a la izquierda) ni salirse por la derecha.
      const x = Math.max(relleno.current.left + w / 2 + 8, Math.min(W - relleno.current.right - w / 2 - 8, q.x))
      el.style.transform = `translate(${q.x}px, ${q.y}px)`
      tarj.style.transform = `translate(${x - q.x - w / 2}px, ${abajo ? 22 : -h - 22}px)`
      tarj.style.setProperty('--punta-x', `${Math.round(q.x - x + w / 2)}px`) // de dónde nace al entrar (mapaBasico.css)
      el.dataset.lado = abajo ? 'abajo' : 'arriba'
    }
    // El zoom animado de Leaflet escala el mapa con una transición CSS de 0.25 s: la tarjeta viaja con él a
    // donde quedará su punto (lo que hacen los L.popup en `zoomanim`), en vez de esconderse y reaparecer.
    const viajar = (e) => {
      const ll = L.latLng(tarjeta.lngLat.lat, tarjeta.lngLat.lng)
      const q = m.project(ll, e.zoom).subtract(m.project(e.center, e.zoom)).add(m.getSize().divideBy(2))
      el.style.transition = 'transform 0.25s cubic-bezier(0, 0, 0.25, 1)'
      el.style.transform = `translate(${q.x}px, ${q.y}px)`
    }
    const llegar = () => { el.style.transition = ''; poner() }
    poner()
    const ro = new ResizeObserver(poner) // crece cuando llegan los datos de su riego
    ro.observe(tarj)
    const soltarCrecer = crecerConResorte(tarj, tarj.firstChild) // y crece con resorte, sin escalar su texto
    m.on('move', poner); m.on('zoomanim', viajar); m.on('zoomend resize', llegar)
    return () => { ro.disconnect(); soltarCrecer(); m.off('move', poner); m.off('zoomanim', viajar); m.off('zoomend resize', llegar) }
  }, [tarjeta, listo, enHoja])

  useImperativeHandle(ref, () => ({
    mapa: () => null, // no hay MapLibre: quien lo pida (foto, giro) se queda sin él
    leaflet: () => mapa.current, // para quien dibuja encima (el asistente en modo básico)
    basico: true,
    aplastarEn: () => {},
    acercar: () => mapa.current?.zoomIn(1),
    alejar: () => mapa.current?.zoomOut(1),
    zoomSeguido: (dir) => {
      const m = mapa.current
      if (!m) return () => {}
      const t = setInterval(() => (dir > 0 ? m.zoomIn(1) : m.zoomOut(1)), 320)
      return () => clearInterval(t)
    },
    girar: () => {}, orientar: () => {}, alNorte: () => {}, inclinar: () => {},
    cerrarTarjeta: () => setTarjeta(null),
    tarjeta: () => props.current.tarjeta,
    recolocarTarjetas: () => {},
    ubicar: () => new Promise((si, no) => {
      if (!navigator.geolocation) { no(new Error('Este navegador no da la ubicación.')); return }
      navigator.geolocation.getCurrentPosition(
        (p) => { mapa.current?.flyTo([p.coords.latitude, p.coords.longitude], 16 + Z, { duration: 0.9 }); si() },
        (e) => no(new Error(e.code === 1 ? 'No diste permiso de ubicación.' : 'No se pudo saber dónde estás.')),
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 })
    }),
    volarA: ({ lng, lat, zoom, nombre, sub }) => {
      mapa.current?.flyTo([lat, lng], tope(zoom), { duration: 1.1, ...margenes(relleno.current) })
      setTarjeta({ tipo: 'pieza', datos: { tipo: 'lugar', etiqueta: nombre, detalle: sub ?? '' }, lngLat: { lng, lat }, fija: true })
    },
    // Centrar sin abrir tarjeta (el asistente al elegir un lugar o al poner un tamaño).
    centrar: ([lng, lat], zoom) => mapa.current?.flyTo([lat, lng], Math.max(mapa.current.getZoom(), tope(zoom)), { duration: 0.8 }),
    irA: (parcela) => {
      const m = mapa.current, b = cajaDe([parcela])
      if (!m || !b) return
      const r = relleno.current
      m.flyToBounds([ll(b[0]), ll(b[1])], { paddingTopLeft: [r.left + 64, 64], paddingBottomRight: [r.right + 64, r.bottom + 48], maxZoom: tope(18.5), duration: 0.7 })
    },
    encuadrar: (vs, zoomMax = 19) => {
      const m = mapa.current
      if (!m || vs.length < 2) return
      m.flyToBounds(L.latLngBounds(vs.map(ll)), { paddingTopLeft: [60, 100], paddingBottomRight: [60, 60], maxZoom: tope(zoomMax), duration: 0.7 })
    },
    tapado: (lados) => { relleno.current = { top: 0, right: 0, bottom: 0, left: 0, ...lados } },
  }), [])

  const contenido = tarjeta?.tipo === 'parcela'
    ? renderParcela?.(parcelas?.find((x) => x.id === tarjeta.id), { fija: tarjeta.fija, cerrar: () => setTarjeta(null) }) ?? null
    : <TarjetaMapa t={tarjeta} ancho={enHoja ? 'w-full' : undefined} extendida={enHoja} parcela={parcelas?.find((x) => x.id === tarjeta?.datos?.parcela) ?? null} onCerrar={() => setTarjeta(null)} />
  if (tarjeta) ultimaHoja.current = contenido
  return (
    <div className={className}>
      <div ref={caja} className="mapa-basico" style={{ position: 'absolute', inset: 0 }} />
      {enHoja
        ? <HojaMapa abierta={Boolean(tarjeta)} clave={`${tarjeta?.tipo}:${tarjeta?.id ?? ''}:${tarjeta?.lngLat?.lng}`} onCerrar={() => setTarjeta(null)}>{tarjeta ? contenido : ultimaHoja.current}</HojaMapa>
        : tarjeta && contenido && (
          <div ref={flota} key={`${tarjeta.tipo}:${tarjeta.id ?? tarjeta.lngLat.lng}`} className={`mb-flota${tarjeta.fija ? '' : ' mb-flota--asomada'}`}>
            <div className="mb-tarjeta"><div>{contenido}</div></div>
            <span aria-hidden className="mb-tarjeta__gota" />
          </div>
        )}
      <LetreroBasico className={claseLetrero} hueco={huecoLetrero} />
      {children}
    </div>
  )
})
export default MapaBasico

const lngLatDe = (c) => (c ? { lng: c[0], lat: c[1] } : null)
const margenes = (r) => ({ paddingTopLeft: [r.left, r.top], paddingBottomRight: [r.right, r.bottom] })

/** El aviso discreto de que este es el mapa básico, con cómo encender la aceleración gráfica.
 *  Con `hueco` (el mapa grande, vistas/Mapa.jsx) va en la fila de «Créditos», como otra ficha de lo que es
 *  el mapa: suelto bajo la fila de arriba flotaba sin estar anclado a nada (reportado). Sin hueco (el
 *  asistente), centrado abajo como antes. */
function LetreroBasico({ className = 'bottom-4 max-sm:top-[68px] max-sm:bottom-auto', hueco = null }) {
  const [ayuda, setAyuda] = useState(false)
  const nota = hueco
    ? createPortal(
      <p role="note" className="pointer-events-auto flex h-7 min-w-0 items-center gap-1.5 rounded-full border bg-card/90 ps-2.5 pe-0.5 text-[11px] text-muted-foreground shadow-sm">
        <MonitorIcon aria-hidden className="size-3 shrink-0" />
        <span className="min-w-0 truncate"><b className="font-medium text-foreground">Modo básico</b><span className="max-sm:hidden">: tu navegador no tiene aceleración gráfica</span></span>
        <button type="button" onClick={() => setAyuda(true)} className="h-6 shrink-0 rounded-full px-2 font-medium text-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">¿Cómo activarla?</button>
      </p>, hueco)
    : (
      <p role="note" className={`pointer-events-auto absolute inset-x-4 z-(--z-hud) mx-auto flex w-fit max-w-max items-center gap-2 rounded-full border bg-card/92 py-1 ps-2.5 pe-1 text-muted-foreground text-xs shadow-sm ${className}`}>
        <MonitorIcon aria-hidden className="size-3.5 shrink-0" />
        <span className="min-w-0"><b className="whitespace-nowrap font-medium text-foreground">Modo básico</b><span className="max-sm:hidden">: tu navegador no tiene aceleración gráfica</span></span>
        <button type="button" onClick={() => setAyuda(true)} className="h-7 shrink-0 rounded-full px-2.5 font-medium text-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">¿Cómo activarla?</button>
      </p>
    )
  return (
    <>
      {nota}
      <Hoja abierta={ayuda} onCerrar={() => setAyuda(false)} titulo="Activar la aceleración gráfica"
        nota="Tu navegador no tiene la aceleración gráfica encendida, por eso ves el mapa básico. Con ella encendida verás el mapa completo, con relieve, árboles y tu riego en 3D.">
        <div className="grid gap-5 p-4 text-sm">
          <section className="grid gap-2">
            <h3 className="font-medium">En Chrome, Edge o Brave</h3>
            <ol className="grid list-decimal gap-1.5 ps-5 text-pretty text-muted-foreground marker:text-foreground">
              <li>Abre la <b className="font-medium text-foreground">Configuración</b> del navegador.</li>
              <li>Entra a <b className="font-medium text-foreground">Sistema</b>.</li>
              <li>Enciende <b className="font-medium text-foreground">«Usar aceleración gráfica cuando esté disponible»</b>.</li>
              <li>Toca <b className="font-medium text-foreground">Reiniciar</b>, o cierra el navegador y ábrelo otra vez.</li>
            </ol>
          </section>
          <section className="grid gap-2">
            <h3 className="font-medium">En Firefox</h3>
            <ol className="grid list-decimal gap-1.5 ps-5 text-pretty text-muted-foreground marker:text-foreground">
              <li>Abre los <b className="font-medium text-foreground">Ajustes</b> y quédate en <b className="font-medium text-foreground">General</b>.</li>
              <li>En <b className="font-medium text-foreground">Rendimiento</b>, marca <b className="font-medium text-foreground">«Usar aceleración por hardware cuando esté disponible»</b>.</li>
              <li>Cierra Firefox y ábrelo otra vez.</li>
            </ol>
          </section>
          <p className="text-pretty rounded-2xl bg-muted/60 p-3 text-muted-foreground">Si ya estaba encendida, puede que tu computadora o su tarjeta de video no la permitan. El mapa básico te deja ver y marcar tus parcelas igual.</p>
        </div>
      </Hoja>
    </>
  )
}
