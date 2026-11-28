/* Filtro por fechas con calendario: cuántos productos hubo en cada día y hora.
 *
 * Arma dos piezas de devl.dev ya instaladas, sin dibujar nada propio:
 *   - CohortGrid (modo conteo): filas = días, columnas = horas 0 a 23. Tocar una celda filtra esa hora;
 *     tocar el nombre del día filtra el día entero.
 *   - RangeCalendar: rango libre con atajos (Hoy, Ayer, 7 días, 30 días) y el conteo de cada día.
 *
 * Controlado desde fuera: `valor` = { desde, hasta } (ISO 8601, `hasta` exclusivo; '' = sin filtro) y
 * `onCambio` recibe lo mismo. Las horas son las de Mérida (UTC-6, sin horario de verano), igual que el
 * servidor agrupa, así que el filtro no depende de la zona del teléfono. */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { CalendarDaysIcon, CalendarRangeIcon, ChevronDownIcon, XIcon } from 'lucide-react'
import { CohortGrid } from '@/components/devl/cohort-grid'
import { RangeCalendar } from '@/components/devl/range-calendar'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { Popover, PopoverPopup, PopoverTrigger } from '@/components/coss/popover'
import { cn } from '@/lib/utils'

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const DIAS_DE_VENTANA = 60 // lo que se pide una vez; el selector 7/14/30 solo recorta
const OPCIONES_DIAS = [7, 14, 30].map((d) => ({ value: String(d), label: `${d} d` }))
const pad = (n) => String(n).padStart(2, '0')

export const sumaDias = (dia, n) => { const [y, m, d] = dia.split('-').map(Number); const f = new Date(Date.UTC(y, m - 1, d + n)); return `${f.getUTCFullYear()}-${pad(f.getUTCMonth() + 1)}-${pad(f.getUTCDate())}` }
const nombreDia = (dia) => { const [, m, d] = dia.split('-').map(Number); return `${d} ${MESES[m - 1]}` }
const iso = (dia, hora = 0) => `${dia}T${pad(hora)}:00:00-06:00`
const unidades = (n, unidad) => `${n} ${n === 1 ? unidad.replace(/s$/, '') : unidad}`

/** Lo que el filtro elegido significa para la rejilla: una hora, un día entero, o un rango (ninguno de los dos). */
export function lecturaDeValor({ desde, hasta } = {}) {
  if (!desde || !hasta) return null
  const horas = (Date.parse(hasta) - Date.parse(desde)) / 3_600_000
  const dia = desde.slice(0, 10)
  const hora = Number(desde.slice(11, 13))
  if (horas === 1) return { tipo: 'hora', dia, hora, etiqueta: `${nombreDia(dia)}, ${hora} h` }
  if (horas === 24 && hora === 0) return { tipo: 'dia', dia, etiqueta: nombreDia(dia) }
  const ultimo = sumaDias(hasta.slice(0, 10), -1)
  return { tipo: 'rango', etiqueta: `${nombreDia(dia)} a ${nombreDia(ultimo)}` }
}

// Angosto = un mes en el calendario de rango (dos no caben). Se sigue al girar el teléfono.
const ANGOSTO = '(max-width: 40rem)'
const suscribirAngosto = (cb) => { const m = matchMedia(ANGOSTO); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb) }
const useAngosto = () => useSyncExternalStore(suscribirAngosto, () => matchMedia(ANGOSTO).matches, () => false)

function leerMemoria(clave) {
  try { return JSON.parse(localStorage.getItem(clave)) ?? {} } catch { return {} }
}

export function CalendarioHallazgos({ cargar, valor, onCambio, claveMemoria, refresco = '', unidad = 'productos', className }) {
  const llave = `simdes.calendario.${claveMemoria}`
  const [abierto, setAbierto] = useState(() => Boolean(leerMemoria(llave).abierto))
  const [dias, setDias] = useState(() => [7, 14, 30].includes(leerMemoria(llave).dias) ? leerMemoria(llave).dias : 7)
  const [datos, setDatos] = useState(null)
  // El calendario de rango, FLOTANTE (popover) y solo cuando se pide: debajo empujaba la lista.
  const [rango, setRango] = useState(false)
  const angosto = useAngosto()
  const [fallo, setFallo] = useState(false)

  useEffect(() => { try { localStorage.setItem(llave, JSON.stringify({ abierto, dias })) } catch { /* sin almacenamiento: no pasa nada */ } }, [llave, abierto, dias])

  useEffect(() => {
    if (!abierto) return undefined
    let vivo = true
    setFallo(false)
    cargar({ dias: DIAS_DE_VENTANA }).then((d) => vivo && setDatos(d), () => vivo && setFallo(true))
    return () => { vivo = false }
  }, [abierto, cargar, refresco])

  const lectura = lecturaDeValor(valor)
  const elegir = (desde, hasta) => onCambio({ desde, hasta })
  const quitar = () => onCambio({ desde: '', hasta: '' })

  // Filas = los últimos `dias` días terminando hoy (el último día que cubre el servidor), el más reciente arriba.
  const { filas, porDia, hoy } = useMemo(() => {
    if (!datos) return { filas: [], porDia: {}, hoy: null }
    const ultimo = sumaDias(datos.hasta.slice(0, 10), -1)
    const mapa = {}
    for (const c of datos.celdas) (mapa[c.dia] ??= Array(24).fill(0))[c.hora] = c.n
    const lista = Array.from({ length: dias }, (_, i) => sumaDias(ultimo, -i))
    return {
      hoy: ultimo,
      filas: lista.map((dia) => ({ dia, label: nombreDia(dia), size: 0, retained: mapa[dia] ?? Array(24).fill(0) })),
      porDia: Object.fromEntries(Object.entries(mapa).map(([d, h]) => [d, h.reduce((a, b) => a + b, 0)])),
    }
  }, [datos, dias])

  const seleccion = lectura && lectura.tipo !== 'rango' ? { r: filas.findIndex((f) => f.dia === lectura.dia), c: lectura.tipo === 'hora' ? lectura.hora : null } : null

  return (
    <div className={cn('grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2', className)}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-expanded={abierto}
          onClick={() => setAbierto((a) => !a)}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border bg-background px-3 font-medium text-sm outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring @xl:min-h-8"
        >
          <CalendarDaysIcon className="size-4 text-muted-foreground" />
          Por fecha
          <ChevronDownIcon className={cn('size-4 text-muted-foreground transition-transform', abierto && 'rotate-180')} />
        </button>
        {lectura && (
          <span className="inline-flex min-h-11 items-center gap-1 rounded-full bg-muted ps-3 pe-1 text-sm tabular-nums @xl:min-h-8">
            {lectura.etiqueta}
            <button type="button" aria-label={`Quitar el filtro ${lectura.etiqueta}`} onClick={quitar} className="grid size-9 place-items-center rounded-full outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring @xl:size-6">
              <XIcon className="size-3.5" />
            </button>
          </span>
        )}
      </div>

      {abierto && (
        // Compacto: una fila de título y controles, la rejilla densa (24 px por fila, el número en el tooltip)
        // y el rango libre plegado detrás de «Rango». Antes, 14 filas de 40 px más el calendario de dos meses.
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 rounded-xl border bg-card p-3">
          {fallo ? <p className="text-muted-foreground text-sm">No se pudo traer el calendario. Cierra y vuelve a abrir «Por fecha».</p>
            : !datos ? <p className="text-muted-foreground text-sm">Trayendo el calendario</p> : (
              <>
                <CohortGrid
                  count
                  dense
                  className="max-w-none rounded-none border-0 bg-transparent p-0 shadow-none"
                  title="Productos por día y hora"
                  caption={`${unidades(filas.reduce((t, f) => t + (porDia[f.dia] ?? 0), 0), unidad)} en ${dias} días, hora de Mérida. Toca una hora o un día.`}
                  action={(
                    <div className="flex shrink-0 items-center gap-1.5">
                      <LiquidSegments size="sm" aria-label="Cuántos días mostrar" value={String(dias)} onValueChange={(v) => setDias(Number(v))} options={OPCIONES_DIAS} />
                      <Popover open={rango} onOpenChange={setRango}>
                        <PopoverTrigger className={cn('inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-sm outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring @xl:min-h-8', rango && 'bg-accent')}>
                          <CalendarRangeIcon className="size-4 text-muted-foreground" />
                          Rango
                        </PopoverTrigger>
                        <PopoverPopup side="bottom" align="end" sideOffset={6}
                          className="max-w-[calc(100vw-1rem)] [&_[data-slot=popover-viewport]]:p-0" aria-label="Elegir un rango de fechas">
                          <RangeCalendar
                            className="max-w-none border-0 shadow-none"
                            months={angosto ? 1 : 2}
                            showCompare={false}
                            counts={porDia}
                            unit={unidad}
                            today={hoy ? new Date(`${hoy}T12:00:00`) : undefined}
                            defaultValue={lectura ? { from: new Date(`${valor.desde.slice(0, 10)}T12:00:00`), to: new Date(`${lectura.tipo === 'rango' ? sumaDias(valor.hasta.slice(0, 10), -1) : lectura.dia}T12:00:00`) } : undefined}
                            onApply={(r) => { setRango(false); elegir(iso(`${r.from.getFullYear()}-${pad(r.from.getMonth() + 1)}-${pad(r.from.getDate())}`), iso(sumaDias(`${r.to.getFullYear()}-${pad(r.to.getMonth() + 1)}-${pad(r.to.getDate())}`, 1))) }}
                            onCancel={() => setRango(false)}
                          />
                        </PopoverPopup>
                      </Popover>
                    </div>
                  )}
                  cohorts={filas}
                  color="var(--chart-1)"
                  unit={unidad}
                  headLabel="Día"
                  columnLabel={(c) => String(c)}
                  periodName="Hora"
                  cellTitle={(r, c, n) => `${filas[r].label}, ${c} h: ${unidades(n, unidad)}`}
                  selected={seleccion && seleccion.r >= 0 ? seleccion : null}
                  onCell={(r, c) => elegir(iso(filas[r].dia, c), c === 23 ? iso(sumaDias(filas[r].dia, 1)) : iso(filas[r].dia, c + 1))}
                  onRow={(r) => elegir(iso(filas[r].dia), iso(sumaDias(filas[r].dia, 1)))}
                />
              </>
            )}
        </div>
      )}
    </div>
  )
}
