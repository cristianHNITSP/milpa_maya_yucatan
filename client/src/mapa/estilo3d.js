/**
 * EL LENGUAJE VISUAL DE TODO LO 3D DEL MAPA, en un solo lugar (pedido: «todos los modelos 3D, para
 * tener cohesión de diseño», al estilo de devl.dev, de Hojita y del acceso).
 *
 * Árboles, cultivos, equipo, aspersores, tubería, puentes y el trazo toman de aquí la MISMA luz (un
 * sol desde el noroeste, como el sombreado del relieve, y un cielo/suelo suave en vez de una ambiente
 * plana), el mismo borde de luz que despega las formas del suelo, la misma curva de degradado de la
 * base a la punta (la base más profunda y fresca, la punta más clara y cálida: es la sombra de
 * contacto y la oclusión de cada pieza) y las mismas curvas de resorte. Nadie trae su propia luz.
 *
 * Todo va en uniformes COMPARTIDOS (`U`): three los toma por referencia, así que cambiar de tema
 * (natural o industrial, claro u oscuro) es tocar unos números, sin recompilar ni reconstruir nada.
 * Nada de esto agrega llamadas de dibujo ni texturas: son unas sumas en los sombreadores que ya hay.
 *
 * Los resortes: Natural rebota (amable, como Hojita); Industrial es seco (más amortiguado, casi sin
 * sobrepaso), el mismo lenguaje en clave mecánica.
 */
import * as THREE from 'three'
import { estiloVisual, onCambioEstiloVisual } from './viejo/utils/estiloVisual.js'
import { SOL_XYZ } from './estilo.js'
import { vestirBruma } from './bruma.js'

// ── La luz única ──────────────────────────────────────────────────────────
// Ejes locales de todas las capas: x al este, y arriba, z al sur. El sol, desde el noroeste y alto
// (el mismo lado que el sombreado del relieve de MapLibre).
export const SOL = new THREE.Vector3(...SOL_XYZ).normalize() // el mismo de edificios y muelles (estilo.js)
const LUZ = {
  cielo: '#eef3ff', suelo: '#8f7f5a', hemisferio: 0.92,
  sol: '#fff0d8', fuerzaSol: 1.2,
}
/** Las luces de una escena (cada capa tiene su escena, todas con estas mismas). */
export function lucesDeEscena() {
  const cielo = new THREE.HemisphereLight(LUZ.cielo, LUZ.suelo, LUZ.hemisferio)
  const sol = new THREE.DirectionalLight(LUZ.sol, LUZ.fuerzaSol)
  sol.position.copy(SOL)
  return [cielo, sol]
}
/** Para quien ilumina a mano (impostores de árboles): dirección, fuerzas y el «ambiente» medio. */
export const LUZ_SIMPLE = { dir: SOL, fuerza: LUZ.fuerzaSol, ambiente: LUZ.hemisferio * 0.62 }

// ── Resortes ──────────────────────────────────────────────────────────────
// ω (rad/s) y ζ: Natural con sobrepaso leve (~7 %), Industrial seco (~0.5 %). Los dos se asientan en
// ~0.45 s, el largo de la animación de vida de los árboles.
export const RESORTES = {
  natural: { omega: 13.5, zeta: 0.62 },
  industrial: { omega: 15, zeta: 0.86 },
}
export const DURACION_RESORTE_S = 0.45

/** Respuesta al escalón de un resorte amortiguado: 0 → 1 con sobrepaso. [valor, velocidad / ω]. */
export function resorte(t, { omega: w, zeta: z } = resorteActual()) {
  if (t <= 0) return [0, 0]
  if (t >= DURACION_RESORTE_S) return [1, 0]
  const wd = w * Math.sqrt(1 - z * z)
  const e = Math.exp(-z * w * t)
  let s = 1 - e * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t))
  const v = (e * Math.sin(wd * t)) / Math.sqrt(1 - z * z) // ds/dt / ω
  // El último tramo se funde con 1: la forma final es EXACTAMENTE la de siempre.
  const k = Math.min(1, Math.max(0, (t - DURACION_RESORTE_S * 0.8) / (DURACION_RESORTE_S * 0.2)))
  s += (1 - s) * k * k * (3 - 2 * k)
  return [s, v * (1 - k)]
}
/** Aplastar y estirar a partir del resorte: subiendo rápido se estira, al caer se aplasta. */
export function estirar(s, v, fuerza = 0.22) {
  const k = fuerza * v
  return [s * (1 - 0.5 * k), s * (1 + k)] // [xz, y]
}
/** El rebote al TOCAR una pieza: un aplastón que vuelve con el resorte. [xz, y]. */
export function aplaston(t, profundidad = 0.28) {
  const [s, v] = resorte(t)
  const d = (1 - s) * profundidad // profundidad → 0 (con sobrepaso negativo: se estira un poco)
  return [1 + d * 0.55 - v * 0.03, 1 - d + v * 0.05]
}
export const resorteActual = () => (estiloVisual() === 'endfield' ? RESORTES.industrial : RESORTES.natural)

// ── Uniformes compartidos ─────────────────────────────────────────────────
export const U = {
  uOjo: { value: new THREE.Vector3(0, 1e6, 0) }, // lo pone cada capa antes de dibujar (ver ojoDe)
  uRim: { value: new THREE.Vector4(1, 0.95, 0.85, 0.32) }, // color del borde de luz y su fuerza
  uRimExp: { value: 2.6 },
  uRimDuro: { value: 0 }, // industrial: borde nítido en vez de difuso
  uTonoBase: { value: new THREE.Color() }, // multiplicador del color en la base
  uTonoPunta: { value: new THREE.Color() }, // y en la punta
  uResorte: { value: new THREE.Vector2(RESORTES.natural.omega, RESORTES.natural.zeta) },
  uInercia: { value: new THREE.Vector2() }, // inclinación por el movimiento de la cámara (latidoAmbiente.js)
  uViento: { value: new THREE.Vector4(0, 0, -0.94, -0.33) }, // ciclo 0..1, amplitud, dirección xz
}

// Paletas por tema. Los tonos son MULTIPLICADORES del color propio de cada pieza (no lo reemplazan):
// la base más profunda y un poco fría, la punta más clara y cálida.
const PALETAS = {
  natural: {
    claro: { base: [0.72, 0.78, 0.8], punta: [1.1, 1.09, 0.99], rim: ['#fff3dc', 0.34], rimExp: 2.6, duro: 0 },
    oscuro: { base: [0.66, 0.74, 0.82], punta: [1.08, 1.06, 0.96], rim: ['#cfe3ff', 0.4], rimExp: 2.4, duro: 0 },
  },
  industrial: {
    claro: { base: [0.7, 0.71, 0.74], punta: [1.08, 1.08, 1.06], rim: ['#fff6cc', 0.42], rimExp: 4, duro: 1 },
    oscuro: { base: [0.62, 0.64, 0.68], punta: [1.06, 1.06, 1.04], rim: ['#ffe680', 0.5], rimExp: 4, duro: 1 },
  },
}
const esOscuro = () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
function aplicarPaleta() {
  const ind = estiloVisual() === 'endfield'
  const p = PALETAS[ind ? 'industrial' : 'natural'][esOscuro() ? 'oscuro' : 'claro']
  U.uTonoBase.value.setRGB(...p.base)
  U.uTonoPunta.value.setRGB(...p.punta)
  const c = new THREE.Color(p.rim[0])
  U.uRim.value.set(c.r, c.g, c.b, p.rim[1])
  U.uRimExp.value = p.rimExp
  U.uRimDuro.value = p.duro
  const r = ind ? RESORTES.industrial : RESORTES.natural
  U.uResorte.value.set(r.omega, r.zeta)
}
aplicarPaleta()
onCambioEstiloVisual(aplicarPaleta)
if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
  new MutationObserver(aplicarPaleta).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
}

/** El ojo de la cámara en el marco local de una capa: la columna 2 de la inversa de su matriz. */
const _inv = new THREE.Matrix4()
export function ojoDe(camara, destino = U.uOjo.value) {
  const ie = _inv.copy(camara.projectionMatrix).invert().elements
  if (Math.abs(ie[11]) > 1e-12) destino.set(ie[8] / ie[11], ie[9] / ie[11], ie[10] / ie[11])
  return destino
}

// ── GLSL ──────────────────────────────────────────────────────────────────
// OJO: sin comillas invertidas en estos comentarios GLSL (viven dentro de plantillas de JS).
export const RESORTE_GLSL = /* glsl */ `
uniform vec2 uResorte;
// Respuesta al escalon de un resorte: 0 a 1 con sobrepaso; el ultimo tramo se funde con 1.
vec2 resorteV(float t) {
    if (t <= 0.0) return vec2(0.0);
    if (t >= ${DURACION_RESORTE_S.toFixed(3)}) return vec2(1.0, 0.0);
    float w = uResorte.x, z = uResorte.y, r = sqrt(1.0 - z * z), wd = w * r;
    float e = exp(-z * w * t);
    float s = 1.0 - e * (cos(wd * t) + (z / r) * sin(wd * t));
    float v = e * sin(wd * t) / r;
    float k = smoothstep(${(DURACION_RESORTE_S * 0.8).toFixed(3)}, ${DURACION_RESORTE_S.toFixed(3)}, t);
    return vec2(mix(s, 1.0, k), v * (1.0 - k));
}
// Escala con aplastar y estirar: subiendo rapido, alta y delgada; al caer del sobrepaso, chata.
vec3 escalaResorte(float t) {
    vec2 sv = resorteV(t);
    float k = 0.22 * sv.y;
    return vec3(sv.x * (1.0 - 0.5 * k), sv.x * (1.0 + k), sv.x * (1.0 - 0.5 * k));
}`

// El doblez: inercia de la camara + viento. Desplazamiento horizontal que crece con el CUADRADO de la
// altura (el pie no se mueve; la punta es la que se va), con fase por pieza (sin sincronia). Los
// argumentos de sin son chicos (ciclo envuelto en 0..1 y fase 0..1): en la Radeon del usuario un
// sin de numeros grandes daba NaN.
export const DOBLEZ_GLSL = /* glsl */ `
uniform vec2 uInercia;
uniform vec4 uViento;
vec2 doblez(float h, float alto, float fase, float flex, float conViento) {
    float f = clamp(h / max(alto, 0.05), 0.0, 1.25);
    f *= f;
    float a = 6.2831853 * (uViento.x + fase);
    float s = sin(a) * 0.72 + sin(2.0 * a + 1.3) * 0.28;
    return (uInercia + uViento.zw * (uViento.y * s * conViento)) * (alto * f * flex);
}`

// Borde de luz y degradado (fragmento). p = posicion en el marco local (la vista es la identidad en
// estas capas: -vViewPosition), n = normal en ese mismo marco.
export const LUZ_GLSL = /* glsl */ `
uniform vec3 uOjo;
uniform vec4 uRim;
uniform float uRimExp;
uniform float uRimDuro;
uniform vec3 uTonoBase;
uniform vec3 uTonoPunta;
vec3 degradado(float h) { return mix(uTonoBase, uTonoPunta, smoothstep(0.0, 1.0, h)); }
vec3 bordeDeLuz(vec3 n, vec3 p, vec3 propio) {
    vec3 v = normalize(uOjo - p);
    float f = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), uRimExp);
    f = mix(f, smoothstep(0.42, 0.5, f) * 0.75, uRimDuro);
    // Mas del lado alto (el cielo lo alumbra) y con algo del color propio: luz con vida, no blanca.
    float alto = 0.55 + 0.45 * clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
    return mix(uRim.rgb, propio * 1.6, 0.35) * (uRim.a * f * alto);
}`

const PROYECTAR_GLSL = (doblar) => /* glsl */ `
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
    mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition = modelViewMatrix * mvPosition;
${doblar}
gl_Position = projectionMatrix * mvPosition;`

/**
 * Viste un material de three con el lenguaje común. Encadena su `onBeforeCompile` si ya tenía uno.
 *
 * - `altura`: expresión GLSL (en el vértice) de la altura 0..1 de la pieza para el degradado, o null.
 * - `luz`: borde de luz (solo materiales iluminados: Lambert, Phong, Toon).
 * - `doblar`: { h, alto, fase, flex, viento = '1.0' } en GLSL (en el vértice, tras la matriz de instancia y la del
 *   modelo, con `mvPosition` en el marco local), o null.
 * - `nacer`: expresión GLSL del tiempo (s) desde que la pieza aparece: crece con el resorte común
 *   (aplastar y estirar incluidos). `decl`: declaraciones extra del vértice (sus uniformes).
 * - `clave`: para el caché de programas.
 */
export function vestir(material, { altura = null, luz = true, doblar = null, nacer = null, decl = '', clave = '' } = {}) {
  const previo = material.onBeforeCompile
  const previaClave = material.customProgramCacheKey?.bind(material)
  const conLuz = luz && (material.isMeshLambertMaterial || material.isMeshPhongMaterial || material.isMeshToonMaterial || material.isMeshStandardMaterial)
  material.onBeforeCompile = (sh, r) => {
    if (previo && previo !== THREE.Material.prototype.onBeforeCompile) previo.call(material, sh, r)
    Object.assign(sh.uniforms, U)
    let vs = sh.vertexShader
    let fs = sh.fragmentShader
    const pre = []
    if (altura) pre.push('varying float vAlturaN;')
    if (doblar) pre.push(DOBLEZ_GLSL)
    if (nacer) pre.push(RESORTE_GLSL)
    if (decl) pre.push(decl)
    vs = vs.replace('#include <common>', `#include <common>\n${pre.join('\n')}`)
    // `altura` como { mundo, desde }: la altura del suelo (y = 0 del marco local) hasta `mundo` metros,
    // llevada a desde..1 (el equipo: solo la oclusión cerca del suelo, sin teñir la pieza entera).
    const enMundo = altura && typeof altura === 'object'
    if (altura && !enMundo) vs = vs.replace('#include <begin_vertex>', `#include <begin_vertex>\nvAlturaN = ${altura};`)
    if (nacer) vs = vs.replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed *= escalaResorte(${nacer});`)
    if (enMundo) {
      vs = vs.replace('#include <project_vertex>', `#include <project_vertex>
vAlturaN = ${altura.desde.toFixed(3)} + ${(1 - altura.desde).toFixed(3)} * clamp(mvPosition.y / ${altura.mundo.toFixed(3)}, 0.0, 1.0);`)
    }
    if (doblar) {
      vs = vs.replace('#include <project_vertex>', PROYECTAR_GLSL(
        `mvPosition.xz += doblez(${doblar.h}, ${doblar.alto}, ${doblar.fase}, ${doblar.flex}, ${doblar.viento ?? '1.0'});`))
    }
    if (altura || conLuz) {
      fs = fs.replace('#include <common>', `#include <common>\n${LUZ_GLSL}\n${altura ? 'varying float vAlturaN;' : ''}`)
      if (altura) fs = fs.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= degradado(vAlturaN);')
      if (conLuz) {
        fs = fs.replace('#include <opaque_fragment>',
          'outgoingLight += bordeDeLuz(normal, -vViewPosition, diffuseColor.rgb);\n#include <opaque_fragment>')
      }
    }
    sh.vertexShader = vs
    sh.fragmentShader = fs
  }
  material.customProgramCacheKey = () => `${previaClave?.() ?? ''}|estilo3d-${clave}-${Boolean(altura)}-${conLuz}-${Boolean(doblar)}-${Boolean(nacer)}`
  material.needsUpdate = true
  // La bruma por distancia del horizonte (bruma.js): todo lo vestido, equipo, puentes y cultivos, se funde igual que el suelo.
  return vestirBruma(material)
}

/**
 * Normales suavizadas a medias en una geometría SIN índice (las copas de los árboles): cada vértice
 * mezcla la normal de su cara con la media de las caras que comparten su posición. Las copas se leen
 * como volúmenes redondeados y amables, con un recuerdo de faceta. Una vez, al construir.
 */
export function suavizarNormales(geo, k = 0.6) {
  const pos = geo.attributes.position, nor = geo.attributes.normal
  if (!pos || !nor || geo.index) return geo
  const suma = new Map()
  const clave = (i) => `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`
  const claves = new Array(pos.count)
  for (let i = 0; i < pos.count; i++) {
    const c = (claves[i] = clave(i))
    const s = suma.get(c)
    if (s) { s[0] += nor.getX(i); s[1] += nor.getY(i); s[2] += nor.getZ(i) } else suma.set(c, [nor.getX(i), nor.getY(i), nor.getZ(i)])
  }
  const v = new THREE.Vector3(), m = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    const s = suma.get(claves[i])
    m.set(s[0], s[1], s[2])
    if (m.lengthSq() < 1e-10) continue
    m.normalize()
    v.set(nor.getX(i), nor.getY(i), nor.getZ(i)).lerp(m, k).normalize()
    nor.setXYZ(i, v.x, v.y, v.z)
  }
  nor.needsUpdate = true
  return geo
}
