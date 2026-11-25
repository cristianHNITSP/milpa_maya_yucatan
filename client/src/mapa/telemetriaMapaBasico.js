/**
 * El mapa BÁSICO (Leaflet, sin WebGL) para la telemetría de rendimiento (lib/telemetria.js): la misma forma de muestra
 * que el mapa completo (telemetriaMapa.js), para que el resumen del servidor no cambie, más `mapa.modo = 'basico'`.
 *
 * Cada dato responde a una pregunta de quien lee las filas:
 *   · ¿a cuántos cuadros va al MOVERSE y qué tan feo se traba?      -> cuadros { n, fps, medMs, p95Ms, maxMs }
 *   · ¿por qué está en básico?                                       -> mapa.modo y mapa.motivo
 *   · cuando se traba, ¿qué base, qué zoom, cuántas teselas?          -> mapa { base, z, teselasCargando, teselasListas, moviendo }
 *   · ¿se distingue del completo?                                    -> mapa.modo, y three, árboles y gobernador desconocidos con su motivo
 *
 * Los cuadros se miden SOLO mientras el mapa se mueve: un rAF entre movestart/zoomstart y moveend/zoomend
 * (telemetriaPura.crearCuadrosEnMovimiento). Quieto, no corre ningún rAF y no hay cuadros ni trabajo.
 */
import L from 'leaflet'
import { EQUIPO } from '@/lib/equipo'
import { registrarFuenteMapa } from '@/lib/telemetria'
import { crearCuadrosEnMovimiento, dato, desconocido, estadisticaCuadros, redondear } from '@/lib/telemetriaPura'

const MOTIVO = 'modo básico (sin WebGL)'

/** `vista()` devuelve { base, grupos } (lo que está activo en el mapa); `zoomExtra`: el nivel que Leaflet cuenta de más (MapaBasico.jsx, Z). */
export function conectarTelemetriaMapaBasico(map, vista, zoomExtra = 0) {
  let encendido = false
  const cuadros = crearCuadrosEnMovimiento({ pedir: (f) => requestAnimationFrame(f), soltar: (id) => cancelAnimationFrame(id) })
  let moviendo = false
  const empezar = () => { moviendo = true; if (encendido && document.visibilityState === 'visible') cuadros.empezar() }
  const parar = () => { moviendo = false; cuadros.parar() }

  // Las teselas de las bases: `isLoading` es público; la cuenta mira las que aún no terminan (con error también cuentan como terminadas).
  // ponytail: lee `_tiles` de Leaflet 1.9.4 (fijado en package.json); si se actualiza, revisar que siga existiendo.
  const teselas = () => { let cargando = 0, ocupado = false; map.eachLayer((l) => { if (l instanceof L.GridLayer) { ocupado ||= l.isLoading(); for (const t of Object.values(l._tiles ?? {})) if (!t.loaded) cargando++ } }); return { cargando, listas: !ocupado } }
  const sinTres = () => desconocido(MOTIVO)

  const fuente = {
    activar() { if (encendido) return; encendido = true; cuadros.reiniciar(); map.on('movestart zoomstart', empezar); map.on('moveend zoomend', parar); if (moviendo) empezar() },
    desactivar() { if (!encendido) return; encendido = false; map.off('movestart zoomstart', empezar); map.off('moveend zoomend', parar); cuadros.parar() },
    cuadrosN: () => cuadros.n(),
    cerrar: () => cuadros.reiniciar(),
    equipo: () => ({ mapaModo: () => dato('basico', 'deducido'), holguraPartida: sinTres, colaWorkers: sinTres }),
    lectores() {
      const t = teselas(), s = map.getSize(), e = estadisticaCuadros(cuadros.intervalos())
      const base = {
        mapa: { modo: () => 'basico', motivo: () => (EQUIPO.hayWebgl ? 'otra causa (el navegador sí tiene WebGL)' : 'sin WebGL'),
          z: () => redondear(map.getZoom() - zoomExtra, 2), incl: () => 0, rumbo: () => 0,
          base: () => vista()?.base, en3d: () => false, capas: () => vista()?.grupos ?? [], moviendo: () => moviendo, teselasListas: () => t.listas, teselasCargando: () => t.cargando },
        resolucion: { lienzoCss: () => [s.x, s.y] },
        // Lo de three, árboles y el gobernador no existe sin WebGL: desconocido con su motivo, no un cero.
        tres: sinTres, arboles: sinTres, gobierno: sinTres, carga: sinTres,
      }
      // Quieto no hay cuadros: no es un fallo, solo no hay grupo `cuadros` (como en el mapa completo).
      return cuadros.n() > 0 ? { ...base, cuadros: Object.fromEntries(['n', 'fps', 'medMs', 'p95Ms', 'maxMs'].map((k) => [k, () => e[k]])) } : base
    },
  }
  const quitar = registrarFuenteMapa(fuente)
  return () => { quitar(); parar() }
}
