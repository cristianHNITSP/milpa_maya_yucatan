import { colorDe } from './motor'
import { apiFetch } from '@/lib/apiCliente'
import { iconoCultivoSvg } from '@/simdes/dibujosCampo'

/**
 * La marca de cada parcela en el mapa: una chincheta con la planta de devl (plant-progress)
 * dentro, que crece con la etapa de la parcela (lib/estadoParcela.js), las mismas cinco de devl:
 *
 *   0 Sembrada (falta el pozo) · 1 Brotando (falta calcular) · 2 Creciendo (hay que recalcular o
 *   guardar) · 3 Casi lista (calculada) · 4 En flor (con su documento)
 *
 * Se dibujan UNA vez como imágenes del estilo (las pinta la GPU como cualquier ícono), no como
 * marcadores del DOM: no pesan aunque haya cientos.
 */
const ESCALA = 3 // nitidez: se rasteriza a 3× y MapLibre la pinta a su tamaño
const W = 44, H = 56, CX = 22, CY = 21

// Tallo y hojas de devl, en pequeño: (t de 0 a 1 a lo largo del tallo, lado, tamaño).
const HOJAS = [[0.3, -1, 0.85], [0.5, 1, 1], [0.7, -1, 0.9], [0.86, 1, 0.75]]
const ALTO = [0.18, 0.42, 0.62, 0.82, 1] // cuánto del tallo hay en cada etapa
const BASE_Y = CY + 9, TALLO = 18
const enTallo = (t) => [CX + Math.sin(t * Math.PI * 1.6) * 1.6 * t, BASE_Y - t * TALLO]
const hoja = (s) => `M0 0 C ${s * 0.3} ${-s * 0.55} ${s * 0.9} ${-s * 0.62} ${s * 1.25} ${-s * 0.42} C ${s * 0.95} ${-s * 0.05} ${s * 0.45} ${s * 0.12} 0 0 Z`

export function svg(etapa, c, cultivo = null) {
  const alto = ALTO[etapa]
  const tallo = Array.from({ length: 13 }, (_, i) => { const [x, y] = enTallo((i / 12) * alto); return `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}` }).join(' ')
  const hojas = HOJAS.filter(([t]) => t + 0.04 <= alto).map(([t, lado, s], i) => {
    const [x, y] = enTallo(t)
    return `<g transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${lado} 1)"><path d="${hoja(s * 6)}" fill="${i % 2 ? c.hojaOscura : c.hoja}"/></g>`
  }).join('')
  const [px, py] = enTallo(alto)
  const punta = etapa === 4
    ? Array.from({ length: 6 }, (_, i) => `<ellipse cx="${px}" cy="${py - 2.6}" rx="1.9" ry="2.7" fill="${i % 2 ? c.petalo : c.petaloClaro}" transform="rotate(${i * 60} ${px} ${py})"/>`).join('') + `<circle cx="${px}" cy="${py}" r="1.7" fill="${c.flor}"/>`
    : `<ellipse cx="${px}" cy="${py - 0.8}" rx="1.2" ry="1.7" fill="${c.brote}"/>`
  // La gota de la chincheta, el disco tintado por estado y la tierra de la maceta.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W * ESCALA}" height="${H * ESCALA}" viewBox="0 0 ${W} ${H}">
  <ellipse cx="${CX}" cy="${H - 2.5}" rx="6" ry="2" fill="${c.sombra}" opacity="0.28"/>
  <path d="M${CX} ${H - 4} C ${CX} ${H - 4} 3 ${CY + 17} 3 ${CY} A19 19 0 1 1 ${W - 3} ${CY} C ${W - 3} ${CY + 17} ${CX} ${H - 4} ${CX} ${H - 4} Z" fill="${c.cuerpo}" stroke="${c.filo}" stroke-width="1"/>
  <circle cx="${CX}" cy="${CY}" r="15" fill="${etapa >= 3 ? c.discoListo : c.discoPendiente}"/>
  ${cultivo ? `<circle cx="${CX}" cy="${CY}" r="15" fill="${cultivo}" fill-opacity="0.32"/><circle cx="${CX}" cy="${CY}" r="16.2" fill="none" stroke="${cultivo}" stroke-width="2.4"/>` : ''}
  <path d="M${CX - 7} ${BASE_Y + 0.6} Q ${CX} ${BASE_Y - 2} ${CX + 7} ${BASE_Y + 0.6} L ${CX + 5.5} ${BASE_Y + 5} Q ${CX} ${BASE_Y + 6.4} ${CX - 5.5} ${BASE_Y + 5} Z" fill="${c.maceta}"/>
  <path d="${tallo}" fill="none" stroke="${c.tallo}" stroke-width="1.6" stroke-linecap="round"/>
  ${hojas}${punta}
</svg>`
}

// El grupo: la chincheta con OTRA asomándose detrás (se lee «varias»); la cuenta la pone el estilo
// encima del disco (estilo.js, `parcelas-grupo`).
function svgGrupo(c) {
  const gota = (dx, relleno, filo) => `<path transform="translate(${dx} 0)" d="M${CX} ${H - 4} C ${CX} ${H - 4} 3 ${CY + 17} 3 ${CY} A19 19 0 1 1 ${W - 3} ${CY} C ${W - 3} ${CY + 17} ${CX} ${H - 4} ${CX} ${H - 4} Z" fill="${relleno}" stroke="${filo}" stroke-width="1"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${(W + 8) * ESCALA}" height="${H * ESCALA}" viewBox="-4 0 ${W + 8} ${H}">
  <ellipse cx="${CX}" cy="${H - 2.5}" rx="7" ry="2" fill="${c.sombra}" opacity="0.28"/>
  ${gota(4, c.cuerpoAtras, c.filo)}${gota(-1, c.cuerpo, c.filo)}
  <circle cx="${CX - 1}" cy="${CY}" r="15" fill="${c.discoListo}"/>
  <circle cx="${CX - 1}" cy="${CY}" r="16.2" fill="none" stroke="${c.tallo}" stroke-width="2.4"/>
</svg>`
}

// El POZO: la misma gota, con el disco del color del agua y una gota blanca dentro (antes, un punto
// azul que se perdía entre los árboles: «un punto simple no basta»). La usan el mapa grande (imagen
// del estilo, capa `pozos`) y el asistente (marcador del DOM que se arrastra: chinchetaPozo).
export function svgPozo(c, ancho = W * ESCALA) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" height="${(ancho * H) / W}" viewBox="0 0 ${W} ${H}">
  <ellipse cx="${CX}" cy="${H - 2.5}" rx="6" ry="2" fill="${c.sombra}" opacity="0.28"/>
  <path d="M${CX} ${H - 4} C ${CX} ${H - 4} 3 ${CY + 17} 3 ${CY} A19 19 0 1 1 ${W - 3} ${CY} C ${W - 3} ${CY + 17} ${CX} ${H - 4} ${CX} ${H - 4} Z" fill="${c.cuerpo}" stroke="${c.filo}" stroke-width="1"/>
  <circle cx="${CX}" cy="${CY}" r="15" fill="${c.agua}"/>
  <path d="M${CX} ${CY - 9} C ${CX + 5} ${CY - 3} ${CX + 7} ${CY + 1} ${CX + 7} ${CY + 3.5} A7 7 0 0 1 ${CX - 7} ${CY + 3.5} C ${CX - 7} ${CY + 1} ${CX - 5} ${CY - 3} ${CX} ${CY - 9} Z" fill="#fff"/>
  <path d="M${CX - 3.6} ${CY + 3} A3.8 3.8 0 0 0 ${CX} ${CY + 7}" fill="none" stroke="${c.agua}" stroke-width="1.6" stroke-linecap="round"/>
</svg>`
}
// Las chinchetas que van SOBRE LA FOTO (pozo, cultivos del asistente, esquinas) llevan el cuerpo claro en los
// dos temas: con el color de la tarjeta, en oscuro eran gotas negras (reportado: «está todo negro»).
const CUERPO_CLARO = 'color-mix(in srgb, var(--card) 8%, white)'
const FILO_CLARO = 'color-mix(in srgb, black 16%, white)'
export const paletaPozo = () => ({ cuerpo: colorDe(CUERPO_CLARO), filo: colorDe(FILO_CLARO), sombra: 'rgb(0, 0, 0)', agua: colorDe('var(--agua)') })
/** El pozo del asistente: el elemento para un maplibregl.Marker con `anchor: 'bottom'`. */
export function chinchetaPozo() {
  const el = document.createElement('div')
  el.className = 'chincheta-pozo'
  el.innerHTML = svgPozo(paletaPozo(), 34) // más chica que la del mapa grande: no tapa el «sol» de los paneles
  el.setAttribute('aria-label', 'Tu pozo')
  return el
}

/** Una ESQUINA del trazo en el asistente: la MISMA gota que el pozo y los cultivos (cuerpo claro, filo, disco
 *  de color) con su número en blanco; el disco en oro y la 1 en el verde de la app (ahí arranca la
 *  cuadrícula). Marcador del DOM, `anchor: 'bottom'`, la punta en la esquina. Debajo de la punta, su sombra
 *  en el suelo y la onda que sale al soltarla (index.css, bloque «trazado»). 44 px de ancho para el dedo. */
export function chinchetaEsquina(n) {
  const el = document.createElement('div')
  el.className = n === 1 ? 'np-esquina np-esquina--1' : 'np-esquina'
  el.setAttribute('aria-label', n === 1 ? 'Esquina 1, donde arranca la cuadrícula: arrástrala para moverla' : `Esquina ${n}: arrástrala para moverla`)
  el.innerHTML = `<span class="np-esquina__sombra" aria-hidden="true"></span><span class="np-esquina__onda" aria-hidden="true"></span><svg class="np-esquina__gota" viewBox="0 0 ${W} ${H - 4}" aria-hidden="true">
  <path d="M${CX} ${H - 4} C ${CX} ${H - 4} 3 ${CY + 17} 3 ${CY} A19 19 0 1 1 ${W - 3} ${CY} C ${W - 3} ${CY + 17} ${CX} ${H - 4} ${CX} ${H - 4} Z" class="np-esquina__cuerpo"/>
  <circle cx="${CX}" cy="${CY}" r="15" class="np-esquina__disco"/>
  <text x="${CX}" y="${CY + 0.5}" class="np-esquina__num" text-anchor="middle" dominant-baseline="central">${n}</text>
</svg>`
  return el
}

/** Vuelve a correr la animación de una clase (CSS) aunque ya la tenga: `asienta` al soltar una esquina o
 *  el asa (se asienta y sale una onda en el suelo), `brota` para la que se metió en una orilla. */
export function reanimar(el, clase) {
  el.classList.remove(clase)
  void el.offsetWidth // reinicia aunque se repita enseguida
  el.classList.add(clase)
}
export const asentar = (el) => reanimar(el, 'asienta')

/** Un marcador arrastrable (esquina, asa) que suelta en cuanto llega un SEGUNDO dedo: MapLibre toma como
 *  punto del arrastre el centro de todos los dedos, así que la chincheta saltaba a medio camino entre
 *  los dos y además el mapa giraba debajo. Ahora se queda donde iba y los dos dedos son del mapa
 *  (como en el asistente viejo: «un segundo puntero cancela el gesto»). `_onMove`/`_onUp` son internos
 *  de MapLibre 5; se leen al empezar cada arrastre, por eso basta con envolverlos una vez. */
export function soltarConDosDedos(mk) {
  const mover = mk._onMove
  if (!mover || !mk._onUp) return mk
  mk._onMove = (e) => {
    if ((e.originalEvent?.touches?.length ?? 1) > 1) { mk._onUp(); return }
    mover(e)
  }
  return mk
}

/** La pastilla de la medida de cada orilla (imagen estirable del estilo: `icon-text-fit`). La pinta la
 *  GPU con el texto encima, sin halo negro. Clara con filo de oro, igual en los dos temas: va sobre la foto. */
export function pastillaMedida() {
  const r = Math.min(3, Math.max(1, Math.round(globalThis.devicePixelRatio || 1)))
  const w = 30, h = 22, c = document.createElement('canvas')
  c.width = w * r; c.height = h * r
  const g = c.getContext('2d')
  g.scale(r, r)
  g.beginPath(); g.roundRect(1, 1, w - 2, h - 2, (h - 2) / 2)
  g.fillStyle = colorDe('color-mix(in srgb, var(--oro) 12%, white)'); g.fill()
  g.lineWidth = 1.25; g.strokeStyle = colorDe('color-mix(in srgb, var(--oro) 85%, black)'); g.stroke()
  return {
    imagen: g.getImageData(0, 0, c.width, c.height),
    opciones: { pixelRatio: r, stretchX: [[11 * r, (w - 11) * r]], stretchY: [[10 * r, (h - 10) * r]], content: [7 * r, 3 * r, (w - 7) * r, (h - 3) * r] },
  }
}

// Los colores de cada cultivo (los del catálogo, los mismos del pintor de mecates).
let coloresCultivo = null
let pidiendoColores = null
let nombresCultivo = new Map()
const traerColores = () => (pidiendoColores ??= apiFetch('/api/parcelas/cultivos')
  .then((r) => { coloresCultivo = new Map((r?.cultivos ?? []).map((x) => [String(x.id), x.color])); nombresCultivo = new Map((r?.cultivos ?? []).map((x) => [String(x.id), x.nombre])) })
  .catch(() => { coloresCultivo = new Map(); pidiendoColores = null }))

let paleta = null
const cargarImagen = (map, id, texto, ancho) => new Promise((listo) => {
  const img = new Image(ancho * ESCALA, H * ESCALA)
  img.onload = () => {
    if (map.style) {
      // El hueco de 1×1 (o la de otro tema) se REEMPLAZA si cambia de tamaño: updateImage no lo permite.
      const antes = map.hasImage(id) ? map.getImage(id) : null
      if (antes && antes.data.width === img.width && antes.data.height === img.height) map.updateImage(id, img)
      else { if (antes) map.removeImage(id); map.addImage(id, img, { pixelRatio: ESCALA }) }
    }
    listo()
  }
  img.onerror = () => listo()
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(texto)}`
})

/** `marca-<etapa>-<cultivo>` que MapLibre pidió y aún no existe: se dibuja con el color del cultivo. */
export function marcaFaltante(map, id) {
  const k = /^cultivo-(\w+)$/.exec(id)
  if (k) {
    if (!map.hasImage(id)) map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) })
    if (!paleta) return true
    traerColores().then(() => cargarImagen(map, id, svgCultivo(nombresCultivo.get(k[1]) ?? '', coloresCultivo?.get(k[1]) ?? null, paleta, W * ESCALA, `m${k[1]}`), W))
    return true
  }
  const m = /^marca-(\d)-(\w+)$/.exec(id)
  if (!m) return false
  if (!map.hasImage(id)) map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) }) // hueco mientras se dibuja
  if (!paleta) return true // aún no carga el mapa: cargarMarcas la redibuja (recorre las que ya existen)
  traerColores().then(() => cargarImagen(map, id, svg(Number(m[1]), paleta, coloresCultivo?.get(m[2]) ?? null), W))
  return true
}

/** Pone en el estilo `marca-0` … `marca-4` (al cargar el mapa y al cambiar de tema). Cuerpo y discos CLAROS
 *  en los dos temas (van sobre la foto): con el color de la tarjeta, en oscuro salían gotas negras
 *  (reportado: «las chinchetas no deben ponerse oscuras»). */
export const paletaMarcas = () => ({
    cuerpo: colorDe(CUERPO_CLARO),
    filo: colorDe(FILO_CLARO),
    sombra: 'rgb(0, 0, 0)',
    discoListo: colorDe('color-mix(in srgb, var(--success) 18%, white)'),
    discoPendiente: colorDe('color-mix(in srgb, var(--warning) 20%, white)'),
    maceta: colorDe('color-mix(in srgb, var(--tierra) 85%, black)'),
    tallo: colorDe('color-mix(in srgb, var(--success) 80%, black)'),
    hoja: colorDe('var(--success)'),
    hojaOscura: colorDe('color-mix(in srgb, var(--success) 78%, black)'),
    brote: colorDe('color-mix(in srgb, var(--success) 70%, white)'),
    petalo: colorDe('color-mix(in srgb, var(--oro) 55%, #f472b6)'),
    petaloClaro: colorDe('color-mix(in srgb, var(--oro) 35%, #fbcfe8)'),
    flor: colorDe('var(--oro)'),
    cuerpoAtras: colorDe('color-mix(in srgb, black 12%, white)'),
})

/** La chincheta de un CULTIVO: la gota de las parcelas con el dibujo de su cultivo en el disco (maíz,
 *  calabaza, frijol o una planta) y el aro de su color. Mapa grande (imagen `cultivo-<id>`) y asistente. */
export function svgCultivo(nombre, color, c, ancho = W * ESCALA, p = 'k') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" height="${(ancho * H) / W}" viewBox="0 0 ${W} ${H}">
  <ellipse cx="${CX}" cy="${H - 2.5}" rx="6" ry="2" fill="${c.sombra}" opacity="0.28"/>
  <path d="M${CX} ${H - 4} C ${CX} ${H - 4} 3 ${CY + 17} 3 ${CY} A19 19 0 1 1 ${W - 3} ${CY} C ${W - 3} ${CY + 17} ${CX} ${H - 4} ${CX} ${H - 4} Z" fill="${c.cuerpo}" stroke="${c.filo}" stroke-width="1"/>
  <circle cx="${CX}" cy="${CY}" r="15.4" fill="${color ?? c.discoListo}" fill-opacity="0.2"/>
  <circle cx="${CX}" cy="${CY}" r="15.4" fill="none" stroke="${color ?? c.tallo}" stroke-width="2.4"/>
  <g transform="translate(${CX - 12.5} ${CY - 13}) scale(${25 / 32})">${iconoCultivoSvg(nombre, p)}</g>
</svg>`
}

/** La chincheta de un cultivo en el asistente (marcador del DOM, `anchor: 'bottom'`): la planta en flor
 *  con el anillo de su color y el nombre encima, como en el mapa grande (capa `riego-cultivos`). */
export function chinchetaCultivo(color, nombre) {
  const el = document.createElement('div')
  el.className = 'chincheta-cultivo'
  el.innerHTML = `<span class="chincheta-cultivo__nombre"></span>${svgCultivo(nombre, color, paletaMarcas(), 34, `k${Math.random().toString(36).slice(2, 8)}`)}`
  el.firstChild.textContent = nombre
  el.setAttribute('aria-label', nombre)
  return el
}

export function cargarMarcas(map) {
  const c = paletaMarcas()
  paleta = c
  traerColores()
  // Al cambiar de tema, las de cada cultivo que ya estaban también se redibujan.
  // Las chinchetas de cultivo ya pedidas, también con el tema nuevo.
  // `listImages` lee `map.style`, que ya no existe si el mapa se retiró mientras llegaban los colores
  // (en desarrollo StrictMode crea un mapa y lo destruye; también al salir rápido del asistente):
  // tronaba «Cannot read properties of undefined (reading 'listImages')». Retirado, no hay qué repintar.
  const imagenes = () => (map.style ? map.listImages() : [])
  traerColores().then(() => imagenes().filter((id) => /^cultivo-\w+$/.test(id)).forEach((id) => { const k = id.slice(8); cargarImagen(map, id, svgCultivo(nombresCultivo.get(k) ?? '', coloresCultivo?.get(k) ?? null, c, W * ESCALA, `m${k}`), W) }))
  const conCultivo = imagenes().filter((id) => /^marca-\d-\w+$/.test(id))
  traerColores().then(() => conCultivo.forEach((id) => { const [, e, k] = /^marca-(\d)-(\w+)$/.exec(id); cargarImagen(map, id, svg(Number(e), c, coloresCultivo?.get(k) ?? null), W) }))
  cargarImagen(map, 'marca-grupo', svgGrupo(c), W + 8)
  cargarImagen(map, 'marca-pozo', svgPozo(paletaPozo()), W)
  return Promise.all([0, 1, 2, 3, 4].map((etapa) => new Promise((listo) => {
    const img = new Image(W * ESCALA, H * ESCALA)
    // Otra vez (otro tema): la misma imagen se reemplaza con sus colores nuevos.
    img.onload = () => { if (map.style) { if (map.hasImage(`marca-${etapa}`)) map.updateImage(`marca-${etapa}`, img); else map.addImage(`marca-${etapa}`, img, { pixelRatio: ESCALA }) } listo() }
    img.onerror = () => listo() // sin la imagen queda el punto de siempre
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg(etapa, c))}`
  })))
}
