import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MousePointerClickIcon, PlusIcon, RotateCcwIcon, Trash2Icon } from 'lucide-react'
import { DropletButton } from '@/components/devl/droplet-button'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/coss/table'
import { apiFetch } from '@/lib/apiCliente'
import { avisoOk, avisoInfo } from '@/lib/avisos'
import { confirmar } from '@/lib/confirmar'
import { asignarZonas, sincronizarZonas } from '@/lib/zonas'
import { pointInRing } from '@/mapa/geo'
import { chinchetaPozo } from '@/mapa/marcaParcela'
import { RUMBOS_POZO, rumbosLibres } from '@/mapa/planPozo'
import { colorDe, maplibregl } from '@/mapa/motor'
import { createPortal } from 'react-dom'
import { DropletRing } from '@/components/devl/droplet-ring'
import { colorDeZona } from '@/lib/zonaColor'

/**
 * Las zonas de riego en el asistente (paso 4 de NuevaParcelaModal.jsx en la app anterior): «Anexar
 * otra infraestructura» crea otra zona con su pozo, su bomba y sus paneles; los chips cambian la
 * zona activa; los mecates se reparten solos al pozo más cercano SOBRE LA TUBERÍA y «Ajustar
 * mecates» deja mandar uno a mano a la bomba activa.
 *
 * El pozo, la orientación y lo quitado de tubería de la zona ACTIVA son los de siempre del
 * asistente (pozo, orientacion, sinTuberia): así el mapa, la red y el equipo no cambian. Al cambiar
 * de zona se guardan los de la que se deja y se cargan los de la otra. Al pasar al paso 5 vuelve a
 * la Zona 1, que es la que se guarda con la parcela; las demás se guardan después (`sincronizar`).
 */
const VACIA = { pozo: null, orientacion: null, sinTuberia: new Set() }
const SIN_CARGA = { numeros: [], zonaDe: {}, fijadas: {}, sinT: {} }

export function useZonas({ abierta, editar, paso, rejilla, sembradas, pozo, setPozo, orientacion, setOrientacion, sinTuberia, setSinTuberia, setQuitandoTubo, setDistancia, redPara }) {
  const [activa, setActiva] = useState(1)
  const [numeros, setNumeros] = useState([1])
  const [guardadas, setGuardadas] = useState({}) // {numero: {pozo, orientacion, sinTuberia}} de las NO activas
  const [manual, setManual] = useState({}) // {clave: numero}: los mecates mandados a mano a una bomba
  const [ajustando, setAjustandoE] = useState(false)
  const carga = useRef(SIN_CARGA) // lo que la parcela ya tenía en la base (al editar)
  const viva = { pozo, orientacion, sinTuberia }
  const datosDe = (n) => (n === activa ? viva : guardadas[n] ?? VACIA)

  // Editar: las zonas como están guardadas. La activa la carga el asistente (su efecto de editar).
  useEffect(() => {
    if (!abierta || !editar?.p) return
    const p = editar.p
    const zs = p.zonas?.length ? p.zonas : [{ numero: 1, punto_equipo: p.punto_equipo, orientacion_equipo_grados: p.orientacion_equipo_grados, red_conduccion: p.red_conduccion }]
    const celdas = Object.entries(p.celdas ?? {})
    const fijadas = Object.fromEntries(celdas.filter(([, c]) => c?.zona_fijada).map(([k, c]) => [k, c.zona_numero ?? 1]))
    setNumeros(zs.map((z) => z.numero).sort((a, b) => a - b))
    setGuardadas(Object.fromEntries(zs.map((z) => [z.numero, { pozo: Array.isArray(z.punto_equipo) ? z.punto_equipo : null, orientacion: z.orientacion_equipo_grados ?? null, sinTuberia: new Set(z.red_conduccion?.sin_tuberia ?? []) }])))
    setManual(fijadas)
    carga.current = { numeros: zs.map((z) => z.numero), zonaDe: Object.fromEntries(celdas.map(([k, c]) => [k, c?.zona_numero ?? 1])), fijadas, sinT: Object.fromEntries(zs.map((z) => [z.numero, JSON.stringify([...(z.red_conduccion?.sin_tuberia ?? [])].sort())])) }
    setActiva(editar.zona ?? 1); setAjustandoE(false)
  }, [abierta, editar])

  const reiniciar = () => { setActiva(1); setNumeros([1]); setGuardadas({}); setManual({}); setAjustandoE(false); carga.current = SIN_CARGA }

  const activar = (n) => {
    if (n === activa) return
    setGuardadas((g) => ({ ...g, [activa]: viva }))
    const d = guardadas[n] ?? VACIA
    setPozo(d.pozo); setOrientacion(d.orientacion); setSinTuberia(new Set(d.sinTuberia)); setQuitandoTubo(false); setDistancia?.(null)
    setActiva(n)
  }
  // La que se guarda con la parcela es la 1: al paso 5 se vuelve a ella.
  useEffect(() => {
    if (paso !== 4) setAjustandoE(false)
    if (paso === 5 && activa !== 1) activar(1)
  }, [paso]) // eslint-disable-line react-hooks/exhaustive-deps

  // Del MÁXIMO y no de la cantidad (quitar la 2 con la 3 viva volvía a proponer la 3). Nace sin pozo.
  const anexar = () => {
    const n = Math.max(...numeros) + 1
    setNumeros((ns) => [...ns, n])
    activar(n)
    avisoInfo(`Zona ${n}: toca el mapa donde está su pozo.`)
  }
  const quitar = async (n) => {
    if (n === 1) return
    const d = datosDe(n)
    if (!(await confirmar({ titulo: `¿Quitar la Zona ${n}?`, descripcion: `${d.pozo ? 'Se quitan su pozo, su bomba y su tubería. ' : ''}Sus mecates pasan a la bomba más cercana de las que quedan.`, confirmar: 'Quitar', peligro: true }))) return
    const antes = { numeros, d, manual }
    if (activa === n) activar(1)
    setNumeros((ns) => ns.filter((x) => x !== n))
    setGuardadas((g) => { const c = { ...g }; delete c[n]; return c })
    setManual((m) => Object.fromEntries(Object.entries(m).filter(([, z]) => z !== n)))
    avisoOk(`Quitaste la Zona ${n}.`, { accion: { label: 'Deshacer', onClick: () => { setNumeros(antes.numeros); setGuardadas((g) => ({ ...g, [n]: antes.d })); setManual(antes.manual) } } })
  }
  const setAjustando = (v) => { setAjustandoE(v); if (v) setQuitandoTubo(false) }

  // De qué zona es cada mecate: el que se mandó a mano se queda; los demás, al pozo más cercano por
  // la retícula (gemelo de trazado.py::asignar_zonas; el servidor vuelve a repartir al guardar).
  const pozosClave = JSON.stringify(numeros.map((n) => [n, datosDe(n).pozo]))
  const zonaDeCelda = useMemo(() => {
    const vivas = new Set(numeros), salida = {}
    const fija = (k) => manual[k] != null && vivas.has(manual[k])
    for (const c of rejilla) { const b = carga.current.zonaDe[c.clave]; salida[c.clave] = fija(c.clave) ? manual[c.clave] : vivas.has(b) ? b : 1 }
    if (numeros.length < 2) return salida
    const zonas = JSON.parse(pozosClave).map(([numero, puntoEquipo]) => ({ numero, puntoEquipo }))
    try { Object.assign(salida, asignarZonas({ celdas: rejilla.map((c) => ({ clave: c.clave, esquinas: c.esquinas, zonaNumero: salida[c.clave], zonaFijada: fija(c.clave) })), zonas })) } catch { /* se queda el reparto anterior */ }
    return salida
  }, [rejilla, manual, pozosClave]) // eslint-disable-line react-hooks/exhaustive-deps

  // «Ajustar mecates»: tocar uno abre el anillo de gotas (DropletRing) sobre él, con una ficha por zona en su
  // color y el reparto automático al centro: se elige a qué bomba va, sin tener que cambiar de zona antes
  // (pedido: «al seleccionar si un mecate va a una zona u otra», con el menú de gotas de devl).
  const [eligiendo, setEligiendo] = useState(null) // { clave, ll } del mecate tocado
  const tocarMecate = (ll) => {
    const c = rejilla.find((x) => pointInRing(ll[0], ll[1], x.esquinas))
    if (!c) { avisoInfo('Ahí no hay ningún mecate. Toca uno de los cuadros del trazo.'); return }
    navigator.vibrate?.(8)
    setEligiendo({ clave: c.clave, ll })
  }
  /** Manda un mecate a la zona `n`, o lo devuelve al reparto automático con `null`. */
  const asignar = (clave, n) => {
    setManual((m) => { const x = { ...m }; if (n == null) delete x[clave]; else x[clave] = n; return x })
    setEligiendo(null)
  }
  useEffect(() => { if (!ajustando) setEligiendo(null) }, [ajustando])

  const sinPozo = numeros.length > 1 ? numeros.find((n) => !datosDe(n).pozo) : undefined
  const sembradosDe = (n) => [...sembradas].filter((k) => zonaDeCelda[k] === n).length

  // Al guardar (con la parcela ya guardada): las zonas extra al servidor, como MapPage.jsx.
  const sincronizar = (parcelaId) => {
    const extras = numeros.filter((n) => n >= 2).map((n) => {
      const d = datosDe(n)
      const sinT = [...d.sinTuberia].filter((k) => sembradas.has(k) && zonaDeCelda[k] === n).sort()
      let red // undefined = no se toca; null = que el servidor la vuelva a trazar
      if (JSON.stringify(sinT) !== (carga.current.sinT[n] ?? '[]')) {
        const r = sinT.length && d.pozo ? redPara(new Set([...sembradas].filter((k) => zonaDeCelda[k] === n && !d.sinTuberia.has(k))), d.pozo) : null
        red = !sinT.length ? null : r ? { tramos: r.tramos, ramales: r.ramales, bloque_de_celda: r.bloqueDeCelda, longitud_m: r.longitudM, codos: r.codos, bloques: r.bloques, sin_tuberia: sinT } : undefined
      }
      return { numero: n, pozo: d.pozo, orientacion: d.orientacion, red }
    })
    const nuevos = Object.fromEntries(Object.entries(manual).filter(([k, n]) => numeros.includes(n) && carga.current.fijadas[k] !== n))
    if (!extras.length && !carga.current.numeros.some((n) => n >= 2) && !Object.keys(nuevos).length) return Promise.resolve(true)
    return sincronizarZonas(parcelaId, extras, carga.current.numeros, nuevos)
  }

  return {
    activa, numeros, zonaDeCelda, ajustando, setAjustando, activar, anexar, quitar, reiniciar, tocarMecate, sincronizar, sembradosDe, datosDe,
    eligiendo, setEligiendo, asignar, manualDe: (k) => (numeros.includes(manual[k]) ? manual[k] : null),
    manuales: Object.values(manual).filter((n) => numeros.includes(n)).length,
    volverAlReparto: () => setManual({}),
    falta: sinPozo != null ? `Falta el pozo de la Zona ${sinPozo}` : null,
    // En el cuerpo de las celdas: solo los que ESTABAN fijados y ya no (los nuevos van en `fijar`).
    deCelda: (k) => (carga.current.fijadas[k] != null && manual[k] == null ? { zona_fijada: false } : {}),
    cambioManual: Object.keys(carga.current.fijadas).some((k) => manual[k] == null),
  }
}

const anillosDe = (g) => (g?.type === 'FeatureCollection' ? g.features.map((f) => f.geometry) : [g?.geometry ?? g])
  .flatMap((x) => (x?.type === 'Polygon' ? [x.coordinates[0]] : x?.type === 'MultiPolygon' ? x.coordinates.map((p) => p[0]) : []))
  .map((r) => r.slice(0, -1))
const nombreRumbo = (g) => RUMBOS_POZO[Math.round((((g % 360) + 360) % 360) / 45) % 8].nombre

/**
 * Reacomodo automático del equipo (decisión del usuario: «se reacomoda de forma automática y
 * avisa»). Si la zona del equipo de la zona que se edita choca (lo dijo `/validar-equipo`) y su rumbo
 * NO lo eligió la persona en esta sesión (el automático de una parcela nueva o el guardado de una
 * vieja), se gira el equipo alrededor del pozo, que no se mueve: los candidatos salen de
 * `planPozo.rumbosLibres` (los 8 rumbos y luego cada 5°, sin los que pisan algo conocido) y se
 * confirman con el servidor de 10 en 10 (cada tanda es UNA petición). El primero que pasa se aplica
 * y se avisa con «Deshacer». Si ninguno pasa, se queda bloqueado con la explicación de siempre.
 * El servidor sigue rechazando lo inválido al guardar: esto solo lo evita.
 */
export function useReacomodoEquipo({ abierta, editar, paso, vertices, propiaId, zona, pozo, orientacion, setOrientacion, rumbo, conflicto, parcelas }) {
  const elegidas = useRef(new Set()) // zonas cuyo rumbo eligió la persona: esas no se tocan
  const intentadas = useRef(new Set())
  const zonaRef = useRef(zona)
  zonaRef.current = zona
  const [estado, setEstado] = useState({})
  useEffect(() => { elegidas.current = new Set(); intentadas.current = new Set(); setEstado({}) }, [abierta, editar])
  const clave = pozo && vertices.length >= 3 ? JSON.stringify([vertices, zona, pozo, orientacion]) : null
  // Lo que elige la persona (anillo «Orientar el equipo» o arrastrar los paneles) manda.
  const elegir = useCallback((g) => { elegidas.current.add(zonaRef.current); setOrientacion(g) }, [setOrientacion])

  useEffect(() => {
    if (paso !== 4 || !clave || !conflicto || rumbo == null || elegidas.current.has(zona) || intentadas.current.has(clave)) return undefined
    // El pozo en agua no se arregla girando (no trae lo que estorba): eso lo explica Hojita.
    if (conflicto.codigo === 'equipo_suelo' && !conflicto.zonas) return undefined
    intentadas.current.add(clave)
    let vivo = true, termino = false
    setEstado({ clave, buscando: true })
    const anillo = (q) => (q.vertices ?? []).map((v) => (Array.isArray(v) ? v : [v.lng, v.lat]))
    const estorbos = [...(parcelas ?? []).filter((q) => q.id !== propiaId).map(anillo), ...anillosDe(conflicto.zonas)]
    const probados = new Set()
    const geometry = { type: 'Polygon', coordinates: [[...vertices, vertices[0]]] }
    const antes = orientacion
    ;(async () => {
      // ponytail: tope de 6 tandas (60 rumbos); los estorbos que va diciendo el servidor recortan el resto.
      for (let ronda = 0; ronda < 6; ronda++) {
        const tanda = rumbosLibres(vertices, pozo, rumbo, estorbos, probados).slice(0, 10)
        if (!tanda.length) break
        tanda.forEach((g) => probados.add(g))
        const r = await apiFetch('/api/gis/parcelas/validar-equipo', { method: 'POST', body: JSON.stringify({ geometry, parcela_id: propiaId, equipos: tanda.map((g, i) => ({ numero: i + 1, punto_equipo: pozo, orientacion_equipo_grados: g })) }) })
        if (!vivo) return
        const malos = new Map((r?.conflictos ?? []).map((c) => [c.numero, c]))
        const i = tanda.findIndex((_, k) => !malos.has(k + 1))
        if (i >= 0) {
          termino = true
          const g = tanda[i]
          const texto = `Giré tu equipo hacia el ${nombreRumbo(g)}: donde estaba, ${conflicto.texto}.`
          setOrientacion(g)
          setEstado({ clave: JSON.stringify([vertices, zona, pozo, g]), texto })
          avisoOk(texto, {
            descripcion: 'Tu pozo no se movió, solo los paneles y el controlador. Si prefieres acomodarlo tú, deshazlo.',
            duracion: 9000,
            accion: { label: 'Deshacer', onClick: () => {
              // ponytail: solo deshace en la misma zona; si ya cambiaste de zona, gíralo con «Orientar el equipo».
              if (zonaRef.current !== zona) return
              elegidas.current.add(zona); setOrientacion(antes); setEstado({})
            } },
          })
          return
        }
        for (const c of malos.values()) estorbos.push(...anillosDe(c.zonas))
      }
      termino = true
      setEstado({ clave, sinSalida: true })
    })().catch(() => { termino = true; if (vivo) setEstado({}) }) // sin red: se queda como está y el servidor decide al guardar
    return () => { vivo = false; if (!termino) intentadas.current.delete(clave) }
  }, [paso, clave, conflicto]) // eslint-disable-line react-hooks/exhaustive-deps

  const actual = estado.clave === clave ? estado : {}
  return { elegir, buscando: Boolean(actual.buscando && conflicto), sinSalida: Boolean(actual.sinSalida && conflicto), dicho: actual.texto ?? null }
}

/** El panel del paso 4: las zonas, anexar otra, ajustar sus mecates y quitarla. */
export function PanelZonas({ z }) {
  const varias = z.numeros.length > 1
  return (
    <section className="grid gap-2.5 rounded-2xl border bg-card p-3" data-guia="zonas" aria-label="Zonas de riego">
      <span><b className="block font-medium text-sm">{varias ? `${z.numeros.length} zonas de riego` : '¿Riegas desde más de un pozo?'}</b>
        <small className="text-muted-foreground text-xs">{varias ? 'Cada zona tiene su pozo, su bomba y sus paneles, y se calcula aparte.' : 'Anexa otra zona por cada pozo: cada una lleva su bomba y sus paneles.'}</small></span>
      {varias && (
        <div className="-mx-1 overflow-x-auto px-1 [scrollbar-width:none]">
          <LiquidSegments size="sm" aria-label="Zona que editas" value={z.activa} onValueChange={z.activar} className="touch-pan-x"
            options={z.numeros.map((n) => ({ value: n, label: <><span aria-hidden className="size-2.5 shrink-0 rounded-full ring-1 ring-white/70" style={{ background: colorDeZona(n) }} />Zona {n}</>, count: z.sembradosDe(n) }))} />
        </div>
      )}
      {varias && <p className="text-muted-foreground text-xs">{z.datosDe(z.activa).pozo ? `La Zona ${z.activa} riega ${z.sembradosDe(z.activa) === 1 ? 'un mecate sembrado' : `${z.sembradosDe(z.activa)} mecates sembrados`}. Los de las otras zonas se ven más oscuros.` : `Toca el mapa donde está el pozo de la Zona ${z.activa}.`}</p>}
      <div className="flex flex-wrap gap-2">
        <DropletButton size="sm" tone="neutral" onClick={z.anexar}><PlusIcon />Anexar otra infraestructura</DropletButton>
        {varias && <DropletButton size="sm" tone={z.ajustando ? 'primary' : 'neutral'} aria-pressed={z.ajustando} onClick={() => z.setAjustando(!z.ajustando)}><MousePointerClickIcon />{z.ajustando ? 'Listo' : 'Ajustar mecates'}</DropletButton>}
        {z.activa > 1 && <DropletButton size="sm" tone="destructive" onClick={() => z.quitar(z.activa)}><Trash2Icon />Quitar Zona {z.activa}</DropletButton>}
      </div>
      {z.ajustando && <p className="rounded-xl bg-info/10 px-3 py-2 text-info-foreground text-sm">Toca un mecate y elige en el anillo qué zona lo riega. Al centro, el reparto automático: lo riega el pozo más cercano.</p>}
      {varias && z.manuales > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-sm"><span className="flex-1">{z.manuales === 1 ? 'Un mecate movido' : `${z.manuales} mecates movidos`} a mano.</span>
          <button type="button" onClick={z.volverAlReparto} className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-primary text-xs hover:bg-primary/8"><RotateCcwIcon className="size-3.5" />Volver al reparto automático</button></p>
      )}
    </section>
  )
}

/**
 * En el mapa del paso 4, con varias zonas: los mecates de las OTRAS zonas más oscuros (como
 * `colorZonaInactiva` en la app anterior) y sus pozos como chinchetas con su número; tocar una
 * cambia a esa zona. Capas propias (zn-*) junto a las del asistente, sin tocar el Lienzo.
 */
export function ZonasEnMapa({ mapaRef, paso, rejilla, z }) {
  const [map, setMap] = useState(null)
  useEffect(() => {
    if (map) return undefined
    const t = setInterval(() => { const m = mapaRef.current?.mapa?.(); if (m?.getSource?.('np-celdas')) setMap(m) }, 300)
    return () => clearInterval(t)
  }, [mapaRef, map])
  const ver = paso === 4 && z.numeros.length > 1
  const datos = useMemo(() => ({ type: 'FeatureCollection', features: ver ? rejilla.filter((c) => z.zonaDeCelda[c.clave] !== z.activa).map((c) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...c.esquinas, c.esquinas[0]]] } })) : [] }), [ver, rejilla, z.zonaDeCelda, z.activa])
  const ultimo = useRef(datos)
  ultimo.current = datos
  useEffect(() => {
    if (!map) return undefined
    const poner = () => {
      if (map._removed || !map.getSource('np-celdas')) return
      if (!map.getSource('zn-otras')) {
        map.addSource('zn-otras', { type: 'geojson', data: ultimo.current })
        map.addLayer({ id: 'zn-otras', type: 'fill', source: 'zn-otras', paint: { 'fill-color': 'rgb(0,0,0)', 'fill-opacity': 0.42 } }, map.getLayer('np-rejilla') ? 'np-rejilla' : undefined)
      } else map.getSource('zn-otras').setData(ultimo.current)
    }
    poner()
    map.on('styledata', poner)
    return () => map.off('styledata', poner)
  }, [map, datos])
  // Los pozos de las demás zonas: quietos, con su número.
  const clave = ver ? JSON.stringify(z.numeros.filter((n) => n !== z.activa).map((n) => [n, z.datosDe(n).pozo]).filter(([, p]) => p)) : '[]'
  const activar = useRef(z.activar)
  activar.current = z.activar
  useEffect(() => {
    if (!map) return undefined
    const marcas = JSON.parse(clave).map(([n, p]) => {
      const el = chinchetaPozo()
      el.classList.add('zn-pozo')
      el.setAttribute('aria-label', `Pozo de la Zona ${n}: tócalo para editar esa zona`)
      el.setAttribute('role', 'button')
      const num = document.createElement('span')
      num.className = 'zn-pozo__num'
      num.textContent = n
      el.append(num)
      el.addEventListener('click', (e) => { e.stopPropagation(); activar.current(n) })
      return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(p).addTo(map)
    })
    return () => marcas.forEach((m) => m.remove())
  }, [map, clave])

  // El borde de cada mecate sembrado, del color de su zona (el mismo del anillo y del croquis).
  const bordes = useMemo(() => {
    const tinta = {} // colorDe toca el DOM: una vez por zona, no por mecate
    const de = (n) => (tinta[n] ??= colorDe(colorDeZona(n)))
    return ({ type: 'FeatureCollection', features: ver ? rejilla.filter((c) => z.zonaDeCelda[c.clave] != null).map((c) => ({ type: 'Feature', properties: { color: de(z.zonaDeCelda[c.clave]) }, geometry: { type: 'Polygon', coordinates: [[...c.esquinas, c.esquinas[0]]] } })) : [] })
  }, [ver, rejilla, z.zonaDeCelda])
  const ultimosBordes = useRef(bordes)
  ultimosBordes.current = bordes
  useEffect(() => {
    if (!map) return undefined
    const poner = () => {
      if (map._removed || !map.getSource('np-celdas')) return
      if (!map.getSource('zn-bordes')) {
        map.addSource('zn-bordes', { type: 'geojson', data: ultimosBordes.current })
        map.addLayer({ id: 'zn-bordes', type: 'line', source: 'zn-bordes', paint: { 'line-color': ['get', 'color'], 'line-width': 2.4, 'line-opacity': 0.95 } })
      } else map.getSource('zn-bordes').setData(ultimosBordes.current)
    }
    poner()
    map.on('styledata', poner)
    return () => map.off('styledata', poner)
  }, [map, bordes])

  // El anillo de gotas sobre el mecate tocado: sigue al mapa si se mueve; tocar fuera lo cierra.
  const [pos, setPos] = useState(null)
  const ll = z.eligiendo?.ll
  useEffect(() => {
    if (!map || !ll) { setPos(null); return undefined }
    const mover = () => { const q = map.project(ll); setPos({ x: q.x, y: q.y }) }
    mover()
    map.on('move', mover)
    return () => map.off('move', mover)
  }, [map, ll])
  const abierto = Boolean(z.eligiendo && pos)
  const anillo = useRef({ pos: { x: -999, y: -999 }, clave: null })
  if (abierto) anillo.current = { pos, clave: z.eligiendo.clave }
  if (!map) return null
  const actual = anillo.current.clave ? (z.manualDe(anillo.current.clave) ?? null) : null
  const tam = 196
  const opciones = z.numeros.map((n, i) => ({
    clave: `z${n}`, n, angulo: (360 / z.numeros.length) * i, color: colorDeZona(n), activa: actual === n,
    etiqueta: <b className="text-sm tabular-nums">{n}</b>, titulo: `Lo riega la Zona ${n}`,
  }))
  return createPortal(
    <>
      {abierto && <button type="button" aria-label="Cerrar el menú del mecate" onPointerDown={() => z.setEligiendo(null)} className="absolute inset-0 z-[18] cursor-default" />}
      <div className="pointer-events-none absolute z-[19] -translate-x-1/2 -translate-y-1/2" style={{ left: anillo.current.pos.x, top: anillo.current.pos.y }}>
        <DropletRing abierto={abierto} label="Qué zona riega este mecate" tam={tam} opciones={opciones}
          centro={<span className="grid place-items-center text-center font-semibold text-[10px] text-primary-foreground leading-tight">Auto</span>}
          centroActivo={actual == null} tituloCentro="Reparto automático: lo riega el pozo más cercano"
          onElegir={(o) => z.asignar(anillo.current.clave, o.n)} onCentro={() => z.asignar(anillo.current.clave, null)} />
      </div>
    </>,
    map.getContainer(),
  )
}

/** Al calcular con varias zonas: cada una con lo suyo, y el total de lo que se suma. */
export function ResumenZonas({ zonas, agregado }) {
  if (!(zonas?.length > 1)) return null
  const mx = (n, d = 0) => (n == null ? 'sin dato' : Number(n).toLocaleString('es-MX', { maximumFractionDigits: d }))
  return (
    <section className="rounded-2xl border bg-card p-3.5" aria-label="Cada zona">
      <b className="mb-2 block font-medium text-sm">Cada zona, con su bomba y sus paneles</b>
      {/* Compacta: en la hoja angosta (teléfono) la tabla se pasaba unos px y se desplazaba de lado (reportado). */}
      <Table variant="card" className="text-[13px] [&_td]:px-2 [&_th]:px-2 [&_th]:whitespace-normal [&_th]:leading-tight">
        <TableHeader><TableRow><TableHead>Zona</TableHead><TableHead className="text-right">Agua al día</TableHead><TableHead className="text-right">Paneles</TableHead><TableHead className="text-right">Costo</TableHead></TableRow></TableHeader>
        <TableBody>
          {zonas.map((z) => (
            <TableRow key={z.numero}>
              <TableCell className="font-medium">Zona {z.numero}</TableCell>
              {z.vacia || z.incompleta
                ? <TableCell colSpan={3} className="text-muted-foreground">{z.vacia ? 'No tiene nada sembrado' : 'Le faltan datos'}</TableCell>
                : (<>
                  <TableCell className="text-right tabular-nums">{mx(z.deficit_m3_dia, 1)} m³</TableCell>
                  <TableCell className="text-right tabular-nums">{mx(z.potencia_fv_kwp, 2)} kWp</TableCell>
                  <TableCell className="text-right tabular-nums">${mx(z.costo_total_mxn)}</TableCell>
                </>)}
            </TableRow>
          ))}
          <TableRow className="font-semibold">
            <TableCell>En total</TableCell>
            <TableCell className="text-right tabular-nums">{mx(agregado?.deficit_m3_dia, 1)} m³</TableCell>
            <TableCell className="text-right tabular-nums">{mx(agregado?.potencia_fv_kwp, 2)} kWp</TableCell>
            <TableCell className="text-right tabular-nums">${mx(agregado?.costo_total_mxn)}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </section>
  )
}
