/*
 * ¿El navegador dibuja SIN la tarjeta de video? En Android y en Chromium la aceleración por hardware a
 * veces viene apagada (o la GPU está en la lista negra) y todo se pinta por software: las animaciones
 * se arrastran (reportado: «sin la aceleración de hardware las animaciones van ralentizadas»).
 * Se mira una vez al arrancar: un WebGL que se niega con `failIfMajorPerformanceCaveat`, o cuyo
 * dibujante es uno de software (SwiftShader, llvmpipe…). Con eso, <html class="sin-gpu">: motion deja
 * solo los fundidos (main.jsx) y index.css quita desenfoques y filtros, lo más caro sin GPU.
 * No depende del sistema: cualquier navegador que pinte por software recibe lo mismo.
 */
function detectar() {
  try {
    const gl = document.createElement('canvas').getContext('webgl', { failIfMajorPerformanceCaveat: true })
    if (!gl) return true
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    const quien = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : ''
    gl.getExtension('WEBGL_lose_context')?.loseContext() // no ocupar uno de los pocos contextos WebGL
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(quien)
  } catch {
    return false
  }
}

export const SIN_GPU = typeof document !== 'undefined' && detectar()
if (SIN_GPU) document.documentElement.classList.add('sin-gpu')
