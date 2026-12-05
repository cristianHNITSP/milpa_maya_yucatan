import { ChevronRightIcon, ChevronsUpDownIcon, LogOutIcon, PanelLeftCloseIcon, PanelLeftOpenIcon, Settings2Icon, UserRoundIcon } from 'lucide-react'
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '@/components/coss/menu'
import { Tooltip, TooltipPopup, TooltipProvider, TooltipTrigger } from '@/components/coss/tooltip'
import { Kbd, KbdGroup } from '@/components/coss/kbd'
import { cn } from '@/lib/utils'
import { Sello, Nombre, subtituloDe } from './Marca'
import { NAV } from './navegacion'
import { useAuth, useCuenta } from '@/lib/sesion'
import { useConteos } from '@/lib/conteos'

// Cada fila mide lo mismo y su icono vive en una celda fija de 40 px: así,
// plegada o no, los iconos quedan en la misma columna (antes se movían).
const FILA = 'group/fila relative flex h-10 w-full cursor-pointer items-center rounded-xl text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring'
const CELDA = 'grid size-10 shrink-0 place-items-center'

const ES_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
const TECLAS = 'h-4.5 min-w-4.5 text-[0.625rem]' // el mismo estilo de tecla que el pie de la paleta de comandos
const AtajoPlegar = ({ plegada }) => (
  <span className="flex items-center gap-2">{plegada ? 'Desplegar' : 'Plegar'}
    <Kbd className={TECLAS}>[</Kbd>
    <KbdGroup><Kbd className={TECLAS}>{ES_MAC ? '⌘' : 'Ctrl'}</Kbd><Kbd className={TECLAS}>B</Kbd></KbdGroup>
  </span>
)

function ConGlobo({ plegada, texto, children }) {
  if (!plegada) return children
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipPopup side="right" sideOffset={10}>{texto}</TooltipPopup>
    </Tooltip>
  )
}

/**
 * La barra lateral es parte del panel (no está fuera, sobre el suelo).
 * Arriba la mata y el plegado; en medio la navegación por grupos (la activa,
 * con fondo plano); abajo Preferencias y la cuenta. Preferencias es un
 * SUBMENÚ, como la navegación de Ionic: la barra entera se desliza a la
 * izquierda y entra la página de preferencias con su "‹ Menú" para volver.
 */
export default function Barra({ vista, ir, plegada, onPlegar, sub, setSub }) {
  const { salir, puedeAdministrar, rol, esInvitado } = useAuth()
  const cuenta = useCuenta()
  // Los numeritos son reales (lib/conteos.js): parcelas propias y candidatos por revisar.
  const conteos = useConteos()
  const numero = { parcelas: conteos.parcelas, admin: conteos.pendientes }
  const ocultar = cn('whitespace-nowrap transition-[opacity,translate] duration-200', plegada && 'pointer-events-none -translate-x-1 opacity-0')

  const item = (base) => {
    const n = { ...base, cuenta: numero[base.id] || null }
    const on = vista === n.id
    return (
      <ConGlobo key={n.id} plegada={plegada} texto={n.label}>
        <button type="button" data-guia={`nav-${n.id}`} onClick={() => ir(n.id)} aria-current={on ? 'page' : undefined} aria-label={plegada ? n.label : undefined}
          // Como «First Project» de devl: la activa es un fondo PLANO (sin tarjeta, sombra, filo ni franja en la
          // orilla). El fondo es de cada fila y no viaja: antes una ficha con layoutId viajaba también al plegar
          // o desplegar, y saltaba hasta arriba y regresaba (reportado).
          className={cn(FILA, 'transition-colors', on ? 'bg-sidebar-accent font-medium text-foreground' : 'text-muted-foreground hover:bg-sidebar-accent/70 hover:text-foreground')}>
          <span className={cn(CELDA, 'relative')}>
            {/* Reacciona al pasar (se ladea un poco y crece) y al presionar (se hunde), y vuelve: nada en reposo. */}
            <n.icon className={cn('size-[18px] transition-transform duration-300 group-hover/fila:-rotate-6 group-hover/fila:scale-110 group-active/fila:scale-90 group-active/fila:duration-100 motion-reduce:transition-none', on && 'text-primary')} />
          </span>
          <span className={cn('relative min-w-0 flex-1 truncate', ocultar)}>{n.label}</span>
          {n.cuenta ? <span className={cn('relative me-2.5 rounded-full bg-warning/14 px-1.5 font-medium text-[11px] text-warning-foreground tabular-nums', ocultar)}>{n.cuenta}</span> : null}
          {plegada && n.cuenta ? <span className="absolute top-2 left-7 size-2 rounded-full bg-warning ring-2 ring-[var(--barra)]" /> : null}
        </button>
      </ConGlobo>
    )
  }

  const menu = (
    <div className="absolute inset-0 flex flex-col">
      <nav className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 py-2 [scrollbar-width:thin]" aria-label="Secciones">
        {NAV.filter((g) => puedeAdministrar || g.titulo !== 'Equipo técnico').map((g, k) => (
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
          <button type="button" onClick={() => setSub(!sub)} aria-expanded={sub} className={cn(FILA, 'transition-colors', sub ? 'bg-sidebar-accent font-medium text-foreground' : 'text-muted-foreground hover:bg-sidebar-accent/70 hover:text-foreground')}>
            <span className={cn(CELDA, 'relative')}><Settings2Icon className={cn('size-[18px] transition-transform duration-500 group-hover/fila:rotate-90 group-active/fila:scale-90 motion-reduce:transition-none', sub && 'rotate-90 text-primary')} /></span>
            <span className={cn('relative min-w-0 flex-1', ocultar)}>Preferencias</span>
            <ChevronRightIcon className={cn('relative me-2.5 size-4 transition-transform duration-300', sub && 'rotate-180', ocultar)} />
          </button>
        </ConGlobo>
        <Menu>
          <MenuTrigger className={cn(FILA, 'h-12 transition-colors hover:bg-sidebar-accent/70 data-popup-open:bg-sidebar-accent', vista === 'perfil' && 'bg-sidebar-accent')} aria-label="Tu cuenta">
            <span className={CELDA}><span className="grid size-8 place-items-center rounded-full bg-info/14 font-semibold text-[11px] text-info-foreground">{cuenta.iniciales}</span></span>
            <span className={cn('grid min-w-0 flex-1 leading-tight', ocultar)}><b className="truncate font-medium">{cuenta.nombre}</b><small className="truncate text-muted-foreground text-xs">{cuenta.correo}</small></span>
            <ChevronsUpDownIcon className={cn('me-2.5 size-4 text-muted-foreground', ocultar)} />
          </MenuTrigger>
          <MenuPopup side="top" align="start" className="w-56">
            <MenuItem onClick={() => ir('perfil')}><UserRoundIcon />Mi perfil</MenuItem>
            <MenuItem onClick={() => setSub(true)}><Settings2Icon />Preferencias</MenuItem>
            <MenuSeparator />
            <MenuItem variant="destructive" onClick={salir}><LogOutIcon />Salir</MenuItem>
          </MenuPopup>
        </Menu>
      </div>
    </div>
  )

  return (
    <TooltipProvider delay={250}>
        <div className="flex h-full min-h-0 flex-col [--barra:var(--sidebar)]" style={{ background: 'var(--barra)' }}>
          <div className="flex h-16 shrink-0 items-center px-2">
            <span className={CELDA}><Sello className="size-8" tecnico={puedeAdministrar} /></span>
            <span className={cn('grid min-w-0 flex-1 leading-tight [&>*]:truncate', ocultar)}><Nombre /><small className="text-muted-foreground text-xs">{subtituloDe(esInvitado ? 'invitado' : rol)}</small></span>
            <ConGlobo plegada texto={<AtajoPlegar plegada={plegada} />}>
              <button type="button" onClick={onPlegar} aria-label={plegada ? 'Desplegar barra' : 'Plegar barra'}
                className={cn('group/plegar flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-muted-foreground hover:bg-accent hover:text-foreground', plegada ? 'absolute top-14 left-4 mt-2 hidden' : 'ms-auto')}>
                {plegada ? <PanelLeftOpenIcon className="size-4" /> : <PanelLeftCloseIcon className="size-4" />}
                {/* El atajo a la vista sin pasar el mouse (pedido): discreto, se aviva al señalarlo; el globo da los dos. */}
                {!plegada && <Kbd className={cn(TECLAS, 'opacity-60 transition-opacity group-hover/plegar:opacity-100')}>[</Kbd>}
              </button>
            </ConGlobo>
          </div>
          <div className="relative min-h-0 flex-1 overflow-hidden">
            {menu}
          </div>
          {plegada && (
            <ConGlobo plegada texto={<AtajoPlegar plegada />}>
              <button type="button" onClick={onPlegar} aria-label="Desplegar barra" className="m-2 mt-0 grid h-10 place-items-center rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground">
                <PanelLeftOpenIcon className="size-4" />
              </button>
            </ConGlobo>
          )}
        </div>
    </TooltipProvider>
  )
}
