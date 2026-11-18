import { CableIcon, CpuIcon, LayoutGridIcon, DropletsIcon, GaugeIcon, MapPinIcon, SproutIcon, SunIcon, WavesIcon, XIcon } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { Odometer } from '@/components/devl/odometer'
import { colorEn } from './clima'
import { FranjaDelDia, RiegoMesAMes, useRiegoDeParcela } from './RiegoDelDia'
import { LiquidSwitch } from '@/components/devl/liquid-switch'
import { usePreferencias } from '@/lib/preferencias'

const AGUA_T = new Set(['aspersor', 'cinta', 'gotero', 'tuberia', 'manguera_red'])
// Las piezas que mueven el agua: su ficha trae el interruptor «Riego» (el agua de todas las parcelas del mapa).
const RIEGO_T = new Set(['aspersor', 'cinta', 'gotero', 'bomba'])
const ENERGIA_T = new Set(['panel', 'estructura', 'controlador', 'cable_cc', 'cable_bomba'])
/** Chips de lo concreto de la pieza: medidas reales del cálculo, sin inventar. */
function chipsDe(tipo, d, r) {
  const c = []
  if (tipo === 'aspersor') {
    if (d.radio) c.push(d.origen_radio === 'catalogo' ? 'alcance de la ficha del catálogo' : 'alcance estimado del marco')
    if (d.marco) c.push(`uno cada ${fmt(d.marco, 1)} m`)
  }
  if (tipo === 'cinta' || tipo === 'gotero') {
    if (d.separacion_goteros ?? d.separacionM) c.push(`goteros cada ${fmt((d.separacion_goteros ?? d.separacionM) * 100)} cm`)
    if (d.separacion) c.push(`cintas cada ${fmt(d.separacion, 2)} m`)
  }
  if (ENERGIA_T.has(tipo) && r?.kwp) c.push(`${fmt(r.kwp, 2)} kWp de paneles`)
  return c
}
/** Tres cifras del mes crítico, según de qué es la pieza (agua, bomba o energía): [rótulo, número, decimales, unidad] o [rótulo, texto]. */
function cifrasDe(tipo, r) {
  if (!r) return []
  if (tipo === 'bomba') return [['Caudal', r.caudal, 1, 'm³/h'], ['Bombeo', r.horasBombeo, 1, 'h/día'], ['Carga', r.cdt, 0, 'm']]
  if (ENERGIA_T.has(tipo)) return [['Paneles', r.kwp, 2, 'kWp'], ['Sol pico', r.hsp, 1, 'h'], ['Sol fuerte', r.picoDesde && `${r.picoDesde}–${r.picoHasta}`]]
  return [['Turnos', r.turnos.length || null, 0, ''], ['Agua al día', r.agua, 1, 'm³'], ['Caudal', r.caudal, 1, 'm³/h']]
}
/** Un número que corre hasta su valor (odómetro de devl) con su unidad aparte, más chica. */
/**
 * Cómo van las cintas: dos cintas con sus goteros (y su gota), con la distancia entre gotero y gotero y,
 * si se sabe, entre cinta y cinta. Un esquema, no a escala (pedido: «espacios y una ilustración»).
 */
function DibujoCinta({ goteroM, cintasM }) {
  const xs = [28, 72, 116, 160, 204]
  return (
    <svg viewBox="0 0 248 104" className="h-auto w-full text-info-foreground" role="img" aria-label={`Goteros cada ${fmt(goteroM * 100)} cm${cintasM ? `, cintas cada ${fmt(cintasM, 2)} m` : ''}`}>
      {[30, 74].map((y) => (
        <g key={y}>
          <line x1="12" y1={y} x2="236" y2={y} stroke="currentColor" strokeWidth="3" strokeLinecap="round" opacity="0.55" />
          {xs.map((x) => <g key={x}><circle cx={x} cy={y} r="4.5" fill="currentColor" /><path d={`M${x} ${y + 7} q 3.2 5 0 8 q -3.2 -3 0 -8`} fill="var(--agua)" opacity="0.9" /></g>)}
        </g>
      ))}
      <g className="text-foreground" fill="currentColor" fontSize="11" fontFamily="inherit">
        <line x1={xs[1]} y1="12" x2={xs[2]} y2="12" stroke="currentColor" strokeWidth="1" opacity="0.5" />
        <line x1={xs[1]} y1="8" x2={xs[1]} y2="16" stroke="currentColor" opacity="0.5" /><line x1={xs[2]} y1="8" x2={xs[2]} y2="16" stroke="currentColor" opacity="0.5" />
        <text x={(xs[1] + xs[2]) / 2} y="9" textAnchor="middle" fontWeight="600">{fmt(goteroM * 100)} cm</text>
        {cintasM ? (<>
          <line x1="236" y1="30" x2="236" y2="74" stroke="currentColor" strokeWidth="1" opacity="0.5" transform="translate(4 0)" />
          <text x="232" y="98" textAnchor="end" fontWeight="600">{fmt(cintasM, 2)} m entre cintas</text>
        </>) : null}
      </g>
    </svg>
  )
}

function Cifra({ n, d = 0, u, className = '' }) {
  return (
    <span className={`inline-flex items-baseline gap-1 whitespace-nowrap tabular-nums ${className}`}>
      <Odometer value={Number(Number(n).toFixed(d))} locale="es-MX" format={{ maximumFractionDigits: d }} />
      {u && <span className="font-medium text-[0.55em] text-muted-foreground">{u}</span>}
    </span>
  )
}

const fmt = (v, d = 0) => Number(v).toLocaleString('es-MX', { maximumFractionDigits: d, minimumFractionDigits: 0 })
const ICONO = { panel: SunIcon, estructura: LayoutGridIcon, manguera_red: WavesIcon, gotero: DropletsIcon, bomba: GaugeIcon, controlador: CpuIcon, cable_cc: CableIcon, cable_bomba: CableIcon, tuberia: WavesIcon, aspersor: DropletsIcon, cinta: SproutIcon, cultivo: SproutIcon, lugar: MapPinIcon }
// Como en la app anterior: lo del AGUA (bomba, tubería, emisores) en el tono del agua; lo de la
// ENERGÍA (paneles, estructura, controlador, cables) en el de advertencia, igual que la leyenda.
const AGUA = 'bg-info/12 text-info-foreground', ENERGIA = 'bg-warning/14 text-warning-foreground'
const TONO = { panel: ENERGIA, estructura: ENERGIA, controlador: ENERGIA, cable_cc: ENERGIA, cable_bomba: ENERGIA, bomba: AGUA, tuberia: AGUA, manguera_red: AGUA, aspersor: AGUA, gotero: AGUA, lugar: 'bg-primary/10 text-primary', cultivo: 'bg-success/12 text-success-foreground', cinta: 'bg-success/12 text-success-foreground' }
// Cómo se llama cada pieza para quien la mira (NOMBRE_PIEZA de la app anterior). «Tu pozo y tu
// bomba», no solo «Bomba»: el punto marcado es EL POZO y la bomba va ahí.
const NOMBRE = { bomba: 'Tu pozo y tu bomba', controlador: 'Controlador', panel: 'Paneles solares', estructura: 'Estructura de los paneles', cable_cc: 'Cable de los paneles al controlador', cable_bomba: 'Cable del controlador a la bomba', tuberia: 'Tubería del pozo a la orilla', manguera_red: 'Manguera entre los mecates', gotero: 'Gotero', aspersor: 'Aspersor', cinta: 'Cinta de goteo', zona_equipo: 'Zona del equipo' }

/**
 * Lo que dice el mapa en un punto, dentro de un popup de MapLibre (su contenido es un portal de
 * React, así que es la misma tarjeta de devl que el resto de la app): el valor del clima con su
 * lugar en la escala del estado, o la ficha de la pieza tocada (bomba, panel, aspersor, cinta…).
 */
export function TarjetaMapa({ t, onCerrar, parcela = null, ancho = 'w-[min(18rem,calc(100vw-48px))]', extendida = false }) {
  const raiz = useRef(null)
  const [ancha, setAncha] = useState(false)
  const altoAngosta = useRef(0) // lo que medía a una columna, para saber cuándo vuelve a caber
  const [, latir] = useState(0)
  const llave = `${t?.tipo}|${t?.datos?.tipo ?? ''}|${t?.lngLat?.lng ?? ''}|${t?.lngLat?.lat ?? ''}`
  useLayoutEffect(() => { setAncha(false) }, [llave])
  // El HUECO de verdad lo publica el acomodo del mapa (MapaVivo: lo visible, sin barra de la app,
  // panel ni botones) en `data-alto-libre`, y avisa cuando cambia: la ficha se reacomoda viva.
  useEffect(() => {
    const globo = raiz.current?.closest('.maplibregl-popup')
    if (!globo) return undefined
    const f = () => latir((n) => n + 1)
    globo.addEventListener('simdes:hueco', f)
    return () => globo.removeEventListener('simdes:hueco', f)
  })
  useLayoutEffect(() => {
    const el = raiz.current
    if (!el || extendida || !conRiego) return // sin ref (la ficha del clima) no se lee nada más
    const globo = el.closest('.maplibregl-popup')
    const alto = Number(globo?.dataset.altoLibre) || (el.closest('.maplibregl-map')?.clientHeight ?? innerHeight) - 72
    // Si no cabe a lo alto: a dos columnas (más ancha y más baja). Vuelve a una si ya cabe con holgura.
    if (!ancha && el.scrollHeight > alto - 28) { altoAngosta.current = el.scrollHeight; setAncha(true) }
    else if (ancha && altoAngosta.current && altoAngosta.current < alto - 60) setAncha(false)
  })
  // El cálculo guardado de su parcela (una vez por parcela y zona): para qué mes, turnos, kWp…
  const r = useRiegoDeParcela(t && t.tipo !== 'clima' ? parcela : null, t?.datos?.zona ?? 1)
  const [prefs, fijarPref] = usePreferencias()
  if (!t) return null
  const cerrar = t.fija && (
    <button type="button" onClick={onCerrar} aria-label="Cerrar" className="-me-1 -mt-1 ms-auto grid size-7 shrink-0 place-items-center rounded-full bg-muted/70 text-muted-foreground outline-none transition-[background-color,color,scale] hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:scale-90"><XIcon className="size-3.5" /></button>
  )
  if (t.tipo === 'clima') {
    const { dim, valor, min, max } = t
    const pos = max > min ? (valor - min) / (max - min) : 0.5
    const frase = pos > 0.8 ? 'De lo más alto del estado' : pos < 0.2 ? 'De lo más bajo del estado' : pos > 0.55 ? 'Algo arriba de la mitad del estado' : pos < 0.45 ? 'Algo abajo de la mitad del estado' : 'A la mitad del estado'
    return (
      <div className="grid w-[14rem] gap-2">
        <div className="flex items-center gap-2 text-muted-foreground text-xs">
          <span className="size-2.5 shrink-0 rounded-full ring-2 ring-card" style={{ background: colorEn(dim.stops, pos) }} />
          <span className="min-w-0 flex-1 truncate">{dim.label}</span>{cerrar}
        </div>
        <div className="flex items-baseline gap-1.5">
          <b className="font-semibold text-[1.625rem] leading-none tracking-tight tabular-nums">{fmt(valor, dim.d)}</b>
          <span className="text-muted-foreground text-xs">{dim.unidad}</span>
        </div>
        {/* Dónde cae este punto entre el mínimo y el máximo de Yucatán */}
        <div className="grid gap-1">
          <div className="relative h-2 rounded-full" style={{ background: `linear-gradient(to right, ${dim.stops.join(', ')})` }}>
            <span className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card shadow-sm" style={{ left: `${pos * 100}%`, background: colorEn(dim.stops, pos) }} />
          </div>
          <div className="flex justify-between text-[0.65625rem] text-muted-foreground tabular-nums"><span>{fmt(min, dim.d)}</span><span>{fmt(max, dim.d)}</span></div>
        </div>
        <p className="text-[0.71875rem] text-muted-foreground">{frase}{t.fija ? '' : '. Toca para dejarlo fijo.'}</p>
      </div>
    )
  }
  const tipo = t.datos?.tipo ?? t.tipo
  const I = ICONO[tipo] ?? GaugeIcon
  // El cultivo lo dice su cifra protagonista (mecates y m²): su renglón suelto sobra.
  const lineas = tipo === 'cultivo' ? [] : String(t.datos?.detalle ?? '').split('\n').filter(Boolean)
  const titulo = t.tipo === 'aspersor' ? 'Aspersor' : t.tipo === 'cinta' ? 'Cinta de goteo' : NOMBRE[tipo] ?? (t.datos?.etiqueta || 'Pieza del riego')
  const sub = t.tipo === 'pieza' && NOMBRE[tipo] && t.datos?.etiqueta && t.datos.etiqueta !== NOMBRE[tipo] ? t.datos.etiqueta : t.tipo === 'aspersor' ? [t.datos.cultivo, t.datos.radio ? `moja ${fmt(t.datos.radio, 1)} m alrededor` : null].filter(Boolean).join(', ')
    : t.tipo === 'cinta' ? [t.datos.cultivo, t.datos.separacion ? `cintas cada ${fmt(t.datos.separacion, 2)} m` : null].filter(Boolean).join(', ') : null
  // La cifra principal (el primer renglón del cálculo, p. ej. «2.36 m³/h») en grande; su paréntesis, aparte.
  const [principal, ...resto] = lineas
  const cifra = principal?.match(/^([^()]+?)(?:\s*\(([^)]+)\))?$/)
  const chips = chipsDe(tipo, t.datos ?? {}, r)
  // La CIFRA PROTAGONISTA de la pieza (pedido: «no enfatiza lo importante»): lo que la define, grande.
  const d = t.datos ?? {}, sepG = d.separacion_goteros ?? d.separacionM
  const heroe = tipo === 'aspersor' && d.radio ? [d.radio, 1, 'm', 'moja alrededor de cada aspersor']
    : (tipo === 'cinta' || tipo === 'gotero') && sepG ? [sepG * 100, 0, 'cm', 'entre gotero y gotero']
    : tipo === 'bomba' && r?.caudal ? [r.caudal, 1, 'm³/h', 'de agua cada hora de bombeo']
    : ENERGIA_T.has(tipo) && r?.kwp ? [r.kwp, 2, 'kWp', 'de paneles para mover la bomba']
    : tipo === 'cultivo' && d.mecates ? [d.mecates, 0, d.mecates === 1 ? 'mecate' : 'mecates', `${fmt(d.mecates * 400)} m² sembrados en esta mancha (un mecate son 20 × 20 m)`]
    : null
  const cifras = cifrasDe(tipo, r).filter(([, v]) => v != null && v !== '')
  const tonoCifra = AGUA_T.has(tipo) || tipo === 'bomba' ? 'text-info-foreground' : ENERGIA_T.has(tipo) ? 'text-warning-foreground' : tipo === 'cultivo' ? 'text-success-foreground' : ''
  const conRiego = r && (AGUA_T.has(tipo) || ENERGIA_T.has(tipo) || tipo === 'bomba' || tipo === 'cultivo')
  // El contenido NO entra por partes (pedido: se animaba el contenido y no el contenedor): entra y
  // crece el globo que lo lleva (popup-entra y crecerConResorte); aquí todo nace quieto en su lugar.
  const hijo = {}
  const izquierda = (
    <>
      <motion.div variants={hijo} className="flex items-start gap-2.5">
        <span className={`grid size-9 shrink-0 place-items-center rounded-xl shadow-xs/5 ${TONO[tipo] ?? 'bg-muted text-muted-foreground'}`}><I className="size-[18px]" /></span>
        <div className="min-w-0 flex-1">
          <b className={`block leading-snug ${extendida ? 'font-semibold text-base' : 'font-semibold text-[0.9375rem] tracking-tight'}`}>{titulo}</b>
          {sub && <small className="block text-muted-foreground text-xs">{sub}</small>}
          {/* Con varias zonas, de cuál es la pieza (el trazado ya trae su `zona`). */}
          {(parcela?.zonas?.length ?? 0) > 1 && t.datos?.zona != null && <span className="mt-1 me-1 inline-flex rounded-full bg-primary/10 px-2 py-0.5 font-medium text-[0.6875rem] text-primary">Zona {t.datos.zona}</span>}
          {t.datos?.medida && <span className="mt-1 inline-flex rounded-md bg-muted px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground tabular-nums">{t.datos.medida}</span>}
        </div>
        {cerrar}
      </motion.div>
      {RIEGO_T.has(tipo) && (
        // Una sola capa dibuja el agua de todas las parcelas a la vista: apaga o enciende todas, con rampa.
        <motion.div variants={hijo} className="rounded-xl bg-muted/45 px-3 py-2">
          <LiquidSwitch size="sm" className="w-full justify-between" checked={prefs.mapaRiego !== false} onCheckedChange={(v) => fijarPref('mapaRiego', v)}
            label={prefs.mapaRiego !== false ? 'Riego encendido' : 'Riego apagado'} description="El agua de todas las parcelas en el mapa. Con lluvia se apaga sola." />
        </motion.div>
      )}
      {heroe && (
        <motion.div variants={hijo} className={extendida ? 'flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-0.5 pt-1' : 'grid gap-1.5 px-0.5 pt-0.5'}>
          <b className={`font-semibold leading-none tracking-tight ${extendida ? 'text-[2.75rem]' : 'text-[2.375rem]'} ${tonoCifra}`}><Cifra n={heroe[0]} d={heroe[1]} u={heroe[2]} /></b>
          <span className={`text-muted-foreground leading-snug ${extendida ? 'text-sm' : 'text-[0.8125rem]'}`}>{heroe[3]}</span>
        </motion.div>
      )}
      {(tipo === 'cinta' || tipo === 'gotero') && sepG > 0 && (
        <motion.div variants={hijo} className="grid gap-1.5 rounded-xl bg-muted/45 px-3 py-2.5">
          <DibujoCinta goteroM={sepG} cintasM={d.separacion} />
          {d.origen_goteros === 'preset' && d.nombre_goteros && <small className="text-muted-foreground text-xs">El gotero que elegiste: <b className="font-medium text-foreground">{d.nombre_goteros}</b></small>}
        </motion.div>
      )}
      {chips.length > 0 && (
        <motion.div variants={hijo} className="flex flex-wrap gap-1">
          {chips.map((c) => <span key={c} className={`rounded-full px-2 py-0.5 font-medium text-[0.6875rem] ${TONO[tipo] ?? 'bg-muted text-muted-foreground'}`}>{c}</span>)}
        </motion.div>
      )}
      {t.tipo === 'aspersor' && t.datos.modelo && <motion.p variants={hijo} className="rounded-xl bg-muted/60 px-3 py-2 text-xs">{t.datos.modelo}</motion.p>}
      {principal && (
        <motion.div variants={hijo} className="rounded-xl border bg-background px-3 py-2.5">
          <b className="block select-text font-semibold text-[1.1875rem] leading-tight tracking-tight tabular-nums">{cifra?.[1] ?? principal}</b>
          {cifra?.[2] && <small className="text-muted-foreground text-xs tabular-nums">{cifra[2]}</small>}
        </motion.div>
      )}
      {resto.length > 0 && (
        <motion.ul variants={hijo} className="grid gap-1.5 text-xs">
          {resto.map((l, k) => (
            <li key={k} className="flex gap-2"><span aria-hidden className="mt-[5px] size-1.5 shrink-0 rounded-full bg-primary/60" /><span className="text-muted-foreground">{l}</span></li>
          ))}
        </motion.ul>
      )}
    </>
  )
  const riegoUI = (
    <>
      {conRiego && (
        // Su riego en el día más justo del año (el mes para el que se dimensionó).
        <motion.section variants={hijo} className={`@container grid gap-2.5 rounded-2xl bg-muted/45 ${extendida ? 'p-3' : 'p-2.5 ring-1 ring-foreground/[0.04] ring-inset'}`} aria-label="Cómo trabaja en el mes más justo">
          <p className={`text-muted-foreground leading-snug ${extendida ? 'text-[13px]' : 'text-[0.75rem]'}`}>Calculado para <b className="font-medium text-foreground">{r.nombreMes}</b>, el mes más justo de agua y sol, con supuestos {r.escenario}.</p>
          {cifras.length > 0 && (extendida ? (
            // En la hoja: tarjetas grandes. Bajo 20rem (teléfono angosto o letra grande) van una por renglón.
            <dl className="grid grid-cols-1 gap-1.5 @min-[20rem]:grid-cols-3">
              {cifras.map(([e, v, dec, u]) => (
                <div key={e} className="flex min-w-0 items-baseline justify-between gap-3 rounded-xl bg-card px-3 py-2.5 @min-[20rem]:grid @min-[20rem]:gap-1">
                  <dt className="text-muted-foreground text-xs">{e}</dt>
                  <dd className="font-semibold text-[1.375rem] leading-none tracking-tight">{typeof v === 'number' ? <Cifra n={v} d={dec} u={u} /> : <span className="text-base tabular-nums">{v}</span>}</dd>
                </div>
              ))}
            </dl>
          ) : (
            // Una tira con tres columnas (no tres cajitas hundidas). En oscuro va MÁS clara que su fondo:
            // con bg-card quedaba más oscura y se leía como un hueco. La cifra se copia con doble clic.
            <dl className="grid grid-cols-3 divide-x divide-border rounded-xl bg-card py-2 shadow-xs/5 ring-1 ring-foreground/5 dark:bg-foreground/[0.06]">
              {cifras.map(([e, v, dec, u]) => (
                <div key={e} className="grid min-w-0 gap-1 px-2.5">
                  <dt className="truncate text-[0.6875rem] text-muted-foreground leading-none">{e}</dt>
                  <dd className="select-text truncate font-semibold text-[1rem] leading-none tracking-tight tabular-nums">
                    {typeof v === 'number' ? <>{fmt(v, dec)}{u && <span className="ms-0.5 font-medium text-[0.6875rem] text-muted-foreground">{u}</span>}</> : <span className="text-[0.8125rem]">{v}</span>}
                  </dd>
                </div>
              ))}
            </dl>
          ))}
          {r.arranque && <FranjaDelDia r={r} />}
        </motion.section>
      )}
      {extendida && conRiego && r.meses?.length > 0 && <motion.div variants={hijo}><RiegoMesAMes r={r} /></motion.div>}
    </>
  )
  // Ancha: si a lo angosto no cabe a lo alto en el mapa, va en DOS columnas (la pieza a la izquierda y su
  // riego a la derecha) en vez de salirse por abajo (reportado). Se mide sola al abrirse cada ficha.
  if (ancha) {
    return (
      <motion.div ref={raiz} className="grid w-[min(38rem,calc(100vw-48px))] min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-4" initial={false}>
        <div className="grid min-w-0 content-start gap-2.5">{izquierda}</div>
        <div className="grid min-w-0 content-start gap-2.5">{riegoUI}</div>
      </motion.div>
    )
  }
  return (
    <motion.div ref={raiz} className={`grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2.5 ${ancho}`} initial={false}>
      <motion.div variants={hijo} className="flex items-start gap-2.5">
        <span className={`grid size-9 shrink-0 place-items-center rounded-xl shadow-xs/5 ${TONO[tipo] ?? 'bg-muted text-muted-foreground'}`}><I className="size-[18px]" /></span>
        <div className="min-w-0 flex-1">
          <b className={`block leading-snug ${extendida ? 'font-semibold text-base' : 'font-semibold text-[0.9375rem] tracking-tight'}`}>{titulo}</b>
          {sub && <small className="block text-muted-foreground text-xs">{sub}</small>}
          {/* Con varias zonas, de cuál es la pieza (el trazado ya trae su `zona`). */}
          {(parcela?.zonas?.length ?? 0) > 1 && t.datos?.zona != null && <span className="mt-1 me-1 inline-flex rounded-full bg-primary/10 px-2 py-0.5 font-medium text-[0.6875rem] text-primary">Zona {t.datos.zona}</span>}
          {t.datos?.medida && <span className="mt-1 inline-flex rounded-md bg-muted px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground tabular-nums">{t.datos.medida}</span>}
        </div>
        {cerrar}
      </motion.div>
      {RIEGO_T.has(tipo) && (
        // Una sola capa dibuja el agua de todas las parcelas a la vista: apaga o enciende todas, con rampa.
        <motion.div variants={hijo} className="rounded-xl bg-muted/45 px-3 py-2">
          <LiquidSwitch size="sm" className="w-full justify-between" checked={prefs.mapaRiego !== false} onCheckedChange={(v) => fijarPref('mapaRiego', v)}
            label={prefs.mapaRiego !== false ? 'Riego encendido' : 'Riego apagado'} description="El agua de todas las parcelas en el mapa. Con lluvia se apaga sola." />
        </motion.div>
      )}
      {heroe && (
        <motion.div variants={hijo} className={extendida ? 'flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-0.5 pt-1' : 'grid gap-1.5 px-0.5 pt-0.5'}>
          <b className={`font-semibold leading-none tracking-tight ${extendida ? 'text-[2.75rem]' : 'text-[2.375rem]'} ${tonoCifra}`}><Cifra n={heroe[0]} d={heroe[1]} u={heroe[2]} /></b>
          <span className={`text-muted-foreground leading-snug ${extendida ? 'text-sm' : 'text-[0.8125rem]'}`}>{heroe[3]}</span>
        </motion.div>
      )}
      {(tipo === 'cinta' || tipo === 'gotero') && sepG > 0 && (
        <motion.div variants={hijo} className="grid gap-1.5 rounded-xl bg-muted/45 px-3 py-2.5">
          <DibujoCinta goteroM={sepG} cintasM={d.separacion} />
          {d.origen_goteros === 'preset' && d.nombre_goteros && <small className="text-muted-foreground text-xs">El gotero que elegiste: <b className="font-medium text-foreground">{d.nombre_goteros}</b></small>}
        </motion.div>
      )}
      {chips.length > 0 && (
        <motion.div variants={hijo} className="flex flex-wrap gap-1">
          {chips.map((c) => <span key={c} className={`rounded-full px-2 py-0.5 font-medium text-[0.6875rem] ${TONO[tipo] ?? 'bg-muted text-muted-foreground'}`}>{c}</span>)}
        </motion.div>
      )}
      {t.tipo === 'aspersor' && t.datos.modelo && <motion.p variants={hijo} className="rounded-xl bg-muted/60 px-3 py-2 text-xs">{t.datos.modelo}</motion.p>}
      {principal && (
        <motion.div variants={hijo} className="rounded-xl border bg-background px-3 py-2.5">
          <b className="block select-text font-semibold text-[1.1875rem] leading-tight tracking-tight tabular-nums">{cifra?.[1] ?? principal}</b>
          {cifra?.[2] && <small className="text-muted-foreground text-xs tabular-nums">{cifra[2]}</small>}
        </motion.div>
      )}
      {resto.length > 0 && (
        <motion.ul variants={hijo} className="grid gap-1.5 text-xs">
          {resto.map((l, k) => (
            <li key={k} className="flex gap-2"><span aria-hidden className="mt-[5px] size-1.5 shrink-0 rounded-full bg-primary/60" /><span className="text-muted-foreground">{l}</span></li>
          ))}
        </motion.ul>
      )}
      {conRiego && (
        // Su riego en el día más justo del año (el mes para el que se dimensionó).
        <motion.section variants={hijo} className={`@container grid gap-2.5 rounded-2xl bg-muted/45 ${extendida ? 'p-3' : 'p-2.5 ring-1 ring-foreground/[0.04] ring-inset'}`} aria-label="Cómo trabaja en el mes más justo">
          <p className={`text-muted-foreground leading-snug ${extendida ? 'text-[13px]' : 'text-[0.75rem]'}`}>Calculado para <b className="font-medium text-foreground">{r.nombreMes}</b>, el mes más justo de agua y sol, con supuestos {r.escenario}.</p>
          {cifras.length > 0 && (extendida ? (
            // En la hoja: tarjetas grandes. Bajo 20rem (teléfono angosto o letra grande) van una por renglón.
            <dl className="grid grid-cols-1 gap-1.5 @min-[20rem]:grid-cols-3">
              {cifras.map(([e, v, dec, u]) => (
                <div key={e} className="flex min-w-0 items-baseline justify-between gap-3 rounded-xl bg-card px-3 py-2.5 @min-[20rem]:grid @min-[20rem]:gap-1">
                  <dt className="text-muted-foreground text-xs">{e}</dt>
                  <dd className="font-semibold text-[1.375rem] leading-none tracking-tight">{typeof v === 'number' ? <Cifra n={v} d={dec} u={u} /> : <span className="text-base tabular-nums">{v}</span>}</dd>
                </div>
              ))}
            </dl>
          ) : (
            // Una tira con tres columnas (no tres cajitas hundidas). En oscuro va MÁS clara que su fondo:
            // con bg-card quedaba más oscura y se leía como un hueco. La cifra se copia con doble clic.
            <dl className="grid grid-cols-3 divide-x divide-border rounded-xl bg-card py-2 shadow-xs/5 ring-1 ring-foreground/5 dark:bg-foreground/[0.06]">
              {cifras.map(([e, v, dec, u]) => (
                <div key={e} className="grid min-w-0 gap-1 px-2.5">
                  <dt className="truncate text-[0.6875rem] text-muted-foreground leading-none">{e}</dt>
                  <dd className="select-text truncate font-semibold text-[1rem] leading-none tracking-tight tabular-nums">
                    {typeof v === 'number' ? <>{fmt(v, dec)}{u && <span className="ms-0.5 font-medium text-[0.6875rem] text-muted-foreground">{u}</span>}</> : <span className="text-[0.8125rem]">{v}</span>}
                  </dd>
                </div>
              ))}
            </dl>
          ))}
          {r.arranque && <FranjaDelDia r={r} />}
        </motion.section>
      )}
      {extendida && conRiego && r.meses?.length > 0 && <motion.div variants={hijo}><RiegoMesAMes r={r} /></motion.div>}
    </motion.div>
  )
}
