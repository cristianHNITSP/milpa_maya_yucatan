// Las dos cuentas del gobernador de resolución (gobernador.js), puras y sin dependencias para poder probarlas con node.
// node client/src/mapa/__pruebas__/escalonado.check.mjs

/**
 * Cuántos escalones bajar de una vez, PROPORCIONAL a cuánto se pasó del presupuesto de cuadro (antes era uno por
 * ventana mala: un aparato a 4 veces el tiempo tardaba seis ventanas, varios segundos, en llegar al piso).
 * Cada escalón de ESCALAS quita ~30 % de píxeles de lo pesado, así que `porEscalon` = 1.3: pasarse 1.25 veces
 * baja 1; 2 veces, 2; 4 veces, 5; y de ahí al tope (`max`). Con un margen de 1.2 (menos que eso es «va justo»).
 */
export function escalonesAbajar(cuadroMs, presupuestoMs, { porEscalon = 1.3, margen = 1.2, max = 6 } = {}) {
  const ratio = cuadroMs / presupuestoMs
  if (!(ratio > margen)) return 0
  return Math.min(max, Math.max(1, Math.ceil(Math.log(ratio / margen) / Math.log(porEscalon))))
}

/**
 * Densidad (píxeles por píxel CSS) a la que pintar ESTANDO QUIETO cuando cada cuadro cuesta `cpuMs` y solo hay
 * `presupuestoMs * uso` de margen. El costo de pintar crece con el área (densidad al cuadrado), así que la
 * densidad nueva es la actual por la raíz de cuánto sobra o falta; se redondea a 0.05 y se acota a [piso, nominal].
 * Devuelve la densidad actual si no hace falta tocar nada.
 */
export function densidadEnReposo(actual, nominal, piso, cpuMs, presupuestoMs, uso = 0.7) {
  const objetivo = presupuestoMs * uso
  if (!(cpuMs > objetivo)) return actual
  const nueva = Math.round(actual * Math.sqrt(objetivo / cpuMs) * 20) / 20
  return Math.min(nominal, Math.max(piso, nueva))
}
