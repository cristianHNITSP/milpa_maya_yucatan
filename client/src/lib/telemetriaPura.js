/**
 * Lo PURO de la telemetría de rendimiento (lib/telemetria.js): percentiles, topes, lecturas aisladas, el armado de
 * la muestra y la cola de envío con reintentos. Sin ventana, sin red y sin importar nada de la app, para probarlo
 * (telemetriaPura.test.js) y para que lo use hasta el reporte de fallos sin arrastrar el mapa.
 *
 * Regla: un dato que falta NO rompe nada y NO falla en silencio. Cada lectura va aislada; si no existe o falla,
 * viaja como `{ fuente: 'desconocido', motivo }` y el motivo también queda en `salud.desconocidos`.
 */

/** El commit con el que se construyó la app (vite.config.js); en desarrollo, vacío. */
// eslint-disable-next-line no-undef
export const VERSION_APP = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : ''

// ── Sesión: un id al azar (no la cuenta) que sobrevive a recargar la pestaña ──────────────────────────────────
const CLAVE_SESION = 'simdes:telemetria-sesion'
let sesionMemoria = null
const azar = () => {
  try { return crypto.randomUUID().replace(/-/g, '').slice(0, 24) } catch { return Math.random().toString(36).slice(2, 14) + Date.now().toString(36) }
}
/** { id, inicio, generadas }: se guarda en sessionStorage (recargar la pestaña sigue la misma sesión). */
export function sesion(almacen = typeof sessionStorage === 'undefined' ? null : sessionStorage) {
  if (sesionMemoria) return sesionMemoria
  try { const g = JSON.parse(almacen?.getItem(CLAVE_SESION)); if (g?.id && g.inicio) return (sesionMemoria = g) } catch { /* se crea otra */ }
  sesionMemoria = { id: azar(), inicio: Date.now(), generadas: 0 }
  guardarSesion(almacen)
  return sesionMemoria
}
export function guardarSesion(almacen = typeof sessionStorage === 'undefined' ? null : sessionStorage) {
  try { almacen?.setItem(CLAVE_SESION, JSON.stringify(sesionMemoria)) } catch { /* sin almacenamiento: vale en memoria */ }
}
export const idSesion = () => sesion().id

// ── Números ──────────────────────────────────────────────────────────────────
export const redondear = (n, d = 1) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null)
export const topar = (n, lo, hi) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null)

/** Percentil `p` (0 a 100) por interpolación lineal; `null` sin datos. No toca el arreglo. */
export function percentil(valores, p) {
  const v = valores.filter(Number.isFinite).sort((a, b) => a - b)
  if (!v.length) return null
  const k = (v.length - 1) * (p / 100), a = Math.floor(k), b = Math.ceil(k)
  return v[a] + (v[b] - v[a]) * (k - a)
}
export const mediana = (valores) => percentil(valores, 50)

/** Intervalos entre cuadros: los saltos largos (mapa en reposo, pestaña oculta) no son un cuadro lento, son quietud. */
export const GAP_REPOSO_MS = 1000 // un cuadro de más de 1 s no es «lento»: es que el mapa estuvo quieto (a 3 cuadros por segundo, un teléfono muy justo, SÍ cuenta)
export function estadisticaCuadros(intervalosMs) {
  const v = intervalosMs.filter((x) => x > 0 && x < GAP_REPOSO_MS)
  if (v.length < 2) return { n: intervalosMs.length }
  const med = mediana(v)
  return { n: intervalosMs.length, fps: redondear(1000 / med), medMs: redondear(med), p95Ms: redondear(percentil(v, 95)), maxMs: redondear(Math.max(...v)) }
}

/**
 * Los cuadros de un mapa que NO avisa de cada cuadro (Leaflet, el modo básico): un rAF que corre SOLO entre `empezar()`
 * (movestart, zoomstart) y `parar()` (moveend, zoomend). En reposo no hay rAF ni trabajo. `pedir(f)` y `soltar(id)` son
 * requestAnimationFrame y cancelAnimationFrame (se inyectan para probarlo). Los intervalos van a `estadisticaCuadros`.
 */
export function crearCuadrosEnMovimiento({ pedir, soltar, tope = 1500 }) {
  let id = 0, previo = 0, cuadros = 0, intervalos = []
  const cuadro = (t) => {
    cuadros++
    if (previo && intervalos.length < tope) intervalos.push(t - previo)
    previo = t
    id = pedir(cuadro)
  }
  return {
    empezar() { if (!id) { previo = 0; id = pedir(cuadro) } }, // previo = 0: la quietud entre dos movimientos no es un cuadro lento
    parar() { if (id) soltar(id); id = 0; previo = 0 },
    n: () => cuadros,
    intervalos: () => intervalos,
    reiniciar() { cuadros = 0; intervalos = [] }, // sigue midiendo si el mapa sigue moviéndose
  }
}

/** El camino sin ids: «/parcelas/123» → «/parcelas/:id». Nada de consulta ni de identificadores. */
export function rutaSinIds(ruta) {
  return String(ruta ?? '').split('?')[0].split('#')[0].split('/')
    .map((s) => (/^\d+$/.test(s) || /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(s) || /^[0-9a-f]{16,}$/i.test(s) ? ':id' : s)).join('/').slice(0, 60)
}

// ── Lecturas aisladas ────────────────────────────────────────────────────────
export const desconocido = (motivo) => ({ fuente: 'desconocido', motivo: String(motivo).slice(0, 120) })
/** Un dato con su fuente (informado, medido, deducido); sin valor, desconocido con su motivo. */
export const dato = (valor, fuente, motivoSiFalta = 'no informado') => (valor == null || Number.isNaN(valor) ? desconocido(motivoSiFalta) : { valor, fuente })

/**
 * Lee UN dato sin que su fallo toque a los demás. `fn` devuelve el valor, `undefined`/`null` si no existe, o lanza.
 * Lo que falta o falla queda como desconocido con su motivo, y el motivo se anota en `salud.desconocidos[nombre]`.
 * Un `fn` puede devolver `desconocido('por qué')` él mismo (p. ej. «el navegador no tiene la API»).
 */
export function leer(nombre, fn, salud) {
  const anotar = (motivo) => { if (salud) { salud.desconocidos ??= {}; salud.desconocidos[nombre] = String(motivo).slice(0, 120) } return desconocido(motivo) }
  try {
    const v = fn()
    if (v == null || (typeof v === 'number' && !Number.isFinite(v))) return anotar('sin dato')
    if (v?.fuente === 'desconocido') return anotar(v.motivo ?? 'sin dato')
    return v
  } catch (e) {
    if (salud) (salud.errores ??= []).length < 5 && salud.errores.push(`${nombre}: ${String(e?.message ?? e).slice(0, 60)}`)
    return anotar(`error: ${String(e?.message ?? e).slice(0, 80)}`)
  }
}

/**
 * Arma un objeto de lecturas aisladas. `defs` es `{ grupo: { campo: () => valor } }`; un campo o un grupo entero
 * puede ser una función. Si un campo falla, solo ese campo sale como desconocido; el resto de la muestra se manda.
 */
export function armar(defs, salud, base = '') {
  const salida = {}
  for (const [clave, def] of Object.entries(defs)) {
    const ruta = base ? `${base}.${clave}` : clave
    if (typeof def === 'function') salida[clave] = leer(ruta, def, salud)
    else if (def && typeof def === 'object') salida[clave] = armar(def, salud, ruta)
  }
  return salida
}

// ── La cola de envío ─────────────────────────────────────────────────────────
const CLAVE_COLA = 'simdes:telemetria-cola'
// Un lote debe caber en 64 KB (tope del servidor y de sendBeacon): una muestra pesa ~2 KB y el equipo ~6 KB.
export const LOTE_MAX = 12
const ESPERA_BASE_MS = 5000, ESPERA_MAX_MS = 300000

/**
 * Las muestras que esperan salir. `enviar(lote)` devuelve el código HTTP (204 = guardado; 0 = sin red). Si falla se
 * guardan (en memoria y en sessionStorage), con tope: al llenarse se tiran las MÁS VIEJAS y se cuentan en `perdidas`.
 * El reintento espera cada vez el doble (5 s, 10 s… hasta 5 min). Nada lanza hacia afuera.
 */
export function crearCola({ enviar, tope = 60, ahora = Date.now, almacen = typeof sessionStorage === 'undefined' ? null : sessionStorage }) {
  let cola = []
  try { const g = JSON.parse(almacen?.getItem(CLAVE_COLA)); if (Array.isArray(g)) cola = g.slice(-tope) } catch { /* sin cola previa */ }
  const e = { perdidas: 0, fallidos: 0, ultimoCodigo: null, ultimoOk: null, proximoIntento: 0, intentos: 0, enviando: false }
  const guardar = () => { try { almacen?.setItem(CLAVE_COLA, JSON.stringify(cola)) } catch { /* cuota llena o sin almacenamiento */ } }
  const acotar = () => { while (cola.length > tope) { cola.shift(); e.perdidas++ } }

  return {
    agregar(muestra) { cola.push(muestra); acotar(); guardar() },
    /** Intenta enviar un lote. Devuelve true si salió. `forzar` ignora la espera (al volver la red, al cerrar). */
    async vaciar(forzar = false) {
      if (!cola.length || e.enviando || (!forzar && ahora() < e.proximoIntento)) return false
      e.enviando = true
      const lote = cola.slice(0, LOTE_MAX)
      let codigo = 0
      try { codigo = Number(await enviar(lote)) || 0 } catch { codigo = 0 }
      e.enviando = false
      e.ultimoCodigo = codigo
      if (codigo >= 200 && codigo < 300) {
        cola = cola.slice(lote.length); e.ultimoOk = ahora(); e.fallidos = 0; e.intentos = 0; e.proximoIntento = 0; guardar()
        return true
      }
      e.fallidos++; e.intentos++
      // Un 4xx que no es «espera» (400, 413…) no se arregla reintentando el mismo lote: se descarta, y se CUENTA.
      if (codigo >= 400 && codigo < 500 && codigo !== 408 && codigo !== 429) { cola = cola.slice(lote.length); e.perdidas += lote.length; guardar() }
      e.proximoIntento = ahora() + Math.min(ESPERA_MAX_MS, ESPERA_BASE_MS * 2 ** (e.intentos - 1))
      return false
    },
    /** Al ocultarse o cerrar: `enviarYa(lote)` es síncrono (sendBeacon) y devuelve si el navegador lo aceptó. */
    salir(enviarYa) {
      while (cola.length) {
        const lote = cola.slice(0, LOTE_MAX)
        let ok = false
        try { ok = Boolean(enviarYa(lote)) } catch { ok = false }
        if (!ok) { e.fallidos++; break } // se queda guardada (sessionStorage): sale en la próxima visita de esta pestaña
        cola = cola.slice(lote.length)
      }
      guardar()
    },
    vaciarTodo() { cola = []; guardar() },
    /** Para `salud` de la muestra y para la línea de Preferencias. */
    estado() { return { enCola: cola.length, perdidas: e.perdidas, fallidos: e.fallidos, ultimoCodigo: e.ultimoCodigo, ultimoOk: e.ultimoOk, proximoIntento: e.proximoIntento } },
  }
}

/** La línea que ve la persona junto al interruptor. Pura: recibe el estado y la hora. */
export function textoEstado(est, ahora = Date.now(), activa = true) {
  if (!activa) return 'Apagado: no se envía nada.'
  const seg = (ms) => Math.max(0, Math.round(ms / 1000))
  if (est.fallidos > 0) {
    const espera = seg(est.proximoIntento - ahora)
    if (est.ultimoCodigo === 0) return `Sin conexión: ${est.enCola} en espera, reintento en ${espera} s`
    return `Error ${est.ultimoCodigo}: ${est.enCola} en espera, reintento en ${espera} s`
  }
  if (est.ultimoOk) return `Enviando: la última hace ${seg(ahora - est.ultimoOk)} s`
  return est.enCola ? `Reuniendo datos: ${est.enCola} muestras listas para enviar` : 'Reuniendo datos: la primera muestra sale en unos segundos'
}
