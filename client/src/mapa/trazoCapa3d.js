/**
 * El trazo del paso 1 del asistente (contorno, su orilla suave, el relleno y la cuadrícula de mecates)
 * dibujado por three.js en el MISMO cuadro que las chinchetas DOM. Antes iba en fuentes GeoJSON de
 * MapLibre: `setData` se recorta en su worker y llega 1 a 3 cuadros tarde, así que al arrastrar las
 * chinchetas iban por delante y el contorno, las medidas y los mecates se quedaban atrás (reportado con
 * captura). Aquí `actualizar()` escribe los vértices en búferes que ya existen y pide un cuadro: el
 * `render` del mapa de ESE cuadro ya los usa. Portado de la app anterior (frontend/src/utils/
 * trazadoCapa3d.js y rejillaShader.js), sin tubos rehechos por cuadro: la línea se ensancha en el
 * shader con grosor fijo en pantalla y la cuadrícula de 20 m la calcula el shader en cada píxel.
 *
 * El contorno va SIN prueba de profundidad (ni el relieve ni un árbol lo tapan: lo que estás marcando no
 * desaparece). El relleno y la cuadrícula sí la usan sin relieve (los árboles de delante se paran
 * encima, «no hay atrás ni adelante» era la queja); con relieve no, porque solo conocen la altura de
 * las esquinas y se hundirían en las lomas. En reposo no pide cuadros.
 */
import * as THREE from 'three'
import { rendererDe, soltarRenderer, proyectarCamara } from './rendererCompartido.js'
import { GAMA } from './gama.js'
import { colorDe } from './colorDe'
import { dibujarABaja, enMovimiento, precompilarABaja } from './dibujoABaja.js'
import { precalentada } from './precalentar.js'
import { MECATE_LADO_M, metrosPorGradoLat, metrosPorGradoLng } from './mecates.js'

const CIRCUNFERENCIA = 2 * Math.PI * 6371008.8 // la de MapLibre (earthRadius)
const mercX = (lng) => (180 + lng) / 360
const mercY = (lat) => (180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) / 360
const PASO_RELIEVE_M = 6 // con relieve, cada lado se parte en nudos para pegarse al suelo
const MAX_NUDOS = 64
const ALZADO_M = 0.4

// Línea con grosor en PÍXELES: cada tramo es un rectángulo que el shader abre a los lados en pantalla,
// con puntas redondas (distancia al tramo en el fragmento). El extremo que queda detrás de la cámara (al
// ras, se ve) se recorta contra el plano cercano antes de abrirlo.
const VERT_LINEA = /* glsl */ `
precision highp float;
uniform mat4 projectionMatrix;
uniform mat4 modelViewMatrix;
uniform vec2 uRes;
uniform float uAncho;
in vec3 aA;
in vec3 aB;
in vec2 aEsq;
out vec3 vC;
void main() {
  mat4 m = projectionMatrix * modelViewMatrix;
  vec4 ca = m * vec4(aA, 1.0), cb = m * vec4(aB, 1.0);
  // Por w (delante de la cámara = w > 0): la z de la matriz de MapLibre no va de -w a w.
  float e = 1e-3 * max(ca.w, cb.w);
  if (ca.w < e && cb.w < e) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vC = vec3(0.0); return; }
  if (ca.w < e) ca = mix(ca, cb, (e - ca.w) / (cb.w - ca.w));
  if (cb.w < e) cb = mix(cb, ca, (e - cb.w) / (ca.w - cb.w));
  vec2 sa = ca.xy / ca.w * 0.5 * uRes, sb = cb.xy / cb.w * 0.5 * uRes;
  vec2 d = sb - sa;
  float L = length(d);
  vec2 t = L > 1e-3 ? d / L : vec2(1.0, 0.0), n = vec2(-t.y, t.x);
  float hw = uAncho * 0.5 + 1.0;
  vec4 c = aEsq.x > 0.5 ? cb : ca;
  c.xy += (n * aEsq.y * hw + t * (aEsq.x * 2.0 - 1.0) * hw) * 2.0 / uRes * c.w;
  vC = vec3(aEsq.x > 0.5 ? L + hw : -hw, aEsq.y * hw, L);
  gl_Position = c;
}`
// En táctil, mediump por defecto; pero `uAncho` también lo lee el vértice (highp) y GLSL ES 3.0 exige la
// MISMA precisión en un uniforme de los dos sombreadores: con mediump el programa no enlazaba («Precisions
// of uniform 'uAncho' differ») y en iPhone y Android el contorno no se dibujaba. Lo geométrico (ancho,
// suavizado, distancia en píxeles, que llega a miles) va en highp; mediump queda para el color.
const FRAG_LINEA = (precision) => /* glsl */ `
precision ${precision} float;
uniform vec3 uColor;
uniform float uAlfa;
uniform highp float uAncho;
uniform highp float uSuave;
in highp vec3 vC;
out vec4 color;
void main() {
  highp float fuera = max(max(-vC.x, vC.x - vC.z), 0.0);
  highp float d = length(vec2(fuera, vC.y)), h = uAncho * 0.5;
  float a = uAlfa * (1.0 - smoothstep(h - uSuave, h + 0.5, d));
  if (a < 0.004) discard;
  color = vec4(uColor, a);
}`

// Relleno y cuadrícula en un solo dibujo. La cuadrícula: distancia a la línea de 20 m más cercana en
// coordenadas de la rejilla (ancla = esquina 1, girada como la de verdad), con fwidth para un grosor fijo
// en pantalla; se apaga cuando la celda mide pocos píxeles (de lejos haría muaré). Siempre highp: con
// mediump, a cientos de metros del ancla, las líneas temblaban.
const VERT_SUP = /* glsl */ `
precision highp float;
uniform mat4 projectionMatrix;
uniform mat4 modelViewMatrix;
in vec3 position;
in vec2 aRejilla;
out vec2 vR;
void main() { vR = aRejilla; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
const FRAG_SUP = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform vec3 uLinea;
uniform float uRelleno;
uniform float uMalla;
uniform float uAnchoPx;
in vec2 vR;
out vec4 color;
void main() {
  vec2 g = vR / ${MECATE_LADO_M.toFixed(1)};
  vec2 w = max(fwidth(g), vec2(1e-6));
  vec2 d = abs(fract(g + 0.5) - 0.5) / w;
  float linea = 1.0 - clamp(min(d.x, d.y) - (uAnchoPx * 0.5 - 0.5), 0.0, 1.0);
  float aL = uMalla * linea * smoothstep(5.0, 12.0, 1.0 / max(w.x, w.y));
  float a = aL + uRelleno * (1.0 - aL);
  if (a < 0.004) discard;
  color = vec4((uLinea * aL + uColor * uRelleno * (1.0 - aL)) / a, a);
}`

// En reposo y arrastrando (el «latido» de antes, que hacían las transiciones de MapLibre).
const QUIETO = { relleno: 0.1, haloA: 0.22, haloW: 9, linea: 2.5 }
const VIVO = { relleno: 0.2, haloA: 0.45, haloW: 14, linea: 3.2 }
const LATIDO_MS = 420

export class CapaTrazo3D {
  constructor(id = 'np-trazo-3d') {
    this.id = id
    this.type = 'custom'
    this.renderingMode = '3d'
    this._origen = { x: 0, y: 0, z: 0 }
    this._esc = 0
    this._lat0 = null
    this._nSeg = 0
    this._capSeg = 0
    this._nSup = 0
    this._capSup = 0
    this._nTri = -1
    this._visible = true
    this._lat = { ...QUIETO, desde: { ...QUIETO }, hacia: QUIETO, t0: 0 }
  }

  onAdd(map, gl) {
    this.map = map
    this.camera = new THREE.Camera()
    this.scene = new THREE.Scene()
    this.renderer = rendererDe(map, gl, this)
    const tactil = GAMA.tactil ? 'mediump' : 'highp'
    this._uRes = { value: new THREE.Vector2(1, 1) }
    this._uColor = { value: new THREE.Color(0xc8a040) }
    const linea = (ancho, alfa, suave) => new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERT_LINEA, fragmentShader: FRAG_LINEA(tactil),
      uniforms: { uRes: this._uRes, uColor: this._uColor, uAncho: { value: ancho }, uAlfa: { value: alfa }, uSuave: { value: suave } },
      // Dos caras: el rectángulo de un tramo queda de frente o de espaldas según su sentido.
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    })
    this._matHalo = linea(QUIETO.haloW, QUIETO.haloA, 3)
    this._matLinea = linea(QUIETO.linea, 1, 0.75)
    this._matSup = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERT_SUP, fragmentShader: FRAG_SUP,
      uniforms: { uColor: this._uColor, uLinea: { value: new THREE.Color(colorDe('var(--oro)')) }, uRelleno: { value: QUIETO.relleno }, uMalla: { value: 0.9 }, uAnchoPx: { value: 1.3 } },
      transparent: true, depthTest: true, depthWrite: false, side: THREE.DoubleSide,
    })
  }

  onRemove() {
    for (const m of [this._halo, this._linea, this._sup]) m?.geometry.dispose()
    this._matHalo?.dispose(); this._matLinea?.dispose(); this._matSup?.dispose()
    soltarRenderer(this.renderer, this)
    this.renderer = null
  }

  /** Búferes de la línea con lugar para `n` tramos; solo se rehacen si no caben (nunca por cuadro). */
  _lineaPara(n) {
    if (n <= this._capSeg) return
    const cap = Math.max(16, 2 ** Math.ceil(Math.log2(n)))
    const geo = new THREE.BufferGeometry()
    const esq = new Float32Array(cap * 8), idx = new Uint32Array(cap * 6)
    for (let s = 0; s < cap; s++) {
      esq.set([0, -1, 0, 1, 1, -1, 1, 1], s * 8)
      const v = s * 4
      idx.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], s * 6)
    }
    geo.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(cap * 12), 3).setUsage(THREE.DynamicDrawUsage))
    geo.setAttribute('aB', new THREE.BufferAttribute(new Float32Array(cap * 12), 3).setUsage(THREE.DynamicDrawUsage))
    geo.setAttribute('aEsq', new THREE.BufferAttribute(esq, 2))
    geo.setIndex(new THREE.BufferAttribute(idx, 1))
    this._halo?.geometry.dispose()
    if (this._halo) this.scene.remove(this._halo, this._linea)
    this._halo = new THREE.Mesh(geo, this._matHalo)
    this._linea = new THREE.Mesh(geo, this._matLinea)
    this._halo.frustumCulled = this._linea.frustumCulled = false
    this._halo.renderOrder = 1; this._linea.renderOrder = 2
    this.scene.add(this._halo, this._linea)
    this._capSeg = cap
  }

  _supPara(n) {
    if (n <= this._capSup) return
    const cap = Math.max(16, 2 ** Math.ceil(Math.log2(n)))
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage))
    geo.setAttribute('aRejilla', new THREE.BufferAttribute(new Float32Array(cap * 2), 2).setUsage(THREE.DynamicDrawUsage))
    if (this._sup) { this._sup.geometry.dispose(); this.scene.remove(this._sup) }
    this._sup = new THREE.Mesh(geo, this._matSup)
    this._sup.frustumCulled = false
    this.scene.add(this._sup)
    this._capSup = cap
    this._nTri = -1
  }

  _local(lng, lat, y, arr, i) {
    arr[i] = (mercX(lng) - this._origen.x) / this._esc
    arr[i + 1] = y
    arr[i + 2] = (mercY(lat) - this._origen.y) / this._esc
  }

  /**
   * Los vértices de AHORA ([lng, lat], abierto). Escribe en los búferes y pide UN cuadro: lo llama el
   * manejador del arrastre, el mismo que mueve las chinchetas, así que los dos salen en ese cuadro.
   * @param {object} o  angulo: giro de la rejilla (rad); malla: dibujar la cuadrícula; forma: false si
   *   solo se trasladó o giró (la triangulación no cambia y no se rehace).
   */
  actualizar(vs, { angulo = 0, malla = true, forma = true, cruza = false } = {}) {
    if (!this.map || !this.scene) return
    const n = vs?.length ?? 0
    if (n < 2) { this._nSeg = 0; this._nSup = 0; this.map.triggerRepaint(); return }
    const [lng0, lat0] = vs[0]
    // El origen local se fija una vez (y se mueve si la parcela se va a más de ~5 km): float32 en metros
    // cerca del origen, sin rehacer nada por cuadro.
    if (this._lat0 == null || Math.abs(lat0 - this._lat0) > 0.05 || Math.abs(lng0 - this._lng0) > 0.05) {
      this._lat0 = lat0; this._lng0 = lng0
      this._origen.x = mercX(lng0); this._origen.y = mercY(lat0)
      this._esc = 1 / (CIRCUNFERENCIA * Math.cos((lat0 * Math.PI) / 180))
    }
    const relieve = Boolean(this.map.getTerrain?.())
    const alto = (lng, lat) => (relieve ? this.map.queryTerrainElevation([lng, lat]) ?? 0 : 0) + ALZADO_M
    const cerrado = n >= 3
    const lados = cerrado ? n : n - 1

    // Contorno: un tramo por lado (con relieve, partido en nudos que siguen el suelo).
    let tramos = 0
    const nudosDe = (a, b) => {
      if (!relieve) return 1
      const dx = (b[0] - a[0]) * metrosPorGradoLng(a[1]), dy = (b[1] - a[1]) * metrosPorGradoLat(a[1])
      return Math.max(1, Math.min(MAX_NUDOS, Math.ceil(Math.hypot(dx, dy) / PASO_RELIEVE_M)))
    }
    for (let i = 0; i < lados; i++) tramos += nudosDe(vs[i], vs[(i + 1) % n])
    this._lineaPara(tramos)
    const geo = this._halo.geometry, A = geo.attributes.aA.array, B = geo.attributes.aB.array
    let s = 0, ant = null
    for (let i = 0; i < lados; i++) {
      const a = vs[i], b = vs[(i + 1) % n], k = nudosDe(a, b)
      for (let j = 0; j < k; j++) {
        const t0 = j / k, t1 = (j + 1) / k
        const l0 = a[0] + (b[0] - a[0]) * t0, p0 = a[1] + (b[1] - a[1]) * t0
        const l1 = a[0] + (b[0] - a[0]) * t1, p1 = a[1] + (b[1] - a[1]) * t1
        const y0 = ant ?? alto(l0, p0), y1 = alto(l1, p1)
        ant = y1
        for (let q = 0; q < 4; q++) { this._local(l0, p0, y0, A, (s * 4 + q) * 3); this._local(l1, p1, y1, B, (s * 4 + q) * 3) }
        s++
      }
    }
    this._nSeg = tramos
    geo.attributes.aA.needsUpdate = geo.attributes.aB.needsUpdate = true
    geo.setDrawRange(0, tramos * 6)

    // Relleno y cuadrícula.
    if (!cerrado || cruza) this._nSup = 0
    else {
      this._supPara(n)
      const g = this._sup.geometry, P = g.attributes.position.array, R = g.attributes.aRejilla.array
      const mLat = metrosPorGradoLat(lat0), mLng = metrosPorGradoLng(lat0), cos = Math.cos(angulo), sin = Math.sin(angulo)
      for (let i = 0; i < n; i++) {
        const [lng, lat] = vs[i]
        this._local(lng, lat, alto(lng, lat) - ALZADO_M * 0.75, P, i * 3)
        const x = (lng - lng0) * mLng, y = (lat - lat0) * mLat
        R[i * 2] = x * cos + y * sin; R[i * 2 + 1] = -x * sin + y * cos
      }
      g.attributes.position.needsUpdate = g.attributes.aRejilla.needsUpdate = true
      // Triangular solo si cambió la FORMA (mover y girar no la cambian): sin basura por cuadro.
      if (forma || this._nTri !== n) {
        const tri = THREE.ShapeUtils.triangulateShape(vs.map(([x, y]) => new THREE.Vector2(x, y)), [])
        g.setIndex(tri.flat())
        this._nTri = n
      }
      this._nSup = n
      this._matSup.uniforms.uMalla.value = malla ? 0.9 : 0
      this._matSup.depthTest = !relieve
    }
    this.map.triggerRepaint()
  }

  /** Color del contorno y del relleno (oro, o rojo con un error del trazo). */
  color(c) { this._uColor.value.set(c); this.map?.triggerRepaint() }

  /** Se aviva al arrastrar y vuelve suave al soltar (420 ms; solo pinta mientras dura). */
  latir(vivo) {
    const l = this._lat
    l.desde = { relleno: l.relleno, haloA: l.haloA, haloW: l.haloW, linea: l.linea }
    l.hacia = vivo ? VIVO : QUIETO
    l.t0 = performance.now()
    this.map?.triggerRepaint()
  }

  mostrar(si) { if (this._visible !== si) { this._visible = si; this.map?.triggerRepaint() } }

  render(gl, options) {
    if (!this.renderer || !this._visible || (!this._nSeg && !this._nSup)) return
    if (!precalentada(this.map, this.renderer, this.scene, this.camera)) return
    const l = this._lat
    const t = Math.min(1, (performance.now() - l.t0) / LATIDO_MS), e = 1 - (1 - t) ** 3
    for (const k of ['relleno', 'haloA', 'haloW', 'linea']) l[k] = l.desde[k] + (l.hacia[k] - l.desde[k]) * e
    if (t < 1) this.map.triggerRepaint()
    const pr = this.map.getPixelRatio?.() ?? 1
    this._uRes.value.set(gl.drawingBufferWidth, gl.drawingBufferHeight)
    this._matHalo.uniforms.uAncho.value = l.haloW * pr
    this._matHalo.uniforms.uAlfa.value = l.haloA
    this._matHalo.uniforms.uSuave.value = 3 * pr
    this._matLinea.uniforms.uAncho.value = l.linea * pr
    this._matLinea.uniforms.uSuave.value = 0.75 * pr
    this._matSup.uniforms.uRelleno.value = l.relleno
    this._matSup.uniforms.uAnchoPx.value = 1.2 * pr
    if (this._halo) this._halo.visible = this._linea.visible = this._nSeg > 0
    if (this._sup) this._sup.visible = this._nSup > 0
    proyectarCamara(this.camera, options.defaultProjectionData.mainMatrix, this._origen, this._esc)
    // Como árboles, riego y cultivos: al MOVER la cámara el contorno (halo y línea, sin prueba de profundidad) se
    // pinta a la escala del gobernador y se pega (dibujoABaja.js). El relleno y la cuadrícula se quedan nítidos y
    // van ANTES (los tapan los árboles de delante: necesitan la profundidad del mapa, que el búfer chico no tiene).
    const v = this.map.__velocidadPx ?? 0
    this._aBaja = enMovimiento.escala < 1 && (this._aBaja ? v > 0.5 : v > 1.5)
    if (this._aBaja && this._nSeg > 0) {
      const l1 = this._halo.visible
      this._halo.visible = this._linea.visible = false
      this.renderer.resetState()
      this.renderer.render(this.scene, this.camera)
      this._halo.visible = this._linea.visible = l1
      if (this._sup) this._sup.visible = false
      dibujarABaja(this.renderer, gl, enMovimiento.escala, () => this.renderer.render(this.scene, this.camera))
      if (this._sup) this._sup.visible = this._nSup > 0
    } else {
      this.renderer.resetState()
      this.renderer.render(this.scene, this.camera)
      if (v < 0.3) precompilarABaja(this.renderer, gl, this.scene, this.camera) // la variante «a baja» de lo nuevo: el primer arrastre no compila
    }
  }
}
