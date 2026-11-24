import { useSyncExternalStore } from 'react'

/**
 * Las preferencias del aparato (Preferencias): tema, paleta, idioma, avisos,
 * ayuda y accesibilidad. Una sola fuente, guardada en localStorage, y aplicada
 * en <html> al importar este módulo (main.jsx lo importa antes de pintar): así
 * la app no arranca un instante con la paleta o el tamaño de letra equivocados.
 *
 *   const [prefs, fijar] = usePreferencias();  fijar('paleta', 'deep')
 */
const CLAVE = 'simdes:preferencias'
export const DEFECTO = {
  modo: 'sistema', // claro | oscuro | sistema
  paleta: 'selva', // default | deep | selva
  idioma: 'es-MX',
  avisos: true, // recibir avisos (la campana)
  consejos: true, // Hojita da consejos sola
  voz: true, // Hojita lee en voz alta (al tocar «Escuchar»)
  texto: 100, // % del tamaño de letra
  contraste: false,
  negrita: false,
  movimiento: false, // reducir movimiento
  mapaIndustrial: false, // el tema industrial del mapa (curvas de nivel, retícula, placas ámbar)
  mapaGuardado: true, // guardar en el aparato lo que se ve del mapa (IndexedDB)
  mapaOpacidadDatos: 78, // % de opacidad del dato del estado pintado (clima y suelo)
  mapaDesenfoque: 40, // % del desenfoque de movimiento al mover el mapa (0 = apagado; antes fijo en 60)
  mapaRotar: true, // girar el mapa con dos dedos o el clic derecho
  mapaFps: 120, // tope de cuadros por segundo al moverse: 60 o 120 (en reposo, 0)
  mapaRendimiento: false, // contador de cuadros y controles sobre el mapa (mapa/panelRendimiento.js)
  mapaArboles: 'normal', // cuántos árboles 3D en vista (ver ARBOLES_DENSIDAD)
  diagnosticoRendimiento: true, // mandar al servidor los datos de rendimiento de este equipo (lib/telemetria.js)
  mapaRiego: true, // el agua del riego corriendo en el mapa (interruptor en la ficha de aspersor, cinta, gotero o bomba)
}
/** Árboles 3D en vista por preset (Preferencias → Mapa). «Normal» es el que se sintió fluido en un
 *  iPhone X; el panel de rendimiento puede ponerle otro cupo a mano. */
// «tupida»: la selva de la referencia (pedido con capturas): el DOBLE de árboles por tesela, así que
// a cada uno le toca la mitad de dosel y su copa sale sola más angosta y redonda (ver `cupoDeChunk`
// en arbolesDatos.js). Más instancias: solo para equipos que lo aguanten.
export const ARBOLES_DENSIDAD = { tupida: 10000, maxima: 9000, normal: 6000, baja: 2500 }
// Baja y Máxima solo cambiaban el tope en vista y de cerca nunca se llega a él: medido en la misma vista,
// Normal 4 402 = Máxima 4 402 (y Baja igual). Ahora cambian lo SEMBRADO:
//  · FACTOR_SIEMBRA multiplica el cupo por tesela. Ese cupo va en potencias de 2 (cupoEnCubeta), así que
//    solo sirven 2, 4…: un 1.5 caía en el mismo escalón que Normal.
//  · ARBOLES_RALEO conserva esa fracción de lo sembrado (quedaEnRaleo), con un sorteo fijo por posición; se aplica
//    antes del aclareo de la vista, que ya recibe el techo del preset tal cual (ARBOLES_DENSIDAD es lo que SE DIBUJA).
// Máxima = 2× sembrado y ralear al 75 % ≈ 1.5× Normal; Tupida = 2×; Baja ≈ la mitad.
export const FACTOR_SIEMBRA = { maxima: 2, tupida: 4 }
export const ARBOLES_RALEO = { baja: 0.55, maxima: 0.75 }
/** Lo mínimo que se dibuja aunque el equipo vaya muy justo (iPhone X y menos): el mapa nunca se queda pelón. */
export const PISO_ARBOLES = 500
/** Árboles que se DIBUJAN como mucho. Cada preset de ARBOLES_DENSIDAD es su TECHO (nunca se supera) y la
 *  carga lo baja de forma proporcional: `fraccion` es el escalón del gobernador (mapa/gobernador.js: 1,
 *  0.8… 0.35) y vuelve a subir hasta el techo cuando hay holgura. `aMano` es el cupo fijo del panel de
 *  rendimiento y manda sobre las dos cosas. */
export function arbolesPermitidos(nivel, fraccion = 1, aMano = null) {
  const techo = ARBOLES_DENSIDAD[nivel] ?? ARBOLES_DENSIDAD.normal
  return Math.max(PISO_ARBOLES, Math.round(aMano ?? techo * fraccion))
}
/** El raleo de la densidad elegida: ¿se queda este árbol? Sorteo FIJO por posición (el mismo árbol sigue o no sigue
 *  al moverse). Se aplica ANTES del aclareo de la vista (arbolesDatos.js), así lo que no se va a dibujar ni se pesa. */
export const quedaEnRaleo = (t, f) => f >= 1 || ((((Math.round(t.lng * 1e6) * 73856093) ^ (Math.round(t.lat * 1e6) * 19349663)) >>> 0) / 4294967296) < f
export const TEXTO_MIN = 80
export const TEXTO_MAX = 140
// Deep es oscura de nacimiento: con ella el modo claro/oscuro no aplica.
export const PALETAS = [
  { valor: 'default', label: 'Default', nota: 'Paleta CICY mate, con modo claro y oscuro.' },
  { valor: 'deep', label: 'Deep', nota: 'Azul profundo, oscuro nativo (Yucatán Milpa).', oscura: true },
  { valor: 'selva', label: 'Selva', nota: 'Verde bosque con oliva y oro, con modo claro y oscuro.' },
]

const MODOS = ['claro', 'oscuro', 'sistema']
const leer = () => {
  let p
  try { p = { ...DEFECTO, ...(JSON.parse(localStorage.getItem(CLAVE)) || {}) } } catch { return { ...DEFECTO } }
  // Un modo desconocido guardado (p. ej. 'light') tumbaba la app entera en App.jsx (ICONO_TEMA[modo]).
  if (!MODOS.includes(p.modo)) p.modo = DEFECTO.modo
  return p
}
let actual = leer()
const oyentes = new Set()
const mq = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-color-scheme: dark)')

/** ¿Se pinta en oscuro con estas preferencias? */
export const esOscuro = (p = actual) => PALETAS.find((x) => x.valor === p.paleta)?.oscura || (p.modo === 'sistema' ? Boolean(mq?.matches) : p.modo === 'oscuro')

/** Lleva las preferencias a <html>. Directo y sin esperar a React (el cambio de tema líquido lo necesita así). */
export function aplicar(p = actual) {
  if (typeof document === 'undefined') return
  const h = document.documentElement
  h.dataset.paleta = p.paleta
  h.classList.toggle('dark', esOscuro(p))
  h.classList.toggle('alto-contraste', p.contraste)
  h.classList.toggle('negrita', p.negrita)
  h.classList.toggle('sin-movimiento', p.movimiento)
  h.style.fontSize = p.texto === 100 ? '' : `${p.texto}%`
  h.lang = p.idioma
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', esOscuro(p) ? 'dark' : 'light')
}

export function fijarPreferencia(clave, valor) {
  actual = { ...actual, [clave]: valor }
  try { localStorage.setItem(CLAVE, JSON.stringify(actual)) } catch { /* sin almacenamiento: vale para esta visita */ }
  aplicar()
  oyentes.forEach((cb) => cb())
}
export const obtenerPreferencias = () => actual
/** Avisa cuando cambia cualquier preferencia (para quien no es un componente de React). */
export const suscribirPreferencias = (cb) => { oyentes.add(cb); return () => oyentes.delete(cb) }
if (import.meta.env?.DEV) globalThis.__fijarPref = fijarPreferencia // solo en desarrollo, para el arnés

export function usePreferencias() {
  const p = useSyncExternalStore((cb) => { oyentes.add(cb); return () => oyentes.delete(cb) }, () => actual)
  return [p, fijarPreferencia]
}

// Al cargar, y cada vez que el sistema cambia de claro a oscuro (si se sigue al sistema).
aplicar()
mq?.addEventListener('change', () => { if (actual.modo === 'sistema') { aplicar(); oyentes.forEach((cb) => cb()) } })
