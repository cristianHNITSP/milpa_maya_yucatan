// Sin importar MapLibre: lo usan también el modo básico (Leaflet) y su cuadrícula. motor.js lo reexporta.
/** Un color del tema (var(--chart-1), color-mix, oklch…) en rgb() que MapLibre entiende. */
let sonda = null, muestra = null
export function colorDe(css) {
  sonda ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  // Una sola muestra oculta y persistente: meter y sacar un span del body en cada llamada obligaba a recalcular el estilo de ~750 elementos (medido: ~32 llamadas al abrir el asistente, ~1.4 s con CPU x4).
  if (!muestra?.isConnected) { muestra = document.createElement('span'); muestra.hidden = true; document.body.append(muestra) }
  muestra.style.color = '' // un valor inválido debe dar el color heredado, como antes, no el de la llamada anterior
  muestra.style.color = css
  const c = getComputedStyle(muestra).color
  sonda.clearRect(0, 0, 1, 1); sonda.fillStyle = c; sonda.fillRect(0, 0, 1, 1)
  const [r, g, b] = sonda.getImageData(0, 0, 1, 1).data
  return `rgb(${r}, ${g}, ${b})`
}
