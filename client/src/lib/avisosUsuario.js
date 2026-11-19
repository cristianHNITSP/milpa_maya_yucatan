import { createElement, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FileTextIcon, HistoryIcon, ShieldAlertIcon, SproutIcon } from 'lucide-react'
import { suscribir, RECONECTADO } from './hub'
import { apiFetch } from './apiCliente'
import { useAuth } from './sesion'
import { usePreferencias } from './preferencias'
import { AMBITOS, leerAccion, traerAuditoria } from './panel'

/**
 * Los avisos de la persona (la campana y /notificaciones), con datos reales:
 *
 *   · Primeros pasos: lo que le falta a su cuenta (municipio, sus datos, su
 *     primera propuesta). Al invitado, crear la cuenta para no perder su parcela.
 *     Se van solos cuando dejan de faltar: no se "marcan".
 *   · Propuestas nuevas: GET /api/calculos/proyectos/sin-ver.
 *   · Reportes (el PDF de la propuesta): GET /api/reportes, con su estado.
 *
 * Al abrir la campana se avisa al servidor de que ya se vieron, un momento
 * después (como en la app anterior): lo que se tiene delante no cambia mientras
 * el panel está abierto.
 *
 * Preferencias → Notificaciones apagado: no se pide nada y no hay avisos.
 */
const HOJITA = (animo) => ({ name: 'Hojita', hojita: true, animo })
// Cada tipo de aviso con su cara: las propuestas, un brote; los documentos, una hoja.
const PROPUESTA = { name: 'Propuesta', tone: 'emerald', icono: createElement(SproutIcon) }
const DOCUMENTO = (tone) => ({ name: 'Documento', tone, icono: createElement(FileTextIcon) })
const NOMBRE_TIPO = { propuesta: 'la propuesta', tecnico: 'el documento técnico', resumen: 'el resumen' }
const POR_PAGINA = 10

const grupoDe = (iso) => {
  if (!iso) return 'Antes'
  const d = new Date(iso)
  const hoy = new Date()
  const dias = Math.floor((new Date(hoy.toDateString()) - new Date(d.toDateString())) / 86400000)
  if (dias <= 0) return 'Hoy'
  if (dias === 1) return 'Ayer'
  return dias < 7 ? 'Esta semana' : 'Antes'
}
const cuando = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  const hora = d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
  const g = grupoDe(iso)
  if (g === 'Hoy') return `hoy, ${hora}`
  if (g === 'Ayer') return `ayer, ${hora}`
  return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })
}
const dinero = (n) => (n == null ? null : `$${Number(n).toLocaleString('es-MX', { maximumFractionDigits: 0 })}`)

/**
 * Para el equipo técnico: lo de la bitácora que pide atención (avisos y graves) y lo que
 * cambió en el catálogo y en las cuentas. Antes era un panel dentro de Auditoría que repetía
 * lo que ya se ve al lado; en la campana se llega desde cualquier pantalla y no ocupa sitio.
 * Van como leídos: son para consultar, no para que la campana se quede con un número para siempre.
 */
const quienEnAuditoria = (f) => (/@invitado\.local$/.test(f.usuario ?? '') ? 'Un invitado' : f.usuario ?? 'El sistema')
const avisoDeAuditoria = (f) => {
  const a = leerAccion(f.accion)
  const grave = a.tono === 'grave'
  const atencion = grave || a.tono === 'aviso' || a.tono === 'baja'
  return {
    id: `auditoria-${f.created_at}-${f.accion}-${f.usuario ?? ''}`, tipo: atencion ? 'atencion' : 'cambio',
    group: grupoDe(f.created_at), en: Date.parse(f.created_at) || 0, kind: atencion ? 'alerta' : 'cambio',
    actor: { name: quienEnAuditoria(f), tone: grave ? 'rose' : atencion ? 'amber' : 'sky', icono: createElement(atencion ? ShieldAlertIcon : HistoryIcon) },
    action: a.texto, time: cuando(f.created_at), place: AMBITOS.find((x) => x.clave === a.ambito)?.label ?? 'Sistema',
    read: true, ir: '/admin?pestana=auditoria',
  }
}
const deAuditoria = (filas) => {
  const avisos = [...filas].sort((x, y) => Date.parse(y.created_at) - Date.parse(x.created_at)).map(avisoDeAuditoria)
  const cambios = avisos.filter((n) => n.tipo === 'cambio' && ['Catálogo', 'Usuarios'].includes(n.place))
  return [...avisos.filter((n) => n.tipo === 'atencion').slice(0, 6), ...cambios.slice(0, 6)]
}

/** Los pasos que le faltan a la cuenta (mismos criterios que utils/primerosPasos.js de la app anterior). */
function primerosPasos({ perfil, esInvitado, rol, nProyectos }) {
  if (esInvitado) {
    return [{
      id: 'paso-cuenta', tipo: 'paso', group: 'Para empezar', kind: 'access', actor: HOJITA('pensativo'),
      action: 'te recuerda:', target: 'crea una cuenta y no pierdas tu parcela',
      snippet: 'Lo que trazaste y calculaste sin cuenta se queda al crearla; sin ella se pierde cuando caduca la sesión.',
      time: '', read: false, ir: 'registro',
    }]
  }
  if (!perfil || rol === 'tecnico') return []
  return [
    !perfil.municipio_id && {
      id: 'paso-municipio', tipo: 'paso', group: 'Para empezar', kind: 'clima', actor: HOJITA('pensativo'),
      action: 'te sugiere:', target: 'agrega tu municipio', snippet: 'Para enseñarte el clima de tu zona en Mi resumen.', time: '', read: false, ir: '/perfil',
    },
    !(perfil.telefono || perfil.organizacion) && {
      id: 'paso-info', tipo: 'paso', group: 'Para empezar', kind: 'assign', actor: HOJITA('contento'),
      action: 'te sugiere:', target: 'completa tu información', snippet: 'Tu teléfono u organización: así el equipo técnico puede ubicarte.', time: '', read: false, ir: '/perfil',
    },
    nProyectos === 0 && {
      id: 'paso-dimensionar', tipo: 'paso', group: 'Para empezar', kind: 'propuesta', actor: HOJITA('feliz'),
      action: 'te invita a', target: 'dimensionar tu primera parcela', snippet: 'Traza tu parcela y calcula su sistema de riego solar.', time: '', read: false, ir: '/parcelas',
    },
  ].filter(Boolean)
}

const avisoDeProyecto = (p) => {
  const fecha = p.created_at ?? p.creado_en
  const detalle = [
    p.potencia_fv_kwp != null && `${Number(p.potencia_fv_kwp).toLocaleString('es-MX', { maximumFractionDigits: 2 })} kWp`,
    dinero(p.costo_total_mxn),
  ].filter(Boolean).join(' · ')
  return {
    id: `proyecto-${p.proyecto_id}`, tipo: 'propuesta', group: grupoDe(fecha), en: Date.parse(fecha) || 0, kind: 'propuesta', actor: PROPUESTA,
    action: 'lista para', target: p.nombre || `la parcela #${p.parcela_id}`,
    snippet: detalle || undefined, time: cuando(fecha), place: 'Mis parcelas', read: Boolean(p.visto), ir: '/parcelas',
  }
}

const avisoDeReporte = (r) => {
  const listo = r.estado === 'listo'
  const fallo = r.estado === 'error'
  const fecha = r.generado_en ?? r.created_at
  let accion = 'en preparación:'
  if (listo) accion = 'listo:'
  if (fallo) accion = 'no se pudo generar:'
  // De qué parcela es; sin nombre, su título o su número (antes salía "tu propuesta" en todos).
  const de = r.parcela_nombre ?? (r.parcela_id ? `parcela #${r.parcela_id}` : r.titulo ?? (r.proyecto_id ? `proyecto #${r.proyecto_id}` : 'tu propuesta'))
  const detalle = [NOMBRE_TIPO[r.tipo] && r.tipo !== 'propuesta' && NOMBRE_TIPO[r.tipo], r.version > 1 && `versión ${r.version}`, r.zona_numero != null && `zona ${r.zona_numero}`,
    !listo && !fallo && (r.paso || (r.progreso ? `${r.progreso} %` : null)), fallo && r.error_mensaje].filter(Boolean).join(' · ')
  return {
    id: `reporte-${r.id}`, tipo: 'documento', group: grupoDe(fecha), en: Date.parse(fecha) || 0, kind: 'documento', actor: DOCUMENTO(fallo ? 'rose' : listo ? 'sky' : 'amber'), action: accion,
    target: de, snippet: detalle || undefined, time: cuando(fecha), place: 'Reportes', read: Boolean(r.leido), ir: '/resumen',
  }
}

// Las propuestas que quedaron atrás porque el equipo técnico cambió un parámetro o un Kc. Lo leído se
// recuerda en este aparato por propuesta Y por cambio: otro cambio después vuelve a avisar.
const CLAVE_ATRAS = 'simdes:avisos-reglas-vistos'
const atrasVistos = () => { try { return new Set(JSON.parse(localStorage.getItem(CLAVE_ATRAS)) ?? []) } catch { return new Set() } }
const claveAtras = (d) => `${d.proyecto_id}:${d.cambio_en}`
const avisoDeAtras = (d, vistos) => ({
  id: `reglas-${d.proyecto_id}`, tipo: 'propuesta', group: grupoDe(d.cambio_en), en: Date.parse(d.cambio_en) || 0, kind: 'propuesta', actor: HOJITA('pensativo'),
  action: 'te sugiere volver a calcular', target: (d.nombre ?? '').replace(/^Proyecto /, '') || `la parcela #${d.parcela_id}`,
  snippet: 'El equipo técnico ajustó los parámetros del cálculo o el Kc de uno de sus cultivos. Tu propuesta sigue guardada; al recalcular verás los números nuevos.',
  time: cuando(d.cambio_en), place: 'Mis parcelas', read: vistos.has(claveAtras(d)), ir: '/parcelas',
})

export function useAvisosUsuario() {
  const { perfil, esInvitado, rol, haySesion, puedeAdministrar } = useAuth()
  const [prefs] = usePreferencias()
  const [datos, setDatos] = useState({ proyectos: [], reportes: [], auditoria: [], nProyectos: null, totalReportes: 0, cargando: true })
  const vivo = useRef(true)
  // Encendido en CADA montaje: React (StrictMode) monta, desmonta y vuelve a montar,
  // y apagarlo solo al desmontar lo dejaba apagado para siempre (no llegaba ningún aviso).
  useEffect(() => { vivo.current = true; return () => { vivo.current = false } }, [])

  const recargar = useCallback(async () => {
    if (!haySesion || !prefs.avisos) {
      setDatos((d) => ({ ...d, cargando: false }))
      return
    }
    const [sinVer, reportes, todos, auditoria] = await Promise.all([
      apiFetch('/api/calculos/proyectos/sin-ver').catch(() => ({ proyectos: [] })),
      apiFetch(`/api/reportes?pagina=1&por_pagina=${POR_PAGINA}`).catch(() => ({ reportes: [], meta: { total: 0 } })),
      esInvitado ? Promise.resolve(null) : apiFetch('/api/calculos/proyectos?pagina=1&por_pagina=1').catch(() => null),
      puedeAdministrar ? traerAuditoria('todo', 1, 80).catch(() => null) : Promise.resolve(null),
    ])
    if (!vivo.current) return
    setDatos({
      atras: sinVer.desactualizadas ?? [],
      proyectos: sinVer.proyectos ?? [], reportes: reportes.reportes ?? [], totalReportes: reportes.meta?.total ?? 0,
      auditoria: auditoria?.auditoria ?? [], nProyectos: todos?.meta?.total ?? null, cargando: false,
    })
  }, [haySesion, prefs.avisos, esInvitado, puedeAdministrar])

  useEffect(() => { recargar() }, [recargar, perfil])
  // En vivo: el hub avisa cuando un documento avanza o termina, o se guarda una
  // propuesta; y al reconectar (pudo perderse un aviso). Se agrupan en 400 ms.
  useEffect(() => {
    let t = 0
    const pronto = () => { clearTimeout(t); t = setTimeout(recargar, 400) }
    const quitar = ['REPORTE_LISTO', 'REPORTE_PROGRESO', 'PROYECTO_GUARDADO', 'REGLAS_CAMBIARON', RECONECTADO].map((e) => suscribir(e, pronto))
    return () => { clearTimeout(t); quitar.forEach((q) => q()) }
  }, [recargar])
  // Al volver a la pestaña, por si terminó un documento mientras tanto.
  useEffect(() => {
    const f = () => { if (document.visibilityState === 'visible') recargar() }
    document.addEventListener('visibilitychange', f)
    return () => document.removeEventListener('visibilitychange', f)
  }, [recargar])

  const items = useMemo(() => {
    if (!prefs.avisos) return []
    return [
      ...(datos.atras ?? []).map((d) => avisoDeAtras(d, atrasVistos())),
      ...datos.proyectos.map(avisoDeProyecto),
      ...datos.reportes.map(avisoDeReporte),
      ...primerosPasos({ perfil, esInvitado, rol, nProyectos: datos.nProyectos }),
      ...deAuditoria(datos.auditoria ?? []),
    // Lo más reciente arriba, sin importar de qué tipo sea: venían juntos por tipo y los grupos salían
    // «Ayer, Esta semana, Antes, Hoy» (reportado). «Para empezar» (sin fecha) va primero.
    ].sort((a, b) => (b.tipo === 'paso') - (a.tipo === 'paso') || (b.en ?? 0) - (a.en ?? 0))
  }, [datos, perfil, esInvitado, rol, prefs.avisos])
  const sinLeer = items.filter((n) => !n.read).length

  /** Avisa al servidor de que ya se vio todo (reportes leídos y propuestas vistas). */
  const marcarVistos = useCallback(async () => {
    const ids = datos.proyectos.filter((p) => !p.visto).map((p) => p.proyecto_id)
    if (datos.atras?.length) {
      const vistos = atrasVistos()
      datos.atras.forEach((d) => vistos.add(claveAtras(d)))
      try { localStorage.setItem(CLAVE_ATRAS, JSON.stringify([...vistos].slice(-100))) } catch { /* solo esta visita */ }
    }
    await Promise.all([
      datos.reportes.some((r) => !r.leido) ? apiFetch('/api/reportes/leidos', { method: 'POST' }).catch(() => {}) : null,
      ids.length ? apiFetch('/api/calculos/proyectos/marcar-vistos', { method: 'POST', body: JSON.stringify({ proyecto_ids: ids }) }).catch(() => {}) : null,
    ])
  }, [datos])

  return { items, sinLeer, cargando: datos.cargando, totalReportes: datos.totalReportes, recargar, marcarVistos, apagados: !prefs.avisos }
}

/** Los reportes por páginas (para /notificaciones): `pagina` empieza en 1. */
export async function traerReportes(pagina) {
  const r = await apiFetch(`/api/reportes?pagina=${pagina}&por_pagina=${POR_PAGINA}`)
  return { avisos: (r.reportes ?? []).map(avisoDeReporte), total: r.meta?.total ?? 0 }
}
