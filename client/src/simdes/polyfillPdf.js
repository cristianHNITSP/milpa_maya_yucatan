// pdf.js 6 (también su build `legacy`) llama a Promise.withResolvers, que Safari trae desde la 17.4: el iPhone X
// (iOS 16, su tope) no lo tiene. Con esto va igual en el hilo principal y, importado antes que el worker, en él.
if (typeof Promise.withResolvers !== 'function') {
  Promise.withResolvers = function withResolvers() {
    let resolve, reject
    const promise = new Promise((a, b) => { resolve = a; reject = b })
    return { promise, resolve, reject }
  }
}

/**
 * ¿Este navegador puede con pdf.js (build legacy)? Se pregunta ANTES de importarlo; si no, el documento se descarga directo.
 * 1) iOS/iPadOS menor a 17 por el UA (el iPad se anuncia como Mac: con maxTouchPoints > 1 se mira la versión de Safari).
 * 2) Prueba de rasgos barata de lo que la build legacy no rellena: Worker, ReadableStream, Array.at, Object.hasOwn, structuredClone.
 * Criterio propio: la FAQ de pdf.js (wiki/Frequently-Asked-Questions) solo declara Safari 18+ para la build legacy.
 */
export function soportaPdfjs(ua = navigator.userAgent, toques = navigator.maxTouchPoints, g = globalThis) {
  let v = /iP(hone|ad|od)/.test(ua) ? ua.match(/OS (\d+)[_.]/)?.[1] : null
  if (!v && /Macintosh/.test(ua) && toques > 1) v = ua.match(/Version\/(\d+)/)?.[1]
  if (v && Number(v) < 17) return false
  return typeof g.Worker === 'function' && typeof g.ReadableStream === 'function' && typeof Array.prototype.at === 'function'
    && typeof Object.hasOwn === 'function' && typeof g.structuredClone === 'function'
}
