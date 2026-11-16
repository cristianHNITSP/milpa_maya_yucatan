import { useEffect, useRef, useState } from 'react'
import { motion, useMotionValue, useTransform } from 'motion/react'
import L from 'leaflet'
import { LocateFixedIcon, MinusIcon, PlusIcon } from 'lucide-react'
import { MapaBasico } from '@/mapa/MapaBasico'
import { BotonMantener, BotonMapa } from '@/mapa/Brujula'
import { chinchetaEsquina, chinchetaPozo } from '@/mapa/marcaParcela'
import { avisoError } from '@/lib/avisos'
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

export default function LienzoBasico({ mapaRef, esquinaNueva, paso, vertices, setVertices, rejilla, vigentes, setCeldas, cultivo, cultivoDe, pozo, tubo, onPozo, parcelas, base, grupos, movil, yHoja, arribaHoja = 64, colocando = null, onColocar, red = null, equipo = null, errorTrazo = null }) {
  const [m, setM] = useState(null)
  const vivo = useRef({})
  vivo.current = { paso, vertices, colocando, onColocar, onPozo, cultivo, esquinaNueva }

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

  // Teléfono: la columna de botones va encima de la hoja y la sigue.
  const yQuieto = useMotionValue(0)
  const colTop = useTransform(yHoja ?? yQuieto, (v) => Math.max(arribaHoja, v - 3 * 46 - 8))
  return (
    <div className="relative size-full overflow-hidden bg-muted" data-guia="lienzo">
      <MapaBasico ref={mapaRef} onListo={setM} className="absolute inset-0" base={base} grupos={grupos} parcelas={parcelas} claseLetrero="bottom-4 max-sm:hidden" />
      <motion.div style={movil ? { top: colTop } : undefined} className={cn('absolute right-3 z-10 grid gap-1.5', !movil && 'right-4 bottom-4')}>
        <BotonMantener aria-label="Acercar (déjalo presionado para seguir)" paso={() => mapaRef.current?.acercar()} seguido={() => mapaRef.current?.zoomSeguido(1) ?? (() => {})} className={BOTON}><PlusIcon className="size-4" /></BotonMantener>
        <BotonMantener aria-label="Alejar (déjalo presionado para seguir)" paso={() => mapaRef.current?.alejar()} seguido={() => mapaRef.current?.zoomSeguido(-1) ?? (() => {})} className={BOTON}><MinusIcon className="size-4" /></BotonMantener>
        <BotonMapa aria-label="Ir a donde estoy" onClick={() => mapaRef.current?.ubicar().catch((e) => avisoError(e))} className={BOTON}><LocateFixedIcon className="size-4" /></BotonMapa>
      </motion.div>
    </div>
  )
}
