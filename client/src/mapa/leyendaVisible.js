// La leyenda de «lo que se ve» (simdes/LeyendaViva.jsx): solo lo que HAY en pantalla ahora. Todo aquí es puro (sin DOM ni MapLibre);
// quien la monta pregunta al mapa (`queryRenderedFeatures`) por las `candidatas` y pasa lo que salió dibujado.
//   ctx = { base, grupos (ids prendidos), zoom, tiene: { propuesta, borrador }, enBase(grupoId, base), basico }

// [id, texto, muestra, forma, condiciones]. El orden es la prioridad: lo tuyo primero, luego el riego, luego la base.
//   grupo: el interruptor de «Qué ver» que la prende      bases: solo en estas      minzoom: desde qué zoom se dibuja (estilo.js)
//   capas: las capas del mapa que dicen si de verdad hay algo a la vista (vacío = un raster o la base: basta zoom, grupo y base)
//   vivo: solo con el mapa de verdad (en el modo básico no existe)
const ESTADO = ['parcelas-relleno', 'parcelas-punto']
export const ENTRADAS = [
  { id: 'parcela-propuesta', texto: 'Parcela con propuesta', color: 'var(--chart-1)', forma: 'cuadro', grupo: 'parcelas', capas: ESTADO, cond: (c) => c.tiene?.propuesta },
  { id: 'parcela-borrador', texto: 'Parcela en borrador', color: 'var(--chart-3)', forma: 'cuadro', grupo: 'parcelas', capas: ESTADO, cond: (c) => c.tiene?.borrador },
  { id: 'pozo', texto: 'Pozo', color: 'var(--agua)', forma: 'punto', grupo: 'parcelas', minzoom: 12, capas: ['pozos'], vivo: true },
  { id: 'riego-tuberia', texto: 'Tubería', color: 'color-mix(in srgb, var(--foreground) 70%, var(--agua))', forma: 'linea', grupo: 'riego', minzoom: 15, capas: ['riego-tuberia'], vivo: true },
  { id: 'riego-cable', texto: 'Cable', color: 'var(--oro)', forma: 'linea', grupo: 'equipo', minzoom: 15, capas: ['riego-cables'], vivo: true },
  { id: 'aspersor', texto: 'Aspersor', color: 'var(--agua)', forma: 'punto', grupo: 'riego', minzoom: 15, capas: ['riego-aspersores'], vivo: true },
  { id: 'cinta', texto: 'Cinta de goteo', color: 'var(--agua)', forma: 'linea', grupo: 'riego', minzoom: 15, capas: ['riego-cintas'], vivo: true },
  { id: 'equipo', texto: 'Bomba y paneles', color: 'var(--primary)', forma: 'cuadro', grupo: 'equipo', minzoom: 16, capas: ['riego-equipo'], vivo: true },
  { id: 'cultivo', texto: 'Cultivo por mecates', color: 'color-mix(in srgb, var(--success) 65%, var(--card))', forma: 'cuadro', grupo: 'mecates', minzoom: 15, capas: ['riego-celdas', 'riego-cultivos'], vivo: true },
  { id: 'base-calle', texto: 'Calle o carretera', color: 'var(--card)', forma: 'linea', bases: ['ciudad'] },
  { id: 'agua-ciudad', texto: 'Agua, mar y cenotes', color: 'color-mix(in srgb, var(--agua) 35%, var(--background))', forma: 'cuadro', bases: ['ciudad'], capas: ['c-agua'], vivo: true },
  { id: 'humedal', texto: 'Manglar y ciénaga', color: 'var(--map-ciudad-manglar)', forma: 'cuadro', bases: ['ciudad'], capas: ['c-humedal'], vivo: true },
  { id: 'agua-relieve', texto: 'Cenotes y lagunas', color: 'color-mix(in srgb, var(--agua) 35%, var(--background))', forma: 'cuadro', grupo: 'agua', capas: ['agua-relleno', 'agua-humedal'], vivo: true },
  { id: 'sombra', texto: 'Sombra del terreno', color: 'color-mix(in srgb, var(--tierra) 60%, transparent)', forma: 'linea', bases: ['relieve'], vivo: true },
  { id: 'edificio', texto: 'Edificio', color: 'var(--map-ciudad-edificio-bajo)', forma: 'cuadro', grupo: 'edificios', minzoom: 15, capas: ['edificios-3d', 'edificios-lejos'], vivo: true },
  { id: 'vegetacion', texto: 'Altura de la vegetación', color: 'color-mix(in srgb, var(--success) 65%, var(--card))', forma: 'cuadro', grupo: 'vegetacion', vivo: true },
  { id: 'suelo', texto: 'Tipo de suelo, rayas y puntos', color: 'color-mix(in srgb, var(--tierra) 55%, var(--card))', forma: 'cuadro', grupo: 'suelo', minzoom: 6, vivo: true },
  { id: 'negocios', texto: 'Negocio, con la insignia de su giro', color: 'var(--map-poi-tienda)', forma: 'punto', grupo: 'negocios', minzoom: 15.5, capas: ['negocios-iconos'], vivo: true },
  { id: 'limites', texto: 'Límite de municipio', color: 'color-mix(in srgb, var(--foreground) 55%, transparent)', forma: 'guiones', grupo: 'limites', minzoom: 6, capas: ['municipios-limite'], vivo: true },
]

// ¿Pasa lo que no depende de qué hay dibujado? (base, interruptor, zoom, el modo básico y la condición propia)
function pasa(e, c) {
  if (c.basico && e.vivo) return false
  if (e.bases && !e.bases.includes(c.base)) return false
  if (e.grupo && !(c.grupos.includes(e.grupo) && c.enBase(e.grupo, c.base))) return false
  if ((c.zoom ?? 0) < (e.minzoom ?? 0)) return false
  return e.cond ? Boolean(e.cond(c)) : true
}

/** Las capas del mapa por las que vale la pena preguntar ahora (solo las de lo prendido, de esta base y de este zoom). */
export const candidatas = (c) => [...new Set(ENTRADAS.filter((e) => pasa(e, c)).flatMap((e) => e.capas ?? []))]

/** Las filas que se ven: las que pasan y, si tienen capas, alguna de ellas salió dibujada (`dibujadas`: Set de ids de capa). */
export const filasVisibles = (c, dibujadas) => ENTRADAS.filter((e) => pasa(e, c) && (c.basico || !e.capas?.length || e.capas.some((x) => dibujadas.has(x))))

/** Las primeras `max` filas y cuántas más quedan (el «+N más» que se despliega). */
export function resumir(filas, max = 4) {
  return { primeras: filas.slice(0, max), resto: filas.slice(max), mas: Math.max(0, filas.length - max) }
}

/** El dato que se pinta (el primero de los elegidos): su escala, su rango y su mes si es mensual. `clima` = lo que dijo el mapa ({estado, min, max, error}) o null. */
export function datoPintado(datos, clima, mes, dimensiones) {
  const d = dimensiones.find((x) => x.id === datos[0])
  if (!d) return null
  return {
    id: d.id, label: d.label, corto: d.corto ?? d.label, unidad: d.unidad, d: d.d, stops: d.stops,
    mensual: Boolean(d.mes), mes: d.mes ? mes : null,
    estado: clima?.estado ?? null, error: clima?.error ?? null, min: clima?.min ?? null, max: clima?.max ?? null,
    otros: Math.max(0, datos.length - 1),
  }
}

/** Llama a `f` una vez, `ms` después de la ÚLTIMA llamada. `.cancelar()` la anula. */
export function antirrebote(f, ms) {
  let t = 0
  const a = () => { clearTimeout(t); t = setTimeout(f, ms) }
  a.cancelar = () => clearTimeout(t)
  return a
}

/**
 * Recalcula la leyenda SOLO al terminar de mover (`moveend`) y cuando el mapa queda quieto (`idle`), con antirrebote:
 * nunca en `move` (cada cuadro de un arrastre). Devuelve cómo soltar.
 */
export function suscribirLeyenda(mapa, calcular, ms = 250) {
  const a = antirrebote(calcular, ms)
  mapa.on('moveend', a)
  mapa.on('idle', a)
  return () => { mapa.off('moveend', a); mapa.off('idle', a); a.cancelar() }
}
