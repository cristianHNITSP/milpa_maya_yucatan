/**
 * FXAA para el mapa ENTERO en la computadora (pedido: «baja la resolución y usa un antialiasing»).
 * El lienzo va a densidad 1 (antes 1.25, gama.js): un 36 % menos de píxeles en cada capa, y esta
 * pasada suaviza la escalera de las orillas. NO MSAA: `antialias: true` colgó la Radeon del usuario
 * (amdgpu ring timeout, 2026-11-14). Va justo DEBAJO del primer rótulo (los textos quedan nítidos)
 * y antes del desenfoque de movimiento. En reposo el mapa no dibuja: no cuesta nada.
 */
import { FXAA_GLSL } from './dibujoABaja'

const ID = 'suavizado-mapa'
const VS = `#version 300 es
in vec2 a; out vec2 uv;
void main() { uv = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }`
const FS = `#version 300 es
precision highp float;
uniform sampler2D c; in vec2 uv; out vec4 o;
${FXAA_GLSL}
void main() { o = fxaa(texture(c, uv)); }`

export function suavizarMapa(map) {
  let gpu = null
  const capa = {
    id: ID, type: 'custom', renderingMode: '2d',
    render(gl) {
      gpu ??= preparar(gl)
      if (!gpu) return
      const vp = gl.getParameter(gl.VIEWPORT), w = vp[2], h = vp[3]
      gl.bindVertexArray(null)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, gpu.tex)
      if (w !== gpu.w || h !== gpu.h) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gpu.w = w; gpu.h = h }
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, vp[0], vp[1], w, h)
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.CULL_FACE)
      gl.colorMask(true, true, true, true)
      gl.useProgram(gpu.prog)
      gl.bindBuffer(gl.ARRAY_BUFFER, gpu.buf)
      gl.enableVertexAttribArray(gpu.loc)
      gl.vertexAttribPointer(gpu.loc, 2, gl.FLOAT, false, 0, 0)
      gl.uniform1i(gpu.uC, 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.disableVertexAttribArray(gpu.loc)
      map.painter?.context?.setDirty() // MapLibre guarda el estado de GL: que lo vuelva a poner todo
    },
  }
  // Debajo del primer rótulo y del desenfoque (si ya está): suavizar y DESPUÉS barrer.
  const colocar = () => {
    if (!map.style?._loaded) return
    const orden = map.style._order
    const antes = orden.includes('desenfoque-movimiento') ? 'desenfoque-movimiento' : orden.find((id) => id !== ID && map.style._layers[id]?.type === 'symbol')
    if (!map.getLayer(ID)) { map.addLayer(capa, antes); return }
    if (antes && orden[orden.indexOf(ID) + 1] !== antes) map.moveLayer(ID, antes)
  }
  map.on('styledata', colocar)
  map.on('webglcontextrestored', () => { gpu = null })
}

function preparar(gl) {
  const sh = (tipo, src) => { const s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : (console.warn('[suavizado]', gl.getShaderInfoLog(s)), null) }
  const v = sh(gl.VERTEX_SHADER, VS), f = sh(gl.FRAGMENT_SHADER, FS)
  if (!v || !f) return null
  const prog = gl.createProgram()
  gl.attachShader(prog, v); gl.attachShader(prog, f); gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('[suavizado]', gl.getProgramInfoLog(prog)); return null }
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, Float32Array.of(-1, -1, 3, -1, -1, 3), gl.STATIC_DRAW)
  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  for (const [k, v2] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v2)
  return { prog, buf, tex, w: 0, h: 0, loc: gl.getAttribLocation(prog, 'a'), uC: gl.getUniformLocation(prog, 'c') }
}
