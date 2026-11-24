// La bruma del horizonte, POR DISTANCIA REAL a la cámara (no una franja de pantalla).
//
// Antes era un `div` con un degradado vertical en píxeles de pantalla, alrededor de la línea del
// horizonte: su geometría solo dependía de la inclinación, no de qué tan lejos estaba cada cosa, así
// que tapaba lo cercano que cayera en la franja y, entre 70° y 75°, el horizonte saltaba decenas de
// píxeles. La niebla nativa de MapLibre (`setSky`) no sirve aquí: solo se pinta sobre el relieve 3D
// (su sombreador de terreno es el único con `u_fog_*`), y ni las capas planas ni las de three la reciben.
//
// Una sola curva para todo, `smoothstep(inicio, fin, distancia al ojo)` con el MISMO color:
//   · el suelo plano (capas 2D de MapLibre): `CapaBruma`, una capa personalizada con un anillo en el
//     plano del suelo alrededor de la cámara, que solo cubre lo que está más allá de `inicio`
//     (a poca inclinación no cae en pantalla y no cuesta píxeles), puesta DESPUÉS del suelo y ANTES
//     de las capas de three;
//   · lo de three (árboles, impostores, cultivos): `vestirBruma` (materiales de three) y los trozos
//     GLSL de abajo (sombreadores propios) mezclan su color al final con ese mismo factor, calculado
//     en el vértice (así también va bien en `mediump` del teléfono).
// `fin` (donde la bruma ya es opaca) es el MÍNIMO de tres distancias, todas geométricas:
//   · `FIN_ALT` alturas de la cámara (más lejos que eso el suelo ya no aporta detalle);
//   · el plano lejano de MapLibre (`corteDelSuelo`, de `transform.farZ`): el suelo se corta ahí y NUNCA debe verse el corte;
//   · el alcance de los árboles (`BRUMA.alcance`, que fija arbolesDatos.js: el 90 % de lo dibujado queda más cerca), con
//     un piso de la mitad de lo anterior. Más allá hay suelo pelón, y la bruma ya tiene que haberlo cubierto.
// El color es el del horizonte del cielo (motor.js::BRUMA_CSS), así lejos todo converge a él sin línea.
import { MercatorCoordinate } from 'maplibre-gl'
import * as THREE from 'three'
import { U } from './estilo3d.js' // ciclo inocente: estilo3d viste con la bruma, y aquí solo se lee `U` al compilar

export const ID_BRUMA = 'bruma-suelo'

// En alturas de la cámara sobre el suelo: donde empieza la bruma y lo más lejos que llega (`fin` baja si el plano lejano o los árboles piden menos).
const INICIO_ALT = 4
const FIN_ALT = 9
// Y con la cámara baja (al ras) una distancia mínima, para no tragarse el bosque a unos metros.
const INICIO_MIN = 150
const FIN_MIN = 500
// Cuánto del plano lejano de MapLibre se usa (el borde nunca a la vista) y cuánto tarda en seguir al alcance de los árboles (s).
const MARGEN_CORTE = 0.9
// Grados (inclinación + medio campo de visión) desde los que el borde de arriba de la pantalla puede pasar del horizonte.
const HORIZONTE_A_LA_VISTA = 84
const SEGUIR_ALCANCE_S = 0.5

/** A cuántos metros del ojo (por el centro de la pantalla) corta MapLibre el suelo con su plano lejano. */
export function corteDelSuelo(tr, h) {
  const s = Math.sin(tr.pitchInRadians)
  if (s < 0.2) return Infinity // casi de arriba: el plano lejano queda lejísimos
  // Profundidad de un punto del suelo a D del pie de la cámara: D·sen(inclinación) + cámaraAlCentro·cos²(inclinación).
  const D = (tr.farZ - tr.cameraToCenterDistance * (1 - s * s)) / s / tr.pixelsPerMeter
  return D > 0 ? Math.hypot(D, h) : Infinity
}

/** Uniformes compartidos por todo lo que se viste con la bruma (por referencia, como `U` de estilo3d.js). */
export const BRUMA = {
  uBruma: { value: new THREE.Vector2(1e9, 2e9) }, // inicio y fin en metros; sin la capa, sin bruma
  uBrumaColor: { value: new THREE.Vector3(0.9, 0.93, 0.95) }, // sRGB, como sale a pantalla
  uCorte: { value: 1e9 }, // m: desde aquí la bruma es opaca y lo que haya no se dibuja ni se siembra (`fin`; 1e9 = sin recorte)
  alcance: 0, // m: dentro de qué distancia queda el 90 % de los árboles dibujados (0 = sin dato: no limita)
}

/** El factor de bruma de un punto del marco local (el mismo de `uOjo`) en el vértice. */
export const BRUMA_VERT = /* glsl */ `
uniform vec2 uBruma;
uniform float uCorte;
varying float vBruma;
// uOjo.y de fábrica es 1e6 (la capa aún no puso su cámara): sin bruma.
float brumaDe(vec3 p, vec3 ojo) { return ojo.y > 9.0e5 ? 0.0 : smoothstep(uBruma.x, uBruma.y, distance(p, ojo)); }
// Mas alla de uCorte (la bruma ya opaca): no se dibuja.
bool brumaFuera(vec3 p, vec3 ojo) { return ojo.y < 9.0e5 && distance(p, ojo) >= uCorte; }`
export const BRUMA_FRAG = /* glsl */ `
uniform vec3 uBrumaColor;
varying float vBruma;`
/** Para los translúcidos (chorros, gotas, manchas): la bruma baja su alfa, y lo que queda debajo ya es bruma. */
export const BRUMA_FRAG_ALFA = 'varying float vBruma;'
/** Los uniformes de un ShaderMaterial propio con `BRUMA_VERT`: el ojo es el compartido (cada capa lo pone con `ojoDe`). */
export const uniformesBruma = () => ({ uOjo: U.uOjo, uBruma: BRUMA.uBruma, uBrumaColor: BRUMA.uBrumaColor, uCorte: BRUMA.uCorte })
export const BRUMA_MEZCLA = 'gl_FragColor.rgb = mix(gl_FragColor.rgb, uBrumaColor, vBruma);'

/**
 * Viste un material de three (Lambert, Basic…) con la bruma, encadenando su `onBeforeCompile`. Tiene que
 * ir DESPUÉS de lo que ya le inyecte la capa. Sin `uOjo` de la capa usa el compartido (`U.uOjo`, que cada capa pone con `ojoDe`).
 */
export function vestirBruma(material) {
  if (material.__bruma) return material // `vestir` (estilo3d.js) ya la pone: una sola vez
  material.__bruma = true
  const previo = material.onBeforeCompile
  const previaClave = material.customProgramCacheKey?.bind(material)
  material.onBeforeCompile = (sh, r) => {
    if (previo && previo !== THREE.Material.prototype.onBeforeCompile) previo.call(material, sh, r)
    sh.uniforms.uOjo ??= U.uOjo // el ojo de la capa (ojoDe) si el material no trae el suyo
    if (!sh.uniforms.uOjo || !sh.vertexShader.includes('#include <fog_vertex>') || !sh.fragmentShader.includes('#include <dithering_fragment>')) return
    sh.uniforms.uBruma = BRUMA.uBruma
    sh.uniforms.uCorte = BRUMA.uCorte
    sh.uniforms.uBrumaColor = BRUMA.uBrumaColor
    const decl = /uniform\s+vec3\s+uOjo\s*;/.test(sh.vertexShader) ? '' : 'uniform vec3 uOjo;\n'
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${decl}${BRUMA_VERT}`)
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvBruma = brumaDe(mvPosition.xyz, uOjo);')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${BRUMA_FRAG}`)
      .replace('#include <dithering_fragment>', `${BRUMA_MEZCLA}\n#include <dithering_fragment>`)
  }
  material.customProgramCacheKey = () => `${previaClave?.() ?? ''}|bruma`
  material.needsUpdate = true
  return material
}

// ── El suelo: un anillo en el plano z = 0 alrededor de la cámara ─────────────────────────────
const VERT = /* glsl */ `#version 300 es
in vec2 aP;
uniform mat4 uM;
out vec2 vP;
void main() { vP = aP; gl_Position = uM * vec4(aP, 0.0, 1.0); }`
const FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform float uAlt;
uniform vec2 uB;
uniform vec3 uColor;
in vec2 vP;
out vec4 salida;
void main() {
  float f = smoothstep(uB.x, uB.y, sqrt(dot(vP, vP) + uAlt * uAlt));
  salida = vec4(uColor * f, f); // premultiplicado, como el lienzo de MapLibre
}`
const LADOS = 48

function programa(gl) {
  const sh = (tipo, fuente) => { const s = gl.createShader(tipo); gl.shaderSource(s, fuente); gl.compileShader(s); return s }
  const p = gl.createProgram()
  const v = sh(gl.VERTEX_SHADER, VERT), f = sh(gl.FRAGMENT_SHADER, FRAG)
  gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.warn('[bruma]', gl.getShaderInfoLog(v) || gl.getShaderInfoLog(f) || gl.getProgramInfoLog(p))
  gl.deleteShader(v); gl.deleteShader(f)
  return p
}

/**
 * La capa personalizada del suelo. `colorear(map)` devuelve el color de la bruma (el del horizonte del
 * cielo del tema) y se vuelve a pedir cuando cambia el cielo o `map.__brumaSucia` (otro tema).
 */
export class CapaBruma {
  constructor(colorear) {
    this.id = ID_BRUMA
    this.type = 'custom'
    this.renderingMode = '2d'
    this._colorear = colorear
    this._m = new THREE.Matrix4()
    this._t = new THREE.Matrix4()
    this._s = new THREE.Matrix4()
    this._f32 = new Float32Array(16)
  }

  onAdd(map, gl) {
    this.map = map
    this._prog = programa(gl)
    this._loc = {
      m: gl.getUniformLocation(this._prog, 'uM'), alt: gl.getUniformLocation(this._prog, 'uAlt'),
      b: gl.getUniformLocation(this._prog, 'uB'), color: gl.getUniformLocation(this._prog, 'uColor'),
    }
    // Un anillo: dos aros de LADOS vértices (el de dentro y el de fuera), con sus radios puestos cada cuadro en `render`.
    this._vao = gl.createVertexArray()
    this._buf = gl.createBuffer()
    this._idx = gl.createBuffer()
    this._radios = new Float32Array(LADOS * 2 * 2)
    gl.bindVertexArray(this._vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this._buf)
    gl.bufferData(gl.ARRAY_BUFFER, this._radios, gl.DYNAMIC_DRAW)
    const a = gl.getAttribLocation(this._prog, 'aP')
    gl.enableVertexAttribArray(a)
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0)
    const idx = []
    for (let i = 0; i < LADOS; i++) {
      const j = (i + 1) % LADOS
      idx.push(i, LADOS + i, LADOS + j, i, LADOS + j, j)
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._idx)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW)
    gl.bindVertexArray(null)
    this._nIdx = idx.length
    this._skyPrevio = undefined
  }

  onRemove(map, gl) {
    gl.deleteProgram(this._prog); gl.deleteBuffer(this._buf); gl.deleteBuffer(this._idx); gl.deleteVertexArray(this._vao)
    BRUMA.uBruma.value.set(1e9, 2e9); BRUMA.uCorte.value = 1e9
  }

  render(gl, options) {
    const map = this.map, tr = map.transform
    const mat = options?.defaultProjectionData?.mainMatrix
    const ll = tr.getCameraLngLat?.(), alt = tr.getCameraAltitude?.()
    if (!mat || !ll || !Number.isFinite(alt)) return
    // Color: el del cielo del tema, solo cuando algo lo cambió (no se pregunta al DOM cada cuadro).
    const sky = map.getSky?.()
    if (map.__brumaSucia !== false || sky !== this._skyPrevio || map.__cieloPropio !== this._propioPrevio) {
      this._skyPrevio = sky; this._propioPrevio = map.__cieloPropio; map.__brumaSucia = false
      const c = this._colorear(map)
      if (c) {
        BRUMA.uBrumaColor.value.set(c[0] / 255, c[1] / 255, c[2] / 255)
        // Lo que MapLibre no pinta (la rendija entre su plano lejano y el horizonte con el cielo de MapLibre, teselas sin llegar)
        // se ve del color de la bruma, no del fondo de la página.
        map.getContainer().style.backgroundColor = `rgb(${c[0]}, ${c[1]}, ${c[2]})`
      }
    }
    const h = Math.max(alt, 1)
    // El fin: lo más cerca de las tres distancias (ver arriba). El alcance de los árboles se suaviza (el aclareo se
    // reparte cada 150 ms): la bruma no respira; lo geométrico (altura, plano lejano) sigue a la cámara sin retraso.
    const ahora = performance.now()
    const dt = Math.min(0.1, (ahora - (this._ahora ?? ahora)) / 1000); this._ahora = ahora
    const alc = BRUMA.alcance
    this._alc = alc > 0 ? (this._alc ? this._alc + (alc - this._alc) * (1 - Math.exp(-dt / SEGUIR_ALCANCE_S)) : alc) : 0
    if (this._alc && Math.abs(this._alc - alc) > alc * 0.01) map.triggerRepaint()
    let fin = Math.max(FIN_ALT * h, FIN_MIN)
    // El plano lejano solo manda si su corte puede verse: cuando lo de arriba de la pantalla ya no toca el suelo (el
    // horizonte a la vista). Con poca inclinación queda justo detrás de lo que se ve, y tomarlo cubría TODO el suelo
    // de bruma (reportado: la península entera lavada a 35° y a 13°).
    if (tr.pitch + tr.fov / 2 >= HORIZONTE_A_LA_VISTA) fin = Math.min(fin, corteDelSuelo(tr, h) * MARGEN_CORTE)
    // Nunca menos de la mitad de lo geométrico: con pocos árboles a la vista el alcance no dice nada del suelo. Y solo
    // si los árboles llegan más lejos que la altura de la cámara: desde arriba (el alcance que quedó de la última vista
    // de cerca) no se ven y no dicen dónde termina nada.
    if (this._alc > h) fin = Math.min(fin, Math.max(this._alc, fin * 0.5))
    const inicio = Math.min(Math.max(INICIO_ALT * h, INICIO_MIN), fin * 0.6)
    BRUMA.uBruma.value.set(inicio, fin)
    BRUMA.uCorte.value = map.__sinCorte ? 1e9 : fin // `__sinCorte`: solo para medir sin el recorte
    // ¿Cae algo del anillo en pantalla? El punto más lejano que se ve está a h / cos(inclinación + medio
    // campo de visión + margen por las esquinas): si no pasa de `inicio`, no hay nada que pintar.
    const arriba = ((tr.pitch + tr.fov / 2 + 14) * Math.PI) / 180
    if (arriba < Math.PI / 2 && h / Math.cos(arriba) < inicio) return

    const mc = MercatorCoordinate.fromLngLat(ll, 0)
    const u = mc.meterInMercatorCoordinateUnits()
    // Mercator del anillo (x, y en 0..1, y hacia el sur) en metros alrededor del pie de la cámara, en doble
    // precisión y luego a float32: la matriz ya viene reducida a ese marco local.
    this._t.makeTranslation(mc.x, mc.y, 0)
    this._s.makeScale(u, u, u)
    this._m.fromArray(mat).multiply(this._t).multiply(this._s)
    for (let i = 0; i < 16; i++) this._f32[i] = this._m.elements[i]
    // El aro de dentro, a la distancia horizontal donde la distancia al ojo vale `inicio` (con un poco de
    // sobra por el polígono de LADOS lados); el de fuera, más allá del plano lejano (lo que MapLibre aún dibuje allí, que es suelo sin bruma, tiene que quedar tapado).
    const r0 = Math.sqrt(Math.max(inicio * inicio - h * h, 0)) * 0.9
    const corte = corteDelSuelo(tr, h)
    const r1 = Math.max(fin * 6, 40 * h, Number.isFinite(corte) ? corte * 1.2 : 0)
    const R = this._radios
    for (let i = 0; i < LADOS; i++) {
      const a = (i / LADOS) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a)
      R[i * 2] = c * r0; R[i * 2 + 1] = s * r0
      R[(LADOS + i) * 2] = c * r1; R[(LADOS + i) * 2 + 1] = s * r1
    }
    gl.useProgram(this._prog)
    gl.uniformMatrix4fv(this._loc.m, false, this._f32)
    gl.uniform1f(this._loc.alt, h)
    gl.uniform2f(this._loc.b, inicio, fin)
    gl.uniform3fv(this._loc.color, BRUMA.uBrumaColor.value.toArray())
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST)
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.bindVertexArray(this._vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this._buf)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, R)
    gl.drawElements(gl.TRIANGLES, this._nIdx, gl.UNSIGNED_SHORT, 0)
    gl.bindVertexArray(null)
  }
}
