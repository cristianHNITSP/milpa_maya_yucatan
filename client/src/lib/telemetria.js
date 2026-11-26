/**
 * Telemetría de rendimiento: cada aparato manda al servidor cómo le va (para comparar gamas con datos, no con
 * capturas). Opción de Preferencias («Enviar datos de rendimiento de este equipo»), encendida de fábrica.
 *
 *  · QUÉ se manda: el aparato una vez por sesión (modelo, RAM, núcleos, GPU, límites que sirven de proxy de la VRAM,
 *    pantalla, red…) y una muestra cada ~10 s (cuadros, esfuerzo, resolución, árboles, memoria, hilo principal…).
 *    NUNCA la cuenta, el correo, el centro del mapa, coordenadas ni nombres de parcelas; la ruta va sin ids.
 *  · CUÁNDO: solo con la preferencia encendida y la pestaña visible. Cada 10 s un temporizador (nada por cuadro:
 *    el mapa lo mide con los 'render' que ya se disparan, mapa/telemetriaMapa.js) y en reposo no despierta nada.
 *  · SIN FALLAS SILENCIOSAS: cada lectura va aislada (telemetriaPura.leer); lo que falta viaja como
 *    `{fuente:'desconocido', motivo}`. El envío falla a una cola con tope y reintentos; `salud` de cada muestra dice
 *    qué se perdió. Nada de esto lanza hacia la app: todo pasa por `seguro()`.
 *
 * Este archivo es liviano a propósito (lo carga main.jsx): lo del mapa lo conecta mapa/telemetriaMapa.js.
 */
import { EQUIPO } from './equipo'
import { obtenerPreferencias, suscribirPreferencias } from './preferencias'
import { VERSION_APP, armar, crearCola, dato, desconocido, guardarSesion, mediana, redondear, rutaSinIds, sesion, textoEstado } from './telemetriaPura'

const URL_ENVIO = '/api/diagnostico/rendimiento'
const CADA_MS = 10000          // una muestra
const ENVIAR_CADA_MS = 45000   // un lote
const REPOSO_CADA_MS = 60000   // en reposo (0 cuadros, sin tareas largas) se anota a lo más una muestra por minuto

let activa = false, iniciado = false
let temporizador = null, ultimoEnvio = 0, ultimaMuestra = 0, ultimoRegistro = 0, visibleDesde = 0
let fuente = null                // el mapa (mapa/telemetriaMapa.js), si hay uno
const internos = []              // errores de la propia telemetría (cortos), para `salud`
const acum = { largas: [], loaf: [] }
let observadores = []
let presion = null, presionEstado = null, bateria = null
let equipoPromesa = null, hzMedido = null

const seguro = (fn) => { try { const r = fn(); return r?.catch ? r.catch(anotarInterno) : r } catch (e) { anotarInterno(e) } }
function anotarInterno(e) { if (internos.length < 5) internos.push(String(e?.message ?? e).slice(0, 80)) }

const preferenciaEncendida = () => obtenerPreferencias().diagnosticoRendimiento !== false
const visible = () => typeof document !== 'undefined' && document.visibilityState === 'visible'

// ── Envío ────────────────────────────────────────────────────────────────────
function cuerpoDe(lote, conEquipo = true) {
  const s = sesion()
  return JSON.stringify({
    sesion: s.id, version: VERSION_APP, plataforma: EQUIPO.sistema.nombre, navegador: EQUIPO.navegador.nombre, modelo: nombreModelo(),
    ...(conEquipo && equipoListo ? { equipo: equipoListo } : {}), muestras: lote,
  })
}
async function enviar(lote) {
  try {
    const r = await fetch(URL_ENVIO, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: cuerpoDe(lote) })
    return r.status
  } catch { return 0 }
}
const cola = crearCola({ enviar })

/** El mejor nombre para filtrar: el modelo (Android: UA-CH), la ficha de iPhone/iPad, o la GPU, o la forma. */
function nombreModelo() {
  const e = EQUIPO
  return (e.modelo.valor ?? e.ficha.valor?.familia ?? (e.gpu.valor && String(e.gpu.valor).slice(0, 60)) ?? e.forma ?? '').toString().slice(0, 80) || null
}

function salirYa(lote) {
  if (typeof navigator === 'undefined' || !navigator.sendBeacon) return false
  return navigator.sendBeacon(URL_ENVIO, new Blob([cuerpoDe(lote)], { type: 'application/json' }))
}

// ── El aparato, una vez por sesión ───────────────────────────────────────────
let equipoListo = null
const conTope = (promesa, ms) => Promise.race([Promise.resolve(promesa), new Promise((_, no) => setTimeout(() => no(new Error(`sin respuesta en ${ms} ms`)), ms))])
const aislar = (promesa, ms) => conTope(promesa, ms).then((v) => ({ v }), (e) => ({ error: String(e?.message ?? e).slice(0, 100) }))

/** Refresco real de la pantalla: 40 cuadros de rAF (~0.7 s, una vez) y el mejor cuarto de los intervalos. */
function medirRefresco() {
  return new Promise((ok) => {
    if (!visible()) return ok({ error: 'la pestaña estaba oculta' })
    const dts = []; let previo = 0, n = 0
    const paso = (t) => {
      if (previo) dts.push(t - previo)
      previo = t
      if (++n < 30) return requestAnimationFrame(paso)
      const mejores = dts.sort((a, b) => a - b).slice(0, Math.ceil(dts.length / 4))
      const hz = 1000 / mediana(mejores)
      const comunes = [30, 60, 75, 90, 120, 144, 165, 240]
      ok({ v: comunes.find((c) => Math.abs(c - hz) / c < 0.06) ?? Math.round(hz) })
    }
    requestAnimationFrame(paso)
  })
}

async function leerWebGpu() {
  if (!navigator.gpu) return { error: 'navigator.gpu no existe en este navegador' }
  const a = await navigator.gpu.requestAdapter()
  if (!a) return { error: 'requestAdapter no devolvió un adaptador' }
  const info = a.info ?? (await a.requestAdapterInfo?.()) ?? {}
  const l = a.limits ?? {}
  return { v: {
    vendor: info.vendor, architecture: info.architecture, device: info.device, description: info.description, fallback: Boolean(a.isFallbackAdapter),
    features: [...(a.features ?? [])].slice(0, 40),
    limites: { maxBufferSize: l.maxBufferSize, maxStorageBufferBindingSize: l.maxStorageBufferBindingSize, maxTextureDimension2D: l.maxTextureDimension2D,
      maxTextureArrayLayers: l.maxTextureArrayLayers, maxComputeWorkgroupStorageSize: l.maxComputeWorkgroupStorageSize },
  } }
}

const deEquipo = (d, motivo = 'el navegador no lo informa') => (d?.valor == null ? desconocido(motivo) : { valor: d.valor, fuente: d.fuente })
const media = (q) => { try { return typeof matchMedia === 'function' ? matchMedia(q).matches : undefined } catch { return undefined } }

async function construirEquipo() {
  const e = EQUIPO
  const [alto, wg, cuota, hz] = await Promise.all([
    aislar(navigator.userAgentData?.getHighEntropyValues?.(['model', 'platformVersion', 'architecture', 'bitness', 'fullVersionList', 'formFactors', 'wow64']) ?? Promise.reject(new Error('sin userAgentData (solo Chromium)')), 2500),
    aislar(leerWebGpu(), 4000).then((r) => r.v ?? r),
    aislar(navigator.storage?.estimate?.() ?? Promise.reject(new Error('sin navigator.storage.estimate')), 2000),
    aislar(medirRefresco(), 6000).then((r) => r.v ?? r),
  ])
  hzMedido = hz.v ?? null
  const a = alto.v ?? {}, motivoAlto = alto.error ?? 'el navegador no lo da (solo Chromium)'
  const dAlto = (v) => dato(v === '' ? null : v, 'informado', alto.error ? motivoAlto : 'el navegador lo deja vacío en este sistema')
  const gl = e.gl ?? {}, lim = gl.limites ?? {}
  const dGl = (v, motivo = e.hayWebgl ? 'el navegador no lo informa' : 'sin WebGL') => dato(v, 'informado', motivo)
  const w = wg.v, motivoWg = wg.error
  const dWg = (v) => dato(v, 'informado', motivoWg ?? 'el adaptador no lo informa')
  const salud = { desconocidos: {} }
  const prefs = obtenerPreferencias()
  const equipo = armar({
    sistema: { nombre: () => dato(e.sistema.nombre, 'informado'), version: () => deEquipo({ valor: e.sistema.version, fuente: 'informado' }),
      versionReal: () => dAlto(a.platformVersion), forma: () => dato(e.forma, 'deducido'), tactil: () => dato(e.tactil, 'informado'), idioma: () => dato(navigator.language, 'informado') },
    navegador: { nombre: () => dato(e.navegador.nombre, 'informado'), version: () => deEquipo({ valor: e.navegador.version, fuente: 'informado' }), motor: () => dato(e.navegador.motor, 'deducido'),
      versionCompleta: () => dAlto(a.fullVersionList && a.fullVersionList.map((b) => `${b.brand} ${b.version}`).join('; ').slice(0, 190)) },
    aparato: { modelo: () => deEquipo(e.modelo, 'Android: UA-CH da el modelo; iOS y escritorio no lo informan'),
      ficha: () => deEquipo(e.ficha, 'solo se deduce en iPhone y iPad, por pantalla y versión'),
      arquitectura: () => dAlto(a.architecture), bitness: () => dAlto(a.bitness), wow64: () => dAlto(a.wow64), movil: () => dAlto(a.mobile),
      formFactors: () => dAlto(a.formFactors?.join(', ')) },
    ram: { deviceMemoryGB: () => deEquipo(e.memoriaGB, 'navigator.deviceMemory no existe (Safari y Firefox)'),
      nota: () => 'Chromium la redondea y la topa en 8 GB; menos de 1 GB se descarta como falsa',
      heapLimitMB: () => dato(performance.memory?.jsHeapSizeLimit && Math.round(performance.memory.jsHeapSizeLimit / 1048576), 'informado', 'performance.memory solo existe en Chromium') },
    cpu: { nucleosLogicos: () => deEquipo(e.hilos), nucleosEstimados: () => deEquipo(e.nucleos), pruebaMs: () => deEquipo(e.msCpu, 'la prueba de CPU no corrió'),
      arquitectura: () => dAlto(a.architecture), nota: () => 'el navegador no informa el modelo del procesador' },
    gpu: { vendor: () => dGl(gl.vendor), renderer: () => dGl(gl.renderer), vendorSinMascara: () => dGl(gl.vendorSinMascara ?? (gl.renderer && !/webkit webgl/i.test(gl.renderer) ? gl.vendor : null)),
      rendererSinMascara: () => dGl(gl.rendererSinMascara ?? (gl.renderer && !/^apple gpu$|webkit webgl/i.test(gl.renderer) ? gl.renderer : null), e.hayWebgl ? 'enmascarado por el navegador (Safari muestra «Apple GPU»)' : 'sin WebGL'),
      enmascarada: () => (e.hayWebgl ? dato(e.gpu.valor == null, 'deducido') : desconocido('sin WebGL')), software: () => (e.hayWebgl ? dato(Boolean(e.sinGpu), 'deducido') : desconocido('sin WebGL')), webgl2: () => dato(Boolean(e.webgl2), 'informado'),
      puntaje: () => deEquipo(e.puntajeGpu, e.hayWebgl ? 'GPU enmascarada o desconocida' : 'sin WebGL'), version: () => dGl(gl.version) },
    webgpu: motivoWg || !w ? () => desconocido(motivoWg ?? 'sin WebGPU') : { vendor: () => dWg(w.vendor || null), architecture: () => dWg(w.architecture || null), device: () => dWg(w.device || null),
      description: () => dWg(w.description || null), fallback: () => dato(w.fallback, 'informado'), features: () => w.features, limites: () => w.limites },
    vram: { nota: () => 'ningún navegador informa la VRAM: estos límites son indicadores (proxy) del tamaño de la tarjeta',
      maxTextura: () => dGl(lim.maxTextura), maxRenderbuffer: () => dGl(lim.maxRenderbuffer), maxViewport: () => dGl(lim.maxViewport), unidadesVertice: () => dGl(lim.unidadesVertice),
      unidadesTextura: () => dGl(lim.unidadesTextura), unidadesCombinadas: () => dGl(lim.unidadesCombinadas), muestras: () => dGl(lim.muestras, 'solo en WebGL 2'),
      anisotropia: () => dGl(lim.anisotropia, 'sin la extensión'), textura3d: () => dGl(lim.textura3d, 'solo en WebGL 2'),
      extensiones: () => gl.extensiones, totalExtensiones: () => gl.totalExtensiones, relojGpu: () => dato(Boolean(e.relojGpu), 'informado'),
      webgpuMaxBuffer: () => dWg(w?.limites?.maxBufferSize), webgpuMaxTextura2D: () => dWg(w?.limites?.maxTextureDimension2D) },
    // Firefox con su protección contra huellas digitales falsea estas medidas: lo «disponible» igual a la pantalla entera
    // y, en el modo estricto (resistFingerprinting), la pantalla igual a la ventana. `alteradas` dice cuáles no tomar por reales.
    pantalla: { fisica: () => [screen.width, screen.height], disponible: () => [screen.availWidth, screen.availHeight],
      alteradas: () => (e.navegador.motor !== 'Gecko' ? dato([], 'deducido') : dato([
        ...(screen.width === innerWidth && screen.height === innerHeight ? ['fisica'] : []),
        ...(screen.availWidth === screen.width && screen.availHeight === screen.height ? ['disponible'] : []),
      ], 'deducido')),
      notaAlteradas: () => 'probable en Firefox con protección contra huellas: medidas iguales a la ventana o sin barra de tareas',
      dpr: () => dato(devicePixelRatio, 'informado'),
      colorDepth: () => dato(screen.colorDepth, 'informado'), gamaColor: () => dato(media('(color-gamut: rec2020)') ? 'rec2020' : media('(color-gamut: p3)') ? 'p3' : 'srgb', 'informado'),
      hdr: () => dato(media('(dynamic-range: high)'), 'informado'), orientacion: () => dato(screen.orientation?.type, 'informado', 'sin screen.orientation'),
      refrescoHz: () => dato(hzMedido, 'medido', hz.error ?? hz.v?.error ?? 'no se pudo medir'), toquesMax: () => dato(navigator.maxTouchPoints, 'informado'),
      puntero: () => dato(media('(pointer: coarse)') ? 'grueso' : media('(pointer: fine)') ? 'fino' : 'ninguno', 'informado'), viewport: () => [innerWidth, innerHeight] },
    almacenamiento: { cuotaMB: () => dato(cuota.v?.quota && Math.round(cuota.v.quota / 1048576), 'informado', cuota.error), usoMB: () => dato(cuota.v?.usage != null ? Math.round(cuota.v.usage / 1048576) : null, 'informado', cuota.error) },
    red: { tipo: () => dato(navigator.connection?.effectiveType, 'informado', 'navigator.connection no existe (Safari y Firefox)'), bajadaMbps: () => dato(navigator.connection?.downlink, 'informado', 'sin navigator.connection'),
      rtt: () => dato(navigator.connection?.rtt, 'informado', 'sin navigator.connection'), ahorro: () => dato(navigator.connection?.saveData, 'informado', 'sin navigator.connection') },
    energia: { nivel: () => dato(bateria && redondear(bateria.level, 2), 'informado', 'sin batería accesible (Safari y Firefox no la dan)'), carga: () => dato(bateria?.charging, 'informado', 'sin batería accesible') },
    preferencias: { reducirMovimiento: () => dato(Boolean(prefs.movimiento || media('(prefers-reduced-motion: reduce)')), 'informado'), esquemaColor: () => dato(media('(prefers-color-scheme: dark)') ? 'oscuro' : 'claro', 'informado'),
      contraste: () => dato(Boolean(prefs.contraste || media('(prefers-contrast: more)')), 'informado'), idioma: () => dato(prefs.idioma, 'informado'), textoPct: () => dato(prefs.texto, 'informado'),
      densidadArboles: () => dato(prefs.mapaArboles, 'informado'), fpsTope: () => dato(prefs.mapaFps, 'informado'),
      gama: () => dato(new URLSearchParams(location.search).get('gama') || 'normal', 'informado'), ...(fuente?.equipo?.() ?? {}) },
    app: { version: () => dato(VERSION_APP || null, 'informado', 'build sin APP_VERSION (desarrollo)'), sinGpu: () => dato(Boolean(e.sinGpu), 'deducido') },
  }, salud)
  equipo.salud = salud
  return equipo
}

function pedirEquipo() {
  equipoPromesa ??= construirEquipo().then((q) => { equipoListo = q; return q }, (e) => { anotarInterno(e); equipoPromesa = null })
  return equipoPromesa
}

// ── La muestra ───────────────────────────────────────────────────────────────
const sinLoaf = desconocido('long-animation-frame no existe en este navegador')
const v = (x, motivo) => (x == null ? desconocido(motivo) : x)
const pct = (sumaMs, intervaloMs) => redondear(Math.min(100, (sumaMs / intervaloMs) * 100), 1)

function armarMuestra(intervaloMs) {
  const s = sesion(), salud = {}
  const largas = acum.largas, loaf = acum.loaf
  const suma = (a) => a.reduce((x, y) => x + y, 0)
  const m = armar({
    t: () => Math.round((Date.now() - s.inicio) / 1000),
    ruta: () => rutaSinIds(location.pathname),
    hilo: { largas: () => largas.length, largasMaxMs: () => redondear(Math.max(0, ...largas), 0), largasPct: () => pct(suma(largas), intervaloMs),
      loaf: () => (observadores.loaf ? loaf.length : sinLoaf), loafMaxMs: () => (observadores.loaf ? redondear(Math.max(0, ...loaf), 0) : sinLoaf), loafPct: () => (observadores.loaf ? pct(suma(loaf), intervaloMs) : sinLoaf) },
    // En la muestra los números van limpios (la fuente es siempre «informado»); lo que falta, desconocido con su motivo.
    memoria: { usadoMB: () => v(performance.memory?.usedJSHeapSize && Math.round(performance.memory.usedJSHeapSize / 1048576), 'performance.memory solo existe en Chromium'),
      limiteMB: () => v(performance.memory?.jsHeapSizeLimit && Math.round(performance.memory.jsHeapSizeLimit / 1048576), 'performance.memory solo existe en Chromium') },
    sistema: { presion: () => v(presionEstado, presion ? 'sin lectura todavía' : 'PressureObserver no existe (iOS, Firefox)'), visibleS: () => Math.round((performance.now() - visibleDesde) / 1000),
      bateria: { nivel: () => v(bateria && redondear(bateria.level, 2), 'sin batería accesible'), carga: () => v(bateria?.charging, 'sin batería accesible') },
      red: { tipo: () => v(navigator.connection?.effectiveType, 'sin navigator.connection'), rtt: () => v(navigator.connection?.rtt, 'sin navigator.connection'),
        bajada: () => v(navigator.connection?.downlink, 'sin navigator.connection'), ahorro: () => v(navigator.connection?.saveData, 'sin navigator.connection') } },
    resolucion: { dprAparato: () => redondear(devicePixelRatio, 2), viewport: () => [innerWidth, innerHeight], pantallaFisica: () => [Math.round(screen.width * devicePixelRatio), Math.round(screen.height * devicePixelRatio)] },
  }, salud)
  if (fuente) {
    const g = armar(fuente.lectores(intervaloMs), salud)
    for (const [k, v] of Object.entries(g)) m[k] = v?.fuente || typeof v !== 'object' || Array.isArray(v) ? v : { ...(m[k] ?? {}), ...v }
  }
  s.generadas++; guardarSesion()
  const c = cola.estado()
  m.salud = { generadas: s.generadas, perdidas: c.perdidas, fallidos: c.fallidos, enCola: c.enCola, ...(c.ultimoCodigo != null ? { ultimoCodigo: c.ultimoCodigo } : {}),
    ...(salud.errores || internos.length ? { errores: [...(salud.errores ?? []), ...internos].slice(0, 8) } : {}), ...(salud.desconocidos ? { desconocidos: salud.desconocidos } : {}) }
  internos.length = 0
  return m
}

function tick() {
  if (!activa || !visible()) return
  const ahora = performance.now(), intervalo = Math.max(1, ahora - ultimaMuestra)
  ultimaMuestra = ahora
  const cuadros = fuente?.cuadrosN?.() ?? 0
  const reposo = cuadros === 0 && acum.largas.length === 0
  if (!reposo || ahora - ultimoRegistro >= REPOSO_CADA_MS) {
    ultimoRegistro = ahora
    pedirEquipo()
    cola.agregar(armarMuestra(intervalo))
  }
  acum.largas = []; acum.loaf = []; fuente?.cerrar?.()
  if (ahora - ultimoEnvio >= ENVIAR_CADA_MS) { ultimoEnvio = ahora; cola.vaciar() }
}

// ── Ciclo de vida ────────────────────────────────────────────────────────────
function observar(tipo, destino, clave) {
  try {
    if (!PerformanceObserver.supportedEntryTypes?.includes(tipo)) return
    const o = new PerformanceObserver((lista) => { for (const x of lista.getEntries()) destino.push(x.duration) })
    o.observe({ type: tipo })
    observadores.push(o); observadores[clave] = true
  } catch (e) { anotarInterno(e) }
}

function arrancar() {
  if (activa) return
  activa = true; visibleDesde = performance.now(); ultimaMuestra = performance.now(); ultimoEnvio = performance.now(); ultimoRegistro = 0
  acum.largas = []; acum.loaf = []; observadores = []
  observar('longtask', acum.largas, 'largas'); observar('long-animation-frame', acum.loaf, 'loaf')
  seguro(() => { if (typeof PressureObserver === 'function' && !presion) { presion = new PressureObserver((r) => { presionEstado = r.at(-1)?.state ?? presionEstado }); presion.observe('cpu', { sampleInterval: 5000 }).catch(() => { presion = null }) } })
  seguro(() => { if (!bateria && navigator.getBattery) navigator.getBattery().then((b) => { bateria = b }, anotarInterno) })
  fuente?.activar?.()
  temporizador = setInterval(() => seguro(tick), CADA_MS)
  setTimeout(() => seguro(pedirEquipo), 4000) // el aparato, con calma: WebGPU y el refresco no compiten con el arranque
}

function parar(borrarCola = false) {
  if (!activa) return
  activa = false
  clearInterval(temporizador); temporizador = null
  observadores.forEach((o) => o.disconnect?.()); observadores = []
  seguro(() => { presion?.disconnect(); presion = null; presionEstado = null })
  fuente?.desactivar?.()
  if (borrarCola) cola.vaciarTodo()
}

function revisar() {
  const quiere = preferenciaEncendida()
  if (!quiere) { parar(true); return }
  if (visible()) arrancar()
  else if (activa) { cola.salir(salirYa); parar() } // al ocultarse (o cerrar): lo que haya sale con sendBeacon
}

/** El mapa se conecta aquí (mapa/telemetriaMapa.js); devuelve cómo desconectarlo. */
export function registrarFuenteMapa(f) {
  fuente = f; equipoPromesa = null; equipoListo = null // el aparato se vuelve a armar con lo del mapa (holgura de partida…)
  if (activa) f.activar?.()
  return () => { if (fuente === f) { f.desactivar?.(); fuente = null } }
}

/** Para la línea de Preferencias. */
export const estadoTelemetria = () => ({ activa: preferenciaEncendida(), texto: textoEstado(cola.estado(), Date.now(), preferenciaEncendida()), ...cola.estado() })

/** Arranca una sola vez (main.jsx). Idempotente y a prueba de fallos. */
export function iniciarTelemetria() {
  if (iniciado || typeof document === 'undefined') return
  iniciado = true
  seguro(() => {
    sesion()
    suscribirPreferencias(() => seguro(revisar))
    document.addEventListener('visibilitychange', () => seguro(revisar))
    addEventListener('pagehide', () => seguro(() => { if (activa) cola.salir(salirYa) }))
    addEventListener('online', () => seguro(() => cola.vaciar(true)))
    revisar()
  })
}
