import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Building2Icon, CaseSensitiveIcon, CloudRainIcon, DropletsIcon, Grid3x3Icon, LandPlotIcon, LayersIcon, MountainIcon, MountainSnowIcon, SolarPanelIcon, SquareDashedIcon, StoreIcon, TreesIcon, WavesIcon } from 'lucide-react'
import { DropletRing } from '@/components/devl/droplet-ring'
import { cn } from '@/lib/utils'
import { resortes } from '@/lib/resortes'
import { BotonMapa } from '@/mapa/Brujula'
import { DIMENSIONES, mesDe } from '@/mapa/clima'
import { GRUPOS, grupoEnBase } from '@/mapa/estilo'
import { avisoInfo } from '@/lib/avisos'
import { FAMILIAS, alternarDato, alternarFamilia, conicoDe, estadoFamilia, numeroDeDato, teselaEn } from '@/mapa/familias'
import { MesDeLosDatos, useLluviaMensual } from '@/mapa/PanelCapas'
import { BASES, useVista } from '@/mapa/vista'
import { DIBUJOS } from '@/simdes/dibujosLente'

// La lente (abajo a la derecha) y el anillo que abre: las bases del mapa y cuatro familias de «lo que ves».
// Un toque en una familia la prende o la apaga entera; al pasar el cursor (o con un primer toque en táctil) brota a su
// lado una semi rueda con sus capas una por una. «Clima y suelo» abre su propio nivel con los datos del estado y el cielo.
const CTX = { grupos: GRUPOS, enBase: grupoEnBase }
const ESRI_SATELITE = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile'
const CIERRE_MS = 200 // lo que espera la semi rueda abierta tras salir el cursor
const SALIDA_MS = 900 // lo que tarda el anillo en recoger sus fichas antes de desmontarse
// Ángulos (grados horarios, 0 = arriba): las familias en el arco de arriba, las bases abajo; sin WebGL, solo las bases.
const ANG_FAMILIAS = [292.5, 337.5, 22.5, 67.5]
const ANG_BASES = [135, 180, 225]
const ANG_BASICO = [300, 0, 60]
const GOTA_FICHA = 'white' // el color de la ficha: el dibujo la cubre; sirve para el aro blanco de la que está activa
// La semi rueda: una circunferencia más chica centrada sobre el borde de la rueda (la rueda queda completa encima, de la
// otra solo se ve el arco de afuera) con las capas de la familia sobre ese arco. Medidas en px, sin depender del tamaño de la rueda.
const RC = 108 // radio del arco donde van las capas
const RS = 134 // radio de la circunferencia secundaria
const PASO = 70 // separación entre capas sobre el arco
const MEDIO_MAX = 1.22 // rad (~70°): medio arco máximo de capas antes de agrandar la semi rueda
const ICONOS = { parcelas: LandPlotIcon, mecates: Grid3x3Icon, riego: DropletsIcon, equipo: SolarPanelIcon, vegetacion: TreesIcon, suelo: LayersIcon, agua: WavesIcon, relieve: MountainIcon, relieve3d: MountainSnowIcon, edificios: Building2Icon, rotulos: CaseSensitiveIcon, negocios: StoreIcon, limites: SquareDashedIcon, cielo: CloudRainIcon }
const CORTO = { parcelas: 'Parcelas', mecates: 'Mecates', riego: 'Riego', equipo: 'Equipo', vegetacion: 'Vegetación', suelo: 'Suelo', agua: 'Agua', relieve: 'Relieve', relieve3d: 'Relieve 3D', edificios: 'Edificios', rotulos: 'Nombres', negocios: 'Negocios', limites: 'Municipios' }
// «Mes de los datos» brota de la rueda como una gota: entra aplastada (más ancha que alta) y se estira con rebote; se va
// recogiéndose hacia arriba, sin rebote. Solo transform y opacidad (nada de blur: pedido, y barato en gama baja).
const HOJA_MES = {
  oculta: { opacity: 0, y: -18, scaleX: 0.82, scaleY: 0.4 },
  visible: { opacity: 1, y: 0, scaleX: 1, scaleY: 1, transition: { ...resortes.gota, scaleX: { type: 'spring', stiffness: 420, damping: 16 }, opacity: { duration: 0.12 } } },
  fuera: { opacity: 0, y: -14, scaleX: 0.9, scaleY: 0.5, transition: { duration: 0.16, ease: 'easeIn' } },
}
const sinPresion = 'select-none [-webkit-touch-callout:none] [-webkit-user-select:none]'

/** La foto del centro del mapa (la tesela de Esri que lo contiene), para la lente y el disco del anillo. */
function useTesela(mapa, capa, abierto) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    if (capa !== 'satelite') return
    const m = mapa?.()
    const c = m?.getCenter?.()
    if (!c) return
    const z = Math.max(6, Math.min(14, Math.floor(m.getZoom?.() ?? 10) - 1))
    const t = teselaEn(c.lng, c.lat, z)
    setUrl(`${ESRI_SATELITE}/${t.z}/${t.y}/${t.x}`)
  }, [mapa, capa, abierto])
  return url
}

/** La miniatura de una base: la tesela real en Satélite (sin WebGL), la `muestra` de BASES en las otras. */
function MiniBase({ base, tesela }) {
  const b = BASES.find((x) => x.value === base)
  return (
    <span aria-hidden className="absolute inset-0 overflow-hidden rounded-[inherit]" style={{ background: b?.muestra }}>
      {base === 'satelite' && tesela && <img src={tesela} alt="" draggable={false} onError={(e) => { e.currentTarget.style.display = 'none' }} className="absolute inset-0 size-full object-cover" />}
    </span>
  )
}

/** El botón de la lente: un disco con la base actual. `abierto` = el anillo está a la vista. */
export function LenteMapa({ mapa, abierto, onClick, variants, className }) {
  const [{ capa }] = useVista()
  const tesela = useTesela(mapa, capa, abierto)
  return (
    <BotonMapa variants={variants} aria-label="Capas del mapa" aria-haspopup="menu" aria-expanded={abierto} onClick={onClick}
      whileHover={{ scale: 1.06, transition: { type: 'spring', stiffness: 520, damping: 14, mass: 0.6 } }}
      className={cn('relative grid size-12 place-items-center rounded-full border-2 border-card bg-card shadow-md outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}>
      <span className="absolute inset-0 rounded-full"><MiniBase base={capa} tesela={tesela} /></span>
      <span aria-hidden className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full border bg-card text-foreground shadow-sm"><LayersIcon className="size-3" /></span>
    </BotonMapa>
  )
}

// El nombre de cada gota va en una pastilla debajo; al pasar el cursor o con el foco se resalta.
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
/**
 * El año de lluvia alrededor de la ficha: 12 gajos (enero arriba, en el sentido del reloj), cada uno lleno según los mm
 * de ese mes frente al más lluvioso; se llenan al abrir la rueda. El mes de los datos va en el color principal.
 * Pedido: «que lluvia o cielo salga un eclipse de meses con su porcentaje animado de lluvia».
 */
function AnilloLluvia({ mm, mes, calma }) {
  if (!mm?.length) return null
  const max = Math.max(...mm, 1), R = 33, C = 38
  const arco = (i) => {
    const a0 = ((i * 30 + 4) * Math.PI) / 180, a1 = (((i + 1) * 30 - 4) * Math.PI) / 180
    const p = (a) => `${(C + R * Math.sin(a)).toFixed(2)} ${(C - R * Math.cos(a)).toFixed(2)}`
    return `M ${p(a0)} A ${R} ${R} 0 0 1 ${p(a1)}`
  }
  return (
    <svg aria-hidden viewBox="0 0 76 76" className="pointer-events-none absolute -inset-4 size-[calc(100%+2rem)] overflow-visible">
      {mm.map((v, i) => (
        <g key={i}>
          <path d={arco(i)} fill="none" strokeWidth="5" strokeLinecap="round" className="stroke-white/90" />
          <motion.path d={arco(i)} fill="none" strokeWidth="5" strokeLinecap="round" stroke={i + 1 === mes ? 'var(--primary)' : 'var(--agua)'}
            initial={{ pathLength: calma ? v / max : 0 }} animate={{ pathLength: Math.max(v / max, 0.04) }}
            transition={calma ? { duration: 0 } : { type: 'spring', stiffness: 90, damping: 18, delay: 0.15 + i * 0.03 }} />
        </g>
      ))}
    </svg>
  )
}
const lluviaDelMes = (lluvia, mes) => (lluvia?.mm?.[mes - 1] != null ? `. Lluvia de ${MESES_CORTOS[mes - 1]}: ${Math.round(lluvia.mm[mes - 1])} mm` : '')

function Pastilla({ children, activa }) {
  return (
    <span className={cn('pointer-events-none absolute top-full left-1/2 mt-1.5 w-max max-w-[5.5rem] -translate-x-1/2 rounded-full border bg-card px-2 py-1 text-center font-medium text-[0.6875rem] text-foreground leading-tight shadow-sm',
      activa && 'font-semibold',
      '[[role=menuitemradio]:hover_&]:border-primary [[role=menuitemradio]:hover_&]:bg-primary [[role=menuitemradio]:hover_&]:text-primary-foreground',
      '[[role=menuitemradio]:focus-visible_&]:border-primary [[role=menuitemradio]:focus-visible_&]:bg-primary [[role=menuitemradio]:focus-visible_&]:text-primary-foreground')}>
      {children}
    </span>
  )
}

const Insignia = ({ n, principal }) => (
  <span aria-hidden className={cn('absolute -top-1.5 -right-1.5 z-10 grid size-5 place-items-center rounded-full font-semibold text-[0.625rem] tabular-nums ring-2 ring-white', principal ? 'bg-primary text-primary-foreground' : 'bg-foreground text-background')}>{n}</span>
)

/** Dónde cae la semi rueda (px desde el centro de la rueda) mirando hacia `ang` (grados horarios, 0 = arriba) con `n` capas. */
function geoSemi(tam, ang, n, k) {
  // Con muchas capas (El terreno tiene 6) el arco pasaba de media vuelta y las de las puntas quedaban bajo la rueda
  // principal. Si no caben en ±MEDIO_MAX, el semicírculo crece de radio en vez de abrir más el arco: la separación
  // entre fichas (y sus rótulos) se mantiene. Con 4 o menos queda como estaba.
  const rm = tam * 0.37 + 26, rc0 = RC * k, rc = Math.max(rc0, (PASO * (n - 1)) / (2 * MEDIO_MAX)), rs = RS * k + (rc - rc0)
  const a = (ang * Math.PI) / 180, u = { x: Math.sin(a), y: -Math.cos(a) }, v = { x: Math.cos(a), y: Math.sin(a) }
  const C = { x: u.x * rm, y: u.y * rm }
  const paso = rc > rc0 ? PASO / rc : PASO / RC // el hueco entre fichas no se encoge con k: el rótulo no cabría
  const chips = Array.from({ length: n }, (_, j) => {
    const t = (j - (n - 1) / 2) * paso
    return { x: C.x + rc * (Math.cos(t) * u.x + Math.sin(t) * v.x), y: C.y + rc * (Math.cos(t) * u.y + Math.sin(t) * v.y) }
  })
  return { rm, rs, C, chips, punta: { x: C.x + u.x * rs, y: C.y + u.y * rs } }
}

/** El ángulo y el tamaño con que la semi rueda cabe en `limite` (la caja del mapa): primero gira un poco, luego se achica. */
function encajar(limite, centro, tam, ang, n) {
  const dentro = (p, ml, mr, mt, mb) => centro.x + p.x - ml >= limite.left + 8 && centro.x + p.x + mr <= limite.right - 8 && centro.y + p.y - mt >= limite.top + 8 && centro.y + p.y + mb <= limite.bottom - 8
  for (const k of [1, 0.85, 0.72]) {
    for (const d of [0, 12, -12, 24, -24, 36, -36, 48, -48]) {
      const g = geoSemi(tam, ang + d, n, k)
      if (g.chips.every((p) => dentro(p, 34, 34, 22, 46)) && dentro(g.punta, 0, 0, 0, 0)) return { ang: ang + d, k }
    }
  }
  return { ang, k: 0.72 }
}

/** Las capas de una familia sobre el arco de afuera de su semi rueda (la rueda principal las tapa por dentro). */
function SemiRueda({ fam, capa, grupos, tam, geo, ang, calma, alternar }) {
  const id = useId().replace(/\W/g, '')
  const g = geoSemi(tam, geo.ang, fam.grupos.length, geo.k)
  const mitad = tam / 2, radio = tam * 0.37
  const origen = `${mitad + Math.sin((ang * Math.PI) / 180) * radio}px ${mitad - Math.cos((ang * Math.PI) / 180) * radio}px`
  return (
    <motion.div role="group" aria-label={`Capas de ${fam.nombre}`} className="pointer-events-none absolute inset-0 z-20" style={{ transformOrigin: origen }}
      initial={calma ? false : { opacity: 0, scale: 0.3 }} animate={{ opacity: 1, scale: 1, transition: calma ? { duration: 0 } : { ...resortes.gota, opacity: { duration: 0.12 } } }}
      exit={{ opacity: 0, scale: calma ? 1 : 0.6, transition: { duration: calma ? 0 : 0.12 } }}>
      <svg aria-hidden className="absolute inset-0 size-full overflow-visible" style={{ color: 'color-mix(in srgb, black 82%, white)' }}>
        <defs>
          <clipPath id={id}>
            <path clipRule="evenodd" d={`M-4000 -4000H4000V4000H-4000Z M${mitad - g.rm} ${mitad}a${g.rm} ${g.rm} 0 1 0 ${2 * g.rm} 0a${g.rm} ${g.rm} 0 1 0 ${-2 * g.rm} 0Z`} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${id})`}>
          <circle data-semi cx={mitad + g.C.x} cy={mitad + g.C.y} r={g.rs} fill="color-mix(in srgb, white 52%, transparent)" style={{ pointerEvents: 'auto' }} />
          <circle cx={mitad + g.C.x} cy={mitad + g.C.y} r={g.rs} fill="none" stroke="currentColor" strokeDasharray="3 7" strokeLinecap="round" strokeOpacity={0.32} />
        </g>
      </svg>
      {fam.grupos.map((gid, j) => {
        const gr = GRUPOS.find((x) => x.id === gid)
        if (!gr) return null
        const Icono = ICONOS[gid] ?? LayersIcon
        const puede = grupoEnBase(gr, capa), visto = puede && grupos.includes(gid)
        return (
          <button key={gid} data-semi type="button" aria-pressed={visto} aria-disabled={!puede || undefined} aria-label={puede ? gr.label : `${gr.label}: ${gr.nota ?? 'no en esta base'}`} title={puede ? gr.label : `${gr.label}: ${gr.nota ?? 'no en esta base'}`}
            // Deshabilitado: al tocarlo dice por qué (en el teléfono el `title` no se ve).
            onClick={() => { if (puede) alternar(gid); else avisoInfo(`${gr.label}: ${gr.nota ?? 'no en esta base'}.`) }}
            style={{ transform: `translate(${g.chips[j].x}px, ${g.chips[j].y}px)` }}
            className={cn('group pointer-events-auto absolute top-1/2 left-1/2 -mt-5 -ml-5 grid size-10 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring', !puede && 'cursor-not-allowed')}>
            <span className={cn('grid size-full place-items-center rounded-[inherit] shadow-md shadow-black/20 transition-[background-color,color,transform] duration-150 active:scale-90',
              visto ? 'bg-primary text-primary-foreground ring-[3px] ring-white outline-2 outline-black/25' : 'bg-card text-foreground ring-1 ring-black/15', !puede && 'opacity-45',
              puede && (visto ? 'group-hover:bg-primary/90' : 'group-hover:bg-accent group-hover:ring-primary/40'), puede && 'motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:scale-[1.08]')}>
              <Icono className="size-[1.1rem]" aria-hidden />
            </span>
            <span className={cn('pointer-events-none absolute top-full left-1/2 mt-1 w-max max-w-[4.5rem] -translate-x-1/2 rounded-full border bg-card px-2 py-0.5 text-center font-medium text-[0.6875rem] text-foreground leading-tight shadow-sm transition-colors duration-150', visto && 'font-semibold', !puede && 'opacity-60', puede && 'group-hover:border-primary/40 group-hover:text-primary')}>{CORTO[gid] ?? gr.label}</span>
          </button>
        )
      })}
    </motion.div>
  )
}

const SIN_OCULTAR = []
export function AnilloMapa({ abierto, onCerrar, mapa, basico = false, movil = false, ocultar = SIN_OCULTAR }) {
  // Lo que el asistente esconde al trazar (negocios, riego, equipo…) tampoco sale en sus semi-ruedas.
  const fams = useMemo(() => (ocultar.length ? FAMILIAS.map((f) => ({ ...f, grupos: f.grupos.filter((g) => !ocultar.includes(g)) })) : FAMILIAS), [ocultar])
  const calma = useReducedMotion()
  const tamUno = movil ? 330 : 380
  const [{ capa, datos, grupos, mes }, fijarVista] = useVista()
  const lluvia = useLluviaMensual()
  const mesVisto = mesDe({ mes })
  const tesela = useTesela(mapa, capa, abierto)
  const [montado, setMontado] = useState(false)
  const [listo, setListo] = useState(false)
  const [nivel, setNivel] = useState('uno') // 'uno' | 'clima'
  const [semi, setSemi] = useState(null) // la familia cuya semi rueda está abierta
  const [geo, setGeo] = useState(null)
  const capaUno = useRef(null)
  const cierre = useRef(null)
  const toque = useRef(null)
  const caja = useRef(null)
  const previo = useRef(null)

  // Monta el anillo y, UN cuadro después, lo abre (así sus fichas brotan con resorte); al cerrar, lo desmonta cuando ya se recogieron.
  useEffect(() => {
    if (abierto) {
      previo.current = document.activeElement
      setMontado(true)
      let a = requestAnimationFrame(() => { a = requestAnimationFrame(() => setListo(true)) })
      return () => cancelAnimationFrame(a)
    }
    setListo(false)
    const t = setTimeout(() => { setMontado(false); setNivel('uno') }, calma ? 0 : SALIDA_MS)
    previo.current?.focus?.()
    return () => clearTimeout(t)
  }, [abierto, calma])
  useEffect(() => () => clearTimeout(cierre.current), [])
  useEffect(() => { if (!listo || nivel !== 'uno') setSemi(null) }, [listo, nivel])

  // El foco entra al anillo al abrirlo y al cambiar de nivel (a la opción activa, o a la primera).
  useEffect(() => {
    if (!listo) return undefined
    const t = setTimeout(() => {
      const aro = caja.current?.querySelector(`[data-nivel="${nivel}"]`)
      ;(aro?.querySelector('[role=menuitemradio][aria-checked=true]') ?? aro?.querySelector('[role=menuitemradio]'))?.focus({ preventScroll: true })
    }, 60)
    return () => clearTimeout(t)
  }, [listo, nivel])

  const vista = { capa, grupos, datos }
  const estados = useMemo(() => Object.fromEntries(fams.map((f) => [f.id, estadoFamilia(f, { capa, grupos, datos }, CTX)])), [fams, capa, grupos, datos])

  const gotaFamilia = (f, i) => {
    const e = estados[f.id], Dibujo = DIBUJOS[f.id]
    const sinBase = e.total === 0 && f.id !== 'clima'
    // Cuántas capas de esta familia están prendidas (en «Clima y suelo» cuentan también los datos del clima).
    const prendidas = f.id === 'clima' ? datos.length + e.prendidos : e.prendidos
    return {
      clave: f.id, angulo: ANG_FAMILIAS[i], activa: e.activa, color: GOTA_FICHA, _fam: f,
      titulo: `${f.nombre}${sinBase ? ' (no se ve sobre esta base)' : e.parcial ? `, ${e.prendidos} de ${e.total} prendidas` : ''}${prendidas > 0 ? `. ${prendidas} ${prendidas === 1 ? 'capa prendida' : 'capas prendidas'}` : ''}.`,
      etiqueta: (
        <>
          <span className={cn('absolute inset-0 overflow-hidden rounded-[inherit]', sinBase && 'opacity-45')}><Dibujo /></span>
          {prendidas > 0 && (
            <span aria-hidden className="absolute -top-1.5 -right-1.5 z-10 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 font-semibold text-[0.6875rem] text-primary-foreground tabular-nums leading-none shadow-sm ring-2 ring-card">{prendidas}</span>
          )}
          <Pastilla activa={e.activa}>{f.nombre}</Pastilla>
        </>
      ),
    }
  }
  const gotaBase = (b, i, angulos) => ({
    clave: b.value, angulo: angulos[i], activa: capa === b.value, color: GOTA_FICHA, _base: b.value, titulo: `${b.label}: ${b.nota}`,
    etiqueta: (<><MiniBase base={b.value} tesela={tesela} /><Pastilla activa={capa === b.value}>{b.label}</Pastilla></>),
  })
  const opcionesUno = basico
    ? BASES.map((b, i) => gotaBase(b, i, ANG_BASICO))
    : [...fams.map(gotaFamilia), ...BASES.map((b, i) => gotaBase(b, i, ANG_BASES))]

  // Clima y suelo: los diez datos y el cielo, repartidos parejo en el anillo.
  const nClima = DIMENSIONES.length + 1
  const opcionesClima = [
    ...DIMENSIONES.map((d, i) => {
      const k = numeroDeDato(datos, d.id)
      return {
        clave: d.id, angulo: (i * 360) / nClima, activa: k > 0, color: GOTA_FICHA, _dato: d.id,
        titulo: `${d.label}${k === 1 ? '. Este se pinta en el mapa' : k > 1 ? '. Se lee en la tarjeta del punto' : ''}${d.id === 'precipitacion' ? lluviaDelMes(lluvia, mesVisto) : ''}`,
        etiqueta: (
          <>
            <span aria-hidden className="absolute inset-0 overflow-hidden rounded-[inherit]" style={{ background: 'color-mix(in srgb, white 90%, var(--tierra))' }}>
              <span className="absolute inset-[5px] rounded-full ring-1 ring-black/20" style={{ background: conicoDe(d.stops) }} />
              <span className="absolute inset-[16px] rounded-full bg-white/90 ring-1 ring-black/15" />
            </span>
            {d.id === 'precipitacion' && <AnilloLluvia mm={lluvia?.mm} mes={mesVisto} calma={calma} />}
            {k > 0 && <Insignia n={k} principal={k === 1} />}
            <Pastilla activa={k > 0}>{d.corto}</Pastilla>
          </>
        ),
      }
    }),
    {
      clave: 'cielo', angulo: (DIMENSIONES.length * 360) / nClima, activa: grupos.includes('cielo'), color: GOTA_FICHA, _grupo: 'cielo', titulo: `Cielo con nubes y lluvia, se ve al inclinar el mapa${lluviaDelMes(lluvia, mesVisto)}`,
      etiqueta: (<><span aria-hidden className="absolute inset-0 grid place-items-center overflow-hidden rounded-[inherit]" style={{ background: 'color-mix(in srgb, white 90%, var(--tierra))', color: 'var(--agua)' }}><CloudRainIcon className="size-6" strokeWidth={2} /></span><AnilloLluvia mm={lluvia?.mm} mes={mesVisto} calma={calma} /><Pastilla activa={grupos.includes('cielo')}>Cielo</Pastilla></>),
    },
  ]

  const elegirUno = (o) => {
    if (o._base) { fijarVista({ capa: o._base }); return }
    if (o._fam.id === 'clima') { setSemi(null); setNivel('clima'); return }
    if (toque.current && !toque.current.abierta) { setSemi(o._fam.id); toque.current = null; return } // en táctil el primer toque abre sus capas
    if (estados[o._fam.id].total === 0) return // sin capas en esta base: sus capas, deshabilitadas, dicen por qué
    fijarVista({ grupos: alternarFamilia(o._fam, vista, CTX) })
  }
  const elegirClima = (o) => {
    if (o._dato) fijarVista({ datos: (ds) => alternarDato(ds, o._dato) })
    else fijarVista({ grupos: (g) => (g.includes('cielo') ? g.filter((x) => x !== 'cielo') : [...g, 'cielo']) })
  }
  // La semi rueda: con el cursor sobre la familia o sobre ella; al salir espera CIERRE_MS (se cruza el hueco entre las dos).
  const famDe = (el) => {
    const b = el?.closest?.('[role=menuitemradio]')
    const aro = b?.closest('[data-nivel="uno"]')
    if (!aro) return null
    const f = opcionesUno[[...aro.querySelectorAll('[role=menuitemradio]')].indexOf(b)]?._fam
    return f && f.id !== 'clima' ? f : null
  }
  const cancelarCierre = () => { clearTimeout(cierre.current); cierre.current = null }
  const programarCierre = () => { if (!cierre.current) cierre.current = setTimeout(() => { cierre.current = null; setSemi(null) }, CIERRE_MS) }
  const alPasar = (e) => {
    if (basico || e.pointerType !== 'mouse') return
    if (e.target.closest?.('[data-semi]')) { cancelarCierre(); return }
    const f = famDe(e.target)
    if (f) { cancelarCierre(); setSemi(f.id) } else programarCierre()
  }
  const alPresionar = (e) => {
    if (basico) return
    if (e.pointerType === 'mouse') { toque.current = null; return }
    const f = famDe(e.target)
    toque.current = f ? { abierta: semi === f.id } : null
    if (!f && !e.target.closest?.('[data-semi]')) setSemi(null)
  }
  const alEnfocar = (e) => {
    if (basico || e.target.closest?.('[data-semi]')) return
    const f = famDe(e.target)
    if (f && e.target.matches?.(':focus-visible') && !e.relatedTarget?.closest?.('[data-semi]')) setSemi(f.id)
    else if (!f) setSemi(null)
  }
  const alDesenfocar = (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setSemi(null) }
  const enRueda = () => caja.current?.querySelector('[data-nivel="uno"]')
  const fichaDe = (id) => { const i = fams.findIndex((f) => f.id === id); return enRueda()?.querySelectorAll('[role=menuitemradio]')[i] }

  // Ángulo y tamaño con que cabe en pantalla, al abrirse (medido sobre la caja del mapa).
  useLayoutEffect(() => {
    const f = semi && fams.find((x) => x.id === semi)
    if (!f || !capaUno.current || !caja.current) { setGeo(null); return }
    const r = capaUno.current.getBoundingClientRect()
    const ang = ANG_FAMILIAS[fams.indexOf(f)]
    setGeo({ id: semi, ang, ...encajar(caja.current.getBoundingClientRect(), { x: r.left + r.width / 2, y: r.top + r.height / 2 }, tamUno, ang, f.grupos.length) })
  }, [semi]) // eslint-disable-line react-hooks/exhaustive-deps

  const teclas = (e) => {
    const enSemi = e.target.closest?.('[data-semi]')
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation()
      if (semi) { const id = semi; setSemi(null); fichaDe(id)?.focus({ preventScroll: true }); return }
      if (nivel === 'uno') onCerrar(); else setNivel('uno')
      return
    }
    const aro = caja.current?.querySelector(`[data-nivel="${nivel}"]`)
    const fichas = enSemi ? [...(enSemi.parentElement?.querySelectorAll('button[data-semi]') ?? [])] : aro ? [...aro.querySelectorAll('[role=menuitemradio]')] : []
    const k = fichas.indexOf(document.activeElement)
    if (e.key === 'Tab' && semi && fichas.length) { // Tab entra a las capas desde su familia y sale de ellas hacia ella
      const rueda = fichaDe(semi), capas = [...(capaUno.current?.querySelectorAll('button[data-semi]') ?? [])]
      if (!enSemi && !e.shiftKey && document.activeElement === rueda && capas.length) { e.preventDefault(); capas[0].focus() }
      else if (enSemi && e.shiftKey && enSemi === capas[0]) { e.preventDefault(); rueda?.focus({ preventScroll: true }) }
      return
    }
    const paso = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!paso || !fichas.length) return
    e.preventDefault()
    fichas[(k + paso + fichas.length) % fichas.length]?.focus()
  }

  const famSemi = semi && geo?.id === semi ? fams.find((f) => f.id === semi) : null
  const mensual = datos.some((id) => DIMENSIONES.find((d) => d.id === id)?.mes)
  const hoy = new Date().getMonth() + 1
  const tamClima = movil ? 360 : 440
  const centro = (texto) => (
    <span className="absolute inset-[3px] overflow-hidden rounded-full ring-2 ring-white">
      <MiniBase base={capa} tesela={tesela} />
      <span className="absolute inset-x-0 bottom-2 grid place-items-center"><span className="rounded-full bg-black/60 px-2 py-0.5 font-medium text-[0.6875rem] text-white leading-none">{texto}</span></span>
    </span>
  )

  if (!montado) return null
  const verUno = listo && nivel === 'uno', verClima = listo && nivel === 'clima'
  return (
    // layoutScroll: la caja se desplaza en pantallas bajas; sin él, el reacomodo de la rueda partiría de donde no es.
    <motion.div layoutScroll ref={caja} onKeyDown={teclas} onPointerDown={alPresionar} onPointerOver={alPasar} onPointerLeave={() => { if (!basico) programarCierre() }} onFocus={alEnfocar} onBlur={alDesenfocar} onContextMenu={(e) => e.preventDefault()}
      className={cn('absolute inset-0 z-(--z-menu) flex flex-col overflow-y-auto overscroll-contain', movil && 'pb-[var(--alto-dock,92px)]', sinPresion)}>
      <motion.div aria-hidden onClick={onCerrar} initial={false} animate={{ opacity: listo ? 1 : 0 }} transition={{ duration: calma ? 0 : 0.18 }} className="absolute inset-0 bg-background/75" />
      {/* Sin `relative`: la hoja que se va (popLayout) se ancla a la caja quieta, no a esta columna, que se vuelve a centrar
          al irse ella (anclada aquí brincaba 80 px hacia abajo). El z-10 funciona igual: es hija de un flex. */}
      <div className="pointer-events-none z-10 m-auto flex flex-col items-center gap-3 py-4">
        {/* La columna va centrada: cuando brota «Mes de los datos» la rueda sube media hoja. Se desliza con el resorte
            (solo posición, por transform: barato) en vez de saltar; al irse la hoja regresa igual. */}
        <motion.div layout="position" transition={calma ? { duration: 0 } : { layout: resortes.gota }} className="grid place-items-center">
          <div ref={capaUno} data-nivel="uno" className="relative col-start-1 row-start-1">
            <DropletRing abierto={verUno} elevar vaiven={false} tam={tamUno} label="Capas del mapa" tituloCentro="Cerrar" centro={centro('Cerrar')} onCentro={onCerrar}
              opciones={opcionesUno} onElegir={elegirUno} />
            <AnimatePresence>
              {famSemi && listo && <SemiRueda key={famSemi.id} fam={famSemi} capa={capa} grupos={grupos} tam={tamUno} geo={geo} ang={ANG_FAMILIAS[fams.indexOf(famSemi)]} calma={calma} alternar={(id) => fijarVista({ grupos: (g) => (g.includes(id) ? g.filter((x) => x !== id) : [...g, id]) })} />}
            </AnimatePresence>
          </div>
          {!basico && (
            <div data-nivel="clima" className="col-start-1 row-start-1">
              <DropletRing abierto={verClima} elevar vaiven={false} tam={tamClima} label="Clima y suelo" tituloCentro="Volver" centro={centro('Volver')} onCentro={() => setNivel('uno')}
                opciones={opcionesClima} onElegir={elegirClima} />
            </div>
          )}
        </motion.div>
        {/* popLayout: al irse, la hoja sale del flujo en ese mismo cuadro y la rueda baja mientras ella se recoge. */}
        <AnimatePresence mode="popLayout">
          {verClima && mensual && (
            <motion.div key="mes" variants={HOJA_MES} initial={calma ? false : 'oculta'} animate="visible" exit={calma ? undefined : 'fuera'}
              className="pointer-events-auto w-[min(20rem,calc(100vw-2rem))] origin-top rounded-2xl border bg-popover p-3 shadow-lg/10">
              <MesDeLosDatos mes={mes} mesActivo={mesDe({ mes })} hoy={hoy} fijarVista={fijarVista} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  )
}
