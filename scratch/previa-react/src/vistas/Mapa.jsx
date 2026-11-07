import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowRightIcon, ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, LayersIcon, XIcon, LocateFixedIcon, MinusIcon, PlusIcon } from 'lucide-react'
import { DropletButton } from '@/components/devl/droplet-button'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { cn } from '@/lib/utils'
import { ESTADO_PARCELA, PARCELAS } from '@/simdes/datos'
import { Hojita } from '@/simdes/Hojita'

// Los consejos del mapa (los de la gota de ayuda de la app).
const CONSEJOS = [
  ['Toca una parcela', 'Abajo verás su propuesta: potencia, costo y si ya tiene pozo.'],
  ['¿Una parcela nueva?', 'Toca «Nueva parcela» y marca sus esquinas en el mapa; yo te voy diciendo qué sigue.'],
  ['Las capas', 'Relieve muestra las curvas del terreno y Clima cuánta agua se evapora: con más evaporación, más riego.'],
  ['El punto azul', 'Es el pozo. Si falta, la parcela queda en borrador hasta que lo marques.'],
]
const ESTADOS_PARCELA = [['var(--chart-1)', 'Con propuesta'], ['var(--chart-3)', 'Borrador, sin pozo'], ['var(--agua)', 'Pozo', 'punto']]
const LEYENDA = {
  satelite: { titulo: 'Satélite', items: [...ESTADOS_PARCELA, ['color-mix(in srgb, var(--oro) 55%, var(--card))', 'Camino', 'linea'], ['color-mix(in srgb, var(--agua) 50%, transparent)', 'Cenote', 'punto']] },
  relieve: { titulo: 'Relieve', items: [...ESTADOS_PARCELA, ['color-mix(in srgb, var(--tierra) 60%, transparent)', 'Curva de nivel, cada 2 m', 'linea']] },
  clima: { titulo: 'Clima: evaporación (ET0)', escala: 'linear-gradient(to right, color-mix(in srgb, var(--chart-1) 6%, var(--card)), var(--chart-1))', de: '1,546 mm/año', a: '1,782 mm/año', items: ESTADOS_PARCELA },
}

// Dónde cae cada parcela en el mapa dibujado (de muestra), en coordenadas del lienzo.
const POS = [[230, 210], [700, 420], [470, 110], [930, 230], [1120, 470], [380, 520]]

/**
 * El mapa a pantalla completa: ocupa todo su contenedor, sin encabezado
 * encima. Capas arriba a la izquierda, zoom a la derecha, y la ficha de la
 * parcela elegida abajo (en el teléfono, encima del Dock).
 */
export default function Mapa({ movil, abrirParcela }) {
  const [sel, setSel] = useState(0)
  const [capa, setCapa] = useState('satelite')
  const [zoom, setZoom] = useState(1)
  const caja = useRef(null)
  const p = PARCELAS[sel]
  const [leyenda, setLeyenda] = useState(!movil)
  const [ayuda, setAyuda] = useState(false)
  const [consejo, setConsejo] = useState(0)
  const [ficha, setFicha] = useState(!movil)
  // Como la gota de la app: si te quedas quieto un rato, Hojita ofrece ayuda.
  useEffect(() => { if (movil) return; const t = setTimeout(() => setAyuda(true), 5000); return () => clearTimeout(t) }, [movil])
  return (
    <div ref={caja} className="relative h-full min-h-[480px] overflow-hidden bg-[color-mix(in_srgb,var(--success)_10%,var(--background))]">
      {/* Gesto: el mapa se arrastra con el dedo o el ratón (y rebota en la orilla) */}
      <motion.div drag dragConstraints={caja} dragElastic={0.12} dragTransition={{ bounceStiffness: 300, bounceDamping: 30 }}
        animate={{ scale: zoom }} transition={{ type: 'spring', stiffness: 260, damping: 30 }}
        className="absolute -inset-[18%] cursor-grab touch-none active:cursor-grabbing">
      <svg viewBox="0 0 1400 800" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full" aria-label="Mapa de parcelas">
        {/* Linderos de los terrenos vecinos */}
        {Array.from({ length: 9 }, (_, f) => Array.from({ length: 12 }, (_, k) => {
          const x = k * 122 + (f % 2) * 36 - 30, y = f * 96 - 20, w = 108 + ((f * 3 + k) % 4) * 7, h = 84 + ((f + k) % 3) * 7
          return <path key={`${f}-${k}`} d={`M${x} ${y + 6} L${x + w} ${y} L${x + w - 5} ${y + h} L${x + 5} ${y + h - 5} Z`}
            fill={`color-mix(in srgb, var(--chart-1) ${capa === 'clima' ? ((f + k) % 5) * 6 + 6 : ((f * 5 + k * 3) % 4) * 3 + 5}%, transparent)`}
            stroke="color-mix(in srgb, var(--chart-1) 22%, transparent)" strokeWidth="1" />
        }))}
        <path d="M-20 470 C 300 400, 560 590, 900 480 S 1300 360, 1420 410" fill="none" stroke="color-mix(in srgb, var(--oro) 55%, var(--card))" strokeWidth="13" strokeLinecap="round" />
        <path d="M640 -20 C 670 200, 590 420, 700 820" fill="none" stroke="color-mix(in srgb, var(--oro) 45%, var(--card))" strokeWidth="8" />
        <circle cx="1250" cy="660" r="40" fill="color-mix(in srgb, var(--agua) 50%, transparent)" stroke="var(--agua)" strokeWidth="1.5" />
        <text x="1250" y="722" textAnchor="middle" className="fill-info-foreground text-[15px]">cenote</text>
        {capa === 'relieve' && Array.from({ length: 7 }, (_, k) => <ellipse key={k} cx="760" cy="300" rx={120 + k * 70} ry={70 + k * 42} fill="none" stroke="color-mix(in srgb, var(--tierra) 45%, transparent)" strokeWidth="1.2" />)}
        {PARCELAS.map((q, k) => (
          <g key={q.id} transform={`translate(${POS[k][0]} ${POS[k][1]}) scale(1.35)`} onClick={() => { setSel(k); setFicha(true) }} className="cursor-pointer">
            <path d={q.forma} fill={q.kwp ? 'var(--chart-1)' : 'var(--chart-3)'} fillOpacity={k === sel ? 0.55 : 0.3}
              stroke={q.kwp ? 'var(--chart-1)' : 'var(--chart-3)'} strokeWidth={k === sel ? 3 : 1.6} className="transition-[fill-opacity,stroke-width] duration-200 hover:fill-opacity-50" />
            <circle cx="14" cy="18" r="4" fill="var(--agua)" />
            <circle cx="14" cy="18" r="4" fill="none" stroke="var(--agua)" strokeWidth="2" className="origin-[14px_18px] animate-ping" />
          </g>
        ))}
      </svg>
      </motion.div>

      <div className="absolute top-3 left-3 @3xl:top-4 @3xl:left-4">
        <LiquidSegments size="sm" aria-label="Capa del mapa" value={capa} onValueChange={setCapa}
          className="bg-card/95 shadow-sm" options={[{ value: 'satelite', label: 'Satélite' }, { value: 'relieve', label: 'Relieve' }, { value: 'clima', label: 'Clima' }]} />
      </div>
      <div className="absolute top-3 right-3 grid gap-1.5 @3xl:top-4 @3xl:right-4">
        {/* Hojita vive en la columna de controles (como la gota de ayuda de la app).
            Cuando habla, el globo sale a su lado y ella lo señala. */}
        <div className="relative">
          <Hojita tam={46} animo={ayuda ? 'pensativo' : 'contento'} señala={ayuda ? 'izquierda' : null}
            onClick={() => setAyuda((a) => !a)} className="-mx-[3px] drop-shadow-sm" />
          <AnimatePresence>
            {ayuda && (
              <motion.div role="status" initial={{ opacity: 0, scale: 0.9, x: 8 }} animate={{ opacity: 1, scale: 1, x: 0 }} exit={{ opacity: 0, scale: 0.9, x: 8 }}
                transition={{ type: 'spring', stiffness: 420, damping: 30 }} style={{ transformOrigin: '100% 20px' }}
                className={cn('absolute top-1 right-[54px] z-10 rounded-2xl rounded-tr-[6px] border bg-popover p-3 text-sm shadow-lg/10', movil ? 'w-[min(250px,calc(100vw-96px))]' : 'w-[300px]')}>
                <button type="button" onClick={() => setAyuda(false)} aria-label="Cerrar el consejo de Hojita" className="absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-accent"><XIcon className="size-3.5" /></button>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div key={consejo} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} transition={{ duration: 0.18 }}
                    drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={0.3} onDragEnd={(_, i) => { if (Math.abs(i.offset.x) > 50) setConsejo((c) => (c + (i.offset.x < 0 ? 1 : CONSEJOS.length - 1)) % CONSEJOS.length) }}>
                    <p className="pe-6 font-medium">{CONSEJOS[consejo][0]}</p>
                    <p className="mt-0.5 text-muted-foreground">{CONSEJOS[consejo][1]}</p>
                  </motion.div>
                </AnimatePresence>
                <div className="mt-2 flex items-center gap-1">
                  {CONSEJOS.map((_, k) => <button key={k} type="button" onClick={() => setConsejo(k)} aria-label={`Consejo ${k + 1}`} className="grid size-6 place-items-center"><span className={cn('h-1.5 rounded-full transition-all', k === consejo ? 'w-4 bg-primary' : 'w-1.5 bg-muted-foreground/35')} /></button>)}
                  <button type="button" onClick={() => setConsejo((c) => (c + 1) % CONSEJOS.length)} className="ms-auto flex h-7 items-center gap-1 rounded-full px-2 text-primary text-xs hover:bg-accent">Otro<ChevronRightIcon className="size-3.5" /></button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        {[[PlusIcon, 'Acercar', () => setZoom((z) => Math.min(1.6, z + 0.2))], [MinusIcon, 'Alejar', () => setZoom((z) => Math.max(1, z - 0.2))], [LocateFixedIcon, 'Mi ubicación', () => setZoom(1)]].map(([I, n, f]) => (
          <button key={n} type="button" aria-label={n} onClick={f} className="grid size-10 place-items-center rounded-full border bg-card shadow-sm transition-transform active:scale-90"><I className="size-4" /></button>
        ))}
      </div>

      {/* La leyenda de la capa: siempre a la vista en escritorio, plegable en el teléfono */}
      <div className={cn('absolute z-[5]', movil ? 'top-[56px] left-3' : 'right-4 bottom-4 w-60')}>
        {movil && (
          <button type="button" onClick={() => setLeyenda((l) => !l)} aria-expanded={leyenda}
            className="flex h-9 items-center gap-1.5 rounded-full border bg-card px-3 text-xs shadow-sm"><LayersIcon className="size-3.5" />Leyenda<ChevronDownIcon className={cn('size-3.5 transition-transform', leyenda && 'rotate-180')} /></button>
        )}
        <AnimatePresence initial={false}>
          {leyenda && (
            <motion.div initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.97 }} style={{ transformOrigin: movil ? 'top left' : 'bottom right' }}
              className={cn('rounded-2xl border bg-card/95 p-3 text-xs shadow-lg/5', movil && 'mt-1.5 w-56')}>
              <b className="mb-2 block font-medium text-[13px]">{LEYENDA[capa].titulo}</b>
              {LEYENDA[capa].escala ? (
                <div>
                  <span className="block h-2.5 rounded-full" style={{ background: LEYENDA[capa].escala }} />
                  <span className="mt-1 flex justify-between text-muted-foreground"><span>{LEYENDA[capa].de}</span><span>{LEYENDA[capa].a}</span></span>
                </div>
              ) : null}
              <ul className="mt-1 grid gap-1.5">
                {LEYENDA[capa].items.map(([color, texto, forma]) => (
                  <li key={texto} className="flex items-center gap-2">
                    <span className={cn('shrink-0', forma === 'linea' ? 'h-1 w-4 rounded-full' : forma === 'punto' ? 'size-2.5 rounded-full' : 'size-3 rounded-[3px] border')} style={{ background: color, borderColor: color }} />
                    <span className="text-muted-foreground">{texto}</span>
                  </li>
                ))}
              </ul>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* La parcela elegida. En el teléfono es una barrita que deja ver el mapa:
          se abre tocándola o deslizándola hacia arriba, se cierra deslizándola abajo. */}
      <div className={cn('absolute right-3 left-3 @3xl:right-auto @3xl:left-4 @3xl:w-[340px]', movil ? 'bottom-[92px]' : 'bottom-4')}>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.section key={p.id} layout initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }} style={{ borderRadius: 18 }}
            drag={movil ? 'y' : false} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={0.25}
            onDragEnd={(_, i) => { if (i.offset.y < -30) setFicha(true); if (i.offset.y > 30) setFicha(false) }}
            className="overflow-hidden border bg-card shadow-lg/5 touch-pan-x">
            {movil && !ficha ? (
              <motion.button layout="position" type="button" onClick={() => setFicha(true)} aria-expanded={false} className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left">
                <span className={cn('size-2.5 shrink-0 rounded-full', p.kwp ? 'bg-success' : 'bg-warning')} />
                <span className="min-w-0 flex-1"><b className="block truncate font-medium text-sm">{p.nombre}</b><small className="text-muted-foreground text-xs">{p.kwp ? `${p.kwp} kWp, $${p.costo.toLocaleString('es-MX')}` : 'Sin pozo: sin calcular'}</small></span>
                <ChevronUpIcon className="size-4 text-muted-foreground" />
              </motion.button>
            ) : (
              <motion.div layout="position" className="p-4">
                {movil && <button type="button" onClick={() => setFicha(false)} aria-label="Plegar la ficha" className="mx-auto -mt-1 mb-2 block h-1.5 w-10 rounded-full bg-foreground/20" />}
                <div className="flex items-start justify-between gap-2">
                  <div><h2 className="font-semibold">{p.nombre}</h2><p className="text-muted-foreground text-sm">{p.lugar}, {p.ha} ha de {p.cultivo.toLowerCase()}</p></div>
                  <span className={cn('shrink-0 rounded-full px-2 py-0.5 font-medium text-xs', p.kwp ? 'bg-success/12 text-success-foreground' : 'bg-warning/14 text-warning-foreground')}>{ESTADO_PARCELA[p.estado].label}</span>
                </div>
                <div className="my-3 flex gap-6">
                  <div><small className="text-muted-foreground text-xs">Potencia</small><b className="num block text-lg">{p.kwp ? `${p.kwp} kWp` : 'Sin calcular'}</b></div>
                  <div><small className="text-muted-foreground text-xs">Costo</small><b className="num block text-lg">{p.costo ? `$${p.costo.toLocaleString('es-MX')}` : 'Sin calcular'}</b></div>
                </div>
                <DropletButton tone="neutral" size="sm" className="w-full" onClick={() => abrirParcela(p.id)}>Abrir la parcela <ArrowRightIcon /></DropletButton>
              </motion.div>
            )}
          </motion.section>
        </AnimatePresence>
      </div>
    </div>
  )
}
