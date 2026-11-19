import { notificarSesionRevocada } from './apiCliente'

/**
 * El hub de avisos en vivo (WebSocket en /ws, proxy de Vite → simdes-hub).
 * El servidor publica eventos chicos con identificadores (PANEL_CAMBIO,
 * REPORTE_LISTO, SESION_REVOCADA…) y quien los recibe va a buscar el dato
 * por HTTP. Es la misma conexión de la app anterior (utils/hubSocket.js).
 *
 *   const quitar = suscribir('PANEL_CAMBIO', (payload) => …)
 *
 * Solo se conecta con sesión (lib/sesion.jsx llama a hubConSesion). Si se cae,
 * reintenta con espera creciente (2 s → 30 s) y avisa `HUB_RECONECTADO` para que
 * quien esté mirando algo vuelva a pedirlo (pudo perderse un aviso).
 */
const suscriptores = new Map()
let socket = null
let reintento = null
let intentos = 0
let yaConecto = false
let conSesion = false

export const RECONECTADO = 'HUB_RECONECTADO'
/** Algo que pasó en ESTE aparato (p. ej. se guardó una parcela): mismo reparto que lo que llega del servidor. */
export const avisarLocal = (tipo, payload) => repartir(tipo, payload)

// Cuántos avisos se han repartido (del servidor o de este aparato). Una pantalla oculta (React <Activity>)
// no escucha al hub; al volver compara este número con el de su última carga para saber si algo pasó
// mientras no miraba (lib/panel.js: useDatos). Sin aviso de por medio, lo que tenía sigue valiendo.
let pulsos = 0
export const pulsosDelHub = () => pulsos

function repartir(tipo, payload) {
  pulsos += 1
  suscriptores.get(tipo)?.forEach((fn) => {
    try { fn(payload) } catch (err) { console.warn('[hub] suscriptor de', tipo, 'falló:', err) }
  })
}

function conectar() {
  if (socket || typeof window === 'undefined' || !conSesion) return
  const protocolo = location.protocol === 'https:' ? 'wss:' : 'ws:'
  try { socket = new WebSocket(`${protocolo}//${location.host}/ws`) } catch { programarReintento(); return }
  socket.onopen = () => {
    intentos = 0
    if (yaConecto) repartir(RECONECTADO, {})
    yaConecto = true
  }
  socket.onmessage = (e) => {
    let m
    try { m = JSON.parse(e.data) } catch { return }
    if (!m?.tipo) return
    repartir(m.tipo, m.payload || {})
  }
  socket.onclose = (e) => {
    socket = null
    // El servidor cierra con 1008 cuando revocaron esta sesión: se sale de la app.
    if (e?.code === 1008 && e?.reason === 'sesion cerrada') { clearTimeout(reintento); notificarSesionRevocada(); return }
    programarReintento()
  }
  socket.onerror = () => {}
}

function programarReintento() {
  clearTimeout(reintento)
  if (!conSesion) return
  const espera = Math.min(2000 * 2 ** intentos, 30000)
  intentos += 1
  reintento = setTimeout(conectar, espera)
}

function detener() {
  clearTimeout(reintento)
  intentos = 0
  yaConecto = false
  const s = socket
  socket = null
  try { s?.close(1000, 'sin sesion') } catch { /* ya estaba cerrado */ }
}

/** Con sesión se conecta; sin ella, se cierra. */
export function hubConSesion(hay) {
  conSesion = Boolean(hay)
  if (conSesion) conectar()
  else detener()
}

export function suscribir(tipo, fn) {
  if (!suscriptores.has(tipo)) suscriptores.set(tipo, new Set())
  suscriptores.get(tipo).add(fn)
  return () => {
    const s = suscriptores.get(tipo)
    s?.delete(fn)
    if (s && s.size === 0) suscriptores.delete(tipo)
  }
}
