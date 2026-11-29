import { Building2Icon, CaseSensitiveIcon, CloudRainIcon, DropletsIcon, Grid3x3Icon, LandPlotIcon, LayersIcon, MountainIcon, MountainSnowIcon, SolarPanelIcon, SquareDashedIcon, StoreIcon, TreesIcon, WavesIcon } from 'lucide-react'
import { LiquidSwitch } from '@/components/devl/liquid-switch'
import { cn } from '@/lib/utils'
import { GRUPOS, grupoEnBase } from './estilo'

// [ícono, título, qué es, color de la capa en el mapa]. El color tiñe la muestra cuando está prendida.
const INFO = {
  parcelas: [LandPlotIcon, 'Mis parcelas', 'Contorno, estado y pozo', 'var(--chart-1)'],
  mecates: [Grid3x3Icon, 'Mecates y cultivos', 'La rejilla y lo sembrado', 'var(--success)'],
  riego: [DropletsIcon, 'Goteo, aspersores y tubería', 'Cintas, radio de cada aspersor y tubería', 'var(--agua)'],
  equipo: [SolarPanelIcon, 'Bomba, paneles y cables', 'El equipo a escala y sus zonas', 'var(--oro)'],
  vegetacion: [TreesIcon, 'Vegetación', 'Altura de las copas; de cerca, árboles en 3D', 'var(--success)'],
  suelo: [LayersIcon, 'Tipo de suelo', 'Rayas: arcilla; puntos: arena', 'var(--tierra)'],
  agua: [WavesIcon, 'Cenotes, lagunas y humedales', 'El agua sobre el relieve', 'var(--agua)'],
  relieve: [MountainIcon, 'Relieve', 'La sombra de lomas y hondonadas', 'var(--tierra)'],
  relieve3d: [MountainSnowIcon, 'Relieve en 3D', 'Al inclinar el mapa; pesa en teléfonos', 'var(--tierra)'],
  edificios: [Building2Icon, 'Edificios en 3D', 'Con su altura, al acercarte a la ciudad', 'var(--foreground)'],
  rotulos: [CaseSensitiveIcon, 'Nombres de lugares', 'Pueblos, colonias y calles', 'var(--foreground)'],
  negocios: [StoreIcon, 'Negocios y tiendas', 'Con la insignia de su giro', 'var(--warning)'],
  limites: [SquareDashedIcon, 'Municipios', 'Sus límites y sus nombres', 'var(--foreground)'],
  cielo: [CloudRainIcon, 'Cielo con nubes y lluvia', 'Se ve al inclinar el mapa', 'var(--info)'],
}
const SECCIONES = [
  ['Tu parcela', ['parcelas', 'mecates', 'riego', 'equipo'], 'Los mecates, el riego y el equipo aparecen al acercarte a una parcela.'],
  ['El terreno', ['vegetacion', 'suelo', 'agua', 'relieve', 'relieve3d', 'edificios']],
  ['Nombres y límites', ['rotulos', 'negocios', 'limites']],
  ['Clima', ['cielo']],
]
// Un grupo nuevo en estilo.js que nadie acomodó aquí no se pierde: va al final.
const SUELTOS = GRUPOS.filter((g) => !SECCIONES.some(([, ids]) => ids.includes(g.id))).map((g) => g.id)
if (SUELTOS.length) SECCIONES.push(['Más', SUELTOS])
const mayuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1)

/**
 * «Qué ver»: los interruptores de lo que va encima de la base, por secciones (como Preferencias). Cada
 * renglón entero se toca (no solo el interruptor), con una muestra del color de la capa que se apaga
 * en gris cuando no se ve. Lo que esta base no deja ver queda deshabilitado y dice por qué.
 */
export function QueVer({ capa, grupos, setGrupos, ocultar = [] }) {
  const poner = (id, v) => setGrupos(v ? [...grupos, id] : grupos.filter((x) => x !== id))
  return (
    <div className="grid gap-4 border-t pt-3">
      {SECCIONES.map(([titulo, ids, pie]) => {
        const lista = ids.filter((id) => !ocultar.includes(id)).map((id) => GRUPOS.find((g) => g.id === id)).filter(Boolean)
        if (!lista.length) return null
        const posibles = lista.filter((g) => grupoEnBase(g, capa))
        const prendidos = posibles.filter((g) => grupos.includes(g.id)).length
        return (
          <section key={titulo} aria-label={titulo}>
            <div className="flex items-baseline justify-between gap-2 px-1 pb-1.5">
              <h3 className="text-muted-foreground text-xs">{titulo}</h3>
              {lista.length > 1 && posibles.length > 0 && <span className="text-[0.6875rem] text-muted-foreground tabular-nums">{prendidos} de {posibles.length}</span>}
            </div>
            <div className="divide-y overflow-hidden rounded-2xl border bg-card">
              {lista.map((g) => {
                const [Icono, nombre, que, color] = INFO[g.id] ?? [LayersIcon, g.label, '', 'var(--foreground)']
                const puede = grupoEnBase(g, capa), visto = puede && grupos.includes(g.id)
                return (
                  <label key={g.id} className={cn('flex min-h-14 items-center gap-3 px-3 py-2.5 transition-colors', puede ? 'cursor-pointer hover:bg-accent/60 active:bg-accent' : 'cursor-not-allowed')}>
                    <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-xl transition-[background-color,color,opacity] duration-200', !visto && 'bg-muted text-muted-foreground', !puede && 'opacity-50')}
                      style={visto ? { background: `color-mix(in srgb, ${color} 15%, transparent)`, color: `color-mix(in srgb, ${color} 78%, var(--foreground))` } : undefined}>
                      <Icono className="size-[1.1rem]" />
                    </span>
                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <span className={cn('font-medium text-sm leading-tight', !puede && 'text-muted-foreground')}>{nombre}</span>
                      <span className="text-muted-foreground text-xs leading-snug">{puede ? que : mayuscula(g.nota ?? 'no en esta base')}</span>
                    </span>
                    <LiquidSwitch size="sm" checked={visto} disabled={!puede} onCheckedChange={(v) => poner(g.id, v)} />
                  </label>
                )
              })}
            </div>
            {pie && <p className="px-1 pt-1.5 text-[0.6875rem] text-muted-foreground leading-snug">{pie}</p>}
          </section>
        )
      })}
    </div>
  )
}
