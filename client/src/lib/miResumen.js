import { useEffect, useMemo } from 'react'
import { apiFetch } from './apiCliente'
import { ENTORNO } from './entorno'
import { RECONECTADO, suscribir } from './hub'
import { useDatos } from './panel'
import { esInvitadoAhora } from './sesion'
import { PASOS, conEstado, docsPorProyecto } from './estadoParcela'
import { marcarDescargado } from './documentosListos'

/**
 * Mi resumen con datos reales, en una sola carga:
 *   GET /api/gis/parcelas (TODAS: son pocas, el piloto deja 6 por cuenta),
 *   /api/calculos/proyectos, /api/reportes y el clima del municipio con su
 *   serie mes a mes (/api/calculos/clima-municipio).
 * Se recarga sola cuando el hub avisa de una propuesta guardada o un documento.
 * El estado de cada parcela sale de lib/estadoParcela.js (el de Mis parcelas).
 */
export { PASOS }

async function cargar(municipioPerfil) {
  const [ps, prs, rps] = await Promise.all([
    apiFetch('/api/gis/parcelas'),
    apiFetch('/api/calculos/proyectos').catch(() => ({ proyectos: [] })),
    apiFetch('/api/reportes?pagina=1&por_pagina=50').catch(() => ({ reportes: [], meta: { total: 0 } })),
  ])
  const docs = docsPorProyecto(rps.reportes)
  const parcelas = (ps.parcelas ?? []).map((p) => conEstado(p, docs, { invitado: esInvitadoAhora() }))
  const municipioId = municipioPerfil ?? parcelas.find((p) => p.municipio_id)?.municipio_id ?? null
  const clima = municipioId ? await apiFetch(`/api/calculos/clima-municipio?municipio_id=${municipioId}`).catch(() => null) : null
  return { parcelas, proyectos: prs.proyectos ?? [], reportes: rps.reportes ?? [], totalReportes: rps.meta?.total ?? 0, clima, municipioId }
}

export function useMiResumen(perfil) {
  const municipio = perfil?.municipio_id ?? null
  const estado = useDatos(() => cargar(municipio), [municipio])
  useEffect(() => {
    let t = 0
    const pronto = () => { clearTimeout(t); t = setTimeout(() => estado.recargar({ silencioso: true }), 500) }
    const quitar = ['PROYECTO_GUARDADO', 'REPORTE_LISTO', 'REPORTE_PROGRESO', 'PARCELA_GUARDADA', 'PARCELAS_CAMBIARON', RECONECTADO].map((e) => suscribir(e, pronto))
    return () => { clearTimeout(t); quitar.forEach((q) => q()) }
  }, [estado.recargar]) // eslint-disable-line react-hooks/exhaustive-deps

  const derivado = useMemo(() => {
    const d = estado.datos
    if (!d) return null
    const { parcelas, proyectos } = d
    const listas = parcelas.filter((p) => p.conPropuesta)
    const pendientes = parcelas.filter((p) => p.pendiente)
    // La parcela en la que se trabajó por última vez: su estado es el que se cuenta arriba.
    const reciente = [...parcelas].sort((a, b) => String(b.movidaEn).localeCompare(String(a.movidaEn)))[0] ?? null
    const ultimo = [...proyectos].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] ?? null
    const parcelaDe = Object.fromEntries(parcelas.map((p) => [p.id, p]))
    return {
      ...d,
      listas,
      pendientes,
      reciente,
      ultimo: ultimo && { ...ultimo, parcela: parcelaDe[ultimo.parcela_id] },
      parcelaDe,
      superficieHa: parcelas.reduce((a, p) => a + (p.areaM2 ?? 0), 0) / 10000,
      potencia: listas.reduce((a, p) => a + (p.cifras?.kwp ?? 0), 0),
      inversion: listas.reduce((a, p) => a + (p.cifras?.costo ?? 0), 0),
    }
  }, [estado.datos])

  return { ...estado, r: derivado }
}

/** Descarga el PDF (bytes, no JSON: va con la cookie de sesión y se guarda desde un blob). */
export async function descargarReporte(id, nombre = 'propuesta') {
  const res = await fetch(`${ENTORNO.API_BASE}/api/reportes/${id}/archivo`, { credentials: 'include' })
  if (!res.ok) {
    let data = null
    try { data = await res.json() } catch { /* sin cuerpo */ }
    const e = new Error(data?.error || `Error ${res.status}`)
    e.status = res.status
    e.data = data
    throw e
  }
  const url = URL.createObjectURL(await res.blob())
  const a = Object.assign(document.createElement('a'), { href: url, download: `${nombre.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'propuesta'}.pdf` })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
  marcarDescargado(id)
}
