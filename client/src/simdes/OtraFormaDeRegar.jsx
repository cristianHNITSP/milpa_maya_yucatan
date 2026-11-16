import { CheckCircle2Icon, AlertTriangleIcon, LightbulbIcon, ArrowLeftRightIcon } from 'lucide-react'
import { DropletButton } from '@/components/devl/droplet-button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/coss/table'
import { cn } from '@/lib/utils'

/**
 * «Otra forma de regar»: la misma zona por aspersión, a más presión (o con aspersores pesados).
 * El catálogo calcula con el punto BAJO de la ficha de cada aspersor; con muchas piezas chicas y
 * muchos turnos el backend calcula además el punto ALTO (`alternativa_aspersion`) o los cañones
 * (`aspersores_pesados`) y aquí se enseñan lado a lado. Cuándo sale lo decide el backend
 * (umbrales en `calculos.parametro`). Sin marca ni modelo: nombrarlos es recomendar mercancía.
 */
const PSI_POR_M = 1.4219 // la ficha del aspersor habla en psi
const n = (v, d = 0) => Number(v).toLocaleString('es-MX', { maximumFractionDigits: d })
const hay = (v) => v !== null && v !== undefined && !Number.isNaN(Number(v))

const MOTIVOS = {
  turnos: (m) => `${n(m.valor)} turnos; el tope es ${n(m.umbral)}`,
  por_turno: (m) => `${n(m.valor)} abierto${Number(m.valor) === 1 ? '' : 's'} a la vez`,
  por_ha: (m) => `${n(m.valor)} por hectárea; el tope es ${n(m.umbral)}`,
}

/** Lo que cambia, en palabras. Con los números de las dos columnas; si falta uno, esa frase no sale. */
function consejos(normal, otra, variante) {
  const lista = []
  const pct = (a, b) => Math.round(((b - a) / a) * 100)
  if (hay(normal.piezas) && hay(otra.piezas) && otra.piezas !== normal.piezas) {
    lista.push(otra.piezas < normal.piezas
      ? { bien: true, texto: `Irían ${n(otra.piezas)} aspersores en vez de ${n(normal.piezas)}: menos piezas que comprar, mover y mantener, y menos manguera en el terreno.` }
      : { bien: false, texto: `Irían ${n(otra.piezas)} aspersores en vez de ${n(normal.piezas)}.` })
  }
  if (hay(normal.turnos) && hay(otra.turnos) && otra.turnos !== normal.turnos) {
    lista.push(otra.turnos < normal.turnos
      ? { bien: true, texto: `Se riega en ${n(otra.turnos)} turnos en vez de ${n(normal.turnos)}: terminas antes cada día.` }
      : { bien: false, texto: `Se riega en ${n(otra.turnos)} turnos en vez de ${n(normal.turnos)}: el riego del día dura más.` })
  }
  if (hay(normal.cdt_m) && hay(otra.cdt_m) && otra.cdt_m > normal.cdt_m) {
    const paneles = hay(normal.potencia_fv_kwp) && hay(otra.potencia_fv_kwp) ? ` y los paneles de ${n(normal.potencia_fv_kwp, 1)} a ${n(otra.potencia_fv_kwp, 1)} kWp` : ''
    lista.push({ bien: false, texto: `A cambio, cada aspersor pide más presión: la bomba sube de ${n(normal.cdt_m)} a ${n(otra.cdt_m)} m de carga${paneles}.` })
  }
  if (hay(normal.costo_total_mxn) && hay(otra.costo_total_mxn) && normal.costo_total_mxn > 0) {
    const d = otra.costo_total_mxn - normal.costo_total_mxn
    if (Math.abs(d) >= 1) lista.push(d > 0
      ? { bien: false, texto: `Cuesta unos $${n(d)} más (${pct(normal.costo_total_mxn, otra.costo_total_mxn)} % arriba).` }
      : { bien: true, texto: `Cuesta unos $${n(-d)} menos (${-pct(normal.costo_total_mxn, otra.costo_total_mxn)} % abajo).` })
  }
  const masCara = hay(normal.costo_total_mxn) && hay(otra.costo_total_mxn) && otra.costo_total_mxn > normal.costo_total_mxn
  const consejo = variante === 'pesados'
    ? 'Conviene en un terreno grande y abierto, sin viento fuerte, si prefieres muy pocas piezas. Si el viento es común o cuidas el presupuesto, quédate con la de siempre.'
    : (masCara
      ? 'Conviene si prefieres menos aspersores y menos turnos y puedes pagar una bomba mayor. Si cuidas el presupuesto, quédate con la de siempre: tu propuesta actual ya riega bien.'
      : 'Te sale igual o más barato con menos piezas: vale la pena probarla.')
  return { lista, consejo }
}

const FILAS = [
  ['Aspersores', (r) => `${n(r.piezas)}${hay(r.por_ha) ? `, ${n(r.por_ha)} por ha` : ''}`],
  ['Uno cada', (r) => (hay(r.marco_m) ? `${n(r.marco_m, 1)} m` : null)],
  ['Turnos', (r) => (hay(r.turnos) ? `${n(r.turnos)}${hay(r.por_turno) ? `, de ${n(r.por_turno)} a la vez` : ''}` : null)],
  ['Presión de diseño', (r) => (hay(r.presion_emisor_m) ? `${n(r.presion_emisor_m * PSI_POR_M)} psi` : null)],
  ['Carga de la bomba', (r) => (hay(r.cdt_m) ? `${n(r.cdt_m)} m` : null)],
  ['Paneles', (r) => (hay(r.potencia_fv_kwp) ? `${n(r.potencia_fv_kwp, 1)} kWp` : null)],
  ['Costo total', (r) => (!r.hay_bomba ? 'Sin bomba en el catálogo' : (hay(r.costo_total_mxn) ? `$${n(r.costo_total_mxn)}` : null))],
]

const TEXTOS = {
  alta: {
    usando: (z) => `${z ? `Zona ${z}: ` : ''}riegas a más presión`,
    ofrece: (z) => `Otra forma de regar${z ? ` la Zona ${z}` : ''}`,
    notaUsando: 'Elegiste los aspersores a la presión alta de su ficha: llegan más lejos, así que van menos y más separados, pero cada uno pide más agua y la bomba sube.',
    notaOfrece: 'Los mismos aspersores a la presión alta de su ficha llegan más lejos: irían menos y más separados. A cambio cada uno pide más agua, así que la bomba abre menos a la vez y necesita más carga.',
    columna: 'A más presión',
  },
  pesados: {
    usando: (z) => `${z ? `Zona ${z}: ` : ''}riegas con aspersores pesados`,
    ofrece: (z) => `¿Quieres regar más fuerte?${z ? ` Zona ${z}` : ''}`,
    notaUsando: 'Elegiste aspersores pesados (cañones): muy pocos, con mucho alcance y mucha agua cada uno. Se riega uno por turno y la bomba trabaja a más presión.',
    notaOfrece: 'Con aspersores pesados (cañones) irían muy pocos, cada uno mojando un círculo grande. Pide una bomba más fuerte y se riega uno por turno; con viento el riego queda menos parejo. Solo sale cuando tu terreno es lo bastante grande para que su agua caiga en el cultivo.',
    columna: 'Aspersores pesados',
  },
}

export function OtraFormaDeRegar({ alternativa, zona, onElegir, eligiendo = false, variante = 'alta', className }) {
  if (!alternativa?.actual || !alternativa?.otra) return null
  const texto = TEXTOS[variante] ?? TEXTOS.alta
  const usandoAlta = Boolean(alternativa.usando_alta ?? alternativa.usando)
  const { motivos = [], actual, otra } = alternativa
  // Las columnas siempre en el mismo orden (la de siempre a la izquierda); la que está en uso, resaltada.
  const [normal, alta] = usandoAlta ? [otra, actual] : [actual, otra]
  const puedeUsar = Boolean(otra.hay_bomba)
  const { lista, consejo } = consejos(normal, alta, variante)
  const filas = FILAS.map(([etiqueta, valor]) => [etiqueta, valor(normal), valor(alta)]).filter(([, a, b]) => a !== null || b !== null)
  const resalta = (si) => (si ? 'bg-primary/8 font-medium text-foreground' : '')

  return (
    <section aria-labelledby={`otra-forma-${variante}`} className={cn('@container min-w-0 rounded-2xl border bg-card p-4 @xl:p-5', className)}>
      <header className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><ArrowLeftRightIcon className="size-4.5" aria-hidden="true" /></span>
        <div className="min-w-0">
          <h2 id={`otra-forma-${variante}`} className="font-medium text-[15px] leading-snug">{usandoAlta ? texto.usando(zona) : texto.ofrece(zona)}</h2>
          <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{usandoAlta ? texto.notaUsando : texto.notaOfrece}</p>
        </div>
      </header>

      {motivos.length > 0 && (
        <div className="mt-3">
          <p className="mb-1.5 font-medium text-muted-foreground text-xs">Por qué te lo sugerimos</p>
          <div className="flex flex-wrap gap-1.5">
            {motivos.map((m) => <span key={m.motivo} className="rounded-full bg-warning/14 px-2.5 py-1 font-medium text-[13px] text-warning-foreground">{(MOTIVOS[m.motivo] ?? (() => m.motivo))(m)}</span>)}
          </div>
        </div>
      )}

      <Table variant="card" className="mt-3">
        <TableHeader>
          <TableRow>
            <TableHead />
            <TableHead className={cn(!usandoAlta && 'text-foreground')}>La de siempre</TableHead>
            <TableHead className={cn(usandoAlta && 'text-foreground')}>{texto.columna}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filas.map(([etiqueta, a, b]) => (
            <TableRow key={etiqueta}>
              <TableCell className="whitespace-normal text-muted-foreground">{etiqueta}</TableCell>
              <TableCell className={cn('whitespace-normal tabular-nums', resalta(!usandoAlta))}>{a ?? 'Sin dato'}</TableCell>
              <TableCell className={cn('whitespace-normal tabular-nums', resalta(usandoAlta))}>{b ?? 'Sin dato'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {lista.length > 0 && (
        <div className="mt-3">
          <p className="mb-1.5 font-medium text-muted-foreground text-xs">{usandoAlta ? 'Lo que cambió' : 'Si eliges esta'}</p>
          <ul className="grid gap-1.5">
            {lista.map((c) => (
              <li key={c.texto} className={cn('flex items-start gap-2.5 rounded-xl border p-2.5 text-sm', c.bien ? 'border-success/30 bg-success/6' : 'border-warning/30 bg-warning/6')}>
                {c.bien ? <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-success-foreground" aria-hidden="true" /> : <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning-foreground" aria-hidden="true" />}
                <span className="min-w-0">{c.texto}</span>
              </li>
            ))}
          </ul>
          {!usandoAlta && <p className="mt-2.5 flex items-start gap-2 text-muted-foreground text-sm leading-relaxed"><LightbulbIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" /><span>{consejo}</span></p>}
        </div>
      )}
      {!puedeUsar && <p className="mt-3 text-muted-foreground text-xs">Con el catálogo de hoy no hay bomba para esa forma; cuando la haya se podrá elegir.</p>}

      {onElegir && puedeUsar && (
        <div className="mt-4 flex justify-end">
          <DropletButton size="sm" tone={usandoAlta ? 'neutral' : undefined} disabled={eligiendo} onClick={() => onElegir(!usandoAlta)}>
            {eligiendo ? 'Recalculando…' : usandoAlta ? 'Volver a la de siempre y recalcular' : 'Usar esta y recalcular'}
          </DropletButton>
        </div>
      )}
    </section>
  )
}
