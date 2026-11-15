/**
 * UN renderizador de three.js por contexto del mapa (fase 3 de rendimiento). Árboles, riego, cultivos
 * y puentes tenían cada uno el suyo sobre el MISMO lienzo: cuatro juegos de shaders compilados, cuatro
 * copias del estado de WebGL y cuatro cachés de texturas y búferes (en un iPhone X, memoria y CPU
 * repetidas). Ahora lo comparten. Cada capa sigue haciendo `resetState()` antes de pintar (MapLibre
 * cambia el estado entre capas). Se libera cuando lo suelta su ÚLTIMO dueño (soltar dos veces desde
 * la misma capa no tumba el de las demás).
 */
import * as THREE from 'three'

const porContexto = new WeakMap() // gl -> { renderer, duenos: Set }

export function rendererDe(map, gl, dueno) {
  let e = porContexto.get(gl)
  if (!e) {
    const renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true })
    renderer.autoClear = false
    e = { renderer, duenos: new Set() }
    renderer.__compartido = { gl, e }
    porContexto.set(gl, e)
  }
  e.duenos.add(dueno)
  return e.renderer
}

export function soltarRenderer(renderer, dueno) {
  const c = renderer?.__compartido
  if (!c) { renderer?.dispose(); return }
  c.e.duenos.delete(dueno)
  if (c.e.duenos.size === 0 && porContexto.get(c.gl) === c.e) { porContexto.delete(c.gl); renderer.dispose() }
}

// La proyección de una capa three sobre MapLibre (matriz del mapa × origen de la capa × escala × giro),
// SIN crear objetos por cuadro: antes cada capa armaba 4 Matrix4 nuevas en cada render, basura
// constante para el recolector (tirones sueltos) con el mapa en movimiento o el riego animado.
const _traslado = new THREE.Matrix4(), _escala = new THREE.Matrix4(), _giro = new THREE.Matrix4().makeRotationX(Math.PI / 2)
export function proyectarCamara(camara, principal, origen, esc) {
  camara.projectionMatrix.fromArray(principal)
    .multiply(_traslado.makeTranslation(origen.x, origen.y, origen.z))
    .multiply(_escala.makeScale(esc, -esc, esc))
    .multiply(_giro)
}

