// SIMDES (client): el catálogo de cultivos del mapa viejo, pedido con el cliente de esta app
// (lib/apiCliente). Misma forma: obtenerCatalogos() / onCambioCatalogos(cb) / cargarCatalogos().
import { apiFetch } from '@/lib/apiCliente'

let cultivos = [], metodosRiego = [], metodosNoDisponibles = [], cargando = true, iniciada = false
const oyentes = new Set()
export const obtenerCatalogos = () => ({ cultivos, metodosRiego, metodosNoDisponibles, cargando })
export function onCambioCatalogos(cb) {
  oyentes.add(cb)
  cb(obtenerCatalogos())
  cargarCatalogos()
  return () => oyentes.delete(cb)
}
export async function cargarCatalogos() {
  if (iniciada) return
  iniciada = true
  try {
    const [rc, rr] = await Promise.all([apiFetch('/api/parcelas/cultivos'), apiFetch('/api/parcelas/metodos-riego')])
    cultivos = (rc.cultivos ?? []).map((c) => ({ ...c, kc: c.kc_medio }))
    metodosRiego = rr.metodos_riego ?? []
    metodosNoDisponibles = rr.no_disponibles ?? []
  } catch { iniciada = false } // sin red: se vuelve a pedir la próxima vez
  cargando = false
  oyentes.forEach((cb) => cb(obtenerCatalogos()))
}
