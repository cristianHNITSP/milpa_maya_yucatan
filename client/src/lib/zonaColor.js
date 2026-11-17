// El color de cada zona de riego, el mismo en el asistente, el croquis y el detalle (de la paleta: sigue a
// Default, Selva y Deep). Con más zonas que colores se repiten; el número de la zona dice cuál es cuál.
const COLORES = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-5)', 'var(--chart-4)', 'var(--chart-3)']
export const colorDeZona = (n) => COLORES[(Math.max(1, Number(n) || 1) - 1) % COLORES.length]

/** Las zonas de una parcela del servidor como `[[numero, [lng, lat] | null], …]`, la 1 incluida. */
export function pozosDeParcela(p) {
  const zs = p?.zonas?.length ? p.zonas : [{ numero: 1, punto_equipo: p?.punto_equipo }]
  return zs.map((z) => [z.numero, Array.isArray(z.punto_equipo) ? z.punto_equipo : null]).sort((a, b) => a[0] - b[0])
}
/** De qué zona es cada mecate (`clave → número`), de las celdas del servidor. */
export const zonaDeCeldas = (p) => Object.fromEntries(Object.entries(p?.celdas ?? {}).map(([k, c]) => [k, c?.zona_numero ?? 1]))
