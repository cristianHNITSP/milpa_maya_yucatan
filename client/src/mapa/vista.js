// Lo que se ve en el mapa (base, datos del clima, «Qué ver») y dónde estaba la cámara: se
// recuerda en este aparato y lo comparten el mapa grande y el asistente de la parcela nueva,
// para que pasar de uno a otro no cambie de lugar ni de aspecto.
import { useSyncExternalStore } from 'react'
import { DIMENSIONES, mesDe } from './clima'
import { GRUPOS_IDS, GRUPOS_POR_DEFECTO } from './estilo'

// «Qué ver» se recuerda en este aparato.
// Lo que la persona dejó elegido en el mapa (base, dato del clima y «Qué ver»), para que al volver
// el mapa nazca ya así. Los grupos nuevos (que no existían cuando se guardó) entran prendidos.
export const VISTA = 'simdes:mapa-vista'
export function leerVista() {
  try {
    const v = JSON.parse(localStorage.getItem(VISTA)) ?? {}
    const viejos = JSON.parse(localStorage.getItem('simdes:mapa-grupos')) // la versión anterior: solo la lista
    const lista = Array.isArray(v.grupos) ? v.grupos : Array.isArray(viejos) ? viejos : GRUPOS_POR_DEFECTO
    const vistos = Array.isArray(v.vistos) ? v.vistos : Array.isArray(viejos) ? viejos : GRUPOS_POR_DEFECTO
    const nuevos = GRUPOS_POR_DEFECTO.filter((g) => !vistos.includes(g))
    // De antes: «Clima y suelo» era una base con UN dato; hoy los datos van sobre cualquier base.
    const datos = Array.isArray(v.datos) ? v.datos.filter((id) => DIMENSIONES.some((d) => d.id === id)) : v.capa === 'clima' && v.dim ? [v.dim] : []
    const mes = Number.isInteger(v.mes) && v.mes >= 1 && v.mes <= 12 ? v.mes : null // null = el de hoy
    return { capa: BASES.some((b) => b.value === v.capa) ? v.capa : 'satelite', mes, datos, grupos: [...lista.filter((g) => GRUPOS_IDS.includes(g)), ...nuevos] }
  } catch { return { capa: 'satelite', mes: null, datos: [], grupos: GRUPOS_POR_DEFECTO } }
}
export const guardarVista = (v) => { try { localStorage.setItem(VISTA, JSON.stringify({ ...v, vistos: GRUPOS_POR_DEFECTO })) } catch { /* sin almacenamiento: solo esta visita */ } }
export const BASES = [
  { value: 'satelite', label: 'Satélite', nota: 'Foto real del terreno', muestra: 'linear-gradient(135deg, #2f4a2a, #5d7a3e 55%, #a89a6a)' },
  { value: 'relieve', label: 'Relieve', nota: 'Las formas del terreno', muestra: 'repeating-radial-gradient(circle at 30% 60%, #efe9da 0 5px, #d9cfb6 5px 6px)' },
  { value: 'ciudad', label: 'Calles', nota: 'Calles, agua y pueblos', muestra: 'linear-gradient(120deg, transparent 46%, #fff 46% 54%, transparent 54%), linear-gradient(30deg, transparent 47%, #fff 47% 52%, transparent 52%), #ece6d8' },
]

const CAMARA = 'simdes:mapa-camara'
/** {center, zoom, bearing, pitch} de la última vez, o null. */
export function leerCamara() {
  try {
    const c = JSON.parse(localStorage.getItem(CAMARA))
    return Array.isArray(c?.center) && Number.isFinite(c.zoom) ? c : null
  } catch { return null }
}
/**
 * «Ubicar» una parcela: deja guardada la cámara YA encuadrándola, para que el mapa NAZCA ahí (sin
 * abrir en otro lado y luego volar; reportado: «pantallas que parpadean, se abren y cierran»).
 */
export function camaraEnParcela(p) {
  const v = (p?.vertices ?? []).map((q) => (Array.isArray(q) ? q : [q.lng, q.lat]))
  if (v.length < 3 && !Array.isArray(p?.centroide)) return
  const xs = v.map((q) => q[0]), ys = v.map((q) => q[1])
  const centro = Array.isArray(p.centroide) ? p.centroide : [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]
  // Que la parcela ocupe ~un tercio de una pantalla de teléfono (360 px de ancho).
  const lat = centro[1], mLng = 111320 * Math.cos((lat * Math.PI) / 180)
  const diagM = v.length >= 3 ? Math.hypot((Math.max(...xs) - Math.min(...xs)) * mLng, (Math.max(...ys) - Math.min(...ys)) * 110540) : 200
  const zoom = Math.max(13.5, Math.min(18, Math.log2((156543.03 * Math.cos((lat * Math.PI) / 180) * 120) / Math.max(30, diagM))))
  const previa = leerCamara()
  try { localStorage.setItem(CAMARA, JSON.stringify({ center: centro, zoom, bearing: previa?.bearing ?? 0, pitch: previa?.pitch ?? 0 })) } catch { /* solo esta visita */ }
}

export function guardarCamara(map) {
  try {
    const { lng, lat } = map.getCenter()
    localStorage.setItem(CAMARA, JSON.stringify({ center: [lng, lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() }))
  } catch { /* sin almacenamiento: solo esta visita */ }
}

// ── El estado compartido ────────────────────────────────────────────────────
// Una sola copia VIVA de «qué se ve» (base, datos del estado y «Qué ver»): el mapa grande y el asistente
// de la parcela nueva leen y escriben aquí, así que cambiar algo en uno se ve en el otro al instante,
// aunque los dos estén montados a la vez (antes cada uno tenía su copia y solo se leía al abrir).
let actual = leerVista()
const oyentes = new Set()
const suscribir = (f) => { oyentes.add(f); return () => oyentes.delete(f) }
export const obtenerVista = () => actual

/** Cambia parte de la vista (acepta valores o funciones del valor anterior): se guarda y se avisa a todos. */
export function fijarVista(cambios) {
  const nuevo = { ...actual }
  for (const [k, v] of Object.entries(cambios)) nuevo[k] = typeof v === 'function' ? v(actual[k]) : v
  actual = nuevo
  guardarVista(actual)
  oyentes.forEach((f) => f())
}
// Otra pestaña del mismo navegador cambió la vista.
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === VISTA) { actual = leerVista(); oyentes.forEach((f) => f()) } })

/** `[{ capa, datos, grupos }, fijarVista]`, reactivo. */
export const useVista = () => [useSyncExternalStore(suscribir, obtenerVista), fijarVista]
