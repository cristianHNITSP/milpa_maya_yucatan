import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { CheckIcon, GitCommitHorizontalIcon, LockIcon, SirenIcon } from 'lucide-react'
import { Kbd } from '@/components/coss/kbd'
import { DripTabs } from '@/components/devl/drip-tabs'
import { Sparkline } from '@/components/devl/status-console'
import { cn } from '@/lib/utils'
import { AMBITOS } from '@/lib/panel'

/**
 * Lo de arriba de Auditoría, con la Status Console de devl (status-console.jsx) y datos REALES de
 * la bitácora en vez de su incidente de muestra:
 *   · Ámbitos (sus «servicios»): cada uno con su actividad de 30 días (sparkline), lo de hoy y su
 *     último movimiento; un punto ámbar o rojo si trae avisos o graves. Tocarlo (o 1–6) filtra.
 *   · Lo que pide atención (su «incidente»): los avisos y graves recientes, en línea de tiempo.
 *   · Cambios recientes (sus «deploys»): lo que se movió en el catálogo y en las cuentas.
 */
const ease = [0.23, 1, 0.32, 1]
const hace = new Intl.RelativeTimeFormat('es-MX', { numeric: 'auto' })
const haceCuanto = (ts) => {
  const s = Math.round((ts - Date.now()) / 1000)
  if (s > -45) return 'ahora'
  if (s > -3600) return hace.format(Math.round(s / 60), 'minute')
  if (s > -86400) return hace.format(Math.round(s / 3600), 'hour')
  return hace.format(Math.round(s / 86400), 'day')
}
// En 24 h, como la bitácora de al lado: «11:48 a. m.» se partía en dos renglones en su columna.
const hora = (ts) => new Date(ts).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const NIVEL = { warn: { dot: 'bg-warning', text: 'text-warning-foreground', label: 'Aviso' }, error: { dot: 'bg-destructive', text: 'text-destructive-foreground', label: 'Grave' } }
const PROPIOS = AMBITOS.filter((a) => a.clave !== 'todo')

/** Los 30 días, con cero donde no hubo nada. */
function dias30(lista) {
  const n = new Map((lista ?? []).map((d) => [d.dia, d.n]))
  return Array.from({ length: 30 }, (_, k) => {
    const d = new Date(Date.now() - (29 - k) * 86400000).toISOString().slice(0, 10)
    return n.get(d) ?? 0
  })
}

export function ConsolaBitacora({ conteos, porDia, lineas, ambito, setAmbito, lateral = false }) {
  const lista = lineas ?? []
  const filas = useMemo(() => PROPIOS.map((a) => {
    const suyas = lista.filter((l) => l.service === a.label.toLowerCase())
    const graves = suyas.filter((l) => l.level === 'error').length, avisos = suyas.filter((l) => l.level === 'warn').length
    const serie = dias30(porDia?.[a.clave])
    return { ...a, serie, hoy: serie.at(-1), total: conteos?.[a.clave] ?? 0, ultimo: suyas.at(-1)?.ts, salud: graves ? 'down' : avisos ? 'degraded' : 'operational', graves, avisos }
  }), [lista, porDia, conteos]) // eslint-disable-line react-hooks/exhaustive-deps
  // Cinco, y lo demás en la bitácora (que está al lado): con ocho hacía falta una caja con
  // su propio desplazamiento dentro de una columna que ya se desplaza, y eso es justo lo que
  // se siente mal al rodar la rueda encima: no sabes a cuál de los dos le estás hablando.
  const atencion = lista.filter((l) => l.level === 'warn' || l.level === 'error').slice(-4)
  const cambios = lista.filter((l) => l.service === 'catálogo' || l.service === 'usuarios').slice(-5).reverse()
  const enCalma = atencion.length === 0

  // 1–6 filtran por ámbito; Esc quita el filtro (como el «1–9» de la consola de devl).
  const raiz = useRef(null)
  useEffect(() => {
    const k = (e) => {
      if (e.target.closest?.('input, textarea, [contenteditable]')) return
      const n = Number(e.key)
      if (n >= 1 && n <= PROPIOS.length) setAmbito((x) => (x === PROPIOS[n - 1].clave ? 'todo' : PROPIOS[n - 1].clave))
      else if (e.key === 'Escape' && ambito !== 'todo') setAmbito('todo')
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [ambito, setAmbito])
  const max = Math.max(1, ...filas.flatMap((f) => f.serie))
  // Cuál de los dos se está mirando. Arranca en lo que pide atención: es lo que trae a
  // alguien a esta pantalla; los cambios son para después.
  const [bloque, setBloque] = useState('atencion')

  return (
    <div ref={raiz} className={cn('@container grid grid-cols-[minmax(0,1fr)] gap-3', !lateral && '@4xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]')}>
      {/* Los ámbitos, como los servicios de la consola */}
      <section aria-label="Ámbitos" className={cn('overflow-hidden rounded-xl border bg-card', !lateral && '@4xl:row-span-2')}>
        <div className="flex h-11 items-center justify-between gap-3 border-b px-3">
          <h2 className="font-medium">Ámbitos</h2>
          <span className="flex items-center gap-3 truncate text-muted-foreground text-xs">
            {ambito !== 'todo'
              ? <button type="button" onClick={() => setAmbito('todo')} className="rounded outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">Ver todo <Kbd className="ms-1">Esc</Kbd></button>
              : <span className="hidden @lg:inline"><Kbd>1</Kbd>–<Kbd>{PROPIOS.length}</Kbd>{lateral ? '' : ' para filtrar'}</span>}
            <span className="inline-flex items-center gap-1" title="Nadie puede editar ni borrar la bitácora"><LockIcon className="size-3" />Solo lectura</span>
          </span>
        </div>
        <div aria-hidden className={cn('hidden h-8 items-center gap-4 border-b bg-muted/40 px-3 text-[11px] text-muted-foreground', !lateral && '@xl:flex')}>
          <span className="min-w-0 flex-1">Ámbito</span><span className="w-32 @4xl:w-40">últimos 30 días</span><span className="w-12 text-right">hoy</span><span className="w-16 text-right">en total</span><span className="w-24 text-right">el último</span>
        </div>
        <div role="listbox" aria-label="Ámbitos" className="flex flex-col divide-y">
          {filas.map((f, i) => {
            const on = ambito === f.clave, calma = f.salud === 'operational'
            return (
              <button key={f.clave} type="button" role="option" aria-selected={on} onClick={() => setAmbito((x) => (x === f.clave ? 'todo' : f.clave))}
                className={cn('relative flex min-w-0 items-center gap-3 px-3 text-left', lateral ? 'py-1.5' : 'h-11 gap-4', ' outline-none transition-[background-color,opacity] duration-150 focus-visible:bg-accent/60', on ? 'bg-accent/70' : 'hover:bg-accent/40', ambito !== 'todo' && !on && 'opacity-50')}>
                {on && <motion.span layoutId="ambito-riel" className="absolute inset-y-0 left-0 w-0.5 bg-foreground" transition={{ type: 'spring', stiffness: 520, damping: 42 }} />}
                <span className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="relative flex size-2 shrink-0">
                    {!calma && <span className={cn('absolute inset-0 rounded-full opacity-60 motion-safe:animate-ping', f.salud === 'down' ? 'bg-destructive' : 'bg-warning')} />}
                    <span className={cn('relative size-2 rounded-full', calma ? 'bg-success' : f.salud === 'down' ? 'bg-destructive' : 'bg-warning')} />
                  </span>
                  <span className="grid min-w-0"><span className="truncate font-medium">{f.label}</span>{lateral && <small className="truncate text-muted-foreground text-xs">{f.ultimo ? `el último ${haceCuanto(f.ultimo)}` : `${f.total.toLocaleString('es-MX')} en total`}</small>}</span>
                  {!calma && <span className={cn('shrink-0 text-xs', f.salud === 'down' ? 'text-destructive-foreground' : 'text-warning-foreground')}>{f.graves ? `${f.graves} grave${f.graves > 1 ? 's' : ''}` : `${f.avisos} aviso${f.avisos > 1 ? 's' : ''}`}</span>}
                  {!lateral && <Kbd className="ms-auto hidden @md:inline-flex @xl:hidden @3xl:inline-flex">{i + 1}</Kbd>}
                </span>
                <span className={cn('shrink-0', lateral ? 'w-20' : 'hidden w-32 @xl:block @4xl:w-40')}><Sparkline values={f.serie} health={f.salud} max={max} /></span>
                <span className="w-12 shrink-0 text-right font-medium tabular-nums">{f.hoy.toLocaleString('es-MX')}</span>
                {!lateral && <span className="hidden w-16 shrink-0 text-right text-muted-foreground tabular-nums @md:block">{f.total.toLocaleString('es-MX')}</span>}
                {!lateral && <span className="hidden w-24 shrink-0 truncate text-right text-muted-foreground text-xs @xl:block">{f.ultimo ? haceCuanto(f.ultimo) : '—'}</span>}
              </button>
            )
          })}
        </div>
      </section>

      {/* El incidente y los deploys de la consola, en UN panel. Sueltos no cabían con los
          ámbitos en una pantalla de 1440×900, y la columna sacaba su propia barra de
          desplazamiento al lado de la de la bitácora: dos barras para una sola pantalla.
          Se cambia con las pestañas de gota de devl y cada una lleva su cuenta. */}
      <section aria-label="Movimientos de la bitácora" className="flex min-w-0 flex-col self-start overflow-hidden rounded-xl border bg-card">
        <DripTabs orientation="horizontal" aria-label="Qué mirar de la bitácora" value={bloque} onValueChange={setBloque}
          className="rounded-none border-0 border-b bg-transparent shadow-none"
          items={[
            {
              value: 'atencion',
              icon: enCalma ? <CheckIcon className="size-3.5" /> : <SirenIcon className="size-3.5" />,
              label: <span className="flex items-center gap-1.5">Pide atención<span className={cn('rounded-full px-1.5 text-[11px] tabular-nums', enCalma ? 'bg-success/10 text-success-foreground' : 'bg-warning/12 text-warning-foreground')}>{enCalma ? 'en calma' : atencion.length}</span></span>,
            },
            {
              value: 'cambios',
              icon: <GitCommitHorizontalIcon className="size-3.5" />,
              label: <span className="flex items-center gap-1.5">Cambios<span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums">{cambios.length}</span></span>,
            },
          ]} />
        {bloque === 'atencion' ? (enCalma ? (
          <p className="px-3 pt-1 pb-3 text-muted-foreground text-sm">Ningún acceso fallido, bloqueo ni error. Si pasa algo, aparece aquí primero.</p>
        ) : (
          /* La misma fila que «Cambios»: el texto entero está en la bitácora de al lado, aquí
             basta con qué pasó, de qué ámbito y cuándo. En dos renglones por fila el panel
             no cabía en un portátil de 800 px de alto y la página sacaba su propia barra. */
          <ol className="flex flex-col">
            <AnimatePresence initial={false}>
              {atencion.map((l) => (
                <motion.li key={l.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease }}
                  className="flex items-center gap-3 border-b px-3 py-2 last:border-b-0">
                  <span className={cn('size-2 shrink-0 rounded-full', NIVEL[l.level].dot)} />
                  <span className="min-w-0 flex-1 truncate text-sm" title={`${NIVEL[l.level].label} · ${l.service}: ${l.message}`}>{l.message}</span>
                  <span className={cn('shrink-0 text-xs', NIVEL[l.level].text)}>{l.service}</span>
                  <span className="w-10 shrink-0 text-right text-muted-foreground text-xs tabular-nums">{hora(l.ts)}</span>
                </motion.li>
              ))}
            </AnimatePresence>
          </ol>
        )) : (cambios.length === 0 ? <p className="px-3 py-5 text-center text-muted-foreground text-xs">Nadie ha tocado el catálogo ni las cuentas en la bitácora.</p> : (
          <ul className="flex flex-col">
            {cambios.map((l) => (
              <li key={l.id} className="flex items-center gap-3 border-b px-3 py-2.5 last:border-b-0 hover:bg-accent/40">
                <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full border', l.level === 'error' ? 'border-destructive/40 text-destructive-foreground' : l.level === 'warn' ? 'border-warning/40 text-warning-foreground' : 'border-success/30 text-success-foreground')}><GitCommitHorizontalIcon className="size-3.5" /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm">{l.message}</span><span className="mt-0.5 block text-muted-foreground text-xs">{l.service}</span></span>
                <span className="w-20 shrink-0 text-right text-muted-foreground text-xs tabular-nums">{haceCuanto(l.ts)}</span>
              </li>
            ))}
          </ul>
        ))}
      </section>
    </div>
  )
}
