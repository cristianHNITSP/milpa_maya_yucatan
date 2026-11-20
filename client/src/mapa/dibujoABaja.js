/**
 * Dibujar UNA capa de three.js a menos resolución y pegarla en el mapa (pedido: «no le bajes la
 * resolución a todo, solo a lo más pesado»). Medido por capas con el pan cuadro a cuadro: los
 * árboles eran lo que más costaba (~21 % del cuadro). Mientras la cámara se mueve se pintan a
 * `escala` de lado en un búfer propio CON su profundidad, y se pegan escribiendo esa profundidad:
 * los edificios los siguen tapando igual. El resto del mapa y los rótulos se quedan nítidos.
 *
 * Lo que no escribe profundidad (las sombras en el suelo, transparencias) se pega en una segunda
 * pasada ENCIMA de lo ya pintado y sin escribir profundidad: al moverse, una sombra puede quedar
 * sobre un edificio hasta que la cámara para (antes se iba al fondo y el suelo la tapaba).
 */
import * as THREE from 'three'
import { enMovimiento } from './gobernador'

// El lado al que se pintan y si se suavizan: lo mueve el gobernador (gobernador.js, sin three) o el panel.
export { enMovimiento }

const VS = `#version 300 es
in vec2 a; out vec2 uv;
void main() { uv = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }`
/** FXAA de 9 lecturas sobre el sampler `c` en `uv` (GLSL ES 3.0): lo comparte suavizadoMapa.js. */
export const FXAA_GLSL = `float luma(vec4 k) { return dot(k.rgb, vec3(0.299, 0.587, 0.114)) + k.a * 0.5; }
// FXAA (la variante clásica de 9 lecturas, la de three.js): suaviza la escalera de las orillas en la
// dirección de la orilla, sobre el búfer chico. Trabaja en color premultiplicado: también suaviza el
// contorno contra lo transparente (la silueta de la copa sobre el mapa).
vec4 fxaa(vec4 m) {
  vec2 t = 1.0 / vec2(textureSize(c, 0));
  vec4 nw = texture(c, uv + vec2(-0.5, -0.5) * t), ne = texture(c, uv + vec2(0.5, -0.5) * t);
  vec4 sw = texture(c, uv + vec2(-0.5, 0.5) * t), se = texture(c, uv + vec2(0.5, 0.5) * t);
  float lnw = luma(nw), lne = luma(ne), lsw = luma(sw), lse = luma(se), lm = luma(m);
  float lmin = min(lm, min(min(lnw, lne), min(lsw, lse))), lmax = max(lm, max(max(lnw, lne), max(lsw, lse)));
  if (lmax - lmin < max(0.0312, lmax * 0.125)) return m; // sin orilla: tal cual (lo más común, barato)
  vec2 dir = vec2(-((lnw + lne) - (lsw + lse)), (lnw + lsw) - (lne + lse));
  float red = max((lnw + lne + lsw + lse) * 0.03125, 1.0 / 128.0);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + red), -4.0, 4.0) * t;
  vec4 a = 0.5 * (texture(c, uv - dir / 6.0) + texture(c, uv + dir / 6.0));
  vec4 b = a * 0.5 + 0.25 * (texture(c, uv - dir * 0.5) + texture(c, uv + dir * 0.5));
  float lb = luma(b);
  return (lb < lmin || lb > lmax) ? a : b;
}
`
const FS = `#version 300 es
precision highp float;
uniform sampler2D c; uniform highp sampler2D d; uniform int sinProf; uniform int suave; in vec2 uv; out vec4 o;
${FXAA_GLSL}void main() {
  // El color se lee con filtro LINEAL (se reescala suave, sin cuadritos); la profundidad no se puede
  // filtrar: se toma la MÁS CERCANA de los 4 texeles que mezcla el filtro. Así la orilla suavizada de
  // una copa lleva la profundidad de la copa y un edificio delante la sigue tapando.
  vec4 k = texture(c, uv);
  if (k.a < 0.004) discard;
  // Dos pasadas: (0) lo que escribió profundidad, con la suya; (1) lo que no (sombras en el suelo,
  // tuberías transparentes), encima de lo ya pintado y sin escribir profundidad. Antes lo segundo se
  // pegaba con profundidad 1 (al fondo) y el suelo del mapa lo tapaba: al mover el mapa
  // desaparecían las sombras y las tuberías (reportado).
  ivec2 s = textureSize(d, 0), i = ivec2(floor(uv * vec2(s) - 0.5)), m = s - 1;
  float z = min(min(texelFetch(d, clamp(i, ivec2(0), m), 0).r, texelFetch(d, clamp(i + ivec2(1, 0), ivec2(0), m), 0).r),
                min(texelFetch(d, clamp(i + ivec2(0, 1), ivec2(0), m), 0).r, texelFetch(d, clamp(i + ivec2(1, 1), ivec2(0), m), 0).r));
  if ((sinProf == 0) == (z >= 0.99999)) discard;
  gl_FragDepth = sinProf == 1 ? 0.0 : z;
  if (suave == 1) k = fxaa(k);
  // El búfer ya está en el espacio del lienzo (sRGB, premultiplicado: three mezcla sobre (0,0,0,0)):
  // se copia tal cual (ver bufferDe).
  o = k;
}`

const porRenderer = new WeakMap()

function bufferDe(renderer, vp, escala, redimensionar = true) {
  const w = Math.max(1, Math.round(vp[2] * escala)), h = Math.max(1, Math.round(vp[3] * escala))
  let e = porRenderer.get(renderer)
  if (e && !redimensionar) return e
  if (!e) {
    // Filtro LINEAL (pedido: «que no se note ese bajón»; antes NEAREST, pixelado a propósito). La profundidad
    // queda NEAREST (no se filtra) y el pegado toma la más cercana de 4 (ver FS).
    // Reportado: «en todas las capas se pone blanco» (con la cámara quieta también: el gobernador baja la
    // resolución en reposo si el equipo va cargado). El búfer era SRGB8_ALPHA8 y three, al pintar en un
    // búfer, hace que los materiales estándar escriban LINEAL (el hardware lo codifica). Pero los
    // ShaderMaterial propios (tarjetas ilustradas, discos, chorros, gotas, tubos…) escriben el color YA
    // listo para pantalla: el hardware lo codificaba otra vez → todo más claro y deslavado.
    // Ahora el búfer recibe EXACTAMENTE lo que recibiría el lienzo: three trata un «XR render target»
    // como la pantalla (salida en el colorSpace de su textura = sRGB, mismo tono) y se guarda en RGBA8
    // normal (sin codificar en hardware). El pegado lo copia tal cual.
    const rt = new THREE.WebGLRenderTarget(w, h, { depthTexture: new THREE.DepthTexture(w, h), depthBuffer: true, colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8', minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
    rt.isXRRenderTarget = true // solo cambia la salida de color y el tono (three.module.js: WebGLPrograms / WebGLRenderer)
    e = { rt, hechos: new WeakSet() }
    porRenderer.set(renderer, e)
  }
  if (e.rt.width !== w || e.rt.height !== h) e.rt.setSize(w, h)
  return e
}

/**
 * Compila DE ANTEMANO, con la cámara quieta, la variante de los shaders de `scene` para este búfer.
 * three arma otro programa por material al pintar en un búfer sRGB y no en el lienzo, y se compilaba
 * en el PRIMER movimiento: un tirón al empezar a arrastrar (medido en el arnés: 10+ s en SwiftShader).
 * Solo trabaja si hay materiales nuevos (los ya hechos se recuerdan); se llama en cada cuadro quieto.
 */
export function precompilarABaja(renderer, gl, scene, camera) {
  // También en 1: el gobernador puede bajarla a media caricia y entonces no debe compilar.
  // Compilar no depende del tamaño: si el búfer ya existe NO se redimensiona. Antes se llevaba a 0.85
  // en cada cuadro quieto y la primera caricia lo volvía a la escala de movimiento: dos realojos de
  // color y profundidad por cada arrastre (el tirón del primer cuadro, que además leía el gobernador
  // como «falta» y bajaba la escala hasta el piso).
  const vp = gl.getParameter(gl.VIEWPORT), e = bufferDe(renderer, vp, Math.min(enMovimiento.escala, 0.85), false)
  let nuevo = false
  scene.traverse((o) => { for (const m of [].concat(o.material ?? [])) if (!e.hechos.has(m)) { e.hechos.add(m); nuevo = true } })
  if (!nuevo && e.gl) return
  const fb = gl.getParameter(gl.FRAMEBUFFER_BINDING)
  renderer.resetState()
  renderer.setRenderTarget(e.rt)
  renderer.compile(scene, camera)
  renderer.setRenderTarget(null)
  e.gl ??= preparar(gl)
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
  gl.viewport(vp[0], vp[1], vp[2], vp[3])
  renderer.resetState()
}

export function dibujarABaja(renderer, gl, escala, dibujar) {
  const fb = gl.getParameter(gl.FRAMEBUFFER_BINDING), vp = gl.getParameter(gl.VIEWPORT)
  const e = bufferDe(renderer, vp, escala)

  renderer.resetState()
  renderer.setRenderTarget(e.rt)
  renderer.setClearColor(0x000000, 0)
  renderer.clear(true, true, false)
  dibujar()
  renderer.setRenderTarget(null)

  e.gl ??= preparar(gl)
  if (!e.gl) { renderer.resetState(); return }
  const p = renderer.properties
  const tc = p.get(e.rt.texture).__webglTexture, td = p.get(e.rt.depthTexture).__webglTexture
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
  gl.viewport(vp[0], vp[1], vp[2], vp[3])
  gl.bindVertexArray(null)
  gl.useProgram(e.gl.prog)
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tc)
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, td)
  gl.uniform1i(e.gl.uC, 0); gl.uniform1i(e.gl.uD, 1); gl.uniform1i(e.gl.uSuave, enMovimiento.suavizado ? 1 : 0)
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gl.disable(gl.STENCIL_TEST); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.CULL_FACE)
  gl.colorMask(true, true, true, true)
  gl.bindBuffer(gl.ARRAY_BUFFER, e.gl.buf)
  gl.enableVertexAttribArray(e.gl.loc)
  gl.vertexAttribPointer(e.gl.loc, 2, gl.FLOAT, false, 0, 0)
  // 1) Lo que tiene profundidad: tapa y lo tapan como siempre.
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true)
  gl.uniform1i(e.gl.uSinProf, 0)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  // 2) Lo que no (sombras, transparencias): encima de lo ya pintado, sin bloquear lo que venga.
  gl.depthFunc(gl.ALWAYS); gl.depthMask(false)
  gl.uniform1i(e.gl.uSinProf, 1)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  gl.depthMask(true); gl.depthFunc(gl.LEQUAL)
  gl.disableVertexAttribArray(e.gl.loc)
  gl.activeTexture(gl.TEXTURE0)
  renderer.resetState()
}

function preparar(gl) {
  const sh = (tipo, src) => { const s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : (console.warn('[dibujoABaja]', gl.getShaderInfoLog(s)), null) }
  const v = sh(gl.VERTEX_SHADER, VS), f = sh(gl.FRAGMENT_SHADER, FS)
  if (!v || !f) return null
  const prog = gl.createProgram()
  gl.attachShader(prog, v); gl.attachShader(prog, f); gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('[dibujoABaja]', gl.getProgramInfoLog(prog)); return null }
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, Float32Array.of(-1, -1, 3, -1, -1, 3), gl.STATIC_DRAW)
  return { prog, buf, loc: gl.getAttribLocation(prog, 'a'), uC: gl.getUniformLocation(prog, 'c'), uD: gl.getUniformLocation(prog, 'd'), uSinProf: gl.getUniformLocation(prog, 'sinProf'), uSuave: gl.getUniformLocation(prog, 'suave') }
}
