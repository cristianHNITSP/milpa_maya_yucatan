import { cn } from '@/lib/utils'
import { ScatterChart } from '@/components/charts/scatter-chart'
import { Scatter } from '@/components/charts/scatter'
import { Grid } from '@/components/charts/grid'
import { XAxis } from '@/components/charts/x-axis'
import { YAxis } from '@/components/charts/y-axis'
import { ChartTooltip, TooltipContent } from '@/components/charts/tooltip'

/**
 * El desempeño de un equipo frente al resto del catálogo, con los valores de su ficha
 * (los del formulario, en vivo): arrastrar el punto cambia esos dos datos. Por tipo:
 * la bomba, dónde trabaja (caudal y carga) y con cuántos paneles; el panel, potencia y
 * eficiencia; el controlador, potencia y corriente; el accesorio, diámetro y presión.
 * Abajo, su precio entre los del mismo tipo.
 */
const CONFIG = {
  bombas: { titulo: 'Dónde trabaja', nota: 'Toda la zona sombreada es caudal y carga que alcanza. El tamaño es su potencia.', area: true,
    x: { clave: 'caudal_max_m3h', label: 'Caudal máximo', unidad: 'm³/h', paso: 0.1 }, y: { clave: 'carga_max_m', label: 'Carga máxima', unidad: 'm', paso: 1 }, z: 'potencia_hp' },
  paneles: { titulo: 'Potencia y eficiencia', nota: 'Más arriba, más energía por metro de techo o de terreno. El tamaño es su área.',
    x: { clave: 'potencia_w', label: 'Potencia', unidad: 'W', paso: 5 }, y: { clave: 'eficiencia_pct', label: 'Eficiencia', unidad: '%', paso: 0.1 }, z: 'area_m2' },
  controladores: { titulo: 'Cuánto aguanta', nota: 'Potencia y corriente máximas que entrega a la bomba.',
    x: { clave: 'potencia_max_w', label: 'Potencia máxima', unidad: 'W', paso: 10 }, y: { clave: 'corriente_max_a', label: 'Corriente máxima', unidad: 'A', paso: 0.5 } },
  tuberias: { titulo: 'Diámetro y presión', nota: 'El diámetro interior es el que entra al cálculo de fricción. El tamaño es lo largo del tramo.',
    x: { clave: 'diametro_interior_mm', label: 'Diámetro interior', unidad: 'mm', paso: 0.5 }, y: { clave: 'presion_max_kg_cm2', label: 'Presión máxima', unidad: 'kg/cm²', paso: 0.5 }, z: 'longitud_tramo_m' },
}
const n = (v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.')))
const pesos = (v) => (v == null ? '—' : '$' + Math.round(v).toLocaleString('es-MX'))
const fmt = (v, d = 2) => Number(v).toLocaleString('es-MX', { maximumFractionDigits: d })
const nombre = (x) => `${x.marca ?? ''} ${x.modelo ?? ''}`.trim()

export function DesempenoEquipo({ recurso, valores, catalogo = [], id }) {
  const cfg = CONFIG[recurso]
  if (!cfg) return null
  const otros = catalogo.filter((x) => x.id !== id && x[cfg.x.clave] != null && x[cfg.y.clave] != null)
  const px = n(valores[cfg.x.clave]), py = n(valores[cfg.y.clave])
  const tiene = px != null && py != null
  // bklit: el eje X es de tiempo, así que el número viaja como milisegundos y se dibuja con formatXLabel.
  const datos = [...otros.map((x) => ({ x: x[cfg.x.clave], catalogo: x[cfg.y.clave], nombre: nombre(x) })),
    ...(tiene ? [{ x: px, este: py, nombre: valores.marca ? `${valores.marca} ${valores.modelo ?? ''}`.trim() : 'Éste' }] : [])].sort((a, b) => a.x - b.x)
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-xl border p-3">
      <div>
        <h3 className="font-medium text-sm">{cfg.titulo} frente al catálogo</h3>
        <p className="text-muted-foreground text-xs">{tiene ? `${cfg.y.label} contra ${cfg.x.label.toLowerCase()}: el punto verde es éste; los grises, los otros ${otros.length}. Pasa el puntero para ver cuál es cuál.` : `Cuando tenga ${cfg.x.label.toLowerCase()} y ${cfg.y.label.toLowerCase()}, aquí se ve dónde queda entre los otros ${otros.length}.`}</p>
      </div>
      {otros.length > 1 && (
        <div>
          <p className="mb-1 text-[11px] text-muted-foreground">{cfg.y.label} ({cfg.y.unidad})</p>
          <ScatterChart data={datos} xDataKey="x" aspectRatio="2.2 / 1" margin={{ left: 40, right: 12, top: 10, bottom: 28 }} formatXLabel={(d) => fmt(d.getTime(), 1)}>
            <Grid horizontal numTicksRows={4} />
            <Scatter dataKey="catalogo" fill="var(--muted-foreground)" radius={4} inactiveOpacity={0.4} />
            {tiene && <Scatter dataKey="este" fill="var(--primary)" radius={7} />}
            <YAxis numTicks={4} />
            <XAxis numTicks={5} />
            <ChartTooltip content={({ point }) => (
              <TooltipContent title={point.nombre.length > 26 ? `${point.nombre.slice(0, 25)}…` : point.nombre} rows={[{ color: point.este != null ? 'var(--primary)' : 'var(--muted-foreground)', label: cfg.y.label.split(' ')[0], value: `${fmt(point.este ?? point.catalogo)} ${cfg.y.unidad}` }, { label: cfg.x.label.split(' ')[0], value: `${fmt(point.x)} ${cfg.x.unidad}` }]} />
            )} />
          </ScatterChart>
          <p className="mt-1 text-right text-[11px] text-muted-foreground">{cfg.x.label} ({cfg.x.unidad})</p>
        </div>
      )}
      <PrecioEntreLosDemas precio={n(valores.precio_mxn)} otros={catalogo.filter((x) => x.id !== id)} recurso={recurso} valores={valores} />
    </section>
  )
}

/** Su precio entre los del mismo tipo (y, en paneles, lo que cuesta cada watt). */
function PrecioEntreLosDemas({ precio: p, otros, recurso, valores }) {
  // $0 es «la tienda no dio precio»: ni se compara ni cuenta entre los demás.
  const precio = p > 0 ? p : null
  const precios = otros.map((x) => x.precio_mxn).filter((v) => v > 0)
  if (!precios.length) return null
  if (precio == null) return <p className="rounded-lg border border-dashed px-3 py-2 text-muted-foreground text-sm">Sin precio todavía: captúralo para compararlo con los otros {precios.length}.</p>
  const max = Math.max(precio ?? 0, ...precios) * 1.05
  const masCaros = precios.filter((v) => v > (precio ?? Infinity)).length
  const porW = recurso === 'paneles' && precio && n(valores.potencia_w) ? precio / n(valores.potencia_w) : null
  const porWOtros = recurso === 'paneles' ? otros.filter((x) => x.precio_mxn && x.potencia_w).map((x) => x.precio_mxn / x.potencia_w) : []
  return (
    <div className="grid gap-1.5">
      <p className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{precio == null ? 'Su precio' : masCaros > precios.length / 2 ? `Más barato que ${masCaros} de ${precios.length}` : `Más caro que ${precios.length - masCaros} de ${precios.length}`}</span>
        <span className="tabular-nums">{pesos(precio)}{porW && <span className="ms-2 text-muted-foreground text-xs">{`$${fmt(porW, 2)} por watt${porWOtros.length ? `, la mediana ${fmt([...porWOtros].sort((p, q) => p - q)[Math.floor(porWOtros.length / 2)], 2)}` : ''}`}</span>}</span>
      </p>
      <div className="relative h-7">
        <span className="absolute inset-x-0 top-1/2 h-px bg-border" />
        {precios.map((v, i) => <span key={i} title={pesos(v)} className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-muted-foreground/40" style={{ left: `${(v / max) * 100}%` }} />)}
        {precio != null && <span className={cn('absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-primary shadow transition-[left]')} style={{ left: `${(precio / max) * 100}%` }} />}
      </div>
      <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums"><span>$0</span><span>{pesos(max)}</span></div>
    </div>
  )
}
