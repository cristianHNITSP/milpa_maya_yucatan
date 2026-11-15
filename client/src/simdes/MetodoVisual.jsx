import { motion, useReducedMotion } from 'motion/react'
import { CreditGauge } from '@/components/devl/credit-gauge'
import { DropletsIcon } from 'lucide-react'
import { Dato } from './FichaVisual'
import { Brillo, Sombra, useMateriales } from './materiales'

/**
 * Un método de riego dibujado y trabajando: el aspersor rocía, la cinta gotea, el
 * microaspersor moja de cerca, la manguera a mano. De cada 20 gotas, las que llegan a la
 * planta son el aprovechamiento (las demás se van con el viento o se evaporan) y cambian
 * en cuanto se cambia el número. Abajo, la presión que necesita repartida en la barra de
 * credit-gauge (devl): el emisor, el filtro y la distribución, y su suma.
 */
const GOTAS = 20
const n = (v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.')))

function Gotas({ aprovecha, origen, alcance, cae = 150, reduce }) {
  // Las primeras `buenas` caen sobre las plantas; el resto se va de lado y se desvanece.
  const buenas = Math.round(Math.min(1, Math.max(0, aprovecha ?? 0)) * GOTAS)
  return Array.from({ length: GOTAS }, (_, k) => {
    const buena = k < buenas
    const lado = (k % 2 ? 1 : -1) * (0.25 + ((k * 37) % 70) / 100)
    const x = origen[0] + lado * alcance * (buena ? 1 : 1.35)
    const y = buena ? cae : cae - 46 - ((k * 13) % 30)
    return (
      <motion.circle key={k} r={buena ? 2.4 : 2} fill={buena ? 'color-mix(in srgb, var(--agua) 85%, white)' : 'color-mix(in srgb, var(--foreground) 30%, var(--background))'} stroke={buena ? 'var(--agua)' : 'none'} strokeWidth="0.6"
        initial={false}
        animate={reduce ? { cx: x, cy: y, opacity: 1 } : { cx: [origen[0], x], cy: [origen[1], y], opacity: buena ? [0, 1, 1, 0] : [0, 0.8, 0] }}
        transition={reduce ? { duration: 0 } : { duration: 1.6, repeat: Infinity, delay: (k % 10) * 0.16, ease: 'easeOut' }} />
    )
  })
}

/** Una mata con el material de Hojita: tallo, hojas con su degradado y su brillo, y su sombra. */
function Mata({ x, m }) {
  return (
    <g transform={`translate(${x} 150)`}>
      <Sombra m={m} cx={0} cy={1} rx={14} ry={2.2} />
      <path d="M0 0 C0.5 -8 -0.5 -16 0 -24" stroke={m.url('hoja')} strokeWidth="2.6" fill="none" strokeLinecap="round" />
      <path d="M0 -8 C-6 -10 -13 -16 -15 -24 C-8 -22 -3 -16 0 -11 Z" fill={m.url('hoja')} />
      <path d="M0 -14 C6 -16 13 -22 15 -30 C8 -28 3 -22 0 -17 Z" fill={m.url('hoja')} />
      <path d="M-12 -21 C-9 -17 -5 -14 -1.5 -12" stroke="white" strokeOpacity="0.35" strokeWidth="0.8" fill="none" />
      <path d="M12 -27 C9 -23 5 -20 1.5 -18" stroke="white" strokeOpacity="0.35" strokeWidth="0.8" fill="none" />
    </g>
  )
}

export function MetodoVisual({ campos, valores, setValores, errores }) {
  const reduce = useReducedMotion()
  const m = useMateriales()
  const c = (k) => campos.find((x) => x.clave === k)
  const set = (k, v) => setValores((s) => ({ ...s, [k]: v }))
  const p = { valores, set, errores }
  const clave = String(valores.clave || valores.nombre || '').toLowerCase()
  const tipo = clave.includes('micro') ? 'micro' : clave.includes('goteo') ? 'goteo' : clave.includes('manual') ? 'manual' : 'aspersion'
  const aprovecha = n(valores.aprovechamiento)
  const partes = [['presion_emisor_m', 'Emisor', 'var(--chart-1)'], ['perdida_filtrado_m', 'Filtro', 'var(--chart-3)'], ['perdida_distribucion_m', 'Distribución', 'var(--chart-2)']]
  const suma = partes.reduce((x, [k]) => x + (n(valores[k]) ?? 0), 0)
  const total = n(valores.presion_m)
  const descuadre = total != null && Math.abs(suma - total) > 0.05
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-xl border p-3">
      <div className="relative aspect-[16/9] w-full overflow-hidden rounded-lg bg-muted/40">
        <svg viewBox="0 0 320 180" className="absolute inset-0 size-full" aria-hidden>
          <m.Defs />
          <rect width="320" height="152" fill={m.url('cielo')} />
          <circle cx="40" cy="26" r="28" fill={m.url('halo')} /><circle cx="40" cy="26" r="9" fill={m.url('sol')} />
          <rect y="148" width="320" height="32" fill={m.url('suelo')} />
          {/* las plantas */}
          {[60, 110, 160, 210, 260].map((x) => <Mata key={x} x={x} m={m} />)}
          {tipo === 'aspersion' && (
            <>
              <rect x="158" y="70" width="4" height="80" fill={m.url('tubo')} />
              <rect x="151" y="61" width="18" height="11" rx="3" fill={m.url('metal')} />
              <Brillo x={151} y={61} w={18} h={11} r={2} />
              <Gotas aprovecha={aprovecha} origen={[160, 64]} alcance={135} reduce={reduce} />
            </>
          )}
          {tipo === 'micro' && (
            <>
              {[85, 235].map((x) => <g key={x}><rect x={x - 1.5} y="118" width="3" height="32" fill={m.url('tubo')} /><circle cx={x} cy="116" r="4.5" fill={m.url('metal')} /></g>)}
              <Gotas aprovecha={aprovecha} origen={[85, 116]} alcance={55} reduce={reduce} />
              <Gotas aprovecha={aprovecha} origen={[235, 116]} alcance={55} reduce={reduce} />
            </>
          )}
          {tipo === 'goteo' && (
            <>
              <rect x="10" y="144.5" width="300" height="4" rx="2" fill={m.url('tuboH')} />
              {[60, 110, 160, 210, 260].map((x, k) => (
                <motion.circle key={x} cx={x + 4} r="2.4" className="fill-[var(--agua)]" initial={false}
                  animate={reduce ? { cy: 150 } : { cy: [147, 156], opacity: [1, 0] }} transition={reduce ? { duration: 0 } : { duration: 1.1, repeat: Infinity, delay: k * 0.2 }} />
              ))}
            </>
          )}
          {tipo === 'manual' && (
            <>
              <path d="M300 60 C250 60 230 80 200 96" fill="none" stroke={m.url('tuboH')} strokeWidth="6" strokeLinecap="round" />
              <path d="M300 58 C250 58 232 77 204 92" fill="none" stroke="white" strokeOpacity="0.3" strokeWidth="1.2" strokeLinecap="round" />
              <Gotas aprovecha={aprovecha} origen={[200, 96]} alcance={60} reduce={reduce} />
            </>
          )}
        </svg>
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute top-[4%] left-[2%]"><Dato c={c('aprovechamiento')} {...p} ancho="5ch" etiqueta="Llega a la planta (0 a 1)" /></div>
          <div className="absolute top-[4%] right-[2%] rounded-lg bg-card/90 px-2 py-1 text-xs shadow-xs/5 ring-1 ring-border">
            <span className="flex items-center gap-1 text-muted-foreground"><DropletsIcon className="size-3.5 text-[var(--agua)]" />de cada {GOTAS} gotas</span>
            <b className="font-semibold tabular-nums">{aprovecha == null ? '—' : `${Math.round(aprovecha * GOTAS)} llegan, ${GOTAS - Math.round(aprovecha * GOTAS)} se pierden`}</b>
          </div>
        </div>
      </div>

      {/* La presión que pide: lo que gasta cada parte, sumado */}
      <CreditGauge compacto sinLimite formato={new Intl.NumberFormat('es-MX', { maximumFractionDigits: 2 })} className="max-w-none border-0 px-0 py-0 shadow-none" title={`Presión que pide: ${suma.toLocaleString('es-MX', { maximumFractionDigits: 2 })} m`} unit="m" daily={[]}
        icono={<DropletsIcon className="size-3.5" />}
        categories={partes.map(([k, label, color]) => ({ id: k, label, used: n(valores[k]) ?? 0, color }))} />
      <div className="flex flex-wrap gap-2">
        <Dato c={c('presion_emisor_m')} {...p} sufijo="m" ancho="5ch" etiqueta="Emisor" />
        <Dato c={c('perdida_filtrado_m')} {...p} sufijo="m" ancho="5ch" etiqueta="Se pierde en el filtro" />
        <Dato c={c('perdida_distribucion_m')} {...p} sufijo="m" ancho="5ch" etiqueta="Se pierde en la distribución" />
        <Dato c={c('presion_m')} {...p} sufijo="m" ancho="5ch" etiqueta="Presión total" />
      </div>
      {descuadre && (
        <p className="flex flex-wrap items-center gap-2 rounded-lg bg-warning/10 px-3 py-2 text-xs">
          La presión total ({total} m) no es la suma de las tres ({suma.toLocaleString('es-MX', { maximumFractionDigits: 2 })} m).
          <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={() => set('presion_m', String(Number(suma.toFixed(2))))}>Usar la suma</button>
        </p>
      )}
    </section>
  )
}
