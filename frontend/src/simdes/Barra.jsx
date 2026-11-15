import { useId } from 'react'
import { LayoutGroup, motion } from 'motion/react'
import { ChevronsUpDownIcon, LogOutIcon, PanelLeftCloseIcon, PanelLeftOpenIcon, Settings2Icon, UserRoundIcon } from 'lucide-react'
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '@/components/coss/menu'
import { Tooltip, TooltipPopup, TooltipProvider, TooltipTrigger } from '@/components/coss/tooltip'
import { cn } from '@/lib/utils'
import { Mata } from './Marca'

const resorte = { type: 'spring', stiffness: 480, damping: 40 }
// Cada fila mide lo mismo y su icono vive en una celda fija de 40 px: así,
// plegada o no, los iconos quedan en la misma columna.
const FILA = 'group/fila relative flex h-10 w-full cursor-pointer items-center rounded-xl text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring'
const CELDA = 'grid size-10 shrink-0 place-items-center'

function ConGlobo({ plegada, texto, children }) {
  if (!plegada) return children
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipPopup side="right" sideOffset={10}>{texto}</TooltipPopup>
    </Tooltip>
  )
}

/** La cara de la cuenta: la foto si la hay, las iniciales si no. */
export function CaraCuenta({ cuenta, className }) {
  return cuenta.foto
    ? <img src={cuenta.foto} alt="" className={cn('rounded-full object-cover', className)} />
    : <span className={cn('grid place-items-center rounded-full bg-info/14 font-semibold text-[11px] text-info-foreground', className)}>{cuenta.iniciales}</span>
}

/**
 * La barra lateral de escritorio. Va sobre el suelo, a la izquierda de la hoja.
 * Arriba la mata y el plegado; en medio las secciones por grupos con un
 * marcador que se desliza; abajo Preferencias y la cuenta.
 *
 * Es de presentación: no sabe de rutas ni de sesión. Quien la monta le pasa
 *   grupos   [{ titulo, items: [{ id, label, icon, activo, onClick, cuenta? }] }]
 *   cuenta   { nombre, correo, iniciales, foto?, activa }
 *   acciones { onPreferencias, onPerfil, onSalir }
 */
export default function Barra({ grupos, cuenta, acciones, plegada, onPlegar, prefsAbiertas }) {
  const grupo = useId()
  const ocultar = cn('whitespace-nowrap transition-[opacity,translate] duration-200', plegada && 'pointer-events-none -translate-x-1 opacity-0')

  const item = (n) => (
    <ConGlobo key={n.id} plegada={plegada} texto={n.label}>
      <button type="button" onClick={n.onClick} aria-current={n.activo ? 'page' : undefined} aria-label={plegada ? n.label : undefined}
        className={cn(FILA, n.activo ? 'text-foreground' : 'text-muted-foreground hover:text-foreground')}>
        {n.activo && <motion.span layoutId="ficha-activa" transition={resorte} className="absolute inset-0 rounded-xl bg-card shadow-xs/5 ring-1 ring-border" />}
        {!n.activo && <span className="absolute inset-0 rounded-xl transition-colors group-hover/fila:bg-accent" />}
        <span className={cn(CELDA, 'relative')}>
          <n.icon className={cn('size-[18px] transition-transform duration-300 group-hover/fila:-rotate-6 group-hover/fila:scale-110', n.activo && 'text-primary')} />
        </span>
        <span className={cn('relative min-w-0 flex-1 truncate', n.activo && 'font-medium', ocultar)}>{n.label}</span>
        {n.cuenta ? <span className={cn('relative me-2.5 rounded-full bg-warning/14 px-1.5 font-medium text-[11px] text-warning-foreground tabular-nums', ocultar)}>{n.cuenta}</span> : null}
      </button>
    </ConGlobo>
  )

  return (
    <TooltipProvider delay={250}>
      <LayoutGroup id={grupo}>
        <div className="flex h-full min-h-0 flex-col">
          <div className="flex h-16 shrink-0 items-center px-2">
            <span className={CELDA}><Mata className="size-8" /></span>
            <span className={cn('grid leading-tight', ocultar)}><b className="font-semibold text-[15px] tracking-tight">SIM<span className="text-primary">DES</span></b><small className="text-muted-foreground text-xs">CICY, riego solar</small></span>
            {!plegada && (
              <button type="button" onClick={onPlegar} aria-label="Plegar barra" title="Plegar ( [ )" className="ms-auto grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground">
                <PanelLeftCloseIcon className="size-4" />
              </button>
            )}
          </div>
          <nav className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 py-2 [scrollbar-width:thin]" aria-label="Secciones">
            {grupos.map((g, k) => (
              <div key={g.titulo} className={cn('flex flex-col gap-0.5', k > 0 && 'mt-3')}>
                <div className="relative flex h-7 items-center px-3">
                  <span className={cn('text-muted-foreground text-xs', ocultar)}>{g.titulo}</span>
                  {plegada && <span className="absolute inset-x-3 top-1/2 h-px bg-border" />}
                </div>
                {g.items.map(item)}
              </div>
            ))}
          </nav>
          <div className="flex flex-col gap-0.5 p-2">
            <ConGlobo plegada={plegada} texto="Preferencias">
              <button type="button" onClick={acciones.onPreferencias} aria-expanded={prefsAbiertas} className={cn(FILA, prefsAbiertas ? 'text-foreground' : 'text-muted-foreground hover:text-foreground')}>
                <span className={cn('absolute inset-0 rounded-xl transition-colors', prefsAbiertas ? 'bg-card shadow-xs/5 ring-1 ring-border' : 'group-hover/fila:bg-accent')} />
                <span className={cn(CELDA, 'relative')}><Settings2Icon className={cn('size-[18px] transition-transform duration-500 group-hover/fila:rotate-90', prefsAbiertas && 'rotate-90 text-primary')} /></span>
                <span className={cn('relative min-w-0 flex-1', prefsAbiertas && 'font-medium', ocultar)}>Preferencias</span>
              </button>
            </ConGlobo>
            <Menu>
              <MenuTrigger className={cn(FILA, 'h-12 hover:bg-accent data-popup-open:bg-accent', cuenta.activa && 'bg-card ring-1 ring-border')} aria-label="Tu cuenta">
                <span className={CELDA}><CaraCuenta cuenta={cuenta} className="size-8" /></span>
                <span className={cn('grid min-w-0 flex-1 leading-tight', ocultar)}><b className="truncate font-medium">{cuenta.nombre}</b><small className="truncate text-muted-foreground text-xs">{cuenta.correo}</small></span>
                <ChevronsUpDownIcon className={cn('me-2.5 size-4 text-muted-foreground', ocultar)} />
              </MenuTrigger>
              <MenuPopup side="top" align="start" className="w-56">
                <MenuItem onClick={acciones.onPerfil}><UserRoundIcon />Mi perfil</MenuItem>
                <MenuItem onClick={acciones.onPreferencias}><Settings2Icon />Preferencias</MenuItem>
                <MenuSeparator />
                <MenuItem variant="destructive" onClick={acciones.onSalir}><LogOutIcon />Salir</MenuItem>
              </MenuPopup>
            </Menu>
          </div>
          {plegada && (
            <button type="button" onClick={onPlegar} aria-label="Desplegar barra" title="Desplegar ( [ )" className="m-2 mt-0 grid h-10 place-items-center rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground">
              <PanelLeftOpenIcon className="size-4" />
            </button>
          )}
        </div>
      </LayoutGroup>
    </TooltipProvider>
  )
}
