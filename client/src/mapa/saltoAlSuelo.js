// «Saltar al suelo» (como las flechas de Street View, pero en 3D y con grados): con el ratón sobre un
// mapa inclinado aparece un circulito acostado en el suelo, en perspectiva, que marca a dónde irás;
// un clic sencillo hace saltar a la cámara hasta ahí (easeTo, sin tocar rumbo ni inclinación).
//
// Costo en reposo cero: el circulito es un elemento DOM con una matriz CSS, calculada en un rAF a
// partir de `unproject`/`project` (que no piden repintar el mapa). Solo con puntero fino.
//   · Se esconde sobre el cielo y lo lejano (bajo la bruma), fuera del lienzo (controles y paneles),
//     mientras se arrastra o la cámara vuela, y en 2D.
//   · No roba clics con significado: si `cede(punto)` dice que ahí hay algo que se abre, ni se dibuja
//     ni salta; `cedeClic(evento)` es lo que solo le quita el salto al clic (ya hace otra cosa).
//   · Doble clic sigue acercando: un clic que llega pronto tras otro se toma como doble y no salta,
//     y el salto espera lo que tarda el segundo en llegar.
// Uso: const soltar = saltoAlSuelo(map, { cede: (punto) => boolean, cedeClic: (evento) => boolean }); soltar() al desmontar.
// Fuente de la API (MapLibre GL JS 5): https://maplibre.org/maplibre-gl-js/docs/API/classes/Map/
// (unproject, project, easeTo, isMoving, eventos click y mousemove).

const PITCH_MIN = 40 // grados: menos inclinado no es «mirar el suelo», y el circulito no dice nada
const ESPERA_DOBLE_MS = 320 // MapLibre toma como doble clic dos toques a menos de 300 ms
const SALTO_MS = 700
const PX = 20 // radio del circulito en pantalla en el centro del mapa; lejos baja, cerca sube
const R_MIN_M = 1.5
const LADO = 100 // el circulito se dibuja de 100 px y la matriz lo encoge o lo estira
const NS = 'http://www.w3.org/2000/svg'

const puntero = () => typeof matchMedia !== 'undefined' && matchMedia('(hover: hover) and (pointer: fine)').matches
const grados = Math.PI / 180

export function saltoAlSuelo(map, { cede = () => false, cedeClic = () => false } = {}) {
  if (!puntero()) return () => {}
  const canvas = map.getCanvas()
  const cont = map.getContainer()

  // El circulito: anillo claro con un halo oscuro (se lee sobre foto, selva y ciudad). El trazo no
  // se deforma con la matriz (non-scaling-stroke).
  const el = document.createElement('div')
  el.setAttribute('aria-hidden', 'true')
  el.style.cssText = `position:absolute;left:0;top:0;width:${LADO}px;height:${LADO}px;margin:${-LADO / 2}px 0 0 ${-LADO / 2}px;pointer-events:none;z-index:3;opacity:0;transition:opacity 140ms;will-change:transform,opacity`
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('viewBox', '-50 -50 100 100')
  svg.setAttribute('width', LADO)
  svg.setAttribute('height', LADO)
  const trazo = (r, color, ancho, opacidad, relleno = 'none') => {
    const c = document.createElementNS(NS, 'circle')
    c.setAttribute('r', r)
    c.setAttribute('fill', relleno)
    c.setAttribute('fill-opacity', '0.22')
    c.setAttribute('stroke', color)
    c.setAttribute('stroke-width', ancho)
    c.setAttribute('stroke-opacity', opacidad)
    c.setAttribute('vector-effect', 'non-scaling-stroke')
    svg.appendChild(c)
  }
  trazo(47, 'var(--color-black)', 6, 0.45)
  trazo(47, 'var(--color-white)', 3, 1, 'var(--color-white)')
  el.appendChild(svg)
  cont.appendChild(el)

  let ultimo = null // último punto del ratón, en px del lienzo
  let visible = false
  let cuadro = 0
  let bajado = false // botón presionado: arrastre o clic en curso
  let temporizador = 0
  let ultimoClic = -Infinity

  const esconder = () => { if (visible) { visible = false; el.style.opacity = '0' } }

  // El punto del suelo bajo `p`, o null si cae sobre el cielo, muy lejos (bajo la bruma) o la
  // cámara no mira al suelo. El horizonte está a f / tan(inclinación) sobre el centro (misma cuenta
  // que la bruma de MapaVivo) y la bruma cierra a ~4 veces la distancia de la cámara al centro.
  const sueloEn = (p) => {
    const pitch = map.getPitch()
    if (pitch < PITCH_MIN) return null
    const h = canvas.clientHeight
    const tr = map.transform
    const f = h / 2 / Math.tan((tr.fovInRadians ?? 36.87 * grados) / 2)
    const pad = map.getPadding()
    const cy = (h + (pad.top || 0) - (pad.bottom || 0)) / 2
    const yh = cy - f / Math.tan(pitch * grados)
    if (p.y < yh + 24) return null
    const ll = map.unproject([p.x, p.y])
    const c = map.getCenter()
    const k = 111320
    const dx = (ll.lng - c.lng) * k * Math.cos(c.lat * grados), dy = (ll.lat - c.lat) * k
    const mpp = (40075016.686 * Math.cos(c.lat * grados)) / (512 * 2 ** map.getZoom())
    const ccd = tr.cameraToCenterDistance ?? f
    const alCentro = ccd * Math.sin(pitch * grados) * mpp
    if (Math.hypot(dx, dy) > 3 * alCentro) return null
    return { ll, mpp }
  }

  const dibujar = () => {
    cuadro = 0
    if (!ultimo || bajado || map.isMoving()) return esconder()
    try {
      if (cede(ultimo)) return esconder()
      const s = sueloEn(ultimo)
      if (!s) return esconder()
      const { ll, mpp } = s
      // Radio en metros: ~PX píxeles en el centro, así lejos sale más chico y cerca más grande.
      const r = Math.max(R_MIN_M, PX * mpp)
      const dLat = r / 111320, dLng = r / (111320 * Math.cos(ll.lat * grados))
      const c = map.project(ll), e = map.project([ll.lng + dLng, ll.lat]), n = map.project([ll.lng, ll.lat + dLat])
      const k = LADO / 2 * 0.94 // el trazo mide 47 de 50
      const a = (e.x - c.x) / k, b = (e.y - c.y) / k, cc = (n.x - c.x) / k, d = (n.y - c.y) / k
      if (![a, b, cc, d].every(Number.isFinite)) return esconder()
      el.style.transform = `translate(${c.x.toFixed(1)}px,${c.y.toFixed(1)}px) matrix(${a.toFixed(4)},${b.toFixed(4)},${cc.toFixed(4)},${d.toFixed(4)},0,0)`
      if (!visible) { visible = true; el.style.opacity = '1' }
    } catch { esconder() } // MapLibre a veces revienta consultando mientras reacomoda
  }
  const pedir = () => { if (!cuadro) cuadro = requestAnimationFrame(dibujar) }

  const alMover = (e) => {
    if (e.originalEvent?.target !== canvas) { ultimo = null; return esconder() } // controles, tarjetas, paneles
    if (!e.originalEvent.buttons) bajado = false // soltó fuera del lienzo
    ultimo = e.point
    pedir()
  }
  const alBajar = () => { bajado = true; esconder() }
  const alSubir = () => { bajado = false; pedir() }
  const alSalir = () => { ultimo = null; esconder() }
  const alAcabar = () => pedir() // tras un vuelo o arrastre, el circulito vuelve donde está el ratón
  const alEmpezar = () => esconder()

  const alClic = (e) => {
    const ahora = performance.now()
    const pronto = ahora - ultimoClic < ESPERA_DOBLE_MS
    ultimoClic = ahora
    clearTimeout(temporizador)
    if (pronto || e.originalEvent?.target !== canvas || e.originalEvent.button !== 0) return // doble clic: lo acerca MapLibre
    if (e.originalEvent.ctrlKey || e.originalEvent.shiftKey || e.originalEvent.altKey || e.originalEvent.metaKey) return
    let destino
    try { if (cede(e.point) || cedeClic(e) || !sueloEn(e.point)) return; destino = e.lngLat } catch { return }
    temporizador = setTimeout(() => {
      if (!map.getStyle()) return // el mapa ya se soltó
      esconder()
      // Rumbo e inclinación se quedan; la colisión de la cámara al ras corre en transformCameraUpdate.
      map.easeTo({ center: destino, duration: SALTO_MS, essential: false })
    }, ESPERA_DOBLE_MS)
  }

  map.on('mousemove', alMover)
  map.on('mousedown', alBajar)
  map.on('mouseup', alSubir)
  map.on('movestart', alEmpezar)
  map.on('moveend', alAcabar)
  map.on('click', alClic)
  canvas.addEventListener('mouseleave', alSalir)
  return () => {
    clearTimeout(temporizador)
    cancelAnimationFrame(cuadro)
    map.off('mousemove', alMover)
    map.off('mousedown', alBajar)
    map.off('mouseup', alSubir)
    map.off('movestart', alEmpezar)
    map.off('moveend', alAcabar)
    map.off('click', alClic)
    canvas.removeEventListener('mouseleave', alSalir)
    el.remove()
  }
}
