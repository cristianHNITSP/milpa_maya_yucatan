import { motion } from 'motion/react'
import { cn } from '@/lib/utils'
import { HAY_WEBGL } from '@/mapa/webgl'
import { BASES, useVista } from '@/mapa/vista'
import { DIMENSIONES } from '@/mapa/clima'
import { QueVer } from '@/mapa/QueVer'

const DIM_CLIMA = ['et0', 'precipitacion', 'irradiacion', 'evaporacion', 'aptitud']

/**
 * «Capas»: la base (Satélite, Relieve, Calles), los datos del estado y «Qué ver». Es UNA sola pieza para el mapa
 * grande y para el asistente de la parcela nueva, y los dos leen y escriben la misma vista compartida
 * (mapa/vista.js): lo que cambias en uno ya está cambiado en el otro. `ocultar`: grupos que ese lugar no usa.
 */
export function PanelCapas({ ocultar = [] }) {
  const [{ capa, datos, grupos }, fijarVista] = useVista()
  const setGrupos = (g) => fijarVista({ grupos: g })
  const alternarDato = (id) => fijarVista({ datos: (ds) => (ds.includes(id) ? ds.filter((x) => x !== id) : [...ds, id]) })
  return (
    <div className="grid gap-3 p-3">
      <div role="radiogroup" aria-label="Mapa base" className="grid grid-cols-3 gap-1.5">
        {BASES.map((b) => (
          <button key={b.value} type="button" role="radio" aria-checked={capa === b.value} onClick={() => fijarVista({ capa: b.value })}
            className={cn('grid gap-1 rounded-xl border p-1.5 text-left transition-[border-color,box-shadow]', capa === b.value ? 'border-primary ring-2 ring-primary/20' : 'hover:border-foreground/20')}>
            <span className="block aspect-[2/1] rounded-lg" style={{ background: b.muestra }} />
            <span className="px-0.5 font-medium text-xs">{b.label}</span>
            <span className="px-0.5 text-[10.5px] text-muted-foreground leading-tight">{b.nota}</span>
          </button>
        ))}
      </div>
      {/* Datos del estado: VARIOS a la vez y sobre cualquier base. El primero que se elige
          se pinta (1); los demás se leen en la tarjeta del punto. El mapa básico no los pinta. */}
      {HAY_WEBGL && <div className="grid gap-2 border-t pt-2.5">
        <div className="flex items-baseline justify-between gap-2"><span className="text-muted-foreground text-xs">Datos del estado</span>
          {datos.length > 0 && <button type="button" onClick={() => fijarVista({ datos: [] })} className="text-primary text-xs hover:underline">Quitar todos</button>}</div>
        {[['Clima', DIMENSIONES.filter((d) => DIM_CLIMA.includes(d.id))], ['Suelo y agua', DIMENSIONES.filter((d) => !DIM_CLIMA.includes(d.id))]].map(([titulo, lista]) => (
          <div key={titulo} className="grid gap-1">
            <span className="text-[11px] text-muted-foreground">{titulo}</span>
            <div className="flex flex-wrap gap-1.5">
              {lista.map((d) => {
                const k = datos.indexOf(d.id)
                return (
                  <motion.button key={d.id} type="button" aria-pressed={k >= 0} onClick={() => alternarDato(d.id)} whileTap={{ scale: 0.92 }} transition={{ type: 'spring', stiffness: 700, damping: 30 }}
                    title={k === 0 ? 'Este se pinta en el mapa' : k > 0 ? 'Se lee en la tarjeta del punto' : undefined}
                    className={cn('flex h-8 items-center gap-1.5 rounded-full px-3 font-medium text-xs transition-colors', k === 0 ? 'bg-primary text-primary-foreground' : k > 0 ? 'bg-primary/14 text-primary ring-1 ring-primary/30' : 'bg-muted text-muted-foreground hover:bg-accent hover:text-foreground')}>
                    <span className="size-2 shrink-0 rounded-full" style={{ background: `linear-gradient(90deg, ${d.stops[1]}, ${d.stops[3]})` }} />
                    {d.corto}
                    {k >= 0 && <span className={cn('grid size-4 place-items-center rounded-full text-[10px] tabular-nums', k === 0 ? 'bg-primary-foreground/20' : 'bg-primary/15')}>{k + 1}</span>}
                  </motion.button>
                )
              })}
            </div>
          </div>
        ))}
        {datos.length > 1 && <p className="text-[11px] text-muted-foreground">En el mapa se pinta el 1; toca un punto para leer los {datos.length}.</p>}
      </div>}
      {HAY_WEBGL && <QueVer capa={capa} grupos={grupos} setGrupos={setGrupos} ocultar={ocultar} />}
    </div>
  )
}
