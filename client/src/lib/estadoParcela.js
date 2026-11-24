/**
 * El estado de una parcela, con las MISMAS reglas de la app anterior
 * (frontend/src/utils/parcelasGuardadas.js y MecateCard.jsx), para Mis
 * parcelas y Mi resumen:
 *
 *   Borrador · falta el pozo      sin punto del equipo
 *   Borrador · falta calcular     con pozo, sin cálculo
 *   Calculado sin guardar         hay precálculo (el servidor lo conserva) y no propuesta
 *   Calculado / Recalculado       propuesta guardada (Recalculado si se volvió a guardar)
 *   Conviene volver a calcular    propuesta guardada pero el motor mejoró (`desactualizado`), o el equipo
 *                                 técnico cambió un parámetro o el Kc de uno de sus cultivos (`reglas_cambiaron`)
 *   Hay que volver a calcular     cambió el trazo (`obsoleto` / `entradas_cambiaron`)
 *   Documento listo               además, su PDF ya está generado
 *
 * Nada pasa por "revisión del técnico": ese estado (evaluacion) no se usa.
 * El camino tiene cinco pasos, del trazo al documento.
 */
export const PASOS = ['Trazar la parcela', 'Ubicar el pozo', 'Calcular el riego', 'Guardar la propuesta', 'Generar el documento']
const MARGEN_RECALCULO_MS = 1500

/** Área de un polígono [lng, lat] en m² (respaldo si el servidor no trae `area_m2`). */
export function areaPoligono(vertices) {
  const v = (vertices ?? []).map((p) => (Array.isArray(p) ? p : [p.lng, p.lat])).filter((p) => p.length === 2)
  if (v.length < 3) return 0
  const lat0 = (v.reduce((a, p) => a + p[1], 0) / v.length) * (Math.PI / 180)
  const mx = 111320 * Math.cos(lat0)
  const my = 110540
  let s = 0
  for (let i = 0; i < v.length; i += 1) {
    const [x1, y1] = v[i]
    const [x2, y2] = v[(i + 1) % v.length]
    s += x1 * mx * (y2 * my) - x2 * mx * (y1 * my)
  }
  return Math.abs(s) / 2
}

/** Los documentos listos por proyecto: { [proyecto_id]: reporte más nuevo } */
export function docsPorProyecto(reportes) {
  const m = {}
  for (const r of reportes ?? []) if (r.estado === 'listo' && r.proyecto_id && !m[r.proyecto_id]) m[r.proyecto_id] = r
  return m
}

/** La parcela del API con su estado, su etapa (0–4), lo que le falta y su área. */
export function conEstado(p, docs = {}, { invitado = false } = {}) {
  const prop = p.propuesta
  const obsoleta = Boolean(prop && (prop.estado === 'obsoleto' || prop.entradas_cambiaron))
  const doc = prop ? docs[prop.proyecto_id] ?? null : null
  const recalculado = Boolean(prop?.creado_en && prop?.actualizado_en && new Date(prop.actualizado_en) - new Date(prop.creado_en) > MARGEN_RECALCULO_MS)
  const atras = Boolean(prop?.desactualizado || prop?.reglas_cambiaron)
  const porque = prop?.reglas_cambiaron ? 'Cambiaron los parámetros del cálculo: conviene volver a calcular' : 'Conviene volver a calcular'
  let e
  if (!p.punto_equipo) e = { etapa: 0, estado: 'Borrador', detalle: 'Falta ubicar el pozo', tono: 'warning', pendiente: 'Falta ubicar el pozo' }
  else if (obsoleta) e = { etapa: 2, estado: 'Hay que volver a calcular', detalle: 'Cambió el trazo de la parcela', tono: 'warning', pendiente: 'Cambió el trazo: vuelve a calcular' }
  else if (prop && doc) e = { etapa: 4, estado: 'Documento listo', detalle: atras ? porque : 'Propuesta guardada y su PDF', tono: 'success', pendiente: prop.reglas_cambiaron ? porque : null }
  else if (prop) e = { etapa: 3, estado: recalculado ? 'Recalculado' : 'Calculado', detalle: atras ? porque : 'Falta generar su documento', tono: atras ? 'info' : 'success', pendiente: prop.reglas_cambiaron ? porque : null }
  // El invitado no puede guardar propuestas (es lo que se gana con una cuenta): su cálculo ES su propuesta
  // mientras dure la sesión, no algo «sin guardar» pendiente (reportado: «Mi resumen dice que no hay
  // propuestas y está todo calculado»).
  else if (p.precalculo && invitado) e = { etapa: 3, estado: 'Calculado', detalle: 'Se conserva mientras dure tu sesión de invitado', tono: 'success', pendiente: null }
  else if (p.precalculo) e = { etapa: 2, estado: 'Calculado sin guardar', detalle: 'Guarda la propuesta para no perderla', tono: 'info', pendiente: 'Calculaste pero falta guardar la propuesta' }
  else e = { etapa: 1, estado: 'Borrador', detalle: 'Falta calcular el riego', tono: 'warning', pendiente: 'Falta calcular el riego' }
  // Aunque haya que volver a calcular, sus cifras se enseñan (del cálculo anterior, marcadas `obsoleta`).
  const cifras = prop
    ? { kwp: prop.potencia_fv_kwp, costo: prop.costo_total_mxn, deficit: prop.deficit_m3_dia, cdt: prop.cdt_m }
    : p.precalculo ? { kwp: p.precalculo.potencia_fv_kwp, costo: p.precalculo.costo_total_mxn, deficit: p.precalculo.deficit_m3_dia, cdt: null } : null
  return {
    ...p,
    ...e,
    obsoleta,
    doc,
    cifras,
    conPropuesta: Boolean(prop && !obsoleta) || Boolean(invitado && !prop && p.precalculo),
    areaM2: p.area_m2 ?? areaPoligono(p.vertices),
    // Lo último que se le hizo: el guardado de su propuesta, su edición o su alta.
    movidaEn: [prop?.actualizado_en, p.updated_at, p.created_at].filter(Boolean).sort().at(-1) ?? null,
  }
}

/** Lo que dice cada paso del camino para UNA parcela. */
export function pasosDe(p) {
  return [
    p.areaM2 ? `${(p.areaM2 / 10000).toLocaleString('es-MX', { maximumFractionDigits: 2 })} ha` : 'Trazada',
    p.punto_equipo ? 'Pozo y bomba en su lugar' : 'Toca el mapa donde está el pozo',
    p.cifras ? `${Number(p.cifras.kwp ?? 0).toLocaleString('es-MX', { maximumFractionDigits: 2 })} kWp de paneles` : 'El cálculo dice cuántos paneles y qué bomba',
    p.propuesta && !p.obsoleta ? 'Propuesta guardada' : 'Guárdala para pedir su PDF',
    p.doc ? 'PDF listo para descargar' : 'Para llevar al banco o al ejido',
  ]
}

const METODO = { goteo: 'Goteo', aspersion: 'Aspersión' }
/**
 * El riego de una parcela en pocas palabras, de los materiales de su proyecto
 * (los que manda la lista: materiales.riego, sectores, conduccion):
 *   { metodo: 'Goteo', piezas: ['3,050 m de cinta'], turnos: 5, tuberiaM: 24, diametroMm: 31.75 }
 */
export function resumenRiego(mat) {
  const r = mat?.riego ?? []
  if (!r.length && !mat?.conduccion) return null
  const n = (v) => Number(v).toLocaleString('es-MX', { maximumFractionDigits: 0 })
  return {
    metodo: [...new Set(r.map((x) => METODO[x.metodo] ?? x.metodo))].join(' y ') || null,
    piezas: r.map((x) => (x.metodo === 'goteo' ? (x.metros ? `${n(x.metros)} m de cinta` : null) : (x.piezas ? `${n(x.piezas)} aspersores` : null))).filter(Boolean),
    turnos: mat?.sectores ?? null,
    tuberiaM: mat?.conduccion?.metros ?? null,
    diametroMm: mat?.conduccion?.diametro_mm ?? null,
  }
}

const CORTO = ['Trazo', 'Pozo', 'Cálculo', 'Propuesta', 'Documento']
const diaDe = (iso) => {
  const d = new Date(iso)
  const dias = Math.floor((new Date(new Date().toDateString()) - new Date(d.toDateString())) / 86400000)
  return dias <= 0 ? 'hoy' : dias === 1 ? 'ayer' : d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })
}
const horaDe = (iso) => new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })

/**
 * El camino de una parcela con la forma de order-tracker (devl): los cinco pasos
 * con su fecha cuando la hay, el estado de ahora como "lo que sigue" y lo que le
 * ha pasado, del más nuevo al más viejo (alta, propuesta guardada, recálculo, PDF).
 */
export function caminoTracker(p) {
  const prop = p.propuesta
  const fechas = [p.created_at, null, prop?.creado_en ?? p.precalculo_en ?? null, prop?.creado_en ?? null, p.doc?.generado_en ?? p.doc?.created_at ?? null]
  const eventos = [
    p.doc && { id: 'doc', title: 'Su documento PDF quedó listo', at: p.doc.generado_en ?? p.doc.created_at },
    prop?.actualizado_en && prop.actualizado_en !== prop.creado_en && { id: 'recalculo', title: p.obsoleta ? 'Cambió el trazo: el cálculo quedó atrás' : 'Se volvió a calcular y guardar', at: prop.actualizado_en },
    prop?.creado_en && { id: 'propuesta', title: `Propuesta guardada${p.cifras?.kwp ? `: ${Number(p.cifras.kwp).toLocaleString('es-MX', { maximumFractionDigits: 2 })} kWp` : ''}`, at: prop.creado_en },
    p.created_at && { id: 'alta', title: 'Se trazó la parcela', at: p.created_at },
  ].filter((e) => e && e.at).sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .map((e) => ({ id: e.id, title: e.title, day: diaDe(e.at), time: horaDe(e.at), location: p.municipio ?? undefined }))
  return {
    encabezado: p.nombre,
    carrier: [p.municipio, p.cultivo].filter(Boolean).join(' · '),
    steps: CORTO.map((label, k) => ({ label, date: fechas[k] ? diaDe(fechas[k]) : undefined })),
    // El paso en el que está (el último hecho); llegar a Documento cuenta como completo.
    current: p.etapa,
    eta: { title: p.estado, detail: p.detalle },
    delivered: { title: 'Documento listo', detail: 'Propuesta guardada y su PDF, para el banco o el ejido' },
    events: eventos,
  }
}

/**
 * La franja de incident-banner (devl) de la tarjeta: las cuatro etapas de una parcela, en
 * cuál va y lo que le ha pasado (lo más viejo primero). «Hay que volver a calcular» la
 * regresa a la etapa del pozo: el cálculo que tenía ya no vale.
 */
export function franjaDeParcela(p) {
  const etapas = [
    { id: 'trazada', label: 'Trazada', tono: 'warning' },
    { id: 'pozo', label: 'Con pozo', tono: 'warning' },
    { id: 'propuesta', label: 'Con propuesta', tono: 'info' },
    { id: 'documento', label: 'Documento listo', tono: 'success' },
  ]
  const deEvento = { alta: 'trazada', propuesta: 'propuesta', recalculo: p.obsoleta ? 'pozo' : 'propuesta', doc: 'documento' }
  const eventos = [...caminoTracker(p).events].reverse()
  const updates = []
  for (const e of eventos) {
    updates.push({ id: e.id, stage: deEvento[e.id] ?? 'trazada', at: e.day, message: e.title })
    // El pozo no deja fecha: se anota justo después de trazarla, si ya está puesto.
    if (e.id === 'alta' && p.punto_equipo) updates.push({ id: 'pozo', stage: 'pozo', at: '', message: 'Pozo y bomba ubicados en el mapa' })
  }
  if (!updates.length) updates.push({ id: 'alta', stage: 'trazada', at: '', message: 'Se trazó la parcela' })
  // La etapa es la que de verdad tiene (no la del último movimiento: un recálculo después del
  // documento no le quita el documento). Ese movimiento va al final, que es el que manda.
  const etapa = p.doc && !p.obsoleta ? 'documento' : p.propuesta && !p.obsoleta ? 'propuesta' : p.punto_equipo ? 'pozo' : 'trazada'
  const k = updates.map((u) => u.stage).lastIndexOf(etapa)
  if (k >= 0 && k < updates.length - 1) updates.push(updates.splice(k, 1)[0])
  return { etapas, updates, title: p.detalle ?? p.estado, subtitulo: eventos[0]?.day ? `desde el ${eventos[0].day}` : null }
}

// El tipo de tierra, de la más suelta a la más pesada (catálogo parcelas.textura_suelo: arenoso,
// franco_arenoso, franco, franco_arcilloso, arcilloso), con palabras del campo.
// `[id, palabra, clave]`: lo estable es la clave (`textura_suelo.clave`); el id es de serie y cambia de una
// base a otra, así que los dibujos y textos se acoplan por clave. Los ids de aquí son solo para cuando
// no llega el catálogo.
export const TIERRAS = [[1, 'Arenosa', 'arenoso'], [12, 'Ligera', 'franco_arenoso'], [2, 'Intermedia', 'franco'], [13, 'Tira a barro', 'franco_arcilloso'], [3, 'Barrosa', 'arcilloso']]
