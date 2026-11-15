import { useEffect, useId, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { BuildingIcon, LoaderCircleIcon, MapPinIcon, SearchIcon, StoreIcon, XIcon } from 'lucide-react'
import { apiFetch } from '@/lib/apiCliente'
import { cn } from '@/lib/utils'

export const ZOOM = { city: 12.5, town: 13.5, village: 14.5, hamlet: 15.5, locality: 15, negocio: 17.5, photon: 15 }

/** Lugares de Yucatán (servidor) y, si casi no hay, de Photon (OSM, sin llave). [{ clase, nombre, lng, lat, sub }] */
export async function buscarLugares(texto) {
  if (texto.length < 2) return []
  const propios = await apiFetch(`/api/gis/lugares?q=${encodeURIComponent(texto)}&limite=8`).catch(() => [])
  let lista = (Array.isArray(propios) ? propios : []).map((x) => ({ ...x, sub: x.clase === 'negocio' ? [x.actividad, x.municipio].filter(Boolean).join(' · ') : x.municipio ?? 'Yucatán' }))
  if (lista.length < 3) {
    const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(texto)}&limit=5&lat=20.9&lon=-89.4&bbox=-93.5,16.5,-85.0,23.5`).then((x) => x.json()).catch(() => null)
    lista = lista.concat((r?.features ?? []).map((f) => ({ clase: 'photon', nombre: f.properties.name, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], sub: [f.properties.city, f.properties.state, f.properties.country].filter(Boolean).join(', ') })))
  }
  return lista
}
const ICONO = { city: BuildingIcon, town: BuildingIcon, negocio: StoreIcon }

/**
 * Buscar un lugar: primero en el servidor (pueblos, comisarías y negocios de Yucatán, con sus
 * coordenadas), y solo si casi no encuentra, en Photon (OpenStreetMap, sin llave). Elegir uno
 * vuela ahí con el zoom de lo que es. Flechas para moverse, Enter para ir, Esc para cerrar.
 */
export function Buscador({ onElegir, className }) {
  const [q, setQ] = useState('')
  const [res, setRes] = useState([])
  const [abierto, setAbierto] = useState(false)
  const [buscando, setBuscando] = useState(false)
  const [foco, setFoco] = useState(0)
  const id = useId()
  const turno = useRef(0)

  useEffect(() => {
    const texto = q.trim()
    if (texto.length < 2) { setRes([]); return undefined }
    const yo = ++turno.current
    const t = setTimeout(async () => {
      setBuscando(true)
      try {
        const propios = await apiFetch(`/api/gis/lugares?q=${encodeURIComponent(texto)}&limite=8`).catch(() => [])
        let lista = (Array.isArray(propios) ? propios : []).map((x) => ({ ...x, sub: x.clase === 'negocio' ? [x.actividad, x.municipio].filter(Boolean).join(' · ') : x.municipio ?? 'Yucatán' }))
        if (lista.length < 3) {
          const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(texto)}&limit=5&lat=20.9&lon=-89.4&bbox=-93.5,16.5,-85.0,23.5`).then((x) => x.json()).catch(() => null)
          lista = lista.concat((r?.features ?? []).map((f) => ({ clase: 'photon', nombre: f.properties.name, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], sub: [f.properties.city, f.properties.state, f.properties.country].filter(Boolean).join(', ') })))
        }
        if (yo === turno.current) { setRes(lista); setFoco(0) }
      } finally { if (yo === turno.current) setBuscando(false) }
    }, 250)
    return () => clearTimeout(t)
  }, [q])

  const elegir = (x) => { onElegir?.({ lng: x.lng, lat: x.lat, zoom: ZOOM[x.clase] ?? 15, nombre: x.nombre, sub: x.sub }); setAbierto(false) }
  const teclas = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setFoco((f) => Math.min(res.length - 1, f + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setFoco((f) => Math.max(0, f - 1)) }
    else if (e.key === 'Enter' && res[foco]) elegir(res[foco])
    else if (e.key === 'Escape') { setAbierto(false); e.currentTarget.blur() }
  }
  const visible = abierto && q.trim().length >= 2

  return (
    <div className={cn('relative w-full max-w-[340px]', className)}>
      <label className="flex h-10 items-center gap-2 rounded-full border bg-card/95 px-3.5 shadow-sm focus-within:ring-2 focus-within:ring-ring/30">
        {buscando ? <LoaderCircleIcon className="size-4 shrink-0 animate-spin text-muted-foreground" /> : <SearchIcon className="size-4 shrink-0 text-muted-foreground" />}
        <input value={q} onChange={(e) => { setQ(e.target.value); setAbierto(true) }} onFocus={() => setAbierto(true)} onBlur={() => setTimeout(() => setAbierto(false), 120)} onKeyDown={teclas}
          role="combobox" aria-expanded={visible} aria-controls={id} aria-label="Buscar un lugar o negocio" placeholder="Buscar un pueblo, lugar o negocio"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
        {q && <button type="button" onClick={() => { setQ(''); setRes([]) }} aria-label="Borrar la búsqueda" className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-accent"><XIcon className="size-3.5" /></button>}
      </label>
      <AnimatePresence>
        {visible && (
          <motion.ul id={id} role="listbox" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.14 }}
            className="absolute inset-x-0 top-12 z-30 max-h-80 overflow-y-auto rounded-2xl border bg-popover p-1 shadow-lg/10">
            {!res.length && <li className="px-3 py-2.5 text-muted-foreground text-sm">{buscando ? 'Buscando…' : 'No encontré ese lugar.'}</li>}
            {res.map((x, k) => {
              const I = ICONO[x.clase] ?? MapPinIcon
              return (
                <li key={`${x.clase}-${x.nombre}-${x.lat}-${k}`} role="option" aria-selected={k === foco}>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => elegir(x)} onMouseEnter={() => setFoco(k)}
                    className={cn('flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left', k === foco && 'bg-accent')}>
                    <span className={cn('grid size-7 shrink-0 place-items-center rounded-full', x.clase === 'negocio' ? 'bg-warning/14 text-warning-foreground' : 'bg-primary/10 text-primary')}><I className="size-3.5" /></span>
                    <span className="min-w-0"><b className="block truncate font-medium text-sm">{x.nombre}</b>{x.sub && <small className="block truncate text-muted-foreground text-xs">{x.sub}</small>}</span>
                  </button>
                </li>
              )
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  )
}
