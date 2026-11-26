import { useRef, useState } from 'react'
import { DownloadIcon, FileSearchIcon, FileTextIcon, ListOrderedIcon, PenToolIcon } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { DeployPipeline } from '@/components/devl/deploy-pipeline'
import { apiFetch } from '@/lib/apiCliente'
import { avisoError } from '@/lib/avisos'
import { descargarReporte } from '@/lib/miResumen'
import { useSinBajar } from '@/lib/documentosListos'
import { cn } from '@/lib/utils'

/**
 * Los documentos que se están preparando, como en Deploy Pipeline + Run List de devl: cada uno con
 * sus etapas (en fila → leyendo el cálculo → dibujando → guardando), su reloj y su lugar en la fila;
 * con varios a la vez, apilados con la cuenta de cuántos van en cada estado. Al terminar se quedan
 * con «Descargar» y se van al descargarlos (los que fallaron, con «Reintentar», un rato).
 *
 * El avance lo publica el worker (`REPORTE_PROGRESO`: `progreso` 5/30/60/90 y `paso`); el lugar en
 * la fila lo calcula GET /api/reportes (`lugar_en_fila`). Quien lo usa recarga con esos avisos.
 */
const ETAPAS = [
  { id: 'fila', name: 'En fila', icon: ListOrderedIcon, espera: true },
  { id: 'leer', name: 'Leyendo el cálculo', icon: FileSearchIcon },
  { id: 'dibujar', name: 'Dibujando', icon: PenToolIcon },
  { id: 'guardar', name: 'Guardando', icon: FileTextIcon },
]
const QUEDA_MS = 90_000 // lo que falló sigue a la vista minuto y medio; lo que salió, hasta que se descargue

function etapasDe(r, inicios) {
  // La etapa en curso según el avance del worker: 0 = aún en la fila.
  const p = r.progreso ?? 0
  const k = p === 0 ? 0 : p >= 90 ? 3 : p >= 60 ? 2 : 1
  return ETAPAS.map((e, i) => {
    const status = r.estado === 'listo' || i < k ? 'success' : i > k ? 'queued' : r.estado === 'error' ? 'failed' : 'running'
    const clave = `${r.id}:${e.id}`
    // La fila empieza cuando se PIDIÓ (la hora del servidor): así su reloj es el real y sobrevive a salir,
    // volver o recargar. Antes empezaba cuando esta pantalla lo veía por primera vez y al reabrir el detalle
    // volvía a cero, como si los tiempos estuvieran inventados (reportado).
    if (e.id === 'fila' && r.created_at) inicios.set(clave, Date.parse(r.created_at))
    else if (status === 'running' && !inicios.has(clave)) inicios.set(clave, Date.now())
    const nota = e.id === 'fila' && status === 'running' ? (r.sin_worker ? 'puede tardar' : r.lugar_en_fila ? `lugar ${r.lugar_en_fila}` : undefined) : undefined
    return { ...e, status, startedAt: inicios.get(clave), nota }
  })
}

function lineaDe(r) {
  if (r.estado === 'listo') return `Listo${r.tamano_bytes ? `, ${Math.round(r.tamano_bytes / 1024)} KB` : ''}.`
  if (!r.progreso) {
    // Nadie lo está tomando (el servicio que arma los documentos no responde) o ya lleva un rato en la fila:
    // se dice con franqueza que puede tardar, sin prometer «en un momento». Queda guardado y llega el aviso.
    const espera = r.created_at ? Date.now() - Date.parse(r.created_at) : 0
    if (r.sin_worker || espera > 3 * 60_000) return 'Tu documento puede tardar un tiempo en salir: está guardado en la fila y te avisamos cuando esté listo. Puedes seguir usando la app.'
    const antes = (r.lugar_en_fila ?? 1) - 1
    return antes > 0 ? `Hay ${antes === 1 ? 'un documento' : `${antes} documentos`} antes que el tuyo. Ya casi te toca.` : 'Es el siguiente: empieza en un momento.'
  }
  return `${r.paso ?? 'Trabajando'}…`
}

export function DocumentosEnCurso({ reportes, alCambiar, className }) {
  const inicios = useRef(new Map()).current
  const vistos = useRef(new Map()).current // id → cuándo lo vimos terminar
  const [reintentando, setReintentando] = useState(null)
  const sinBajar = useSinBajar() // listos que aún no se descargan: se quedan
  const ahora = Date.now()
  const lista = (reportes ?? []).filter((r) => {
    if (r.estado === 'generando') { vistos.set(r.id, null); return true }
    if (r.estado === 'listo') return sinBajar.has(r.id) // lo avisa el hub (REPORTE_LISTO) y se quita al descargarlo
    if (!vistos.has(r.id)) return false // terminó antes de verlo aquí: ya está en la lista de siempre
    if (vistos.get(r.id) == null) vistos.set(r.id, ahora)
    return ahora - vistos.get(r.id) < QUEDA_MS
  })
  if (!lista.length) return null

  const cuenta = { fila: 0, trabajando: 0, listo: 0, fallo: 0 }
  for (const r of lista) cuenta[r.estado === 'listo' ? 'listo' : r.estado === 'error' ? 'fallo' : r.progreso ? 'trabajando' : 'fila']++
  const resumen = [cuenta.trabajando && `${cuenta.trabajando} trabajando`, cuenta.fila && `${cuenta.fila} en fila`, cuenta.listo && `${cuenta.listo} ${cuenta.listo === 1 ? 'listo' : 'listos'}`, cuenta.fallo && `${cuenta.fallo} no ${cuenta.fallo === 1 ? 'salió' : 'salieron'}`].filter(Boolean).join(', ')

  const reintentar = async (r) => {
    setReintentando(r.id)
    try {
      await apiFetch(`/api/reportes/proyectos/${r.proyecto_id}`, { method: 'POST', body: JSON.stringify({ tipo: r.tipo, escenario: r.escenario ?? 'ambos', ...(r.zona_numero != null ? { zona: r.zona_numero } : {}), forzar: true }) })
      vistos.delete(r.id)
      alCambiar?.()
    } catch (err) { avisoError(err, 'No se pudo volver a pedir.') } finally { setReintentando(null) }
  }

  return (
    <section aria-label="Documentos en preparación" className={cn('grid gap-2', className)}>
      {lista.length > 1 && (
        <p className="flex flex-wrap items-center gap-x-2 px-1 text-muted-foreground text-xs" aria-live="polite">
          <b className="font-medium text-foreground text-sm">Preparando {lista.length} documentos</b>{resumen}
        </p>
      )}
      {/* Dos columnas solo con VARIOS: uno solo ocupaba media fila en la computadora (reportado). */}
      <div className={cn('grid gap-2', lista.length > 1 && '@3xl:grid-cols-2')}>
        <AnimatePresence initial={false}>
          {lista.map((r) => (
            <motion.div key={r.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }}>
              <DeployPipeline
                stages={etapasDe(r, inicios)}
                titulo={r.titulo ?? 'Tu documento'}
                detalle={[!String(r.titulo ?? '').includes(r.parcela_nombre ?? '\u0000') && r.parcela_nombre, r.zona_numero != null && !String(r.titulo ?? '').includes('zona') && `zona ${r.zona_numero}`, r.tipo === 'tecnico' && 'con el detalle del cálculo'].filter(Boolean).join(', ') || null}
                desde={r.created_at ? Date.parse(r.created_at) : null}
                ahora={lineaDe(r)}
                error={r.error_mensaje}
                onRetry={r.proyecto_vigente === false || reintentando === r.id ? null : () => reintentar(r)}
                etiquetaReintento="Volver a pedirlo"
                listo={{ etiqueta: 'Descargar', icono: <DownloadIcon />, onClick: () => descargarReporte(r.id, r.titulo ?? 'propuesta').catch((err) => avisoError(err, 'No se pudo descargar.')) }}
              />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </section>
  )
}
