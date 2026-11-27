import { pointInRing } from '@/mapa/geo'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { apiFetch } from './apiCliente'
import { RECONECTADO, avisarLocal, suscribir } from './hub'
import { VIGENTE_MS } from './panel'
import { conEstado, docsPorProyecto } from './estadoParcela'
import { esInvitadoAhora } from './sesion'
import { resultadoAPropuesta } from './propuesta'
import { navegar } from './ruta'
import { confirmar } from './confirmar'

/**
 * Mis parcelas con datos reales. La LISTA se pide entera (el piloto deja 12 por cuenta, 3 a un invitado; la
 * usan el mapa y el resumen); la pantalla Mis parcelas pagina de 6 en 6 por el servidor (useParcelasFiltradas):
 *   GET /api/gis/parcelas, /api/calculos/proyectos (el cálculo guardado de cada
 *   una, para el detalle), /api/reportes (si ya tiene su PDF) y
 *   /api/calculos/proyectos/limite (el cupo).
 */
// Solo el respaldo: el número de verdad lo dice el servidor (`limite` de /proyectos/limite).
export const CUPO = 12

async function cargar() {
  const [ps, prs, rps, lim] = await Promise.all([
    apiFetch('/api/gis/parcelas'),
    apiFetch('/api/calculos/proyectos').catch(() => ({ proyectos: [] })),
    apiFetch('/api/reportes?pagina=1&por_pagina=50').catch(() => ({ reportes: [] })),
    apiFetch('/api/calculos/proyectos/limite').catch(() => null),
  ])
  const docs = docsPorProyecto(rps.reportes)
  const proyectoDe = Object.fromEntries((prs.proyectos ?? []).map((x) => [x.parcela_id, x]))
  return {
    // `reportes`: los documentos de su propuesta (el detalle enseña los que se están preparando).
    parcelas: (ps.parcelas ?? []).map((p) => ({ ...conEstado(p, docs, { invitado: esInvitadoAhora() }), proyecto: proyectoDe[p.id] ?? null, reportes: (rps.reportes ?? []).filter((r) => r.parcela_id === p.id) })),
    limite: lim?.limite ?? CUPO,
    // Lo que cuenta el SERVIDOR: parcelas calculadas (con proyecto) y las que aún caben. `null` si no respondió.
    usados: lim?.usados ?? null,
    restantes: lim?.restantes ?? null,
  }
}

// ── UNA sola lista para toda la app ──────────────────────────────────────────
// Antes cada pantalla (Mis parcelas, el mapa, el asistente, Mi resumen) tenía su propia copia y solo se
// refrescaba la que hacía el cambio: una parcela borrada seguía viva en el asistente, y lo calculado no se
// veía en la lista (reportado con capturas). Ahora es un almacén: cualquiera recarga y lo ven todos.
let tienda = { datos: null, error: null, cargando: true }
const oyentes = new Set()
const poner = (nuevo) => { tienda = nuevo; oyentes.forEach((f) => f()) }
let turno = 0
// Cuándo se trajo la lista y si algo la cambió mientras nadie miraba (todas las pantallas que la usan
// ocultas, ver `pronto`): así, volver a Mis parcelas o al mapa no la pide otra vez si sigue valiendo.
let traidaEn = 0
let vieja = false
export async function recargarMisParcelas({ silencioso = false } = {}) {
  const mio = ++turno
  vieja = false
  if (!silencioso) poner({ ...tienda, cargando: true })
  try {
    const datos = await cargar()
    if (mio === turno) { detalles.clear(); poner({ datos, error: null, cargando: false }); traidaEn = Date.now() }
  } catch (error) {
    if (mio === turno) poner({ ...tienda, error, cargando: false })
  }
}
/** Al cambiar de cuenta (salir, entrar): la lista de la anterior no se le enseña a la nueva. */
export function olvidarMisParcelas() {
  turno++
  poner({ datos: null, error: null, cargando: true })
  if (oyentes.size) recargarMisParcelas() // alguien la está mirando: la de la cuenta nueva
}
let espera = 0
// Sin nadie mirando (las pantallas ocultas también sueltan su suscripción) no se pide nada: solo se anota
// que ya no vale, y la primera pantalla que vuelva la pide.
const pronto = () => {
  if (!oyentes.size) { vieja = true; return }
  clearTimeout(espera); espera = setTimeout(() => recargarMisParcelas({ silencioso: true }), 400)
}
// Lo que cambia la lista, venga del servidor (hub) o de este aparato (avisarLocal). Se escucha SIEMPRE
// desde la primera vez (antes se soltaba sin oyentes y lo que pasaba entretanto se perdía).
let enEscucha = null
function escuchar() {
  if (enEscucha) return
  enEscucha = ['PROYECTO_GUARDADO', 'REPORTE_LISTO', 'REPORTE_PROGRESO', 'PARCELA_GUARDADA', 'PARCELAS_CAMBIARON', 'REGLAS_CAMBIARON', RECONECTADO].map((e) => suscribir(e, pronto))
}
const suscribirse = (f) => {
  oyentes.add(f)
  escuchar()
  return () => { oyentes.delete(f) }
}

export function useMisParcelas() {
  const estado = useSyncExternalStore(suscribirse, () => tienda)
  // Quien monta (o vuelve a verse, con <Activity>) la pide solo si no hay, si cambió mientras no se
  // miraba o si ya es vieja; en silencio si ya hay algo que enseñar.
  useEffect(() => {
    if (tienda.datos == null || vieja || Date.now() - traidaEn > VIGENTE_MS) recargarMisParcelas({ silencioso: tienda.datos != null })
  }, [])
  return { ...estado, recargar: recargarMisParcelas }
}

/**
 * Mis parcelas con el modo de ELEGIR ya abierto, para borrar las que sobran (lo piden el aviso del tope al
 * calcular y el botón «Nueva parcela» cuando no queda lugar). La pantalla lo toma al verse: `tomarPedidoDeElegir`.
 */
let pedidoElegir = false
export function verParcelasParaBorrar() {
  pedidoElegir = true
  navegar('/parcelas')
  avisarLocal('ELEGIR_PARCELAS', {})
}
export function tomarPedidoDeElegir() { const q = pedidoElegir; pedidoElegir = false; return q }

/** El cupo del piloto tal como lo cuenta el servidor, o `null` si todavía no se sabe. */
export function useCupo() {
  const { datos } = useSyncExternalStore(suscribirse, () => tienda)
  return datos?.usados == null ? null : { usados: datos.usados, limite: datos.limite, restantes: datos.restantes ?? Math.max(0, datos.limite - datos.usados) }
}

/**
 * Antes de trazar otra parcela sin lugar para calcularla: avisa y deja ir a borrar. Devuelve `true` si
 * la persona quiere trazar de todos modos (el trazo es libre; lo que se acota es calcularla).
 */
export async function avisarSinLugar({ usados, limite }) {
  const r = await confirmar({
    titulo: `Ya tienes ${usados} de ${limite} parcelas calculadas`,
    descripcion: 'Puedes trazar otra, pero para calcularla tendrás que borrar una. Tu trazo se guarda.',
    confirmar: 'Trazar de todos modos',
    cancelar: 'Ahora no',
    extra: { etiqueta: 'Ver mis parcelas', valor: 'ver' },
  })
  if (r === 'ver') verParcelasParaBorrar()
  return r === true
}

/** La parcela de un proyecto, de la lista ya traída (el aviso de «documento listo» solo trae el proyecto). */
export const parcelaDeProyecto = (proyectoId) => tienda.datos?.parcelas.find((p) => (p.propuesta?.proyecto_id ?? p.proyecto?.id) === proyectoId)

/** Avisa a toda la app que la lista cambió (borrar, restaurar, calcular…). */
export const parcelasCambiaron = () => avisarLocal('PARCELAS_CAMBIARON', {})

/**
 * Calcula el riego de una parcela y lo deja como PRECÁLCULO en el servidor (POST /calculo): la lista lo
 * ve («Calculado sin guardar», con sus cifras) y el detalle lo abre entero, también para el invitado, que
 * no puede guardar la propuesta. Devuelve el resumen (`zonas` con sus escenarios).
 */
export async function calcularParcela(parcelaId) {
  const r = await apiFetch(`/api/calculos/parcelas/${parcelaId}/calculo`, { method: 'POST' })
  parcelasCambiaron()
  return r
}

/**
 * La forma REAL de la parcela como path SVG en una caja de 100×100, con su
 * proporción (proyección local: un grado de longitud mide menos que uno de
 * latitud en Yucatán). El norte arriba.
 */
/** El croquis entero: la forma (`d`) y dónde cae un punto (el pozo) en las mismas coordenadas. */
/** `otros`: los pozos de las demás zonas (`[[n, [lng, lat]], …]`): entran al encuadre y se devuelven proyectados. */
export function croquisSvg(vertices, punto, margen = 6, otros = []) {
  const v = (vertices ?? []).map((p) => (Array.isArray(p) ? p : [p.lng, p.lat])).filter((p) => p.length === 2)
  if (v.length < 3) return { d: null, punto: null }
  const lat0 = (v.reduce((a, p) => a + p[1], 0) / v.length) * (Math.PI / 180)
  const aXY = ([lng, lat]) => [lng * Math.cos(lat0), -lat]
  const xy = v.map(aXY)
  // El POZO entra en el encuadre, a escala (antes se pegaba a la orilla del cuadro y parecía estar en
  // la esquina aunque estuviera a 30 m): así se lee qué tan lejos queda.
  const pozo = Array.isArray(punto) ? aXY(punto) : null
  const extra = otros.filter(([, q]) => Array.isArray(q)).map(([n, q]) => [n, aXY(q)])
  const todos = [...xy, ...(pozo ? [pozo] : []), ...extra.map(([, q]) => q)]
  const xs = todos.map((p) => p[0]), ys = todos.map((p) => p[1])
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)]
  const ancho = Math.max(...xs) - x0 || 1e-9, alto = Math.max(...ys) - y0 || 1e-9
  const escala = (100 - margen * 2) / Math.max(ancho, alto)
  const dx = margen + ((100 - margen * 2) - ancho * escala) / 2, dy = margen + ((100 - margen * 2) - alto * escala) / 2
  const a = ([x, y]) => [dx + (x - x0) * escala, dy + (y - y0) * escala]
  const d = `${xy.map((q, i) => { const [X, Y] = a(q); return `${i ? 'L' : 'M'}${X.toFixed(2)} ${Y.toFixed(2)}` }).join(' ')}Z`
  const pt = pozo ? a(pozo) : null
  // La tubería hasta la orilla más cercana, con sus metros (si el pozo queda fuera).
  let tubo = null
  if (pozo && !pointInRing(punto[0], punto[1], v)) {
    let mejor = null
    for (let i = 0; i < xy.length; i++) {
      const [p, q] = [xy[i], xy[(i + 1) % xy.length]], [ux, uy] = [q[0] - p[0], q[1] - p[1]]
      const t = Math.max(0, Math.min(1, ((pozo[0] - p[0]) * ux + (pozo[1] - p[1]) * uy) / (ux * ux + uy * uy || 1)))
      const c = [p[0] + ux * t, p[1] + uy * t], dd = Math.hypot(c[0] - pozo[0], c[1] - pozo[1])
      if (!mejor || dd < mejor.dd) mejor = { c, dd }
    }
    const metros = Math.round(mejor.dd * 111320)
    if (metros >= 3) tubo = { desde: pt, hasta: a(mejor.c), metros }
  }
  return { d, punto: pt, tubo, otros: extra.map(([n, q]) => [n, a(q)]) }
}

export function formaSvg(vertices, margen = 6) {
  const v = (vertices ?? []).map((p) => (Array.isArray(p) ? p : [p.lng, p.lat])).filter((p) => p.length === 2)
  if (v.length < 3) return null
  const lat0 = (v.reduce((a, p) => a + p[1], 0) / v.length) * (Math.PI / 180)
  const xy = v.map(([lng, lat]) => [lng * Math.cos(lat0), -lat])
  const xs = xy.map((p) => p[0])
  const ys = xy.map((p) => p[1])
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)]
  const ancho = Math.max(...xs) - x0 || 1e-9
  const alto = Math.max(...ys) - y0 || 1e-9
  const escala = (100 - margen * 2) / Math.max(ancho, alto)
  const dx = margen + ((100 - margen * 2) - ancho * escala) / 2
  const dy = margen + ((100 - margen * 2) - alto * escala) / 2
  return `${xy.map(([x, y], i) => `${i ? 'L' : 'M'}${(dx + (x - x0) * escala).toFixed(2)} ${(dy + (y - y0) * escala).toFixed(2)}`).join(' ')}Z`
}

/**
 * El cálculo guardado de una parcela, completo y procesado como en la app real.
 * La lista trae el proyecto LIGERO a propósito (escenarios_ligeros en
 * calculos/models.py); esto se pide SOLO AL ABRIR el detalle, por zona
 * (GET /api/calculos/proyectos/<id>/zonas/<n>: resultado del motor, memoria de
 * cálculo y horario de riego), y cada zona pasa por resultadoAPropuesta
 * (lib/propuesta.js, copia de la app).
 *   { estado: 'cargando' | 'listo' | 'error', zonas: [{ numero, resultado, memoria, horario, p }] }
 */
// Los detalles ya traídos, por firma (ruta, zonas y la firma del cálculo): abrir otra vez la misma parcela, o
// volver a Mis parcelas con su detalle a medio cerrar (la pantalla oculta lo termina al verse), no los vuelve
// a pedir. Se vacía cada vez que llega la lista nueva (algo cambió) y guarda pocos: son pesados (memoria
// de cálculo, horario) y el piloto deja 12 parcelas por cuenta.
const detalles = new Map()
const DETALLES_MAX = 6

export function useDetalleCalculo(proyecto, zonas, parcela = null) {
  const numeros = (zonas?.length ? zonas.map((z) => z.numero) : [1]).join(',')
  // Sin propuesta guardada pero con PRECÁLCULO (lo calculado sin guardar; el invitado no puede guardar):
  // el mismo detalle, leído de /calculo/zonas/<n>. La firma lo vuelve a pedir si se recalcula.
  const pre = !proyecto && parcela?.precalculo ? `${parcela.id}|${parcela.precalculo_en ?? ''}` : null
  // La FIRMA del proyecto, no el objeto: cada recarga de la lista (un aviso del PDF, un cambio de estado)
  // trae un objeto nuevo con lo mismo, y el efecto volvía a pedirlo todo poniendo el esqueleto: el
  // detalle entero se reiniciaba (pestaña, zona, tarjetas; reportado «se resetea todo»).
  const idProyecto = proyecto?.id ?? null
  // Recalcular y volver a guardar lo cambia (la propuesta de la parcela trae cuándo se actualizó).
  const firmaProyecto = proyecto ? `${proyecto.id}|${parcela?.propuesta?.actualizado_en ?? ''}|${proyecto.created_at ?? ''}` : null
  const ruta = idProyecto ? `/api/calculos/proyectos/${idProyecto}/zonas` : pre ? `/api/calculos/parcelas/${pre.split('|')[0]}/calculo/zonas` : null
  const clave = `${ruta}|${numeros}|${firmaProyecto ?? pre}`
  // Si ya se trajo, nace listo: sin un cuadro de esqueleto al reabrir.
  const [res, setRes] = useState(() => (detalles.has(clave) ? { estado: 'listo', zonas: detalles.get(clave) } : { estado: 'cargando', zonas: [] }))
  useEffect(() => {
    if (!ruta) { setRes({ estado: 'listo', zonas: [] }); return undefined }
    if (detalles.has(clave)) { setRes({ estado: 'listo', zonas: detalles.get(clave) }); return undefined }
    let vivo = true
    // Lo que ya se ve se QUEDA mientras llega lo nuevo; el esqueleto solo si aún no hay nada.
    setRes((r) => (r.zonas.length ? r : { estado: 'cargando', zonas: [] }))
    Promise.all(numeros.split(',').map((n) => apiFetch(`${ruta}/${n}`).catch(() => null))).then((rs) => {
      if (!vivo) return
      const zs = rs.filter((r) => r?.resultado).map((r) => ({ numero: r.numero, escenario: r.escenario, resultado: r.resultado, memoria: r.memoria ?? null, horario: r.horario ?? null, p: resultadoAPropuesta(r.resultado) }))
      // Solo lo completo se guarda (una zona que falló se vuelve a pedir la próxima vez).
      if (zs.length === rs.length) { detalles.delete(clave); detalles.set(clave, zs); if (detalles.size > DETALLES_MAX) detalles.delete(detalles.keys().next().value) }
      setRes({ estado: zs.length ? 'listo' : 'error', zonas: zs })
    })
    return () => { vivo = false }
  }, [firmaProyecto, numeros, pre]) // eslint-disable-line react-hooks/exhaustive-deps
  return res
}

/** Cuántas tarjetas caben en una página de Mis parcelas (también la forma del esqueleto). */
export const POR_PAGINA = 6

/**
 * Una PÁGINA de Mis parcelas, pedida al SERVIDOR: `?pagina=&por_pagina=6` con las pestañas (`?con_propuesta=1|0`)
 * y la búsqueda (`?q=`, nombre, municipio o cultivo, sin acentos). El servidor dice cuáles son y en qué orden;
 * aquí se toman de la lista ya procesada (con su proyecto y su documento), que sigue completa para el
 * resto de la app (mapa, resumen, «Lo que sigue»). Si la lista cambia (crear, borrar, calcular) se vuelve
 * a pedir la página, dejando la que se ve mientras llega. Cambiar de pestaña o de búsqueda vuelve a la 1.
 */
export function useParcelasFiltradas(base, filtro, q) {
  const [pagina, setPagina] = useState(1)
  const [res, setRes] = useState(null) // { ids, meta }
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState(null)
  const clave = `${filtro}|${q.trim()}`
  const [claveVista, setClaveVista] = useState(clave)
  if (claveVista !== clave) { setClaveVista(clave); setPagina(1) } // al renderizar: sin una petición de más con la página vieja
  useEffect(() => {
    const texto = q.trim()
    let vivo = true
    setCargando(true)
    const t = setTimeout(() => {
      const p = new URLSearchParams({ pagina, por_pagina: POR_PAGINA })
      if (filtro === 'listas') p.set('con_propuesta', '1')
      if (filtro === 'borradores') p.set('con_propuesta', '0')
      if (texto) p.set('q', texto)
      apiFetch(`/api/gis/parcelas?${p}`)
        .then((r) => {
          if (!vivo) return
          setRes({ ids: (r.parcelas ?? []).map((x) => x.id), meta: r.meta })
          setError(null)
          if (r.meta?.pagina && r.meta.pagina !== pagina) setPagina(r.meta.pagina) // el servidor la acomoda (borraste la última)
        }, (err) => vivo && setError(err))
        .finally(() => vivo && setCargando(false))
    }, texto ? 300 : 0)
    return () => { vivo = false; clearTimeout(t) }
  }, [filtro, q, pagina, base]) // `base`: cambia con cada lista nueva del almacén
  const porId = Object.fromEntries((base ?? []).map((p) => [p.id, p]))
  return {
    lista: res ? res.ids.map((id) => porId[id]).filter(Boolean) : [],
    cargando, error, pagina, setPagina,
    total: res?.meta?.total ?? 0, paginas: res?.meta?.paginas ?? 1,
    // Todavía sin la primera respuesta del servidor (el esqueleto sigue en pantalla).
    esperando: res == null && !error,
  }
}

/**
 * Guarda la PROPUESTA de una parcela (el cálculo de sus zonas, con su lista de compra) para poder
 * pedir su PDF. El servidor recalcula lo vigente; `resultado` solo prueba que se calculó antes
 * (igual que el asistente viejo, utils/dimensionamiento.js::guardarProyecto).
 */
export async function guardarPropuesta(parcelaId) {
  const r = await apiFetch('/api/calculos/proyectos/guardar', { method: 'POST', body: JSON.stringify({ parcela_id: parcelaId, resultado: { zonas: true } }) })
  avisarLocal('PROYECTO_GUARDADO', { parcela_id: parcelaId })
  return r
}
