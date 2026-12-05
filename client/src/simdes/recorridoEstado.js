/**
 * El estado de una guía (Recorrido.jsx), sin React ni DOM: así se prueba solo (recorridoEstado.test.js).
 *
 * `visita` cuenta cada vez que se ENTRA a un paso (avanzar, volver, repetir, retomar, empezar). Antes la
 * guía colgaba todo del número de paso `i`, y «Repetir» no cambia `i`: no volvía a correr lo del paso
 * (su `alEntrar`, el resaltado, si ya venía hecho). Con `visita` todo eso se repite aunque `i` sea el mismo.
 *
 * `minimizada`: false, 'mano' (la persona la minimizó) o 'fin' (una guía por partes, como la del asistente,
 * se quedó sin pasos en esta parte y espera a la siguiente). Al cambiar de parte (`reiniciar`) solo
 * vuelve a abrirse la que se minimizó sola; la que minimizó la persona se queda esperando a que la toque.
 */
export const INICIO = { i: 0, visita: 0, saliendo: false, minimizada: false }

export function guia(s, a) {
  const entrar = (i) => ({ ...s, i, visita: s.visita + 1, saliendo: false })
  switch (a.tipo) {
    case 'abrir': return { ...INICIO, visita: s.visita + 1 }
    case 'anterior': return s.i > 0 ? entrar(s.i - 1) : s
    case 'siguiente': return s.i < a.total - 1 ? entrar(s.i + 1) : s
    case 'inicio': return entrar(0)
    case 'repetir': return entrar(s.i)
    case 'reiniciar': return { ...entrar(0), minimizada: s.minimizada === 'fin' ? false : s.minimizada }
    case 'minimizar': return { ...s, minimizada: a.motivo ?? 'mano', saliendo: false }
    // Se retoma en el MISMO paso, y se vuelve a enseñar (por eso cuenta como visita).
    case 'retomar': return s.minimizada ? { ...entrar(s.i), minimizada: false } : s
    case 'preguntarSalir': return { ...s, saliendo: true }
    case 'seguir': return { ...s, saliendo: false }
    default: return s
  }
}

/** Qué hace «Siguiente» (o «Saltar paso»): pasar al que sigue, terminar, o (guía por partes) esperar minimizada. */
export const alAvanzar = (i, total, alFinal) => (i < total - 1 ? 'siguiente' : alFinal === 'minimizar' ? 'minimizar' : 'terminar')

/** Lo que una caja `{ x, y, w, h }` tapa de otra, en px² (0 si no se enciman). */
const tapa = (a, b) => {
  if (!b) return 0
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}

/**
 * Dónde va el globo (`{ left, top, lugar, tira }`, siempre DENTRO de la pantalla) para tapar lo menos posible.
 * Se prueban varios candidatos (debajo de la pieza, encima, a los lados en la computadora, y en el teléfono
 * una TIRA baja y ancha arriba, bajo la fila de arriba, o abajo, sobre el pie) y gana el que tape menos:
 * el hueco de la pieza pesa 1 y cada cosa de `respetar` (el pie con «Continuar», la fila de arriba) pesa 3.
 *  - `hueco`: la pieza con su aire ({ x, y, w, h }) o null; `W`/`H`: ancho y alto medidos del globo; `Hc`: el alto de la tira.
 *  - `respetar`: cajas que el globo no debe tapar. `tira`: «siempre tira» (los pasos libres del teléfono: se actúa sobre el mapa);
 *    `sinTira`: nunca tira (un paso con botones propios, que en una tira quedarían escondidos).
 *  - `previo`: el `lugar` de la vez anterior; se conserva mientras no sea peor que el mejor por más de ~600 px²
 *    (así no salta por 1 o 2 px de diferencia).
 * Antes se ponía con `bottom` sin medir el globo: con la pieza más abajo de la pantalla (el detalle sin
 * desplazar) `bottom` salía negativo y el globo, con sus botones, quedaba FUERA de la vista.
 */
export function colocar({ hueco, ancho, alto, W, H, Hc = 124, movil, margen = 12, respetar = [], tira = false, sinTira = false, previo = null }) {
  const dentro = (top, h) => Math.max(margen, Math.min(top, alto - h - margen))
  if (!hueco) return { left: (ancho - W) / 2, top: dentro(alto / 2 - H / 2, H), lugar: 'centro', tira: false }
  const left = movil ? margen : Math.min(Math.max(margen, hueco.x + hueco.w / 2 - W / 2), ancho - W - margen)
  const mitad = alto / 2
  // El borde bajo la fila de arriba (lo respetado que está en el cuarto de arriba) y el techo del pie.
  const bajoFila = Math.max(margen, ...respetar.filter((r) => r.y + r.h <= alto * 0.3).map((r) => r.y + r.h + 8))
  const sobrePie = Math.min(alto - margen, ...respetar.filter((r) => r.y >= mitad).map((r) => r.y - 8))
  const reserva = sobrePie < alto - margen ? alto - sobrePie : movil ? 96 : 72
  const c = (lugar, l, t, h, esTira = false) => ({ lugar, left: l, top: dentro(t, h), h, tira: esTira })
  const lista = []
  if (!tira) {
    lista.push(c('abajo', left, hueco.y + hueco.h + 12, H), c('arriba', left, hueco.y - 12 - H, H))
    if (!movil) {
      lista.push(c('derecha', Math.min(hueco.x + hueco.w + 12, ancho - W - margen), hueco.y, H), c('izquierda', Math.max(hueco.x - 12 - W, margen), hueco.y, H))
    }
    lista.push(c('sobre-el-pie', left, alto - reserva - H, H))
  }
  if (movil && !sinTira) lista.push(c('tira-arriba', left, bajoFila, Hc, true), c('tira-sobre-el-pie', left, alto - reserva - Hc, Hc, true))
  const medir = (k) => {
    const caja = { x: k.left, y: k.top, w: W, h: k.h }
    return tapa(caja, hueco) + 3 * respetar.reduce((t, r) => t + tapa(caja, r), 0)
  }
  const puntos = lista.map((k) => [k, medir(k)])
  // El primero de los mejores (el orden es la preferencia: debajo, encima, a un lado...).
  let [mejor, pm] = puntos.reduce((m, p) => (p[1] < m[1] ? p : m))
  const ant = previo && puntos.find(([k]) => k.lugar === previo)
  if (ant && ant[1] <= pm + 600) [mejor, pm] = ant
  return { left: mejor.left, top: mejor.top, lugar: mejor.lugar, tira: mejor.tira, tapa: pm }
}

/** ¿Este paso pide HACER algo con lo señalado (y por eso se deja tocar)? Los que solo explican se miran, no se tocan. */
export const pideHacer = (p) => Boolean(p && ('listo' in p || p.alTocar || p.libre || p.tocable))

/** La parte común de dos cajas `{ x, y, w, h }`, o null si no se enciman (tocarse por la orilla no cuenta). */
export function interseccion(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y)
  const w = Math.min(a.x + a.w, b.x + b.w) - x, h = Math.min(a.y + a.h, b.y + b.h) - y
  return w > 0 && h > 0 ? { x, y, w, h } : null
}

/**
 * Qué hace la guía con la pantalla en un paso, de una sola vez para que el velo, lo tocable y el aro
 * nunca se contradigan: `hueco` es la pieza señalada con su aire (o null).
 *  - `velo`: se oscurece todo menos el hueco. También en los pasos «libres» (el mapa libre, lo demás bajo el velo).
 *  - `bloqueo`: las franjas que paran los toques (estilos CSS). Si el paso pide hacer algo, el hueco queda
 *    libre y solo él; si solo explica, se bloquea todo. `bloquear: false` no bloquea nada.
 *  - `aro`: la aureola, solo en lo que hay que tocar o mirar ahora (nunca en un botón deshabilitado).
 * Con una pieza declarada que no se encuentra (oculta, aún sin montar) NO se oscurece ni se bloquea:
 * antes quedaba una pantalla entera bloqueada sin decir por qué.
 */
export function plan(paso, hueco, { deshabilitada = false } = {}) {
  if (!hueco) {
    if (paso.objetivo || paso.velo === false) return { velo: false, bloqueo: [], aro: false }
    return { velo: true, bloqueo: paso.bloquear === false ? [] : [{ inset: 0 }], aro: false }
  }
  let bloqueo = []
  if (paso.bloquear !== false) {
    bloqueo = pideHacer(paso)
      ? [{ left: 0, top: 0, right: 0, height: Math.max(0, hueco.y) }, { left: 0, top: hueco.y + hueco.h, right: 0, bottom: 0 }, { left: 0, top: hueco.y, width: Math.max(0, hueco.x), height: hueco.h }, { left: hueco.x + hueco.w, top: hueco.y, right: 0, height: hueco.h }]
      : [{ inset: 0 }]
  }
  return { velo: true, bloqueo, aro: !deshabilitada }
}
