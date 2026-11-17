import logo from '@/assets/logo-cicy.png'
import { cn } from '@/lib/utils'

// Dónde se hizo SIMDES (pedido: «fue desarrollada en el CICY, en la Unidad de Energía Renovable; que lleve a
// Google Maps o a sus fuentes»). La búsqueda por nombre, no unas coordenadas a mano: Maps abre la ficha
// de la Unidad, en el Parque Científico Tecnológico de Yucatán.
export const SITIO_CICY = 'https://www.cicy.mx/'
export const MAPA_UER = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('Unidad de Energía Renovable CICY, Parque Científico Tecnológico de Yucatán')}`

/**
 * El logo del CICY (Centro de Investigación Científica de Yucatán), el mismo de los PDF
 * (backend/app/reportes/recursos/logo-cicy.png). Va sobre una placa clara: sus letras azul marino
 * no se leerían sobre el fondo oscuro del tema. Lleva a la página del CICY.
 */
export function LogoCicy({ className, alto = 40 }) {
  return (
    <a href={SITIO_CICY} target="_blank" rel="noreferrer" title="Centro de Investigación Científica de Yucatán (cicy.mx)"
      className={cn('inline-grid shrink-0 place-items-center rounded-xl bg-white p-1.5 ring-1 ring-black/5 outline-none transition-transform focus-visible:ring-2 focus-visible:ring-ring active:scale-95', className)}>
      <img src={logo} alt="CICY, Centro de Investigación Científica de Yucatán" style={{ height: alto, width: 'auto' }} decoding="async" />
    </a>
  )
}

/** Logo con su leyenda: dónde se desarrolló, con la Unidad enlazada a su lugar en Google Maps. */
export function FirmaCicy({ className, alto = 40, texto = 'Desarrollado en la' }) {
  return (
    <span className={cn('flex items-center gap-3 text-left', className)}>
      <LogoCicy alto={alto} />
      <small className="grid leading-tight text-muted-foreground text-xs">
        {texto}
        <a href={MAPA_UER} target="_blank" rel="noreferrer" className="font-medium text-foreground/85 underline decoration-foreground/25 underline-offset-2 hover:decoration-foreground/60">
          Unidad de Energía Renovable
        </a>
        <span>del Centro de Investigación Científica de Yucatán (CICY)</span>
      </small>
    </span>
  )
}
