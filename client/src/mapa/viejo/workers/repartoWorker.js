// SIMDES (client): el REPARTO de los árboles de la vista (lo que hacía `emitir` en
// utils/arbolesDatos.js), fuera del hilo principal. Recibe arreglos PLANOS —posición Mercator,
// diámetro, sorteo y clave de cada candidato— y la cámara; proyecta cada árbol (cuántos píxeles
// mide), aclara si no caben (mismo algoritmo y misma histéresis que antes, utils/aclareo.js) y le
// pone su banda. Devuelve qué índices quedan y en qué banda; el hilo principal solo los recoge.
//
// Medido en Firefox: el reparto costaba ~27 ms por remuestreo en el hilo principal (proyección,
// aclareo y el conjunto de «lo que ya se dibujaba»). Con el dibujo de los árboles nunca arriba de 8
// ms, era de lo que más trababa al arrastrar el mapa.
//
// Estado propio (como antes en el módulo): el factor de aclareo anterior y las claves de lo que
// quedó la vez anterior, para que lo ya dibujado tenga preferencia y no parpadee.
import { REFUERZO_DIBUJADO, alcanceDe, conservadosCon, factorAclareo } from '../utils/aclareo.js'
import { fundirCosturasPlano } from '../utils/costurasArboles.js'

let aclareoAntes = Infinity
let dibujadoAntes = new Set()
// Los arreglos planos de cada lista, guardados aquí (el hilo principal solo manda ids; ver
// `enHilo` en utils/arbolesDatos.js). Se sueltan cuando el hilo principal lo dice.
const listas = new Map()

/** Concatena las listas pedidas en arreglos nuevos (se compactan en su lugar más abajo). */
function armar(data) {
  for (const l of data.nuevas) listas.set(l.lid, l)
  for (const lid of data.soltar) listas.delete(lid)
  const n = data.n, ids = data.ids
  // lng/lat, `cid` (la clave de la capa) y `lid` (de qué lista viene) siempre: los piden la orilla y
  // la diferencia contra la emisión anterior (ver `diferencia`).
  const a = { n, mx: new Float64Array(n), my: new Float64Array(n), diam: new Float32Array(n), sorteo: new Float32Array(n), clave: new Float64Array(n),
    lng: new Float64Array(n), lat: new Float64Array(n), cid: new Float64Array(n), lid: new Uint32Array(n) }
  const ext = data.fundir
  if (ext) Object.assign(a, { radio: new Float32Array(n), rango: new Float32Array(n), baja: new Uint8Array(n), fundidos: new Uint16Array(n), lista: new Uint32Array(n), bordes: data.bordes })
  let k = 0
  for (let li = 0; li < ids.length; li++) {
    const q = listas.get(ids[li])
    a.mx.set(q.mx, k); a.my.set(q.my, k); a.diam.set(q.diam, k); a.sorteo.set(q.sorteo, k); a.clave.set(q.clave, k)
    a.lng.set(q.lng, k); a.lat.set(q.lat, k); a.cid.set(q.cid, k); a.lid.fill(ids[li], k, k + q.n)
    if (ext) {
      a.radio.set(q.radio, k); a.rango.set(q.rango, k); a.baja.set(q.baja, k); a.fundidos.set(q.fundidos, k)
      a.lista.fill(li, k, k + q.n)
    }
    k += q.n
  }
  return a
}

function agrupar(z, mx, my, m) {
  const n = 2 ** z, clave = new Float64Array(m)
  for (let j = 0; j < m; j++) clave[j] = Math.floor(mx[j] * n) * n + Math.floor(my[j] * n)
  const orden = new Uint32Array(m)
  for (let j = 0; j < m; j++) orden[j] = j
  orden.sort((a, b) => clave[a] - clave[b])
  const claves = [], inicio = []
  for (let i = 0; i < m; i++) { const k = clave[orden[i]]; if (!i || k !== claves[claves.length - 1]) { claves.push(k); inicio.push(i) } }
  inicio.push(m)
  return { z, claves: Float64Array.from(claves), inicio: Uint32Array.from(inicio), orden }
}

// La ORILLA de la mancha (antes `conBordeSuave` en MapaVivo.jsx, en el hilo principal y sobre todo
// lo emitido): en el último tercio los árboles se encogen y ralean con un sorteo fijo por árbol.
// Código por salida: 0 = raleado (no se siembra), 1..17 = escalón de encogido e = (código-1)/16
// (17: tamaño completo, el mismo objeto). Misma cuenta que antes, con el centro del mapa.
const ORILLA_COMPLETA = 17
function orillaDe(m, idx, lng, lat, centro) {
  const out = new Uint8Array(m)
  if (!centro || !m) return out.fill(ORILLA_COMPLETA)
  const kx = Math.cos((centro.lat * Math.PI) / 180), d = new Float64Array(m)
  let max = 0
  for (let j = 0; j < m; j++) { const i = idx[j]; d[j] = Math.hypot((lng[i] - centro.lng) * kx, lat[i] - centro.lat); if (d[j] > max) max = d[j] }
  for (let j = 0; j < m; j++) {
    const t = max > 0 ? d[j] / max : 0
    if (t < 0.66) { out[j] = ORILLA_COMPLETA; continue }
    const f = 1 - (t - 0.66) / 0.34
    const i = idx[j], azar = (Math.sin(lng[i] * 12.9898e3 + lat[i] * 78.233e3) * 43758.5453) % 1
    out[j] = Math.abs(azar) > f ? 0 : Math.round(f * 16) + 1
  }
  return out
}

// Lo SEMBRADO de la emisión anterior (salidas con orilla > 0), para mandar solo la diferencia: qué
// salidas entran o cambian (nivel, orilla, copa fundida u objeto de otra lista) y qué claves salen.
// El hilo principal la aplica solo si lo que tiene sembrado es justo esa emisión (`desde`); si no,
// usa la salida completa como antes.
let previa = null
function diferencia(id, m, idx, banda, orilla, cid, lid, fr, fn) {
  const ahora = { id, m, porCid: new Map(), cid: new Float64Array(m), banda, orilla, lid: new Uint32Array(m), fr: new Float32Array(m), fn: new Uint16Array(m) }
  for (let j = 0; j < m; j++) {
    const i = idx[j], c = cid[i]
    ahora.cid[j] = c; ahora.lid[j] = lid[i]
    if (fr) { ahora.fr[j] = fr[i]; ahora.fn[j] = fn[i] }
    if (!orilla[j]) continue
    if (ahora.porCid.has(c)) { orilla[j] = 0; continue } // el mismo lugar dos veces: una sola
    ahora.porCid.set(c, j)
  }
  const p = previa
  previa = ahora
  if (!p) return { desde: null, toca: new Uint32Array(0), salen: new Float64Array(0) }
  const toca = [], visto = new Uint8Array(p.m)
  for (const [c, j] of ahora.porCid) {
    const k = p.porCid.get(c)
    if (k === undefined) { toca.push(j); continue }
    visto[k] = 1
    if (p.banda[k] !== banda[j] || p.orilla[k] !== orilla[j] || p.lid[k] !== ahora.lid[j] || p.fr[k] !== ahora.fr[j] || p.fn[k] !== ahora.fn[j]) toca.push(j)
  }
  const salen = []
  for (const [c, k] of p.porCid) if (!visto[k]) salen.push(c)
  return { desde: p.id, toca: Uint32Array.from(toca), salen: Float64Array.from(salen) }
}

self.onmessage = ({ data: msg }) => {
  const data = msg.ids ? { ...msg, ...armar(msg) } : msg
  const { id, mx, my, diam, sorteo, clave, cam, lado, tope, umbrales, vp, ws } = data
  let n = data.n
  if (data.reiniciar) { aclareoAntes = Infinity; dibujadoAntes = new Set(); previa = null }
  const [uDet, uCerca, uMedio, uLejos] = umbrales
  // Recorte por ÁRBOL (como un motor de juego): aunque su tesela llegó completa, lo que cae fuera de
  // la vista —con un margen de un cuarto de pantalla a cada lado, para que al arrastrar no se vean
  // huecos antes del siguiente remuestreo— ni se aclara ni se dibuja, y no gasta presupuesto: lo
  // que sí se ve sale más denso. `vp`: la matriz modelo-vista-proyección de MapLibre (mundo en px).
  // Fase 2: la fusión de las COSTURAS entre chunks también aquí (antes, en el hilo principal: lo más
  // caro al recorrer). Lo que se funde sale antes del recorte; el ganador crece su copa.
  let orig = null, fIdx = new Uint32Array(0), fRadio = new Float32Array(0), fN = new Uint16Array(0), f = null
  if (data.fundir) {
    f = fundirCosturasPlano(data)
    const ganadores = []
    let m2 = 0
    orig = new Uint32Array(n)
    for (let k = 0; k < n; k++) {
      if (f.quitar[k]) continue
      if (f.radio[k]) { diam[k] = f.radio[k] * 2; ganadores.push(k) }
      mx[m2] = mx[k]; my[m2] = my[k]; diam[m2] = diam[k]; sorteo[m2] = sorteo[k]; clave[m2] = clave[k]; orig[m2++] = k
    }
    n = m2
    fIdx = Uint32Array.from(ganadores); fRadio = Float32Array.from(ganadores, (k) => f.radio[k]); fN = Uint16Array.from(ganadores, (k) => f.fundidos[k])
  }
  if (vp) {
    const antes = orig
    const LIM = 1.5 // en coordenadas de recorte: 1 = orilla de la pantalla
    orig = new Uint32Array(n)
    let m2 = 0
    for (let k = 0; k < n; k++) {
      const x = mx[k] * ws, y = my[k] * ws
      const w = vp[3] * x + vp[7] * y + vp[15]
      if (w <= 0) continue // detrás de la cámara
      const cx = (vp[0] * x + vp[4] * y + vp[12]) / w, cy = (vp[1] * x + vp[5] * y + vp[13]) / w
      if (cx < -LIM || cx > LIM || cy < -LIM || cy > LIM) continue
      // Compacta en el mismo arreglo: lo que queda va al principio.
      mx[m2] = mx[k]; my[m2] = my[k]; diam[m2] = diam[k]; sorteo[m2] = sorteo[k]; clave[m2] = clave[k]; orig[m2++] = antes ? antes[k] : k
    }
    n = m2
  }
  // Cuántos píxeles mide cada árbol desde la cámara.
  const px = new Float32Array(n)
  for (let k = 0; k < n; k++) {
    const dx = mx[k] - cam.x, dy = my[k] - cam.y
    px[k] = Math.min(lado, (cam.f * diam[k] * cam.uPorM) / Math.sqrt(dx * dx + dy * dy + cam.z * cam.z))
  }
  // Aclareo ESTABLE si no caben (ver utils/aclareo.js): pesa más lo que se ve grande y lo que ya
  // estaba dibujado; el factor de antes se conserva si con él sale entre el 93 % y el 100 %.
  let c = Infinity, pesos = null
  if (n > tope) {
    pesos = new Float32Array(n)
    for (let k = 0; k < n; k++) pesos[k] = Math.max(0.02, Math.min(1, px[k] / uMedio)) * (dibujadoAntes.has(clave[k]) ? REFUERZO_DIBUJADO : 1)
    const conAntes = Number.isFinite(aclareoAntes) ? conservadosCon(aclareoAntes, pesos, sorteo) : 0
    c = conAntes >= tope * 0.93 && conAntes <= tope ? aclareoAntes : factorAclareo(pesos, tope, sorteo)
  }
  aclareoAntes = c
  const idx = new Uint32Array(Math.min(n, tope)), banda = new Uint8Array(idx.length)
  let m = 0, pxMin = Infinity, pxMax = 0
  const quedan = new Set()
  const mxo = new Float64Array(idx.length), myo = new Float64Array(idx.length)
  const dist = new Float32Array(idx.length) // metros al ojo de lo que queda: el alcance del bosque para la bruma
  for (let k = 0; k < n; k++) {
    if (c !== Infinity) {
      if (sorteo[k] >= Math.min(1, c * pesos[k])) continue
      if (m >= tope) break
    }
    const p = px[k]
    banda[m] = p >= uDet ? 0 : p >= uCerca ? 1 : p >= uMedio ? 2 : p >= uLejos ? 3 : 4
    if (p < pxMin) pxMin = p
    if (p > pxMax) pxMax = p
    const ddx = mx[k] - cam.x, ddy = my[k] - cam.y
    dist[m] = Math.sqrt(ddx * ddx + ddy * ddy + cam.z * cam.z) / cam.uPorM
    mxo[m] = mx[k]; myo[m] = my[k]
    idx[m++] = orig ? orig[k] : k
    quedan.add(clave[k])
  }
  dibujadoAntes = quedan
  // Las salidas agrupadas por tesela de cada nivel pedido: claves únicas, dónde empieza cada una y el
  // orden de las salidas (arreglos planos; el hilo principal arma solo las teselas que consulte).
  const grupos = (data.niveles ?? []).map((z) => agrupar(z, mxo, myo, m))
  const orilla = orillaDe(m, idx, data.lng, data.lat, data.centro)
  const dif = data.cid ? diferencia(id, m, idx, banda, orilla, data.cid, data.lid, f?.radio, f?.fundidos) : { desde: null, toca: new Uint32Array(0), salen: new Float64Array(0) }
  const fuera = { id, m, idx, banda, orilla, ...dif, pxMin, pxMax, c, alcance: alcanceDe(dist, m), vistos: n, fIdx, fRadio, fN, grupos }
  // `banda` y `orilla` se COPIAN (no se transfieren): `previa` las guarda para la siguiente diferencia.
  self.postMessage(fuera, [idx.buffer, dif.toca.buffer, dif.salen.buffer, fIdx.buffer, fRadio.buffer, fN.buffer, ...grupos.flatMap((g) => [g.claves.buffer, g.inicio.buffer, g.orden.buffer])])
}
