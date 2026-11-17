import { mecatesPintados, segmentosRejilla } from './rejillaMecates'
import { metrosPorGradoLat, metrosPorGradoLng } from './mecates'
import { rotulosDeCultivos } from './rotulosCultivo'

/**
 * El riego de las parcelas, de lo que ya traen guardado (sin pedir nada más al servidor):
 * mecates pintados por cultivo y su rejilla, la tubería, los cables, las cintas de goteo o los
 * aspersores (con su radio mojado en metros) y el equipo A ESCALA: bomba, controlador, paneles
 * y estructura como rectángulos de su medida real, extruidos a su altura (en 3D tienen bulto).
 * Se calcula una vez por lista de parcelas.
 */
const FC = (features) => ({ type: 'FeatureCollection', features })
const linea = (coords, props = {}) => ({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: coords } })

/** Un rectángulo de `ancho × largo` metros centrado en `centro`, girado `grados` (0 = norte). */
function rectangulo([lng, lat], ancho, largo, grados = 0) {
  const mx = metrosPorGradoLng(lat), my = metrosPorGradoLat(lat), a = (grados * Math.PI) / 180
  const c = Math.cos(a), s = Math.sin(a), w = ancho / 2, h = largo / 2
  const p = [[-w, -h], [w, -h], [w, h], [-w, h], [-w, -h]].map(([x, y]) => [lng + (x * c - y * s) / mx, lat + (x * s + y * c) / my])
  return { type: 'Polygon', coordinates: [p] }
}

// Altura de cada pieza sobre el suelo: los paneles van ENCIMA de su estructura.
const SOBRE = { panel: 1.0 }

export function geoRiego(parcelas, colorCultivo = () => null, nombreCultivo = () => null) {
  const cultivos = [], celdas = [], rejilla = [], tuberia = [], cables = [], cintas = [], aspersores = [], equipo = [], zonas = []
  for (const p of parcelas ?? []) {
    const v = (p.vertices ?? []).map((q) => (Array.isArray(q) ? q : [q.lng, q.lat]))
    if (v.length < 3) continue
    const angulo = p.rejilla_meta?.angulo ?? 0
    // Los mecates sembrados, del color de su cultivo (los sin usar no se rellenan).
    const pintados = mecatesPintados(v, p.celdas, p.rejilla_meta?.expandidas, colorCultivo, angulo)
    // La chincheta de cada mancha de cultivo, con su nombre (antes solo había color).
    for (const r of rotulosDeCultivos(pintados)) cultivos.push({ type: 'Feature', properties: { parcela: p.id, cultivo_id: r.cultivoId, nombre: nombreCultivo(r.cultivoId) ?? 'Cultivo', mecates: r.mecates }, geometry: { type: 'Point', coordinates: r.punto } })
    for (const m of pintados) {
      if (m.sinUsar) continue
      celdas.push({ type: 'Feature', properties: { parcela: p.id, color: m.color ?? '#7ac13f' }, geometry: { type: 'Polygon', coordinates: [[...m.esquinas, m.esquinas[0]]] } })
    }
    for (const seg of segmentosRejilla(v, v[0], angulo)) rejilla.push(linea(seg, { parcela: p.id }))

    // El rumbo del equipo de CADA zona (la pieza dice su `zona_numero`): antes todas giraban con el de la zona 1.
    const giroDe = (n) => p.zonas?.find((z) => z.numero === (n ?? 1))?.orientacion_equipo_grados ?? (n == null || n === 1 ? p.orientacion_equipo_grados : null) ?? 0
    for (const f of p.trazado?.equipo?.features ?? []) {
      const giro = giroDe(f.properties?.zona_numero)
      const t = f.properties?.tipo, g = f.geometry
      const d = f.properties?.dim_m
      const props = { parcela: p.id, zona: f.properties?.zona_numero ?? 1, tipo: t, etiqueta: f.properties?.etiqueta ?? '', detalle: f.properties?.detalle ?? '',
        // Su medida real (largo × ancho × alto), para la tarjeta.
        medida: Array.isArray(d) ? `${d.map((v) => Number(v).toLocaleString('es-MX', { maximumFractionDigits: 2 })).join(' × ')} m` : '' }
      if (t === 'zona_equipo' && g.type === 'Polygon') zonas.push({ type: 'Feature', properties: props, geometry: g })
      else if (t === 'tuberia') tuberia.push({ type: 'Feature', properties: props, geometry: g })
      else if (t?.startsWith('cable')) cables.push({ type: 'Feature', properties: props, geometry: g })
      else if (g.type === 'Point' && Array.isArray(f.properties?.dim_m)) {
        const [w, l, alto] = f.properties.dim_m
        const base = SOBRE[t] ?? 0
        equipo.push({ type: 'Feature', properties: { ...props, base, alto: base + Math.max(alto ?? 0.05, 0.05) }, geometry: rectangulo(g.coordinates, w, l, giro) })
      }
    }
    // La tubería de conducción guardada (por si el trazado no la trae).
    if (!tuberia.some((f) => f.properties.parcela === p.id)) for (const tramo of p.red_conduccion?.tramos ?? []) if (tramo?.length > 1) tuberia.push(linea(tramo, { parcela: p.id, tipo: 'tuberia', etiqueta: 'Tubería' }))

    for (const f of p.trazado?.emisores?.features ?? []) {
      const q = f.properties ?? {}
      // Lo que dice la tarjeta: separación real de goteros, marco y de dónde salió el radio (catálogo o marco).
      const props = { parcela: p.id, zona: q.zona_numero ?? q.zona ?? 1, metodo: q.metodo, cultivo: q.cultivo ?? '', radio: q.radio_mojado_m ?? q.alcance_m ?? 0, modelo: q.modelos_texto ?? '', separacion: q.separacion_cintas_m ?? null,
        separacion_goteros: q.separacion_goteros_m ?? null, marco: q.marco_m ?? null, origen_radio: q.origen_radio ?? null,
        // El gotero que eligió (o de dónde salió la separación): la ficha lo dice; antes se perdía aquí.
        nombre_goteros: q.nombre_separacion_goteros ?? null, origen_goteros: q.origen_separacion_goteros ?? null }
      if (f.geometry.type === 'Point') aspersores.push({ type: 'Feature', properties: props, geometry: f.geometry })
      else cintas.push({ type: 'Feature', properties: props, geometry: f.geometry })
    }
  }
  return { cultivos: FC(cultivos), celdas: FC(celdas), rejilla: FC(rejilla), tuberia: FC(tuberia), cables: FC(cables), cintas: FC(cintas), aspersores: FC(aspersores), equipo: FC(equipo), zonas: FC(zonas) }
}

export const FUENTES_RIEGO = ['cultivos', 'celdas', 'rejilla', 'tuberia', 'cables', 'cintas', 'aspersores', 'equipo', 'zonas']

/** La cinta (de las parcelas `ids`) que pasa a menos de `px` del punto tocado, en pantalla; o null. */
export function cintaCerca(map, cintas, ids, punto, px) {
  let mejor = null, d = px
  const dist = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0; return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) }
  for (const f of cintas ?? []) {
    if (!ids.includes(f.properties?.parcela)) continue
    const lineas = f.geometry?.type === 'LineString' ? [f.geometry.coordinates] : f.geometry?.type === 'MultiLineString' ? f.geometry.coordinates : []
    for (const l of lineas) for (let i = 1; i < l.length; i++) {
      const e = dist(punto, map.project(l[i - 1]), map.project(l[i]))
      if (e < d) { d = e; mejor = f }
    }
  }
  return mejor
}
