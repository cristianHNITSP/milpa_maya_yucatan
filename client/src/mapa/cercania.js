// Lo lejano bajo la bruma no se rotula: el algoritmo del mapa viejo (frontend/src/utils/simbolosCercanos.js).
//
// Con la cámara inclinada, las teselas lejanas se piden a MENOR zoom (un nivel menos cada vez
// que se dobla la distancia), y los filtros se evalúan con el zoom DE LA TESELA. Así que
// «zoom de la tesela ≥ zoom de la cámara − N» es «a menos de ~2^N veces la distancia al
// centro», sin tocar un dato. El umbral viaja en el `global-state` del estilo y solo se mueve
// al cruzar un zoom entero o el umbral de inclinación (cada cambio vuelve a maquetar esas
// teselas). En picado vale 0 y no filtra nada: todas las teselas están a la misma distancia.
export const ESTADO_CERCANIA = 'zoomSimbolosCerca'
const NIVELES = 2 // ~4 veces la distancia al centro; 1 casi al ras
const PITCH_AL_RAS = 66
const PITCH_ENTRA = 45
const PITCH_SALE = 40

/** `filtro` existente Y cercano; `margen` suma niveles. */
export const conCercania = (filtro, margen = 0) => {
  const cerca = ['>=', ['zoom'], ['-', ['number', ['global-state', ESTADO_CERCANIA], 0], margen]]
  return filtro ? ['all', filtro, cerca] : cerca
}

/** Lo contrario: solo lo LEJANO (para dibujar ahí algo más barato en su lugar). */
export const lejano = (margen = 0) => ['<', ['zoom'], ['-', ['number', ['global-state', ESTADO_CERCANIA], 0], margen]]

/** El umbral para una cámara (pura). */
export function umbralCercania(zoom, pitch, inclinadaAntes = false) {
  const inclinada = pitch >= PITCH_ENTRA || (inclinadaAntes && pitch > PITCH_SALE)
  const niveles = pitch >= PITCH_AL_RAS ? NIVELES - 1 : NIVELES
  return { inclinada, umbral: inclinada ? Math.floor(zoom) - niveles : 0 }
}

/** Mantiene el umbral al día mientras la cámara se mueve. */
export function seguirCercania(map) {
  if (typeof map.setGlobalStateProperty !== 'function') return
  let inclinada = false, actual = null
  const aplicar = () => {
    const r = umbralCercania(map.getZoom(), map.getPitch(), inclinada)
    inclinada = r.inclinada
    if (r.umbral === actual || !map.style?._loaded) return // lo rechaza antes de 'load'
    actual = r.umbral
    map.setGlobalStateProperty(ESTADO_CERCANIA, r.umbral)
  }
  map.on('load', aplicar)
  map.on('move', aplicar)
}

// ── Volumen por inclinación: desde arriba, todo plano ────────────────────
// Misma curva que árboles, edificios y puentes del mapa viejo: plano bajo 10°, pleno desde 30°.
const PITCH_SIN_VOLUMEN = 10
const PITCH_VOLUMEN_PLENO = 30
export const volumenPorInclinacion = (pitch) => Math.min(1, Math.max(0, (pitch - PITCH_SIN_VOLUMEN) / (PITCH_VOLUMEN_PLENO - PITCH_SIN_VOLUMEN)))

/** Multiplica las salidas de una rampa de altura (o la altura suelta) por `f`. */
export function escalarAltura(expr, f) {
  if (typeof expr === 'number') return expr * f
  if (!Array.isArray(expr)) return expr
  const [op, interp, entrada, ...resto] = expr
  if (op !== 'interpolate' && op !== 'step') return ['*', expr, f]
  return [op, interp, entrada, ...resto.map((v, i) => (i % 2 === 1 ? ['*', v, f] : v))]
}

/**
 * Las capas `fill-extrusion` de `ids` se acuestan al mirar desde arriba (altura y base, en pasos
 * de 5 %). `conVolumen()` en falso las deja planas siempre (sobre la foto no hay 3D). Devuelve
 * `revisar` para llamarlo cuando cambie lo de `conVolumen`.
 */
export function aplanarDesdeArriba(map, ids, conVolumen = () => true) {
  const originales = new Map()
  let aplicado = null
  const revisar = () => {
    if (!map.style?._loaded) return
    const v = conVolumen() ? Math.round(volumenPorInclinacion(map.getPitch()) * 20) / 20 : 0
    if (v === aplicado) return
    aplicado = v
    for (const id of ids) {
      if (!map.getLayer(id)) continue
      for (const prop of ['fill-extrusion-height', 'fill-extrusion-base']) {
        const clave = `${id}|${prop}`
        if (!originales.has(clave)) originales.set(clave, map.getPaintProperty(id, prop) ?? 0)
        map.setPaintProperty(id, prop, v >= 1 ? originales.get(clave) : escalarAltura(originales.get(clave), v))
      }
    }
  }
  map.on('load', revisar)
  map.on('pitch', revisar)
  return revisar
}
