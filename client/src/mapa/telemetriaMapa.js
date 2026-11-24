/**
 * El mapa, para la telemetría de rendimiento (lib/telemetria.js). Mide con los eventos 'render' que MapLibre YA dispara
 * (nada de requestAnimationFrame propio: en reposo no hay cuadros, no hay trabajo y el mapa no se despierta) y lee lo
 * que el gobernador y el motor ya calculan (gobernador.js, recursos.js), sin recalcularlo.
 *
 * Por cuadro hace solo lo barato: guarda el intervalo, compara cuatro perillas y mira el pixelRatio. Lo demás
 * (zoom, árboles, lienzos, teselas) se lee UNA vez cada ~10 s, cuando la telemetría pide la muestra.
 */
import { enMovimiento, gobierno } from './gobernador'
import { holgura, PARTIDA } from './recursos'
import { lectura3d } from './lectura3d'
import { ajustesVivos } from './viejo/utils/arbolesDatos'
import { perdidasLienzo } from './viejo/utils/capacidadDispositivo'
import { ARBOLES_DENSIDAD, ARBOLES_RALEO, arbolesPermitidos, obtenerPreferencias } from '@/lib/preferencias'
import { registrarFuenteMapa } from '@/lib/telemetria'
import { desconocido, estadisticaCuadros, mediana, percentil, redondear } from '@/lib/telemetriaPura'

const TOPE_INTERVALOS = 1500 // 120 cuadros por segundo durante 10 s y algo más

/** `vista()` devuelve { base, grupos } (lo que está activo en el mapa): lo sabe MapaVivo, no el mapa de MapLibre. */
export function conectarTelemetriaMapa(map, vista) {
  let encendido = false, tres = null
  let previo = 0, intervalos = [], cuadros = 0
  let sumaTri = 0, maxTri = 0, sumaLlamadas = 0
  let cpus = [], gpus = [], ultimoCuadroMs = null
  let dprMin = Infinity, escalaMin = Infinity
  let cambios = 0, cambiosPor = null, perillas = null

  const reiniciar = () => {
    intervalos = []; cuadros = 0; sumaTri = maxTri = sumaLlamadas = 0; cpus = []; gpus = []; dprMin = Infinity; escalaMin = Infinity; cambios = 0; cambiosPor = null
    previo = 0
  }
  const firma = () => `${gobierno.arboles}|${gobierno.detalle}|${gobierno.ritmo}|${enMovimiento.escala}`

  const alDibujar = () => {
    if (document.visibilityState !== 'visible') return
    const ahora = performance.now()
    cuadros++
    if (previo && intervalos.length < TOPE_INTERVALOS) intervalos.push(ahora - previo)
    previo = ahora
    if (tres) { sumaTri += tres.triangulos; sumaLlamadas += tres.llamadas; if (tres.triangulos > maxTri) maxTri = tres.triangulos }
    // El gobernador publica una ventana nueva cada ~24 cuadros: se anota solo cuando cambia.
    if (gobierno.cuadroMs !== ultimoCuadroMs) { ultimoCuadroMs = gobierno.cuadroMs; if (gobierno.cuadroMs) { cpus.push(gobierno.cpuMs); if (gobierno.gpuMs != null) gpus.push(gobierno.gpuMs) } }
    const pr = map.getPixelRatio(); if (pr < dprMin) dprMin = pr
    if (enMovimiento.escala < escalaMin) escalaMin = enMovimiento.escala
    const f = firma()
    if (f !== perillas) { if (perillas) { cambios++; cambiosPor = gobierno.decision } perillas = f }
  }

  const presupuesto = () => 1000 / (gobierno.metaFps || 60)
  const pctDe = (ms) => redondear((ms / presupuesto()) * 100, 1)
  const sin3d = desconocido('sin capas 3D en esta vista')
  const sinVentana = desconocido('el gobernador no midió ninguna ventana en este intervalo')

  const fuente = {
    activar() { if (encendido) return; encendido = true; reiniciar(); tres = lectura3d(map); map.on('render', alDibujar) },
    desactivar() { if (!encendido) return; encendido = false; map.off('render', alDibujar) },
    cuadrosN: () => cuadros,
    cerrar: reiniciar,
    /** Lo que el aparato dice del mapa, para la cabecera de la sesión. */
    equipo: () => ({ holguraPartida: () => ({ valor: redondear(PARTIDA, 2), fuente: 'deducido' }), colaWorkers: () => desconocido('la cola de los workers de árboles no se expone') }),
    /** Los grupos de la muestra. Los que salen de los cuadros solo existen si hubo cuadros (en reposo no los hay: no es un fallo). */
    lectores() {
      const c = map.getCanvas()
      const delCuadro = cuadros > 0
      const arb = map.getLayer('arboles-3d')?.implementation
      const preset = obtenerPreferencias().mapaArboles ?? 'normal'
      const techo = ajustesVivos.topeArboles ?? ARBOLES_DENSIDAD[preset] ?? ARBOLES_DENSIDAD.normal
      const base = {
        mapa: { z: () => redondear(map.getZoom(), 2), incl: () => redondear(map.getPitch(), 1), rumbo: () => redondear(map.getBearing(), 0),
          base: () => vista()?.base, en3d: () => Boolean(arb), capas: () => vista()?.grupos ?? [], moviendo: () => map.isMoving(), teselasListas: () => map.areTilesLoaded() },
        arboles: { dibujados: () => arb?._lugares?.porClave.size ?? 0, techo: () => techo, permitidos: () => arbolesPermitidos(preset, gobierno.arboles, ajustesVivos.topeArboles),
          raleo: () => ARBOLES_RALEO[preset] ?? 1, preset: () => preset, lod: () => (arb?._aBaja ? 1 : 0) },
        gobierno: { holgura: () => redondear(holgura(), 2), detalle: () => gobierno.detalle, ritmo: () => gobierno.ritmo, escala: () => enMovimiento.escala, arboles: () => gobierno.arboles,
          automatico: () => gobierno.automatico, decision: () => String(gobierno.decision).slice(0, 150), cambios: () => cambios, cambiosPor: () => (cambios ? String(cambiosPor).slice(0, 150) : '') },
        resolucion: { dprMapa: () => redondear(map.getPixelRatio(), 2), escalaMovimiento: () => enMovimiento.escala,
          bajaPct: () => redondear(Math.max(0, (1 - map.getPixelRatio() / devicePixelRatio) * 100), 0),
          lienzoCss: () => [c.clientWidth, c.clientHeight], lienzoPx: () => [c.width, c.height],
          lienzos: () => [...map.getContainer().querySelectorAll('canvas')].filter((x) => x !== c).slice(0, 8).map((x) => ({ c: String(x.className || x.id || 'lienzo').split(' ')[0].slice(0, 30), w: x.width, h: x.height })) },
        sistema: { perdidas: () => perdidasLienzo() },
      }
      if (!delCuadro) return base
      return {
        ...base,
        // Sin capas 3D en la vista (base Satélite o Calles) three no dibuja nada: es «no aplica», no un cero.
        tres: Object.fromEntries([['llamadas', () => redondear(sumaLlamadas / cuadros, 0)], ['triangulos', () => redondear(sumaTri / cuadros, 0)], ['triMax', () => maxTri],
          ['geometrias', () => tres.geometrias], ['texturas', () => tres.texturas]].map(([k, f]) => [k, () => (arb ? f() : sin3d)])),
        cuadros: { ...Object.fromEntries(Object.keys({ n: 1, fps: 1, medMs: 1, p95Ms: 1, maxMs: 1 }).map((k) => [k, () => estadisticaCuadros(intervalos)[k]])), metaHz: () => gobierno.metaFps },
        carga: { presupuestoMs: () => redondear(presupuesto(), 1),
          cpuMs: () => (cpus.length ? redondear(mediana(cpus), 1) : sinVentana), gpuMs: () => (gpus.length ? redondear(mediana(gpus), 1) : desconocido(gobierno.gpuMs == null ? 'el navegador no da el reloj de la GPU' : sinVentana.motivo)),
          cpuPct: () => (cpus.length ? pctDe(mediana(cpus)) : sinVentana), cpuPctP95: () => (cpus.length ? pctDe(percentil(cpus, 95)) : sinVentana),
          gpuPct: () => (gpus.length ? pctDe(mediana(gpus)) : desconocido('sin reloj de la GPU o sin ventana')), gpuPctP95: () => (gpus.length ? pctDe(percentil(gpus, 95)) : desconocido('sin reloj de la GPU o sin ventana')) },
        resolucion: { ...base.resolucion, dprMapaMin: () => (Number.isFinite(dprMin) ? redondear(dprMin, 2) : undefined),
          bajaMaxPct: () => (Number.isFinite(dprMin) ? redondear(Math.max(0, (1 - dprMin / devicePixelRatio) * 100), 0) : undefined) },
      }
    },
  }
  const quitar = registrarFuenteMapa(fuente)
  perillas = firma()
  return () => { quitar(); map.off('render', alDibujar) }
}
