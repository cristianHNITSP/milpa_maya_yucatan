/**
 * Precalentar los shaders SIN bloquear. Una capa three del mapa (árboles, riego, cultivos, puentes, trazo)
 * compilaba sus programas en el PRIMER dibujo: en una gráfica integrada (ANGLE/D3D11) eran decenas de
 * segundos de cuadros de 400-800 ms sin ninguna tarea larga en el hilo principal (el atasco está en el proceso
 * de la gráfica). Aquí se compila con `renderer.compileAsync` (KHR_parallel_shader_compile, no bloquea) y,
 * mientras no termina, la capa NO dibuja: el mapa sigue fluido y la capa entra al terminar.
 *
 * Uso, al principio del dibujo de la capa (después de sus descartes): `if (!precalentada(map, renderer, scene, camera)) return`.
 * Cubre materiales nuevos en cualquier momento (se revisa la escena en cada cuadro: son pocas piezas).
 * La variante «a baja» del gobernador sigue siendo de precompilarABaja (dibujoABaja.js): es otro programa por
 * material (búfer sRGB) y se arma con la cámara quieta, ya con la primera compilación hecha.
 * No aplica a cielo (cieloCapa.js) ni bruma: son WebGL crudo, sin materiales de three.
 */
const listos = new WeakSet() // materiales ya compilados
const enVuelo = new WeakSet() // escenas con una compilación en curso
const TOPE_MS = 20000 // por si una compilación nunca avisa: se da por hecha y se dibuja

let pendientes = 0
const oyentes = new Set()
/** Cuántas compilaciones hay en curso (lo lee el aviso «Preparando el mapa 3D»). */
export const compilacionesPendientes = () => pendientes
export function alCambiarPendientes(fn) { oyentes.add(fn); return () => oyentes.delete(fn) }
const avisar = () => { for (const f of oyentes) f(pendientes) }

export function precalentada(map, renderer, scene, camera) {
  let nuevos = null
  scene.traverse((o) => {
    const m = o.material
    if (!m) return
    for (const x of Array.isArray(m) ? m : [m]) if (!listos.has(x)) (nuevos ??= new Set()).add(x)
  })
  if (!nuevos) return true
  if (enVuelo.has(scene)) return false
  if (typeof renderer.compileAsync !== 'function') { for (const x of nuevos) listos.add(x); return true }
  enVuelo.add(scene)
  pendientes++; avisar()
  let tope
  const fin = () => {
    clearTimeout(tope)
    for (const x of nuevos) listos.add(x)
    if (!enVuelo.delete(scene)) return
    pendientes--; avisar()
    map?.triggerRepaint()
  }
  tope = setTimeout(fin, TOPE_MS)
  renderer.resetState()
  renderer.compileAsync(scene, camera).then(fin, fin)
  renderer.resetState() // como dibujoABaja: three no se queda con el estado de GL que dejó al compilar
  return false
}
