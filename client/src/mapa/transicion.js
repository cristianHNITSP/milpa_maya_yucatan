/**
 * ¿Hay un mapa naciendo? Mientras un mapa se crea (el grande al volver, el del asistente al abrir el trazado) y hasta
 * que pinta su primer cuadro completo (`idle`, con tope de 4 s), abrir o editar el trazado espera: con spam de entrar
 * y salir se creaban y destruían mapas sin parar, cada uno con su contexto WebGL (pedido: «inhabilitar temporal la
 * opción en sus botones, que no sea posible bypasearlo»). El bloqueo vive en App.jsx (abrirNueva, editarParcela),
 * por donde pasan todos los botones y el teclado; los botones además se ven deshabilitados.
 *
 * Aparte de mapa/motor.js a propósito: App.jsx lo importa y no debe arrastrar MapLibre al arranque.
 */
import { useSyncExternalStore } from 'react'

const TOPE_MS = 4000
let naciendo = 0
const oyentes = new Set()
const avisar = () => oyentes.forEach((f) => f())

export const mapaEnTransicion = () => naciendo > 0

/** Lo llama crearMapa (motor.js): cuenta este mapa como «naciendo» hasta su primer `idle`, se quite o pasen 4 s. */
export function marcarNacimiento(map) {
  naciendo++
  avisar()
  let hecho = false
  const fin = () => { if (hecho) return; hecho = true; clearTimeout(t); naciendo = Math.max(0, naciendo - 1); avisar() }
  const t = setTimeout(fin, TOPE_MS)
  map.once('idle', fin)
  map.once('remove', fin)
}

/** Para pintar los botones deshabilitados mientras tanto. */
export function useMapaEnTransicion() {
  return useSyncExternalStore((cb) => { oyentes.add(cb); return () => oyentes.delete(cb) }, mapaEnTransicion, () => false)
}
