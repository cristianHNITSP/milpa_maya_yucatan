/**
 * Cuánta HOLGURA tiene el equipo AHORA, de 0 (al límite o no se sabe) a 1 (le sobra). Regla del usuario: nada de
 * clases de aparato; se parte de lo que el equipo informa (lo que no informa es el peor caso, salvo ficha conocida:
 * viejo/utils/capacidadDispositivo.js → CAPACIDAD) y luego manda lo MEDIDO: la mediana de las últimas ventanas que
 * mide el gobernador (gobernador.js) mientras la cámara se mueve.
 *
 * Con esto se decide en vivo lo que no exige recargar: dormir el agua y el viento (riegoCapa3d.js, latidoAmbiente.js)
 * y, en las fases siguientes, cuánto vive el mapa oculto. Un lienzo perdido (el navegador se llevó el WebGL) la deja
 * en 0 durante 3 días: es la prueba más dura de que el equipo no aguanta.
 */
import { CAPACIDAD, anotarPerdidaLienzo, perdidasLienzo } from './viejo/utils/capacidadDispositivo'

const FORZADA_BAJA = typeof location !== 'undefined' && new URLSearchParams(location.search).get('gama') === 'baja'
/** De dónde se parte: lo informado al cargar (con la ficha o el peor caso donde falta). */
export const PARTIDA = FORZADA_BAJA ? 0 : CAPACIDAD

const VENTANAS = 9 // las últimas ~9 ventanas del gobernador (cada una ~24 cuadros moviéndose)
const MINIMO = 3   // con menos, todavía manda la partida
const medidas = []
let conPerdidas = perdidasLienzo() > 0 // se lee una vez: la holgura se consulta en cada cuadro

/**
 * Una ventana medida, de 0 a 1. Por la CARGA del cuadro (procesador o gráfica, lo que pese más) contra lo que
 * debería tardar, no por el intervalo: en una pantalla de 60 Hz el intervalo nunca baja de 16.7 ms aunque sobre.
 * Si además el cuadro se pasa de largo, se topa en 0.25 o menos. Pura.
 */
export function holguraDeVentana(cuadroMs, cpuMs, gpuMs, presupuestoMs) {
  const carga = Math.max(cpuMs ?? 0, gpuMs ?? 0)
  let v = Math.max(0, Math.min(1, 1 - carga / presupuestoMs))
  if (cuadroMs > presupuestoMs * 1.2) v = Math.min(v, 0.25 * ((presupuestoMs * 1.2) / cuadroMs))
  return v
}

/** El gobernador entrega cada ventana medida. */
export function registrarVentana(cuadroMs, cpuMs, gpuMs, presupuestoMs) {
  if (!(cuadroMs > 0) || !(presupuestoMs > 0)) return
  medidas.push(holguraDeVentana(cuadroMs, cpuMs, gpuMs, presupuestoMs))
  if (medidas.length > VENTANAS) medidas.shift()
}

/** Holgura de ahora: 0 con `?gama=baja` o con lienzos perdidos; la partida hasta tener medidas; luego la mediana. */
export function holgura() {
  if (FORZADA_BAJA || conPerdidas) return 0
  if (medidas.length < MINIMO) return PARTIDA
  const o = [...medidas].sort((a, b) => a - b)
  return o[o.length >> 1]
}

/** El mapa perdió su lienzo: se anota (dura 3 días) y desde ya no hay holgura. */
export function anotarPerdida() {
  anotarPerdidaLienzo()
  conPerdidas = true
}

/** ¿El navegador ya le quitó un lienzo a este equipo (3 días)? */
export const huboPerdidas = () => conPerdidas

/** ¿Va justo? Lo que se puede dormir (agua, viento) se duerme con la cámara quieta. */
export const vaJusto = () => holgura() < 0.5
