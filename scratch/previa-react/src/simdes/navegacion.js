import { BarChart3Icon, GaugeIcon, MapIcon, SproutIcon } from 'lucide-react'

// Las secciones de la app real (utils/pestanas.js de SIMDES), con sus mismos nombres.
export const NAV = [
  { titulo: 'Tu trabajo', items: [
    { id: 'mapa', label: 'Mapa', icon: MapIcon },
    { id: 'parcelas', label: 'Mis parcelas', icon: SproutIcon, cuenta: 6 },
    { id: 'resumen', label: 'Mi resumen', icon: GaugeIcon },
  ] },
  { titulo: 'Equipo técnico', items: [
    { id: 'admin', label: 'Administración', icon: BarChart3Icon, cuenta: 193 },
  ] },
]
export const NOMBRE = { mapa: 'Mapa', parcelas: 'Mis parcelas', resumen: 'Mi resumen', admin: 'Administración', perfil: 'Mi perfil', notificaciones: 'Notificaciones', hojita: 'Hojita', 'no-existe': 'No existe' }
export const ORDEN = ['mapa', 'parcelas', 'resumen', 'admin', 'notificaciones', 'perfil']
