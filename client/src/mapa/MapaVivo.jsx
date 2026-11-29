import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { equipoGeo } from './planPozo'
import { pointInRing } from './geo'
import { primerRotulo } from './movimiento'
import { createPortal } from 'react-dom'
import { apiFetch } from '@/lib/apiCliente'
import { ARBOLES_RALEO, obtenerPreferencias, usePreferencias } from '@/lib/preferencias'
import { BRUMA_CSS, colorBruma, colorDe, crearMapa, maplibregl, permitirRelieve, recuperarMapa, reservarMapa } from './motor'
import { CapaBruma, ID_BRUMA } from './bruma'
import { GRUPOS_POR_DEFECTO, cajaDe, estiloBase, geoParcelas, paletaNegocios, ponerVista, recolorear } from './estilo'
import { manejarIconoPoiFaltante, registrarIconosPoi } from './viejo/utils/poiIconos'
import { PARCELAS_RIEGO_3D } from './viejo/utils/capacidadDispositivo'
import { DIMENSIONES, capaClima, mesDe, valorEn } from './clima'
import { FUENTES_RIEGO, cintaCerca, geoRiego } from './riego'
import { mecatesPintados } from './rejillaMecates'
import { crecerConResorte } from './crecerConResorte'
import { TarjetaMapa } from './TarjetaMapa'
import { HojaMapa } from './HojaMapa'
import { Banderitas } from './Banderitas'
import { GAMA } from './gama'
import { anotarPerdida } from './recursos'
import { guardarCamara, leerCamara, useVista } from './vista'
import { aplanarDesdeArriba, seguirCercania } from './cercania'
import { cargarMarcas, marcaFaltante } from './marcaParcela'
import { saltoAlSuelo } from './saltoAlSuelo'
import { IDENTIFICABLES, elegirQueEs } from './queEs'

// El detector del «corte» del suelo queda apagado (no se borra): true para volver a vigilarlo en desarrollo.
const DETECTAR_CORTE = false

// Lo que se puede tocar, del de más arriba al de más abajo.
const TOCABLES = ['riego-cultivos', 'riego-equipo', 'riego-aspersores', 'riego-cintas', 'riego-tuberia', 'riego-cables', 'parcelas-grupo', 'parcelas-marca', 'parcelas-relleno']

// Los colores de cultivo del catálogo (una vez por visita; sin ellos, verde).
let cultivos = null
// ── Sembrar poco a poco ─────────────────────────────────────────────────────
// En vez de poner miles de árboles de un golpe (un tirón de 80-160 ms), los que FALTAN entran por
// tandas, del centro hacia afuera, cada tanda en un rato libre del navegador; cada una nace con la
// animación de crecer de la capa, así que se ve un bosque que va brotando, sutil. Los que ya
// estaban se quedan; los que sobran se van de una (su animación de irse).
// Medido con ~9 000 árboles: cada tanda reconstruía TODAS las instancias (17-45 ms) y armaba de
// nuevo 9 000 claves de texto; con tandas fijas de 450 eran ~20 reconstrucciones por siembra
// (tirones de 100-280 ms al soltar, y peor de lejos, donde hay más árboles). Ahora: la clave se
// calcula una vez por árbol, lo ya sembrado se lleva en un Set y las tandas son proporcionales
// (a lo más 4 reconstrucciones por siembra).
const TANDA_MIN = 450, TANDAS_MAX = 4
// Moviéndose, PEREZOSO (pedido: «que se vaya dibujando como en un juego, sin un cálculo grande de
// golpe»): tandas chicas, una por cuadro, del centro hacia afuera. Antes entraba todo de una vez y
// solo al terminar cada remuestreo, que con zonas nuevas era al soltar el ratón.
const TANDA_MOVIENDO = 300
// «Moviéndose» también con la cámara al ras: su arrastre va por jumpTo y MapLibre no lo cuenta
// (isMoving() da falso todo el arrastre, medido); la velocidad de la cámara sí (movimiento.js).
const seMueve = (m) => Boolean(m?.isMoving?.() || (m?.__velocidadPx ?? 0) > 0.5)
function crearSembrador(capa) {
  // Fase 2 (punto 1): por DIFERENCIA. Antes, en cada remuestreo se ordenaba la lista ENTERA por
  // distancia y la capa recibía y recorría los ~9 000 árboles aunque casi nada cambiara. Ahora se
  // calcula qué entra, qué sale y qué cambió (nivel, copa, alto o suelo, contra la foto (símbolos) que se
  // guarda al mandarlo); solo lo que entra se ordena, y la capa solo toca eso.
  // Y si la diferencia ya la mandó el worker (`aplicar`), ni eso: solo se toca lo que cambió.
  let mostrados = [], pendientes = [], cursor = 0, turno = 0, pedido = 0, tanda = TANDA_MIN, cambiaron = null
  // De qué emisión del worker es lo sembrado (null: de otra fuente o a medias) y con qué huecos.
  let version = null, huecosDe = null
  // LA MISMA clave que la capa (clavePunto en arbolesCapa3d.js): con una más gruesa, dos árboles a
  // menos de 1 m se confundían y el viejo se quedaba dibujado para siempre (medido en el arnés).
  const clave = (p) => (p._claveNum ??= Math.round((p.lng + 92) * 1e6) * 8_388_608 + Math.round((p.lat - 18) * 1e6))
  // Marcas PROPIAS de este sembrador (símbolos: dos mapas a la vez no se pisan): si el árbol está
  // mostrado, en qué vuelta llegó, y la foto de cómo se dibujó (nivel, copa, alto, suelo).
  // EN guarda el PROPIO objeto: una copia hecha con `{ ...p }` (orilla, costura) trae los símbolos de
  // p, y con un `true` pasaba por mostrada sin estarlo.
  const EN = Symbol('mostrado'), VISTO = Symbol('visto'), FB = Symbol('banda'), FR = Symbol('radio'), FA = Symbol('alto'), FS = Symbol('suelo'), IX = Symbol('lugar')
  let vuelta = 0
  const foto = (p) => { p[EN] = p; p[FB] = p.banda; p[FR] = p.radio; p[FA] = p.alto; p[FS] = p.suelo; return p }
  const cambio = (antes, ahora) => antes[FB] !== ahora.banda || antes[FR] !== ahora.radio || antes[FA] !== ahora.alto || antes[FS] !== ahora.suelo
  // `mostrados` con lugar fijo (sacar = traer el último a su hueco) y, perezoso, un índice por clave.
  let porClave = null
  const indice = () => {
    if (!porClave) { porClave = new Map(); for (let i = 0; i < mostrados.length; i++) { const p = mostrados[i]; p[IX] = i; porClave.set(clave(p), p) } }
    return porClave
  }
  const meter = (p) => { p[IX] = mostrados.length; mostrados.push(p); porClave?.set(clave(p), p) }
  const sacar = (p) => {
    const i = p[IX], u = mostrados.pop()
    if (u !== p) { mostrados[i] = u; u[IX] = i }
    porClave?.delete(clave(p)); p[EN] = null
  }
  const libre = window.requestIdleCallback ?? ((f) => setTimeout(() => f({ timeRemaining: () => 8 }), 90))
  const paso = (mio, salen = null) => {
    if (mio !== turno) return
    const nuevos = pendientes.slice(cursor, cursor + tanda).map(foto)
    cursor += nuevos.length
    if (!nuevos.length && !salen?.length && !cambiaron?.length) return
    for (const p of nuevos) meter(p)
    capa.actualizarArboles(mostrados, { nuevos: cambiaron?.length ? nuevos.concat(cambiaron) : nuevos, salen: salen ?? [] })
    cambiaron = null
    // Moviéndose, al cuadro siguiente: con el mapa dibujando sin parar, `requestIdleCallback` casi no llega.
    if (cursor < pendientes.length) pedido = seMueve(capa.map) ? requestAnimationFrame(() => paso(mio)) : libre(() => paso(mio), { timeout: 220 })
  }
  // Lo que falta, del centro hacia afuera (lo que se mira brota primero); arrastrando, de UNA vez;
  // quieto, en tandas. Solo esto se ordena.
  const encolar = (faltan, salen, map) => {
    const c = map.getCenter(), kx = Math.cos((c.lat * Math.PI) / 180)
    const orden = new Float64Array(faltan.length), idx = new Uint32Array(faltan.length)
    for (let i = 0; i < faltan.length; i++) { const p = faltan[i], dx = (p.lng - c.lng) * kx, dy = p.lat - c.lat; orden[i] = dx * dx + dy * dy; idx[i] = i }
    idx.sort((a, b) => orden[a] - orden[b])
    pendientes = Array.from(idx, (i) => faltan[i])
    cursor = 0
    tanda = seMueve(map) ? TANDA_MOVIENDO : Math.max(TANDA_MIN, Math.ceil(pendientes.length / TANDAS_MAX))
    ;(window.cancelIdleCallback ?? clearTimeout)(pedido)
    paso(++turno, salen)
  }
  return {
    /** Siembra la lista COMPLETA. `deEmision`: el id de la emisión del worker de la que sale, si sale de una. */
    sembrar(puntos, map, deEmision = null, huecos = null) {
      // Por IDENTIDAD primero (el reparto reusa sus objetos): sin un Map de ~9 500 claves por llamada
      // (medido: ~180 llamadas por recorrido, la clave y el Map eran lo más caro que quedaba). La clave
      // solo se calcula para los pocos mostrados cuyo objeto ya no vino: o salieron o se rehicieron.
      const v = ++vuelta
      for (const q of puntos) q[VISTO] = v
      const siguen = [], salen = [], sueltos = new Map()
      cambiaron = []
      for (const p of mostrados) {
        if (p[VISTO] === v) { if (cambio(p, p)) cambiaron.push(foto(p)); siguen.push(p) }
        else sueltos.set(clave(p), p)
      }
      const faltan = []
      for (const q of puntos) {
        if (q[EN] === q) continue
        const p = sueltos.size ? sueltos.get(clave(q)) : undefined
        if (!p) { faltan.push(q); continue }
        // El mismo árbol en un objeto nuevo (su tesela se recalculó): sigue, y solo se redibuja si cambió.
        sueltos.delete(clave(q)); p[EN] = null
        const distinto = cambio(p, q)
        foto(q); if (!distinto) { q[FB] = p[FB]; q[FR] = p[FR]; q[FA] = p[FA]; q[FS] = p[FS] } else cambiaron.push(q)
        siguen.push(q)
      }
      for (const p of sueltos.values()) { p[EN] = null; salen.push(p) }
      mostrados = siguen
      porClave = null
      version = deEmision; huecosDe = huecos
      encolar(faltan, salen, map)
    },
    /** La diferencia que mandó el worker, si lo sembrado es la emisión de la que parte (directa o por
     *  una cadena de emisiones que no llegaron a sembrarse; se aplican en orden). Si no, false. */
    aplicar(e, huecos, map) {
      if (version == null || huecos !== huecosDe || cursor < pendientes.length) return false
      const cadena = []
      for (let k = e; k && cadena.length < 8; k = k.anterior) { cadena.push(k); if (k.desde === version) break }
      if (cadena[cadena.length - 1].desde !== version) return false
      cadena.reverse()
      // Lo que entra en un eslabón intermedio se mete ya; lo que entra en el último se encola (brota
      // del centro hacia afuera). Lo que entra y sale en la misma aplicación no llega a la capa.
      const porC = indice(), salen = [], entraron = new Map(), cambian = new Map(), faltan = []
      const quitar = (p, c) => { sacar(p); cambian.delete(c); if (entraron.has(c)) entraron.delete(c); else salen.push(p) }
      for (let n = 0; n < cadena.length; n++) {
        const k = cadena[n], final = n === cadena.length - 1
        for (const c of k.salen) { const p = porC.get(c); if (p) quitar(p, c) }
        for (const j of k.toca) {
          const q0 = k.sembrable(j)
          if (!q0) continue
          const c = clave(q0), p = porC.get(c)
          const q = sinArbolesEnParcelas([q0], huecos)[0]
          if (!q) { if (p) quitar(p, c); continue }
          if (!p) { if (final) faltan.push(q); else { meter(foto(q)); entraron.set(c, q) } continue }
          if (p === q) { if (cambio(p, q)) cambian.set(c, foto(q)); continue }
          // El mismo árbol en otro objeto: toma su lugar; se redibuja solo si cambió.
          const distinto = cambio(p, q)
          mostrados[p[IX]] = q; q[IX] = p[IX]; porC.set(c, q); p[EN] = null
          foto(q); if (!distinto) { q[FB] = p[FB]; q[FR] = p[FR]; q[FA] = p[FA]; q[FS] = p[FS] } else cambian.set(c, q)
          if (entraron.has(c)) entraron.set(c, q)
        }
      }
      // Lo que SALIÓ en un eslabón y VOLVIÓ en otro no salió: se queda (el mismo árbol en otro objeto).
      // Antes iba a la capa a la vez en `salen` y en lo que entra, la capa lo dejaba muriendo y al
      // terminar la animación lo quitaba aunque siguiera mostrado: zonas enteras sin un árbol
      // (medido en el arnés: 681 de 2 008 mostrados sin instancia, la mayoría en el centro).
      if (salen.length) {
        const vuelve = new Map()
        faltan.forEach((q, i) => vuelve.set(clave(q), i))
        const siguenFuera = []
        for (const p of salen) {
          const c = clave(p), i = vuelve.get(c)
          let q = porC.get(c)
          if (q) entraron.delete(c) // volvió en un eslabón intermedio: ya está en `mostrados`
          else if (i !== undefined) { q = faltan[i]; faltan[i] = null; meter(q) } // vuelve en el último
          else { siguenFuera.push(p); continue }
          if (cambio(p, q)) cambian.set(c, foto(q))
          else { foto(q); q[FB] = p[FB]; q[FR] = p[FR]; q[FA] = p[FA]; q[FS] = p[FS] }
        }
        salen.length = 0
        salen.push(...siguenFuera)
        if (faltan.includes(null)) { const resto = faltan.filter(Boolean); faltan.length = 0; faltan.push(...resto) }
      }
      version = e.id
      cambiaron = [...entraron.values()]
      for (const [c, q] of cambian) if (!entraron.has(c)) cambiaron.push(q)
      encolar(faltan, salen, map)
      return true
    },
    vaciar() { turno++; pendientes = []; cursor = 0; for (const p of mostrados) p[EN] = null; mostrados = []; porClave = null; version = null; capa.actualizarArboles([]) },
  }
}
// La orilla de la mancha de árboles (el presupuesto los pone de lo más cercano al centro hacia
// fuera: quedaba un DISCO con borde duro). En el último tercio se van encogiendo y raleando con
// un sorteo fijo por árbol: la orilla se deshace como bruma, no como un corte.
// Los huecos SIN árboles: cada parcela del usuario y el claro de su equipo (bomba, controlador y
// paneles), como en la app anterior (reportado: «los árboles se comen la parcela y el pozo»).
function huecosDeParcelas(parcelas) {
  const huecos = []
  for (const p of parcelas ?? []) {
    const v = (p.vertices ?? []).map((q) => (Array.isArray(q) ? q : [q.lng, q.lat]))
    if (v.length >= 3) {
      const xs = v.map((q) => q[0]), ys = v.map((q) => q[1])
      huecos.push({ caja: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], anillo: v })
    }
    // El claro del equipo de CADA zona (antes solo el de la zona 1: los árboles se comían el de la 2).
    const zs = p.zonas?.length ? p.zonas : [{ punto_equipo: p.punto_equipo, orientacion_equipo_grados: p.orientacion_equipo_grados }]
    for (const z of zs) {
      const claro = Array.isArray(z.punto_equipo) && v.length >= 3 ? equipoGeo(v, z.punto_equipo, z.orientacion_equipo_grados ?? null)?.claro : null
      if (!claro) continue
      const [lng, lat] = claro.centro, rLat = claro.radioM / 110540, rLng = claro.radioM / (111320 * Math.cos((lat * Math.PI) / 180))
      huecos.push({ caja: [lng - rLng, lat - rLat, lng + rLng, lat + rLat], circulo: { lng, lat, rLng, rLat } })
    }
  }
  return huecos
}
// La densidad de árboles (Preferencias → Mapa) RALEA al sembrar (ARBOLES_RALEO, ver lib/preferencias.js): se
// queda la fracción con un sorteo FIJO por posición: el mismo árbol sigue o no sigue al moverse.
const quedaEnRaleo = (t, f) => f >= 1 || ((((Math.round(t.lng * 1e6) * 73856093) ^ (Math.round(t.lat * 1e6) * 19349663)) >>> 0) / 4294967296) < f
// Quita los árboles de las parcelas y el claro de su equipo, y ralea según la densidad elegida.
function sinArbolesEnParcelas(puntos, huecos) {
  const f = ARBOLES_RALEO[obtenerPreferencias().mapaArboles] ?? 1
  if (!puntos?.length || (!huecos?.length && f >= 1)) return puntos
  return puntos.filter((t) => quedaEnRaleo(t, f) && !(huecos ?? []).some((h) => {
    const [x0, y0, x1, y1] = h.caja
    if (t.lng < x0 || t.lng > x1 || t.lat < y0 || t.lat > y1) return false
    if (h.circulo) { const dx = (t.lng - h.circulo.lng) / h.circulo.rLng, dy = (t.lat - h.circulo.lat) / h.circulo.rLat; return dx * dx + dy * dy <= 1 }
    return pointInRing(t.lng, t.lat, h.anillo)
  }))
}

function conBordeSuave(puntos, map, copiaDeOrilla) {
  if (!puntos?.length) return puntos
  const c = map.getCenter(), kx = Math.cos((c.lat * Math.PI) / 180)
  const d = new Float64Array(puntos.length)
  let max = 0
  for (let k = 0; k < puntos.length; k++) { const p = puntos[k]; d[k] = Math.hypot((p.lng - c.lng) * kx, p.lat - c.lat); if (d[k] > max) max = d[k] }
  if (!(max > 0)) return puntos
  const out = []
  for (let k = 0; k < puntos.length; k++) {
    const p = puntos[k], t = d[k] / max
    if (t < 0.66) { out.push(p); continue }
    const f = 1 - (t - 0.66) / 0.34 // 1 → 0 hacia la orilla
    const azar = (Math.sin(p.lng * 12.9898e3 + p.lat * 78.233e3) * 43758.5453) % 1
    if (Math.abs(azar) > f) continue
    out.push(copiaDeOrilla(p, Math.round(f * 16) / 16))
  }
  return out
}
// Lo plano del riego que se esconde de la parcela que va en 3D (si no, saldría dos veces).
// Caja [oeste, sur, este, norte] de todo lo de una parcela (contorno, pozo y su trazado), una vez por objeto.
const CAJAS = new WeakMap()
function cajaDeParcela(p) {
  if (CAJAS.has(p)) return CAJAS.get(p)
  const b = [Infinity, Infinity, -Infinity, -Infinity]
  const sumar = (q) => { if (Array.isArray(q) && typeof q[0] === 'number') { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]) } else if (Array.isArray(q)) q.forEach(sumar) }
  for (const v of p.vertices ?? []) sumar(Array.isArray(v) ? v : [v.lng, v.lat])
  sumar(p.punto_equipo)
  for (const fc of Object.values(p.trazado ?? {})) for (const f of fc?.features ?? []) sumar(f.geometry?.coordinates)
  const r = Number.isFinite(b[0]) ? b : null
  CAJAS.set(p, r)
  return r
}
// ── Lo que el riego despeja del bosque (capa de árboles: `aplastarDentroDe`) ───────────────────
// Los recintos del equipo de todas sus zonas (uno por pozo); el primero es el de la zona 1.
const zonasEquipo = (p) => (p.trazado?.equipo?.features ?? []).filter((f) => f.properties?.tipo === 'zona_equipo' && f.geometry?.type === 'Polygon').map((f) => f.geometry.coordinates[0])
const zonaEquipo = (p) => zonasEquipo(p)[0]
// El claro del equipo: el disco que cubre su recinto (`zona_equipo`, paneles, bomba y controlador) con
// 2 m de holgura; sin recinto, 14 m alrededor del pozo, como antes.
function claroDeEquipo(p) {
  const z = zonaEquipo(p)
  if (z?.length > 2) {
    const n = z.length - 1, c = [0, 0]
    for (let i = 0; i < n; i++) { c[0] += z[i][0] / n; c[1] += z[i][1] / n }
    const kx = 111320 * Math.cos((c[1] * Math.PI) / 180)
    let r = 0
    for (const q of z) r = Math.max(r, Math.hypot((q[0] - c[0]) * kx, (q[1] - c[1]) * 110540))
    return { centro: c, radioM: Math.min(40, r + 2) }
  }
  return Array.isArray(p.punto_equipo) ? { centro: p.punto_equipo, radioM: 14 } : null
}
// Douglas-Peucker en metros (lng/lat, cerca del ecuador de Yucatán basta la escala local).
function simplificar(l, tolM) {
  if (l.length < 3) return l
  const kx = 111320 * Math.cos((l[0][1] * Math.PI) / 180), ky = 110540
  const marca = new Uint8Array(l.length); marca[0] = marca[l.length - 1] = 1
  const pila = [[0, l.length - 1]]
  while (pila.length) {
    const [i, j] = pila.pop()
    const ax = l[i][0] * kx, ay = l[i][1] * ky, dx = l[j][0] * kx - ax, dy = l[j][1] * ky - ay, L = Math.hypot(dx, dy) || 1e-9
    let peor = -1, dmax = tolM
    for (let k = i + 1; k < j; k++) { const d = Math.abs((l[k][0] * kx - ax) * dy - (l[k][1] * ky - ay) * dx) / L; if (d > dmax) { dmax = d; peor = k } }
    if (peor > 0) { marca[peor] = 1; pila.push([i, peor], [peor, j]) }
  }
  return l.filter((_, k) => marca[k])
}
// Lo que la parcela ocupa EN EL TERRENO: la envolvente convexa de su contorno y de sus emisores (cintas
// y aspersores). Los mecates sembrados pueden salir del contorno dibujado (rejilla expandida) y con
// solo los vértices el bosque seguía de pie sobre esas cintas (medido en «Milpa San Antonio»).
const ANILLOS = new WeakMap()
function anilloDe(p) {
  if (ANILLOS.has(p)) return ANILLOS.get(p)
  const pts = (p.vertices ?? []).map((q) => (Array.isArray(q) ? q : [q.lng, q.lat]))
  const sumar = (c) => { if (typeof c?.[0] === 'number') pts.push(c); else if (Array.isArray(c)) c.forEach(sumar) }
  for (const f of p.trazado?.emisores?.features ?? []) sumar(f.geometry?.coordinates)
  const r = pts.length >= 3 ? envolvente(pts) : pts
  ANILLOS.set(p, r)
  return r
}
// Envolvente convexa (cadena monótona), sin cerrar.
function envolvente(pts) {
  const o = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const giro = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const mitad = (lista) => { const h = []; for (const q of lista) { while (h.length >= 2 && giro(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q) } h.pop(); return h }
  return [...mitad(o), ...mitad(o.reverse())]
}
// Metros del centro de la vista a la parcela (0 si cae dentro), por sus vértices.
function distanciaAParcela(p, c) {
  const v = anilloDe(p)
  if (v.length < 3) return Infinity
  const kx = 111320 * Math.cos((c.lat * Math.PI) / 180), ky = 110540
  let dentro = false, d = Infinity
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
    const [ax, ay] = [(v[j][0] - c.lng) * kx, (v[j][1] - c.lat) * ky], [bx, by] = [(v[i][0] - c.lng) * kx, (v[i][1] - c.lat) * ky]
    if ((by > 0) !== (ay > 0) && 0 < ((ax - bx) * (0 - by)) / (ay - by) + bx) dentro = !dentro
    const ex = bx - ax, ey = by - ay, t = Math.max(0, Math.min(1, -(ax * ex + ay * ey) / (ex * ex + ey * ey || 1)))
    d = Math.min(d, Math.hypot(ax + ex * t, ay + ey * t))
  }
  return dentro ? 0 : d
}
// UN anillo para la principal y sus VECINAS PEGADAS (pedido: dos parcelas juntas, y la de al lado
// salía con el bosque encima de la siembra). La capa de árboles acepta un solo anillo y lo prueba
// par-impar: cada parcela cerrada y unidas por un PUENTE de ida y vuelta (A0 → B0 … → B0 → A0) da
// exactamente la unión. El puente acuesta a medias los árboles junto a él, así que solo se unen las
// que quedan a menos de 40 m (puente corto, entre sus vértices más cercanos) y hasta 128 vértices.
function anilloUnido(parcelas) {
  const kx = 111320 * Math.cos((20.8 * Math.PI) / 180), ky = 110540
  const d2 = (a, b) => ((a[0] - b[0]) * kx) ** 2 + ((a[1] - b[1]) * ky) ** 2
  const base = anilloDe(parcelas[0])
  if (base.length < 3) return null
  let out = [...base, base[0]]
  for (const q of parcelas.slice(1)) {
    const v = anilloDe(q)
    if (v.length < 3 || out.length + v.length + 2 > 128) continue
    let mejor = [Infinity, 0, 0]
    for (let i = 0; i < out.length; i++) for (let j = 0; j < v.length; j++) { const d = d2(out[i], v[j]); if (d < mejor[0]) mejor = [d, i, j] }
    if (mejor[0] > 40 * 40) continue
    const [, i, j] = mejor
    const vr = [...v.slice(j), ...v.slice(0, j)]
    // El puente sale de out[i]: se recorre lo hecho empezando ahí y se cierra de vuelta en ese punto.
    const giro = [...out.slice(i), ...out.slice(0, i)]
    out = [...giro, giro[0], ...vr, vr[0]]
  }
  return out
}
const TRAMOS_ARBOLES = 24 // MAX_TUBO / 2 de arbolesImpostores.js
// Los corredores de tubería de las parcelas en 3D, por prioridad (la principal primero), simplificados
// hasta caber en los 24 tramos: antes se mandaba la tubería Y la red guardada (la misma, dos veces) y
// la capa de árboles cortaba en el tramo 24, así que a la parcela de al lado no le tocaba nada.
function corredoresDeRiego(parcelas) {
  const lineas = (g) => (g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates : [])
  const grupos = parcelas.map((q, i) => {
    const t = (q.trazado?.equipo?.features ?? []).filter((f) => f.properties?.tipo === 'tuberia').flatMap((f) => lineas(f.geometry))
    const ls = t.length ? t : (q.red_conduccion?.tramos ?? [])
    // La capa de árboles abre UN claro redondo (el equipo de la zona 1 de la principal); los demás recintos,
    // de las vecinas y de las otras zonas de la principal, se despejan con sus diagonales como corredores.
    const recintos = zonasEquipo(q).slice(i > 0 ? 0 : 1).filter((z) => z?.length > 4)
    return [...ls, ...recintos.flatMap((z) => [[z[0], z[2]], [z[1], z[3]]])]
  })
  for (let tol = 0.5; tol < 200; tol *= 2) {
    const out = []
    let n = 0
    for (const g of grupos) {
      const s = g.map((l) => simplificar(l, tol)).filter((l) => l.length > 1)
      const tramos = s.reduce((a, l) => a + l.length - 1, 0)
      if (n + tramos > TRAMOS_ARBOLES) break
      out.push(...s); n += tramos
    }
    // Cabe todo, o ya no se simplifica más: lo de las parcelas lejanas se queda fuera.
    if (out.length && (out.length === grupos.reduce((a, g) => a + g.length, 0) || tol > 25)) return out
  }
  return grupos[0]?.length ? grupos[0].map((l) => simplificar(l, 50)) : null
}
// Los rasgos de un trazado con su parcela en las propiedades, una vez por colección.
const ETIQUETADOS = new WeakMap()
function deParcela(fc, id) {
  if (!fc?.features) return []
  let r = ETIQUETADOS.get(fc)
  if (!r) { r = fc.features.map((f) => (f?.properties?.parcela != null ? f : { ...f, properties: { ...f?.properties, parcela: id } })); ETIQUETADOS.set(fc, r) }
  return r
}
const PLANAS_RIEGO = ['riego-cintas', 'riego-aspersores', 'riego-tuberia', 'riego-cables', 'riego-equipo', 'riego-zonas', 'riego-zonas-borde']
// Una pieza 3D tocada → la tarjeta del mapa (las mismas propiedades que la versión plana).
function tarjetaDePieza(q, lngLat) {
  if (q.tipo) {
    const d = q.dim_m
    // Las medidas reales del cálculo con los mismos nombres que las planas (la tarjeta las lee igual).
    return { tipo: 'pieza', lngLat, fija: true, datos: { ...q, radio: q.radio ?? q.radio_mojado_m ?? q.alcance_m ?? null, marco: q.marco ?? q.marco_m ?? null, separacion_goteros: q.separacion_goteros ?? q.separacion_goteros_m ?? null, medida: Array.isArray(d) ? `${d.map((v) => Number(v).toLocaleString('es-MX', { maximumFractionDigits: 2 })).join(' × ')} m` : '' } }
  }
  const radio = q.radio_mojado_m ?? q.alcance_m ?? 0
  return { tipo: radio ? 'aspersor' : 'cinta', lngLat, fija: true, datos: { ...q, cultivo: q.cultivo ?? '', radio, modelo: q.modelos_texto ?? '', separacion: q.separacion_cintas_m ?? null, separacion_goteros: q.separacion_goteros_m ?? null, marco: q.marco_m ?? null, origen_radio: q.origen_radio ?? null } }
}
// Los colores del cielo (nubes, tormenta, lluvia), del tema actual: de noche, nubes oscuras.
const coloresCielo = () => ({
  sky: colorDe('color-mix(in srgb, var(--agua) 45%, var(--card))'),
  // El mismo color de la bruma (motor.js): el cielo en el horizonte y el suelo lejano son UN color, sin costura.
  horizon: colorDe(BRUMA_CSS),
  fog: colorDe(BRUMA_CSS),
  nube: colorDe('color-mix(in srgb, var(--card) 94%, var(--foreground))'),
  tormenta: colorDe('color-mix(in srgb, var(--foreground) 45%, var(--card))'),
  lluvia: colorDe('color-mix(in srgb, var(--agua) 40%, var(--muted-foreground))'),
})
// Los colores de los puentes 3D, del tema actual (la malla los lleva horneados).
// Con el tema industrial, los de su maqueta (como en el mapa viejo: edificio bajo y alto, calle).
const coloresPuentes = (industrial = false) => (industrial ? {
  concreto: colorDe('var(--ind-edificio-bajo)'), peatonal: colorDe('var(--ind-edificio-alto)'),
  madera: colorDe('var(--ind-edificio-bajo)'), rodamiento: colorDe('var(--ind-calle)'),
} : {
  concreto: colorDe('color-mix(in srgb, var(--card) 72%, var(--foreground))'),
  peatonal: colorDe('color-mix(in srgb, var(--card) 60%, var(--tierra))'),
  madera: colorDe('color-mix(in srgb, var(--tierra) 80%, black)'),
  rodamiento: colorDe('var(--card)'),
})
// El centro de cada municipio, para su nombre en el mapa (una vez por visita).
let municipios = null
const traerMunicipios = () => (municipios ??= apiFetch('/api/gis/municipios').then(
  (l) => ({ type: 'FeatureCollection', features: (l ?? []).map((m) => ({ type: 'Feature', properties: { nombre: m.nombre }, geometry: { type: 'Point', coordinates: [m.lng, m.lat] } })) }),
  () => { municipios = null; return null }, // sin caché del fallo: la próxima visita lo vuelve a pedir
))
// Sin respuesta (null) o con error: colores por omisión ahora y se vuelve a pedir la próxima vez.
// id → color; con `.nombres` (id → nombre) para las chinchetas de cultivo.
export const traerCultivos = () => (cultivos ??= apiFetch('/api/parcelas/cultivos').then((d) => { if (!d?.cultivos) cultivos = null; const m = new Map((d?.cultivos ?? []).map((c) => [c.id, c.color])); m.nombres = new Map((d?.cultivos ?? []).map((c) => [c.id, c.nombre])); return m }, () => { cultivos = null; const m = new Map(); m.nombres = new Map(); return m }))

/**
 * El mapa de verdad (MapLibre). Un solo lienzo por pantalla; se monta una vez y lo demás
 * (base, «Qué ver», parcelas, selección, clima) se le cambia en caliente, sin rehacer el estilo.
 *
 *   base: 'satelite' | 'relieve' | 'ciudad'    grupos: ids de GRUPOS (Qué ver)
 *   datos: ids de DIMENSIONES, en el orden en que se eligieron: se pinta el PRIMERO y las tarjetas dicen todos
 *   parcelas / selId / onSel                  onClima({ estado, dim, min, max, error })   onInclinado(bool)
 *   onRumbo(grados): a cada giro
 *   onInclinacion(grados): a cada cambio de inclinación
 *   industrial: el tema industrial del mapa viejo (curvas de nivel, retícula, placas ámbar)
 *   renderParcela(parcela, { fija, cerrar }): la tarjeta de una parcela en su popup
 *   ref: { acercar, alejar, zoomSeguido, girar, orientar, alNorte, ubicar, inclinar, irA }
 */
// Hasta dónde acerca tocar un punto vacío del mapa grande (`acercarAlTocar`): se ven las calles y las casas.
export const ZOOM_CALLE = 17.5

export const MapaVivo = forwardRef(function MapaVivo({ base = 'satelite', grupos = GRUPOS_POR_DEFECTO, parcelas, selId, onSel, datos = [], onClima, onInclinado, onRumbo, onInclinacion, renderParcela, onTarjeta, industrial = false, tarjetaInicial = null, acercarAlTocar = false, className }, ref) {
  const caja = useRef(null)
  const mapa = useRef(null)
  const listo = useRef(false)
  const clima = useRef([]) // [{ dim, capa }] de los datos elegidos (el primero es el pintado)
  const [perdido, setPerdido] = useState(false)
  // La tarjeta del punto: un solo popup de MapLibre cuyo contenido es un portal de React.
  // `tarjetaInicial`: la que estaba abierta cuando el mapa se soltó (vistas/Mapa.jsx la devuelve al volver).
  const [tarjeta, setTarjeta] = useState(tarjetaInicial)
  // «Esto es: …»: lo que se toca y no abre tarjeta propia (pozo, negocio, edificio, agua, municipio), 1.8 s.
  const [globo, setGlobo] = useState(null)
  const globoT = useRef(0)
  useEffect(() => () => clearTimeout(globoT.current), [])
  // En el teléfono las tarjetas no van pegadas al punto (tapaban la columna de botones y se salían por
  // la orilla, reportado): van en una hoja abajo, sobre el Dock, como en las apps de mapas.
  const enHoja = GAMA.tactil || (typeof matchMedia !== 'undefined' && matchMedia('(max-width: 640px)').matches)
  const marcaToque = useRef(null)
  const ultimaHoja = useRef(null)
  const nodo = useMemo(() => document.createElement('div'), [])
  const popup = useRef(null)
  const acomodar = useRef(() => {})
  const bruma = useRef(null)
  // Lo que tapa el panel: viaja DENTRO de cada vuelo (fitBounds/flyTo). Aplicarlo aparte con
  // setPadding o easeTo usa jumpTo por dentro y cancela el vuelo que esté en curso.
  const relleno = useRef({ top: 0, right: 0, bottom: 0, left: 0 })
  const banderas = useRef(null)
  const [dimsClima, setDimsClima] = useState([])
  const [{ mes: mesVista }] = useVista() // el mes de los datos y de la lluvia del cielo (null = el de hoy)
  const mes = mesDe({ mes: mesVista })
  const [mapaListo, setMapaListo] = useState(false) // la capa de clima puesta, con su mínimo y máximo
  const props = useRef({})
  // Los huecos de árboles de las parcelas (ver huecosDeParcelas); al cambiar ellas, se resiembra.
  const huecos = useRef([])
  useEffect(() => {
    huecos.current = huecosDeParcelas(parcelas)
    if (listo.current) remuestrearArboles()
  }, [parcelas]) // eslint-disable-line react-hooks/exhaustive-deps
  const valoresEn = (ll) => clima.current.map((k) => valorEn(k.capa, ll.lng, ll.lat))
  const volumen = useRef(null)
  const centros = useRef(new Map()) // id de parcela → su centro (para anclar su tarjeta)
  props.current = { onSel, onClima, onInclinado, onRumbo, onInclinacion, onTarjeta, base, grupos, parcelas, industrial, selId, tarjeta, acercarAlTocar }

  // ── Montar una vez ────────────────────────────────────────────────────────
  const alOcultar = useRef(null) // la limpieza del montaje (se devuelve al recuperar el mapa de la reserva)
  useEffect(() => {
    // Volviendo antes de que caducara la reserva (motor.js reservarMapa): el MISMO mapa, sin lienzo WebGL nuevo
    // ni teselas que volver a bajar. Todo lo demás de este efecto ya está hecho y sigue vivo en él.
    if (alOcultar.current && recuperarMapa(mapa.current)) return alOcultar.current
    const cam = leerCamara() // donde se quedó la última vez (aquí o en el asistente)
    if (cam) encuadradas.current = true // nace donde estabas: no se salta a encuadrar todas las parcelas
    const map = crearMapa(caja.current, estiloBase(base, grupos), cam ? { centro: cam.center, zoom: cam.zoom, rumbo: cam.bearing ?? 0, inclinacion: Math.min(cam.pitch ?? 0, 72) } : undefined)
    map.on('moveend', () => guardarCamara(map))
    map.__conRelieve = GAMA.relieve && grupos.includes('relieve3d') // nunca solo (revisarRiego3d lo quita con una parcela en 3D)
    mapa.current = map
    seguirCercania(map) // lo lejano, bajo la bruma, no se rotula
    // DIAGNÓSTICO del «corte» del suelo al moverse (ver detectorCorte.js). APAGADO: el corte se corrigió
    // (ruido IGN en movimiento.js). Cambiar DETECTAR_CORTE a true para volver a vigilarlo en desarrollo.
    if (DETECTAR_CORTE && import.meta.env.DEV) import('./detectorCorte').then(({ detectarCorte }) => { if (!map._removed) detectarCorte(map) })
    // Desde arriba, todo plano; y en las bases de foto o dibujo del terreno, siempre plano.
    volumen.current = aplanarDesdeArriba(map, ['edificios-3d', 'c-muelles', 'riego-equipo'], () => props.current.base === 'ciudad')
    if (import.meta.env.DEV) window.__mapa = map // solo en desarrollo: para medirlo desde el arnés
    // Sin tope de ancho: lo pone la ficha (18rem; a dos columnas si no cabe a lo alto, TarjetaMapa.jsx).
    popup.current = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'popup-simdes', maxWidth: 'none' }).setDOMContent(nodo)
    const soltarCrecer = crecerConResorte(nodo.parentElement, nodo) // otro contenido: crece la tarjeta, no su texto
    // Si la ficha cambia de tamaño (se ensancha a dos columnas), el globo vuelve a escoger de qué lado abrir.
    const reacomodar = new ResizeObserver(() => { const pp = popup.current; if (pp?.isOpen()) pp.setLngLat(pp.getLngLat()) })
    reacomodar.observe(nodo)
    // Una chincheta pedida antes de que su dibujo esté listo: un hueco transparente ya (sin el error
    // de MapLibre); cargarMarcas la reemplaza por la planta en cuanto se rasteriza.
    // (MapLibre 6: el evento `styleimagemissing` ya solo avisa; las imágenes se suplen con este resolutor, v5-to-v6-migration-guide.md)
    map.setMissingStyleImageResolver((id) => {
      if (marcaFaltante(map, id)) return
      if (/^marca-(\d|grupo)$/.test(id) && !map.hasImage(id)) map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) })
      else if (id.startsWith('poi-')) manejarIconoPoiFaltante(map, id, paletaNegocios()) // una tesela llegó antes que las insignias
    })
    // La bruma del suelo por distancia (mapa/bruma.js): DESPUÉS del suelo y ANTES de lo de three (que se pone luego, debajo
    // de los rótulos), y otra vez si el mapa pierde el contexto (MapLibre no restaura las capas personalizadas).
    const ponerBrumaSuelo = () => {
      if (map._removed || !map.style) return
      if (map.getLayer(ID_BRUMA)) map.removeLayer(ID_BRUMA)
      // Antes de lo primero que sea de three (capa personalizada) o rótulo: el anillo solo vela suelo, y puesto DESPUÉS de
      // los árboles (al recuperar el contexto se vuelve a añadir) velaba también las copas cercanas con una franja de pantalla.
      const orden = map.style._order, capas = map.style._layers
      map.addLayer(new CapaBruma(colorBruma), orden.find((id) => id !== ID_BRUMA && (capas[id]?.type === 'custom' || capas[id]?.type === 'symbol')))
    }
    map.on('webglcontextrestored', ponerBrumaSuelo)
    map.on('load', () => { cargarMarcas(map); registrarIconosPoi(map, paletaNegocios()); ponerBrumaSuelo(); listo.current = true; setMapaListo(true); ponerVista(map, props.current.base, props.current.grupos); map.fire('simdes:listo') })

    // Un toque: la pieza de más arriba gana (equipo › aspersor › cinta › tubería › parcela).
    const visibles = () => TOCABLES.filter((id) => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none')
    map.on('click', (e) => {
      // MapLibre a veces revienta al consultar íconos mientras los reacomoda («Out of bounds», visto en
      // WebKit): ese toque se ignora en vez de tumbar el mapa.
      // Primero los modelos 3D del riego (se pregunta a lo que se dibuja: la caja de cada modelo).
      const p3d = riegoCapa.current?.piezaEn?.(e.point, GAMA.tactil ? 10 : 5)
      // En 3D las cintas y sus goteros son una malla sin datos y su capa plana va escondida: tocar un
      // gotero no abría nada (reportado). La cinta más cercana en pantalla da su ficha (separación de
      // goteros, entre cintas, cultivo).
      const cinta = !p3d && riegoIds.current.length ? cintaCerca(map, cintasDibujadas.current, riegoIds.current, e.point, GAMA.tactil ? 14 : 8) : null
      if (cinta) { setTarjeta({ tipo: 'cinta', datos: cinta.properties, lngLat: e.lngLat, fija: true }); return }
      if (p3d) riegoCapa.current.rebotar?.(p3d) // la pieza tocada da un aplastón y rebota (mapa/estilo3d.js)
      if (p3d) { setTarjeta(tarjetaDePieza({ ...p3d.props, parcela: p3d.props?.parcela ?? riegoIds.current[0] }, p3d.lngLat ? { lng: p3d.lngLat[0] ?? p3d.lngLat.lng, lat: p3d.lngLat[1] ?? p3d.lngLat.lat } : e.lngLat)); return }
      let f
      try { f = map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: visibles() })[0] } catch { return }
      const id = f?.layer?.id
      // Varias parcelas juntas: acercar hasta donde se separan.
      if (id === 'parcelas-grupo') {
        const centro = f.geometry.coordinates
        Promise.resolve(map.getSource('parcelas-punto')?.getClusterExpansionZoom(f.properties.cluster_id))
          .then((z) => map.easeTo({ center: centro, zoom: Math.min(16, (z ?? map.getZoom() + 2) + 0.3), duration: 800, padding: relleno.current }))
          .catch(() => map.easeTo({ center: centro, zoom: map.getZoom() + 2, duration: 800 }))
        return
      }
      if (id === 'parcelas-relleno' || id === 'parcelas-marca') {
        const pid = f.id ?? f.properties.id
        if (id === 'parcelas-marca') map.flyTo({ center: f.geometry.coordinates, zoom: Math.max(map.getZoom(), 16.5), duration: 900, padding: relleno.current })
        // En el teléfono, primero su tarjeta (con «Ver detalle»); en la computadora, directo al panel
        // (la tarjeta ya se vio al pasar el cursor).
        if (GAMA.tactil) setTarjeta({ tipo: 'parcela', id: pid, lngLat: centros.current.get(pid) ?? e.lngLat, fija: true })
        else { setTarjeta(null); props.current.onSel?.(pid) }
        return
      }
      if (f && id === 'riego-cultivos') {
        const n = f.properties.mecates
        setTarjeta({ tipo: 'pieza', datos: { tipo: 'cultivo', etiqueta: f.properties.nombre, mecates: n, parcela: f.properties.parcela, detalle: `${n} ${n === 1 ? 'mecate' : 'mecates'} en esta mancha` }, lngLat: { lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }, fija: true })
        return
      }
      if (f) {
        const tipo = id === 'riego-aspersores' ? 'aspersor' : id === 'riego-cintas' ? 'cinta' : 'pieza'
        setTarjeta({ tipo, datos: f.properties, lngLat: e.lngLat, fija: true })
        return
      }
      // En Clima, tocar el mapa deja una banderita con el valor de ese punto (hasta 5).
      const habia = props.current.tarjeta?.fija
      setTarjeta(null)
      setGlobo(null)
      if (clima.current.length) { banderas.current?.fijar(e.lngLat, valoresEn(e.lngLat)); return }
      // Sin datos encendidos: si lo tocado es algo que se sabe nombrar, un globo dice qué es (y no acerca).
      if (!habia) {
        const capas = IDENTIFICABLES.filter((id) => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none')
        let que = null
        try { if (capas.length) que = elegirQueEs(map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: capas })) } catch { /* reacomodando íconos */ }
        if (que) { setGlobo({ ...que, x: e.point.x, y: e.point.y }); clearTimeout(globoT.current); globoT.current = setTimeout(() => setGlobo(null), 1800); return }
      }
      // Mapa grande: tocar un punto vacío ACERCA, con un vuelo suave, hasta ver las calles. No si el toque
      // solo cerraba una tarjeta, ni si ya se ven (de cerca, tocar no mueve nada). MapLibre no da `click`
      // tras un arrastre, y las parcelas y piezas ya salieron arriba con su tarjeta.
      if (props.current.acercarAlTocar && !habia && map.getZoom() < ZOOM_CALLE - 0.5) map.flyTo({ center: e.lngLat, zoom: ZOOM_CALLE, duration: 1100, padding: relleno.current })
    })
    if (!GAMA.tactil) {
      let cuadro = 0
      map.on('mousemove', (e) => {
        if (cuadro) return
        cuadro = requestAnimationFrame(() => {
          cuadro = 0
          try { map.getCanvas().style.cursor = map.queryRenderedFeatures(e.point, { layers: visibles() }).length ? 'pointer' : '' } catch { /* reacomodando íconos */ }
        })
      })
    }
    // Mapa grande (acercarAlTocar), con ratón y 3D: circulito en el suelo y clic = salto (saltoAlSuelo.js). No salta sobre
    // lo que se abre al tocarlo ni cuando el clic ya hace otra cosa (banderita, cerrar tarjeta, acercar a las calles).
    const soltarSalto = props.current.acercarAlTocar ? saltoAlSuelo(map, {
      cede: (pt) => { const r = [[pt.x - 6, pt.y - 6], [pt.x + 6, pt.y + 6]]; return Boolean(riegoCapa.current?.piezaEn?.(pt, 5) || (riegoIds.current.length && cintaCerca(map, cintasDibujadas.current, riegoIds.current, pt, 8)) || map.queryRenderedFeatures(r, { layers: visibles() }).length) },
      cedeClic: () => clima.current.length > 0 || Boolean(props.current.tarjeta?.fija) || map.getZoom() < ZOOM_CALLE - 0.5,
    }) : null
    map.on('movestart', () => setGlobo(null))
    map.on('pitchend', () => props.current.onInclinado?.(map.getPitch() > 6))
    map.on('rotate', () => props.current.onRumbo?.(map.getBearing()))
    map.on('pitch', () => props.current.onInclinacion?.(map.getPitch()))
    // Una tarjeta fija se cierra cuando su punto sale de la vista (si no, se queda flotando en la orilla).
    map.on('moveend', () => setTarjeta((t) => (t && !map.getBounds().contains(t.lngLat) ? null : t)))
    // La tarjeta y el panel no se enciman (las piezas flotantes conviven si no se pisan): si no cabe
    // a la derecha del panel se pasa al otro lado de su punto, y si su punto queda debajo del panel
    // se recoge (escala y se desvanece hacia él) hasta que vuelva a asomar.
    // Acomodo PROPIO y estable (antes `anchor` automático de MapLibre: al mover el mapa la tarjeta
    // saltaba de arriba a abajo y de lado a lado, reportado «se acomodan raro»). Arriba del punto
    // mientras quepa; debajo si no; de LADO cuando ni arriba ni abajo caben. Con margen (histéresis)
    // para no rebotar en el límite. Al cambiar de sitio el contenido FLUYE (FLIP con el resorte).
    // Lo que TAPA el mapa no son medidas fijas («72 px arriba») sino lo que de verdad está encima:
    // la barra de la app y el desplazamiento de la página (lo visible del mapa), y las piezas
    // marcadas con `data-tapa-mapa` (el panel, Hojita, la columna de botones, los créditos). Se
    // mide a lo más cada 250 ms y cuando alguna de ellas cambia de tamaño (ResizeObserver).
    let tapan = { t: 0, libre: null, rects: [] }
    const vigiaObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { tapan.t = 0; requestAnimationFrame(() => acomodar.current()) }) : null
    const vigilados = new Set()
    const medir = (caja) => {
      const ahora = performance.now()
      if (ahora - tapan.t < 250 && tapan.libre) return tapan
      const cr = caja.getBoundingClientRect()
      let top = Math.max(cr.top, 0), bottom = Math.min(cr.bottom, innerHeight), left = Math.max(cr.left, 0), right = Math.min(cr.right, innerWidth)
      // El contenedor con desplazamiento (la página): lo que queda bajo la barra de la app o fuera no cuenta.
      for (let n = caja.parentElement; n && n !== document.body; n = n.parentElement) {
        const o = getComputedStyle(n).overflowY
        if (o === 'auto' || o === 'scroll') { const r = n.getBoundingClientRect(); top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); left = Math.max(left, r.left); right = Math.min(right, r.right) }
      }
      const raiz = caja.parentElement?.parentElement ?? document
      const rects = []
      for (const e of raiz.querySelectorAll('[data-tapa-mapa]')) {
        if (!vigilados.has(e)) { vigilados.add(e); vigiaObs?.observe(e) }
        const r = e.getBoundingClientRect()
        if (r.width < 2 || r.height < 2 || r.right < cr.left || r.left > cr.right || r.bottom < cr.top || r.top > cr.bottom) continue
        rects.push({ x0: r.left - cr.left - 8, y0: r.top - cr.top - 8, x1: r.right - cr.left + 8, y1: r.bottom - cr.top + 8 })
      }
      tapan = { t: ahora, rects, libre: { L: left - cr.left + 8, T: top - cr.top + 8, R: right - cr.left - 8, B: bottom - cr.top - 8 } }
      return tapan
    }
    const area = (ax0, ay0, ax1, ay1, b) => Math.max(0, Math.min(ax1, b.x1) - Math.max(ax0, b.x0)) * Math.max(0, Math.min(ay1, b.y1) - Math.max(ay0, b.y0))
    // Acomodo PROPIO y vivo: en cada cuadro del movimiento se prueba de qué lado abrir (arriba, abajo
    // o a un lado del punto) y cuánto DESLIZARSE a lo largo (la punta sigue al punto), y gana el que
    // menos se sale de lo visible y menos tapa. Con histéresis: cambiar de lado cuesta, no rebota.
    let anclaje = null, desliz = 0, tapada = false, elPrevio = null, altoPublicado = 0
    acomodar.current = () => {
      const pp = popup.current
      if (!pp?.isOpen()) return
      const r = relleno.current, izq = r.left || 0
      const { x, y } = map.project(pp.getLngLat())
      const el = pp.getElement(), caja = map.getContainer()
      const nuevo = el !== elPrevio; elPrevio = el
      const { libre, rects } = medir(caja)
      const { L, R, T, B } = libre
      // Lo que le cabe de alto: el hueco visible (si aún así es más alta, se desplaza por dentro).
      const altoLibre = Math.max(160, B - T - 16)
      el?.style.setProperty('--popup-alto-max', `${altoLibre}px`)
      if (el && Math.abs(altoLibre - altoPublicado) > 8) { altoPublicado = altoLibre; el.dataset.altoLibre = String(altoLibre); el.dispatchEvent(new Event('simdes:hueco')) }
      // Crece al llegar el cálculo del riego: se acomoda entonces también (y las banderitas se apartan).
      if (el && !el.__obs && typeof ResizeObserver !== 'undefined') { el.__obs = new ResizeObserver(() => { acomodar.current(); banderas.current?.recolocar() }); el.__obs.observe(el) }
      const ancho = el?.offsetWidth || 280, alto = el?.offsetHeight || 240
      const PUNTA = 24, OFF = 14, ORILLA = 22 // la punta queda a ≥22 px de las esquinas
      // [lado, preferencia, x0 e y0 sin deslizar, eje del deslizamiento]
      const lados = [['bottom', 0, x - ancho / 2, y - PUNTA - alto, 'x'], ['top', 8, x - ancho / 2, y + PUNTA, 'x'],
        ['left', 14, x + PUNTA, y - alto / 2, 'y'], ['right', 16, x - PUNTA - ancho, y - alto / 2, 'y']]
      let mejor = null
      for (const [lado, pref, bx, by, eje] of lados) {
        const largo = eje === 'x' ? ancho : alto, tope = largo / 2 - ORILLA
        // Deslizamientos que tienen sentido: ninguno, el que la mete en lo visible y los que la
        // sacan de encima de cada pieza que tapa (por un lado o por el otro).
        const ss = new Set([0])
        const meter = eje === 'x' ? (bx < L ? L - bx : bx + ancho > R ? R - bx - ancho : 0) : (by < T ? T - by : by + alto > B ? B - by - alto : 0)
        ss.add(meter)
        if (lado === anclaje) ss.add(desliz)
        for (const o of rects) {
          if (eje === 'x') { ss.add(o.x1 - bx); ss.add(o.x0 - bx - ancho) } else { ss.add(o.y1 - by); ss.add(o.y0 - by - alto) }
        }
        for (const s0 of ss) {
          const s = Math.max(-tope, Math.min(tope, s0))
          const x0 = eje === 'x' ? bx + s : bx, y0 = eje === 'y' ? by + s : by, x1 = x0 + ancho, y1 = y0 + alto
          const dentro = area(x0, y0, x1, y1, { x0: L, y0: T, x1: R, y1: B })
          let tapa = 0
          for (const o of rects) tapa += area(x0, y0, x1, y1, o)
          const costo = (ancho * alto - dentro) / 40 + tapa / 60 + pref + Math.abs(s) * 0.04
            + (lado === anclaje ? Math.min(12, Math.abs(s - desliz) * 0.2) : 30)
          if (!mejor || costo < mejor.costo) mejor = { costo, lado, s, x0, y0 }
        }
      }
      const tapa = izq > 0 && x < izq - 4
      if (tapa !== tapada) { tapada = tapa; el?.classList.toggle('popup-tapada', tapa); banderas.current?.recolocar() }
      const { lado: quiere, s } = mejor
      if (import.meta.env.DEV) window.__acomodo = { mejor, ancho, alto, libre, rects, x, y } // para el arnés
      const off = quiere === 'bottom' ? [s, -OFF] : quiere === 'top' ? [s, OFF] : quiere === 'left' ? [OFF, s] : [-OFF, s]
      // Último recurso: si ni la mejor cabe (hueco más chico que la tarjeta), se corre hacia dentro
      // aunque se despegue de su punto, y la punta se esconde: verla completa vale más que tocarlo.
      const ex = mejor.x0 < L ? L - mejor.x0 : mejor.x0 + ancho > R ? Math.max(L - mejor.x0, R - mejor.x0 - ancho) : 0
      const ey = mejor.y0 < T ? T - mejor.y0 : mejor.y0 + alto > B ? Math.max(T - mejor.y0, B - mejor.y0 - alto) : 0
      off[0] += ex; off[1] += ey
      el?.classList.toggle('popup-sin-punta', Math.abs(ex) + Math.abs(ey) > 1)
      // La punta vuelve al punto: se corre lo contrario de lo que se deslizó la tarjeta.
      el?.style.setProperty('--punta-x', `${quiere === 'bottom' || quiere === 'top' ? -s : 0}px`)
      el?.style.setProperty('--punta-y', `${quiere === 'left' || quiere === 'right' ? -s : 0}px`)
      if (quiere !== anclaje) {
        const c = el?.querySelector('.maplibregl-popup-content'), antes = !nuevo && c?.getBoundingClientRect()
        c?.__flip?.cancel()
        anclaje = quiere; desliz = s; pp.options.anchor = quiere; pp.setOffset(off)
        if (antes && !matchMedia('(prefers-reduced-motion: reduce)').matches && !document.documentElement.classList.contains('sin-movimiento')) {
          const d = c.getBoundingClientRect(), dx = antes.left - d.left, dy = antes.top - d.top
          try { if (Math.hypot(dx, dy) > 2) c.__flip = c.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 620, easing: getComputedStyle(c).getPropertyValue('--resorte').trim() || 'ease-out' }) } catch { /* sin resorte: salta */ }
        }
        banderas.current?.recolocar()
      } else if (Math.abs(s - desliz) > 0.5 || Math.abs(ex) + Math.abs(ey) > 0.5 || el?.__corrido) { desliz = s; pp.setOffset(off) }
      if (el) el.__corrido = Math.abs(ex) + Math.abs(ey) > 0.5
    }
    map.on('move', () => acomodar.current())

    // ── La bruma del horizonte ─────────────────────────────────────────────
    // La bruma ya NO es una franja de pantalla: es por distancia real a la cámara, en el suelo (CapaBruma, mapa/bruma.js)
    // y en lo de three (sus sombreadores), con el color del horizonte del cielo. Este `div` solo lleva ya las estrellas de
    // noche, que necesitan la altura de la línea del horizonte: está a f / tan(inclinación) por encima del centro.
    const ponerBruma = () => {
      const el = bruma.current
      if (!el) return
      const pitch = map.getPitch(), h = map.getCanvas().clientHeight
      const fuerza = Math.min(1, Math.max(0, (pitch - 38) / 18))
      if (fuerza <= 0) { el.style.opacity = '0'; return }
      const fov = map.transform.fovInRadians ?? (36.87 * Math.PI) / 180
      const f = h / 2 / Math.tan(fov / 2)
      const pad = map.getPadding()
      const cy = (h + (pad.top || 0) - (pad.bottom || 0)) / 2
      const yh = cy - f / Math.tan((pitch * Math.PI) / 180)
      el.style.opacity = String(fuerza)
      el.style.setProperty('--horizonte', `${Math.max(0, yh).toFixed(1)}px`)
    }
    map.on('move', ponerBruma)
    map.on('resize', ponerBruma)
    map.on('load', ponerBruma)

    // ── Otro tema: el mapa también (y en el mismo cuadro, para que la gota lo revele) ──
    let firma = ''
    const alCambiarTema = () => {
      if (!listo.current || !map.style) return
      const nueva = colorDe('var(--background)') + colorDe('var(--primary)')
      if (nueva === firma) return
      firma = nueva
      recolorear(map, props.current.base, props.current.grupos)
      map.__recolorearCielo?.()
      cargarMarcas(map)
      puentes.current?.then((capa) => capa?.recolorear(coloresPuentes(props.current.industrial)))
      cielo.current?.then((c) => c?.recolorear())
      // El recoloreado pisó el tema industrial: se vuelve a poner encima, con sus curvas del tema nuevo.
      if (props.current.industrial) industrialMod.current?.then((t) => { t.quitarTemaIndustrial(map); t.aplicarTemaIndustrial(map); t.renovarCurvas(map) })
      map.redraw?.()
    }
    const obs = new MutationObserver(alCambiarTema)
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-paleta', 'data-tema', 'style'] })
    map.once('load', () => { firma = colorDe('var(--background)') + colorDe('var(--primary)') })
    // El navegador puede quitarle el lienzo al mapa (memoria): se avisa y vuelve solo.
    map.on('webglcontextlost', () => { setPerdido(true); anotarPerdida() }) // 3 días sin holgura (recursos.js)
    // MapLibre quita las capas propias (los puentes 3D) al perder el lienzo: se rehacen al volver.
    map.on('webglcontextrestored', () => { setPerdido(false); puentes.current = null; ponerPuentes(); riego3d.current = null; riegoCapa.current = null; cultivos3d.current = null; cultivosCapa.current = null; riegoDe.current = undefined; revisarRiego3d(); arboles.current = null; sembrador.current = null; remuestrearArboles() })
    map.on('moveend', () => revisarRiego3d())
    // Morir de verdad: al caducar la reserva, si nace otro mapa o si la app lo suelta a propósito (el trazado).
    const destruir = () => {
      soltarSalto?.(); obs.disconnect(); vigiaObs?.disconnect(); reacomodar.disconnect(); soltarCrecer(); popup.current?.remove()
      const c = cielo.current; cielo.current = null; c?.then((x) => x?.destruir())
      map.remove(); if (mapa.current === map) mapa.current = null; listo.current = false; alOcultar.current = null
      // Las pantallas visitadas quedan montadas y OCULTAS (<Activity mode="hidden"> en App.jsx): los ref SOBREVIVEN a
      // esta muerte y al volver nace un mapa nuevo. Todo lo que vivía en el viejo se olvida aquí; si no, los `??=`
      // reusaban capas muertas (reportado: «al salir y entrar no salen los árboles», «las plantas no cargan…»).
      riego3d.current = null; riegoCapa.current = null; cultivos3d.current = null; cultivosCapa.current = null
      riegoDe.current = undefined; riegoIds.current = []
      generacionArboles.current++; clearTimeout(otraVuelta.current); arboles.current = null; arbolesCapa.current = null; sembrador.current = null
      puentes.current = null; marcados.current = new Map()
      setMapaListo(false)
    }
    // Al ocultarse no muere: queda en PAUSA y en reserva (motor.js). Lo que estaba en vuelo se cancela: la siembra
    // de árboles pendiente (si no, seguiría pidiendo trabajo a los workers con el mapa oculto).
    alOcultar.current = () => {
      generacionArboles.current++; clearTimeout(otraVuelta.current)
      reservarMapa(map, destruir)
    }
    return alOcultar.current
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const cuandoListo = (fn) => { const map = mapa.current; if (!map) return; if (listo.current) fn(map); else map.once('simdes:listo', () => fn(map)) }

  // ── El riego en 3D: los modelos reales del mapa viejo (viejo/utils/riegoCapa3d.js) ──────
  // Bomba, controlador, paneles con su estructura, aspersores con su chorro, cintas con goteros,
  // tubería y los surcos del cultivo, en metros. Esa capa dibuja UN trazado (como en el mapa viejo:
  // la parcela en pantalla), así que de cerca toma la parcela con trazado más cercana al centro, y
  // su versión plana se esconde para no salir dos veces. Las demás quedan planas (cada capa de three
  // cuesta). Three ya viene en su trozo con los puentes.
  // ── Íconos tapados por copas (como la app anterior) ───────────────────────────────────────
  // MapLibre dibuja chinchetas y pozos sin prueba de profundidad: un pozo detrás de un árbol salía
  // ENTERO encima de él (reportado: «la perspectiva de los componentes»). La capa de árboles dice cuáles
  // tienen una copa entre ellos y el ojo (`tapados`, oclusionArboles.js) y esos se atenúan (ver
  // SI_TAPADO en estilo.js). Mientras se mueve, cada 120 ms; al soltar, una vez más.
  const ocluibles = useRef({ pozos: [], 'riego-cultivos': [] }) // fuente → rasgos (id = su índice)
  const marcados = useRef(new Map()) // `${fuente}:${id}` → tapado
  const revisarTapados = useRef(null)
  // Datos nuevos en una fuente: sus ids (= índice) ya son otros rasgos; se borra lo marcado.
  const olvidarTapados = (map, fuente) => {
    for (const k of [...marcados.current.keys()]) if (k.startsWith(`${fuente}:`)) marcados.current.delete(k)
    try { map.removeFeatureState({ source: fuente }) } catch { /* fuente aún sin cargar */ }
  }
  useEffect(() => {
    if (!mapaListo) return undefined
    let ultimo = 0, pendiente = 0
    const revisar = (forzar = false) => {
      const map = mapa.current
      if (!map?.style || map.getZoom() < 15) return
      const ahora = performance.now()
      if (!forzar && ahora - ultimo < 120) { clearTimeout(pendiente); pendiente = setTimeout(() => revisar(true), 130); return }
      ultimo = ahora
      arboles.current?.then((a) => {
        const capa = a?.capa
        if (!capa?.tapados || mapa.current !== map) return
        for (const [fuente, rasgos] of Object.entries(ocluibles.current)) {
          if (!rasgos.length || !map.getSource(fuente)) continue
          const res = capa.tapados(rasgos.map((f) => f.geometry.coordinates))
          if (!res) continue
          res.forEach((t, id) => {
            const k = `${fuente}:${id}`
            if ((marcados.current.get(k) ?? false) === t) return
            marcados.current.set(k, t)
            map.setFeatureState({ source: fuente, id }, { tapado: t })
          })
        }
      })
    }
    revisarTapados.current = revisar
    let quitar = () => {}
    cuandoListo((map) => {
      const mover = () => revisar(), soltar = () => revisar(true)
      map.on('move', mover); map.on('moveend', soltar)
      quitar = () => { map.off('move', mover); map.off('moveend', soltar) }
    })
    return () => { clearTimeout(pendiente); quitar(); revisarTapados.current = null }
  }, [mapaListo]) // eslint-disable-line react-hooks/exhaustive-deps

  const riego3d = useRef(null)     // promesa de la capa
  const riegoCapa = useRef(null)   // la capa ya lista (para tocar sus piezas)
  const riegoDe = useRef(undefined) // clave de las parcelas dibujadas en 3D (ids en orden, 'a,b')
  const riegoIds = useRef([])
  const cintasDibujadas = useRef([])       // esas parcelas; la primera es la principal (la elegida o la más cercana)
  const cultivos3d = useRef(null)  // promesa de la capa de cultivos 3D
  const cultivosCapa = useRef(null) // esa capa ya lista (para saber si sigue en el mapa)
  const visiblesRiego = () => {
    const g = props.current.grupos ?? [], r = g.includes('riego'), q = g.includes('equipo')
    return { tuberia: r, cinta: r, aspersores: r, goteros: r, cable: q, equipo: q }
  }
  // Carga por RADIO (pedido: con dos parcelas juntas, al mover la cámara los componentes de una
  // desaparecían porque solo UNA iba en 3D). Van en 3D todas las parcelas con trazado que caen en un
  // círculo alrededor del centro de la vista, corrido hacia donde mira la cámara cuando va inclinada
  // (lo de enfrente es lo que se ve). Las que ya iban se quedan hasta 1.3 radios (sin parpadeo en la
  // orilla). Todas en UNA capa: los modelos van instanciados, así que cuestan casi lo mismo que una.
  const revisarRiego3d = () => {
    const map = mapa.current
    if (!map?.style || !listo.current) return
    let elegidas = []
    // Desde z15, como los edificios (antes 15.5: de lejos solo quedaban chinchetas, reportado).
    if (map.getZoom() >= 15 && (props.current.grupos ?? []).includes('parcelas')) {
      const conRiego = (p) => p.trazado?.equipo?.features?.length || p.trazado?.emisores?.features?.length
      const c = map.getCenter(), lienzo = map.getCanvas()
      const mx = 111320 * Math.cos((c.lat * Math.PI) / 180), my = 110540
      const mPorPx = (40075016.686 * Math.cos((c.lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom())
      const R = Math.min(1500, Math.max(250, 0.75 * Math.max(lienzo.clientWidth, lienzo.clientHeight) * mPorPx))
      const ade = R * 0.45 * Math.sin((map.getPitch() * Math.PI) / 180), rumbo = (map.getBearing() * Math.PI) / 180
      const cx = c.lng + (ade * Math.sin(rumbo)) / mx, cy = c.lat + (ade * Math.cos(rumbo)) / my
      const cerca = []
      for (const p of props.current.parcelas ?? []) {
        if (!conRiego(p)) continue
        // El centro de la parcela (el que ya se calculó para su tarjeta) menos su medio tamaño: una
        // parcela grande entra cuando su orilla llega al círculo, no su centro.
        const b = cajaDeParcela(p)
        const q = centros.current.get(p.id) ?? (b ? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] : p.punto_equipo)
        if (!Array.isArray(q)) continue
        const medio = b ? Math.hypot((b[2] - b[0]) * mx, (b[3] - b[1]) * my) / 2 : 0
        const d = Math.hypot((q[0] - cx) * mx, (q[1] - cy) * my) - medio
        const tope = p.id === props.current.selId ? R * 2 : riegoIds.current.includes(p.id) ? R * 1.3 : R
        if (d <= tope) cerca.push({ p, d: p.id === props.current.selId ? -Infinity : d })
      }
      // Tope de parcelas a la vez (memoria del teléfono): las más cercanas.
      elegidas = cerca.sort((a, b) => a.d - b.d).slice(0, PARCELAS_RIEGO_3D).map((x) => x.p)
    }
    const ids = elegidas.map((p) => p.id)
    const clave = [...ids].sort((a, b) => a - b).join(',')
    // Reportado: «a veces las plantas no cargan si cambio de sección, me toca refrescar». La promesa
    // de cada capa vive en un ref con `??=`: si la capa ya no estaba en ESTE mapa (se perdió el lienzo,
    // la quitó MapLibre) o su creación falló (addLayer lanzaba DENTRO del then: promesa rechazada para
    // siempre), el ref apuntaba a algo muerto y nunca se rehacía. Se comprueba antes de comparar la clave.
    const sinCapa = (capa) => capa && !map.getLayer(capa.id)
    if (sinCapa(cultivosCapa.current) || sinCapa(riegoCapa.current)) {
      if (sinCapa(cultivosCapa.current)) { cultivos3d.current = null; cultivosCapa.current = null }
      if (sinCapa(riegoCapa.current)) { riego3d.current = null; riegoCapa.current = null }
      riegoDe.current = undefined
    }
    if (clave === riegoDe.current && ids[0] === riegoIds.current[0]) return
    const mismas = clave === riegoDe.current
    riegoDe.current = clave
    riegoIds.current = ids
    permitirRelieve(map, props.current.base, ids.length === 0, props.current.grupos)
    aplastarParcela3d()
    if (mismas) return // solo cambió la principal (la del claro de árboles)
    const fuera = ['!', ['in', ['get', 'parcela'], ['literal', ids]]]
    for (const capa of PLANAS_RIEGO) if (map.getLayer(capa)) map.setFilter(capa, ids.length ? fuera : null)
    if (!ids.length) { riego3d.current?.then((c) => c?.actualizar(null)); cultivos3d.current?.then((c) => c?.actualizar([])); return }
    // Los cultivos de sus mecates, a escala (surcos con su planta: maíz, frijol, calabaza…).
    cultivos3d.current ??= import('./viejo/utils/cultivosCapa3d').then(({ CapaCultivos3D }) => {
      if (mapa.current !== map || !map.style) { cultivos3d.current = null; return null }
      const capa = new CapaCultivos3D()
      // SIEMPRE antes del riego: el agua, los discos y las marcas no escriben profundidad, y un
      // cultivo pintado DESPUÉS los borraba encima de la siembra. El orden dependía de qué import
      // llegaba primero (reportado: «aspersores sin agua», también tras cambiar de tema).
      if (map.getLayer(capa.id)) map.removeLayer(capa.id) // una vieja que quedó (si no, addLayer lanza)
      map.addLayer(capa, map.getLayer('riego-3d') ? 'riego-3d' : (primerRotulo(map) ?? 'parcelas-punto')) // con el barrido de movimiento encima
      cultivosCapa.current = capa
      return capa
    }).catch(() => { cultivos3d.current = null; riegoDe.current = undefined; return null }) // el próximo moveend reintenta
    Promise.all([cultivos3d.current, traerCultivos()]).then(([c, colores]) => {
      if (!c || riegoDe.current !== clave) return
      const celdas = (props.current.grupos ?? []).includes('mecates')
        ? elegidas.flatMap((p) => {
          const v = (p.vertices ?? []).map((q) => (Array.isArray(q) ? q : [q.lng, q.lat]))
          return mecatesPintados(v, p.celdas, p.rejilla_meta?.expandidas, (cid) => colores.get(cid) ?? '#7ac13f', p.rejilla_meta?.angulo ?? 0).filter((m) => !m.sinUsar)
        })
        : []
      c.actualizar(celdas)
    })
    riego3d.current ??= import('./viejo/utils/riegoCapa3d').then(({ CapaRiego3D }) => {
      if (mapa.current !== map || !map.style) { riego3d.current = null; return null }
      const capa = new CapaRiego3D({ encendido: obtenerPreferencias().mapaRiego !== false }) // el interruptor «Riego» de la ficha
      if (map.getLayer(capa.id)) map.removeLayer(capa.id)
      map.addLayer(capa, primerRotulo(map) ?? 'parcelas-punto') // debajo de las chinchetas (y del barrido de movimiento)
      riegoCapa.current = capa
      return capa
    }).catch(() => { riego3d.current = null; riegoDe.current = undefined; return null })
    riego3d.current.then((c) => {
      if (!c || riegoDe.current !== clave) return
      // Todo junto en una sola colección; cada rasgo lleva su parcela (la tarjeta la necesita).
      const junta = (k) => ({ type: 'FeatureCollection', features: elegidas.flatMap((p) => deParcela(p.trazado?.[k], p.id)) })
      c.actualizar({ emisores: junta('emisores'), equipo: junta('equipo') })
      c.setVisibles(visiblesRiego())
    })
  }

  // ── Árboles 3D (mapa/viejo/utils/arbolesCapa3d.js, los del mapa viejo) ──────────────────────
  // Cada árbol sale del dosel real (31_dosel.pmtiles: dónde hay copa y qué tan alta) y del uso de
  // suelo, sembrado por pedazos en un grupo de workers con su caché en disco y su presupuesto por
  // aparato. Se siembran al soltar la cámara (como en el mapa viejo, sin la siembra «a pie»);
  // en picado se acuestan. Con «Vegetación» en «Calles» o «Relieve» (sobre la foto ya se ven) y
  // no en gama baja. La parcela que va en 3D despeja su bosque (y un claro alrededor del equipo).
  const arboles = useRef(null) // promesa de { capa, datos }
  const arbolesCapa = useRef(null) // esa capa ya lista (para saber si sigue en el mapa)
  const generacionArboles = useRef(0)
  const otraVuelta = useRef(0)
  const sembrador = useRef(null)
  const quiereArboles = () => (props.current.grupos ?? []).includes('vegetacion') && ['ciudad', 'relieve'].includes(props.current.base)
  const remuestrearArboles = async () => {
    const map = mapa.current
    if (!map?.style || !listo.current) return
    const mia = ++generacionArboles.current
    if (!quiereArboles()) { sembrador.current?.vaciar(); return }
    // Reportado: «cuando me salgo y entro, los árboles no se renderizan». Si la capa ya no está en ESTE
    // mapa o su creación terminó en nada, el ref quedaba muerto y el `??=` nunca la rehacía (como el riego).
    if (arbolesCapa.current && !map.getLayer(arbolesCapa.current.id)) { arboles.current = null; arbolesCapa.current = null; sembrador.current = null }
    arboles.current ??= Promise.all([import('./viejo/utils/arbolesCapa3d'), import('./viejo/utils/arbolesDatos'), import('./viejo/data/arbolesAjustes')]).then(([m, datos, ajustes]) => {
      if (mapa.current !== map || !map.style) { arboles.current = null; return null }
      const capa = new m.CapaArboles3D()
      // Con las otras capas de three (riego, puentes), DESPUÉS de todo lo plano: una capa plana puesta
      // encima se pinta sin prueba de profundidad y los cortaba (reportado: el mar «se comía» los
      // árboles de la costa con un borde recto). La orilla ya no los desvanece, pero no hace falta: el
      // dosel acaba en la frontera del estado y la orilla es transparente adentro.
      map.addLayer(capa, primerRotulo(map) ?? 'parcelas-punto') // debajo de los rótulos (y del barrido de movimiento)
      capa.ajustarDetallePorInclinacion?.(map.getPitch())
      const alPitch = () => capa.ajustarDetallePorInclinacion?.(map.getPitch()), alMover = () => datos.registrarMovimiento(map)
      map.on('pitch', alPitch)
      map.on('move', alMover)
      if (props.current.industrial) capa.fijarIndustrial(true, colorDe('var(--ind-arbol-bajo)'), colorDe('var(--ind-arbol-alto)'))
      arbolesCapa.current = capa
      return { capa, datos, zoomMin: ajustes.ZOOM_DESVANECE_ARBOLES, alPitch, alMover }
    }).catch(() => { arboles.current = null; return null })
    const a = await arboles.current
    if (!a || mia !== generacionArboles.current) return
    sembrador.current ??= crearSembrador(a.capa)
    if (map.getZoom() < a.zoomMin) { sembrador.current.vaciar(); return }
    aplastarParcela3d()
    // Lo que ya llegó se pinta sin esperar a los pedazos en vuelo, cada tanda en su propio cuadro.
    // Lo que va llegando se siembra a lo más cada medio segundo (antes, en cada tesela: ~150 ms,
    // y cada siembra reconstruía todo).
    let pendiente = null, ultimaSiembra = 0
    // Lo del worker trae su diferencia con la emisión anterior (ver emisionDe en arbolesDatos.js): se
    // aplica si lo sembrado es esa emisión; si no, la lista completa, como antes.
    const sembrarSalida = (pts) => {
      const s = sembrador.current, h = huecos.current
      if (!pts?.sembrables) s.sembrar(conBordeSuave(sinArbolesEnParcelas(pts, h), map, a.datos.copiaDeOrilla), map)
      else if (!s.aplicar(pts, h, map)) s.sembrar(sinArbolesEnParcelas(pts.sembrables(), h), map, pts.id, h)
    }
    const alProgresar = (p) => {
      if (mia !== generacionArboles.current) return
      // También moviéndose (antes se esperaba al final del remuestreo, en la práctica al soltar): lo
      // que llega se siembra a lo más cada 300 ms en movimiento y cada 500 ms quieto, en tandas chicas.
      const ya = pendiente !== null
      pendiente = p
      if (ya) return
      setTimeout(() => requestAnimationFrame(() => { const q = pendiente; pendiente = null; ultimaSiembra = performance.now(); if (mia === generacionArboles.current && q) Promise.resolve(typeof q === 'function' ? q() : q).then((pts) => { if (mia === generacionArboles.current) sembrarSalida(pts) }) }), Math.max(0, (seMueve(map) ? 300 : 500) - (performance.now() - ultimaSiembra)))
    }
    try {
      const { puntos, faltan } = await a.datos.puntosArbolesEnVista(map, alProgresar)
      // Quedaron teselas sin pedir: otra vuelta en un momento (cada una pide las siguientes), hasta
      // que la vista entera tenga sus árboles. Moviéndose no: el remuestreo en movimiento ya sigue.
      // Solo la vuelta VIGENTE toca el reintento: una vieja que terminaba después (pasa al soltar tras
      // moverse) lo cancelaba, y el resto de las teselas no se pedía nunca (medido: «pide 8 de 24» y
      // ninguna vuelta más; cuadros vacíos hasta volver a mover el mapa).
      if (mia !== generacionArboles.current) return
      clearTimeout(otraVuelta.current)
      if (faltan > 0) otraVuelta.current = setTimeout(() => { if (!map.isMoving()) remuestrearArboles() }, 250)
      // Arrastrando, el reparto y la siembra en CUADROS DISTINTOS: juntos eran un solo tirón de
      // ~60 ms en Firefox (27 + 34); separados, ninguno pasa de un cuadro largo.
      if (map.isMoving()) { await new Promise((ok) => requestAnimationFrame(ok)); if (mia !== generacionArboles.current) return }
      pendiente = null
      if (mia === generacionArboles.current) sembrarSalida(puntos)
    } catch (err) {
      if (err?.name !== 'AbortError') console.warn('[árboles 3D] no se pudieron sembrar', err)
    }
  }
  // La parcela que va en 3D despeja su bosque y un claro alrededor del equipo (que suele quedar
  // fuera de su contorno, junto al pozo).
  const aplastadoFijo = useRef(null) // un contorno que pide quien usa el mapa (el trazo del asistente)
  const aplastarParcela3d = () => {
    arboles.current?.then((a) => {
      if (aplastadoFijo.current) { a?.capa.aplastarDentroDe(aplastadoFijo.current.anillo, aplastadoFijo.current.claro); return }
      // La capa de árboles acepta UN anillo, UN claro y hasta 24 tramos de corredor (MAX_TUBO = 48
      // puntos en arbolesImpostores.js, que no se toca). La principal (la elegida o la más cercana al
      // centro) da el anillo y el claro de SU equipo; los corredores van primero los de su tubería y
      // después los de las demás parcelas en 3D, con su zona de equipo como dos diagonales (sin anillo
      // propio, es lo que se puede despejar de ellas).
      const todas = riegoIds.current.map((id) => (props.current.parcelas ?? []).find((x) => x.id === id)).filter(Boolean)
      // La principal: la elegida, o la que tiene la vista encima (o la más cercana al centro). La
      // distancia de la carga por radio cuenta la caja de TODO el trazado (una tubería larga la
      // agranda) y dejaba de principal a la vecina: la parcela mirada quedaba con el bosque encima.
      const c = mapa.current?.getCenter()
      const sel = todas.find((q) => q.id === props.current.selId)
      const p = sel ?? (c ? todas.map((q) => [q, distanciaAParcela(q, c)]).sort((x, y) => x[1] - y[1])[0]?.[0] : todas[0])
      const orden = p ? [p, ...todas.filter((q) => q !== p)] : todas
      a?.capa.aplastarDentroDe(p ? anilloUnido(orden) : null, p ? claroDeEquipo(p) : null, p ? corredoresDeRiego(orden) : null)
    })
  }
  useEffect(() => {
    let rebote = 0
    const alSoltar = () => { clearTimeout(rebote); rebote = setTimeout(remuestrearArboles, 200) }
    // También MIENTRAS se mueve (pedido: «que no espere a que suelte el mouse»), a lo más cada
    // 0.9 s: lo que ya está en memoria se dibuja y lo que falta se va pidiendo. (Probado antes a
    // 0.7 s: subía el paneo de 20 a 120 ms, pero eso fue con el bucle del líquido y la textura del
    // suelo en el hilo principal, ya arreglados.) `?quieto` en la URL lo apaga para comparar.
    const enMovimiento = !new URLSearchParams(location.search).has('quieto')
    // El ritmo se ajusta SOLO a cada equipo y navegador: si el remuestreo deja un cuadro de más de
    // 50 ms, el siguiente espera más (hasta 3 s); si no, se acerca (hasta 0.9 s). Medido: en Brave
    // basta ~1.2 s; en Firefox el mismo trabajo traba el doble.
    let ultimoEnMovimiento = 0, cadencia = 1200
    const vigilar = () => {
      let previo = performance.now(), hubo = false
      const fin = previo + 700
      const paso = (t) => { if (t - previo > 50) hubo = true; previo = t; if (t < fin) requestAnimationFrame(paso); else cadencia = hubo ? Math.min(3000, cadencia * 1.5) : Math.max(900, cadencia * 0.9) }
      requestAnimationFrame(paso)
    }
    const alMover = () => {
      const ahora = performance.now()
      if (ahora - ultimoEnMovimiento < cadencia) return
      ultimoEnMovimiento = ahora
      remuestrearArboles()
      vigilar()
    }
    cuandoListo((map) => { map.on('moveend', alSoltar); if (enMovimiento) map.on('move', alMover); remuestrearArboles() })
    return () => { clearTimeout(rebote); mapa.current?.off('moveend', alSoltar); mapa.current?.off('move', alMover) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { remuestrearArboles() }, [base, grupos.join(','), industrial]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Tema industrial (mapa/viejo/utils/temaIndustrial.js, del mapa viejo) ─────────────────────
  // Curvas de nivel propias (relieve INEGI 15 m), retícula de puntos, placas ámbar y rótulos en
  // mayúsculas, retiñendo las capas (reversible). El equipo 3D pasa a su estilo industrial.
  const industrialMod = useRef(null)
  const estiloDelEquipo = (ind) => (ind ? 'endfield' : 'natural')
  useEffect(() => {
    // El estilo del EQUIPO 3D (pozo, bomba, aspersores) sigue SIEMPRE al del mapa. Antes, con el
    // mapa en Natural este efecto salía aquí sin tocarlo y se quedaba el «industrial» guardado en el
    // navegador por la app anterior (reportado: «el pozo y la bomba usan los del tema industrial»).
    import('./viejo/utils/estiloVisual').then((e) => e.establecerEstiloVisual(estiloDelEquipo(industrial)))
    if (!industrial && !industrialMod.current) return
    cuandoListo((map) => {
      industrialMod.current ??= Promise.all([import('./viejo/utils/temaIndustrial'), import('./viejo/utils/estiloVisual')]).then(([t, e]) => { t.registrarProtocoloCurvas(); return { ...t, estilo: e } })
      industrialMod.current.then((t) => {
        if (mapa.current !== map || !map.style) return
        t.estilo.establecerEstiloVisual(estiloDelEquipo(industrial))
        if (industrial) { ponerVista(map, props.current.base, props.current.grupos); t.aplicarTemaIndustrial(map) } else t.quitarTemaIndustrial(map)
        arboles.current?.then((a) => a?.capa.fijarIndustrial(industrial, colorDe('var(--ind-arbol-bajo)'), colorDe('var(--ind-arbol-alto)')))
        puentes.current?.then((capa) => capa?.recolorear(coloresPuentes(industrial)))
        riegoDe.current = undefined; revisarRiego3d() // el equipo se rehace con su estilo
      })
    })
  }, [industrial]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── La cámara al ras (viejo/utils/camaraSuelo.js, la física del mapa viejo) ──────────────
  // Colisión sobria con troncos, copas, edificios, puentes y el equipo (transformCameraUpdate),
  // arrastre a metros fijos al ras y desvanecido de lo que queda pegado a la cámara. Sin modo a pie.
  const camaraSuelo = useRef(null)
  useEffect(() => {
    if (!mapaListo) return undefined
    let vivo = true
    cuandoListo((map) => {
      import('./viejo/utils/camaraSuelo').then(({ crearCamaraSuelo }) => {
        if (!vivo || mapa.current !== map || camaraSuelo.current) return
        try { camaraSuelo.current = crearCamaraSuelo(map) } catch (e) { console.warn('[camara al ras]', e?.message ?? e) }
      })
    })
    return () => { vivo = false; camaraSuelo.current?.destruir?.(); camaraSuelo.current = null }
  }, [mapaListo]) // el mapa nace asíncrono: hasta que esté, cuandoListo no tiene a quién


  // ── El cielo: nubes, chubascos y rayos (cieloCapa.js, el del mapa viejo) ──
  // En su propio trozo (se baja la primera vez). La lluvia sale del ráster de precipitación del mes
  // (el mismo de la capa de clima): llueve donde el mes es lluvioso. En gama baja no se monta.
  const cielo = useRef(null) // promesa del cielo
  useEffect(() => {
    // Con el tema industrial no hay nubes (como en el mapa viejo: no casaban con el suelo negro).
    const quiere = grupos.includes('cielo') && !industrial
    if (!quiere && !cielo.current) return
    cuandoListo((map) => {
      cielo.current ??= Promise.all([import('./cieloCapa'), import('./viejo/utils/camaraSuelo')]).then(([{ crearCielo }, { columnasEnSuelo, firmaMundoSuelo }]) => {
        if (mapa.current !== map || !map.style) return null
        const c = crearCielo(map, coloresCielo, {
          // Como el mapa viejo: la lluvia no cae dentro de edificios ni puentes (al ras)…
          columnas: (lng, lat, lado, n) => columnasEnSuelo(map, lng, lat, lado, n),
          firmaSuelo: () => firmaMundoSuelo(map),
          // …y con lluvia sobre el equipo, el riego se pone en pausa (y vuelve al escampar).
          // El riego solo se apaga de DOS formas (pedido 2026-11-20): el interruptor «Riego» de la ficha o la lluvia, y con
          // lluvia se apaga y vuelve SUAVE (rampa de ~1.5 s en riegoCapa3d.js). Nada de dormirlo por reposo ni por el equipo.
          alLatir: (lluviaEn) => { const capa = riegoCapa.current, k = capa?.centro?.(); if (k) capa.fijarLluvia(lluviaEn(k.lng, k.lat)) },
          alCambiarFondo: (propio) => { map.__cieloPropio = propio; map.__revisarRelieve?.() },
        })
        if (import.meta.env.DEV) map.__cielo = c // solo en desarrollo: para medirlo desde el arnés
        let capa = null
        const medir = () => { if (capa) { const p = map.getCenter(); c.fijarPrecipitacion(valorEn(capa, p.lng, p.lat)) } }
        capaClima('precipitacion', mesRef.current).then((k) => { capa = k; if (k?.grid) c.fijarGrilla(k.grid); medir() }).catch(() => { /* sin dato: lluvia media */ })
        map.on('moveend', medir)
        c.__medir = (k) => { capa = k; if (k?.grid) c.fijarGrilla(k.grid); medir() }
        return c
      }, () => { cielo.current = null; return null })
      cielo.current.then((c) => { c?.fijarNubes(true); c?.fijarActivo(quiere) })
    })
  // mapaListo: el mapa nace asíncrono; sin él aquí, al montarse no había mapa y el cielo (nubes y
  // lluvia) no se montaba nunca, salvo que se tocara «Qué ver» (reportado: «no veo efecto de lluvia»).
  }, [grupos.join(','), industrial, mapaListo]) // eslint-disable-line react-hooks/exhaustive-deps
  // Otro mes: la lluvia del cielo toma la precipitación de ESE mes (cieloCapa.fijarGrilla).
  const mesRef = useRef(mes); mesRef.current = mes
  useEffect(() => { cielo.current?.then((c) => c && capaClima('precipitacion', mes).then((k) => c.__medir?.(k)).catch(() => {})) }, [mes]) // eslint-disable-line react-hooks/exhaustive-deps
  // Con el mapa en reserva (motor.js) el cielo solo se PAUSA: sus bucles se detienen y sus lienzos se quedan; el efecto
  // de arriba lo vuelve a encender al volver. Si el mapa ya murió, se destruye Y se olvida (con <Activity> el ref
  // sobrevive y el `??=` reusaba el cielo destruido: sin nubes ni lluvia).
  useEffect(() => () => {
    if (mapa.current?.__pausado) { cielo.current?.then((c) => c?.fijarActivo(false)); return }
    const c = cielo.current; cielo.current = null; c?.then((x) => x?.destruir())
  }, [])

  // ── Preferencias del mapa (Preferencias → Mapa): opacidad del dato y giro ──
  const [prefs, fijarPref] = usePreferencias()
  // El interruptor «Riego» de la ficha de una pieza (TarjetaMapa): el agua de todas las parcelas, con rampa.
  useEffect(() => { riegoCapa.current?.fijarEncendido(prefs.mapaRiego !== false) }, [prefs.mapaRiego])
  // Otra densidad de árboles (Preferencias → Mapa): se vuelve a muestrear con el cupo nuevo, y se siembra
  // todo de nuevo (las diferencias del worker no saben del raleo: dejarían los árboles de antes).
  const primeraDensidad = useRef(true)
  useEffect(() => { if (primeraDensidad.current) { primeraDensidad.current = false; return } sembrador.current?.vaciar(); remuestrearArboles() }, [prefs.mapaArboles]) // eslint-disable-line react-hooks/exhaustive-deps
  // Panel de rendimiento (Preferencias → Mapa, o `?rendimiento` en la dirección, que lo deja encendido:
  // la app cambia la dirección al navegar y el `?` se perdía). Se carga solo si se pide.
  useEffect(() => { if (new URLSearchParams(location.search).has('rendimiento')) fijarPref('mapaRendimiento', true) }, [fijarPref])
  // Telemetría de rendimiento (Preferencias → Privacidad): el mapa se conecta una vez; ella decide si mide (preferencia y pestaña visible).
  useEffect(() => {
    let quitar = null, vivo = true
    cuandoListo((map) => import('./telemetriaMapa').then(({ conectarTelemetriaMapa }) => { if (vivo && mapa.current === map) quitar = conectarTelemetriaMapa(map, () => ({ base: props.current.base, grupos: props.current.grupos })) }))
    return () => { vivo = false; quitar?.() }
  }, [])
  useEffect(() => {
    if (!prefs.mapaRendimiento) return
    let quitar = null, vivo = true
    cuandoListo((map) => import('./panelRendimiento').then(({ montarPanelRendimiento }) => { if (vivo && mapa.current === map) quitar = montarPanelRendimiento(map) }))
    return () => { vivo = false; quitar?.() }
  }, [prefs.mapaRendimiento])
  useEffect(() => {
    cuandoListo((map) => {
      if (map.getLayer('clima')) map.setPaintProperty('clima', 'raster-opacity', (prefs.mapaOpacidadDatos ?? 78) / 100)
      const girar = prefs.mapaRotar !== false
      for (const h of [map.dragRotate, map.touchZoomRotate]) { if (!h) continue; if (h === map.touchZoomRotate) { girar ? h.enableRotation() : h.disableRotation() } else { girar ? h.enable() : h.disable() } }
      if (!girar && map.getBearing() !== 0) map.easeTo({ bearing: 0, duration: 400 })
    })
  }, [prefs.mapaOpacidadDatos, prefs.mapaRotar]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Nombres de municipio ─────────────────────────────────────────────────
  useEffect(() => {
    cuandoListo((map) => traerMunicipios().then((d) => { if (d && mapa.current === map) map.getSource('municipios-nombres')?.setData(d) }))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Puentes en 3D (la capa del mapa viejo, Three.js en su propio trozo) ──
  // Solo en «Calles»: en la foto ya se ven. Se carga la primera vez que se entra ahí.
  const puentes = useRef(null) // promesa de la capa
  const ponerPuentes = () => {
    if (props.current.base !== 'ciudad' && !puentes.current) return
    cuandoListo((map) => {
      puentes.current ??= import('./puentesCapa3d').then(({ CapaPuentes3D }) => {
        if (mapa.current !== map || !map.style) return null
        const capa = new CapaPuentes3D(coloresPuentes(props.current.industrial))
        map.addLayer(capa, primerRotulo(map) ?? 'c-calles-nombre') // debajo de los rótulos (y del barrido de movimiento)
        // En picado se acuesta hacia el suelo, como los edificios.
        const alPitch = () => capa.ajustarVolumen(map.getPitch())
        map.on('pitch', alPitch)
        capa.ajustarVolumen(map.getPitch())
        capa.__alPitch = alPitch
        return capa
      }, () => { puentes.current = null; return null })
      puentes.current.then((capa) => capa?.setVisible(props.current.base === 'ciudad'))
    })
  }

  // ── Soltar lo pesado al dejar la base que lo usa ──────────────────────────
  // Cambiar de base solo cambia visibilidad: los árboles (capa three, geometrías, workers, cachés) y los puentes seguían
  // en la RAM al volver a Satélite (medido en Edge: 50-100 MB → 300 MB en Calles, y se quedaba). Pasados unos segundos
  // sin usarlos se SUELTAN de verdad (removeLayer → onRemove libera geometrías y texturas; los workers y cachés de datos)
  // y se vuelven a crear al volver. Dentro del mismo contexto WebGL: no se crea ni se destruye ningún lienzo.
  const soltarPesado = useRef(0)
  const soltarLoPesado = async () => {
    const map = mapa.current
    if (!map?.style || typeof location !== 'undefined' && location.search.includes('sinSoltar')) return
    if (!quiereArboles() && arboles.current) {
      generacionArboles.current++; clearTimeout(otraVuelta.current)
      sembrador.current?.vaciar(); sembrador.current = null
      const p = arboles.current; arboles.current = null
      const a = await p
      if (a) {
        map.off('pitch', a.alPitch); map.off('move', a.alMover)
        if (map.getLayer(a.capa.id)) map.removeLayer(a.capa.id)
        a.datos.soltarDatosArboles?.()
        import('./viejo/utils/arbolesWorkerPool').then((m) => m.soltarPool())
      }
    }
    if (props.current.base !== 'ciudad' && puentes.current) {
      const p = puentes.current; puentes.current = null
      const capa = await p
      if (capa) { map.off('pitch', capa.__alPitch); if (map.getLayer(capa.id)) map.removeLayer(capa.id) }
    }
  }

  // ── La tarjeta sigue a su punto ───────────────────────────────────────────
  useEffect(() => {
    const p = popup.current, map = mapa.current
    if (!p || !map) return
    if (tarjeta) props.current.onTarjeta?.(tarjeta) // otra pieza flotante que se enciman cede (la más antigua)
    setTimeout(() => banderas.current?.recolocar(), 30) // las banderitas se apartan de la tarjeta
    // En pantalla táctil la tarjeta va ABAJO (HojaTarjeta) y el punto tocado lleva un anillo que late.
    marcaToque.current?.remove(); marcaToque.current = null
    if (tarjeta && enHoja) {
      const el = document.createElement('div'); el.className = 'toque-mapa'; el.setAttribute('aria-hidden', 'true')
      marcaToque.current = new maplibregl.Marker({ element: el }).setLngLat(tarjeta.lngLat).addTo(map)
    }
    if (!tarjeta || enHoja) { p.remove(); return }
    p.setLngLat(tarjeta.lngLat)
    if (!p.isOpen()) p.addTo(map)
    acomodar.current()
    // La que solo se asoma (cursor encima) no atrapa el ratón: si no, parpadeaba al pasar por debajo.
    p.getElement()?.classList.toggle('popup-asomada', !tarjeta.fija)
  }, [tarjeta])

  // ── Base y «Qué ver» ─────────────────────────────────────────────────────
  const gruposClave = grupos.join(',')
  useEffect(() => {
    cuandoListo((map) => {
      ponerVista(map, base, grupos); volumen.current?.(); permitirRelieve(map, base, riegoIds.current.length === 0, grupos)
      // ponerVista repone colores y brillos: el tema industrial se vuelve a poner encima.
      if (props.current.industrial) industrialMod.current?.then((t) => { t.quitarTemaIndustrial(map); t.aplicarTemaIndustrial(map) })
    })
    riegoDe.current = undefined; revisarRiego3d() // los grupos encienden y apagan el riego en 3D
    riegoCapa.current?.setVisibles(visiblesRiego())
    ponerPuentes()
    clearTimeout(soltarPesado.current)
    soltarPesado.current = setTimeout(soltarLoPesado, 8000)

  }, [base, gruposClave]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Parcelas y su riego (y encuadrarlas la primera vez) ──────────────────
  const encuadradas = useRef(false)
  useEffect(() => {
    if (!parcelas) return undefined
    let vivo = true
    cuandoListo((map) => {
      const g = geoParcelas(parcelas)
      map.getSource('parcelas')?.setData(g.parcelas)
      map.getSource('pozos')?.setData(g.pozos)
      ocluibles.current.pozos = g.pozos.features ?? []
      olvidarTapados(map, 'pozos')
      revisarTapados.current?.(true)
      map.getSource('parcelas-punto')?.setData(g.puntos)
      centros.current = new Map(g.puntos.features.map((f) => [f.id, f.geometry.coordinates]))
      riegoDe.current = undefined; revisarRiego3d() // otras parcelas: se vuelve a elegir la que va en 3D
      const b = cajaDe(parcelas)
      if (b && !encuadradas.current) { encuadradas.current = true; map.fitBounds(b, { padding: 72, maxZoom: 16.5, duration: 0 }) }
      // El riego se arma cuando el hilo principal está libre: el mapa ya se ve antes.
      const armar = () => traerCultivos().then((colores) => {
        if (!vivo) return
        const r = geoRiego(parcelas, (id) => colores.get(id) ?? null, (id) => colores.nombres?.get(id) ?? null)
        for (const k of FUENTES_RIEGO) map.getSource(`riego-${k}`)?.setData(r[k])
        cintasDibujadas.current = r.cintas.features // para tocar una cinta en 3D (ver cintaCerca)
        ocluibles.current['riego-cultivos'] = r.cultivos?.features ?? []
        olvidarTapados(map, 'riego-cultivos')
        revisarTapados.current?.(true)
      })
      ;(window.requestIdleCallback ?? ((f) => setTimeout(f, 60)))(armar)
    })
    return () => { vivo = false }
  }, [parcelas]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Selección (estado de la entidad: no repinta la fuente) ───────────────
  const previa = useRef(null)
  useEffect(() => {
    cuandoListo((map) => {
      for (const source of ['parcelas', 'parcelas-punto']) {
        if (previa.current != null) map.setFeatureState({ source, id: previa.current }, { sel: false })
        if (selId != null) map.setFeatureState({ source, id: selId }, { sel: true })
      }
      previa.current = selId
    })
  }, [selId]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Datos (clima y suelo): varios a la vez, sobre cualquier base ──────────
  // Cada uno se pinta UNA vez en el hilo del clima (y queda en memoria). En el mapa va solo el
  // PRIMERO que se eligió (dos rásteres encimados no se leen); las tarjetas dicen el valor de todos.
  const datosClave = datos.join(',')
  useEffect(() => {
    let vivo = true
    const dims = datos.map((id) => DIMENSIONES.find((d) => d.id === id)).filter(Boolean)
    if (!dims.length) {
      clima.current = []; setDimsClima([]); banderas.current?.limpiar()
      cuandoListo((map) => { if (map.getLayer('clima')) map.removeLayer('clima'); if (map.getSource('clima')) map.removeSource('clima') })
      return undefined
    }
    props.current.onClima?.({ estado: 'cargando', dim: dims[0] })
    Promise.all(dims.map((d) => capaClima(d.id, mes))).then((capas) => {
      if (!vivo) return
      cuandoListo((map) => {
        const capa = capas[0]
        if (!capa.lienzo) { // el bitmap se entrega una vez al lienzo y se queda ahí
          const c = document.createElement('canvas'); c.width = capa.bitmap.width; c.height = capa.bitmap.height
          c.getContext('bitmaprenderer').transferFromImageBitmap(capa.bitmap); capa.lienzo = c
        }
        if (map.getSource('clima')?.canvas !== capa.lienzo) {
          if (map.getLayer('clima')) map.removeLayer('clima')
          if (map.getSource('clima')) map.removeSource('clima')
          map.addSource('clima', { type: 'canvas', canvas: capa.lienzo, coordinates: capa.coordenadas, animate: false })
          // Debajo de calles y rótulos: se lee el dato y, encima, dónde está cada cosa.
          map.addLayer({ id: 'clima', type: 'raster', source: 'clima', paint: { 'raster-opacity': (obtenerPreferencias().mapaOpacidadDatos ?? 78) / 100, 'raster-resampling': 'linear', 'raster-fade-duration': 0 } }, 'c-calles-filo')
        }
        clima.current = dims.map((dim, k) => ({ dim, capa: capas[k] }))
        setDimsClima(dims.map((dim, k) => ({ ...dim, min: capas[k].min, max: capas[k].max })))
        // Las banderitas se quedan en su punto y toman los valores nuevos.
        banderas.current?.recalcular(valoresEn)
        props.current.onClima?.({ estado: 'listo', dim: dims[0], min: capa.min, max: capa.max, todos: dims.map((dim, k) => ({ dim, min: capas[k].min, max: capas[k].max })) })
      })
    }, (err) => vivo && props.current.onClima?.({ estado: 'error', dim: dims[0], error: err.message }))
    return () => { vivo = false }
  }, [datosClave, mes]) // eslint-disable-line react-hooks/exhaustive-deps
  // ── Los valores al pasar el cursor (en táctil, al tocar: ver el clic) ──
  useEffect(() => {
    const map = mapa.current
    if (!datos.length || !map || GAMA.tactil) return undefined
    let cuadro = 0, ultimo = null
    const mover = (e) => {
      ultimo = e
      if (cuadro) return
      cuadro = requestAnimationFrame(() => {
        cuadro = 0
        banderas.current?.flotar(ultimo.lngLat, clima.current.length ? valoresEn(ultimo.lngLat) : null)
      })
    }
    const salir = () => banderas.current?.soltar()
    map.on('mousemove', mover)
    map.getCanvas().addEventListener('mouseleave', salir)
    return () => { cancelAnimationFrame(cuadro); map.off('mousemove', mover); map.getCanvas().removeEventListener('mouseleave', salir) }
  }, [datos.length > 0]) // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(ref, () => ({
    // El MapLibre de verdad, para quien dibuja encima (el asistente de la parcela nueva).
    mapa: () => mapa.current,
    // Aplasta los árboles dentro de un contorno [[lng, lat], …] (el mismo shader que despeja la
    // parcela en 3D); null lo devuelve a lo de siempre.
    // `claro`: {centro, radioM} del equipo (el pozo y sus paneles), además del anillo de la parcela.
    aplastarEn: (anillo, claro = null) => { aplastadoFijo.current = anillo?.length >= 3 || claro ? { anillo: anillo?.length >= 3 ? anillo : null, claro } : null; aplastarParcela3d() },
    acercar: () => mapa.current?.zoomIn(),
    alejar: () => mapa.current?.zoomOut(),
    // Dejar presionado + o −: acerca o aleja sin parar, cada vez un poco más rápido, y frena suave.
    zoomSeguido: (dir) => {
      const m = mapa.current
      if (!m) return () => {}
      m.stop()
      let vivo = true, previo = performance.now()
      const t0 = previo
      const paso = (t) => {
        if (!vivo || !m.style) return
        const vel = Math.min(2.4, 0.8 + ((t - t0) / 1000) * 1.1) // niveles por segundo
        m.setZoom(m.getZoom() + dir * vel * Math.min(0.05, (t - previo) / 1000))
        previo = t
        requestAnimationFrame(paso)
      }
      requestAnimationFrame(paso)
      return () => { vivo = false; if (m.style) m.easeTo({ zoom: m.getZoom() + dir * 0.18, duration: 320, easing: (x) => 1 - (1 - x) ** 3 }) }
    },
    girar: (grados) => mapa.current?.setBearing(grados),
    cerrarTarjeta: () => setTarjeta(null),
    tarjeta: () => props.current.tarjeta, // la abierta ahora (para devolverla si el mapa renace)
    recolocarTarjetas: () => banderas.current?.recolocar(),
    // Rumbo e inclinación a la vez (la brújula 3D); la inclinación, dentro de lo que el mapa deja.
    orientar: (rumbo, inclinacion) => { const m = mapa.current; if (m) m.jumpTo({ bearing: rumbo, pitch: Math.max(0, Math.min(m.getMaxPitch(), inclinacion)) }) },
    alNorte: () => mapa.current?.easeTo({ bearing: 0, pitch: 0, duration: 700 }),
    inclinar: () => { const m = mapa.current; if (m) m.easeTo({ pitch: m.getPitch() > 6 ? 0 : 58, duration: 700 }) },
    ubicar: () => new Promise((si, no) => {
      if (!navigator.geolocation) { no(new Error('Este navegador no da la ubicación.')); return }
      navigator.geolocation.getCurrentPosition(
        (p) => { mapa.current?.flyTo({ center: [p.coords.longitude, p.coords.latitude], zoom: 16, duration: 900 }); si() },
        (e) => no(new Error(e.code === 1 ? 'No diste permiso de ubicación.' : 'No se pudo saber dónde estás.')),
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 })
    }),
    volarA: ({ lng, lat, zoom, nombre, sub }) => {
      mapa.current?.flyTo({ center: [lng, lat], zoom, duration: 1100, padding: relleno.current })
      setTarjeta({ tipo: 'pieza', datos: { tipo: 'lugar', etiqueta: nombre, detalle: sub ?? '' }, lngLat: { lng, lat }, fija: true })
    },
    irA: (parcela) => {
      const m = mapa.current, b = cajaDe([parcela])
      if (!m || !b) return
      // Con tope: si lo tapado no deja al menos 160 px libres, se recorta (si no, MapLibre no encuentra
      // zoom que quepa y se aleja hasta casi todo el país).
      const { clientWidth: W, clientHeight: H } = m.getContainer(), r = relleno.current
      const abajo = Math.min(r.bottom + 48, H - 64 - 160), izq = Math.min(r.left + 64, W - 64 - 160)
      m.fitBounds(b, { padding: { top: 64, right: 64, bottom: Math.max(48, abajo), left: Math.max(64, izq) }, maxZoom: 18.5, duration: 700 })
    },
    // Lo que tapa el panel (px por lado), para los vuelos siguientes. Solo se guarda: aplicarlo aparte
    // (setPadding/easeTo) pasa por jumpTo y cancela el vuelo que esté en curso.
    tapado: (lados) => { relleno.current = { top: 0, right: 0, bottom: 0, left: 0, ...lados } },
  }), [])

  return (
    <div className={className}>
      {/* En línea: MapLibre le pone .maplibregl-map { position: relative } y le ganaba a `absolute` (quedaba de 0 px). */}
      <div ref={caja} style={{ position: 'absolute', inset: 0 }} />
      {/* La bruma del horizonte (y de noche, estrellas en el cielo): solo con el mapa inclinado. */}
      <div ref={bruma} aria-hidden="true" className="bruma-mapa pointer-events-none absolute inset-0 z-[1] opacity-0"><div className="estrellas-mapa" /></div>
      {(() => {
        const contenido = tarjeta?.tipo === 'parcela'
          ? renderParcela?.(parcelas?.find((x) => x.id === tarjeta.id), { fija: tarjeta.fija, cerrar: () => setTarjeta(null) }) ?? null
          : <TarjetaMapa t={tarjeta} ancho={enHoja ? 'w-full' : undefined} extendida={enHoja} parcela={parcelas?.find((x) => x.id === tarjeta?.datos?.parcela) ?? null} onCerrar={() => setTarjeta(null)} />
        if (!enHoja) return createPortal(contenido, nodo)
        if (tarjeta) ultimaHoja.current = contenido // se queda mientras la hoja baja al cerrarse
        return (
          <HojaMapa abierta={Boolean(tarjeta)} clave={`${tarjeta?.tipo}:${tarjeta?.id ?? ''}:${tarjeta?.lngLat?.lng}`} onCerrar={() => setTarjeta(null)}>
            {tarjeta ? contenido : ultimaHoja.current}
          </HojaMapa>
        )
      })()}
      {globo && (() => {
        const W = caja.current?.clientWidth ?? 600
        const abajo = globo.y < 70
        return (
          <div role="status" className="pointer-events-none absolute z-(--z-en-mapa) w-max max-w-64 animate-in fade-in zoom-in-95 rounded-2xl border bg-popover px-3 py-2 text-popover-foreground text-xs shadow-lg/10"
            style={{ left: Math.min(Math.max(globo.x, 136), Math.max(136, W - 136)), top: abajo ? globo.y + 16 : globo.y - 12, transform: abajo ? 'translateX(-50%)' : 'translate(-50%, -100%)' }}>
            <b className="block font-semibold text-sm">Esto es: {globo.titulo}</b>
            {globo.datos.map(([k, v]) => <span key={k} className="block text-muted-foreground">{k}: {v}</span>)}
          </div>
        )
      })()}
      <Banderitas ref={banderas} mapa={mapa} listo={mapaListo} dims={dimsClima} tapado={relleno} popup={popup} />
      {perdido && <p role="status" className="absolute inset-x-0 top-1/2 mx-auto w-max rounded-full border bg-card px-3 py-1.5 text-sm shadow">El mapa se pausó para ahorrar memoria; vuelve en un momento.</p>}
    </div>
  )
})
