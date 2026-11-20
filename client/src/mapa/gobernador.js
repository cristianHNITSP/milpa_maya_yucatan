/**
 * Gobernador de resolución (pedido: «que conforme se va comportando la GPU, CPU y worker vaya jugando
 * dinámicamente con las resoluciones»). Mide los cuadros DE VERDAD mientras la cámara se mueve y mueve
 * dos perillas, una tras otra, con histéresis:
 *  1) `enMovimiento.escala`: el lado al que se pintan árboles, riego y cultivos al moverse
 *     (dibujoABaja.js). Es lo más pesado y lo que menos se nota.
 *  2) Ya en su piso, la densidad del mapa entero (`setPixelRatio`), sin bajar de `GAMA.topes.dprMin`.
 * Sube un escalón cuando sobra y baja cuando falta. Para no oscilar: bajar pide UNA ventana mala, subir
 * pide varias buenas, y si una subida sale mal, ese escalón espera el triple la próxima vez (hasta ~2 min
 * moviendo: en la práctica deja de intentarlo).
 *
 * Señales, por ventana de ~24 cuadros en movimiento: el intervalo entre cuadros (mediana), lo que tarda
 * el cuadro en la CPU (incluye lo que los workers devuelven al hilo principal: subir teselas, rótulos)
 * y, si el navegador lo da (`EXT_disjoint_timer_query_webgl2`, no en Safari), lo que tarda en la GPU.
 * Si lo que falta es CPU (la GPU va holgada), bajar resolución no ayuda: entonces baja la TERCERA perilla,
 * `gobierno.arboles` (fracción de los árboles en vista, ver topeArbolesVista en arbolesDatos.js), que es lo
 * que más le cuesta al procesador al moverse; vuelve a subir cuando sobra. Antes no se hacía nada y un
 * teléfono con procesador justo se quedaba a tirones (pedido: «si el procesador se estresa, que baje solo»).
 * Sin GPU (lib/sinGpu.js) los píxeles también los pinta el procesador: ahí se bajan las dos cosas.
 *
 * Reposo = 0 cuadros: no pide cuadros nunca; solo mira los que MapLibre ya iba a pintar. La densidad
 * del mapa solo cambia AL EMPEZAR un cuadro, antes de dibujarlo (`pedirDpr`): cambiarla borra el lienzo y, entre
 * cuadros o tras pintar, se presentaba en blanco (destello). Quieto, sin disparar movestart/moveend.
 */
import { GAMA } from './gama.js'
import { densidadEnReposo, escalonesAbajar } from './escalonado.js'
import { DEFECTO, fijarPreferencia } from '@/lib/preferencias'
import { SIN_GPU } from '@/lib/sinGpu'
import { registrarVentana } from './recursos'

/** Lado al que se pintan las capas pesadas al moverse (1 = sin pixelar) y si se suavizan al pegarlas.
 *  Lo comparten árboles, riego y cultivos (dibujoABaja.js lo reexporta). `?arbolesNitidos` = 1 fijo.
 *  En la computadora arranca NÍTIDO (pedido: «en desktop no se siente bien mover»): a 0.75, cada
 *  arrastre pixelaba y al soltar saltaba a nítido; si el aparato no llega, una ventana mala la baja. */
const nitidos = typeof location !== 'undefined' && new URLSearchParams(location.search).has('arbolesNitidos')
const ESCALA_INICIAL = nitidos || !GAMA.tactil ? 1 : 0.75
export const enMovimiento = { escala: ESCALA_INICIAL, suavizado: true }

// Lo que dice el panel de rendimiento: qué hace y por qué, en llano.
const DICE = {
  espera: 'Quieto. Al mover el mapa mide qué tan rápido dibuja y ajusta la calidad sola.',
  aMano: 'Automático apagado: la calidad se queda como la pusiste.',
  cpu: 'Va lento por el procesador y ya dibuja los menos árboles que se permiten: no hay más que bajar.',
  menosArboles: 'Va lento por el procesador: dibuja menos árboles en vista mientras tanto.',
  masArboles: 'El procesador va holgado: volvió a dibujar más árboles.',
  piso: 'Va lento y ya está en la calidad más baja que se permite en este aparato.',
  justo: 'Va justo: la calidad se queda como está.',
  maximo: 'Va bien y la calidad ya está al máximo.',
  sobra: 'Va rápido. Si sigue así un momento más, sube la calidad.',
  sube: 'Iba rápido: subió un poco la calidad al moverse.',
  reposoSinEfecto: 'Quieto y cargado, pero bajar la resolución no ayudó: la devolvió y espera un buen rato antes de intentarlo.',
  reposoVuelve: 'El mapa se calmó: la resolución volvió a la normal.',
}

/** Lo que el gobernador decide (lo lee el panel de rendimiento). `automatico: false` = a mano. */
// `arboles`: la fracción de árboles en vista que deja el procesador (1 = todos los del preset).
// `detalle`: multiplica los umbrales de LOD de árboles, cultivos y aspersores (el modelo simple llega antes: menos
// polígonos). `ritmo`: multiplica los cuadros por segundo del cielo, la lluvia, el agua y el viento (menos cálculo).
export const gobierno = { automatico: !nitidos, decision: DICE.espera, cuadroMs: 0, cpuMs: 0, gpuMs: null, metaFps: 60, arboles: 1, detalle: 1, ritmo: 1 }
const ARBOLES_CPU = [1, 0.8, 0.65, 0.5, 0.35] // escalones de la perilla del procesador
const DETALLES = [1, 0.8, 0.65, 0.5] // pedido: «no solo bajar resolución, también polígonos de todos los modelos…»
const RITMOS_ANIM = [1, 0.75, 0.5] // «…y quizá reducir ciertos cálculos»

// «Restablecer» (panel de rendimiento y Preferencias): cada mapa y el panel dejan aquí lo suyo.
const alRestablecer = new Set()
export function alRestablecerRendimiento(fn) { alRestablecer.add(fn); return () => alRestablecer.delete(fn) }
/** Todo lo de rendimiento a como viene: cuadros, árboles, nitidez, resolución, suavizado y automático. */
export function restablecerRendimiento() {
  fijarPreferencia('mapaFps', DEFECTO.mapaFps)
  fijarPreferencia('mapaArboles', DEFECTO.mapaArboles)
  enMovimiento.escala = ESCALA_INICIAL
  enMovimiento.suavizado = true
  gobierno.automatico = !nitidos
  gobierno.arboles = 1
  gobierno.detalle = 1
  gobierno.ritmo = 1
  alRestablecer.forEach((fn) => fn())
}

const ESCALAS = [1, 0.85, 0.75, 0.65, 0.55, 0.45, 0.4]
const VENTANA = 24
const RITMOS = [60, 90, 120, 144, 165, 240] // refrescos de pantalla comunes

export function gobernarResolucion(map, tope) {
  const { escala: [eMin, eMax], dprMin } = GAMA.topes
  const escalas = ESCALAS.filter((e) => e >= eMin && e <= eMax)
  const dprs = []
  for (let d = GAMA.dpr; d >= dprMin - 1e-6; d -= 0.25) dprs.push(Math.round(d * 100) / 100)
  if (!dprs.length) dprs.push(GAMA.dpr)
  // Un solo escalafón: primero la escala de lo pesado, luego la densidad del mapa.
  const niveles = [...escalas.map((e) => [e, dprs[0]]), ...dprs.slice(1).map((d) => [escalas.at(-1), d])]
  let nivel = escalas.reduce((m, e, i) => (Math.abs(e - enMovimiento.escala) < Math.abs(escalas[m] - enMovimiento.escala) ? i : m), 0)
  const espera = niveles.map(() => 3) // ventanas buenas (~0.4 s cada una a 60) que pide cada escalón para volver a subir a él
  let buenas = 0, subidoEn = -1, cuadrosDesdeCambio = 0, refresco = 60
  let buenasCpu = 0, esperaCpu = 4 // ventanas holgadas que pide volver a subir los árboles (se triplica si sale mal)
  let subioCpuEn = -1
  let buenasDetalle = 0
  // Bajar un escalón de `detalle` o `ritmo`; false si ya está en su piso.
  const bajar = (lista, clave, frase) => {
    const k = lista.indexOf(gobierno[clave])
    if (k < 0 || k >= lista.length - 1) return false
    gobierno[clave] = lista[k + 1]; buenas = 0; buenasCpu = 0; buenasDetalle = 0
    gobierno.decision = frase(Math.round(gobierno[clave] * 100))
    return true
  }
  const menosDetalle = (cuadro) => bajar(DETALLES, 'detalle', (p) => `Iba lento por la gráfica (${cuadro.toFixed(0)} ms por cuadro): los modelos pasan antes a su versión simple (detalle ${p} %).`)
  const menosRitmo = (cuadro) => bajar(RITMOS_ANIM, 'ritmo', (p) => `Iba lento (${cuadro.toFixed(0)} ms por cuadro): nubes, lluvia, agua y viento se animan más despacio (${p} %).`)
  let dprPendiente = null
  // Cambiar la densidad BORRA el lienzo (resize). Hacerlo entre cuadros o justo después de pintar dejaba un cuadro en
  // blanco en pantalla: el destello del mapa entero «de la nada» (medido: setPixelRatio 1.6 ms después de un cuadro,
  // en reposo cargado). Por eso nunca se cambia aquí: se PIDE y se aplica al empezar el siguiente cuadro, justo antes de
  // dibujarlo (map._render, abajo), así lo que se presenta ya viene pintado a la nueva densidad.
  const pedirDpr = (d) => { dprPendiente = d; map.triggerRepaint() }
  const intervalos = [], cpus = []
  let previo = -1, inicio = 0, gpu = null, gpuMs = null

  // ── Quieto ────────────────────────────────────────────────────────────────
  // Estando quieto el mapa casi no pinta (reposo = 0 cuadros), pero cargando teselas, con la lluvia o con los
  // árboles llegando sí hay cuadros, y si cada uno cuesta demasiado se baja la densidad del mapa en proporción
  // (densidadEnReposo). Si tras bajarla el cuadro no mejora, no eran píxeles: se deshace y se espera más.
  // Se sube sola al calmarse el mapa (`idle`) y al tocarlo manda lo de moverse (`movestart`).
  const piso = GAMA.topes.dprReposo
  let reposoDpr = null, cpuAntes = null, malas = 0, fallosReposo = 0, bloqueadoHasta = 0, restauradoEn = -1
  let previoReposo = -1, cuadrosReposo = 0, temporizador = null
  const cpusReposo = []
  const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]

  const deshacerReposo = (sinEfecto) => {
    clearTimeout(temporizador)
    if (reposoDpr == null) return
    reposoDpr = null; cpuAntes = null; cuadrosReposo = 0
    if (sinEfecto) { fallosReposo = Math.min(fallosReposo + 1, 4); bloqueadoHasta = performance.now() + 15000 * 3 ** fallosReposo }
    restauradoEn = performance.now()
    pedirDpr(niveles[nivel][1])
  }
  const evaluarReposo = () => {
    const cpu = med(cpusReposo); cpusReposo.length = 0
    if (!gobierno.automatico || performance.now() < bloqueadoHasta) return
    const presupuesto = 1000 / Math.min(tope(), refresco)
    if (reposoDpr != null && cpuAntes != null && cpu > cpuAntes * 0.92) { gobierno.decision = DICE.reposoSinEfecto; deshacerReposo(true); return }
    if (gpuMs != null && gpuMs < presupuesto * 0.5) { malas = 0; return } // la GPU va holgada: no son píxeles
    const actual = reposoDpr ?? map.getPixelRatio()
    const nueva = densidadEnReposo(actual, niveles[nivel][1], piso, cpu, presupuesto)
    if (nueva >= actual - 0.01) { malas = 0; return }
    if (++malas < 2) return // dos ventanas malas seguidas: una sola puede ser un tirón
    malas = 0
    // Volver a bajar justo después de haber subido: la subida salió mal, esperará más la próxima vez.
    if (restauradoEn > 0 && performance.now() - restauradoEn < 8000) { fallosReposo = Math.min(fallosReposo + 1, 4); restauradoEn = -1 }
    cpuAntes = cpu; reposoDpr = nueva; cuadrosReposo = 0
    pedirDpr(nueva)
    gobierno.decision = `Quieto pero cargado: cada cuadro tarda ${cpu.toFixed(0)} ms. Bajó la resolución del mapa a ${nueva}.`
  }
  map.on('idle', () => {
    clearTimeout(temporizador)
    if (reposoDpr != null) temporizador = setTimeout(() => { gobierno.decision = DICE.reposoVuelve; deshacerReposo(false) }, 2500 * 3 ** fallosReposo)
  })
  map.on('movestart', () => {
    clearTimeout(temporizador)
    // Al tocar el mapa manda lo de moverse: su densidad se aplica en el primer cuadro con la cámara en marcha.
    if (reposoDpr != null) { reposoDpr = null; cpuAntes = null; dprPendiente = niveles[nivel][1] }
    cpusReposo.length = 0; previoReposo = -1
  })

  const aplicar = (n) => {
    const [e, d] = niveles[n]
    enMovimiento.escala = e
    if (Math.abs(map.getPixelRatio() - d) > 0.01) dprPendiente = d
    nivel = n; buenas = 0; cuadrosDesdeCambio = 0
  }

  const evaluar = () => {
    const cuadro = med(intervalos), cpu = med(cpus)
    intervalos.length = 0; cpus.length = 0
    // Refresco de la pantalla: el ritmo común más alto que se alcanzó alguna vez (un 60 Hz nunca baja de 16.7 ms).
    const fps = 1000 / cuadro
    for (const r of RITMOS) if (fps >= r * 0.92 && r > refresco) refresco = r
    const meta = Math.min(tope(), refresco), presupuesto = 1000 / meta
    Object.assign(gobierno, { cuadroMs: +cuadro.toFixed(1), cpuMs: +cpu.toFixed(1), gpuMs: gpuMs == null ? null : +gpuMs.toFixed(1), metaFps: meta })
    registrarVentana(cuadro, cpu, gpuMs, presupuesto) // la holgura viva del equipo (recursos.js), aunque esté «a mano»
    if (!gobierno.automatico) { gobierno.decision = DICE.aMano; return }
    const falta = cuadro > presupuesto * 1.2
    // El relieve 3D de Satélite y Calles es lo más caro del cuadro (~26 ms medidos) y en Yucatán casi no se nota: si el
    // aparato no llega, es LO PRIMERO que se quita (antes que resolución o árboles). Se queda quitado hasta recargar.
    if (falta && map.__relieveOpcional && map.getTerrain?.()) {
      map.__relieveSoltado = true; map.__revisarRelieve?.(); buenas = 0
      gobierno.decision = 'Iba lento: quitó el relieve 3D (lo más pesado) antes de bajar la calidad.'
      return
    }
    // CPU: el cuadro se va en el hilo principal y la GPU (si se sabe) va holgada.
    const porCpu = cpu > presupuesto * 0.85 && (gpuMs == null || gpuMs < cpu)
    if (falta && porCpu) {
      buenas = 0; buenasCpu = 0
      const k = ARBOLES_CPU.indexOf(gobierno.arboles)
      if (k < ARBOLES_CPU.length - 1) {
        // Si lo que falló fue la subida de hace poco, la próxima espera el triple.
        if (subioCpuEn > 0 && performance.now() - subioCpuEn < 6000) esperaCpu = Math.min(esperaCpu * 3, 108)
        subioCpuEn = -1
        const n = Math.min(escalonesAbajar(cuadro, presupuesto), ARBOLES_CPU.length - 1 - k)
        gobierno.arboles = ARBOLES_CPU[k + Math.max(1, n)]
        gobierno.decision = `${DICE.menosArboles} (${Math.round(gobierno.arboles * 100)} %; cada cuadro tardaba ${cuadro.toFixed(0)} ms)`
        if (!SIN_GPU) return
      } else if (!SIN_GPU) {
        // Ya en el mínimo de árboles: luego menos cálculo de las animaciones y, al final, menos polígonos.
        if (menosRitmo(cuadro) || menosDetalle(cuadro)) return
        gobierno.decision = DICE.cpu; return
      }
      // Sin GPU: también la resolución (abajo), porque los píxeles igual los paga el procesador.
    }
    if (falta) {
      // Por la gráfica: primero los polígonos (lo que menos se nota), luego la resolución (abajo).
      if (menosDetalle(cuadro)) return
      // Ya en el piso de resolución: menos ritmo de las animaciones y, al final, dibujar menos árboles.
      if (nivel === niveles.length - 1) {
        if (menosRitmo(cuadro)) return
        const k = ARBOLES_CPU.indexOf(gobierno.arboles)
        if (k < ARBOLES_CPU.length - 1) {
          gobierno.arboles = ARBOLES_CPU[k + 1]; buenasCpu = 0
          gobierno.decision = `Va lento con la resolución al mínimo: dibuja menos árboles (${Math.round(gobierno.arboles * 100)} %).`
        } else gobierno.decision = DICE.piso
        return
      }
      // Si lo que falló fue la subida de hace poco, ese escalón esperará el triple.
      if (subidoEn === nivel) espera[nivel] = Math.min(espera[nivel] * 3, 243)
      subidoEn = -1
      // Proporcional: cuanto más se pasa, más escalones baja de un golpe (escalonesAbajar).
      const n = Math.min(escalonesAbajar(cuadro, presupuesto), niveles.length - 1 - nivel)
      aplicar(nivel + Math.max(1, n))
      gobierno.decision = `Iba lento: cada cuadro tardaba ${cuadro.toFixed(0)} ms y debe tardar ${presupuesto.toFixed(0)} o menos. Bajó ${n > 1 ? `${n} escalones` : 'un escalón'} la calidad al moverse.`
      return
    }
    // El procesador holgado devuelve primero los árboles (es lo que más se nota que falta).
    if (!falta && (gobierno.arboles < 1 || gobierno.ritmo < 1) && cuadro <= presupuesto * 1.08 && cpu < presupuesto * 0.6) {
      if (++buenasCpu >= esperaCpu) {
        // Se devuelve en orden inverso al que se quitó: primero el ritmo de las animaciones, luego los árboles.
        if (gobierno.ritmo < 1) {
          gobierno.ritmo = RITMOS_ANIM[Math.max(0, RITMOS_ANIM.indexOf(gobierno.ritmo) - 1)]
          buenasCpu = 0; subioCpuEn = performance.now()
          gobierno.decision = 'El equipo va holgado: las animaciones volvieron a su ritmo.'
          return
        }
        gobierno.arboles = ARBOLES_CPU[Math.max(0, ARBOLES_CPU.indexOf(gobierno.arboles) - 1)]
        buenasCpu = 0; subioCpuEn = performance.now()
        gobierno.decision = DICE.masArboles
        return
      }
    } else buenasCpu = 0
    const holgado = cuadro <= presupuesto * 1.08 && (gpuMs != null ? gpuMs < presupuesto * 0.6 : cpu < presupuesto * 0.5)
    // Con la resolución ya al máximo, lo último que vuelve es el detalle de los modelos (se quitó primero).
    if (holgado && nivel === 0 && gobierno.detalle < 1) {
      if (++buenasDetalle >= 3) {
        gobierno.detalle = DETALLES[Math.max(0, DETALLES.indexOf(gobierno.detalle) - 1)]
        buenasDetalle = 0
        gobierno.decision = 'Va holgado: los modelos recuperan su detalle.'
      } else gobierno.decision = DICE.sobra
      return
    }
    if (!holgado || nivel === 0) { buenas = 0; if (!holgado) subidoEn = -1; gobierno.decision = nivel === 0 ? DICE.maximo : DICE.justo; return }
    if (++buenas < espera[nivel - 1]) { gobierno.decision = DICE.sobra; return }
    aplicar(nivel - 1)
    subidoEn = nivel
    gobierno.decision = DICE.sube
  }

  const original = map._render
  map._render = function gobernado(ts) {
    if (dprPendiente != null) {
      const d = dprPendiente; dprPendiente = null
      if (Math.abs(this.getPixelRatio() - d) > 0.01) {
        // Moviéndose: el resize normal (no dispara eventos, ya hay movimiento). Quieto: el resize SIN los movestart/moveend/
        // move que lanza `resize()` (la siembra de árboles, guardar la cámara y este mismo gobernador los escuchan).
        if (this._moving || typeof this._resizeInternal !== 'function') this.setPixelRatio(d)
        else { this._overridePixelRatio = d; this._resizeInternal() }
      }
    }
    gpu ??= relojGpu(this.painter?.context?.gl)
    const t0 = performance.now()
    gpu?.empezar()
    const r = original.call(this, ts)
    gpu?.terminar()
    const cpu = performance.now() - t0
    const g = gpu?.leer()
    if (g != null) gpuMs = gpuMs == null ? g : gpuMs * 0.8 + g * 0.2
    const moviendo = this._moving || (this.__velocidadPx ?? 0) > 0.5
    // Solo cuadros seguidos en movimiento (un hueco de más de 1 s es otra caricia); los primeros tras un
    // cambio se saltan (realojar búferes da un tirón).
    if (moviendo && previo > 0 && t0 - previo < 1000 && ++cuadrosDesdeCambio > 3) {
      if (!intervalos.length) inicio = t0
      intervalos.push(t0 - previo); cpus.push(cpu)
      // 24 cuadros, o 8 si ya pasó 1.5 s (un aparato a 5 cuadros por segundo no espera 5 s para bajar).
      if (intervalos.length >= VENTANA || (intervalos.length >= 8 && t0 - inicio > 1500)) evaluar()
    } else if (!moviendo && intervalos.length) { intervalos.length = 0; cpus.length = 0 }
    previo = moviendo ? t0 : -1
    // Quieto con cuadros (teselas llegando, lluvia, árboles): lo que cuesta cada cuadro, sin los primeros tras un cambio.
    if (!moviendo) {
      if (previoReposo > 0 && t0 - previoReposo < 1000 && ++cuadrosReposo > 3) { cpusReposo.push(cpu); if (cpusReposo.length >= 10) evaluarReposo() }
      previoReposo = t0
    } else { previoReposo = -1; cpusReposo.length = 0 }
    return r
  }
  map.on('webglcontextlost', () => { gpu = null })
  // Restablecer: automático desde el escalón de la escala inicial y la resolución de la gama.
  const quitar = alRestablecerRendimiento(() => {
    dprPendiente = null
    clearTimeout(temporizador); reposoDpr = null; cpuAntes = null; fallosReposo = 0; bloqueadoHasta = 0
    buenasCpu = 0; esperaCpu = 4; subioCpuEn = -1
    if (Math.abs(map.getPixelRatio() - GAMA.dpr) > 0.01) pedirDpr(GAMA.dpr)
    if (gobierno.automatico) map.__gobierno.automatico()
    map.triggerRepaint()
  })
  map.on('remove', quitar)

  /** El panel: fijar a mano (sale de Automático) o volver a Automático desde lo que haya. */
  map.__gobierno = {
    aMano() { gobierno.automatico = false; dprPendiente = null; gobierno.decision = DICE.aMano },
    automatico() {
      gobierno.automatico = true
      nivel = niveles.reduce((m, [e], i) => (Math.abs(e - enMovimiento.escala) < Math.abs(niveles[m][0] - enMovimiento.escala) ? i : m), 0)
      gobierno.decision = DICE.espera
    },
    niveles, estado: gobierno, enMovimiento, // para el panel y el arnés
  }
}

/** Tiempo de GPU del cuadro, si el navegador lo da. Las consultas llegan unos cuadros después. */
function relojGpu(gl) {
  const ext = gl?.getExtension?.('EXT_disjoint_timer_query_webgl2')
  if (!ext) return null
  const libres = [], enVuelo = []
  let activa = null
  return {
    empezar() { if (!activa && enVuelo.length < 6) { activa = libres.pop() ?? gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, activa) } },
    terminar() { if (activa) { gl.endQuery(ext.TIME_ELAPSED_EXT); enVuelo.push(activa); activa = null } },
    leer() {
      let ms = null
      while (enVuelo.length && gl.getQueryParameter(enVuelo[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = enVuelo.shift()
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6
        libres.push(q)
      }
      return ms
    },
  }
}
