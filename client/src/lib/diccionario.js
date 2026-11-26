import { apiFetch } from './apiCliente'

/**
 * El diccionario del bot (GET /api/catalogo/diccionario): las unidades con su factor, los campos con lo que
 * el cálculo hace con ellos y las formas que el bot aprendió. Una sola petición por sesión (caché en memoria;
 * `recargarDiccionario()` la repite). Si la API no contesta, devuelve null y todo sigue como sin él.
 */
let cache = null
export function diccionario() {
  cache ??= apiFetch('/api/catalogo/diccionario').catch(() => { cache = null; return null })
  return cache
}
export const recargarDiccionario = () => { cache = null; return diccionario() }

/** «m³/h», «M.C.A.» → «m3/h», «mca»: la forma en que el diccionario compara las grafías. */
export const limpiarUnidad = (t) => String(t ?? '').normalize('NFKC').toLowerCase().replace(/³/g, '3').replace(/²/g, '2').replace(/[\s.]+/g, '')

/**
 * Las unidades de una magnitud como la usa el formulario: [{ etiqueta, grafias, factor }] con el factor a la
 * unidad base de la magnitud. «carga» (la que pide el pozo) es largo más presión, y «diametro» mm más pulgadas.
 */
export function unidadesDe(dic, magnitud) {
  const mags = dic?.magnitudes
  if (!mags || Array.isArray(mags)) return []
  const de = (k) => mags[k]?.unidades ?? []
  const grupos = magnitud === 'carga' ? [...de('largo'), ...de('presion')]
    : magnitud === 'diametro' ? [...de('diametro_mm'), ...de('pulgadas').map((u) => ({ ...u, factor: u.factor * 25.4 }))]
      : de(magnitud)
  return grupos.map((u) => ({ etiqueta: u.grafias[0], grafias: u.grafias, factor: u.factor }))
}

/**
 * Convierte `valor` escrito en `desde` (una unidad de la lista) a la unidad canónica del campo (`base`, su grafía).
 * Devuelve null si no se puede. Redondea a 6 cifras significativas.
 */
export function convertir(valor, desde, destino) {
  if (!desde || !destino || !Number.isFinite(valor)) return null
  return Number((valor * desde.factor / destino.factor).toPrecision(6))
}

/** La unidad de la lista que lleva esta grafía (ya limpia). */
export const unidadConGrafia = (unidades, grafia) => unidades.find((u) => u.grafias.some((g) => limpiarUnidad(g) === limpiarUnidad(grafia)))

/** Lo que el servidor dice de cada campo (usa el cálculo, para qué): { 'bomba.carga_max_m': {...} }. */
export const camposPorClave = (dic) => Object.fromEntries((dic?.campos ?? []).map((c) => [`${c.tipo_producto}.${c.campo}`, c]))

/** Las formas que el bot aprendió de las correcciones: GET /api/catalogo/formas-aprendidas (`estado`: aprendida, aprobada o rechazada). */
export const formasAprendidas = ({ estado, pagina = 1, porPagina = 50 } = {}) => {
  const p = new URLSearchParams({ pagina, por_pagina: porPagina })
  if (estado) p.set('estado', estado)
  return apiFetch(`/api/catalogo/formas-aprendidas?${p}`).then((d) => ({ formas: d.items ?? [], total: d.total ?? d.meta?.total ?? (d.items ?? []).length }))
}
/** La revisión a mano: PATCH con `aprobada` o `rechazada`. El bot deja de usar una rechazada en menos de un minuto. */
export const revisarForma = (id, estado) => apiFetch(`/api/catalogo/formas-aprendidas/${id}`, { method: 'PATCH', body: JSON.stringify({ estado }) }).then((d) => d.forma)
