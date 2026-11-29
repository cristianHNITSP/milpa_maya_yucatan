import { useId } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Brillo, Sombra, useMateriales } from './materiales'
import { cn } from '@/lib/utils'
import { MarcaEstimado, MarcaMotor, SugerenciaEstimada } from './Ficha'
import { aLaVista, ejemploDe, esRequerido, unidadDe } from '@/lib/catalogoCampos'

/**
 * El equipo dibujado, con sus datos escritos SOBRE el dibujo: la bomba en su pozo (cuánto
 * baja, cuánto sube, cuánta agua saca, con cuántos paneles), el panel con sus celdas, el
 * controlador con su entrada y su salida, el tramo de tubo con su diámetro y su presión.
 * Cada dato es un campo en línea. Solo sale lo que `aLaVista` deja (lo que se exige o el cálculo
 * lee en ESTE material o tipo); lo demás va a «Datos adicionales».
 * `CAMPOS_VISUALES[recurso]` dice qué datos viven aquí (el formulario no los repite).
 */
export const CAMPOS_VISUALES = {
  bombas: ['clave', 'marca', 'modelo', 'tipo_bomba', 'alimentacion', 'tipo_motor', 'potencia_hp', 'profundidad_max_m', 'carga_max_m', 'caudal_max_m3h', 'fv_min_kwp', 'fv_max_kwp', 'precio_mxn'],
  paneles: ['marca', 'modelo', 'potencia_w', 'tipo_celda', 'eficiencia_pct', 'num_celdas', 'largo_mm', 'ancho_mm', 'voltaje_mpp_v', 'precio_mxn'],
  controladores: ['marca', 'modelo', 'tipo', 'voltaje_entrada_v', 'voltaje_salida_v', 'potencia_max_w', 'corriente_max_a', 'fases', 'precio_mxn'],
  tuberias: ['marca', 'modelo', 'material', 'diametro_interior_mm', 'diametro_nominal_pulg', 'presion_max_kg_cm2', 'longitud_tramo_m',
    'caudal_lph', 'alcance_m', 'presion_operacion_m', 'traslape', 'precio_mxn'],
}

// La placa (quién lo hace, cómo se llama, cuánto cuesta) siempre va en el dibujo.
const PLACA = ['clave', 'marca', 'modelo', 'precio_mxn']

/** Lo que de verdad sale en el dibujo con estos valores; el formulario no lo repite (`fuera`). */
export const camposVisuales = (recurso, campos, valores) =>
  (CAMPOS_VISUALES[recurso] ?? []).filter((k) => PLACA.includes(k) || aLaVista(campos.find((x) => x.clave === k), valores))

/** Un dato sobre el dibujo: su nombre chico y el valor como campo en línea. */
// `crece`: el dato toma el ancho que pide su texto; si es largo, se queda con el renglón entero.
export function Dato({ c, valores, set, errores, sufijo, ancho = '7ch', etiqueta, className, crece }) {
  const id = useId()
  if (!c) return null
  const v = valores[c.clave] ?? ''
  const err = errores?.[c.clave]
  return (
    <label htmlFor={id} style={crece ? { minWidth: `min(100%, calc(${Math.max(8, String(v).length + 2)}ch + 1.5rem))` } : undefined}
      className={cn('pointer-events-auto grid max-w-full grid-cols-[minmax(0,1fr)] gap-0.5 rounded-lg bg-card/90 px-2 py-1 shadow-xs/5 ring-1 ring-border', crece && 'flex-1', err && 'ring-destructive/50', className)}>
      <span className="text-[10.5px] text-muted-foreground leading-none">{etiqueta ?? c.label.replace(/ \(.*\)$/, '')}{esRequerido(c, valores) && <span className="text-destructive-foreground"> *</span>}</span>
      <span className="flex min-w-0 items-baseline gap-1">
        {c.tipo === 'select' ? (
          // Ancho de su opción más larga, pero nunca más que el renglón (con letra grande se salía).
          <select id={id} value={v} onChange={(e) => set(c.clave, e.target.value)} className="min-w-0 max-w-full truncate bg-transparent font-medium text-sm outline-none">
            <option value="">—</option>
            {v && !c.opciones.some((o) => String(o.valor) === String(v)) && <option value={v}>{v}, no está en la lista</option>}
            {c.opciones.map((o) => <option key={o.valor} value={o.valor}>{o.label}</option>)}
          </select>
        ) : (
          <input id={id} value={v} onChange={(e) => set(c.clave, e.target.value)} inputMode={c.tipo === 'numero' ? 'decimal' : undefined} placeholder={ejemploDe(c) ?? '—'} aria-invalid={Boolean(err) || undefined}
            // Vacía, se ensancha para que el ejemplo se lea entero; con valor vuelve a su ancho.
            style={{ width: crece ? '100%' : v === '' ? `max(${ancho}, ${(ejemploDe(c) ?? '—').length + 1}ch)` : ancho }} className="min-w-0 bg-transparent font-medium text-sm tabular-nums outline-none placeholder:text-muted-foreground/60 focus:underline focus:decoration-primary focus:underline-offset-4" />
        )}
        {(sufijo ?? unidadDe(c, valores)) && <span className="text-muted-foreground text-xs">{unidadDe(c, valores) ?? sufijo}</span>}
      </span>
      <MarcaMotor c={c} valores={valores} />
      <MarcaEstimado clave={c.clave} valores={valores} />
      <SugerenciaEstimada c={c} valores={valores} compacta />
      {err && <span className="text-[10.5px] text-destructive-foreground">{err}</span>}
    </label>
  )
}

export function FichaVisual({ recurso, campos, valores, setValores, errores }) {
  const visibles = camposVisuales(recurso, campos, valores)
  const c = (k) => (visibles.includes(k) ? campos.find((x) => x.clave === k) : null)
  const set = (k, v) => setValores((s) => ({ ...s, [k]: v }))
  const p = { valores, set, errores }
  const sup = valores.tipo_bomba === 'superficie'
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-xl border p-3">
      {/* La placa del equipo: quién lo hace y cómo se llama */}
      <div className="flex flex-wrap gap-2">
        {/* Cada nombre toma lo que pide su texto; uno largo se queda con su renglón en vez de cortarse. */}
        {recurso === 'bombas' && <Dato c={c('clave')} {...p} crece />}
        <Dato c={c('marca')} {...p} crece />
        <Dato c={c('modelo')} {...p} crece />
        <Dato c={c('precio_mxn')} {...p} sufijo="MXN" ancho="9ch" />
      </div>

      {recurso === 'bombas' && (
        <div className="relative aspect-[16/10] w-full overflow-hidden rounded-lg bg-muted/40">
          {/* El pozo en corte: arriba el terreno y los paneles; abajo el agua y la bomba */}
          <EscenaBomba sup={sup} />
          {/* Los datos, en su lugar del dibujo */}
          <div className="pointer-events-none absolute inset-0">
            <div className="absolute top-[31%] left-[2%]"><span className="pointer-events-auto flex gap-1"><Dato c={c('fv_min_kwp')} {...p} ancho="4ch" /><Dato c={c('fv_max_kwp')} {...p} sufijo="kWp" ancho="4ch" /></span></div>
            <div className="absolute top-[3%] right-[2%]"><Dato c={c('caudal_max_m3h')} {...p} sufijo="m³/h" ancho="5ch" /></div>
            <div className="absolute top-[62%] left-[2%]"><Dato c={c('profundidad_max_m')} {...p} sufijo="m" ancho="5ch" etiqueta={sup ? 'Succión máxima' : valores.tipo_bomba ? undefined : 'Profundidad o succión (falta el tipo de bomba)'} /></div>
            <div className="absolute top-[38%] right-[2%]"><Dato c={c('carga_max_m')} {...p} sufijo="m" ancho="5ch" /></div>
          </div>
        </div>
      )}
      {recurso === 'bombas' && (
        // El motor y cómo se alimenta: debajo del dibujo, para no tapar la bomba
        <div className="flex flex-wrap gap-2">
          <Dato c={c('tipo_bomba')} {...p} /><Dato c={c('tipo_motor')} {...p} ancho="14ch" /><Dato c={c('alimentacion')} {...p} ancho="10ch" /><Dato c={c('potencia_hp')} {...p} sufijo="HP" ancho="4ch" />
        </div>
      )}

      {recurso === 'paneles' && (
        <div className="grid items-center gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {/* El panel de frente: sus celdas, y su largo y ancho a los lados */}
          <div className="relative mx-auto aspect-[10/17] w-40">
            <EscenaPanel />
          </div>
          <div className="flex flex-wrap content-center gap-2">
            <Dato c={c('potencia_w')} {...p} sufijo="W" ancho="5ch" />
            <Dato c={c('eficiencia_pct')} {...p} sufijo="%" ancho="4ch" />
            <Dato c={c('tipo_celda')} {...p} ancho="12ch" />
            <Dato c={c('num_celdas')} {...p} ancho="4ch" />
            <Dato c={c('largo_mm')} {...p} sufijo="mm" ancho="5ch" />
            <Dato c={c('ancho_mm')} {...p} sufijo="mm" ancho="5ch" />
            <Dato c={c('voltaje_mpp_v')} {...p} sufijo="V" ancho="4ch" />
          </div>
        </div>
      )}

      {recurso === 'controladores' && (
        <div className="grid items-center gap-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
          {/* Entra la energía de los paneles; sale hacia la bomba */}
          <div className="grid gap-1 justify-self-start">{c('voltaje_entrada_v') && <><span className="text-muted-foreground text-xs">Entra de los paneles</span><Dato c={c('voltaje_entrada_v')} {...p} ancho="9ch" /></>}</div>
          <div className="relative mx-auto aspect-[160/116] w-44">
            <EscenaControlador />
          </div>
          <div className="grid gap-1 justify-self-end">{c('voltaje_salida_v') && <><span className="text-muted-foreground text-xs">Sale a la bomba</span><Dato c={c('voltaje_salida_v')} {...p} ancho="9ch" /></>}</div>
          <div className="flex flex-wrap justify-center gap-2 sm:col-span-3">
            <Dato c={c('tipo')} {...p} /><Dato c={c('potencia_max_w')} {...p} sufijo="W" ancho="6ch" /><Dato c={c('corriente_max_a')} {...p} sufijo="A" ancho="4ch" /><Dato c={c('fases')} {...p} ancho="11ch" />
          </div>
        </div>
      )}

      {recurso === 'tuberias' && (
        <div className="grid items-center gap-3 sm:grid-cols-[auto_minmax(0,1fr)]">
          {/* El tubo en corte (el diámetro de adentro es el que cuenta para la fricción), o el aspersor regando */}
          <div className="relative mx-auto aspect-[100/106] w-32">
            {valores.material === 'aspersor' ? <EscenaAspersor /> : <EscenaTubo />}
          </div>
          <div className="flex flex-wrap content-center gap-2">
            <Dato c={c('material')} {...p} />
            <Dato c={c('diametro_interior_mm')} {...p} sufijo="mm por dentro" ancho="5ch" />
            <Dato c={c('diametro_nominal_pulg')} {...p} sufijo="pulg" ancho="4ch" />
            <Dato c={c('presion_max_kg_cm2')} {...p} sufijo="kg/cm²" ancho="4ch" />
            <Dato c={c('longitud_tramo_m')} {...p} sufijo="m el tramo" ancho="4ch" />
            <Dato c={c('caudal_lph')} {...p} ancho="5ch" etiqueta="Caudal por aspersor" />
            <Dato c={c('alcance_m')} {...p} ancho="4ch" etiqueta="Alcance del chorro" />
            <Dato c={c('presion_operacion_m')} {...p} ancho="4ch" etiqueta="Presión de operación" />
            <Dato c={c('traslape')} {...p} ancho="4ch" etiqueta="Traslape" />
          </div>
        </div>
      )}
    </section>
  )
}

/* ── Las escenas, con los materiales de Hojita (degradado, brillo, sombra) ── */

/** El pozo en corte: cielo y sol, los paneles en su base, el terreno, el agua que se mece y la bomba. */
function EscenaBomba({ sup }) {
  const m = useMateriales()
  const reduce = useReducedMotion()
  const flujo = reduce ? {} : { animate: { strokeDashoffset: [0, -16] }, transition: { duration: 0.9, repeat: Infinity, ease: 'linear' } }
  return (
    <svg viewBox="0 0 320 200" className="absolute inset-0 size-full" aria-hidden>
      <m.Defs />
      <rect width="320" height="60" fill={m.url('cielo')} />
      <circle cx="292" cy="16" r="26" fill={m.url('halo')} /><circle cx="292" cy="16" r="9" fill={m.url('sol')} />
      <rect y="58" width="320" height="142" fill={m.url('suelo')} />
      {/* el agua, con su orilla que se mece */}
      <rect y="124" width="320" height="76" fill={m.url('agua')} />
      <motion.path d="M-20 124 q10 -3 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 V128 H-20Z" fill="color-mix(in srgb, var(--agua) 40%, var(--background))"
        animate={reduce ? undefined : { x: [0, 20] }} transition={{ duration: 3, repeat: Infinity, ease: 'linear' }} />
      <path d="M0 58 H320" stroke="color-mix(in srgb, var(--tierra) 60%, var(--foreground))" strokeOpacity="0.35" />
      {/* el pozo: el tubo de ademe, hondo por dentro */}
      <rect x="145" y="58" width="30" height="142" fill="color-mix(in srgb, var(--foreground) 6%, var(--background))" />
      <rect x="145" y="58" width="3" height="142" fill={m.url('tubo')} /><rect x="172" y="58" width="3" height="142" fill={m.url('tubo')} />
      {/* los paneles, inclinados en su base, con su brillo y su sombra */}
      <Sombra m={m} cx={60} cy={58} rx={44} ry={3.5} />
      <path d="M30 56 L34 40 M86 56 L90 40" stroke={m.url('tubo')} strokeWidth="2.5" />
      <g transform="translate(22 14) skewX(-14)">
        {[0, 1, 2].map((k) => (
          <g key={k}>
            <rect x={k * 25} width="23" height="30" rx="2" fill={m.url('panel')} />
            <path d={`M${k * 25 + 11.5} 0 V30 M${k * 25} 10 H${k * 25 + 23} M${k * 25} 20 H${k * 25 + 23}`} stroke="white" strokeOpacity="0.25" strokeWidth="0.6" />
            <Brillo x={k * 25} y={0} w={23} h={30} />
          </g>
        ))}
      </g>
      {/* el cable de los paneles a la bomba */}
      <path d={sup ? 'M84 42 C120 42 150 30 188 40' : 'M84 42 C118 42 130 50 156 50'} fill="none" stroke="color-mix(in srgb, var(--foreground) 55%, var(--background))" strokeWidth="1.4" strokeDasharray="3 2" />
      {sup ? (
        <>
          {/* de superficie: sobre el terreno, junto al pozo; chupa el agua por un tubo */}
          <path d="M207 56 V66 H160 V152" fill="none" stroke={m.url('tubo')} strokeWidth="5" strokeLinejoin="round" />
          <path d="M154 154 h12 l-2 6 h-8 Z" fill={m.url('metal')} />
          <Sombra m={m} cx={208} cy={58} rx={26} />
          <rect x="186" y="30" width="44" height="26" rx="7" fill={m.url('cuerpo')} />
          <Brillo x={186} y={30} w={44} h={26} r={6} />
          <circle cx="197" cy="43" r="8" fill={m.url('motor')} /><circle cx="197" cy="43" r="3" fill="white" fillOpacity="0.35" />
        </>
      ) : (
        <>
          {/* sumergible: cuelga del tubo dentro del pozo, bajo el agua */}
          <rect x="157.5" y="44" width="5" height="98" fill={m.url('tubo')} />
          <Sombra m={m} cx={160} cy={180} rx={12} ry={2.5} />
          <rect x="150" y="140" width="20" height="22" rx="5" fill={m.url('cuerpo')} />
          <path d="M152 148 H168 M152 151 H168 M152 154 H168" stroke="white" strokeOpacity="0.3" strokeWidth="0.7" />
          <rect x="150" y="160" width="20" height="17" rx="4" fill={m.url('motor')} />
          <Brillo x={150} y={140} w={20} h={37} r={4} />
        </>
      )}
      {/* sale el agua, corriendo */}
      <path d={sup ? 'M228 43 H262' : 'M160 46 H250'} stroke={m.url('tuboH')} strokeWidth="6" strokeLinecap="round" />
      <motion.path d={sup ? 'M228 43 H262' : 'M160 46 H250'} stroke="color-mix(in srgb, var(--agua) 70%, white)" strokeWidth="2.4" strokeDasharray="5 3" strokeLinecap="round" {...flujo} />
      <path d={sup ? 'M264 37 l9 6 l-9 6 Z' : 'M252 40 l9 6 l-9 6 Z'} fill="var(--agua)" />
      {/* cuánto baja (o cuánto chupa) y cuánto sube */}
      <path d={sup ? 'M120 60 V146' : 'M120 60 V172'} stroke="var(--foreground)" strokeOpacity="0.45" />
      <path d={sup ? 'M116 142 l4 6 l4 -6 M116 64 l4 -6 l4 6' : 'M116 168 l4 6 l4 -6 M116 64 l4 -6 l4 6'} fill="none" stroke="var(--foreground)" strokeOpacity="0.45" />
      {!sup && <><path d="M200 172 V70" stroke="var(--primary)" strokeWidth="1.2" strokeDasharray="3 2" /><path d="M196 74 l4 -6 l4 6" fill="none" stroke="var(--primary)" /></>}
    </svg>
  )
}

/** El panel de frente: marco de aluminio, celdas con su degradado, el brillo del vidrio y su sombra. */
function EscenaPanel() {
  const m = useMateriales()
  return (
    <svg viewBox="0 0 100 170" className="absolute inset-0 size-full" aria-hidden>
      <m.Defs />
      <Sombra m={m} cx={52} cy={164} rx={40} ry={4} />
      <rect x="4" y="4" width="92" height="154" rx="4" fill={m.url('metal')} />
      <rect x="7" y="7" width="86" height="148" rx="2" fill={m.url('panel')} />
      {Array.from({ length: 6 * 10 }, (_, k) => <rect key={k} x={9 + (k % 6) * 14} y={9 + Math.floor(k / 6) * 14.5} width="13" height="13.5" rx="1.5" fill="color-mix(in oklab, var(--agua) 72%, black)" fillOpacity="0.55" />)}
      {Array.from({ length: 6 * 10 }, (_, k) => <path key={k} d={`M${15.5 + (k % 6) * 14} ${9 + Math.floor(k / 6) * 14.5} v13.5`} stroke="white" strokeOpacity="0.15" strokeWidth="0.4" />)}
      {/* el reflejo del vidrio */}
      <path d="M12 12 L42 12 L18 150 L12 150 Z" fill="white" fillOpacity="0.14" />
    </svg>
  )
}

/** El controlador: la caja con su pantalla, entra la energía de los paneles y sale a la bomba. */
function EscenaControlador() {
  const m = useMateriales()
  const reduce = useReducedMotion()
  return (
    <svg viewBox="0 0 160 116" className="absolute inset-0 size-full" aria-hidden>
      <m.Defs />
      <Sombra m={m} cx={80} cy={108} rx={52} ry={4} />
      <path d="M0 58 H30 M130 58 H160" stroke={m.url('tuboH')} strokeWidth="5" strokeLinecap="round" />
      <motion.path d="M2 58 H30 M130 58 H158" stroke="var(--oro)" strokeWidth="1.6" strokeDasharray="4 4" animate={reduce ? undefined : { strokeDashoffset: [0, -16] }} transition={{ duration: 0.8, repeat: Infinity, ease: 'linear' }} />
      <rect x="30" y="10" width="100" height="94" rx="12" fill={m.url('caja')} stroke="color-mix(in srgb, var(--foreground) 18%, transparent)" />
      <Brillo x={30} y={10} w={100} h={94} r={10} />
      <rect x="44" y="24" width="72" height="28" rx="5" fill={m.url('panel')} />
      <path d="M50 44 L60 36 L68 40 L80 31 L92 38 L108 30" fill="none" stroke="white" strokeOpacity="0.8" strokeWidth="1.4" />
      {[60, 80, 100].map((x, k) => <circle key={x} cx={x} cy="78" r="6" fill={k ? m.url('metal') : m.url('cuerpo')} />)}
    </svg>
  )
}

/** El aspersor: el elevador, la cabeza y el chorro en arco hasta donde alcanza. */
function EscenaAspersor() {
  const m = useMateriales()
  const reduce = useReducedMotion()
  return (
    <svg viewBox="0 0 100 106" className="absolute inset-0 size-full" aria-hidden>
      <m.Defs />
      <Sombra m={m} cx={50} cy={100} rx={40} ry={4} />
      <rect x="47" y="52" width="6" height="46" rx="1.5" fill={m.url('tubo')} />
      <rect x="42" y="44" width="16" height="10" rx="3" fill={m.url('metal')} />
      <motion.path d="M50 46 Q72 8 96 60 M50 46 Q28 8 4 60" fill="none" stroke="var(--agua)" strokeWidth="2" strokeLinecap="round" strokeDasharray="3 4"
        animate={reduce ? undefined : { strokeDashoffset: [0, -14] }} transition={{ duration: 0.9, repeat: Infinity, ease: 'linear' }} />
      <path d="M4 92 H96" stroke="var(--primary)" strokeWidth="1.2" /><path d="M8 88 l-4 4 l4 4 M92 88 l4 4 l-4 4" fill="none" stroke="var(--primary)" />
    </svg>
  )
}

/** El tubo en corte: la pared con su volumen y el agua por dentro (el diámetro interior es el que cuenta). */
function EscenaTubo() {
  const m = useMateriales()
  return (
    <svg viewBox="0 0 100 106" className="absolute inset-0 size-full" aria-hidden>
      <m.Defs />
      <Sombra m={m} cx={50} cy={100} rx={34} ry={4} />
      <circle cx="50" cy="50" r="44" fill={m.url('metal')} />
      <circle cx="50" cy="50" r="34" fill={m.url('agua')} />
      <path d="M22 34 A32 32 0 0 1 50 18" fill="none" stroke="white" strokeOpacity="0.35" strokeWidth="3" strokeLinecap="round" />
      <path d="M16 50 H84" stroke="var(--primary)" strokeWidth="1.5" /><path d="M20 46 l-4 4 l4 4 M80 46 l4 4 l-4 4" fill="none" stroke="var(--primary)" />
    </svg>
  )
}
