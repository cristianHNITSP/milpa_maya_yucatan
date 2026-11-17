import logo from '@/assets/logo-cicy.png'
import { cn } from '@/lib/utils'

/**
 * El logo del CICY (Centro de Investigación Científica de Yucatán), el mismo de los PDF
 * (backend/app/reportes/recursos/logo-cicy.png). Va sobre una placa clara: sus letras azul marino
 * no se leerían sobre el fondo oscuro del tema.
 */
export function LogoCicy({ className, alto = 40 }) {
  return (
    <span className={cn('inline-grid shrink-0 place-items-center rounded-xl bg-white p-1.5 ring-1 ring-black/5', className)}>
      <img src={logo} alt="CICY, Centro de Investigación Científica de Yucatán" style={{ height: alto, width: 'auto' }} decoding="async" />
    </span>
  )
}

/** Logo con su leyenda: «Un proyecto del Centro de Investigación Científica de Yucatán». */
export function FirmaCicy({ className, alto = 40, texto = 'Un proyecto del' }) {
  return (
    <span className={cn('flex items-center gap-3 text-left', className)}>
      <LogoCicy alto={alto} />
      <small className="grid leading-tight text-muted-foreground text-xs">{texto}<b className="font-medium text-foreground/80">Centro de Investigación Científica de Yucatán</b></small>
    </span>
  )
}
