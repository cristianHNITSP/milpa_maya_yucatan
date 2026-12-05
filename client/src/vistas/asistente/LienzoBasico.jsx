import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useMotionValue, useTransform } from 'motion/react'
import L from 'leaflet'
import { Grid3x3Icon } from 'lucide-react'
import { MapaBasico } from '@/mapa/MapaBasico'
import { crearMallaBasica } from '@/mapa/mallaEscalaBasica'
import { colorDe } from '@/mapa/colorDe'
import { PastillaCuadro } from './PastillaCuadro'
import { BotonMapa, ColumnaMapa, botonMapa, botonesMapa } from '@/mapa/Brujula'
import { BROTE } from '@/lib/resortes'
import { AnilloMapa, LenteMapa } from '@/simdes/LenteMapa'
import { chinchetaEsquina, chinchetaPozo } from '@/mapa/marcaParcela'
import { distanciaM } from '@/mapa/mecates'
import { cn } from '@/lib/utils'

/**
 * El lienzo del asistente SIN WebGL: el mapa básico (Leaflet) con lo mismo que se marca en el normal,
 * en 2D y sin 3D. Paso 1: tocar pone una esquina (la lógica de NuevaParcela, `esquinaNueva`) y las
 * esquinas se arrastran; deshacer y borrar son los del pie del asistente. Paso 2: tocar un mecate lo
 * pinta con el cultivo elegido. Paso 4: tocar o arrastrar el pozo; se ve la tubería y el equipo.
 * Las cuentas (área, rejilla, red, validaciones) son las de NuevaParcela: aquí solo se dibujan.
 *
 * ponytail: sin pintar arrastrando, sin menú por mecate (partir/unir), sin anillo de esquina ni de
 * orientación y sin las zonas de riego dibujadas: el flujo se termina igual; añadirlos si hace falta.
 */
const SIN_USAR = 'sin-usar' // el de NuevaParcela
const ZOOM_TRAZO = 15 // el de NuevaParcela (escala de MapLibre; Leaflet va un nivel arriba)
const BOTON = 'np-vidrio grid size-10 place-items-center rounded-full'
const ll = ([lng, lat]) => [lat, lng]

export default function LienzoBasico({ mapaRef, esquinaNueva, hiloDeGuia, paso, vertices, setVertices, rejilla, vigentes, setCeldas, cultivo, cultivoDe, pozo, tubo, onPozo, parcelas, base, grupos, movil, yHoja, arribaHoja = 64, colocando = null, onColocar, red = null, equipo = null, errorTrazo = null, ocultar = [] }) {
  const [m, setM] = useState(null)
  const [capasAbiertas, setCapasAbiertas] = useState(false) // el anillo de bases de la lente (computadora)
  const dameMapa = useCallback(() => mapaRef.current?.mapa(), [mapaRef])
  const vivo = useRef({})
  vivo.current = { paso, vertices, colocando, onColocar, onPozo, cultivo, esquinaNueva }

  // ── La cuadrícula a escala (mapa/mallaEscalaBasica.js): la misma del lienzo completo, con el mismo interruptor
  // (y el mismo recuerdo en el aparato) y la misma pastilla «Cada cuadro». Sin cuadrícula dentro de la parcela.
  const [conMalla, setConMalla] = useState(() => { try { return localStorage.getItem('simdes:np-malla') !== '0' } catch { return true } })
  const [pasoMalla, setPasoMalla] = useState(null)
  const malla = useRef(null)
  useEffect(() => {
    if (!m) return undefined
    malla.current = crearMallaBasica(m, { alCambiar: setPasoMalla })
    return () => { malla.current?.quitar(); malla.current = null }
  }, [m])
  useEffect(() => { malla.current?.mostrar(conMalla) }, [conMalla, m])
  useEffect(() => { malla.current?.huecos(vertices.length >= 3 ? vertices : null) }, [vertices, m])
  useEffect(() => { malla.current?.color(base === 'satelite' ? 'rgb(255,255,255)' : colorDe('var(--foreground)'), base !== 'satelite') }, [base, m])

  // ── Tocar el mapa: esquina (1) o pozo (4) ──
  useEffect(() => {
    if (!m) return undefined
    const toque = (e) => {
      const p = [e.latlng.lng, e.latlng.lat], v = vivo.current
      if (v.paso === 1) {
        if (v.colocando) { v.onColocar?.(p); return }
        if (m.getZoom() - 1 < ZOOM_TRAZO) { m.flyTo(e.latlng, 18, { duration: 0.9 }); return }
        const n = v.esquinaNueva(v.vertices, p)
        if (n) setVertices(n)
      } else if (v.paso === 4) v.onPozo?.(p)
    }
    m.on('click', toque)
    // Donde tocar marca algo, el doble toque no acerca (el segundo toque ya era otra esquina).
    if ([1, 2, 4].includes(paso)) m.doubleClickZoom.disable(); else m.doubleClickZoom.enable()
    m.getContainer().style.cursor = [1, 2, 4].includes(paso) ? 'crosshair' : ''
    return () => m.off('click', toque)
  }, [m, paso, setVertices])

  // ── El hilo de la siguiente esquina, SOLO con ratón (la misma regla de NuevaParcela: `hiloDeGuia`), con su
  // distancia a la mitad. Un cuadro por movimiento; se quita al arrastrar el mapa, al salir o al alejarse. En reposo, nada.
  useEffect(() => {
    if (!m || paso !== 1 || colocando || !vertices.length || !hiloDeGuia) return undefined
    const caja = m.getContainer()
    let cuadro = 0, ultimo = null, hilo = null, pastilla = null
    const quitar = () => { cancelAnimationFrame(cuadro); cuadro = 0; ultimo = null; hilo?.remove(); hilo = null; pastilla?.remove(); pastilla = null }
    const pintar = () => {
      cuadro = 0
      const c = ultimo && hiloDeGuia(vertices, ultimo)
      if (!c) { hilo?.remove(); hilo = null; pastilla?.remove(); pastilla = null; return }
      const t = `${Math.round(distanciaM(c[0], c[1]))} m`, medio = [(c[0][1] + c[1][1]) / 2, (c[0][0] + c[1][0]) / 2]
      if (hilo) hilo.setLatLngs(c.map(ll))
      else hilo = L.polyline(c.map(ll), { pane: 'trazo', className: 'mb-hilo', weight: 2, dashArray: '4 6', interactive: false }).addTo(m)
      if (pastilla) { pastilla.setLatLng(medio); pastilla.getElement().firstChild.textContent = t }
      else pastilla = L.marker(medio, { icon: L.divIcon({ className: 'mb-pastilla', html: `<div class="np-medida">${t}</div>`, iconSize: [0, 0] }), interactive: false, keyboard: false }).addTo(m)
    }
    const mover = (e) => {
      if (e.pointerType !== 'mouse' || e.buttons || e.target.closest?.('.leaflet-marker-icon') || m.getZoom() - 1 < ZOOM_TRAZO) { if (hilo || ultimo) quitar(); return }
      const q = m.mouseEventToLatLng(e)
      ultimo = [q.lng, q.lat]
      if (!cuadro) cuadro = requestAnimationFrame(pintar)
    }
    caja.addEventListener('pointermove', mover); caja.addEventListener('pointerleave', quitar)
    m.on('dragstart zoomstart', quitar)
    return () => { caja.removeEventListener('pointermove', mover); caja.removeEventListener('pointerleave', quitar); m.off('dragstart zoomstart', quitar); quitar() }
  }, [m, paso, vertices, colocando, hiloDeGuia])

  // ── Lo dibujado: contorno, mecates, tubería, equipo, pozo y esquinas ──
  const capa = useRef(null)
  useEffect(() => {
    if (!m) return undefined
    // Encima de las parcelas guardadas (pane 410 de MapaBasico): lo que se marca recibe los toques.
    if (!m.getPane('trazo')) m.createPane('trazo').style.zIndex = 430
    capa.current = L.layerGroup().addTo(m)
    return () => { capa.current?.remove(); capa.current = null }
  }, [m])
  useEffect(() => {
    const g = capa.current
    if (!m || !g) return
    g.clearLayers()
    const trazo = vertices.map(ll)
    // Mecates: al trazar se ve la cuadrícula; en el paso 2 se tocan para pintarlos; después, solo los pintados.
    for (const c of rejilla ?? []) {
      const color = paso > 1 ? cultivoDe?.(vigentes?.[c.clave])?.color : null
      if (paso > 2 && !color) continue
      const pol = L.polygon(c.esquinas.map(ll), { pane: 'trazo', className: 'mb-mecate', weight: 1, fillColor: color ?? '#fff', fillOpacity: color ? 0.55 : 0.06, interactive: paso === 2 })
      if (paso === 2) pol.on('click', (e) => {
        L.DomEvent.stopPropagation(e)
        const k = vivo.current.cultivo
        setCeldas((s) => { const n = { ...s }; if (k === SIN_USAR) delete n[c.clave]; else n[c.clave] = k; return n })
      })
      pol.addTo(g)
    }
    if (trazo.length >= 3) L.polygon(trazo, { pane: 'trazo', className: cn('mb-trazo', errorTrazo && 'mb-trazo--error'), weight: 2.5, fillOpacity: paso === 1 ? 0.16 : 0, interactive: false }).addTo(g)
    else if (trazo.length === 2) L.polyline(trazo, { pane: 'trazo', className: 'mb-trazo', weight: 2.5, dashArray: '6 6', interactive: false }).addTo(g)
    if (paso >= 4 && equipo?.geo) L.geoJSON(equipo.geo, { pane: 'trazo', interactive: false, style: (f) => ({ className: `mb-equipo mb-equipo--${f.properties.pieza}`, weight: f.properties.pieza === 'linea' ? 2 : 1 }) }).addTo(g)
    if (paso >= 4 && pozo) {
      const lineas = red?.tramos?.length ? red.tramos : tubo?.d ? [[pozo, tubo.q]] : []
      for (const t of lineas) L.polyline(t.map(ll), { pane: 'trazo', className: 'mb-tuberia', weight: 3, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(g)
      const mk = L.marker(ll(pozo), { icon: L.divIcon({ className: 'mb-marca', html: chinchetaPozo(), iconSize: [34, 43], iconAnchor: [17, 43] }), draggable: paso === 4, keyboard: false })
      mk.on('dragend', () => { const q = mk.getLatLng(); vivo.current.onPozo?.([q.lng, q.lat]) })
      mk.addTo(g)
    }
    if (paso === 1) vertices.forEach((v, i) => {
      const mk = L.marker(ll(v), { icon: L.divIcon({ className: 'mb-marca', html: chinchetaEsquina(i + 1), iconSize: [44, 48], iconAnchor: [22, 48] }), draggable: true, keyboard: false, autoPan: true })
      // Arrastrando: el contorno sigue a la esquina sin pasar por React; al soltar, un setVertices.
      mk.on('drag', () => { const p = g.getLayers().find((x) => x instanceof L.Polygon && x.options.className?.startsWith('mb-trazo')); if (p) { const ls = vertices.map(ll); ls[i] = mk.getLatLng(); p.setLatLngs(ls) } })
      mk.on('dragend', () => { const q = mk.getLatLng(); setVertices((vs) => vs.map((x, k) => (k === i ? [q.lng, q.lat] : x))) })
      mk.on('click', (e) => L.DomEvent.stopPropagation(e))
      mk.addTo(g)
    })
  }, [m, paso, vertices, rejilla, vigentes, cultivoDe, pozo, tubo, red, equipo, errorTrazo, setVertices, setCeldas])

  // Al pasar a pintar o al pozo, encuadrar la parcela (con aire para tocar fuera de ella en el 4).
  useEffect(() => {
    if (m && vertices.length >= 3 && (paso === 2 || paso === 4)) mapaRef.current?.encuadrar(vertices, paso === 4 ? 17.5 : 19)
  }, [m, paso]) // eslint-disable-line react-hooks/exhaustive-deps

  // Teléfono: la pila (columna de botones y pastilla) cuelga del borde de la hoja (`top` + -translate-y-full), sin
  // números en px: crece hacia arriba según su contenido real. Con la hoja arriba no hay mapa a la vista y se esconde.
  const yQuieto = useMotionValue(0)
  const yH = yHoja ?? yQuieto
  const visible = useTransform(yH, (v) => (v < arribaHoja + 140 ? 'hidden' : 'visible'))
  return (
    <div className="relative size-full overflow-hidden bg-muted" data-guia="lienzo">
      <MapaBasico ref={mapaRef} onListo={setM} className="absolute inset-0" base={base} grupos={grupos} parcelas={parcelas} claseLetrero="bottom-16 max-sm:hidden" />
      {!movil && (
        <div className="pointer-events-none absolute bottom-4 left-4 z-10 flex flex-wrap items-center gap-1.5">
          <AnimatePresence>{conMalla && pasoMalla && <PastillaCuadro key="malla" paso={pasoMalla} />}</AnimatePresence>
        </div>
      )}
      {/* Los mismos botones y en el mismo orden que en el mapa grande y en el lienzo con WebGL (mapa/Brujula.jsx), sin brújula ni 3D. */}
      {(() => {
        const botones = botonesMapa({
          mapaRef, webgl: false, variants: movil ? undefined : BROTE, clase: movil ? () => BOTON : botonMapa, etiquetaUbicar: 'Ir a donde estoy',
          extra: [['malla', <BotonMapa key="malla" variants={movil ? undefined : BROTE} aria-pressed={conMalla} aria-label={conMalla ? 'Quitar la cuadrícula a escala' : 'Poner la cuadrícula a escala'} title="Cuadrícula a escala"
            onClick={() => setConMalla((v) => { try { localStorage.setItem('simdes:np-malla', v ? '0' : '1') } catch { /* solo esta visita */ } return !v })}
            className={movil ? BOTON : botonMapa(conMalla)}><Grid3x3Icon className="size-4" /></BotonMapa>]],
          final: movil ? [] : [['lente', <LenteMapa key="lente" variants={BROTE} mapa={dameMapa} abierto={capasAbiertas} onClick={() => setCapasAbiertas((a) => !a)} />]],
        }).map(([, boton]) => boton)
        return movil ? (
          <motion.div style={{ top: yH, visibility: visible }} className="pointer-events-none absolute inset-x-3 z-10 flex -translate-y-full flex-col gap-2 pb-2">
            <div className="pointer-events-auto grid gap-1.5 self-end">{botones}</div>
            <div className="flex flex-wrap items-center gap-1.5"><AnimatePresence>{conMalla && pasoMalla && <PastillaCuadro key="malla" paso={pasoMalla} />}</AnimatePresence></div>
          </motion.div>
        )
          : <div className="pointer-events-none absolute right-4 bottom-4 z-10"><ColumnaMapa>{botones}</ColumnaMapa></div>
      })()}
      {!movil && <AnilloMapa abierto={capasAbiertas} onCerrar={() => setCapasAbiertas(false)} mapa={dameMapa} basico movil={false} ocultar={ocultar} />}
    </div>
  )
}
