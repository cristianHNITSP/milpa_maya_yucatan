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

/**
 * Dónde va el globo (`{ left, top }`, siempre DENTRO de la pantalla) para no tapar la pieza que explica.
 * `hueco`: la pieza con su aire ({ x, y, w, h }) o null; `W`/`H`: el ancho y el alto medidos del globo.
 * Antes se ponía con `bottom` sin medir el globo: con la pieza más abajo de la pantalla (el detalle sin
 * desplazar) `bottom` salía negativo y el globo, con sus botones, quedaba FUERA de la vista.
 */
export function colocar({ hueco, ancho, alto, W, H, movil, margen = 12 }) {
  const dentro = (top) => Math.max(margen, Math.min(top, alto - H - margen))
  const centrado = (ancho - W) / 2
  if (!hueco) return { left: centrado, top: dentro(alto / 2 - H / 2) }
  const left = movil ? margen : Math.min(Math.max(margen, hueco.x + hueco.w / 2 - W / 2), ancho - W - margen)
  const abajo = alto - (hueco.y + hueco.h) - margen // lo libre bajo la pieza
  const arriba = hueco.y - margen // lo libre sobre ella
  // `dentro` también aquí: con la pieza todavía fuera de la vista (mientras se desplaza hacia ella),
  // «arriba de ella» también quedaba fuera.
  if (abajo >= H + 12) return { left, top: dentro(hueco.y + hueco.h + 12) }
  if (arriba >= H + 12) return { left, top: dentro(hueco.y - 12 - H) }
  if (!movil) {
    // A un lado, si cabe (lo que va arriba o abajo de una columna alta).
    if (hueco.x + hueco.w + 12 + W + margen <= ancho) return { left: hueco.x + hueco.w + 12, top: dentro(hueco.y) }
    if (hueco.x - 12 - W >= margen) return { left: hueco.x - 12 - W, top: dentro(hueco.y) }
  }
  // No cabe sin taparla: la pieza ocupa casi toda la pantalla (el mapa). Abajo de ella, dejando ver el
  // pie (en el teléfono, el botón «Continuar» de la hoja plegada).
  if (hueco.w * hueco.h > ancho * alto * 0.45) return { left, top: dentro(Math.min(alto, hueco.y + hueco.h) - (movil ? 96 : 72) - H) }
  return { left, top: abajo >= arriba ? alto - H - margen : margen }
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
    if (paso.objetivo) return { velo: false, bloqueo: [], aro: false }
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
