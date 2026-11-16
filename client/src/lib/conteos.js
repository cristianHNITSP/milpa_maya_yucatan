import { useEffect, useSyncExternalStore } from 'react'
import { apiFetch } from './apiCliente'
import { RECONECTADO, suscribir } from './hub'
import { traerCandidatosPendientes } from './panel'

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
  useEffect(() => {
    tecnicoAhora = Boolean(tecnico)
    if (!haySesion) { fijar({ parcelas: null, pendientes: null }); return undefined }
    recargarConteos()
    let t = 0
    const pronto = () => { clearTimeout(t); t = setTimeout(recargarConteos, 400) }
    const quitar = [
      suscribir('PROYECTO_GUARDADO', pronto),
      suscribir(RECONECTADO, pronto),
      suscribir('PANEL_CAMBIO', (x) => { if (!x?.tablas || x.tablas.some((n) => n === 'producto_candidato' || n === 'parcela')) pronto() }),
    ]
    const alVolver = () => { if (document.visibilityState === 'visible') pronto() }
    document.addEventListener('visibilitychange', alVolver)
    return () => { clearTimeout(t); quitar.forEach((q) => q()); document.removeEventListener('visibilitychange', alVolver) }
  }, [haySesion, tecnico])
}
