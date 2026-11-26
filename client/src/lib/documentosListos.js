import { useSyncExternalStore } from 'react'

/**
 * Los documentos que ya salieron y que esta persona todavía no ha descargado (en esta visita). Los llena
 * el aviso «Tu documento está listo» (o tocar su aviso en la campana) y los vacía `descargarReporte`.
 * Con esto la tarjeta de DocumentosEnCurso se queda hasta que se baje y el detalle resalta «Descargar PDF».
 */
let sinBajar = new Set()
const oyentes = new Set()
const poner = (nuevo) => { sinBajar = nuevo; oyentes.forEach((f) => f()) }

export const marcarListo = (id) => { if (id != null && !sinBajar.has(id)) poner(new Set(sinBajar).add(id)) }
export const marcarDescargado = (id) => { if (sinBajar.has(id)) { const n = new Set(sinBajar); n.delete(id); poner(n) } }

const suscribirse = (f) => { oyentes.add(f); return () => { oyentes.delete(f) } }
/** El conjunto de ids de reporte listos y sin descargar (uno nuevo cada vez que cambia). */
export const sinBajarAhora = () => sinBajar
export const useSinBajar = () => useSyncExternalStore(suscribirse, sinBajarAhora)
