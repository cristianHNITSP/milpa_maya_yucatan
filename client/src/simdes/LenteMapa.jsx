import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ChevronLeftIcon, CloudRainIcon, LayersIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { DropletRing } from '@/components/devl/droplet-ring'
import { cn } from '@/lib/utils'
import { BotonMapa } from '@/mapa/Brujula'
import { DIMENSIONES, mesDe } from '@/mapa/clima'
import { GRUPOS, grupoEnBase } from '@/mapa/estilo'
import { FAMILIAS, alternarDato, alternarFamilia, conicoDe, estadoFamilia, numeroDeDato, teselaEn } from '@/mapa/familias'
import { QueVer } from '@/mapa/QueVer'
import { MesDeLosDatos } from '@/mapa/PanelCapas'
import { BASES, useVista } from '@/mapa/vista'
import { DIBUJOS } from '@/simdes/dibujosLente'

// La lente (abajo a la derecha) y el anillo que abre: las bases del mapa y cuatro familias de «lo que ves».
// Un toque en una familia la prende o la apaga entera; mantenerla 450 ms muestra sus capas una por una.
// «Clima y suelo» abre su propio nivel con los datos del estado y el cielo.
const CTX = { grupos: GRUPOS, enBase: grupoEnBase }
const ESRI_SATELITE = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile'
const MANTENER_MS = 450
const SALIDA_MS = 900 // lo que tarda el anillo en recoger sus fichas antes de desmontarse
// Ángulos (grados horarios, 0 = arriba): las familias en el arco de arriba, las bases abajo; sin WebGL, solo las bases.
const ANG_FAMILIAS = [292.5, 337.5, 22.5, 67.5]
const ANG_BASES = [135, 180, 225]
const ANG_BASICO = [300, 0, 60]
const GOTA_FICHA = 'white' // el color de la ficha: el dibujo la cubre; sirve para el aro blanco de la que está activa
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

export function AnilloMapa({ abierto, onCerrar, mapa, basico = false, movil = false }) {
  const calma = useReducedMotion()
  const [{ capa, datos, grupos, mes }, fijarVista] = useVista()
  const tesela = useTesela(mapa, capa, abierto)
  const [montado, setMontado] = useState(false)
  const [listo, setListo] = useState(false)
  const [nivel, setNivel] = useState('uno') // 'uno' | 'clima' | 'capas:<familia>'
  const caja = useRef(null)
  const previo = useRef(null)
  const largo = useRef({ id: null, hecho: false })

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
  useEffect(() => () => clearTimeout(largo.current.id), [])

  // El foco entra al anillo al abrirlo y al cambiar de nivel (a la opción activa, o a la primera).
  useEffect(() => {
    if (!listo) return undefined
    const t = setTimeout(() => {
      const aro = caja.current?.querySelector(`[data-nivel="${nivel.startsWith('capas') ? 'capas' : nivel}"]`)
      ;(aro?.querySelector('[role=menuitemradio][aria-checked=true]') ?? aro?.querySelector('[role=menuitemradio]'))?.focus({ preventScroll: true })
    }, 60)
    return () => clearTimeout(t)
  }, [listo, nivel])

  const vista = { capa, grupos, datos }
  const estados = useMemo(() => Object.fromEntries(FAMILIAS.map((f) => [f.id, estadoFamilia(f, { capa, grupos, datos }, CTX)])), [capa, grupos, datos])

  const gotaFamilia = (f, i) => {
    const e = estados[f.id], Dibujo = DIBUJOS[f.id]
    const sinBase = e.total === 0 && f.id !== 'clima'
    return {
      clave: f.id, angulo: ANG_FAMILIAS[i], activa: e.activa, color: GOTA_FICHA, _fam: f,
      titulo: `${f.nombre}${sinBase ? ' (no se ve sobre esta base)' : e.parcial ? `, ${e.prendidos} de ${e.total} prendidas` : ''}. Mantén presionado para ver sus capas`,
      etiqueta: (
        <>
          <span className={cn('absolute inset-0 overflow-hidden rounded-[inherit]', sinBase && 'opacity-45')}><Dibujo /></span>
          <Pastilla activa={e.activa}>{f.nombre}{e.parcial && <span className="ms-1 font-normal text-muted-foreground tabular-nums">{e.prendidos} de {e.total}</span>}</Pastilla>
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
    : [...FAMILIAS.map(gotaFamilia), ...BASES.map((b, i) => gotaBase(b, i, ANG_BASES))]

  // Clima y suelo: los diez datos y el cielo, repartidos parejo en el anillo.
  const nClima = DIMENSIONES.length + 1
  const opcionesClima = [
    ...DIMENSIONES.map((d, i) => {
      const k = numeroDeDato(datos, d.id)
      return {
        clave: d.id, angulo: (i * 360) / nClima, activa: k > 0, color: GOTA_FICHA, _dato: d.id,
        titulo: `${d.label}${k === 1 ? '. Este se pinta en el mapa' : k > 1 ? '. Se lee en la tarjeta del punto' : ''}`,
        etiqueta: (
          <>
            <span aria-hidden className="absolute inset-0 overflow-hidden rounded-[inherit]" style={{ background: 'color-mix(in srgb, white 90%, var(--tierra))' }}>
              <span className="absolute inset-[5px] rounded-full ring-1 ring-black/20" style={{ background: conicoDe(d.stops) }} />
              <span className="absolute inset-[16px] rounded-full bg-white/90 ring-1 ring-black/15" />
            </span>
            {k > 0 && <Insignia n={k} principal={k === 1} />}
            <Pastilla activa={k > 0}>{d.corto}</Pastilla>
          </>
        ),
      }
    }),
    {
      clave: 'cielo', angulo: (DIMENSIONES.length * 360) / nClima, activa: grupos.includes('cielo'), color: GOTA_FICHA, _grupo: 'cielo', titulo: 'Cielo con nubes y lluvia, se ve al inclinar el mapa',
      etiqueta: (<><span aria-hidden className="absolute inset-0 grid place-items-center overflow-hidden rounded-[inherit]" style={{ background: 'color-mix(in srgb, white 90%, var(--tierra))', color: 'var(--agua)' }}><CloudRainIcon className="size-6" strokeWidth={2} /></span><Pastilla activa={grupos.includes('cielo')}>Cielo</Pastilla></>),
    },
  ]

  const elegirUno = (o) => {
    if (largo.current.hecho) { largo.current.hecho = false; return } // el toque que cerró un «mantener» no cuenta
    if (o._base) { fijarVista({ capa: o._base }); return }
    if (o._fam.id === 'clima') { setNivel('clima'); return }
    if (estados[o._fam.id].total === 0) { setNivel(`capas:${o._fam.id}`); return }
    fijarVista({ grupos: alternarFamilia(o._fam, vista, CTX) })
  }
  const elegirClima = (o) => {
    if (o._dato) fijarVista({ datos: (ds) => alternarDato(ds, o._dato) })
    else fijarVista({ grupos: (g) => (g.includes('cielo') ? g.filter((x) => x !== 'cielo') : [...g, 'cielo']) })
  }
  const abrirCapas = (o) => { if (o?._fam) setNivel(o._fam.id === 'clima' ? 'clima' : `capas:${o._fam.id}`) }

  // Mantener 450 ms sobre una familia = sus capas una por una (delegado: el anillo de devl solo da `onClick`).
  const opcionDeToque = (e) => {
    const b = e.target.closest?.('[role=menuitemradio]')
    const aro = b?.closest('[data-nivel="uno"]')
    if (!aro) return null
    const i = [...aro.querySelectorAll('[role=menuitemradio]')].indexOf(b)
    return opcionesUno[i] ?? null
  }
  const alPresionar = (e) => {
    if (basico || (e.button && e.pointerType === 'mouse')) return
    const o = opcionDeToque(e)
    if (!o?._fam) return
    clearTimeout(largo.current.id)
    largo.current = { hecho: false, id: setTimeout(() => { largo.current.hecho = true; navigator.vibrate?.(8); abrirCapas(o); setTimeout(() => { largo.current.hecho = false }, 700) }, MANTENER_MS), x: e.clientX, y: e.clientY }
  }
  const alSoltar = () => clearTimeout(largo.current.id)
  const alMover = (e) => { if (largo.current.id && Math.hypot(e.clientX - largo.current.x, e.clientY - largo.current.y) > 10) clearTimeout(largo.current.id) }

  const teclas = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (nivel === 'uno') onCerrar(); else setNivel('uno'); return }
    const aro = caja.current?.querySelector(`[data-nivel="${nivel.startsWith('capas') ? 'capas' : nivel}"]`)
    const fichas = aro ? [...aro.querySelectorAll('[role=menuitemradio]')] : []
    const k = fichas.indexOf(document.activeElement)
    if (e.key === 'Enter' && e.shiftKey && nivel === 'uno' && k >= 0) { e.preventDefault(); abrirCapas(opcionesUno[k]); return }
    const paso = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!paso || !fichas.length) return
    e.preventDefault()
    fichas[(k + paso + fichas.length) % fichas.length]?.focus()
  }

  const fam = nivel.startsWith('capas:') ? FAMILIAS.find((f) => f.id === nivel.slice(6)) : null
  const mensual = datos.some((id) => DIMENSIONES.find((d) => d.id === id)?.mes)
  const hoy = new Date().getMonth() + 1
  const tamUno = movil ? 330 : 380, tamClima = movil ? 360 : 440
  const centro = (texto) => (
    <span className="absolute inset-[3px] overflow-hidden rounded-full ring-2 ring-white">
      <MiniBase base={capa} tesela={tesela} />
      <span className="absolute inset-x-0 bottom-2 grid place-items-center"><span className="rounded-full bg-black/60 px-2 py-0.5 font-medium text-[0.6875rem] text-white leading-none">{texto}</span></span>
    </span>
  )

  if (!montado) return null
  const verUno = listo && nivel === 'uno', verClima = listo && nivel === 'clima'
  return (
    <div ref={caja} onKeyDown={teclas} onPointerDown={alPresionar} onPointerUp={alSoltar} onPointerCancel={alSoltar} onPointerMove={alMover} onContextMenu={(e) => e.preventDefault()}
      className={cn('absolute inset-0 z-(--z-menu) flex flex-col overflow-y-auto overscroll-contain', movil && 'pb-[var(--alto-dock,92px)]', sinPresion)}>
      <motion.div aria-hidden onClick={onCerrar} initial={false} animate={{ opacity: listo ? 1 : 0 }} transition={{ duration: calma ? 0 : 0.18 }} className="absolute inset-0 bg-background/75" />
      <div className="pointer-events-none relative z-10 m-auto flex flex-col items-center gap-3 py-4">
        <div className="grid place-items-center">
          <div data-nivel="uno" className="col-start-1 row-start-1">
            <DropletRing abierto={verUno} elevar vaiven={false} tam={tamUno} label="Capas del mapa" tituloCentro="Cerrar" centro={centro('Cerrar')} onCentro={onCerrar}
              opciones={opcionesUno} onElegir={elegirUno} />
          </div>
          {!basico && (
            <div data-nivel="clima" className="col-start-1 row-start-1">
              <DropletRing abierto={verClima} elevar vaiven={false} tam={tamClima} label="Clima y suelo" tituloCentro="Volver" centro={centro('Volver')} onCentro={() => setNivel('uno')}
                opciones={opcionesClima} onElegir={elegirClima} />
            </div>
          )}
        </div>
        {verUno && !basico && <p className="pointer-events-auto max-w-64 rounded-2xl border bg-card px-3 py-1.5 text-center text-muted-foreground text-xs shadow-sm">Mantén presionada una familia para ver sus capas</p>}
        {verClima && mensual && (
          <div className="pointer-events-auto w-[min(20rem,calc(100vw-2rem))] rounded-2xl border bg-popover p-3 shadow-lg/10">
            <MesDeLosDatos mes={mes} mesActivo={mesDe({ mes })} hoy={hoy} fijarVista={fijarVista} />
          </div>
        )}
      </div>
      <AnimatePresence>
        {fam && (
          <motion.section key={fam.id} role="dialog" aria-label={`Capas de ${fam.nombre}`} initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1, transition: { type: 'spring', stiffness: 420, damping: 24 } }} exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.1 } }}
            className="pointer-events-auto absolute top-1/2 left-1/2 z-20 max-h-[calc(100%-2rem)] w-[min(24rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-3xl border bg-popover p-3 text-popover-foreground shadow-lg/10">
            <PanelCapasDeFamilia fam={fam} estado={estados[fam.id]} capa={capa} grupos={grupos} setGrupos={(g) => fijarVista({ grupos: g })} volver={() => setNivel('uno')} cambiarBase={(v) => fijarVista({ capa: v })} />
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  )
}

// Las capas de UNA familia, una por una, con los interruptores de «Qué ver»; lo que esta base no deja ver no sale: solo se cuenta.
function PanelCapasDeFamilia({ fam, estado, capa, grupos, setGrupos, volver, cambiarBase }) {
  const ocultar = GRUPOS.map((g) => g.id).filter((id) => !estado.aplicables.includes(id))
  const dondeSi = BASES.filter((b) => b.value !== capa && fam.grupos.some((id) => { const g = GRUPOS.find((x) => x.id === id); return g && grupoEnBase(g, b.value) }))
  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-2">
        <Button size="icon-sm" variant="ghost" aria-label="Volver" onClick={volver}><ChevronLeftIcon /></Button>
        <h2 className="min-w-0 flex-1 truncate font-semibold text-base">{fam.nombre}</h2>
      </div>
      {estado.aplicables.length > 0 && <QueVer capa={capa} grupos={grupos} setGrupos={setGrupos} ocultar={ocultar} />}
      {estado.otraBase > 0 && <p className="px-1 text-muted-foreground text-xs">{estado.aplicables.length === 0 ? `Ninguna de sus capas se ve sobre ${BASES.find((b) => b.value === capa)?.label}.` : `${estado.otraBase} más en otra base.`}</p>}
      {estado.aplicables.length === 0 && dondeSi.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {dondeSi.map((b) => <Button key={b.value} size="sm" variant="outline" onClick={() => { cambiarBase(b.value); volver() }}>Ver sobre {b.label}</Button>)}
        </div>
      )}
    </div>
  )
}
