import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, animate, motion, useMotionValue } from 'motion/react'
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, MapPinIcon, RotateCcwIcon, XIcon } from 'lucide-react'
import { DropletButton } from '@/components/devl/droplet-button'
import { LiquidProgress } from '@/components/devl/liquid-progress'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { cn } from '@/lib/utils'
import { Consejo, Hojita } from '@/simdes/Hojita'
import { CULTIVOS_REALES, PROYECTO_REAL } from '@/simdes/reales'

/**
 * Nueva parcela: los cinco pasos de NuevaParcelaModal.jsx, con sus textos,
 * opciones y reglas (mecates de 20 × 20 m, cultivos de la base, goteo o
 * aspersión, pozo obligatorio por toque o por distancia y rumbo). A pantalla
 * completa: en escritorio el mapa a la izquierda y el paso a la derecha; en
 * el teléfono el mapa arriba y el paso en una hoja que se arrastra. El
 * trazo es el de una parcela REAL (Valladolid) y al guardar se ve su
 * dimensionamiento real.
 */
const PASOS = ['Lo que marcaste', 'Qué siembras', 'Cómo riegas', 'Marca tu pozo', 'Datos de la parcela']
const DISTANCIAS = [
  [15, 'Pegado a la parcela', 'El pozo está en la orilla del terreno o a unos pasos.'],
  [30, 'Cerca', 'Se llega caminando en menos de un minuto, sin cruzar otro terreno.'],
  [60, 'A media distancia', 'Como una cuadra. Ya se nota el tendido de manguera.'],
  [120, 'Lejos', 'Más de una cuadra. Hace falta bastante manguera y se pierde presión.'],
  [250, 'Muy lejos', 'El pozo está en otro predio o al final del camino.'],
]
const RUMBOS = [['N', 'Norte', 0], ['NE', 'Noreste', 45], ['E', 'Este', 90], ['SE', 'Sureste', 135], ['S', 'Sur', 180], ['SO', 'Suroeste', 225], ['O', 'Oeste', 270], ['NO', 'Noroeste', 315]]
const COLOR = ['var(--oro)', 'var(--agua)', 'var(--tierra)']
const MECATE = 20

// La parcela real, en metros locales (x al este, y al sur).
const GEO = PROYECTO_REAL.geojson
const LAT0 = GEO[0][1], LON0 = Math.min(...GEO.map((p) => p[0])), LATMAX = Math.max(...GEO.map((p) => p[1]))
const enMetros = ([lon, lat]) => [(lon - LON0) * 111320 * Math.cos((LAT0 * Math.PI) / 180), (LATMAX - lat) * 110574]
const POLI = GEO.slice(0, -1).map(enMetros)
const ANCHO = Math.max(...POLI.map((p) => p[0])), ALTO = Math.max(...POLI.map((p) => p[1]))
const PAD = 22
const dentro = ([x, y]) => { let c = false; for (let i = 0, j = POLI.length - 1; i < POLI.length; j = i++) { const [xi, yi] = POLI[i], [xj, yj] = POLI[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c } return c }
// Los mecates: cuadros de 20 m cuyo centro cae dentro del trazo (como la retícula de la app).
const CELDAS = []
for (let y = 0; y < ALTO; y += MECATE) for (let x = 0; x < ANCHO; x += MECATE) {
  const centro = [x + MECATE / 2, y + MECATE / 2]
  if (dentro(centro) || [[x + 4, y + 4], [x + 16, y + 4], [x + 4, y + 16], [x + 16, y + 16]].filter(dentro).length >= 2) CELDAS.push({ id: `${x}-${y}`, x, y })
}
const perimetro = POLI.reduce((a, p, i) => a + Math.hypot(p[0] - POLI[(i + 1) % POLI.length][0], p[1] - POLI[(i + 1) % POLI.length][1]), 0)
const bordeMasCercano = ([x, y]) => {
  let mejor = null
  POLI.forEach((a, i) => {
    const b = POLI[(i + 1) % POLI.length], dx = b[0] - a[0], dy = b[1] - a[1]
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)))
    const q = [a[0] + t * dx, a[1] + t * dy], d = Math.hypot(x - q[0], y - q[1])
    if (!mejor || d < mejor.d) mejor = { q, d }
  })
  return mejor
}

export default function NuevaParcela({ abierta, onCerrar, movil, verPropuesta }) {
  const [paso, setPaso] = useState(1)
  const [dir, setDir] = useState(1)
  const [cultivo, setCultivo] = useState(CULTIVOS_REALES[0].id)
  const [pintadas, setPintadas] = useState({})
  const [riego, setRiego] = useState({})
  const [goteros, setGoteros] = useState('0.75')
  const [pozo, setPozo] = useState(null)
  const [distancia, setDistancia] = useState(null)
  const [nombre, setNombre] = useState('')
  const [calculando, setCalculando] = useState(false)
  const [listo, setListo] = useState(false)
  useEffect(() => { if (!abierta) { setPaso(1); setPintadas({}); setRiego({}); setPozo(null); setDistancia(null); setNombre(''); setCalculando(false); setListo(false) } }, [abierta])
  useEffect(() => {
    if (!abierta) return
    const k = (e) => { if (e.key === 'Escape') onCerrar() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [abierta, onCerrar])

  const usados = [...new Set(Object.values(pintadas))]
  const cuantos = (id) => Object.values(pintadas).filter((v) => v === id).length
  const tubo = pozo ? bordeMasCercano(pozo) : null
  const puede = paso === 1 || (paso === 2 && usados.length > 0) || (paso === 3 && usados.every((u) => riego[u])) || (paso === 4 && pozo) || (paso === 5 && nombre.trim().length > 1)
  const falta = { 2: 'Pinta al menos un cultivo', 3: 'Elige cómo vas a regar', 4: 'Falta marcar tu pozo', 5: 'Ponle un nombre a la parcela' }[paso]
  const ir = (n) => { setDir(n > paso ? 1 : -1); setPaso(n) }
  const guardar = () => { setCalculando(true); setTimeout(() => { setCalculando(false); setListo(true) }, 1600) }
  const ponerPorDistancia = (metros, rumbo) => {
    const r = RUMBOS.find((x) => x[0] === rumbo)
    const ang = (r[2] * Math.PI) / 180
    const desde = [ANCHO / 2 + Math.sin(ang) * (ANCHO / 2), ALTO / 2 - Math.cos(ang) * (ALTO / 2)]
    setPozo([desde[0] + Math.sin(ang) * metros, desde[1] - Math.cos(ang) * metros])
    setDistancia({ metros, rumbo })
  }

  const consejo = {
    1: ['pensativo', `Revisa el área y la forma de tu parcela: ${Math.round(PROYECTO_REAL.area_m2).toLocaleString('es-MX')} m², unos ${(PROYECTO_REAL.area_m2 / 400).toFixed(1)} mecates. Si está bien, sigue para decir qué siembras.`],
    2: usados.length ? ['feliz', '¿Ya repartiste lo que siembras? Sigue cuando termines.'] : ['pensativo', 'Toca un cultivo de abajo y luego toca o arrastra sobre los mecates para pintarlos.'],
    3: usados.every((u) => riego[u]) ? ['feliz', 'El riego está listo. Sigue para marcar tu pozo.'] : ['pensativo', 'Dime cómo riegas cada cultivo: de eso salen la presión, los emisores y la mitad del presupuesto.'],
    4: pozo ? ['feliz', `Pozo marcado: la tubería mide unos ${Math.round(tubo.d)} m hasta la orilla.${distancia ? ' Si sabes dónde está de verdad, toca el mapa y lo muevo.' : ''}`] : ['preocupado', 'Falta tu pozo (obligatorio): toca el mapa donde está. Si no sabes, elige qué tan lejos y hacia qué lado y lo pongo ahí.'],
    5: nombre.trim().length > 1 ? ['feliz', 'Todo listo. Guarda para quedarte con tu parcela y calcular su propuesta.'] : ['pensativo', 'Ponle un nombre a tu parcela (por ejemplo, «Milpa del norte») para poder guardarla.'],
  }[paso]

  const mapa = <Lienzo paso={paso} cultivo={cultivo} pintadas={pintadas} setPintadas={setPintadas} pozo={pozo} tubo={tubo}
    onPozo={(p) => { setPozo(p); setDistancia(null) }} riego={riego} />
  const contenido = listo ? <Resultado nombre={nombre} onCerrar={onCerrar} verPropuesta={verPropuesta} /> : (
    <>
      <Stepper paso={paso} ir={ir} />
      <div className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-5 pb-4 [scrollbar-width:none]">
        <AnimatePresence mode="popLayout" initial={false} custom={dir}>
          <motion.div key={paso} custom={dir} variants={{ e: (d) => ({ x: d * 40, opacity: 0 }), q: { x: 0, opacity: 1 }, s: (d) => ({ x: d * -40, opacity: 0 }) }}
            initial="e" animate="q" exit="s" transition={{ type: 'spring', stiffness: 380, damping: 36 }} className="grid gap-4">
            <h2 className="font-semibold text-2xl tracking-tight">{PASOS[paso - 1]}</h2>
            {paso === 1 && <Paso1 />}
            {paso === 2 && <Paso2 cultivo={cultivo} setCultivo={setCultivo} cuantos={cuantos} limpiar={() => setPintadas({})} />}
            {paso === 3 && <Paso3 usados={usados} riego={riego} setRiego={setRiego} goteros={goteros} setGoteros={setGoteros} />}
            {paso === 4 && <Paso4 distancia={distancia} poner={ponerPorDistancia} />}
            {paso === 5 && <Paso5 nombre={nombre} setNombre={setNombre} usados={usados} cuantos={cuantos} riego={riego} tubo={tubo} />}
            <Consejo animo={consejo[0]}>{consejo[1]}</Consejo>
          </motion.div>
        </AnimatePresence>
      </div>
      <footer className="flex items-center gap-2 border-t bg-background/95 px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        {paso > 1 && <DropletButton tone="neutral" onClick={() => ir(paso - 1)} aria-label="Paso anterior"><ArrowLeftIcon /><span className="max-sm:hidden">Atrás</span></DropletButton>}
        <span className="min-w-0 flex-1 truncate text-muted-foreground text-xs">{!puede && falta}</span>
        {calculando && <LiquidProgress value={null} size="sm" className="w-24" aria-label="Calculando la propuesta" />}
        <DropletButton disabled={!puede || calculando} onClick={() => (paso < 5 ? ir(paso + 1) : guardar())}>
          {calculando ? 'Calculando…' : paso < 5 ? <>Continuar <ArrowRightIcon /></> : <>Guardar <CheckIcon /></>}
        </DropletButton>
      </footer>
    </>
  )

  return (
    <AnimatePresence>
      {abierta && (
        <motion.div key="nueva" className="fixed inset-0 z-50 bg-background" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} transition={{ duration: 0.25 }}
          role="dialog" aria-modal="true" aria-label="Nueva parcela">
          {movil ? <Movil mapa={mapa} onCerrar={onCerrar} paso={paso}>{contenido}</Movil> : (
            <div className="grid h-full grid-cols-[minmax(0,1fr)_440px]">
              <div className="relative min-w-0">
                {mapa}
                <button type="button" onClick={onCerrar} className="absolute top-4 left-4 flex h-10 items-center gap-2 rounded-full border bg-card px-4 text-sm shadow-sm hover:bg-accent"><XIcon className="size-4" />Salir del trazado</button>
              </div>
              <aside className="flex min-h-0 flex-col border-s bg-background pt-5">{contenido}</aside>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** Teléfono: el mapa llena la pantalla y el paso va en una hoja que se arrastra entre dos alturas. */
function Movil({ mapa, children, onCerrar, paso }) {
  const alto = typeof window === 'undefined' ? 700 : window.innerHeight
  const abierta = alto * 0.42, plegada = alto - 190
  const y = useMotionValue(abierta)
  useEffect(() => { animate(y, abierta, { type: 'spring', stiffness: 380, damping: 38 }) }, [paso, abierta, y])
  return (
    <div className="relative h-full overflow-hidden">
      <div className="absolute inset-x-0 top-0" style={{ height: abierta + 26 }}>{mapa}</div>
      <button type="button" onClick={onCerrar} aria-label="Salir del trazado" className="absolute top-[max(12px,env(safe-area-inset-top))] left-3 z-10 grid size-11 place-items-center rounded-full border bg-card shadow-sm"><XIcon className="size-5" /></button>
      <motion.section style={{ y, height: alto - abierta }} drag="y" dragConstraints={{ top: abierta, bottom: plegada }} dragElastic={0.08}
        onDragEnd={(_, i) => animate(y, i.velocity.y > 300 || y.get() > (abierta + plegada) / 2 ? plegada : abierta, { type: 'spring', stiffness: 380, damping: 38 })}
        className="absolute inset-x-0 top-0 flex flex-col rounded-t-[26px] border-t bg-background shadow-[0_-12px_40px_-20px_rgb(0_0_0/0.35)]">
        <span className="mx-auto mt-2 mb-2 h-1.5 w-10 shrink-0 rounded-full bg-foreground/20" />
        {children}
      </motion.section>
    </div>
  )
}

function Stepper({ paso, ir }) {
  // La barra líquida de devl: cada paso la empuja y su frente tiembla al asentarse.
  return (
    <div className="px-5 pb-3">
      <div className="mb-1.5 flex items-center justify-between text-muted-foreground text-xs">
        <span>{PASOS[paso - 1]}</span><span className="tabular-nums">{paso} de 5</span>
      </div>
      <LiquidProgress value={(paso / PASOS.length) * 100} size="sm" aria-label="Avance del trazado" />
      <ol className="mt-1.5 flex gap-1" aria-label="Pasos">
        {PASOS.map((p, k) => (
          <li key={p} className="flex-1">
            <button type="button" disabled={k + 1 > paso} onClick={() => ir(k + 1)} aria-label={`Paso ${k + 1}: ${p}`} aria-current={k + 1 === paso ? 'step' : undefined}
              className="block h-6 w-full rounded-md text-[11px] text-muted-foreground transition-colors enabled:hover:bg-accent disabled:opacity-40">{k + 1}</button>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** El mapa del trazado: la parcela real con sus mecates, lo pintado, el pozo y su tubería. */
function Lienzo({ paso, cultivo, pintadas, setPintadas, pozo, tubo, onPozo, riego }) {
  const ref = useRef(null)
  const pintando = useRef(false)
  const vb = `${-PAD} ${-PAD} ${ANCHO + PAD * 2} ${ALTO + PAD * 2}`
  const aMetros = (e) => {
    const p = ref.current.createSVGPoint(); p.x = e.clientX; p.y = e.clientY
    const q = p.matrixTransform(ref.current.getScreenCTM().inverse())
    return [q.x, q.y]
  }
  const celdaEn = ([x, y]) => CELDAS.find((c) => x >= c.x && x < c.x + MECATE && y >= c.y && y < c.y + MECATE)
  // Pintar: el primer toque decide si pinta o borra; arrastrar sigue igual
  // (se calcula la celda bajo el dedo: en táctil no hay pointerenter).
  const modo = useRef('pinta')
  const tocar = (e, primero) => {
    const c = celdaEn(aMetros(e))
    if (!c) return
    if (primero) modo.current = pintadas[c.id] === cultivo ? 'borra' : 'pinta'
    setPintadas((s) => ({ ...s, [c.id]: modo.current === 'borra' ? undefined : cultivo }))
  }
  const idxColor = (id) => CULTIVOS_REALES.findIndex((c) => c.id === id)
  return (
    <div className="relative size-full overflow-hidden bg-[color-mix(in_srgb,var(--success)_12%,var(--background))]">
      <svg ref={ref} viewBox={vb} preserveAspectRatio="xMidYMid meet" className={cn('size-full touch-none select-none', paso === 4 && 'cursor-crosshair')}
        onPointerDown={(e) => { if (paso === 4) onPozo(aMetros(e)); if (paso === 2) { pintando.current = true; tocar(e, true) } }}
        onPointerMove={(e) => { if (paso === 2 && pintando.current) tocar(e, false) }}
        onPointerUp={() => { pintando.current = false }} onPointerLeave={() => { pintando.current = false }}>
        <defs>
          <pattern id="np-terreno" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-12)"><path d="M0 2.5 H5" stroke="color-mix(in srgb, var(--chart-1) 16%, transparent)" strokeWidth="0.35" /></pattern>
          <clipPath id="np-clip"><polygon points={POLI.map((p) => p.join(',')).join(' ')} /></clipPath>
        </defs>
        <rect x={-PAD * 3} y={-PAD * 3} width={ANCHO + PAD * 6} height={ALTO + PAD * 6} fill="url(#np-terreno)" />
        {/* Los mecates (20 × 20 m), recortados al trazo */}
        <g clipPath="url(#np-clip)">
          {CELDAS.map((c) => {
            const v = pintadas[c.id]
            return (
              <motion.rect key={c.id} x={c.x} y={c.y} width={MECATE} height={MECATE}
                animate={{ fill: v ? COLOR[idxColor(v)] : 'color-mix(in srgb, var(--chart-1) 10%, var(--card))', fillOpacity: v ? 0.75 : 1 }}
                stroke="color-mix(in srgb, var(--chart-1) 45%, transparent)" strokeWidth="1" vectorEffect="non-scaling-stroke" strokeDasharray={paso >= 2 ? undefined : '4 4'}
                className={cn(paso === 2 && 'cursor-pointer')} />
            )
          })}
          {/* Las líneas del riego elegido: cintas (goteo) o círculos (aspersión) */}
          {paso >= 3 && CELDAS.filter((c) => pintadas[c.id] && riego[pintadas[c.id]]).map((c) => riego[pintadas[c.id]] === 'goteo'
            ? [0, 1, 2, 3, 4].map((k) => <line key={`${c.id}-${k}`} x1={c.x} x2={c.x + MECATE} y1={c.y + 2 + k * 4} y2={c.y + 2 + k * 4} stroke="var(--agua)" strokeWidth="1" vectorEffect="non-scaling-stroke" opacity="0.8" />)
            : <circle key={c.id} cx={c.x + MECATE / 2} cy={c.y + MECATE / 2} r={MECATE * 0.55} fill="color-mix(in srgb, var(--agua) 18%, transparent)" stroke="var(--agua)" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
        </g>
        <polygon points={POLI.map((p) => p.join(',')).join(' ')} fill="none" stroke="var(--chart-1)" strokeWidth="3" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {POLI.map((p, i) => <motion.circle key={i} cx={p[0]} cy={p[1]} r="1.6" fill="var(--background)" stroke="var(--chart-1)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.1 * i }} />)}
        {paso === 1 && <text x={ANCHO / 2} y={ALTO + 9} textAnchor="middle" className="fill-foreground text-[3.4px] font-medium">{Math.round(PROYECTO_REAL.area_m2).toLocaleString('es-MX')} m², {Math.round(perimetro)} m de orilla</text>}
        <AnimatePresence>
          {pozo && tubo && (
            <motion.g key="pozo" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <motion.line x1={pozo[0]} y1={pozo[1]} x2={tubo.q[0]} y2={tubo.q[1]} stroke="var(--agua)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeDasharray="6 4" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} />
              <circle cx={pozo[0]} cy={pozo[1]} r="2.6" fill="var(--agua)" stroke="var(--background)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
              <circle cx={pozo[0]} cy={pozo[1]} r="2.6" fill="none" stroke="var(--agua)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" className="origin-center animate-ping [transform-box:fill-box]" />
              <text x={pozo[0]} y={pozo[1] - 5} textAnchor="middle" className="num fill-info-foreground text-[3.6px] font-semibold">pozo, {Math.round(tubo.d)} m de tubería</text>
            </motion.g>
          )}
        </AnimatePresence>
      </svg>
      <div className="pointer-events-none absolute right-4 bottom-4 hidden rounded-full border bg-card/95 px-3 py-1.5 text-xs shadow-sm sm:block">1 mecate = 20 × 20 m</div>
    </div>
  )
}

function Paso1() {
  const p = PROYECTO_REAL
  return (
    <>
      <dl className="grid grid-cols-2 overflow-hidden rounded-2xl border bg-card">
        {[['Área', `${Math.round(p.area_m2).toLocaleString('es-MX')} m²`], ['En mecates', (p.area_m2 / 400).toFixed(1)], ['Hectáreas', p.area_ha.toFixed(2)], ['Orilla', `${Math.round(perimetro)} m`]].map(([e, v]) => (
          <div key={e} className="border-e border-b p-3"><dt className="text-muted-foreground text-xs">{e}</dt><dd className="num font-semibold text-lg">{v}</dd></div>
        ))}
      </dl>
      <p className="text-muted-foreground text-sm">Marcaste {POLI.length} esquinas en {p.municipio}. ¿Quedó mal alguna? Vuelve al mapa y muévela antes de seguir.</p>
      <button type="button" className="flex h-10 items-center justify-center gap-2 rounded-xl border text-sm hover:bg-accent"><RotateCcwIcon className="size-4" />Rehacer el trazo</button>
    </>
  )
}

function Paso2({ cultivo, setCultivo, cuantos, limpiar }) {
  return (
    <>
      <p className="text-muted-foreground text-sm">Elige un cultivo y pinta sus mecates en el mapa: toca uno o arrastra sobre varios. Tocar uno pintado lo borra.</p>
      <div className="grid gap-2">
        {CULTIVOS_REALES.map((c, k) => (
          <button key={c.id} type="button" onClick={() => setCultivo(c.id)} aria-pressed={cultivo === c.id}
            className={cn('flex items-center gap-3 rounded-2xl border p-3 text-left transition-colors', cultivo === c.id ? 'border-primary bg-primary/6 ring-1 ring-primary' : 'bg-card hover:bg-accent')}>
            <span className="size-8 shrink-0 rounded-lg" style={{ background: COLOR[k] }} />
            <span className="min-w-0 flex-1"><b className="block font-medium text-sm">{c.nombre}</b><small className="text-muted-foreground text-xs">Ciclo de {c.ciclo} días, raíz a {c.raiz} m</small></span>
            <span className="num text-sm">{cuantos(c.id)} <small className="text-muted-foreground">mec.</small></span>
          </button>
        ))}
      </div>
      <button type="button" onClick={limpiar} className="justify-self-start text-muted-foreground text-xs underline-offset-2 hover:underline">Borrar lo pintado</button>
    </>
  )
}

function Paso3({ usados, riego, setRiego, goteros, setGoteros }) {
  const hayGoteo = usados.some((u) => riego[u] === 'goteo')
  return (
    <>
      <p className="text-muted-foreground text-sm">El riego entra al cálculo: de él salen la presión, los emisores y la mitad del presupuesto.</p>
      {usados.map((u) => {
        const c = CULTIVOS_REALES.find((x) => x.id === u)
        return (
          <div key={u} className="rounded-2xl border bg-card p-3">
            <b className="mb-2 block font-medium text-sm">{c.nombre}</b>
            <LiquidSegments fullWidth size="sm" aria-label={`Cómo riegas ${c.nombre}`} value={riego[u] ?? ''} onValueChange={(v) => setRiego((r) => ({ ...r, [u]: v }))}
              options={[{ value: 'goteo', label: 'Goteo' }, { value: 'aspersion', label: 'Aspersión' }]} />
          </div>
        )
      })}
      <AnimatePresence>
        {hayGoteo && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="rounded-2xl border bg-card p-3">
              <b className="mb-2 block font-medium text-sm">Cada cuánto van las líneas de cinta</b>
              <LiquidSegments fullWidth size="sm" aria-label="Separación de las cintas" value={goteros} onValueChange={setGoteros}
                options={[{ value: '0.5', label: '0.50 m' }, { value: '0.75', label: '0.75 m' }, { value: '1', label: '1.00 m' }]} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <details className="group rounded-2xl border bg-card p-3 text-sm">
        <summary className="cursor-pointer list-none font-medium">¿Goteo o aspersión? Ver la diferencia</summary>
        <p className="mt-2 text-muted-foreground">El goteo deja el agua al pie de la planta: gasta menos y pide menos presión, pero lleva metros de cinta. La aspersión moja todo el mecate como lluvia: menos material, más presión y más agua.</p>
      </details>
    </>
  )
}

function Paso4({ distancia, poner }) {
  const [metros, setMetros] = useState(distancia?.metros ?? null)
  const [rumbo, setRumbo] = useState(distancia?.rumbo ?? null)
  const elegir = (m, r) => { setMetros(m); setRumbo(r); if (m && r) poner(m, r) }
  return (
    <>
      <p className="text-muted-foreground text-sm">Toca el mapa donde está tu pozo. La tubería se mide desde ahí hasta la orilla más cercana.</p>
      <section className="rounded-2xl border bg-card p-3">
        <b className="block font-medium text-sm">¿No sabes dónde marcarlo?</b>
        <small className="text-muted-foreground text-xs">Elige qué tan lejos y hacia qué lado, y lo ponemos ahí.</small>
        <div className="mt-3 grid gap-1.5">
          {DISTANCIAS.map(([m, e, pista]) => (
            <button key={m} type="button" onClick={() => elegir(m, rumbo)} aria-pressed={metros === m}
              className={cn('flex items-start gap-3 rounded-xl border px-3 py-2 text-left transition-colors', metros === m ? 'border-primary bg-primary/6' : 'hover:bg-accent')}>
              <span className="num w-12 shrink-0 pt-0.5 text-muted-foreground text-xs">{m} m</span>
              <span className="min-w-0"><b className="block font-medium text-sm">{e}</b><small className="text-muted-foreground text-xs">{pista}</small></span>
            </button>
          ))}
        </div>
        <div className="mx-auto mt-4 grid w-fit grid-cols-3 gap-1.5" role="radiogroup" aria-label="Hacia qué lado está el pozo">
          {['NO', 'N', 'NE', 'O', null, 'E', 'SO', 'S', 'SE'].map((r, i) => r ? (
            <button key={r} type="button" role="radio" aria-checked={rumbo === r} onClick={() => elegir(metros, r)} aria-label={RUMBOS.find((x) => x[0] === r)[1]}
              className={cn('grid size-12 place-items-center rounded-xl border font-medium text-xs transition-colors', rumbo === r ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-accent')}>{r}</button>
          ) : <span key={i} className="grid size-12 place-items-center"><Hojita tam={30} animo={rumbo ? 'feliz' : 'pensativo'} /></span>)}
        </div>
      </section>
    </>
  )
}

function Paso5({ nombre, setNombre, usados, cuantos, riego, tubo }) {
  return (
    <>
      <label className="grid gap-1.5">
        <span className="text-muted-foreground text-xs">Nombre</span>
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Por ejemplo, Parcela del cenote" autoFocus
          className="h-11 rounded-xl border bg-card px-3 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      </label>
      <div className="grid gap-1.5">
        <span className="text-muted-foreground text-xs">Municipio</span>
        <p className="flex h-11 items-center rounded-xl border border-dashed px-3 text-sm">{PROYECTO_REAL.municipio}<small className="ms-auto text-muted-foreground text-xs">por dónde la marcaste</small></p>
      </div>
      <section className="rounded-2xl border bg-card p-3 text-sm">
        <b className="font-medium">Resumen</b>
        <ul className="mt-1.5 grid gap-1 text-muted-foreground">
          {usados.map((u) => { const c = CULTIVOS_REALES.find((x) => x.id === u); return <li key={u}>{c.nombre}: <span className="num text-foreground">{cuantos(u)}</span> mecates, por {riego[u] === 'goteo' ? 'goteo' : 'aspersión'}</li> })}
          {tubo && <li>Pozo a <span className="num text-foreground">{Math.round(tubo.d)} m</span> de la orilla</li>}
        </ul>
      </section>
    </>
  )
}

/** Al guardar: el dimensionamiento REAL que el motor calculó para esta parcela. */
function Resultado({ nombre, onCerrar, verPropuesta }) {
  const p = PROYECTO_REAL
  const cifras = useMemo(() => [['Potencia FV', `${p.potencia_fv_kwp} kWp`], ['Agua al día', `${p.deficit_m3_dia} m³`], ['Carga total', `${p.cdt_m} m`], ['Costo estimado', `$${Math.round(p.costo_total).toLocaleString('es-MX')}`]], [p])
  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pb-5">
      <div className="flex items-center gap-3"><Hojita animo="feliz" tam={56} /><div><p className="text-muted-foreground text-sm">Propuesta lista</p><h2 className="font-semibold text-2xl tracking-tight">{nombre}</h2></div></div>
      <dl className="grid grid-cols-2 overflow-hidden rounded-2xl border bg-card">
        {cifras.map(([e, v], i) => (
          <motion.div key={e} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 + i * 0.08 }} className="border-e border-b p-3.5">
            <dt className="text-muted-foreground text-xs">{e}</dt><dd className="num font-semibold text-xl">{v}</dd>
          </motion.div>
        ))}
      </dl>
      <p className="text-muted-foreground text-sm">Son los números que calculó el motor de SIMDES para esta misma parcela de {p.municipio} (proyecto {p.id} de la base): pozo a {p.pozo_m} m, sol de {p.hsp} h al día y ± ${Math.round(p.sigma).toLocaleString('es-MX')} de incertidumbre en el costo.</p>
      <div className="mt-auto flex gap-2">
        <DropletButton tone="neutral" onClick={onCerrar}>Cerrar</DropletButton>
        <DropletButton className="flex-1" onClick={() => { onCerrar(); verPropuesta?.() }}><MapPinIcon /> Ver la propuesta completa</DropletButton>
      </div>
    </motion.div>
  )
}
