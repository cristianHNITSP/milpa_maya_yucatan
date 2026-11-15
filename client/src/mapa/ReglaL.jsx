import { useEffect, useRef } from 'react'
import { distanciaM } from './mecates'

/**
 * La regla del asistente viejo (frontend/src/components/CuadriculaPozo.jsx, «Marca tu pozo»):
 * un MARGEN GRADUADO en forma de L —borde de arriba y de la izquierda— como en un plano
 * topográfico, no una rejilla encima del dibujo. Marcas cada paso «redondo» (½, 1, 2, 5, 10, 20 m
 * … 5 km) que cae cerca de 80 px, partido en cuatro marcas menudas, con su cifra y un «0» en la
 * esquina donde nacen las dos reglas.
 *
 * Es un <canvas> de pantalla (DOM encima del WebGL): nada del mapa la tapa, ni árboles ni relieve.
 * Con la cámara inclinada se funde (en perspectiva las marcas mentirían) y la pastilla dice cómo
 * volver a verla. Cuesta una veintena de segmentos por cuadro, redibujada solo al mover el mapa.
 *
 * `mapa`: función que devuelve el MapLibre. `arriba`/`abajo`/`derecha`: px que ocupa lo que flota.
 */
const PASOS = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 250, 500, 1000, 2000, 5000]
const GRUESO = 22, SUBDIVISIONES = 4, MAX_MARCAS = 40
const texto = (m, aprox) => `${aprox ? '≈' : ''}${m < 1000 ? `${m < 10 ? m : Math.round(m)} m` : `${(m / 1000).toFixed(m % 1000 ? 1 : 0)} km`}`

export function ReglaL({ mapa, arriba = 64, abajo = 24, derecha = 64, izquierda = 12 }) {
  const lienzo = useRef(null)
  const medidas = useRef({ arriba, abajo, derecha, izquierda })
  const redibujar = useRef(() => {})
  medidas.current = { arriba, abajo, derecha, izquierda }
  useEffect(() => {
    let m = null, cuadro = 0, intento = 0, oculta = false
    const alfa = { v: 1, t: 0 }
    const token = (nombre) => getComputedStyle(document.documentElement).getPropertyValue(nombre).trim()
    const dibujar = () => {
      cuadro = 0
      const c = lienzo.current
      if (!c || !m) return
      const cont = m.getContainer(), dpr = window.devicePixelRatio || 1
      const W = cont.clientWidth || 1, H = cont.clientHeight || 1
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr) }
      const ctx = c.getContext('2d')
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, W, H)
      // Metros por píxel EN EL CENTRO (dos puntos a ±100 px): con la cámara cenital vale para todo.
      const a = m.unproject([W / 2 - 100, H / 2]), b = m.unproject([W / 2 + 100, H / 2])
      const mpp = distanciaM([a.lng, a.lat], [b.lng, b.lat]) / 200
      if (!(mpp > 0)) return
      const objetivoM = mpp * 80
      const pasoM = PASOS.reduce((mejor, p) => (Math.abs(p - objetivoM) < Math.abs(mejor - objetivoM) ? p : mejor), PASOS[0])
      const pasoPx = pasoM / mpp
      // Inclinada se funde (con histéresis: sin ella parpadeaba en el umbral).
      const pitch = m.getPitch()
      if (!oculta && pitch > 5) oculta = true; else if (oculta && pitch <= 2) oculta = false
      const meta = 1, ahora = performance.now() // siempre a la vista (pedido); inclinada, aproximada
      const dA = alfa.t ? Math.min(1, (ahora - alfa.t) / 220) : 1 / 14
      alfa.t = ahora
      alfa.v = meta > alfa.v ? Math.min(1, alfa.v + dA) : Math.max(0, alfa.v - dA)
      if (alfa.v !== meta) cuadro = requestAnimationFrame(dibujar); else alfa.t = 0
      const A = alfa.v
      const { arriba: y0, abajo, derecha, izquierda: x0 } = medidas.current
      const ancho = W - derecha - x0, alto = H - abajo - y0
      if (A <= 0 || ancho < GRUESO * 4 || alto < GRUESO * 4) return
      const papel = token('--card') || '#fff', tinta = token('--foreground') || '#111', suave = token('--muted-foreground') || '#777', filo = token('--border') || '#ddd'
      const r = 12
      ctx.save(); ctx.globalAlpha = A; ctx.translate(x0, y0)
      // La L entera en un solo camino, con esquinas redondas (la superficie de las tarjetas).
      const forma = new Path2D()
      forma.moveTo(r, 0); forma.lineTo(ancho - r, 0); forma.arcTo(ancho, 0, ancho, r, r)
      forma.lineTo(ancho, GRUESO - r); forma.arcTo(ancho, GRUESO, ancho - r, GRUESO, r)
      forma.lineTo(GRUESO + r, GRUESO); forma.arcTo(GRUESO, GRUESO, GRUESO, GRUESO + r, r)
      forma.lineTo(GRUESO, alto - r); forma.arcTo(GRUESO, alto, GRUESO - r, alto, r)
      forma.lineTo(r, alto); forma.arcTo(0, alto, 0, alto - r, r)
      forma.lineTo(0, r); forma.arcTo(0, 0, r, 0, r); forma.closePath()
      ctx.shadowColor = 'rgba(0,0,0,0.16)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 4
      ctx.fillStyle = papel; ctx.fill(forma)
      ctx.shadowColor = 'transparent'; ctx.strokeStyle = filo; ctx.lineWidth = 1; ctx.stroke(forma)
      ctx.font = '600 10px system-ui, sans-serif'; ctx.textBaseline = 'top'
      ctx.fillStyle = tinta; ctx.textAlign = 'center'; ctx.fillText('0', GRUESO / 2, 6); ctx.textAlign = 'left'
      const marcas = (largo, una) => {
        for (let i = 1; i <= MAX_MARCAS; i++) {
          const d = GRUESO + pasoPx * i
          for (let k = 1; k < SUBDIVISIONES; k++) { const dm = GRUESO + pasoPx * (i - 1) + (pasoPx * k) / SUBDIVISIONES; if (dm < largo - r) una(dm, i, false) }
          if (d > largo - r) break
          una(d, i, true)
        }
      }
      marcas(ancho, (x, i, mayor) => {
        ctx.strokeStyle = mayor ? tinta : suave; ctx.globalAlpha = A * (mayor ? 1 : 0.6)
        ctx.beginPath(); ctx.moveTo(x, GRUESO); ctx.lineTo(x, GRUESO - (mayor ? 9 : 4)); ctx.stroke(); ctx.globalAlpha = A
        const cifra = texto(pasoM * i, oculta)
        if (mayor && x + 3 + ctx.measureText(cifra).width <= ancho - r - 2) { ctx.fillStyle = tinta; ctx.fillText(cifra, x + 3, 5) }
      })
      marcas(alto, (y, i, mayor) => {
        ctx.strokeStyle = mayor ? tinta : suave; ctx.globalAlpha = A * (mayor ? 1 : 0.6)
        ctx.beginPath(); ctx.moveTo(GRUESO, y); ctx.lineTo(GRUESO - (mayor ? 6 : 3), y); ctx.stroke(); ctx.globalAlpha = A
        if (mayor && y + 3 + 40 <= alto - r) {
          // Cifra vertical, leída de abajo hacia arriba (como en la regla de papel).
          ctx.save(); ctx.translate(3, y + 3); ctx.rotate(Math.PI / 2); ctx.fillStyle = tinta; ctx.fillText(texto(pasoM * i, oculta), 0, -10); ctx.restore()
        }
      })
      ctx.restore()
    }
    const pedir = () => { if (!cuadro) cuadro = requestAnimationFrame(dibujar) }
    redibujar.current = pedir
    const enganchar = () => {
      m = mapa()
      if (!m) { intento = setTimeout(enganchar, 300); return }
      m.on('move', pedir); m.on('resize', pedir); pedir()
    }
    enganchar()
    const tema = new MutationObserver(pedir) // otro tema: otros colores
    tema.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] })
    return () => { clearTimeout(intento); cancelAnimationFrame(cuadro); tema.disconnect(); m?.off('move', pedir); m?.off('resize', pedir) }
  }, [mapa])
  // Lo que flota cambió de tamaño (la hoja del teléfono subió o bajó): la L se ajusta ya.
  useEffect(() => { redibujar.current() }, [arriba, abajo, derecha, izquierda])
  return <canvas ref={lienzo} aria-hidden="true" className="pointer-events-none absolute inset-0 z-[5] size-full" />
}
