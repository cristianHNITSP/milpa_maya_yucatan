import { useEffect, useRef, useSyncExternalStore } from 'react'
import { apiFetch } from './apiCliente'
import { suscribir } from './hub'
import { traerCandidatosPendientes, usePanelVivo } from './panel'

/**
 * Los numeritos de la navegación (barra y dock del teléfono), reales:
 *   · parcelas: las de la persona (GET /api/auth/me/resumen).
 *   · pendientes: candidatos del catálogo por revisar (solo técnicos), en vivo
 *     por el hub (PANEL_CAMBIO con `producto_candidato`).
 *
 * `useConteosVivos(sesion, tecnico)` va UNA vez (App.jsx) y los mantiene al día;
 * `useConteos()` los lee donde haga falta. `recargarConteos()` tras crear o
 * borrar algo.
 */
let estado = { parcelas: null, pendientes: null }
const oyentes = new Set()
const fijar = (parte) => { estado = { ...estado, ...parte }; oyentes.forEach((f) => f()) }
let tecnicoAhora = false

export async function recargarConteos() {
  const [r, p] = await Promise.all([
    apiFetch('/api/auth/me/resumen').catch(() => null),
    tecnicoAhora ? traerCandidatosPendientes().catch(() => null) : null,
  ])
  fijar({ parcelas: r?.resumen?.find((x) => x.clave === 'parcelas')?.valor ?? estado.parcelas, pendientes: tecnicoAhora ? p ?? estado.pendientes : null })
}

export function useConteos() {
  return useSyncExternalStore((f) => { oyentes.add(f); return () => oyentes.delete(f) }, () => estado)
}

export function useConteosVivos(haySesion, tecnico) {
  // Por usePanelVivo y no suscrito a mano: el hub DESCARTA los avisos que caen en los 3 s
  // siguientes a otro, y sin su segunda mirada el número se quedaba con el de a media ráfaga
  // (reportado: «59 esperan revisión» con la cola en 0 tras 881 descartes seguidos).
  const pronto = useRef(() => {})
  usePanelVivo(['producto_candidato', 'parcela'], () => pronto.current())
  useEffect(() => {
    tecnicoAhora = Boolean(tecnico)
    if (!haySesion) { pronto.current = () => {}; fijar({ parcelas: null, pendientes: null }); return undefined }
    recargarConteos()
    let t = 0
    pronto.current = () => { clearTimeout(t); t = setTimeout(recargarConteos, 400) }
    const quitar = suscribir('PROYECTO_GUARDADO', () => pronto.current())
    const alVolver = () => { if (document.visibilityState === 'visible') pronto.current() }
    document.addEventListener('visibilitychange', alVolver)
    return () => { clearTimeout(t); pronto.current = () => {}; quitar(); document.removeEventListener('visibilitychange', alVolver) }
  }, [haySesion, tecnico])
}
