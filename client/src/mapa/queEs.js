// «Esto es»: el globo que sale al tocar algo del mapa que no abre su propia tarjeta (pozo, negocio, edificio, agua, municipio).
// La tubería, las cintas, los aspersores, el equipo y las parcelas ya abren su tarjeta (MapaVivo, TOCABLES). Puro: la prueba es queEs.test.js.

/** Las capas por las que se pregunta al tocar, de más a menos prioritaria. */
export const IDENTIFICABLES = ['pozos', 'negocios-iconos', 'edificios-3d', 'edificios-lejos', 'c-humedal', 'agua-humedal', 'c-agua', 'agua-relleno', 'municipios-limite']

const redondo = (v) => String(Math.round(Number(v)))
const QUE = {
  pozos: (p) => ({ titulo: p.zonas > 1 && p.numero != null ? `Pozo de la zona ${p.numero}` : 'Pozo', datos: [] }),
  'negocios-iconos': (p) => ({ titulo: p.nombre ? `Negocio «${p.nombre}»` : 'Negocio', datos: [['Giro', p.giro ?? p.categoria]].filter(([, v]) => v) }),
  edificio: (p) => ({ titulo: 'Edificio', datos: p.height != null ? [['Altura', `${redondo(p.height)} m`]] : p.num_floors != null ? [['Pisos', String(p.num_floors)]] : [] }),
  agua: (p) => ({ titulo: p.name ? `Agua, ${p.name}` : 'Agua', datos: [] }),
  humedal: (p) => ({ titulo: p.clase === 'manglar' ? 'Manglar' : p.clase === 'cienaga' ? 'Ciénaga' : 'Humedal', datos: [] }),
  'municipios-limite': (p) => ({ titulo: p.nombre ? `Límite del municipio de ${p.nombre}` : 'Límite de municipio', datos: [] }),
}
const DE = { 'edificios-3d': 'edificio', 'edificios-lejos': 'edificio', 'c-agua': 'agua', 'agua-relleno': 'agua', 'c-humedal': 'humedal', 'agua-humedal': 'humedal' }

/** `{ titulo, datos: [[nombre, valor]] }` de un rasgo del mapa, o null si su capa no se identifica. */
export function queEs(f) {
  const id = f?.layer?.id
  const q = QUE[DE[id] ?? id]
  return q ? q(f.properties ?? {}) : null
}

/** El de más prioridad entre los rasgos tocados (el pozo antes que el edificio, el edificio antes que el agua), o null. */
export function elegirQueEs(rasgos) {
  const orden = (f) => { const i = IDENTIFICABLES.indexOf(f?.layer?.id); return i < 0 ? Infinity : i }
  const mejor = [...rasgos].sort((a, b) => orden(a) - orden(b))[0]
  return mejor ? queEs(mejor) : null
}
