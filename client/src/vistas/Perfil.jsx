import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { VIGENTE_MS } from '@/lib/panel'
import { isPlatform } from '@ionic/react'
import { AnimatePresence, motion } from 'motion/react'
import { AtSignIcon, CheckIcon, EyeIcon, EyeOffIcon, LaptopIcon, LockIcon, MonitorSmartphoneIcon, ShieldCheckIcon, SmartphoneIcon, TabletIcon, UserRoundIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { Input } from '@/components/coss/input'
import { Label } from '@/components/coss/label'
import { DropletButton } from '@/components/devl/droplet-button'
import { PourProgress } from '@/components/devl/pour-progress'
import { Cifras } from '@/simdes/Cifras'
import { EsqueletoSesiones } from '@/simdes/Esqueletos'
import { Consejo, Hojita } from '@/simdes/Hojita'
import { Tarjeta, ent } from '@/simdes/Tarjeta'
import { DripTabs } from '@/components/devl/drip-tabs'
import { cn } from '@/lib/utils'
import { SeccionesDeslizables } from '@/simdes/SeccionesDeslizables'
import { apiFetch } from '@/lib/apiCliente'
import { navegar } from '@/lib/ruta'
import { ROLES, useAuth, useCuenta } from '@/lib/sesion'
import { avisoError, avisoOk } from '@/lib/avisos'
import { confirmar } from '@/lib/confirmar'
import { Fila, Seccion, SubPantalla } from './perfil/movil'
import { LlavesApi } from '@/simdes/LlavesApi'

const PESTANAS = [{ value: 'datos', label: 'Tus datos', icon: UserRoundIcon }, { value: 'contacto', label: 'Contacto', icon: AtSignIcon }, { value: 'seguridad', label: 'Seguridad', icon: ShieldCheckIcon }]
// En el teléfono las sesiones van en su propia sección: junto a la contraseña la pantalla se hacía larguísima.
const PESTANAS_TELEFONO = [...PESTANAS, { value: 'sesiones', label: 'Sesiones', icon: MonitorSmartphoneIcon }]
// Qué edita cada pantalla de edición del teléfono (los mismos campos y el mismo PATCH que en la computadora).
const EDICION = {
  datos: { titulo: 'Tu usuario', nota: 'Con él entras a SIMDES. Para cambiarlo te pido tu contraseña.' },
  contacto: { titulo: 'Contacto', nota: 'Para avisarte cuando tu propuesta esté lista. Si cambias el correo te pido tu contraseña.' },
  clave: { titulo: 'Cambiar contraseña', nota: 'Al cambiarla se cierran tus demás sesiones.' },
}
const PASSWORD_MAX = 128

// El usuario del API (GET /api/auth/me, snake_case) ↔ el formulario.
const aForm = (u) => ({
  usuario: u?.username ?? '', nombres: u?.nombre ?? '', apellidoPaterno: u?.apellido_paterno ?? '', apellidoMaterno: u?.apellido_materno ?? '',
  correo: u?.email ?? '', telefono: u?.telefono ?? '', organizacion: u?.organizacion ?? '',
})
// Solo lo que cambió y se puede editar. El nombre es de SOLO LECTURA (lo fija el registro).
const EDITABLES = { usuario: 'username', correo: 'email', telefono: 'telefono', organizacion: 'organizacion' }
const cambiosDe = (form, original) => Object.fromEntries(Object.entries(EDITABLES).filter(([k]) => form[k] !== original[k]).map(([k, api]) => [api, form[k]]))
const mensajeDe = (err, porOmision) => {
  const detalle = err?.data?.detalle && Object.values(err.data.detalle)[0]
  return (Array.isArray(detalle) ? detalle[0] : detalle) || err?.data?.error || (err?.sinRespuesta ? 'Sin respuesta del servidor. Revisa tu conexión.' : porOmision)
}

// ¿Teléfono? La misma regla que el armazón (App.jsx, useMovil): ventana angosta, plataforma móvil o
// el marco `?telefono`. En el teléfono cada grupo se lee como lista y se edita en su propia pantalla.
const ANGOSTO = '(max-width: 767px)'
const suscribirAncho = (fn) => { const m = matchMedia(ANGOSTO); m.addEventListener('change', fn); return () => m.removeEventListener('change', fn) }
const useTelefono = () => useSyncExternalStore(suscribirAncho, () => matchMedia(ANGOSTO).matches, () => false) || isPlatform('mobile') || new URLSearchParams(location.search).has('telefono')

const FORMATO = new Intl.RelativeTimeFormat('es-MX', { numeric: 'auto' })
const hace = (iso) => {
  const min = Math.round((new Date(iso).getTime() - Date.now()) / 60000)
  if (Math.abs(min) < 1) return 'ahora'
  if (Math.abs(min) < 60) return FORMATO.format(min, 'minute')
  const h = Math.round(min / 60)
  if (Math.abs(h) < 24) return FORMATO.format(h, 'hour')
  return FORMATO.format(Math.round(h / 24), 'day')
}
const iconoDe = (d = '') => (/iphone|android|tel[eé]fono|m[oó]vil/i.test(d) ? SmartphoneIcon : /ipad|tablet|tableta/i.test(d) ? TabletIcon : LaptopIcon)

/**
 * Mi perfil, con la cuenta real: datos (GET /api/auth/me), cifras
 * (GET /api/auth/me/resumen), guardar (PATCH /api/auth/me; cambiar usuario o
 * correo pide tu contraseña), contraseña (POST /api/auth/password) y sesiones
 * activas (GET/DELETE /api/auth/sessions). "Guardar" solo aparece si hay cambios.
 */
export default function Perfil() {
  const { esInvitado } = useAuth()
  if (esInvitado) return <PerfilInvitado />
  return <PerfilCuenta />
}

/** El invitado no tiene datos que editar: se le ofrece crear la cuenta (conserva lo que trazó). */
function PerfilInvitado() {
  const { pedirRegistro, salir } = useAuth()
  return (
    <div className="grid min-h-full place-items-center p-6">
      <div className="grid max-w-sm justify-items-center gap-1 text-center">
        <Hojita animo="pensativo" tam={96} />
        <h2 className="mt-3 font-semibold text-lg tracking-tight">Entraste como invitado</h2>
        <p className="text-pretty text-muted-foreground text-sm">Tu perfil guarda tus datos, tu municipio y tus parcelas. Crea tu cuenta y lo que ya hiciste se queda contigo.</p>
        <div className="mt-4 grid w-full gap-1.5">
          <DropletButton size="lg" className="w-full" onClick={pedirRegistro}>Crear mi cuenta</DropletButton>
          <Button variant="ghost" size="lg" className="w-full" onClick={salir}>Ya tengo cuenta</Button>
        </div>
      </div>
    </div>
  )
}

function PerfilCuenta() {
  const { perfil, rol, actualizarPerfil } = useAuth()
  const cuenta = useCuenta()
  const [original, setOriginal] = useState(() => aForm(perfil))
  const [form, setForm] = useState(original)
  const [pestana, setPestana] = useState('datos')
  const [guardando, setGuardando] = useState(false)
  const [guardado, setGuardado] = useState(false)
  const [errorGuardar, setErrorGuardar] = useState(null)
  const [confirmacion, setConfirmacion] = useState('')
  const [resumen, setResumen] = useState(null)
  const [totalSesiones, setTotalSesiones] = useState(null)
  const telefono = useTelefono()
  const pestanas = telefono ? PESTANAS_TELEFONO : PESTANAS
  // Al volver a la computadora (la ventana se ensancha) las sesiones son parte de Seguridad.
  const vista = !telefono && pestana === 'sesiones' ? 'seguridad' : pestana
  // La pantalla de edición del teléfono es una entrada del historial: el «atrás» del navegador
  // (o el gesto de Safari, o el botón de Android) la cierra en vez de sacarte de Mi perfil.
  // Al volver desde otra vista a esa entrada, se reabre donde estabas.
  const [editor, setEditor] = useState(() => (telefono ? history.state?.perfilEditor ?? null : null))
  useEffect(() => {
    const f = () => setEditor(history.state?.perfilEditor ?? null)
    addEventListener('popstate', f)
    return () => removeEventListener('popstate', f)
  }, [])

  // Si el perfil cambia desde fuera (otra pestaña, al volver a la app) y no hay
  // nada editándose, el formulario lo sigue.
  useEffect(() => {
    const nuevo = aForm(perfil)
    setOriginal(nuevo)
    setForm((f) => (Object.keys(EDITABLES).some((k) => f[k] !== original[k]) ? f : nuevo))
  }, [perfil]) // eslint-disable-line react-hooks/exhaustive-deps

  // Mi perfil se queda montado y oculto (App.jsx, <Activity>) y al volver este efecto corre otra vez:
  // las cifras solo se vuelven a pedir si ya son viejas.
  const resumenEn = useRef(0)
  useEffect(() => {
    if (Date.now() - resumenEn.current < VIGENTE_MS) return
    resumenEn.current = Date.now()
    apiFetch('/api/auth/me/resumen').then(({ resumen: r }) => setResumen(Object.fromEntries(r.map((x) => [x.clave, x.valor])))).catch(() => setResumen({}))
  }, [])

  const abrirEditor = (que) => {
    descartar()
    history.pushState({ ...history.state, perfilEditor: que }, '')
    setEditor(que)
  }
  const cerrarEditor = () => {
    descartar()
    if (history.state?.perfilEditor) history.back()
    else setEditor(null)
  }

  const set = (k) => (e) => { setGuardado(false); setErrorGuardar(null); setForm((f) => ({ ...f, [k]: e.target.value })) }
  const payload = cambiosDe(form, original)
  const cambios = Object.keys(payload).length > 0
  // Cambiar el usuario o el correo es un dato sensible: el servidor pide tu contraseña.
  const pideClave = 'username' in payload || 'email' in payload

  // true si quedó guardado (la pantalla de edición del teléfono regresa sola).
  const guardar = async () => {
    if (!cambios) return true
    if (pideClave && !confirmacion) { setErrorGuardar('Escribe tu contraseña para confirmar el cambio de usuario o correo.'); return false }
    setGuardando(true)
    setErrorGuardar(null)
    try {
      const { user } = await apiFetch('/api/auth/me', { method: 'PATCH', body: JSON.stringify(pideClave ? { ...payload, password: confirmacion } : payload) })
      actualizarPerfil(user)
      const nuevo = aForm(user)
      setOriginal(nuevo)
      setForm(nuevo)
      setConfirmacion('')
      setGuardado(true)
      setTimeout(() => setGuardado(false), 2400)
      avisoOk('Perfil actualizado.')
      return true
    } catch (err) {
      setErrorGuardar(err.status === 403 ? 'La contraseña no es correcta.' : err.status === 423 ? 'Demasiados intentos. Espera unos minutos.' : mensajeDe(err, 'No se pudo guardar. Intenta de nuevo.'))
      return false
    } finally {
      setGuardando(false)
    }
  }
  const descartar = () => { setForm(original); setConfirmacion(''); setErrorGuardar(null) }

  const faltan = [!form.telefono && 'tu teléfono', !perfil?.municipio && 'tu municipio'].filter(Boolean)
  const completo = Math.round(((3 - faltan.length) / 3) * 100)
  const n = (k) => resumen?.[k] ?? '–'
  const campo = (k, label, props = {}) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`pf-${k}`} className="text-muted-foreground text-xs">{label}</Label>
      <Input id={`pf-${k}`} value={form[k]} onChange={set(k)} {...props} />
    </div>
  )


  return (
    <div className="mx-auto grid max-w-6xl gap-3 p-3 pb-24 @xl:gap-4 @xl:p-4 @3xl:p-6 @4xl:grid-cols-12">
      {/* Quién eres, cuánto falta y tus números */}
      <motion.section {...ent(0)} className="@container relative overflow-hidden rounded-2xl border bg-card @4xl:col-span-12">
        <div className="h-20 bg-[color-mix(in_srgb,var(--chart-1)_14%,var(--card))] surcos @3xl:h-24" />
        <div className="grid gap-4 px-5 pb-5 @3xl:grid-cols-[auto_minmax(0,1fr)] @3xl:items-end">
          <div className="relative -mt-10 size-20 @3xl:-mt-12 @3xl:size-24">
            {perfil?.avatar_url
              ? <img src={perfil.avatar_url} alt="" className="size-full rounded-full border-4 border-card object-cover" />
              : <span className="grid size-full place-items-center rounded-full border-4 border-card bg-[color-mix(in_srgb,var(--agua)_22%,var(--card))] font-semibold text-2xl text-[color-mix(in_srgb,var(--agua)_70%,var(--foreground))]">{cuenta.iniciales}</span>}
          </div>
          <div className="min-w-0">
            <h2 className="truncate font-semibold text-2xl tracking-tight">{[perfil?.nombre, perfil?.apellido_paterno, perfil?.apellido_materno].filter(Boolean).join(' ')}</h2>
            <p className="text-muted-foreground text-sm">{ROLES[rol]?.label ?? 'Cuenta'}{perfil?.organizacion ? ` en ${perfil.organizacion}` : ''}{perfil?.municipio ? `, ${perfil.municipio}` : ''}</p>
          </div>
        </div>
        <div className="border-t px-3 pb-3 pt-3 @3xl:px-5">
          {/* Las tres en una fila también en el teléfono (en dos columnas la tercera dejaba un hueco o, a
              lo ancho, un número más grande que sus vecinas). A letra grande no caben: una columna. */}
          <Cifras columnas={3} cargando={resumen == null} className="@[20rem]:[&_.auto-rows-fr]:grid-cols-3 @[20rem]:@max-3xl:[&_button]:px-3" cifras={[
            { etiqueta: 'Parcelas', valor: n('parcelas'), nota: 'trazadas por ti', color: 'var(--chart-1)', onClick: () => navegar('/parcelas') },
            { etiqueta: 'Propuestas', valor: n('propuestas'), nota: 'calculadas', color: 'var(--chart-2)', onClick: () => navegar('/resumen') },
            { etiqueta: 'Borradores', valor: n('borradores'), nota: 'sin terminar', color: 'var(--oro)', onClick: () => navegar('/parcelas') },
          ]} />
        </div>
        {/* Las secciones del perfil con las pestañas de gota de devl: la mancha se estira al
            viajar y deja una gota que la alcanza. No es un `segment` más, y sobre todo mide
            su posición DENTRO de la barra, así que ya no llega en diagonal cuando la página
            está desplazada (el subrayado anterior usaba `layoutId`, que mide en pantalla). */}
        <DripTabs orientation="horizontal" aria-label="Secciones de tu perfil" value={vista} onValueChange={setPestana}
          className="rounded-none border-0 border-t bg-transparent shadow-none"
          items={pestanas.map(({ value, label, icon: I }) => ({
            value,
            icon: <I className="size-4" />,
            label: value === (telefono ? 'sesiones' : 'seguridad') && totalSesiones != null
              ? <span className="flex items-center gap-1.5">{label}<span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums">{totalSesiones}</span></span>
              : label,
          }))} />
      </motion.section>

      <div className="@4xl:col-span-12">
        <SeccionesDeslizables valor={vista} valores={pestanas.map((x) => x.value)} onCambiar={setPestana}>
            {vista === 'datos' && (
              <div className="grid gap-3 @xl:gap-4 @4xl:grid-cols-12">
                <Tarjeta i={1} className="@4xl:col-span-4" titulo={faltan.length ? `Tu perfil va al ${completo} %` : 'Tu perfil está completo'} nota={faltan.length ? `Falta ${faltan.join(' y ')}.` : 'Gracias: así el equipo técnico puede ubicarte.'}>
                  <div className="flex items-center gap-4">
                    <PourProgress className="shrink-0 !text-primary" value={completo} size={96} label="Perfil completo" />
                    <ul className="grid gap-2 text-sm">
                      {[['Usuario y correo', Boolean(form.usuario && form.correo)], ['Teléfono', Boolean(form.telefono)], ['Municipio', Boolean(perfil?.municipio)]].map(([e, ok]) => (
                        <li key={e} className="flex items-center gap-2"><span className={cn('grid size-5 place-items-center rounded-full', ok ? 'bg-success/16 text-success-foreground' : 'border border-dashed border-muted-foreground/50')}>{ok && <CheckIcon className="size-3" />}</span>{e}</li>
                      ))}
                    </ul>
                  </div>
                  {faltan.length > 0 && <Consejo className="mt-4" animo="pensativo" tam={40}>Con tu teléfono te aviso por mensaje cuando una propuesta esté lista.</Consejo>}
                </Tarjeta>
                {telefono ? (
                  <Seccion i={2} titulo="Datos personales" nota="Tu nombre viene del registro: para corregirlo, pídelo al administrador."
                    onEditar={() => abrirEditor('datos')} etiquetaEditar="Editar tu usuario">
                    <Fila etiqueta="Usuario" valor={original.usuario} onEditar={() => abrirEditor('datos')} />
                    <Fila etiqueta="Nombres" valor={original.nombres} />
                    <Fila etiqueta="Apellido paterno" valor={original.apellidoPaterno} />
                    <Fila etiqueta="Apellido materno" valor={original.apellidoMaterno} vacio="Sin apellido materno" />
                  </Seccion>
                ) : (
                  <Tarjeta i={2} className="@4xl:col-span-8" titulo="Datos personales" nota="Tu nombre viene del registro: para corregirlo, pídelo al administrador.">
                    <div className="grid gap-3 @xl:grid-cols-2">
                      {campo('usuario', 'Usuario', { autoComplete: 'username', maxLength: 150 })}
                      {campo('nombres', 'Nombres', { disabled: true })}
                      {campo('apellidoPaterno', 'Apellido paterno', { disabled: true })}
                      {campo('apellidoMaterno', 'Apellido materno', { disabled: true })}
                    </div>
                  </Tarjeta>
                )}
              </div>
            )}
            {vista === 'contacto' && (
              <div className="grid gap-3 @xl:gap-4 @4xl:grid-cols-12">
                {telefono ? (
                  <Seccion i={3} titulo="Contacto" nota="Para avisarte cuando tu propuesta esté lista." onEditar={() => abrirEditor('contacto')} etiquetaEditar="Editar tu contacto">
                    <Fila etiqueta="Correo electrónico" valor={original.correo} vacio="Sin correo" onEditar={() => abrirEditor('contacto')} />
                    <Fila etiqueta="Teléfono" valor={original.telefono} vacio="Sin teléfono" onEditar={() => abrirEditor('contacto')} />
                    <Fila etiqueta="Organización" valor={original.organizacion} vacio="Sin organización" onEditar={() => abrirEditor('contacto')} />
                    <Fila etiqueta="Municipio" valor={perfil?.municipio} vacio="Sin municipio" nota="Se detecta en el mapa." />
                  </Seccion>
                ) : <Tarjeta i={3} className="@4xl:col-span-7" titulo="Contacto" nota="Para avisarte cuando tu propuesta esté lista.">
                  <div className="grid gap-3">
                    {campo('correo', 'Correo electrónico', { type: 'email', autoComplete: 'email', maxLength: 254 })}
                    {campo('telefono', 'Teléfono', { type: 'tel', inputMode: 'tel', placeholder: '10 dígitos', autoComplete: 'tel', maxLength: 20 })}
                    {campo('organizacion', 'Organización', { placeholder: 'Opcional', maxLength: 200 })}
                    <div className="grid gap-1.5"><Label className="text-muted-foreground text-xs">Municipio</Label>
                      <p className="flex h-9 items-center rounded-lg border border-dashed px-3 text-sm">{perfil?.municipio ?? 'Sin municipio'}<small className="ms-auto text-muted-foreground text-xs">se detecta en el mapa</small></p>
                    </div>
                  </div>
                </Tarjeta>}
                <Ayuda texto="Tu correo y tu teléfono solo los ve el equipo técnico que revisa tus propuestas." />
              </div>
            )}
            {vista === 'seguridad' && (telefono ? (
              <Seccion i={4} titulo="Seguridad" nota="Si alguien más la conoce, cámbiala: se cierran tus demás sesiones." onEditar={() => abrirEditor('clave')} etiquetaEditar="Cambiar tu contraseña">
                <Fila etiqueta="Contraseña" valor="••••••••" onEditar={() => abrirEditor('clave')} />
                <Fila etiqueta="Acceso a datos" valor="Llaves para usar los mapas fuera de la app" onEditar={() => abrirEditor('llaves')} />
              </Seccion>
            ) : (
              <div className="grid gap-3 @xl:gap-4 @4xl:grid-cols-12">
                <Seguridad onTotal={setTotalSesiones} conClave />
                <LlavesApi className="@4xl:col-span-12" />
                <Ayuda texto="Si perdiste tu teléfono, cierra aquí su sesión: tendrá que volver a entrar con tu contraseña." />
              </div>
            ))}
            {vista === 'sesiones' && <Seguridad onTotal={setTotalSesiones} />}
        </SeccionesDeslizables>
      </div>

      {/* Guardar solo existe cuando hay algo que guardar */}
      {/* El teléfono no lleva barra de guardar: cada cosa se guarda en su pantalla de edición. */}
      <AnimatePresence>
        {!telefono && (cambios || guardado) && (
          <motion.div initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 80, opacity: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="sticky bottom-4 z-10 mx-auto grid w-full max-w-md gap-2 rounded-2xl border bg-popover p-2 ps-4 shadow-lg/10 @4xl:col-span-12">
            {pideClave && cambios && (
              <Input type="password" autoComplete="current-password" placeholder="Tu contraseña, para confirmar" value={confirmacion} maxLength={PASSWORD_MAX}
                onChange={(e) => { setConfirmacion(e.target.value); setErrorGuardar(null) }} />
            )}
            {errorGuardar && <p role="alert" className="text-destructive-foreground text-xs">{errorGuardar}</p>}
            <div className="flex items-center gap-3">
              <span className="text-sm">{guardado ? 'Cambios guardados' : 'Tienes cambios sin guardar'}</span>
              {!guardado && <>
                <DropletButton tone="neutral" size="sm" className="ms-auto" onClick={descartar} disabled={guardando}>Descartar</DropletButton>
                <DropletButton size="sm" onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</DropletButton>
              </>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Fuera de SeccionesDeslizables a propósito: va por portal, pero los eventos de React suben por
          el árbol de componentes, y dentro de ella arrastrar un campo deslizaba la sección de atrás. */}
      <AnimatePresence>
        {telefono && (editor === 'datos' || editor === 'contacto') && (
          <SubPantalla key={editor} titulo={EDICION[editor].titulo} nota={EDICION[editor].nota} onCerrar={cerrarEditor} onGuardar={guardar}>
            {editor === 'datos'
              ? campo('usuario', 'Usuario', { autoComplete: 'username', maxLength: 150 })
              : <>
                {campo('correo', 'Correo electrónico', { type: 'email', autoComplete: 'email', maxLength: 254 })}
                {campo('telefono', 'Teléfono', { type: 'tel', inputMode: 'tel', placeholder: '10 dígitos', autoComplete: 'tel', maxLength: 20 })}
                {campo('organizacion', 'Organización', { placeholder: 'Opcional', maxLength: 200 })}
              </>}
            {pideClave && (
              <div className="grid gap-1.5">
                <Label htmlFor="pf-confirmacion" className="text-muted-foreground text-xs">Tu contraseña, para confirmar</Label>
                <Input id="pf-confirmacion" type="password" autoComplete="current-password" value={confirmacion} maxLength={PASSWORD_MAX}
                  onChange={(e) => { setConfirmacion(e.target.value); setErrorGuardar(null) }} />
              </div>
            )}
            {errorGuardar && <p role="alert" className="text-destructive-foreground text-sm">{errorGuardar}</p>}
          </SubPantalla>
        )}
        {telefono && editor === 'llaves' && (
          <SubPantalla key="llaves" titulo="Acceso a datos" onCerrar={cerrarEditor} onGuardar={async () => true} etiquetaGuardar="Listo"><LlavesApi /></SubPantalla>
        )}
        {telefono && editor === 'clave' && <EdicionClave key="clave" onCerrar={cerrarEditor} onCambio={() => setTotalSesiones(null)} />}
      </AnimatePresence>
    </div>
  )
}

const POR_PAGINA = 5

/**
 * Sesiones activas y cambio de contraseña. La lista se trae por páginas
 * (GET /api/auth/sessions?pagina=N&por_pagina=5) y la siguiente se pide sola al
 * llegar al final (o con "Ver más"): con muchos aparatos no se baja todo de golpe.
 * "Cerrar las demás" va arriba y pide confirmación.
 */
function Seguridad({ onTotal, conClave = false }) {
  const [lista, setLista] = useState([])
  const [pagina, setPagina] = useState(0)
  const [total, setTotal] = useState(null)
  const [cargando, setCargando] = useState(false)
  const [cerrando, setCerrando] = useState(null)
  const fin = useRef(null)
  const hayMas = total == null || lista.length < total

  const traer = useCallback(async (p) => {
    setCargando(true)
    try {
      const { sesiones: s, meta } = await apiFetch(`/api/auth/sessions?pagina=${p}&por_pagina=${POR_PAGINA}`)
      setLista((l) => (p === 1 ? s : [...l, ...s.filter((x) => !l.some((y) => y.id === x.id))]))
      setPagina(p)
      setTotal(meta?.total ?? s.length)
    } catch (err) {
      avisoError(err, 'No se pudieron traer tus sesiones.')
      setTotal((t) => t ?? 0)
    } finally { setCargando(false) }
  }, [])
  // Igual que las cifras: entrar y salir de Mi perfil no vuelve a pedir las sesiones (cerrar una ya
  // actualiza la lista aquí mismo).
  const traidasEn = useRef(0)
  useEffect(() => {
    if (Date.now() - traidasEn.current < VIGENTE_MS) return
    traidasEn.current = Date.now()
    traer(1)
  }, [traer])
  useEffect(() => { if (total != null) onTotal(total) }, [total, onTotal])
  // La página siguiente, al asomarse el final de la lista.
  useEffect(() => {
    const el = fin.current
    if (!el || !hayMas || cargando) return undefined
    const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) traer(pagina + 1) }, { rootMargin: '120px' })
    o.observe(el)
    return () => o.disconnect()
  }, [hayMas, cargando, pagina, traer])

  const cerrarUna = async (s) => {
    setCerrando(s.id)
    try {
      await apiFetch(`/api/auth/sessions/${s.id}`, { method: 'DELETE' })
      setLista((l) => l.filter((x) => x.id !== s.id))
      setTotal((t) => Math.max(0, (t ?? 1) - 1))
      avisoOk('Sesión cerrada.', { descripcion: s.dispositivo || undefined })
    } catch (err) { avisoError(err, 'No se pudo cerrar esa sesión.') } finally { setCerrando(null) }
  }
  const cerrarLasDemas = async () => {
    const otras = (total ?? 1) - 1
    const ok = await confirmar({
      titulo: 'Cerrar las demás sesiones',
      descripcion: `Se cerrará tu cuenta en ${otras === 1 ? 'el otro aparato' : `los otros ${otras} aparatos`}. Para volver a usarla ahí habrá que entrar con tu contraseña. Esta sesión sigue abierta.`,
      confirmar: 'Cerrar las demás', peligro: true,
    })
    if (!ok) return
    setCerrando('todas')
    try {
      const r = await apiFetch('/api/auth/sessions', { method: 'DELETE' })
      avisoOk(r?.cerradas === 1 ? 'Se cerró 1 sesión.' : `Se cerraron ${r?.cerradas ?? otras} sesiones.`)
      await traer(1)
    } catch (err) { avisoError(err, 'No se pudieron cerrar las sesiones.') } finally { setCerrando(null) }
  }

  return (
    <Tarjeta i={4} className="@4xl:col-span-7" titulo={conClave ? 'Seguridad' : 'Sesiones abiertas'}
      nota={total == null ? 'Trayendo tus sesiones…' : `${total} ${total === 1 ? 'sesión abierta' : 'sesiones abiertas'}. Cierra la que no reconozcas.`}>
      {total > 1 && (
        <div className="-mt-1 mb-2 flex justify-end">
          <Button variant="destructive-outline" size="sm" loading={cerrando === 'todas'} onClick={cerrarLasDemas}>Cerrar las demás</Button>
        </div>
      )}
      {total == null ? <EsqueletoSesiones /> : <ul className="-mx-1 grid gap-0.5">
        <AnimatePresence initial={false}>
          {lista.map((s) => {
            const I = iconoDe(s.dispositivo)
            return (
              <motion.li key={s.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 80 }} className="flex items-center gap-3 rounded-xl px-1 py-2.5 text-sm">
                <span className={cn('grid size-9 shrink-0 place-items-center rounded-full', s.actual ? 'bg-success/14 text-success-foreground' : 'bg-muted text-muted-foreground')}><I className="size-4" /></span>
                <span className="min-w-0 flex-1"><b className="block truncate font-medium">{s.dispositivo || 'Dispositivo'}</b><small className="text-muted-foreground text-xs">{[s.ubicacion, hace(s.ultimo_acceso)].filter(Boolean).join(', ')}</small></span>
                {s.actual
                  ? <span className="rounded-full bg-success/12 px-2.5 py-1 font-medium text-success-foreground text-xs">Esta</span>
                  : <Button variant="outline" size="sm" loading={cerrando === s.id} disabled={Boolean(cerrando)} onClick={() => cerrarUna(s)}>Cerrar</Button>}
              </motion.li>
            )
          })}
        </AnimatePresence>
      </ul>}
      {hayMas && total != null && (
        <div ref={fin} className="flex justify-center pt-1">
          <Button variant="ghost" size="sm" loading={cargando} onClick={() => traer(pagina + 1)}>Ver más sesiones</Button>
        </div>
      )}
      {conClave && <CambiarClave onCambio={() => traer(1)} />}
    </Tarjeta>
  )
}

/** El cambio de contraseña (POST /api/auth/password): cierra las demás sesiones. `enviar()` da true si se cambió. */
function useCambioClave(onCambio) {
  const [ver, setVer] = useState(false)
  const [f, setF] = useState({ actual: '', nueva: '', confirma: '' })
  const [error, setError] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const fuerza = !f.nueva ? 0 : Math.min(4, (f.nueva.length >= 8) + /[0-9]/.test(f.nueva) + /[A-Z]/.test(f.nueva) + /[^A-Za-z0-9]/.test(f.nueva) + (f.nueva.length >= 12))
  const campo = (k, v) => { setError(null); setF((x) => ({ ...x, [k]: v })) }

  const enviar = async () => {
    setError(null)
    const falla = !f.actual || !f.nueva ? 'Escribe tu contraseña actual y la nueva.'
      : f.nueva.length < 8 ? 'La nueva contraseña necesita al menos 8 caracteres.'
        : f.nueva === f.actual ? 'La nueva contraseña debe ser diferente de la actual.'
          : f.nueva !== f.confirma ? 'Las contraseñas no coinciden.' : null
    if (falla) { setError(falla); return false }
    setEnviando(true)
    try {
      await apiFetch('/api/auth/password', { method: 'POST', body: JSON.stringify({ actual: f.actual, nueva: f.nueva }) })
      setF({ actual: '', nueva: '', confirma: '' })
      avisoOk('Contraseña actualizada.', { descripcion: 'Tus demás sesiones se cerraron.' })
      onCambio()
      return true
    } catch (err) {
      setError(err.status === 423 ? 'Demasiados intentos. Espera unos minutos.' : mensajeDe(err, 'No se pudo cambiar la contraseña.'))
      return false
    } finally { setEnviando(false) }
  }
  return { f, campo, ver, setVer, fuerza, error, enviando, enviar }
}

/** Los tres campos, la fuerza de la nueva y el error; «Mostrar» va con `boton` a su lado. */
function CamposClave({ c, boton }) {
  return (
    <div className="grid gap-2.5">
      {[['actual', 'Contraseña actual', 'current-password'], ['nueva', 'Nueva contraseña', 'new-password'], ['confirma', 'Confirmar nueva contraseña', 'new-password']].map(([k, e, ac]) => (
        <div key={k} className="grid gap-1.5"><Label htmlFor={`pw-${k}`} className="text-muted-foreground text-xs">{e}</Label>
          <Input id={`pw-${k}`} type={c.ver ? 'text' : 'password'} autoComplete={ac} maxLength={PASSWORD_MAX} value={c.f[k]} onChange={(ev) => c.campo(k, ev.target.value)} />
          {k === 'nueva' && c.f.nueva && (
            <div className="grid gap-1">
              <div className="flex gap-1">{[1, 2, 3, 4].map((i) => <motion.span key={i} className="h-1.5 flex-1 rounded-full" animate={{ backgroundColor: i <= c.fuerza ? ['var(--destructive)', 'var(--warning)', 'var(--chart-3)', 'var(--success)'][c.fuerza - 1] : 'var(--muted)' }} />)}</div>
              <small className="text-muted-foreground text-xs">{['Muy corta: usa 8 letras o más', 'Débil: mezcla letras y números', 'Bien: agrega un símbolo', 'Fuerte'][c.fuerza - 1] ?? 'Muy corta'}</small>
            </div>
          )}
        </div>
      ))}
      {c.error && <p role="alert" className="text-destructive-foreground text-xs">{c.error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => c.setVer((v) => !v)} className="flex h-9 items-center gap-1.5 rounded-lg px-2 text-muted-foreground text-xs hover:bg-accent">{c.ver ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}{c.ver ? 'Ocultar' : 'Mostrar'}</button>
        {boton}
      </div>
    </div>
  )
}

/** En la computadora: se despliega dentro de la tarjeta de Seguridad. */
function CambiarClave({ onCambio }) {
  const [abierto, setAbierto] = useState(false)
  const c = useCambioClave(onCambio)
  const enviar = async () => { if (await c.enviar()) setAbierto(false) }

  return (
    <div className="mt-3 border-t pt-3">
      <button type="button" onClick={() => setAbierto((x) => !x)} aria-expanded={abierto} className="flex w-full items-center gap-2 rounded-lg py-1.5 text-left font-medium text-sm"><LockIcon className="size-4 text-muted-foreground" />Cambiar contraseña</button>
      <AnimatePresence initial={false}>
        {abierto && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="pt-2">
              <CamposClave c={c} boton={<DropletButton size="sm" className="ms-auto" onClick={enviar} disabled={c.enviando}>{c.enviando ? 'Actualizando…' : 'Actualizar contraseña'}</DropletButton>} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** En el teléfono: su propia pantalla de edición, con «Guardar» arriba. */
function EdicionClave({ onCerrar, onCambio }) {
  const c = useCambioClave(onCambio)
  return (
    <SubPantalla titulo={EDICION.clave.titulo} nota={EDICION.clave.nota} onCerrar={onCerrar} onGuardar={c.enviar}>
      <CamposClave c={c} />
    </SubPantalla>
  )
}

/** Al lado de cada pestaña, Hojita explica para qué sirve (en escritorio). */
function Ayuda({ texto }) {
  return <div className="hidden self-start @4xl:col-span-5 @4xl:block"><Consejo animo="pensativo">{texto}</Consejo></div>
}
