/**
 * Dónde va la chincheta de cada cultivo: una por MANCHA (mecates contiguos del mismo cultivo), en el
 * mecate de la mancha más cercano a su centro (en una «L» el promedio caería fuera). Lo usan el mapa
 * grande (capa `riego-cultivos`) y el asistente (marcadores). Antes solo había color.
 *
 * `mecates`: [{ clave: 'i,j' | 'i,j:sub', esquinas: [[lng, lat]…], cultivoId }]
 * → [{ cultivoId, punto: [lng, lat], mecates }]
 */
export function rotulosDeCultivos(mecates) {
  const base = (k) => String(k).split(':')[0]
  const porCelda = new Map() // 'i,j' → { cultivoId, centros: [] }
  for (const m of mecates) {
    if (m.cultivoId == null || !m.esquinas?.length) continue
    const k = base(m.clave)
    const c = m.esquinas.reduce((a, p) => [a[0] + p[0] / m.esquinas.length, a[1] + p[1] / m.esquinas.length], [0, 0])
    const e = porCelda.get(k) ?? { cultivoId: m.cultivoId, centros: [] }
    e.centros.push(c)
    porCelda.set(k, e)
  }
  const visto = new Set(), salida = []
  for (const [k, e] of porCelda) {
    if (visto.has(k)) continue
    // La mancha: vecinos de 4 lados con el mismo cultivo.
    const cola = [k], mancha = []
    visto.add(k)
    while (cola.length) {
      const actual = cola.pop()
      mancha.push(actual)
      const [i, j] = actual.split(',').map(Number)
      for (const v of [`${i + 1},${j}`, `${i - 1},${j}`, `${i},${j + 1}`, `${i},${j - 1}`]) {
        if (!visto.has(v) && porCelda.get(v)?.cultivoId === e.cultivoId) { visto.add(v); cola.push(v) }
      }
    }
    const centros = mancha.flatMap((x) => porCelda.get(x).centros)
    const medio = centros.reduce((a, p) => [a[0] + p[0] / centros.length, a[1] + p[1] / centros.length], [0, 0])
    const punto = centros.reduce((mejor, p) => (Math.hypot(p[0] - medio[0], p[1] - medio[1]) < Math.hypot(mejor[0] - medio[0], mejor[1] - medio[1]) ? p : mejor))
    salida.push({ cultivoId: e.cultivoId, punto, mecates: mancha.length })
  }
  return salida
}
