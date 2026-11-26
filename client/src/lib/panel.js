import { useCallback, useEffect, useRef, useState } from 'react'
import { apiFetch } from './apiCliente'
import { RECONECTADO, pulsosDelHub, suscribir } from './hub'

/**
 * Lo común del panel de administración (técnico y administrador):
 *
 *   · usePanelVivo(tablas, fn): llama a `fn` cuando el servidor avisa por el hub
 *     que cambió alguna de esas tablas (PANEL_CAMBIO, con 3 s de antirrebote en
 *     el servidor) o al reconectar. Es lo que hace "en vivo" a Operación,
 *     Usuarios y Auditoría sin preguntar cada X segundos.
 *   · useDatos(cargar, deps): carga, error y recargar, sin pisar respuestas viejas.
 *   · leerAccion(codigo): la acción de auditoría en palabras (de
 *     pages/data/auditoria.data.js de la app anterior).
 */
export function usePanelVivo(tablas, fn) {
  const vivo = useRef(fn)
  useEffect(() => { vivo.current = fn })
  const clave = tablas.join(',')
  useEffect(() => {
    const quiere = new Set(clave.split(','))
    let rezagados = 0
    const quitar1 = suscribir('PANEL_CAMBIO', (p) => {
      const tocadas = p?.tablas ?? []
      if (!tocadas.length || tocadas.some((t) => quiere.has(t))) vivo.current(p)
      // El antirrebote del servidor (SET NX EX 3 en eventos.py) DESCARTA lo que
      // pasa en los 3 s siguientes a un aviso, de cualquier tabla. Una segunda
      // mirada a los 3.5 s recoge lo que cayó en esa ventana.
      clearTimeout(rezagados)
      rezagados = setTimeout(() => vivo.current({ rezagados: true }), 3500)
    })
    const quitar2 = suscribir(RECONECTADO, () => vivo.current({}))
    return () => { clearTimeout(rezagados); quitar1(); quitar2() }
  }, [clave])
}

/**
 * Lo traído sigue valiendo, al volver a una pantalla, si no llegó ningún aviso del hub y es más nuevo
 * que esto. Es la red de seguridad por si el hub calló algo; lo normal es que el aviso llegue.
 */
export const VIGENTE_MS = 2 * 60 * 1000

/** `cargar()` devuelve una promesa; `datos` es el último resultado que llegó a tiempo. */
export function useDatos(cargar, deps) {
  const [estado, setEstado] = useState({ datos: null, error: null, cargando: true })
  const turno = useRef(0)
  // La última carga que salió bien: con qué `recargar` (los mismos deps), cuándo y en qué pulso del hub.
  const ultima = useRef({ recargar: null, en: 0, pulso: -1 })
  const recargar = useCallback(async ({ silencioso = false } = {}) => {
    const mio = ++turno.current
    // El pulso se toma ANTES de pedir: un aviso que llegue mientras vuela ya cuenta como «algo cambió».
    const pulso = pulsosDelHub()
    if (!silencioso) setEstado((e) => ({ ...e, cargando: true }))
    try {
      const datos = await cargar()
      if (mio === turno.current) { setEstado({ datos, error: null, cargando: false }); Object.assign(ultima.current, { en: Date.now(), pulso }) }
    } catch (error) {
      if (mio === turno.current) setEstado((e) => ({ ...e, error, cargando: false }))
    }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  // Las pantallas se quedan montadas y ocultas (App.jsx, <Activity>): al volver, React vuelve a correr este
  // efecto. Entrar y salir NO vuelve a pedir todo: solo si cambiaron los deps, si el hub avisó de algo
  // mientras no se veía o si ya es viejo; y entonces en silencio, con lo de antes a la vista.
  useEffect(() => {
    const u = ultima.current
    const mismo = u.recargar === recargar
    if (mismo && u.pulso === pulsosDelHub() && Date.now() - u.en < VIGENTE_MS) return
    u.recargar = recargar
    recargar({ silencioso: mismo })
  }, [recargar])
  // Si la PRIMERA carga falló (no hay nada que enseñar), se reintenta sola: a los 3, 6, 12… s (tope 30) y
  // al volver la red o el foco a la ventana. Antes la pantalla se quedaba en el fallo hasta salir y volver.
  const sinNada = Boolean(estado.error) && estado.datos == null
  const intentos = useRef(0)
  useEffect(() => {
    if (!sinNada) { intentos.current = 0; return undefined }
    const otra = () => recargar({ silencioso: true })
    const t = setTimeout(otra, Math.min(30000, 3000 * 2 ** intentos.current++))
    addEventListener('online', otra); addEventListener('focus', otra)
    return () => { clearTimeout(t); removeEventListener('online', otra); removeEventListener('focus', otra) }
  }, [sinNada, estado.error, recargar])
  return { ...estado, recargar }
}

export const traerEstadisticas = (meses = 12) => apiFetch(`/api/panel/estadisticas?meses=${meses}`)
export const traerCandidatosPendientes = () => apiFetch('/api/catalogo/candidatos?estado=pendiente&pagina=1&por_pagina=1').then((r) => r.meta?.total ?? 0)
/**
 * Una página de la bitácora. `vista` = la ventana (todo, atencion, cambios); `busqueda` =
 * { q, acciones } para buscar en TODA la bitácora (ver `codigosQueDicen`).
 */
export const traerAuditoria = (ambito = 'todo', pagina = 1, porPagina = 200, vista = 'todo', busqueda = null) => {
  const p = new URLSearchParams({ ambito, pagina: String(pagina), por_pagina: String(porPagina) })
  if (vista !== 'todo') p.set('vista', vista)
  if (busqueda?.q) {
    p.set('q', busqueda.q.slice(0, 80))
    if (busqueda.acciones?.length) p.set('acciones', busqueda.acciones.slice(0, 60).join(','))
  }
  return apiFetch(`/api/panel/auditoria?${p}`)
}

/** Sin acentos ni mayúsculas, para comparar lo que se escribe con lo que se lee. */
export const sinAcentos = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
/** Los códigos de acción cuyo texto dice lo buscado: «eliminó» → PARCELA_ELIMINAR, ADMIN_USUARIO_BAJA… */
export const codigosQueDicen = (q, acciones) => {
  const t = sinAcentos(q.trim())
  if (!t) return []
  return (acciones ?? []).filter((c) => { const a = leerAccion(c); return sinAcentos(`${a.texto} ${a.ambito}`).includes(t) })
}

/** Todas las cuentas registradas (las facetas cuentan sobre todas). Tope: 10 páginas de 100. */
export async function traerUsuarios({ papelera = false } = {}) {
  const todos = []
  let conteos = null
  for (let pagina = 1; pagina <= 10; pagina += 1) {
    const r = await apiFetch(`/api/auth/admin/usuarios?tipo=todos${papelera ? '&eliminados=1' : ''}&pagina=${pagina}&por_pagina=100`)
    todos.push(...(r.usuarios ?? []))
    conteos = r.conteos ?? conteos
    if (!r.meta || pagina >= (r.meta.paginas ?? 1)) break
  }
  return { usuarios: todos, conteos }
}

// ── La auditoría en palabras ─────────────────────────────────────────────
export const AMBITOS = [
  { clave: 'todo', label: 'Todo' },
  { clave: 'sesion', label: 'Sesión' },
  { clave: 'usuarios', label: 'Usuarios' },
  { clave: 'catalogo', label: 'Catálogo' },
  { clave: 'parcelas', label: 'Parcelas' },
  { clave: 'proyectos', label: 'Proyectos' },
  { clave: 'reportes', label: 'Reportes' },
  { clave: 'navegacion', label: 'Navegación' },
]
const EXCEPCIONES = {
  LOGIN_OK: { texto: 'inició sesión', ambito: 'sesion', tono: 'neutro' },
  LOGIN_FAIL: { texto: 'intento de acceso fallido', ambito: 'sesion', tono: 'aviso' },
  LOGIN_LOCK: { texto: 'cuenta bloqueada por intentos fallidos', ambito: 'sesion', tono: 'grave' },
  LOGOUT: { texto: 'cerró sesión', ambito: 'sesion', tono: 'neutro' },
  REGISTER: { texto: 'creó su cuenta', ambito: 'sesion', tono: 'alta' },
  CAMBIO_PASSWORD: { texto: 'cambió su contraseña', ambito: 'sesion', tono: 'aviso' },
  CERRAR_OTRAS_SESIONES: { texto: 'cerró sus otras sesiones', ambito: 'sesion', tono: 'aviso' },
  REPORTE_SOLICITADO: { texto: 'pidió un reporte', ambito: 'reportes', tono: 'neutro' },
  REPORTE_DESCARGADO: { texto: 'descargó un reporte', ambito: 'reportes', tono: 'neutro' },
  SECCION_VISTA: { texto: 'abrió la sección', ambito: 'navegacion', tono: 'neutro' },
  SESION_INVITADO: { texto: 'entró sin cuenta', ambito: 'sesion', tono: 'neutro' },
  SESION_INVITADO_RESUME: { texto: 'volvió a su sesión sin cuenta', ambito: 'sesion', tono: 'neutro' },
  CATALOGO_VERSION_RESTAURAR: { texto: 'restauró una versión del catálogo', ambito: 'catalogo', tono: 'aviso' },
  PARAMETRO_SIMULAR_AJENA: { texto: 'probó un parámetro con la parcela de otra persona', ambito: 'todo', tono: 'neutro' },
}
const AMBITO_POR_PREFIJO = [['ADMIN_', 'usuarios'], ['CATALOGO_', 'catalogo'], ['PARCELA_', 'parcelas'], ['PROYECTO_', 'proyectos'], ['REPORTE_', 'reportes']]
const VERBOS = [
  ['BAJA_PERMANENTE', { verbo: 'eliminó para siempre', tono: 'grave' }],
  ['ALTA_USUARIO', { verbo: 'dio de alta', tono: 'alta' }],
  ['USUARIO_BAJA', { verbo: 'eliminó', tono: 'baja' }],
  ['USUARIO_RESTAURAR', { verbo: 'restauró', tono: 'alta' }],
  ['TOGGLE_ACTIVO', { verbo: 'activó o desactivó', tono: 'aviso' }],
  ['EDITAR_USUARIO', { verbo: 'editó', tono: 'aviso' }],
  ['RESTAURAR', { verbo: 'restauró', tono: 'alta' }],
  ['CREAR', { verbo: 'creó', tono: 'alta' }],
  ['EDITAR', { verbo: 'editó', tono: 'aviso' }],
  ['BAJA', { verbo: 'eliminó', tono: 'baja' }],
  ['DESCARTAR', { verbo: 'descartó', tono: 'baja' }],
  ['PURGAR', { verbo: 'eliminó para siempre', tono: 'grave' }],
  ['ELIMINAR', { verbo: 'eliminó', tono: 'baja' }],
]
const COSAS = {
  BOMBA: 'una bomba', PANEL: 'un panel solar', CONTROLADOR: 'un controlador', ENLACE: 'una tienda', VERSION: 'una versión del catálogo',
  USUARIO: 'un usuario', CANDIDATO: 'un candidato', CANDIDATO_ENLACE: 'la tienda de un candidato', TUBERIA: 'una tubería',
  CULTIVO: 'un cultivo', METODO_RIEGO: 'un método de riego', PARAMETRO: 'un parámetro', PARCELA: 'una parcela', PROYECTO: 'un proyecto',
}
const COSA_POR_AMBITO = { usuarios: 'un usuario', parcelas: 'una parcela', proyectos: 'un proyecto', reportes: 'un reporte', catalogo: 'algo del catálogo' }

export function leerAccion(codigo) {
  const clave = String(codigo || '').toUpperCase()
  if (EXCEPCIONES[clave]) return { ...EXCEPCIONES[clave], codigo: clave }
  const ambito = AMBITO_POR_PREFIJO.find(([pref]) => clave.startsWith(pref))?.[1] ?? 'todo'
  const verbo = VERBOS.find(([suf]) => clave.endsWith(suf) || clave.includes(suf))?.[1]
  if (!verbo) return { texto: clave.toLowerCase().replaceAll('_', ' '), ambito, tono: 'neutro', codigo: clave }
  const medio = clave
    .replace(/^(ADMIN|CATALOGO|PARCELA|PROYECTO|REPORTE)_/, '')
    .replace(/_(BAJA_PERMANENTE|BAJA|CREAR|EDITAR|RESTAURAR|ALTA|TOGGLE_ACTIVO|DESCARTAR|PURGAR|ELIMINAR)$/, '')
  const cosa = COSAS[medio] || COSA_POR_AMBITO[ambito] || 'un registro'
  return { texto: `${verbo.verbo} ${cosa}`, ambito, tono: verbo.tono, codigo: clave }
}

// Cómo se llama cada sección que registra `lib/seccionVista.js` (los mismos valores que `SECCIONES` en backend/app/diagnostico/routes.py).
const NOMBRE_SECCION = {
  mapa: 'Mapa', parcelas: 'Mis parcelas', detalle: 'Detalle de una parcela', resumen: 'Mi resumen', perfil: 'Mi perfil', notificaciones: 'Notificaciones', hojita: 'Hojita',
  'admin-operacion': 'Administración, Operación', 'admin-usuarios': 'Administración, Usuarios', 'admin-catalogo': 'Administración, Catálogo',
  'admin-candidatos': 'Administración, Candidatos', 'admin-agronomia': 'Administración, Agronomía', 'admin-auditoria': 'Administración, Auditoría',
}
/** Una fila de GET /api/panel/auditoria como renglón del log-stream de devl. */
const NIVEL = { neutro: 'info', alta: 'info', aviso: 'warn', baja: 'warn', grave: 'error' }
export const renglonDeAuditoria = (f) => {
  const a = leerAccion(f.accion)
  return {
    id: `${f.created_at}|${f.accion}|${f.usuario}|${f.tabla_afectada ?? ''}`,
    ts: f.created_at ? new Date(f.created_at).getTime() : Date.now(),
    level: NIVEL[a.tono] ?? 'info',
    codigo: a.codigo,
    quien: /@invitado\.local$/.test(f.usuario ?? '') ? 'Un invitado' : f.usuario ?? 'El sistema',
    // Parámetros, cultivos y métodos de riego no son de ningún ámbito: son las reglas del cálculo.
    service: /^(PARAMETRO|CULTIVO|METODO_RIEGO)_/.test(a.codigo) ? 'cálculo' : AMBITOS.find((x) => x.clave === a.ambito)?.label.toLowerCase() ?? 'sistema',
    // Las sesiones sin cuenta llegan con su correo interno (invitado-…@invitado.local).
    message: `${/@invitado\.local$/.test(f.usuario ?? '') ? 'Un invitado' : f.usuario ?? 'El sistema'} ${a.texto}${f.seccion ? ` ${NOMBRE_SECCION[f.seccion] ?? f.seccion}` : ''}`,
  }
}
