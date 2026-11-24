// DIAGNÓSTICO (solo en desarrollo): atrapa el «corte» del suelo que el usuario ve al MOVER el mapa
// inclinado (capturas 133-137: arriba de una línea inclinada todo queda de un color liso) y que no
// se logró provocar en el arnés. Mientras el mapa se mueve, 4 veces por segundo lee una rejilla de
// píxeles DEBAJO del horizonte (ahí siempre hay suelo): si buena parte sale transparente o de un solo
// color, manda al log del servidor (/api/diagnostico/fallos, sin BD) la cámara y el estado de lo que
// pinta. Quitar cuando se encuentre la causa.
import { VERSION_APP, idSesion } from '@/lib/telemetriaPura'
import { gobierno, enMovimiento } from './gobernador'
import { calidad } from './movimiento'

const CADA_MS = 250
const ENTRE_AVISOS_MS = 5000
const COLS = 9, FILAS = 6

export function detectarCorte(map) {
  let ultimo = 0, avisado = 0
  const px = new Uint8Array(4)
  const revisar = () => {
    const ahora = performance.now()
    if (ahora - ultimo < CADA_MS) return
    if (!map.isMoving() && (map.__velocidadPx ?? 0) < 0.5) return
    ultimo = ahora
    const gl = map.painter?.context?.gl
    const pitch = map.getPitch()
    if (!gl || pitch < 20) return
    const c = map.getCanvas(), hCss = c.clientHeight
    const fov = map.transform.fovInRadians ?? (36.87 * Math.PI) / 180
    const f = hCss / 2 / Math.tan(fov / 2)
    const yh = hCss / 2 - f / Math.tan((pitch * Math.PI) / 180) // el horizonte, px CSS desde arriba
    const desde = Math.max(0, yh + 60) / hCss
    if (desde > 0.9) return
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight
    const muestras = []
    let transparentes = 0
    for (let fy = 0; fy < FILAS; fy++) for (let fx = 0; fx < COLS; fx++) {
      const yCss = desde + ((1 - desde) * (fy + 0.5)) / FILAS
      gl.readPixels(Math.round(W * (fx + 0.5) / COLS), Math.round(H * (1 - yCss)), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
      if (px[3] < 250) transparentes++
      muestras.push(((px[0] << 16) | (px[1] << 8) | px[2]).toString(16).padStart(6, '0') + (px[3] < 250 ? 't' : ''))
    }
    const cuenta = new Map(); for (const m of muestras) cuenta.set(m, (cuenta.get(m) ?? 0) + 1)
    const masRepetido = Math.max(...cuenta.values())
    const n = muestras.length
    if (transparentes / n < 0.15 && masRepetido / n < 0.6) return
    if (ahora - avisado < ENTRE_AVISOS_MS) return
    avisado = ahora
    const a = map.getLayer('arboles-3d')?.implementation
    const estado = {
      camara: { z: +map.getZoom().toFixed(2), pitch: +pitch.toFixed(1), bearing: +map.getBearing().toFixed(1) }, // sin el centro: ahora el reporte se guarda en la base y la ubicación no debe quedar ahí
      lienzo: { css: [c.clientWidth, hCss], bufer: [W, H], dpr: map.getPixelRatio() },
      transparentes: +(transparentes / n).toFixed(2), unColor: +(masRepetido / n).toFixed(2),
      velocidad: +(map.__velocidadPx ?? 0).toFixed(2), calidadBaja: calidad.baja, escala: enMovimiento.escala,
      gobierno: { decision: gobierno.decision, cuadroMs: +gobierno.cuadroMs.toFixed(1) }, arbolesABaja: a?._aBaja,
      moviendo: map.isMoving(), horizonteY: Math.round(yh),
    }
    console.warn('[corte-mapa]', estado)
    fetch('/api/diagnostico/fallos', {
      method: 'POST', credentials: 'include', keepalive: true, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ donde: 'detectorCorte', mensaje: `[corte-mapa] ${JSON.stringify(estado)}`, pila: `rejilla ${COLS}x${FILAS} bajo el horizonte: ${muestras.join(' ')}`, ruta: location.pathname, version: VERSION_APP, sesion: idSesion() }),
    }).catch(() => {})
  }
  map.on('render', revisar)
  return () => map.off('render', revisar)
}
