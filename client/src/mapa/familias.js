// Las familias de «lo que ves» (la lente del mapa, simdes/LenteMapa.jsx): cuatro montones de capas que se
// prenden y apagan juntas. Todo aquí es puro (sin DOM ni MapLibre): la prueba es familias.test.js.
//   `ctx` = { grupos: GRUPOS, enBase: grupoEnBase } de estilo.js (se pasa para no arrastrar todo el estilo).

export const FAMILIAS = [
  { id: 'parcela', nombre: 'Mi parcela', grupos: ['parcelas', 'mecates', 'riego', 'equipo'] },
  { id: 'terreno', nombre: 'El terreno', grupos: ['vegetacion', 'suelo', 'agua', 'relieve', 'relieve3d', 'edificios'] },
  { id: 'pueblos', nombre: 'Pueblos y negocios', grupos: ['rotulos', 'negocios', 'limites'] },
  // Sus «capas» son los datos del estado (DIMENSIONES) y el cielo: se eligen una por una en su propio nivel.
  { id: 'clima', nombre: 'Clima y suelo', grupos: ['cielo'] },
]

/** Qué tiene prendido una familia con esta base: `aplicables` (las que esta base deja ver), cuántas hay prendidas y cuántas quedan para otra base. */
export function estadoFamilia(fam, { capa, grupos, datos }, ctx) {
  const aplicables = fam.grupos.filter((id) => {
    const g = ctx.grupos.find((x) => x.id === id)
    return g && ctx.enBase(g, capa)
  })
  const prendidos = aplicables.filter((id) => grupos.includes(id)).length
  const total = aplicables.length
  const activa = fam.id === 'clima' ? datos.length > 0 || prendidos > 0 : total > 0 && prendidos === total
  return { aplicables, prendidos, total, otraBase: fam.grupos.length - total, activa, parcial: !activa && prendidos > 0 }
}

/** El `grupos` de la vista tras tocar la familia: si estaba entera la apaga, si no la prende entera. Lo de las demás queda como estaba. */
export function alternarFamilia(fam, vista, ctx) {
  const { aplicables, activa } = estadoFamilia(fam, vista, ctx)
  if (activa) return vista.grupos.filter((id) => !aplicables.includes(id))
  return [...vista.grupos, ...aplicables.filter((id) => !vista.grupos.includes(id))]
}

/** Elegir o quitar un dato del estado: el 1.º de la lista es el que se pinta, los demás van en las banderitas. */
export const alternarDato = (datos, id) => (datos.includes(id) ? datos.filter((x) => x !== id) : [...datos, id])
/** Su número en la selección (1 = el que se pinta), 0 si no está elegido. */
export const numeroDeDato = (datos, id) => datos.indexOf(id) + 1

/** La escala de un dato como disco cónico (para la gota: se lee de un vistazo su rampa de colores). */
export const conicoDe = (stops) => `conic-gradient(from 0deg, ${stops.join(', ')}, ${stops[0]})`

/** `n` ángulos parejos en grados horarios (0 = arriba), empezando en `desde`. */
export const angulosEnAnillo = (n, desde = 0) => Array.from({ length: n }, (_, i) => desde + (i * 360) / n)

/** La tesela web (x/y/z) que contiene este punto: de ahí sale la foto de la lente en Satélite. */
export function teselaEn(lng, lat, z) {
  const n = 2 ** z
  const x = Math.floor(((lng + 180) / 360) * n)
  const r = (lat * Math.PI) / 180
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)
  return { z, x: Math.min(n - 1, Math.max(0, x)), y: Math.min(n - 1, Math.max(0, y)) }
}
