/**
 * DESENFOQUE DE MOVIMIENTO DE CÁMARA, como en los videojuegos (pedido: «que se sienta el
 * movimiento; que no se desenfoque solo por presionar»). En cada cuadro se compara la cámara con la
 * del cuadro anterior. Para el suelo (Yucatán es plano) ese cambio es una HOMOGRAFÍA 3×3: con ella
 * cada píxel sabe cuánto y hacia dónde se movió en pantalla —de lado al arrastrar, hacia afuera al
 * acercar, en círculo al girar, más arriba que abajo al inclinar— y el sombreador lo barre a lo largo
 * de ESA dirección sobre el cuadro ya pintado. Quieto (aunque se esté presionando) la velocidad es
 * cero y no hay barrido. Al parar se desvanece en unos cuadros.
 *
 * El mapa NO baja de resolución (pedido: «no le bajes la resolución a todo, solo a lo más pesado»).
 *
 * En la COMPUTADORA (ratón, trackpad) el arrastre es 1:1 con el puntero y se mira de cerca lo que hay
 * debajo (pedido: «tampoco en desktop se siente bien mover»): cada arrastre lento se barría, las
 * texturas bajaban a un tercio y el filtrado anisotrópico se apagaba, y al soltar todo saltaba a
 * nítido. Ahí el barrido solo entra con movimientos rápidos, las texturas casi no bajan y el
 * anisotrópico se queda; en el teléfono sigue como antes (ahorra batería y no se nota en pantalla chica).
 */
import { GAMA } from './gama'
import { obtenerPreferencias } from '@/lib/preferencias'
import { SIN_GPU } from '@/lib/sinGpu'


const UMBRAL_PX = 1.5 // px CSS por cuadro: menos que esto no es movimiento (presionar, temblor)
const MUESTRAS = 10
// Sutil (pedido: «está muy fuerte, que sea sutil»): el barrido cubre un TERCIO de lo que se movió
// en el cuadro, con tope de ~1 % de la pantalla, y entra poco a poco con la velocidad (entre
// UMBRAL_PX y PLENO_PX) en vez de encenderse de golpe.
// La fuerza del desenfoque la elige cada quien (Preferencias → Mapa, `mapaDesenfoque` en %; 0 lo apaga).
const obturador = () => (obtenerPreferencias().mapaDesenfoque ?? 40) / 100
const SALTO_PX = 600 // px CSS en un cuadro: más que esto es un salto de cámara, no un arrastre
const MAX_NDC = 0.05 // y aquí su largo máximo (fracción de media pantalla; en un teléfono angosto, 0.025 eran ~5 px: «desapareció»)
const PLENO_PX = GAMA.tactil ? 12 : 20
// Desde qué velocidad se barre (px CSS por cuadro). En la computadora, solo lo rápido (un lanzón).
const BARRE_DESDE_PX = GAMA.tactil ? UMBRAL_PX : 4
const SUAVE = 0.4 // cuánto pesa el cuadro nuevo en la velocidad (los eventos del ratón llegan a saltos)
// Sin GPU (lib/sinGpu.js) el barrido es un pase más pintado por software: no se hace.
// Se mira en cada cuadro: «Reducir movimiento» de Preferencias (clase sin-movimiento) o del sistema lo apaga al momento.
const pideQuieto = matchMedia('(prefers-reduced-motion: reduce)')
const sinDesenfoque = () => SIN_GPU || pideQuieto.matches || document.documentElement.classList.contains('sin-movimiento')

// ── Texturas a media calidad al moverse ───────────────────────────────────
// Pedido: «baja la calidad de las texturas al movernos, todas las del mapa menos rótulos e iconos».
// Moviéndose, cada textura del mapa CON mipmaps (las teselas raster: foto, topográfico, textura del
// suelo…) se lee desde su versión a la MITAD (TEXTURE_MIN_LOD): ¼ de lectura de memoria en
// la GPU, y el barrido lo disimula. Y sin filtrado anisotrópico (caro inclinado). Al parar, nítidas.
// Rótulos e iconos no tienen mipmaps, así que no se tocan; los rótulos raster de la foto (fuente
// `etiquetas`) se marcan aparte para que tampoco.
export const calidad = { baja: false }
// Qué tan gruesas se leen moviéndose: 1 = la mitad de lado, 2 = la cuarta parte (pedido: «pixela un poco más»).
const LOD_EN_MOVIMIENTO = GAMA.tactil ? 1.5 : 0.5
let texturaParchada = false
function parcharTexturas(map) {
  if (texturaParchada) return true
  let T = null
  for (const tm of Object.values(map.style?.tileManagers ?? {})) {
    for (const t of Object.values(tm._inViewTiles?._tiles ?? tm._tiles ?? {})) { T = (t.texture ?? t.demTexture ?? t.imageAtlasTexture ?? t.glyphAtlasTexture)?.constructor; if (T) break }
    if (T) break
  }
  if (!T?.prototype?.bind) return false
  texturaParchada = true
  const bind = T.prototype.bind
  T.prototype.bind = function (filter, wrap, minFilter) {
    bind.call(this, filter, wrap, minFilter)
    if (!this.useMipmap) return // (MapLibre 6 ya no tiene `isSizePowerOfTwo`: WebGL2 hace mipmaps de cualquier tamaño)
    // (Las texturas se reciclan entre teselas: una que se bajó y ahora es de rótulos vuelve a nítida.)
    // TEXTURE_MIN_LOD, NO TEXTURE_BASE_LEVEL: con el nivel base en 1, una textura sin ese nivel (las
    // teselas vacías de 1×1 del suelo, por ejemplo) queda INCOMPLETA y la GPU la pinta NEGRA
    // (reportado con capturas: cuadros negros en satélite y en el iPhone). MIN_LOD solo acota qué
    // tan fino se lee: si el nivel no existe, se usa el más cercano.
    const gl = this.context.gl, lod = calidad.baja && !this.__nitida ? LOD_EN_MOVIMIENTO : -1000
    if (this.__lod !== lod) { gl.texParameterf(gl.TEXTURE_2D, gl.TEXTURE_MIN_LOD, lod); this.__lod = lod }
    const ani = this.context.extTextureFilterAnisotropic
    if (lod > 0 && ani && GAMA.tactil) gl.texParameterf(gl.TEXTURE_2D, ani.TEXTURE_MAX_ANISOTROPY_EXT, 1)
  }
  return true
}

const IDX = [0, 1, 3]
// La homografía suelo (Mercator 0..1) → pantalla (recorte), por filas.
function homografia(t) {
  const M = t.modelViewProjectionMatrix, ws = t.worldSize, H = new Float64Array(9)
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) H[r * 3 + c] = M[IDX[c] * 4 + IDX[r]] * (c < 2 ? ws : 1)
  return H
}
function inv3(m) {
  const [a, b, c, d, e, f, g, h, i] = m
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C
  if (!det) return null
  return Float64Array.of(A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det)
}
function mul3(x, y) {
  const o = new Float64Array(9)
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = x[r * 3] * y[c] + x[r * 3 + 1] * y[3 + c] + x[r * 3 + 2] * y[6 + c]
  return o
}
const IDENT = Float64Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1)
// Cuánto se mueve (en NDC) el punto (x, y) de la pantalla según R.
function despl(R, x, y) {
  const w = R[6] * x + R[7] * y + R[8]
  if (w <= 1e-6) return 0
  return Math.hypot(x - (R[0] * x + R[1] * y + R[2]) / w, y - (R[3] * x + R[4] * y + R[5]) / w)
}

const VS = `attribute vec2 a; varying vec2 uv; void main(){ uv = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }`
const FS = `precision highp float;
uniform sampler2D t; uniform mat3 R; uniform float maxv; uniform float fuerza; varying vec2 uv;
void main(){
  vec2 n = uv * 2.0 - 1.0;
  vec3 p = R * vec3(n, 1.0);
  vec2 v = vec2(0.0);
  // Lejos del horizonte de la cámara anterior (p.z ~ 0) la reproyección no vale: sin barrido. Y nada
  // no finito: un NaN en la coordenada de muestreo lee SIEMPRE el mismo texel (ver el ruido, abajo).
  if (p.z > 0.05) { v = n - p.xy / p.z; float l = length(v); v = (l < 1e4) ? (l > maxv ? v * (maxv / l) : v) : vec2(0.0); }
  v *= 0.5 * fuerza; // NDC → uv
  // Ruido «interleaved gradient noise» (Jimenez): sus argumentos son chicos. El de antes,
  // fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453), le pasaba a sin() números
  // de hasta ~1e5 en un lienzo grande y la Radeon (Brave/ANGLE) devolvía basura: NaN en la
  // coordenada de muestreo, la textura leída siempre en el mismo texel y, arriba de la recta
  // dot(gl_FragCoord, (12.99, 78.23)) = límite (pendiente 0.166), el mapa de un solo color al
  // moverse (medido en GPU real cuadro a cuadro; en ventana chica, Firefox y el teléfono no pasaba).
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  vec4 c = vec4(0.0);
  for (int i = 0; i < ${MUESTRAS}; i++) { float s = (float(i) + 0.5 + j) / ${MUESTRAS}.0 - 0.5; c += texture2D(t, uv - v * s); }
  gl_FragColor = c / ${MUESTRAS}.0;
}`

const ID = 'desenfoque-movimiento'

/** El primer rótulo (capa `symbol`) del estilo: lo que va debajo de él se barre; él y lo de arriba no. */
export function primerRotulo(map) {
  return map.style?._order?.find((id) => id !== ID && map.style._layers[id]?.type === 'symbol')
}

export function movimientoDeCamara(map) {
  let Hprev = null
  // Acercar o alejar (rueda, pellizco, doble toque) NO barre: el zoom es un barrido radial de toda la
  // pantalla en cada cuadro, justo cuando también llegan teselas nuevas, y con la rueda los pasos se
  // encadenan (reportado: «se acumula y se pone todo de golpe, tirones»). Arrastrar y girar sí.
  let zoomPrevio = null, ultimoZoom = -1e9
  const Rs = Float64Array.from(IDENT)
  let gpu = null // { prog, buf, tex, loc, uR, uMax, w, h }

  // Una capa del mapa JUSTO DEBAJO del primer rótulo (pedido: «que afecte a todo menos a los iconos
  // de negocio y los nombres de estado y ciudad»): barre lo ya pintado y los rótulos se dibujan
  // encima, nítidos. Se vuelve a acomodar cada vez que cambia el estilo (otra base, capas nuevas).
  const capa = {
    id: ID, type: 'custom', renderingMode: '2d',
    render(gl) {
      const H = homografia(map.transform)
      const Hi = inv3(H)
      const R = Hprev && Hi ? mul3(Hprev, Hi) : IDENT
      Hprev = H
      const mitad = map.getCanvas().clientWidth / 2
      // Un SALTO de cámara (jumpTo, volver de otra pestaña, un cuadro tragado) no es movimiento: la
      // matriz entre las dos cámaras queda casi singular y, suavizada, se disparaba (medido: 4 711 px
      // por cuadro, barrido a fondo y árboles a baja). Se descarta y se empieza de cero.
      const salto = !(Math.abs(R[8]) > 1e-6) || despl(R, 0, 0) * mitad > SALTO_PX || R.some((x) => !Number.isFinite(x))
      if (salto) Rs.set(IDENT)
      else for (let k = 0; k < 9; k++) Rs[k] = Rs[k] * (1 - SUAVE) + (R[k] / R[8]) * SUAVE
      const px = Math.max(despl(Rs, 0, 0), despl(Rs, 0.7, 0.7), despl(Rs, -0.7, 0.7), despl(Rs, 0.7, -0.7), despl(Rs, -0.7, -0.7)) * mitad
      map.__velocidadPx = px // la usan las capas pesadas para bajar su resolución (dibujoABaja.js)
      // Texturas a media calidad moviéndose (con margen para no titubear); al volver, un cuadro más nítido.
      parcharTexturas(map)
      const baja = calidad.baja ? px > 0.5 : px > UMBRAL_PX
      if (baja !== calidad.baja) {
        calidad.baja = baja
        map.__anisoPitch ??= map.getAnisotropicFilterPitch() // (MapLibre 6: `painter.options` ya no existe)
        if (GAMA.tactil) map.setAnisotropicFilterPitch(baja ? 90 : map.__anisoPitch)
        if (!baja) map.triggerRepaint()
      }
      const z = map.transform.zoom
      if (zoomPrevio != null && Math.abs(z - zoomPrevio) > 1e-4) ultimoZoom = performance.now()
      zoomPrevio = z
      const acercando = performance.now() - ultimoZoom < 250
      if (px > BARRE_DESDE_PX && !sinDesenfoque() && !acercando && obturador() > 0) barrer(gl, Rs, obturador() * Math.min(1, (px - BARRE_DESDE_PX) / (PLENO_PX - BARRE_DESDE_PX)))
      // Sigue pintando mientras el barrido se desvanece (si no, el último cuadro quedaría borroso).
      if (px > 0.3) map.triggerRepaint()
      // Por debajo: a CERO y un último cuadro, ya con todo a plena calidad. Antes se quedaba en ~0.2
      // sin pedir más cuadros y lo pintado era el de calidad baja (medido en Brave con GPU real:
      // árboles borrosos hasta que F12 forzaba otro cuadro). Umbral, NO `> 0`: con el mapa inclinado
      // la homografía de una cámara quieta deja un residuo de redondeo (~1e-9 px) y comparar contra
      // cero pedía cuadros sin fin (medido en GPU real: 355 cuadros en 6 s de reposo).
      else if (px > 0.02) { Rs.set(IDENT); map.__velocidadPx = 0; map.triggerRepaint() }
    },
  }
  const colocar = () => {
    if (!map.style?._loaded) return
    const antes = primerRotulo(map)
    if (!map.getLayer(ID)) { map.addLayer(capa, antes); return }
    const orden = map.style._order
    if (antes && orden[orden.indexOf(ID) + 1] !== antes) map.moveLayer(ID, antes)
  }
  // Red de seguridad: al terminar de moverse, SIEMPRE un último cuadro nítido. Si por cualquier razón
  // la velocidad suavizada se queda arriba (un cuadro tragado, una pestaña en segundo plano), el
  // mapa quedaba pintado con el barrido y la calidad baja hasta que algo lo redibujaba (reportado en
  // Brave: «queda todo borroso y al abrir F12 se arregla»: F12 cambia el tamaño y redibuja).
  let limpiar = 0
  const cuadroNitido = () => {
    clearTimeout(limpiar)
    limpiar = setTimeout(() => {
      if (map._removed || map.isMoving() || (map.__velocidadPx ?? 0) <= 0.05) return
      Rs.set(IDENT); Hprev = null; map.__velocidadPx = 0
      calidad.baja = false
      map.triggerRepaint()
    }, 160)
  }
  map.on('moveend', cuadroNitido)
  map.on('idle', cuadroNitido)
  map.on('styledata', colocar)
  map.on('data', (e) => { if (e.sourceId === 'etiquetas' && e.tile?.texture) e.tile.texture.__nitida = true })
  map.on('webglcontextrestored', () => { gpu = null })

  function barrer(gl, Rm, fuerza) {
    const ctx = map.painter?.context
    if (!gpu) gpu = preparar(gl)
    if (!gpu) return
    // Sobre el framebuffer y el viewport que MapLibre tenga puestos (con relieve 3D puede no ser el lienzo).
    const vp = gl.getParameter(gl.VIEWPORT), w = vp[2], h = vp[3]
    gl.bindVertexArray?.(null)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, gpu.tex)
    if (w !== gpu.w || h !== gpu.h) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gpu.w = w; gpu.h = h
    }
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, vp[0], vp[1], w, h)
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.CULL_FACE)
    gl.colorMask(true, true, true, true)
    gl.useProgram(gpu.prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.buf)
    gl.enableVertexAttribArray(gpu.loc)
    gl.vertexAttribPointer(gpu.loc, 2, gl.FLOAT, false, 0, 0)
    // mat3 de GLSL va por columnas.
    gl.uniformMatrix3fv(gpu.uR, false, Float32Array.of(Rm[0], Rm[3], Rm[6], Rm[1], Rm[4], Rm[7], Rm[2], Rm[5], Rm[8]))
    gl.uniform1f(gpu.uMax, MAX_NDC)
    gl.uniform1f(gpu.uF, fuerza)
    gl.uniform1i(gpu.uT, 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.disableVertexAttribArray(gpu.loc)
    ctx?.setDirty() // MapLibre guarda el estado de GL: que lo vuelva a poner todo
  }
}

function preparar(gl) {
  const sh = (tipo, src) => { const s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : (console.warn('[movimiento]', gl.getShaderInfoLog(s)), null) }
  const v = sh(gl.VERTEX_SHADER, VS), f = sh(gl.FRAGMENT_SHADER, FS)
  if (!v || !f) return null
  const prog = gl.createProgram()
  gl.attachShader(prog, v); gl.attachShader(prog, f); gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('[movimiento]', gl.getProgramInfoLog(prog)); return null }
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, Float32Array.of(-1, -1, 3, -1, -1, 3), gl.STATIC_DRAW)
  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return { prog, buf, tex, w: 0, h: 0, loc: gl.getAttribLocation(prog, 'a'), uR: gl.getUniformLocation(prog, 'R'), uMax: gl.getUniformLocation(prog, 'maxv'), uF: gl.getUniformLocation(prog, 'fuerza'), uT: gl.getUniformLocation(prog, 't') }
}
