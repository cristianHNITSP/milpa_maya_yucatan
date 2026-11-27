/**
 * El perfil del mapa: el MISMO en todos los aparatos (sin medir la gráfica ni la memoria). Del
 * aparato solo se lee si es táctil y si es iOS, que no es potencia sino forma de usarlo.
 */
import { SIN_GPU } from '@/lib/sinGpu'
import { EQUIPO } from '@/lib/equipo'

const ua = navigator.userAgent
const ios = /iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const tactil = matchMedia('(pointer: coarse)').matches

// UN solo perfil para todos (pedido: «nada de que detecte; que funcione con los mínimos recursos
// y se vea aceptable»). Lo que sí se lee del aparato es lo que no es potencia: si es táctil y si es
// iOS (para gestos y la interfaz). Resolución contenida, pocos hilos, caché chica. SIN tope de
// cuadros (pedido: «que vuele, 144 o 240 si el equipo lo permite»): MapLibre pinta al ritmo de la
// pantalla y en reposo no pinta; la resolución dinámica baja si un aparato no llega.
export const NIVEL = 'unico'
const PERFIL = { dpr: 1.25, workers: 2, cache: 64, niveles: 2, peticiones: 10, clima: 1024, satMax: 18 }

// Hasta dónde puede mover la resolución el gobernador (gobernador.js): `escala` = lado de árboles, riego y
// cultivos al moverse; `dprMin` = densidad mínima del mapa entero. En el teléfono no sube a 1 (la escala
// completa al moverse calienta y no se nota en pantalla chica); en Android baja un poco más (gráficas muy
// dispares); en la computadora puede llegar a nítido del todo y no baja tanto.
// En la computadora: la escala no baja de 0.75 (a 0.55 se veía todo borroso al moverse, reportado)
// y la densidad del mapa entero NO se toca (dprMin = su dpr): cambiarla a media caricia realoja el
// lienzo y todos los búferes del mapa, y lo que se gana en una gráfica de escritorio no lo paga.
// En la computadora, densidad 1 con FXAA (suavizadoMapa.js): un 36 % menos de píxeles que 1.25 y
// las orillas suavizadas (pedido; el MSAA colgaba la Radeon del usuario). El teléfono, como estaba.
const dpr = Math.min(devicePixelRatio || 1, tactil ? PERFIL.dpr : 1)
// `dprReposo`: hasta dónde baja la densidad del mapa estando QUIETO si el aparato va muy cargado (gobernador.js);
// se vuelve a subir sola al calmarse y, al tocar el mapa, manda lo de moverse.
const TOPES_GPU = ios ? { escala: [0.45, 0.85], dprMin: 1, dprReposo: 0.7 } : tactil ? { escala: [0.4, 0.85], dprMin: 1, dprReposo: 0.7 } : { escala: [0.75, 1], dprMin: dpr, dprReposo: 0.6 }
// Sin GPU (lib/sinGpu.js: aceleración apagada, todo se pinta por software) cada píxel lo paga el procesador:
// se deja bajar mucho más (medido en SwiftShader: con los topes de escritorio se quedaba a ~4 cuadros por
// segundo «en la calidad más baja permitida»). Fluido pesa más que nítido.
const TOPES = SIN_GPU ? { escala: [0.4, TOPES_GPU.escala[1]], dprMin: 0.5, dprReposo: 0.5 } : TOPES_GPU

// Relieve 3D en las bases Satélite y Calles (la base Relieve siempre lo lleva): solo donde hay GPU de verdad y no es un
// aparato táctil (en el iPhone X costaba ~26 ms por cuadro). `?relieve` lo fuerza (pruebas por software).
// Además, solo con una GPU INFORMADA y buena (lib/equipo.js: puntaje ≥ 0.5): Safari no dice cuál es y lo que no se
// sabe es el peor caso (regla del usuario); con relieve, WebKit por software se quedaba sin memoria al acercarse.
// Umbral 0.6 (antes 0.5): solo gráfica dedicada o fuerte (RTX/GTX 1, RX 0.9, Arc 0.85, Apple M 1). Telemetría real
// (laptop Windows con Radeon Vega 8 integrada, 1920x911): al pasar a Calles con 3D, 35 s a 2-11 fps con cuadros de
// 430-770 ms y cero tareas largas en el hilo principal (atasco en la gráfica); a 31-34 fps cuando el gobernador
// soltó el relieve. Con 0.6 quedan fuera Vega/Radeon integrada, Iris Xe (0.55), MX/GT y R7/R9 (todos 0.5).
const RELIEVE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('relieve') ? true : !SIN_GPU && !tactil && (EQUIPO.puntajeGpu.valor ?? 0) >= 0.6

export const GAMA = { nivel: NIVEL, ios, tactil, sinGpu: SIN_GPU, relieve: RELIEVE, ...PERFIL, topes: TOPES, dpr }
