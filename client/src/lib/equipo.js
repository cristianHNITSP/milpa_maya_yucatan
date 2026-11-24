/**
 * Qué sabe la app de ESTE equipo, en un solo sitio y en cualquier plataforma (iOS, iPadOS, Android, Windows,
 * macOS, Linux, ChromeOS; Chrome, Edge, Brave, Opera, Samsung Internet, Firefox, Safari).
 *
 * Regla del usuario: nada de clases de aparato («antiguo», «gama alta»); todo se decide por lo que el equipo
 * INFORMA y por el estrés que se MIDE, y lo que no se sabe se trata como el peor caso. Por eso cada dato lleva
 * su FUENTE:
 *   · `informado`   lo dice el navegador (puede venir topado o falseado por un escudo antihuella);
 *   · `medido`      lo medimos aquí (la prueba de CPU al arrancar);
 *   · `deducido`    sale de otro dato (el puntaje de la GPU por su nombre);
 *   · `desconocido` el navegador no lo da (Safari: memoria y GPU; Firefox: memoria).
 * Quien decide con esto (mapa/recursos.js) toma `desconocido` como el peor caso.
 *
 * Aquí viven también las funciones puras que antes estaban en mapa/viejo/utils/capacidadDispositivo.js (la
 * prueba de CPU, los puntajes); ese archivo las reexporta. La prueba de la gráfica es UNA (antes eran dos
 * contextos WebGL al arrancar: el de lib/sinGpu.js y el de leerGpu).
 */

import FICHAS from './equiposConocidos.json'

const hayNavegador = typeof navigator !== 'undefined'
const UA = hayNavegador ? navigator.userAgent ?? '' : ''
const UAD = hayNavegador ? navigator.userAgentData ?? null : null // solo Chromium

const dato = (valor, fuente) => ({ valor: valor ?? null, fuente: valor == null ? 'desconocido' : fuente })

// ── Navegador y motor ─────────────────────────────────────────────────────────
// En iOS TODO navegador es WebKit (regla de la App Store): Chrome, Edge, Brave y Firefox de iPhone incluidos.
function leerNavegador() {
  const ver = (re) => Number((UA.match(re) ?? [])[1]) || null
  const ios = /iPhone|iPad|iPod/.test(UA) || (hayNavegador && navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1)
  let nombre = 'desconocido', version = null
  if (hayNavegador && navigator.brave) { nombre = 'Brave'; version = ver(/Chrome\/(\d+)/) }
  else if (/Edg(e|A|iOS)?\//.test(UA)) { nombre = 'Edge'; version = ver(/Edg(?:e|A|iOS)?\/(\d+)/) }
  else if (/OPR\/|Opera/.test(UA)) { nombre = 'Opera'; version = ver(/OPR\/(\d+)/) }
  else if (/SamsungBrowser\//.test(UA)) { nombre = 'Samsung Internet'; version = ver(/SamsungBrowser\/(\d+)/) }
  else if (/Firefox\/|FxiOS\//.test(UA)) { nombre = 'Firefox'; version = ver(/(?:Firefox|FxiOS)\/(\d+)/) }
  else if (/Chrome\/|CriOS\//.test(UA)) { nombre = 'Chrome'; version = ver(/(?:Chrome|CriOS)\/(\d+)/) }
  else if (/Safari\//.test(UA) && /Version\//.test(UA)) { nombre = 'Safari'; version = ver(/Version\/(\d+)/) }
  const motor = ios ? 'WebKit' : /Firefox\//.test(UA) ? 'Gecko' : /Chrome\/|Chromium\//.test(UA) ? 'Blink' : /AppleWebKit\//.test(UA) ? 'WebKit' : 'desconocido'
  return { nombre, version, motor }
}

// ── Sistema y forma ───────────────────────────────────────────────────────────
// iPadOS se hace pasar por Mac («MacIntel» con pantalla táctil). La versión de iOS sale de «OS 16_7»; en el
// iPad con modo escritorio no viene, y se toma la de Safari («Version/17»), que va a la par.
function leerSistema() {
  const ipad = /iPad/.test(UA) || (hayNavegador && navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1)
  const num = (re) => Number((UA.match(re) ?? [])[1]) || null
  if (/iPhone|iPod/.test(UA)) return { nombre: 'iOS', version: num(/OS (\d+)_\d/) }
  if (ipad) return { nombre: 'iPadOS', version: num(/OS (\d+)_\d/) ?? num(/Version\/(\d+)/) }
  if (/Android/.test(UA)) return { nombre: 'Android', version: num(/Android (\d+)/) }
  if (/CrOS/.test(UA)) return { nombre: 'ChromeOS', version: null }
  if (/Windows/.test(UA)) return { nombre: 'Windows', version: null }
  if (/Mac OS X|Macintosh/.test(UA)) return { nombre: 'macOS', version: null }
  if (/Linux/.test(UA)) return { nombre: 'Linux', version: null }
  return { nombre: 'desconocido', version: null }
}

function leerPantalla() {
  if (typeof screen === 'undefined') return { corto: null, largo: null, dpr: null }
  const w = screen.width, h = screen.height
  return { corto: Math.min(w, h) || null, largo: Math.max(w, h) || null, dpr: (typeof devicePixelRatio === 'number' && Math.round(devicePixelRatio * 100) / 100) || null }
}

/** Teléfono, tableta o computadora: por sistema y por el lado corto de la pantalla, no por la marca. Pura. */
export function formaDe(sistema, pantallaCorta, tactil, ua = UA) {
  if (sistema === 'iOS') return 'telefono'
  if (sistema === 'iPadOS') return 'tableta'
  if (sistema === 'Android') return /Mobile/.test(ua) || (pantallaCorta != null && pantallaCorta < 600) ? 'telefono' : 'tableta'
  if (tactil && pantallaCorta != null && pantallaCorta < 600) return 'telefono'
  return 'computadora'
}

// ── Procesador: prueba fija al arrancar (calibración en capacidadDispositivo.js) ──
// Trabajo FIJO, tiempo medido: 400 000 vueltas de coma flotante (el reloj de WebKit va de milisegundo en
// milisegundo: un presupuesto de tiempo mediría el reloj, no el procesador). Medido igual en los tres motores.
const VUELTAS = 400000
function msBucleFijo() {
  let x = 0.5, acc = 0
  const arr = new Float64Array(256)
  const t0 = performance.now()
  for (let i = 0; i < VUELTAS; i++) {
    x = (x * 3.9) * (1 - x)
    arr[i & 255] = Math.sqrt(x * i + 1)
    acc += arr[(i * 7) & 255] * 0.5
  }
  return acc > 0 ? performance.now() - t0 : Infinity
}
/** La MEJOR de hasta tres pasadas tras calentar el JIT (la contención solo puede empeorarla). */
function medirCpu() {
  msBucleFijo()
  let mejor = Infinity
  const t0 = performance.now()
  for (let i = 0; i < 3; i++) {
    mejor = Math.min(mejor, msBucleFijo())
    if (mejor <= 4 || performance.now() - t0 > 60) break
  }
  return mejor
}

/** Núcleos estimados por lo que tardó el bucle (WebKit topa los hilos informados en 2-4). Pura. */
export function nucleosEstimados(msNormalizado, informados, esTelefono) {
  const techo = esTelefono ? 6 : 8
  let estimados
  if (msNormalizado <= 4) estimados = 8
  else if (msNormalizado <= 8) estimados = 6
  else if (msNormalizado <= 16) estimados = 4
  else estimados = informados
  return Math.max(informados, Math.min(techo, estimados))
}

// ── Gráfica: UNA prueba ───────────────────────────────────────────────────────
// Responde a la vez «¿hay WebGL?» (mapa/webgl.js), «¿pinta por software?» (lib/sinGpu.js) y el nombre de la GPU:
// antes eran TRES pruebas, cada una con su contexto. Sin `failIfMajorPerformanceCaveat`: el render por software
// se reconoce por el nombre (Chrome con la GPU bloqueada cae a SwiftShader, Firefox a llvmpipe). SIN
// `loseContext()`: forzar la pérdida cuenta para el tope de contextos de la página (medido); el lienzo queda sin
// referencias y el recolector se lo lleva.
function sondearGrafica() {
  const r = { hay: false, software: false, nombre: null, enmascarado: false, webgl2: false, maxTextura: null, relojGpu: false }
  if (typeof document === 'undefined') return r
  try {
    const c = document.createElement('canvas')
    const pedir = { powerPreference: 'high-performance' }
    let gl = c.getContext('webgl2', pedir)
    r.webgl2 = Boolean(gl)
    gl ??= c.getContext('webgl', pedir)
    if (!gl) return r // sin WebGL: el mapa básico en 2D (MapaBasico.jsx)
    r.hay = true
    let nombre = gl.getParameter(gl.RENDERER)
    // Chromium y Safari enmascaran RENDERER («WebKit WebGL»); Firefox no, y pedirle la extensión avisa en consola.
    if (!nombre || /webkit webgl/i.test(nombre)) {
      const info = gl.getExtension('WEBGL_debug_renderer_info')
      if (info) nombre = gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
    }
    r.nombre = nombre || null
    r.enmascarado = !nombre || /^apple gpu$|webkit webgl/i.test(nombre)
    if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(nombre ?? '')) r.software = true
    r.maxTextura = gl.getParameter(gl.MAX_TEXTURE_SIZE) || null
    const extensiones = gl.getSupportedExtensions() ?? []
    r.relojGpu = extensiones.includes('EXT_disjoint_timer_query_webgl2')
    r.detalle = detalleGl(gl, extensiones, r.webgl2)
  } catch { /* sin WebGL: se queda como «no se sabe» */ }
  return r
}

/**
 * Lo que ESTE mismo contexto de prueba sabe de la gráfica, para el reporte de rendimiento (lib/telemetria.js):
 * ningún navegador da la VRAM, así que se guardan los límites que sí da (son un proxy de qué tan grande es la
 * tarjeta). Cada lectura va aislada: lo que falla queda en `null`. NO crea otro contexto (cuesta en el iPhone).
 */
function detalleGl(gl, extensiones, webgl2) {
  const p = (n) => { try { const v = gl.getParameter(n); return v?.length != null && typeof v !== 'string' ? [...v] : v } catch { return null } }
  const d = { vendor: p(gl.VENDOR), renderer: p(gl.RENDERER), version: p(gl.VERSION),
    limites: {
      maxTextura: p(gl.MAX_TEXTURE_SIZE), maxRenderbuffer: p(gl.MAX_RENDERBUFFER_SIZE), maxViewport: p(gl.MAX_VIEWPORT_DIMS),
      unidadesVertice: p(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS), unidadesTextura: p(gl.MAX_TEXTURE_IMAGE_UNITS), unidadesCombinadas: p(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS),
      atributos: p(gl.MAX_VERTEX_ATTRIBS), varyings: p(gl.MAX_VARYING_VECTORS),
      ...(webgl2 ? { muestras: p(gl.MAX_SAMPLES), textura3d: p(gl.MAX_3D_TEXTURE_SIZE), capasArreglo: p(gl.MAX_ARRAY_TEXTURE_LAYERS) } : {}),
    },
    // Las extensiones que cuentan para el peso del dibujo (reloj, flotantes, anisotrópico, texturas comprimidas).
    extensiones: extensiones.filter((n) => /timer|float|aniso|compressed|astc|s3tc|bptc|etc|pvrtc|draw_buffers|instanc|vertex_array/i.test(n)).slice(0, 40),
    totalExtensiones: extensiones.length,
  }
  try {
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic')
    if (aniso) d.limites.anisotropia = p(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)
    // Chromium y Safari enmascaran RENDERER/VENDOR; el desenmascarado es lo que sirve para comparar gamas. Firefox avisa
    // en consola al pedir la extensión (y ya da el nombre real), así que ahí no se pide.
    if (typeof navigator !== 'undefined' && !/Firefox\//.test(navigator.userAgent)) {
      const info = gl.getExtension('WEBGL_debug_renderer_info')
      if (info) { d.vendorSinMascara = p(info.UNMASKED_VENDOR_WEBGL); d.rendererSinMascara = p(info.UNMASKED_RENDERER_WEBGL) }
    }
  } catch { /* se queda con lo leído */ }
  return d
}

/**
 * Qué tan capaz es una GPU, de 0 a 1, por su nombre; `null` = no se sabe (enmascarada, como el «Apple GPU»
 * de iOS, o desconocida). Por familias y generación, no por modelo exacto. Pura.
 */
export function puntajeGpu(renderer) {
  const r = String(renderer ?? '').toLowerCase()
  if (!r) return null
  if (/swiftshader|llvmpipe|softpipe|basic render|software/.test(r)) return 0
  if (/apple m\d/.test(r)) return 1
  if (/apple/.test(r)) return null
  if (/nvidia|geforce|quadro|rtx|gtx/.test(r)) return /geforce (mx|gt )|\bmx ?\d{3}\b|\bgt \d{3}\b/.test(r) ? 0.5 : 1
  if (/intel/.test(r)) {
    if (/\barc\b/.test(r)) return 0.85
    if (/iris.*xe|xe graphics/.test(r)) return 0.55
    if (/iris/.test(r)) return 0.45
    return 0.3
  }
  if (/radeon|amd/.test(r)) {
    if (/r[79] \d{3}|hd \d{4}/.test(r)) return 0.5
    if (/\brx\b|radeon pro/.test(r)) return 0.9
    return 0.5
  }
  const adreno = r.match(/adreno[^0-9]*(\d{3})/)
  if (adreno) {
    const n = Number(adreno[1])
    if (n >= 730) return 1
    if (n >= 700) return 0.85
    if (n >= 640) return 0.65
    if (n >= 600) return 0.45
    if (n >= 500) return 0.25
    return 0.1
  }
  if (/immortalis/.test(r)) return 0.95
  if (/xclipse/.test(r)) return 0.8
  const mali = r.match(/mali-g(\d{2,3})/)
  if (mali) {
    const n = Number(mali[1])
    if (n >= 100) return 0.8
    if (n >= 76) return 0.55
    if (n >= 70) return 0.35
    if (n >= 50) return 0.25
    return 0.1
  }
  if (/mali|powervr/.test(r)) return 0.15
  return null
}
/** Procesador de 0 a 1 por el bucle: ≤2.5 ms → 1, ≥12 ms → 0. Pura. */
export const puntajeCpu = (ms) => (ms == null ? null : Math.max(0, Math.min(1, (12 - ms) / 9.5)))
/** Paralelismo de 0 a 1: 2 hilos → 0, 6 o más → 1. Pura. */
export const puntajeHilos = (hilos) => Math.max(0, Math.min(1, (hilos - 2) / 4))
/** Memoria de 0 a 1: 2 GB → 0, 8 GB (el tope que informa Chrome) → 1. Pura. */
export const puntajeMemoria = (gb) => (gb == null ? null : Math.max(0, Math.min(1, (gb - 2) / 6)))

// ── Fichas conocidas (iPhone y iPad: Safari no informa memoria, GPU ni modelo) ─────
const ORDEN_CHIP = Object.keys(FICHAS.nivelPorChip)
const chipMayor = (a, b) => (!a ? b : !b ? a : ORDEN_CHIP.indexOf(a) >= ORDEN_CHIP.indexOf(b) ? a : b)
/**
 * La ficha de un iPhone o iPad por lo que sí se ve: su pantalla (px CSS y densidad) y la versión del sistema
 * (cada versión deja fuera chips viejos: es un piso). Toma el chip MÁS VIEJO posible y nunca pasa del tope de
 * la tabla: solo eleva el punto de partida, lo medido manda (mapa/recursos.js). `null` = no se reconoce. Pura.
 */
export function fichaApple(sistema, version, pantalla, fichas = FICHAS) {
  if (sistema !== 'iOS' && sistema !== 'iPadOS') return null
  const piso = (fichas.pisoPorSistema[sistema] ?? []).find((p) => version != null && version >= p.desde)
  const grupo = sistema === 'iOS' && pantalla?.corto != null
    ? fichas.iphonePorPantalla.find((f) => f.corto === pantalla.corto && f.largo === pantalla.largo && Math.abs(f.dpr - pantalla.dpr) < 0.1)
    : null
  const chip = chipMayor(piso?.chip ?? null, grupo?.chip ?? null)
  if (!chip) return null
  return {
    chip,
    nivel: Math.min(fichas.tope, fichas.nivelPorChip[chip] ?? 0),
    familia: grupo ? `iPhone ${grupo.modelos}` : sistema === 'iPadOS' ? 'iPad' : 'iPhone',
  }
}

// ── El equipo, una vez al cargar ──────────────────────────────────────────────
const navegador = leerNavegador()
const sistema = leerSistema()
const pantalla = leerPantalla()
const tactil = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
const forma = formaDe(sistema.nombre, pantalla.corto, tactil)
// Memoria: redondeada por el navegador a {0.25 … 8}. Menos de 1 GB es un escudo antihuella mintiendo (Brave).
const memoriaCruda = hayNavegador ? navigator.deviceMemory ?? null : null
const memoriaGB = memoriaCruda != null && memoriaCruda >= 1 ? memoriaCruda : null
const hilosInformados = hayNavegador ? navigator.hardwareConcurrency ?? null : null
// La prueba de CPU (hasta ~60 ms en un teléfono lento) es PEREZOSA: se mide la primera vez que alguien la pide
// (el mapa, al cargar), no al abrir la app: lib/sinGpu.js importa este módulo antes del primer cuadro.
let cpuMedida
const msCpu = () => (cpuMedida !== undefined ? cpuMedida : (cpuMedida = typeof document === 'undefined' ? null : (() => { try { return medirCpu() } catch { return null } })()))
// Los hilos informados son un TECHO cuando son muchos y una mentira cuando son pocos (WebKit, escudos): bajo 5 se miden.
const nucleosMedidos = () => hilosInformados != null && hilosInformados <= 4 && msCpu() != null
const grafica = sondearGrafica()
const red = hayNavegador ? navigator.connection ?? null : null
// Android: Chrome «reducido» manda «K» en lugar del modelo; Samsung Internet y algunos Firefox sí lo dejan.
const modeloUA = (UA.match(/Android [\d.]+; ([^;)]+?)(?: Build|\))/) ?? [])[1]
const modelo = modeloUA && modeloUA !== 'K' ? modeloUA.trim() : null

export const EQUIPO = {
  navegador,
  sistema,
  forma,
  tactil,
  pantalla: dato(pantalla.corto != null ? pantalla : null, 'informado'),
  memoriaGB: dato(memoriaGB, 'informado'),
  /** Lo que informa el navegador (puede venir topado por WebKit o falseado por un escudo). */
  hilos: dato(hilosInformados, 'informado'),
  get nucleos() { return nucleosMedidos() ? dato(nucleosEstimados(msCpu(), hilosInformados, forma === 'telefono'), 'medido') : dato(hilosInformados, 'informado') },
  get msCpu() { return dato(msCpu(), 'medido') },
  gpu: dato(grafica.enmascarado ? null : grafica.nombre, 'informado'),
  puntajeGpu: dato(grafica.enmascarado ? null : puntajeGpu(grafica.nombre), 'deducido'),
  hayWebgl: grafica.hay,
  sinGpu: grafica.software,
  webgl2: grafica.webgl2,
  maxTextura: dato(grafica.maxTextura, 'informado'),
  /** Límites, extensiones y nombre sin máscara de la gráfica (para el reporte de rendimiento). */
  gl: grafica.detalle ?? null,
  relojGpu: grafica.relojGpu, // tiempo de GPU por cuadro (gobernador.js): no en Safari ni Firefox
  red: dato(red?.effectiveType ? { tipo: red.effectiveType, ahorro: Boolean(red.saveData) } : null, 'informado'),
  presion: typeof window !== 'undefined' && typeof window.PressureObserver === 'function', // Compute Pressure API
  modelo: dato(modelo, 'informado'),
  /** Lo que dice la tabla de equipos conocidos (lib/equiposConocidos.json), si se reconoce. */
  ficha: dato(fichaApple(sistema.nombre, sistema.version, pantalla), 'deducido'),
}

/**
 * Lo que solo se da a pedir y de forma asíncrona (Chromium): el modelo en Android aunque la cadena diga «K»,
 * y la versión real del sistema. Se llama una vez al arrancar; no bloquea nada.
 */
export async function refinarEquipo() {
  try {
    if (!UAD?.getHighEntropyValues) return EQUIPO
    const v = await UAD.getHighEntropyValues(['model', 'platformVersion'])
    if (v.model && !EQUIPO.modelo.valor) EQUIPO.modelo = dato(v.model, 'informado')
    // La versión solo en Android (en Windows, «10» o «15» no es la versión que la persona conoce).
    if (v.platformVersion && EQUIPO.sistema.nombre === 'Android' && EQUIPO.sistema.version == null) EQUIPO.sistema = { ...EQUIPO.sistema, version: Number(String(v.platformVersion).split('.')[0]) || null }
  } catch { /* contexto sin HTTPS o el navegador no lo da */ }
  return EQUIPO
}

const nombreForma = { telefono: 'teléfono', tableta: 'tableta', computadora: 'computadora' }
const fuente = (d, f = (x) => x) => (d.valor == null ? 'no se sabe' : `${f(d.valor)}${d.fuente === 'medido' ? ' (medido)' : ''}`)

/** Las filas que ve la persona en el panel de rendimiento: «qué sabe la app de este equipo». */
export function filasEquipo() {
  const e = EQUIPO
  return [
    ['Navegador', `${e.navegador.nombre}${e.navegador.version ? ` ${e.navegador.version}` : ''}, motor ${e.navegador.motor}`],
    ['Sistema', `${e.sistema.nombre}${e.sistema.version ? ` ${e.sistema.version}` : ''}, ${nombreForma[e.forma]}${e.tactil ? ', táctil' : ''}`],
    ['Modelo', fuente(e.modelo)],
    ['Ficha conocida', fuente(e.ficha, (f) => `${f.familia} (chip ${f.chip} o mejor)`)],
    ['Memoria', fuente(e.memoriaGB, (g) => `${g} GB`)],
    ['Núcleos', fuente(e.nucleos)],
    ['Procesador (prueba)', fuente(e.msCpu, (ms) => `${ms.toFixed(1)} ms`)],
    ['Gráfica', e.sinGpu ? 'sin aceleración (por software)' : fuente(e.gpu)],
    ['WebGL', `${e.webgl2 ? 'WebGL 2' : 'WebGL 1'}${e.maxTextura.valor ? `, textura hasta ${e.maxTextura.valor}` : ''}`],
    ['Tiempo de gráfica', e.relojGpu ? 'sí lo da' : 'no lo da'],
    ['Pantalla', fuente(e.pantalla, (p) => `${p.corto}×${p.largo} a ${p.dpr}×`)],
    ['Red', fuente(e.red, (r) => `${r.tipo}${r.ahorro ? ', ahorro de datos' : ''}`)],
    ['Carga del equipo', e.presion ? 'el navegador la informa' : 'no la informa'],
  ]
}

/** Una línea para los reportes de fallos (/api/diagnostico/fallos). Sin el modelo: solo lo que no identifica. */
export function resumenEquipo() {
  return filasEquipo().filter(([k]) => k !== 'Modelo').map(([k, v]) => `${k}: ${v}`).join('; ')
}
