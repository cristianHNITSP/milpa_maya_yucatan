import { useCallback, useEffect, useRef, useState } from 'react'
import { apiFetch } from './apiCliente'
import { avisoAdvertencia, avisoError, avisoOk } from './avisos'
import { RECONECTADO, suscribir } from './hub'
import { usePanelVivo } from './panel'

/**
 * El catálogo, los candidatos y el bot que busca en tiendas, contra la API real.
 * Las reglas son las de la app (frontend/src/utils/catalogoAdmin.js y
 * busquedasEnCurso.js); aquí van compactas, sin reinterpretarlas.
 *
 *   base       dónde vive el recurso: el equipo en /api/catalogo; cultivo y método
 *              de riego en /api/parcelas; los parámetros del motor en /api/calculos.
 *   campo      el arreglo dentro de la respuesta.
 *   ciclo      tiene papelera (eliminar → restaurar → borrar para siempre). Los
 *              parámetros no: borrar ya es el final.
 *   activo     se puede retirar sin eliminar (pide ?todos=1 para verlos).
 *   tipo       el singular del backend para candidatos y para el bot.
 */
export const RECURSOS = {
  bombas: { base: '/api/catalogo', campo: 'bombas', ciclo: true, tipo: 'bomba' },
  paneles: { base: '/api/catalogo', campo: 'paneles', ciclo: true, tipo: 'panel_solar' },
  controladores: { base: '/api/catalogo', campo: 'controladores', ciclo: true, tipo: 'controlador' },
  tuberias: { base: '/api/catalogo', campo: 'tuberias', ciclo: true, tipo: 'tuberia' },
  cultivos: { base: '/api/parcelas', campo: 'cultivos', ciclo: true, activo: true },
  'metodos-riego': { base: '/api/parcelas', campo: 'metodos_riego', ciclo: true, activo: true },
  parametros: { base: '/api/calculos', campo: 'parametros', ciclo: false },
}
export const RECURSO_DE_TIPO = { bomba: 'bombas', panel_solar: 'paneles', controlador: 'controladores', tuberia: 'tuberias' }
const ruta = (r, id = '', resto = '') => `${RECURSOS[r].base}/${r}${id !== '' ? `/${id}` : ''}${resto}`

export async function listar(recurso, { eliminados = false, desde = null, hasta = null } = {}) {
  const p = new URLSearchParams()
  if (desde) p.set('desde', desde)
  if (hasta) p.set('hasta', hasta)
  if (eliminados) p.set('eliminados', '1')
  if (RECURSOS[recurso].activo) p.set('todos', '1')
  // Los parámetros PLANOS: una fila por parámetro y escenario, cada una con su id.
  if (recurso === 'parametros') p.set('plano', '1')
  const q = p.toString()
  const d = await apiFetch(`${ruta(recurso)}${q ? `?${q}` : ''}`)
  return d[RECURSOS[recurso].campo] ?? []
}
export const crear = (r, datos) => apiFetch(ruta(r), { method: 'POST', body: JSON.stringify(datos) })
export const actualizar = (r, id, datos) => apiFetch(ruta(r, id), { method: 'PATCH', body: JSON.stringify(datos) })
export const eliminar = (r, id) => apiFetch(ruta(r, id), { method: 'DELETE' })
export const restaurar = (r, id) => apiFetch(ruta(r, id, '/restaurar'), { method: 'POST' })
export const purgar = (r, id) => apiFetch(ruta(r, id, '/permanente'), { method: 'DELETE' })

/* ── Varios a la vez: una petición; el servidor corre la regla fila por fila y dice cuáles sí y cuáles no ── */
const varios = (r, resto, ids) => apiFetch(`${RECURSOS[r].base}/${r}/${resto}`, { method: 'POST', body: JSON.stringify({ ids }) })
export const eliminarVarios = (r, ids) => varios(r, 'eliminar-varios', ids)
export const restaurarVarios = (r, ids) => varios(r, 'restaurar-varios', ids)
export const purgarVarios = (r, ids) => varios(r, 'eliminar-varios/permanente', ids)

/* ── Tiendas (enlaces de compra) de un producto del equipo ── */
const enl = (r, id, resto = '') => `/api/catalogo/${r}/${id}/enlaces${resto}`
export const listarEnlaces = (r, id, { eliminados = false } = {}) => apiFetch(enl(r, id, eliminados ? '?eliminados=1' : '')).then((d) => d.enlaces ?? [])
export const crearEnlace = (r, id, datos) => apiFetch(enl(r, id), { method: 'POST', body: JSON.stringify(datos) })
export const actualizarEnlace = (r, id, e, datos) => apiFetch(enl(r, id, `/${e}`), { method: 'PATCH', body: JSON.stringify(datos) })
export const eliminarEnlace = (r, id, e) => apiFetch(enl(r, id, `/${e}`), { method: 'DELETE' })
export const restaurarEnlace = (r, id, e) => apiFetch(enl(r, id, `/${e}/restaurar`), { method: 'POST' })
export const purgarEnlace = (r, id, e) => apiFetch(enl(r, id, `/${e}/permanente`), { method: 'DELETE' })
/** Precios y descuentos que ha tenido el producto (incluidas tiendas ya eliminadas). */
export const historialEnlaces = (r, id) => apiFetch(enl(r, id, '/historial')).then((d) => d.historial ?? [])

/* ── Versiones de la ficha (solo el equipo): cada edición se archiva y se puede volver ── */
/** Los PDF que trajo el candidato con que se aprobó este producto (ficha, manual, curva...). */
export const documentosDeProducto = (r, id) => apiFetch(`/api/catalogo/${r}/${id}/documentos`).then((d) => d.documentos ?? [])
export const listarVersiones = (r, id) => apiFetch(`/api/catalogo/${r}/${id}/versiones`).then((d) => d.versiones ?? [])
export const restaurarVersion = (r, id, version) => apiFetch(`/api/catalogo/${r}/${id}/versiones/${version}/restaurar`, { method: 'POST' })

/* ── Buscar más tiendas de UN producto (los hallazgos quedan "por revisar" en el producto, no en Candidatos) ── */
export const candidatosDeProducto = (r, id) => apiFetch(`/api/catalogo/${r}/${id}/candidatos-pendientes`).then((d) => d.candidatos ?? [])
/** La tabla comparativa: `campos` finales elegidos columna por columna; `aprobar` se suman como tienda; `descartar` salen de la cola. */
export const compararYAprobar = (tipo, productoId, { campos, aprobar, descartar }) =>
  apiFetch('/api/catalogo/candidatos/comparar-y-aprobar', { method: 'POST', body: JSON.stringify({ tipo_producto: tipo, producto_id: productoId, campos, aprobar, descartar }) }).then(yRevisado([...(aprobar ?? []), ...(descartar ?? [])]))
/** Un candidato revisado a media búsqueda la cancela (el servidor la detiene antes de la página siguiente): se dice ya. */
const CANCELANDO = 'Cancelando: el producto ya se revisó'
function cancelandoBusquedas(ids) {
  for (const id of ids) {
    const k = `candidato:${id}`, b = busquedas[k]
    if (b && !b.terminadaEn) escribir(k, { paso: CANCELANDO, pasos: pasoNuevo(b, CANCELANDO) })
  }
}
const yRevisado = (ids) => (r) => { cancelandoBusquedas(ids); return r }
export const descartarVariosCandidatos = (ids, nota = '') => apiFetch('/api/catalogo/candidatos/descartar-varios', { method: 'POST', body: JSON.stringify({ ids, nota }) }).then(yRevisado(ids))

/** "Así cambiaría tu parcela": la parcela calculada con el valor de siempre y con éste, SIN guardar nada. */
export const simularParametro = ({ clave, escenario, valor, parcelaId }) =>
  apiFetch('/api/calculos/parametros/simular', { method: 'POST', body: JSON.stringify({ clave, escenario, valor, ...(parcelaId ? { parcela_id: parcelaId } : {}) }) })

/* ── Candidatos ── */
export async function listarCandidatos({ tipo = null, origen = '', completo = false, desde = null, hasta = null, pagina = 1, porPagina = 20 } = {}) {
  const p = new URLSearchParams({ estado: 'pendiente', pagina: String(pagina), por_pagina: String(porPagina) })
  if (desde) p.set('desde', desde)
  if (hasta) p.set('hasta', hasta)
  if (tipo) p.set('tipo_producto', tipo)
  if (origen) p.set('origen', origen)
  if (completo) p.set('completo', '1')
  return apiFetch(`/api/catalogo/candidatos?${p}`)
}
/** Calendario por día y hora (Mérida): `{ desde, hasta, celdas: [{ dia, hora, n }], total }`. */
export const candidatosPorHora = ({ dias = 14, tipo = null } = {}) =>
  apiFetch(`/api/catalogo/candidatos/por-hora?${new URLSearchParams({ dias: String(dias), ...(tipo ? { tipo_producto: tipo } : {}) })}`)
export const productosPorHora = (recurso, { dias = 14 } = {}) =>
  apiFetch(`/api/catalogo/${recurso}/por-hora?dias=${dias}`)
/** Corregir a mano un candidato pendiente (marca, modelo, precio_mxn, tienda), sin aprobarlo. */
export const editarCandidato = (id, cambios) => apiFetch(`/api/catalogo/candidatos/${id}`, { method: 'PATCH', body: JSON.stringify(cambios) })
export const descartarCandidato = (id, nota = '') => apiFetch(`/api/catalogo/candidatos/${id}/descartar`, { method: 'POST', body: JSON.stringify({ nota }) }).then(yRevisado([id]))
/** `nuevo`: `datos` son los campos de alta (prellenados del candidato). `actualizar_ficha`: solo `campos` elegidos sobre `productoId`. */
export const aprobarCandidato = (id, { modo, datos, campos, productoId, estimados }) =>
  apiFetch(`/api/catalogo/candidatos/${id}/aprobar`, { method: 'POST', body: JSON.stringify({ modo, datos, campos, producto_id: productoId, ...(estimados ? { estimados } : {}) }) }).then(yRevisado([id]))

/** Lo que el asistente estimaría para las casillas vacías: { campo: { valor, metodo, n } }. No escribe nada. */
export const estimar = (tipoProducto, datos) =>
  apiFetch('/api/catalogo/estimar', { method: 'POST', body: JSON.stringify({ tipo_producto: tipoProducto, datos }) })

/* ── El bot: búsquedas en tiendas ─────────────────────────────────────────
 * El estado vive en el MÓDULO, no en la pantalla (busquedasEnCurso.js): si la
 * pantalla se desmonta, el worker sigue y los avisos del hub no caen al vacío.
 * La clave es la del servidor: `categoria:bomba`, `bomba:123`, `candidato:45`.
 * Sin señales en cinco minutos, se da por perdida. */
const SIN_SENALES_MS = 5 * 60 * 1000
/* Lo que vive en la BASE (catalogo.busqueda_tiendas, ver backend app/catalogo/busquedas.py):
 * el estado real de cada búsqueda —también la pausa y su castigo— y los avisos de lo que
 * terminó. Aquí solo se refleja: al cargar, al volver la conexión y por el hub
 * (BUSQUEDA_TIENDAS_ESTADO llega a TODOS los aparatos de la cuenta). Recargar, cambiar de
 * aparato o reiniciar el servidor no lo reinicia. */
let busquedas = {}
let historial = [] // las terminadas, tal cual las da el servidor (los avisos)
let sesgo = 0 // reloj del servidor − reloj de este aparato
const oyentes = new Set()
const oyentesHistorial = new Set()
const vigias = new Map()
const avisar = () => oyentes.forEach((cb) => cb(busquedas))
const avisarHistorial = () => oyentesHistorial.forEach((cb) => cb(historial))
const escribir = (clave, campos) => {
  const base = busquedas[clave] ?? { clave, titulo: tituloDe(clave), arrancadaEn: Date.now(), progreso: 0, pasos: [], terminadaEn: null, error: null, nuevos: null }
  busquedas = { ...busquedas, [clave]: { ...base, ...campos } }
  avisar()
}
const ms = (iso) => (iso ? Date.parse(iso) - sesgo : null)
const VIVOS = ['cola', 'corriendo', 'pausando', 'pausada', 'reanudando']
const FRASE_ESTADO = { pausando: 'Pausando: termino esta página y me detengo', pausada: 'En pausa: lo encontrado ya quedó en Candidatos', reanudando: 'Reanudando donde se quedó' }
function alHistorial(fila) {
  if (!fila || VIVOS.includes(fila.estado)) return
  historial = [fila, ...historial.filter((h) => h.id !== fila.id)].sort((a, b) => Date.parse(b.creada_en) - Date.parse(a.creada_en)).slice(0, 20)
  avisarHistorial()
}
/** Lo que dice el servidor de UNA búsqueda (respuesta o aviso del hub) → aquí. */
function aplicarFila(fila, ahoraServidor) {
  if (!fila?.clave) return
  if (ahoraServidor) sesgo = Date.parse(ahoraServidor) - Date.now()
  if (!VIVOS.includes(fila.estado)) { alHistorial(fila); return }
  let b = busquedas[fila.clave]
  // Viene con su bitácora (al recargar, o al volver a pedir la que ya corría): se parte de ella.
  if (!b && fila.pasos) { b = desdeServidor(fila); busquedas = { ...busquedas, [fila.clave]: b } }
  const cambio = b?.estado !== fila.estado
  const campos = {
    busquedaId: fila.id, estado: fila.estado, terminadaEn: null,
    bloqueadaHasta: ms(fila.pausa_bloqueada_hasta), pausadaEn: ms(fila.pausada_en),
    ...(b ? {} : { arrancadaEn: ms(fila.creada_en) ?? Date.now(), fase: fila.estado === 'cola' ? 'cola' : 'tiendas', tiendas: [] }),
  }
  if (cambio && FRASE_ESTADO[fila.estado]) {
    campos.paso = FRASE_ESTADO[fila.estado]
    campos.pasos = pasoNuevo(b, FRASE_ESTADO[fila.estado])
  }
  escribir(fila.clave, campos)
  // En pausa no hay señales y no por eso está perdida.
  if (fila.estado === 'pausada') { clearTimeout(vigias.get(fila.clave)); vigias.delete(fila.clave) } else vigilar(fila.clave)
}
/** Las de esta cuenta, desde la base (al entrar, al reconectar). */
export async function cargarBusquedas() {
  try {
    const r = await apiFetch('/api/catalogo/busquedas')
    sesgo = Date.parse(r.ahora) - Date.now()
    historial = (r.busquedas ?? []).filter((f) => !VIVOS.includes(f.estado))
    avisarHistorial()
    for (const f of r.busquedas ?? []) if (VIVOS.includes(f.estado)) aplicarFila(f)
    // Las de «más tiendas» que terminaron hace nada (el servidor les pone su bitácora): la hoja
    // de ese candidato o producto enseña lo que encontró aunque se haya recargado entre tanto.
    // Las de categoría no: el bot de arriba arranca limpio, como siempre.
    for (const f of r.busquedas ?? []) {
      if (f.pasos && !VIVOS.includes(f.estado) && !f.clave.startsWith('categoria:') && !busquedas[f.clave]) poner(f.clave, desdeServidor(f))
    }
  } catch { /* sin permiso o sin red: la campana sigue con lo demás */ }
}
suscribir('BUSQUEDA_TIENDAS_ESTADO', (ev) => aplicarFila(ev?.busqueda, ev?.ahora))
// Solo para quien administra (lo enciende la campana): a los demás no se les pregunta.
let conBot = false
export function activarBusquedas(si) {
  if (si && !conBot) cargarBusquedas()
  conBot = Boolean(si)
}
suscribir(RECONECTADO, () => { if (conBot) cargarBusquedas() })
/** Al cerrar sesión: nada de esta cuenta queda a la vista de la siguiente. */
export function olvidarBusquedas() {
  vigias.forEach(clearTimeout); vigias.clear()
  busquedas = {}; historial = []; conBot = false
  avisar(); avisarHistorial()
}
/** Abrir la campana: lo que terminó ya se vio (en todos los aparatos). */
export function marcarBusquedasVistas() {
  if (!historial.some((h) => !h.vista)) return
  historial = historial.map((h) => ({ ...h, vista: true })); avisarHistorial()
  apiFetch('/api/catalogo/busquedas/vistas', { method: 'POST' }).catch(() => {})
}
/** Quitar un aviso del bot (el servidor lo esconde para siempre). */
export async function ocultarAvisoBusqueda(id) {
  const antes = historial
  historial = historial.filter((h) => h.id !== id); avisarHistorial()
  try { await apiFetch(`/api/catalogo/busquedas/${id}`, { method: 'DELETE' }) } catch (err) { historial = antes; avisarHistorial(); avisoError(err, 'No se pudo quitar el aviso.') }
}
export function useHistorialBusquedas() {
  const [h, setH] = useState(historial)
  useEffect(() => { oyentesHistorial.add(setH); setH(historial); return () => oyentesHistorial.delete(setH) }, [])
  return h
}
/**
 * Pausar (true) o reanudar (false). Mientras el servidor contesta y el worker confirma, se
 * enseña el paso intermedio (pausando/reanudando); el estado final lo pone el servidor. Si
 * insiste dentro del castigo, el servidor dice hasta cuándo (429) y eso se respeta aquí.
 */
export async function pausarBusqueda(clave, pausar) {
  const b = busquedas[clave]
  if (!b?.busquedaId || b.pidiendo || (b.bloqueadaHasta && Date.now() < b.bloqueadaHasta)) return
  escribir(clave, { pidiendo: true })
  try {
    const r = await apiFetch(`/api/catalogo/busquedas/${b.busquedaId}/pausa`, { method: 'POST', body: JSON.stringify({ pausar }) })
    aplicarFila(r.busqueda, r.ahora)
  } catch (err) {
    if (err?.data?.busqueda) aplicarFila(err.data.busqueda)
    if (err?.status === 429) {
      // El de nginx no trae cuerpo: se espera lo que diga Retry-After o un par de segundos.
      const s = Number(err?.data?.reintentar_en) || 2
      escribir(clave, { bloqueadaHasta: Math.max(busquedas[clave]?.bloqueadaHasta ?? 0, Date.now() + s * 1000) })
    } else avisoError(err, pausar ? 'No se pudo pausar la búsqueda.' : 'No se pudo reanudar la búsqueda.')
  } finally {
    if (busquedas[clave]) escribir(clave, { pidiendo: false })
  }
}
const ETIQUETA_TIPO = { bomba: 'bombas', panel_solar: 'paneles solares', controlador: 'controladores', tuberia: 'accesorios' }
const tituloDe = (clave) => { const [t, resto] = String(clave).split(':'); return t === 'categoria' ? `Buscando ${ETIQUETA_TIPO[resto] ?? resto}` : `Más tiendas de ${nombres[clave] ?? `#${resto}`}` }
const nombres = {}
function vigilar(clave) {
  clearTimeout(vigias.get(clave))
  vigias.set(clave, setTimeout(() => {
    vigias.delete(clave)
    if (busquedas[clave] && !busquedas[clave].terminadaEn && busquedas[clave].estado !== 'pausada') {
      const error = 'Dejó de dar señales durante cinco minutos. Lo que alcanzó a encontrar ya está en Candidatos; puedes volver a lanzarla.'
      escribir(clave, { terminadaEn: Date.now(), error, motivo: 'perdida', progreso: null, pasos: conError(busquedas[clave], error) })
      avisoError(busquedas[clave].error)
    }
  }, SIN_SENALES_MS))
}
const SIN_ARRANQUE_MS = 45 * 1000
/** ¿Hay worker vivo (su latido) y cuánta fila tiene? Contesta siempre; con error, se da por desconocido. */
export const estadoAsistente = () => apiFetch('/api/catalogo/asistente/estado')
export function useEstadoAsistente() {
  const [estado, setEstado] = useState(null)
  useEffect(() => {
    let vivo = true
    const pedir = () => estadoAsistente().then((r) => vivo && setEstado(r), () => vivo && setEstado({ desconocido: true }))
    pedir()
    const t = setInterval(pedir, 30000)
    return () => { vivo = false; clearInterval(t) }
  }, [])
  return estado
}

function vigilarArranque(clave) {
  setTimeout(async () => {
    const b = busquedas[clave]
    if (!b || b.terminadaEn || b.fase !== 'cola') return
    // Antes de darla por perdida, se pregunta: con worker vivo y fila, solo va atrasada.
    let e = null
    try { e = await estadoAsistente() } catch { e = null }
    if (busquedas[clave]?.terminadaEn || busquedas[clave]?.fase !== 'cola') return
    if (e?.worker) {
      escribir(clave, { paso: e.fila ? `Esperando turno (${e.fila} antes)` : 'Esperando turno', pasos: pasoNuevo(busquedas[clave], e.fila ? `Esperando turno: ${e.fila} tareas antes` : 'Esperando turno') })
      vigilarArranque(clave)
      return
    }
    clearTimeout(vigias.get(clave)); vigias.delete(clave)
    const error = e?.desconocido || !e ? 'Nadie tomó la búsqueda y no se pudo saber si el asistente está encendido. Queda en la fila; si no arranca, avisa a quien administra el servidor.' : 'El asistente que busca en tiendas está apagado: la búsqueda queda en la fila y no correrá hasta que lo enciendan. Avisa a quien administra el servidor (servicio simdes-worker).'
    escribir(clave, { terminadaEn: Date.now(), progreso: null, error, motivo: 'sin_arranque', pasos: conError(b, error) })
    avisoError(busquedas[clave].error)
  }, SIN_ARRANQUE_MS)
}
/**
 * Una búsqueda tal como la cuenta el servidor (la fila + los pasos que guardó el worker),
 * con la misma forma que la que se va armando aquí con el hub. Es lo que deja volver a ella
 * después de cerrar la hoja, recargar o cambiar de aparato.
 */
function desdeServidor(fila) {
  const t0 = ms(fila.creada_en) ?? Date.now()
  let b = { clave: fila.clave, titulo: fila.titulo || tituloDe(fila.clave), busquedaId: fila.id, estado: fila.estado, arrancadaEn: t0, terminadaEn: null, error: null, nuevos: null, actualizados: null, fuentes: null,
    progreso: 0, paso: 'Esperando turno', fase: 'cola', tiendas: [], consulta: null, revisadas: 0, porRevisar: null,
    pasos: [{ id: `ini-${fila.id}`, ts: t0, level: 'debug', service: 'asistente', message: 'Búsqueda pedida, esperando turno' }] }
  for (const [i, p] of (fila.pasos ?? []).entries()) {
    const frase = frasePaso(p.paso)
    const pasos = frase && b.pasos.at(-1)?.message !== frase ? [...b.pasos, { id: `s${fila.id}-${i}`, ts: ms(p.ts) ?? t0, level: nivelDe(frase), service: 'asistente', message: frase }] : b.pasos
    b = { ...b, ...leerPaso(b, p.paso || ''), paso: frase, pasos, ...(p.pct >= 0 ? { progreso: p.pct } : {}) }
  }
  if (VIVOS.includes(fila.estado)) return b
  const n = fila.nuevos ?? 0
  return { ...b, terminadaEn: ms(fila.terminada_en) ?? Date.now(), progreso: null, paso: null, error: fila.error || null, nuevos: fila.nuevos ?? null, actualizados: fila.actualizados ?? null, fuentes: fila.fuentes_sumadas ?? null,
    tiendas: b.tiendas.map((t) => (t.estado === 'leyendo' ? { ...t, estado: 'leida' } : t)),
    pasos: [...b.pasos, { id: `fin-${fila.id}`, ts: ms(fila.terminada_en) ?? Date.now(), level: fila.error ? 'error' : 'info', service: 'asistente', message: fila.error ? `Detenido: ${fila.error}` : `Terminado: ${resumenDe({ nuevos: n, actualizados: fila.actualizados, fuentes: fila.fuentes_sumadas })}` }] }
}
/** Reemplaza la búsqueda entera (escribir() mezcla: aquí no debe quedar nada de la anterior). */
const poner = (clave, b) => { busquedas = { ...busquedas, [clave]: b }; avisar() }
const aLas = (t) => new Date(t).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })
/**
 * Pedir otra vez la misma búsqueda no es un fallo. El servidor contesta cuál es: la que sigue
 * corriendo (409) o la que acaba de terminar y cuándo se puede repetir (429). Aquí se engancha
 * a ella: su bitácora, su avance en vivo o su resultado. `antes`: lo que había en pantalla antes
 * de pulsar, por si el servidor no trae fila (el tope por hora). true = ya quedó atendido.
 */
function engancharse(clave, err, antes) {
  const fila = err?.data?.busqueda?.clave === clave ? err.data.busqueda : null
  if (fila && VIVOS.includes(fila.estado) && (err.status === 409 || err.status === 429)) {
    poner(clave, desdeServidor(fila)); aplicarFila(fila)
    return true
  }
  const segundos = Number(err?.data?.reintentar_en)
  if (err?.status !== 429 || !segundos) return false
  const hasta = Date.now() + segundos * 1000
  const nota = err.data.motivo === 'repetida' ? `Ya se buscó hace poco. Podrás repetirla a las ${aLas(hasta)}`.replace(/\.?$/, '.') : err.data.error
  const base = fila ? desdeServidor(fila) : antes?.terminadaEn ? antes : null
  if (!base) { olvidarBusqueda(clave); avisoAdvertencia(nota); return true }
  poner(clave, { ...base, esperaHasta: hasta, nota, pasos: [...base.pasos, { id: `nota-${Date.now()}`, ts: Date.now(), level: 'info', service: 'asistente', message: nota }] })
  // Un solo reloj por espera (nada de repintar cada segundo): al vencer, el botón vuelve solo.
  setTimeout(() => { if (busquedas[clave]?.esperaHasta === hasta) escribir(clave, { esperaHasta: null, nota: null }) }, segundos * 1000)
  return true
}
const conError = (b, texto) => [...(b?.pasos ?? []), { id: `err-${Date.now()}`, ts: Date.now(), level: 'error', service: 'asistente', message: texto }]
const pasoNuevo = (b, texto, level = 'info') => (texto && b?.pasos?.at(-1)?.message !== texto ? [...(b?.pasos ?? []), { id: `${Date.now()}-${b?.pasos?.length ?? 0}`, ts: Date.now(), level, service: 'asistente', message: texto }] : b?.pasos ?? [])

/* Un descarte trae el motivo tras los dos puntos (scraping/busqueda_abierta.py). Los que NO son duros,
   la tienda sigue sirviendo, van en ámbar: [patrón del motivo, etiqueta corta del nodo, cómo se dice]. */
// Descartes duros (sin aviso): «no abrió», «no es la ficha de un producto», «pesa demasiado», «dirección demasiado larga».
const DESCARTE = /^(PDF descartado|Descartada) (\S+?):\s*(.*)$/
const LISTADO = /^Listado en (\S+?): (\d+) productos? por revisar/
const AVISOS = [
  [/bloque/i, 'bloqueada', 'la tienda bloqueó la consulta'],
  [/sin precio/i, 'sin precio', 'sin precio'],
  [/otro producto/i, 'distinto', 'es otro producto'],
  [/sin texto legible|ilegible/i, 'ilegible', 'PDF ilegible'],
]
/** Nivel de la bitácora: avance normal, aviso (ámbar) o descarte duro (tenue). */
const nivelDe = (frase) => { const m = DESCARTE.exec(frase ?? ''); return !m ? 'info' : AVISOS.some(([re]) => re.test(m[3])) ? 'warn' : 'debug' }
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`
/** Lo que dejó la búsqueda, solo con cuentas mayores que 0: «2 nuevos, 6 actualizados», o «sin novedades». */
export function resumenDe(b) {
  const partes = [[b?.nuevos, 'nuevo', 'nuevos'], [b?.actualizados, 'actualizado', 'actualizados'], [b?.fuentes, 'tienda sumada', 'tiendas sumadas']].filter(([n]) => n > 0).map(([n, a, c]) => plural(n, a, c))
  return partes.length ? partes.join(', ') : 'sin novedades'
}

/**
 * Las tiendas que va abriendo, leídas del paso a paso del servidor
 * (scraping/busqueda_abierta.py): «Revisando dominio (n de N)», «Leyendo la ficha
 * en PDF de dominio (n de N)», «Guardado k: nombre», «Consulta n de N: texto».
 * La que se está leyendo queda 'leyendo'; al abrir la siguiente, la anterior 'leida'.
 */
function leerPaso(b, paso) {
  const c = {}
  let m
  if ((m = /^(Revisando|Leyendo la ficha en PDF de) (\S+?)(?: \((\d+) de (\d+)\))?$/.exec(paso))) {
    const dominio = m[2]
    const tiendas = (b?.tiendas ?? []).map((t) => (t.estado === 'leyendo' ? { ...t, estado: 'leida' } : t))
    const ya = tiendas.findIndex((t) => t.dominio === dominio)
    const fila = { ...(ya >= 0 ? tiendas[ya] : { dominio, guardados: 0 }), estado: 'leyendo', pdf: m[1] !== 'Revisando' }
    if (ya >= 0) tiendas.splice(ya, 1)
    c.tiendas = [...tiendas, fila]
    c.fase = 'tiendas'
    if (m[3]) { c.revisadas = Number(m[3]); c.porRevisar = Number(m[4]) }
  } else if ((m = DESCARTE.exec(paso))) {
    // Descarte duro ('descartada') o aviso (ámbar): la tienda sigue siendo útil, solo no dio esto.
    const [, , dominio, motivo] = m
    const av = AVISOS.find(([re]) => re.test(motivo))
    const fila = { estado: av ? 'aviso' : 'descartada', etiqueta: av?.[1] ?? 'descartada', motivo: av?.[2] ?? motivo }
    const tiendas = b?.tiendas ?? []
    c.tiendas = tiendas.some((t) => t.dominio === dominio) ? tiendas.map((t) => (t.dominio === dominio ? { ...t, ...fila } : t)) : [...tiendas, { dominio, guardados: 0, pdf: m[1] !== 'Descartada', ...fila }]
  } else if ((m = LISTADO.exec(paso))) {
    // Un listado cuenta como avance: la tienda sigue «leyendo» mientras se abren sus productos.
    const tiendas = (b?.tiendas ?? []).map((t) => (t.estado === 'leyendo' && t.dominio !== m[1] ? { ...t, estado: 'leida' } : t))
    const ya = tiendas.findIndex((t) => t.dominio === m[1])
    const fila = { ...(ya >= 0 ? tiendas[ya] : { dominio: m[1], guardados: 0 }), estado: 'leyendo', pdf: false, listado: Number(m[2]) }
    if (ya >= 0) tiendas.splice(ya, 1)
    c.tiendas = [...tiendas, fila]
    c.fase = 'tiendas'
  } else if ((m = /^Guardado (\d+):/.exec(paso))) {
    c.nuevos = Number(m[1])
    c.tiendas = (b?.tiendas ?? []).map((t) => (t.estado === 'leyendo' ? { ...t, guardados: t.guardados + 1 } : t))
  } else if ((m = /^Consulta (\d+) de (\d+): (.*)$/.exec(paso))) {
    c.consulta = m[3]; c.fase = 'buscadores'
  } else if (/^Preguntando a los buscadores/.test(paso)) {
    c.fase = 'buscadores'
  } else if ((m = /^(\d+) páginas por revisar/.exec(paso))) {
    c.porRevisar = Number(m[1]); c.revisadas = 0
  }
  return c
}

/**
 * El paso del servidor dicho como acción en curso (gerundio: buscando, revisando,
 * leyendo) o como resultado (guardado, descartado). Se lee el paso CRUDO con
 * leerPaso; esto es solo lo que se enseña.
 */
export function frasePaso(paso) {
  let m
  if (!paso) return paso
  if ((m = /^Leyendo la ficha en PDF de (.*)$/.exec(paso))) return `Leyendo PDF de ${m[1]}`
  if ((m = /^Consulta (\d+) de (\d+): (.*)$/.exec(paso))) return `Buscando «${m[3]}» (consulta ${m[1]} de ${m[2]})`
  if (/^Preguntando a los buscadores/.test(paso)) return 'Buscando tiendas'
  if ((m = LISTADO.exec(paso))) return `Abriendo ${plural(Number(m[2]), 'producto', 'productos')} del listado de ${m[1]}`
  if ((m = /^(\d+) páginas por revisar(.*)$/.exec(paso))) return `${m[1]} páginas encontradas${m[2]}`
  if ((m = /^Guardado \d+: (.*)$/.exec(paso))) return `Guardado: ${m[1]}`
  return paso
}

suscribir('BUSQUEDA_TIENDAS_PROGRESO', (ev) => {
  if (!ev?.clave) return
  const b = busquedas[ev.clave]
  // Llegó tarde (la cola estaba atrasada): la búsqueda sí arrancó, se quita el error.
  if (b?.motivo === 'sin_arranque') Object.assign(b, { terminadaEn: null, error: null, motivo: null })
  const frase = frasePaso(ev.paso)
  const campos = { paso: frase, pasos: pasoNuevo(b, frase, nivelDe(frase)), ...leerPaso(b, ev.paso || '') }
  if (typeof ev.progreso === 'number' && ev.progreso >= 0) campos.progreso = ev.progreso
  escribir(ev.clave, campos)
  if (!busquedas[ev.clave]?.terminadaEn) vigilar(ev.clave)
})
suscribir('BUSQUEDA_TIENDAS_LISTA', (ev) => {
  if (!ev?.clave) return
  clearTimeout(vigias.get(ev.clave)); vigias.delete(ev.clave)
  const nuevos = [ev.nuevos, ev.candidatos_nuevos, ev.fuentes_agregadas].find((v) => typeof v === 'number')
  const b = busquedas[ev.clave]
  const actualizados = typeof ev.actualizados === 'number' ? ev.actualizados : null
  const fuentes = typeof ev.fuentes_sumadas === 'number' ? ev.fuentes_sumadas : null
  // Cancelada = el candidato se descartó o aprobó a media búsqueda: es lo que se pidió, no un fallo.
  const final = ev.cancelada ? ev.error : ev.error ? `Detenido: ${ev.error}` : `Terminado: ${resumenDe({ nuevos, actualizados, fuentes })}`
  escribir(ev.clave, { terminadaEn: Date.now(), progreso: null, paso: null, error: ev.error || null, nuevos: nuevos ?? null, actualizados, fuentes,
    tiendas: (b?.tiendas ?? []).map((t) => (t.estado === 'leyendo' ? { ...t, estado: 'leida' } : t)),
    ...(typeof ev.quedan === 'number' ? { consultaN: ev.consulta, consultas: ev.consultas, quedan: ev.quedan } : {}), pasos: [...pasoNuevo(b, null), { id: `fin-${Date.now()}`, ts: Date.now(), level: ev.error && !ev.cancelada ? 'error' : 'info', service: 'asistente', message: final }] })
  alHistorial(ev.busqueda)
  const t = busquedas[ev.clave]
  if (ev.cancelada) avisoAdvertencia(t.error)
  else if (t.error) avisoError(t.error, 'La búsqueda no terminó bien.')
  else avisoOk(nuevos ? `${t.titulo.replace(/^Buscando /, 'En ')}: ${nuevos} ${nuevos === 1 ? 'candidato nuevo' : 'candidatos nuevos'} por revisar.` : resumenDe(t) !== 'sin novedades' ? `${t.titulo}: ${resumenDe(t)}.` : `${t.titulo}: nada nuevo que revisar.`)
})

/** Quedan pocas búsquedas esta hora (el servidor cuenta, ver catalogo/busquedas.py): se avisa ANTES del tope. */
const POCAS_BUSQUEDAS = 5
export function textoCupo(n) {
  if (typeof n !== 'number' || n > POCAS_BUSQUEDAS) return null
  return n === 0 ? 'Fue tu última búsqueda de esta hora; podrás seguir en un rato.' : `Te ${n === 1 ? 'queda 1 búsqueda' : `quedan ${n} búsquedas`} en esta hora.`
}
const avisarCupo = (r) => { const t = textoCupo(r?.cupo_restante); if (t) avisoAdvertencia(t) }
/** Pide al bot que busque candidatos nuevos de una categoría ('bomba', 'panel_solar'…). */
export async function buscarCategoria(tipo) {
  const clave = `categoria:${tipo}`
  const antes = busquedas[clave]
  escribir(clave, { arrancadaEn: Date.now(), terminadaEn: null, error: null, nuevos: null, actualizados: null, fuentes: null, progreso: 0, paso: 'Esperando turno', tiendas: [], fase: 'cola', consulta: null, revisadas: 0, porRevisar: null, pasos: [{ id: `ini-${Date.now()}`, ts: Date.now(), level: 'debug', service: 'asistente', message: 'Búsqueda pedida, esperando turno' }] })
  vigilar(clave); vigilarArranque(clave)
  try {
    const r = await apiFetch(`/api/catalogo/candidatos/buscar-categoria/${tipo}`, { method: 'POST' })
    aplicarFila(r?.busqueda)
    avisarCupo(r)
  } catch (err) {
    clearTimeout(vigias.get(clave))
    if (err?.data?.busqueda?.estado === 'pausada') { aplicarFila(err.data.busqueda); return }
    if (engancharse(clave, err, antes)) return
    // 409: ya hay una corriendo para esa categoría (el candado del servidor): se sigue esa.
    if (err?.status === 409) { escribir(clave, { paso: 'Siguiendo la búsqueda que ya corría' }); vigilar(clave); return }
    { const error = err?.data?.error ?? 'No se pudo lanzar la búsqueda.'; escribir(clave, { terminadaEn: Date.now(), error, motivo: 'servidor', progreso: null, pasos: conError(busquedas[clave], error) }) }
    throw err
  }
}
/** Las cuatro categorías a la vez: cada una tiene su propio candado en el servidor. */
export const TIPOS_BUSCABLES = ['bomba', 'panel_solar', 'controlador', 'tuberia']
export const buscarTodo = () => Promise.allSettled(TIPOS_BUSCABLES.map(buscarCategoria))
/** «Buscar más tiendas» de UN producto: lo que encuentre queda por revisar en el producto. */
export const buscarMasTiendas = (recurso, producto, nombre) => lanzarBusqueda(`${recurso}:${producto}`, nombre, `/api/catalogo/${recurso}/${producto}/buscar-mas-tiendas`)
/** «Buscar en más tiendas» de un CANDIDATO: lo que encuentre se cuelga del mismo candidato (sus fuentes). */
export const buscarMasTiendasCandidato = (id, nombre) => lanzarBusqueda(`candidato:${id}`, nombre, `/api/catalogo/candidatos/${id}/buscar-mas-tiendas`)
/** Quitar (a Eliminadas) o devolver una de las tiendas extra de un candidato. Responden `{ candidato }`. */
export const quitarFuenteCandidato = (id, fuente) => apiFetch(`/api/catalogo/candidatos/${id}/enlaces/${fuente}`, { method: 'DELETE' })
export const restaurarFuenteCandidato = (id, fuente) => apiFetch(`/api/catalogo/candidatos/${id}/enlaces/${fuente}/restaurar`, { method: 'POST' })
async function lanzarBusqueda(clave, nombre, ruta) {
  nombres[clave] = nombre
  const antes = busquedas[clave]
  escribir(clave, { titulo: tituloDe(clave), arrancadaEn: Date.now(), terminadaEn: null, error: null, nuevos: null, actualizados: null, fuentes: null, progreso: 0, paso: 'Esperando turno', tiendas: [], fase: 'cola', consulta: null, revisadas: 0, porRevisar: null, pasos: [{ id: `ini-${Date.now()}`, ts: Date.now(), level: 'debug', service: 'asistente', message: 'Búsqueda pedida, esperando turno' }] })
  vigilar(clave); vigilarArranque(clave)
  try {
    const r = await apiFetch(ruta, { method: 'POST' })
    aplicarFila(r?.busqueda)
    avisarCupo(r)
  } catch (err) {
    clearTimeout(vigias.get(clave))
    if (engancharse(clave, err, antes)) return
    if (err?.status === 409) { escribir(clave, { paso: 'Siguiendo la búsqueda que ya corría' }); vigilar(clave); return }
    { const error = err?.data?.error ?? 'No se pudo lanzar la búsqueda.'; escribir(clave, { terminadaEn: Date.now(), error, motivo: 'servidor', progreso: null, pasos: conError(busquedas[clave], error) }) }
    throw err
  }
}
export const olvidarBusqueda = (clave) => { const { [clave]: _, ...resto } = busquedas; busquedas = resto; avisar() }
/** Escuchar el estado de las búsquedas fuera de React (la bitácora de LogStream). */
export const escucharBusquedas = (fn) => { oyentes.add(fn); return () => oyentes.delete(fn) }
export const busquedasAhora = () => busquedas
export function useBusquedas() {
  const [b, setB] = useState(busquedas)
  useEffect(() => { oyentes.add(setB); setB(busquedas); return () => oyentes.delete(setB) }, [])
  return b
}
/**
 * Un dato derivado de las búsquedas (`sel(todas)`): la pieza solo se pinta cuando CAMBIA lo que
 * eligió (una cadena, un número, el objeto de UNA búsqueda), no con cada paso de cualquier búsqueda.
 * `sel` debe devolver algo comparable con ===. Va con useState y no con useSyncExternalStore a propósito:
 * sus avisos son de carril normal, como los de la bitácora, y React los junta en UN solo render por paso
 * (los de useSyncExternalStore son síncronos y no se juntan: dos renders por aviso).
 */
export function useBusquedasSel(sel) {
  const [, forzar] = useState(0)
  const valor = sel(busquedas)
  const ultimo = useRef({ sel, valor })
  useEffect(() => { ultimo.current = { sel, valor } })
  useEffect(() => {
    const f = (todas) => { const u = ultimo.current; if (u.sel(todas) !== u.valor) forzar((n) => n + 1) }
    oyentes.add(f)
    f(busquedas) // por si algo cambió entre pintar y suscribirse
    return () => oyentes.delete(f)
  }, [])
  return valor
}
/** Solo la búsqueda de `clave`: las demás no la repintan (escribir() cambia solo el objeto de la que avanza). */
export const useBusqueda = (clave) => useBusquedasSel((todas) => todas[clave])

/** Avisa cuando cambian los candidatos (el hub: PANEL_CAMBIO con producto_candidato, o fin de búsqueda). */
export function useAlCambiarCandidatos(cb) {
  // Juntados: con el bot guardando candidatos llega un PANEL_CAMBIO por cada uno, varios por
  // segundo, y cada uno volvía a pedir la lista ENTERA y a pintarla otra vez. Eso era lo que
  // ponía lenta la pestaña mientras estaba abierta (y por eso al salir todo volvía a ir bien).
  // Ahora, una sola petición cada 2,5 s como mucho, con lo último que haya pasado.
  // Por usePanelVivo: su segunda mirada recoge los avisos que el hub descarta en ráfaga.
  const t = useRef(null)
  const pedir = useCallback(() => { if (!t.current) t.current = setTimeout(() => { t.current = null; cb() }, 2500) }, [cb])
  usePanelVivo(['producto_candidato'], pedir)
  useEffect(() => {
    const b = suscribir('BUSQUEDA_TIENDAS_LISTA', pedir)
    return () => { b?.(); clearTimeout(t.current); t.current = null }
  }, [pedir])
}
