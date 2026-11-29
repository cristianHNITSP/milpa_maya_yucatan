import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { navegar } from '@/lib/ruta'
import { olvidarMisParcelas } from '@/lib/misParcelas'
import { alTerminarSesion, apiFetch, reanudarInvitado, sesionRecuperada } from './apiCliente'
import { avisoError, avisoInfo, avisoOk } from './avisos'
import { confirmar } from './confirmar'
import { olvidarBusquedas } from './catalogo'
import { hubConSesion } from './hub'
import { SOLO_LECTURA } from './soloLectura'

/**
 * La sesión real, contra /api/auth (JWT en cookies HttpOnly + CSRF, ver
 * lib/apiCliente.js). Es la versión del cliente del AuthContext de la app
 * anterior, sin el hub ni los avisos de Ionic: lo mismo en lo que importa.
 *
 *   sesion = null                      → sin sesión (se enseña el acceso)
 *   sesion = { tipo: 'usuario', perfil }
 *   sesion = { tipo: 'invitado', perfil, puedeDimensionar }
 *
 * Un invitado tiene sesión DE VERDAD (rol `invitado`, POST /api/auth/invitado):
 * por eso pasa de invitado a cuenta sin perder lo que trazó (al registrarse, su
 * misma fila se convierte en la cuenta).
 */

// Quién administra y a dónde aterriza cada rol (los mismos de pages/data/perfil.data.js
// de la app anterior). `externa`: el panel de Flask, fuera de esta app.
export const ROLES = {
  superadmin: { label: 'Super administrador', administra: true, inicio: '/interno/', externa: true },
  admin: { label: 'Administrador', administra: true, inicio: '/interno/', externa: true },
  tecnico: { label: 'Técnico', administra: true, inicio: 'admin' },
  agricultor: { label: 'Agricultor', administra: false, inicio: 'mapa' },
  lectura: { label: 'Solo lectura', administra: false, inicio: 'mapa' },
  sin_rol: { label: 'Sin rol asignado', administra: false, inicio: 'mapa' },
  invitado: { label: 'Invitado', administra: false, inicio: 'mapa' },
}

const CLAVE_INVITADO = 'simdes:invitado'
const recordarInvitado = (si) => { try { si ? localStorage.setItem(CLAVE_INVITADO, '1') : localStorage.removeItem(CLAVE_INVITADO) } catch { /* sin almacenamiento */ } }

const Ctx = createContext(null)
export const useAuth = () => useContext(Ctx)
let invitadoAhora = false
/** ¿La sesión de ahora es de invitado? (para código fuera de React; en componentes, `useAuth().esInvitado`) */
export const esInvitadoAhora = () => invitadoAhora

/** Lo que se pinta de la cuenta en la barra y el cajón: nombre, correo e iniciales. */
export function useCuenta() {
  const { perfil, esInvitado } = useAuth()
  if (esInvitado) return { nombre: 'Invitado', correo: 'Sin cuenta', iniciales: '?' }
  const nombre = `${perfil?.nombre ?? ''} ${perfil?.apellido_paterno ?? ''}`.trim() || 'Mi cuenta'
  const iniciales = `${(perfil?.nombre ?? '')[0] ?? ''}${(perfil?.apellido_paterno ?? '')[0] ?? ''}`.toUpperCase() || (perfil?.email?.[0] ?? '?').toUpperCase()
  return { nombre, correo: perfil?.email ?? '', iniciales }
}

export function AuthProvider({ children }) {
  const [sesion, setSesion] = useState(null)
  const [cargando, setCargando] = useState(true)
  const sesionRef = useRef(sesion)
  useEffect(() => { sesionRef.current = sesion }, [sesion])
  // Los avisos en vivo (lib/hub.js) solo con sesión.
  const haySesionAhora = sesion !== null
  useEffect(() => { hubConSesion(haySesionAhora) }, [haySesionAhora])

  // Al abrir: ¿la cookie sigue siendo válida? Un invitado cuya sesión caducó se
  // reanuda (POST /api/auth/invitado/resume) en vez de perder su trabajo.
  useEffect(() => {
    let vivo = true
    apiFetch('/api/auth/me')
      .then(({ user, terminos }) => {
        if (!vivo) return
        if (user?.es_invitado) setSesion({ tipo: 'invitado', perfil: user, puedeDimensionar: true })
        else { recordarInvitado(false); setSesion({ tipo: 'usuario', perfil: user, terminos }) }
      })
      .catch(async (error) => {
        if (!vivo || error?.status !== 401) return // red o servidor caído: sin sesión, sin tocar nada
        let invitadoGuardado = false
        try { invitadoGuardado = localStorage.getItem(CLAVE_INVITADO) === '1' } catch { /* nada */ }
        if (!invitadoGuardado) return
        try {
          const { user } = await reanudarInvitado()
          if (vivo) setSesion({ tipo: 'invitado', perfil: user, puedeDimensionar: true })
        } catch { recordarInvitado(false) }
      })
      .finally(() => { if (vivo) setCargando(false) })
    return () => { vivo = false }
  }, [])

  // apiCliente avisa cuando el servidor termina la sesión (caducó, la revocaron).
  useEffect(() => alTerminarSesion(() => { recordarInvitado(false); setSesion(null); avisoInfo('Tu sesión terminó. Vuelve a entrar para seguir.') }), [])

  // Y al VOLVER a la pestaña se pregunta otra vez: si se cerró la sesión en otra
  // pestaña, la revocaron desde "Sesiones activas" o caducó con la app en segundo
  // plano, aquí se nota en vez de seguir enseñando la app a alguien sin sesión.
  // Un error de red no saca a nadie: solo un 401.
  const ultimaRevision = useRef(Date.now())
  useEffect(() => {
    const revisar = () => {
      if (document.visibilityState !== 'visible' || !sesionRef.current) return
      if (Date.now() - ultimaRevision.current < 15_000) return
      ultimaRevision.current = Date.now()
      apiFetch('/api/auth/me')
        .then(({ user, terminos }) => setSesion((s) => (s ? { ...s, perfil: user, terminos } : s)))
        .catch(async (error) => {
          if (error?.status !== 401) return
          if (sesionRef.current?.tipo === 'invitado') {
            try { const { user } = await reanudarInvitado(); setSesion({ tipo: 'invitado', perfil: user, puedeDimensionar: true }); return } catch { /* se acabó */ }
          }
          recordarInvitado(false)
          setSesion(null)
          avisoInfo('Tu sesión terminó. Vuelve a entrar para seguir.')
        })
    }
    document.addEventListener('visibilitychange', revisar)
    window.addEventListener('focus', revisar)
    return () => { document.removeEventListener('visibilitychange', revisar); window.removeEventListener('focus', revisar) }
  }, [])

  // Cambió QUIÉN está dentro (entró, salió, otra cuenta, el invitado se volvió cuenta): «Mis parcelas» es una
  // sola lista para toda la app (lib/misParcelas.js) y la de la sesión anterior no se le enseña a esta.
  const quien = sesion ? `${sesion.tipo}:${sesion.perfil?.id ?? ''}` : null
  // Lo leen las listas (misParcelas, miResumen) al armar el estado de cada parcela: el invitado no
  // «guarda» propuestas, y su cálculo no es algo pendiente de guardar. En el render, antes de que recarguen.
  invitadoAhora = sesion?.tipo === 'invitado'
  const quienAntes = useRef(quien)
  useEffect(() => { if (quienAntes.current !== quien) { quienAntes.current = quien; olvidarMisParcelas() } }, [quien])

  // Mi perfil guarda y el servidor devuelve el usuario ya actualizado.
  const actualizarPerfil = useCallback((user) => setSesion((s) => (s ? { ...s, perfil: user } : s)), [])

  // Un invitado que pide crear su cuenta ve el registro CON su sesión puesta: al
  // registrarse, su misma fila se convierte en la cuenta y no pierde lo que trazó.
  const [enRegistro, setEnRegistro] = useState(false)

  const iniciarSesion = useCallback(async (identificador, password, recordar = true) => {
    try {
      const { user } = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identificador: String(identificador || '').trim(), password, recordar }),
      })
      recordarInvitado(false)
      setSesion({ tipo: 'usuario', perfil: user })
      // ¿Cambiaron los Términos desde la última vez? El login no lo dice: se pregunta.
      apiFetch('/api/auth/me').then(({ terminos }) => setSesion((s) => (s ? { ...s, terminos } : s))).catch(() => {})
      sesionRecuperada()
      // El saludo por nombre confirma CON QUÉ CUENTA entraste (aparatos compartidos).
      avisoOk(`Hola, ${user?.nombre || 'de nuevo'}`)
      return { ok: true }
    } catch (err) {
      // 423 = bloqueada por intentos fallidos. Lo demás es un mensaje genérico a
      // propósito: distinguir "no existe" de "contraseña mala" le dice a un
      // atacante qué correos existen (el backend ya responde igual).
      if (err.status === 423) return { ok: false, error: 'Cuenta bloqueada temporalmente por varios intentos fallidos. Intenta en unos minutos.' }
      return { ok: false, error: 'Correo o contraseña incorrectos.' }
    }
  }, [])

  const registrarse = useCallback(async (nombre, paterno, materno, correo, password, aceptaDatos) => {
    try {
      const { user } = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          nombre: String(nombre || '').trim(),
          apellido_paterno: String(paterno || '').trim() || null,
          apellido_materno: String(materno || '').trim() || null,
          email: String(correo || '').trim().toLowerCase(),
          password,
          // El servidor lo exige y guarda la fecha y la versión aceptada: tiene que VIAJAR.
          acepta_datos: aceptaDatos === true,
        }),
      })
      recordarInvitado(false)
      setEnRegistro(false)
      setSesion({ tipo: 'usuario', perfil: user })
      avisoOk('Cuenta creada. Ya estás dentro.')
      return { ok: true }
    } catch (err) {
      if (err.status === 409) return { ok: false, error: 'Ese correo ya tiene una cuenta.' }
      const detalle = err.data?.detalle
      const primero = detalle && Object.values(detalle)[0]?.[0]
      return { ok: false, error: primero || 'No se pudo crear la cuenta. Intenta de nuevo.' }
    }
  }, [])

  // Devuelve si puede dimensionar (con el servicio de invitados caído se entra
  // en modo "mirar"). Si la respuesta no LLEGÓ pero el invitado sí se creó,
  // se recupera preguntando antes de abrir otro.
  const entrarComoInvitado = useCallback(async () => {
    let perfil = null
    let puedeDimensionar = false
    try {
      const datos = await apiFetch('/api/auth/invitado', { method: 'POST', body: JSON.stringify({ acepta_terminos: true }) })
      perfil = datos?.user ?? null
      puedeDimensionar = true
    } catch (error) {
      if (error?.sinRespuesta) {
        const yo = await apiFetch('/api/auth/me').catch(() => null)
        if (!yo?.user?.es_invitado) throw error
        perfil = yo.user
        puedeDimensionar = true
      }
    }
    recordarInvitado(true)
    setSesion({ tipo: 'invitado', perfil, puedeDimensionar })
    avisoOk('Entraste sin cuenta.', { descripcion: SOLO_LECTURA ? 'Por ahora no se trazan ni se calculan parcelas: recorre el mapa y mira cómo funciona.' : puedeDimensionar ? 'Puedes trazar una parcela y calcular su riego. Crea tu cuenta cuando quieras para no perderla.' : 'Puedes ver el mapa. Para calcular, entra con tu cuenta.', duracion: 6000 })
    return puedeDimensionar
  }, [])

  // Aceptar la versión vigente de Términos y Privacidad (quien ya tenía cuenta, al entrar).
  const aceptarTerminos = useCallback(async () => {
    const { terminos } = await apiFetch('/api/auth/aceptar-terminos', { method: 'POST' })
    setSesion((s) => (s ? { ...s, terminos } : s))
  }, [])

  const cerrarSesion = useCallback(() => {
    const invitado = sesionRef.current?.tipo === 'invitado'
    recordarInvitado(false)
    setEnRegistro(false)
    // Lo del bot es de esta cuenta: otra que entre en el aparato no lo hereda.
    olvidarBusquedas()
    try { localStorage.removeItem('simdes:busquedas') } catch { /* lo que guardaba la versión anterior */ }
    apiFetch('/api/auth/logout', { method: 'POST' })
      .then(() => avisoOk(invitado ? 'Saliste del modo invitado.' : 'Sesión cerrada.'))
      .catch((err) => avisoError(err, 'Saliste de la app, pero no se pudo cerrar la sesión en el servidor.'))
    setSesion(null)
    // El login no es /mapa: sin esto la barra de direcciones seguía diciendo la sección de la que saliste.
    navegar('/', { reemplazar: true })
  }, [])

  // "Salir" desde la app pregunta antes. Al invitado se le dice qué pierde y se le
  // ofrece crear la cuenta, que es lo que conserva su trabajo.
  const salir = useCallback(async () => {
    const invitado = sesionRef.current?.tipo === 'invitado'
    const r = await confirmar(invitado
      ? { titulo: 'Salir del modo invitado', descripcion: 'Lo que hiciste como invitado (tus parcelas y tus cálculos) ya no se podrá recuperar. Si creas una cuenta ahora, se queda todo tal como está.', confirmar: 'Salir', riesgo: 'maximo', extra: { etiqueta: 'Crear mi cuenta', valor: 'registro' } }
      : { titulo: 'Salir', descripcion: '¿Seguro que quieres salir? Se cerrará tu sesión en este dispositivo.', confirmar: 'Salir', peligro: true })
    if (r === 'registro') setEnRegistro(true)
    else if (r === true) cerrarSesion()
  }, [cerrarSesion])

  const valor = useMemo(() => {
    const perfil = sesion?.perfil ?? null
    const rol = sesion?.tipo === 'usuario' ? perfil?.rol ?? null : null
    const info = ROLES[rol] ?? null
    return {
      cargando, sesion, perfil, rol,
      haySesion: sesion !== null,
      esInvitado: sesion?.tipo === 'invitado',
      puedeAdministrar: Boolean(info?.administra),
      inicio: info?.inicio ?? 'mapa',
      inicioExterno: Boolean(info?.externa),
      iniciarSesion, registrarse, entrarComoInvitado, cerrarSesion, salir, actualizarPerfil, aceptarTerminos,
      enRegistro, pedirRegistro: () => setEnRegistro(true), cancelarRegistro: () => setEnRegistro(false),
    }
  }, [sesion, cargando, iniciarSesion, registrarse, entrarComoInvitado, cerrarSesion, salir, actualizarPerfil, aceptarTerminos, enRegistro])

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}
