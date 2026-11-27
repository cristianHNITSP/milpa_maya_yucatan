import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useAnimationControls, useReducedMotion, useSpring } from 'motion/react'
import { ArrowLeftIcon, CircleAlertIcon, EyeIcon, EyeOffIcon, HistoryIcon, MapPinnedIcon, UserRoundXIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { Input } from '@/components/coss/input'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/coss/input-group'
import { DropletButton } from '@/components/devl/droplet-button'
import { LiquidCheckbox } from '@/components/devl/liquid-checkbox'
import { Hojita } from '@/simdes/Hojita'
import { Mata } from '@/simdes/Marca'
import { FirmaCicy } from '@/simdes/LogoCicy'
import { useAuth } from '@/lib/sesion'
import { resortes } from '@/lib/resortes'
import { navegar } from '@/lib/ruta'
import { usePreferencias } from '@/lib/preferencias'

/**
 * Lo que se acepta al crear cuenta o al entrar sin ella: los términos y el aviso (obligatorio)
 * y enviar los datos de rendimiento del equipo (opcional). Esa segunda casilla ES la preferencia
 * `diagnosticoRendimiento`: la misma que se apaga después en Preferencias, Privacidad. Los dos
 * documentos se abren en su propia página; el acceso se queda montado y no pierde lo escrito.
 */
function Consentimientos({ acepta, onAcepta, extra = '' }) {
  const [pref, fijar] = usePreferencias()
  const ver = (doc) => (e) => { e.preventDefault(); e.stopPropagation(); navegar(`/${doc}`) }
  const enlace = 'cursor-pointer rounded font-medium text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring'
  return (
    <div className="grid gap-3">
      <LiquidCheckbox checked={acepta} onCheckedChange={onAcepta}
        label={<>Acepto los <button type="button" className={enlace} onClick={ver('terminos')}>términos de uso</button> y el <button type="button" className={enlace} onClick={ver('privacidad')}>aviso de privacidad</button>{extra}</>} />
      <LiquidCheckbox checked={pref.diagnosticoRendimiento !== false} onCheckedChange={(v) => fijar('diagnosticoRendimiento', v)}
        label="Enviar datos de rendimiento de este equipo (opcional)"
        description="Modelo del equipo y qué tan fluido va el mapa, para mejorar SIMDES. Nunca tu cuenta ni dónde estás. Lo puedes apagar en Preferencias." />
    </div>
  )
}

/**
 * El acceso, con los textos y los campos de la app de antes (LoginPage.jsx y
 * AccesoShell.jsx): "Tu milpa, medida", correo o usuario, contraseña, Entrar
 * sin cuenta y crear una. A la izquierda (arriba en el teléfono) la milpa,
 * animada como la escena de la app: el sol sale del horizonte, las matas
 * brotan de atrás hacia adelante y se mecen hacia donde mueves el puntero.
 * La línea de riego del surco enciende sus goteros conforme llenas los campos.
 * Hojita se asoma sobre la tarjeta, mira lo que escribes y se tapa los ojos
 * con la contraseña.
 */
export default function Acceso({ enRegistro: registro = false, onRegistro, onVolver }) {
  const caja = useRef(null)
  const hojita = useRef(null)
  const [campo, setCampo] = useState(null)
  const [mirar, setMirar] = useState(null)
  const [riego, setRiego] = useState(0)
  const [invitado, setInvitado] = useState(false)
  const reduce = useReducedMotion()
  // El alto de lo que hay dentro, medido: la tarjeta lo anima al cambiar de formulario.
  const contenido = useRef(null)
  const [alto, setAlto] = useState('auto')
  useLayoutEffect(() => {
    const el = contenido.current
    if (!el) return undefined
    const ro = new ResizeObserver(() => setAlto(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const leer = () => {
    const ins = [...(caja.current?.querySelectorAll('input:not([type=checkbox])') ?? [])]
    const llenos = ins.filter((i) => i.value.trim()).length
    setRiego(ins.length ? Math.min(1, llenos / ins.length) : 0)
    const a = document.activeElement
    if (a?.tagName === 'INPUT' && a.type !== 'checkbox') {
      const r = a.getBoundingClientRect()
      setMirar({ x: r.left + Math.min(r.width - 12, 12 + a.value.length * 7.5), y: r.top + r.height / 2 })
    }
  }
  // Hojita se tapa los ojos mientras la contraseña está OCULTA y estás en ella (el campo o su
  // botón del ojo). Se revisa al enfocar y después de cada clic: mostrar u ocultar la contraseña
  // cambia el tipo del campo sin moverle el foco, y antes solo se revisaba al enfocar.
  const revisar = (el) => {
    const ojo = el?.closest?.('button[aria-label*="contraseña" i]')
    const input = el?.tagName === 'INPUT' ? el : ojo?.parentElement?.closest(':has(input[autocomplete$="password"])')?.querySelector('input[autocomplete$="password"]')
    setCampo(!input || input.type === 'checkbox' ? null : input.type === 'password' ? 'clave' : 'usuario')
  }
  return (
    <div className="sd h-full overflow-y-auto overflow-x-hidden overscroll-contain bg-background">
      <div className="grid min-h-full lg:grid-cols-[minmax(0,1.15fr)_minmax(440px,1fr)]">
        <Milpa riego={riego} />
        <div className="relative grid place-items-center px-4 pt-6 pb-8 lg:min-h-dvh lg:px-10 lg:pt-14 lg:pb-4">
          <div ref={caja} className={`relative -mt-10 w-full transition-[max-width] duration-300 ease-out lg:mt-0 ${registro ? 'max-w-[400px] lg:max-w-[540px]' : 'max-w-[400px]'}`}
            onFocus={(e) => { revisar(e.target); leer() }}
            onClick={(e) => { const el = e.target; requestAnimationFrame(() => revisar(document.activeElement && document.activeElement !== document.body ? document.activeElement : el)) }}
            onBlur={() => { setCampo(null); setMirar(null) }} onInput={leer}>
            <div className="pointer-events-none absolute -top-[48px] right-8 z-10">
              <div className="pointer-events-auto"><Hojita ref={hojita} tam={66} animo={campo ? 'contento' : 'saludo'} tapada={campo === 'clave'} mirar={mirar} sombra={false} onClick={() => {}} /></div>
            </div>
            {/* La tarjeta cambia de alto (y de ancho, arriba): se anima, no salta. */}
            <motion.div initial={false} animate={{ height: alto }} transition={reduce ? { duration: 0 } : resortes.asienta} className="overflow-hidden rounded-2xl">
            <div ref={contenido}>
            <AnimatePresence mode="wait" initial={false}>
              {registro ? (
                <motion.div key="registro" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ type: 'spring', stiffness: 380, damping: 34 }}>
                  <TarjetaRegistro onVolver={onVolver} />
                </motion.div>
              ) : invitado ? (
                <motion.div key="invitado" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ type: 'spring', stiffness: 380, damping: 34 }}>
                  <TarjetaInvitado onVolver={() => setInvitado(false)} onRegistro={() => { setInvitado(false); onRegistro() }} />
                </motion.div>
              ) : (
                <motion.div key="entrar" initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24 }} transition={{ type: 'spring', stiffness: 380, damping: 34 }}>
                  <TarjetaEntrar onRegistro={onRegistro} onInvitado={() => setInvitado(true)} />
                </motion.div>
              )}
            </AnimatePresence>
            </div>
            </motion.div>
            {/* Quién lo hace (pedido: el logo del CICY en el login). */}
            <FirmaCicy className="mx-auto mt-5 w-fit" alto={36} />
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * La tarjeta de entrar, con los campos, los textos y las comprobaciones de la
 * pantalla de antes (LoginPage.jsx): correo o usuario, contraseña, mantener
 * sesión, Entrar, Entrar sin cuenta y la salida al registro. Mismo marco que
 * la tarjeta de registro para que pasar de una a otra no salte.
 */
function TarjetaEntrar({ onRegistro, onInvitado }) {
  const { iniciarSesion } = useAuth()
  const reduce = useReducedMotion()
  const sacudir = useAnimationControls()
  const [usuario, setUsuario] = useState('')
  const [clave, setClave] = useState('')
  const [recordar, setRecordar] = useState(true) // sin marcar, la sesión dura 1 día (ver login() en el backend)
  const [ver, setVer] = useState(false)
  const [error, setError] = useState(null)
  const [enviando, setEnviando] = useState(false)

  // Aviso de "sesión cerrada" cuando se sale desde el panel de Flask
  // (/interno/salir), que redirige aquí con `?sesion=cerrada`. La marca se
  // borra de la URL nada más leerla para que recargar no repita el mensaje.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('sesion') !== 'cerrada') return
    params.delete('sesion')
    const resto = params.toString()
    window.history.replaceState({}, '', window.location.pathname + (resto ? `?${resto}` : ''))
  }, [])

  const fallar = (mensaje) => {
    setError(mensaje)
    if (!reduce) sacudir.start({ x: [0, -6, 6, -3, 3, 0], transition: { duration: 0.32, ease: 'easeOut' } })
  }

  const enviar = async (e) => {
    e.preventDefault()
    setError(null)
    if (!usuario.trim() || !clave) return fallar('Escribe tu correo o usuario y tu contraseña.')
    setEnviando(true)
    const r = await iniciarSesion(usuario, clave, recordar)
    // Si sale bien no se apaga `enviando`: App.jsx cambia a la app y esto se desmonta.
    if (!r.ok) { fallar(r.error); setEnviando(false) }
  }

  return (
    <div className="overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-xs/5">
      <motion.form animate={sacudir} noValidate onSubmit={enviar} className="grid gap-4 px-6 pt-7 pb-6 sm:px-8">
        <header className="flex flex-col items-center text-center">
          <Mata className="size-9" />
          <h2 className="mt-4 text-balance font-semibold text-lg tracking-tight">Entra a SIMDES</h2>
          <p className="mt-1 text-pretty text-muted-foreground text-sm">Dimensiona tu sistema de riego solar</p>
        </header>
        <label className="grid gap-1.5">
          <span className="font-medium text-sm">Correo o usuario</span>
          <Input type="text" value={usuario} onChange={(e) => { setUsuario(e.target.value); setError(null) }} placeholder="tucorreo@ejemplo.com" autoComplete="username" autoCapitalize="none" maxLength={254} aria-invalid={error ? true : undefined} />
        </label>
        <label className="grid gap-1.5">
          <span className="font-medium text-sm">Contraseña</span>
          <InputGroup>
            <InputGroupInput type={ver ? 'text' : 'password'} value={clave} onChange={(e) => { setClave(e.target.value); setError(null) }} placeholder="Tu contraseña" autoComplete="current-password" maxLength={128} aria-invalid={error ? true : undefined} />
            <InputGroupAddon align="inline-end">
              <Button type="button" size="icon-xs" variant="ghost" className="text-muted-foreground hover:text-foreground" onClick={() => setVer((v) => !v)} aria-label={ver ? 'Ocultar contraseña' : 'Mostrar contraseña'} aria-pressed={ver}>
                {ver ? <EyeOffIcon /> : <EyeIcon />}
              </Button>
            </InputGroupAddon>
          </InputGroup>
        </label>
        <LiquidCheckbox checked={recordar} onCheckedChange={setRecordar} label="Mantener sesión iniciada" />
        <AnimatePresence initial={false}>
          {error && (
            <motion.p role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="flex gap-2 overflow-hidden rounded-xl border border-destructive/20 bg-destructive/6 p-3 text-sm dark:bg-destructive/12">
              <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-destructive-foreground" />{error}
            </motion.p>
          )}
        </AnimatePresence>
        <div className="grid gap-2.5">
          <Button type="submit" size="lg" className="w-full" loading={enviando}>Entrar</Button>
          <Button type="button" size="lg" variant="outline" className="w-full" disabled={enviando} onClick={onInvitado}>Entrar sin cuenta</Button>
          <p className="text-pretty text-center text-muted-foreground text-xs">Puedes trazar una parcela y calcular su sistema de riego. Para guardarla y tener más de una necesitas una cuenta, y lo que hayas hecho se conserva.</p>
        </div>
      </motion.form>
      <footer className="border-t bg-muted/40 px-6 py-3.5 text-center text-muted-foreground text-sm sm:px-8">
        ¿No tienes cuenta? <button type="button" onClick={onRegistro} className="cursor-pointer rounded font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">Crear una</button>
      </footer>
    </div>
  )
}
/**
 * El registro, con los campos, el orden de las comprobaciones y los textos de
 * RegistroPage.jsx: nombre, apellidos, correo, contraseña (mínimo 8) dos
 * veces y aceptar que se guarden las parcelas. Mismo marco que la tarjeta de
 * acceso de devl para que pasar de una a otra no salte.
 */
function TarjetaRegistro({ onVolver }) {
  const { registrarse, esInvitado, cerrarSesion } = useAuth()
  const [f, setF] = useState({ nombre: '', paterno: '', materno: '', correo: '', clave: '', repetir: '' })
  const [ver, setVer] = useState(false)
  const [acepta, setAcepta] = useState(false)
  const [error, setError] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const set = (k) => (e) => { setError(null); setF((x) => ({ ...x, [k]: e.target.value })) }
  const fuerza = !f.clave ? 0 : Math.min(4, (f.clave.length >= 8) + /[0-9]/.test(f.clave) + /[A-Z]/.test(f.clave) + /[^A-Za-z0-9]/.test(f.clave) + (f.clave.length >= 12))
  // Un invitado ya tiene sesión: para volver al acceso hay que cerrarla (si no,
  // App.jsx lo devuelve a la app). Ver el comentario de App.jsx sobre el registro.
  const volver = () => { if (esInvitado) cerrarSesion(); onVolver() }
  const enviar = async (e) => {
    e.preventDefault()
    // El mismo orden de la app: de lo más evidente a lo más sutil.
    if (!f.nombre.trim()) return setError('Escribe tu nombre.')
    if (!f.correo.trim()) return setError('Escribe tu correo.')
    if (!f.correo.includes('@') || !f.correo.includes('.')) return setError('Ese correo no parece completo.')
    if (f.clave.length < 8) return setError('La contraseña necesita al menos 8 caracteres.')
    if (f.clave.length > 128) return setError('La contraseña no puede pasar de 128 caracteres.')
    if (f.clave !== f.repetir) return setError('Las dos contraseñas no coinciden.')
    if (!acepta) return setError('Para crear una cuenta marca que aceptas los términos de uso y el aviso de privacidad.')
    setEnviando(true)
    const r = await registrarse(f.nombre, f.paterno, f.materno, f.correo, f.clave, acepta)
    // Si sale bien no se apaga `enviando`: App.jsx cambia a la app y esto se desmonta.
    if (!r.ok) { setError(r.error); setEnviando(false) }
  }
  // `fin`: lo que va DENTRO del campo, a la derecha (el ojo de la contraseña), como en Entrar. Antes el ojo
  // iba encima con posición fija y se salía del campo cuando la etiqueta o la letra cambiaban de alto.
  const campo = (k, label, props, fin = null) => (
    <label className="grid gap-1.5">
      <span className="font-medium text-sm">{label}</span>
      {fin ? (
        <InputGroup>
          <InputGroupInput value={f[k]} onChange={set(k)} {...props} />
          <InputGroupAddon align="inline-end">{fin}</InputGroupAddon>
        </InputGroup>
      ) : <Input value={f[k]} onChange={set(k)} {...props} />}
    </label>
  )
  return (
    <form onSubmit={enviar} noValidate className="overflow-hidden rounded-2xl border bg-card shadow-xs/5">
      <div className="grid gap-3 p-6 sm:px-8 sm:py-6">
        <button type="button" onClick={volver} className="-ms-2 flex h-9 items-center gap-1 justify-self-start rounded-lg px-2 text-muted-foreground text-sm hover:bg-accent hover:text-foreground"><ArrowLeftIcon className="size-4" />Ya tengo cuenta</button>
        <header className="grid justify-items-center gap-1 text-center">
          <Mata className="size-9" />
          <h2 className="mt-2 font-semibold text-lg tracking-tight">Crear cuenta</h2>
          <p className="text-muted-foreground text-sm">Para guardar tus parcelas y tus propuestas de riego</p>
        </header>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">{campo('nombre', 'Nombre', { placeholder: 'María', autoComplete: 'name', autoCapitalize: 'words', maxLength: 150 })}</div>
          {campo('paterno', 'Apellido paterno', { placeholder: 'Canul', autoComplete: 'family-name', autoCapitalize: 'words', maxLength: 100 })}
          {campo('materno', 'Apellido materno', { placeholder: 'Pech', autoComplete: 'additional-name', autoCapitalize: 'words', maxLength: 100 })}
          <div className="sm:col-span-2">{campo('correo', 'Correo', { type: 'email', placeholder: 'tucorreo@ejemplo.com', autoComplete: 'email', inputMode: 'email', maxLength: 254 })}</div>
          <div className="sm:col-span-2 lg:col-span-1">
            {campo('clave', 'Contraseña', { type: ver ? 'text' : 'password', placeholder: 'Mínimo 8 caracteres', autoComplete: 'new-password', maxLength: 128 },
              <Button type="button" size="icon-xs" variant="ghost" className="text-muted-foreground hover:text-foreground" onClick={() => setVer((v) => !v)} aria-label={ver ? 'Ocultar contraseñas' : 'Mostrar contraseñas'} aria-pressed={ver}>
                {ver ? <EyeOffIcon /> : <EyeIcon />}
              </Button>)}
            {f.clave && <div className="mt-1.5 flex gap-1">{[1, 2, 3, 4].map((k) => <motion.span key={k} className="h-1 flex-1 rounded-full" animate={{ backgroundColor: k <= fuerza ? ['var(--destructive)', 'var(--warning)', 'var(--oro)', 'var(--success)'][fuerza - 1] : 'var(--muted)' }} />)}</div>}
          </div>
          <div className="sm:col-span-2 lg:col-span-1">{campo('repetir', 'Repite la contraseña', { type: ver ? 'text' : 'password', placeholder: 'La misma de arriba', autoComplete: 'new-password', maxLength: 128 })}</div>
        </div>
        <Consentimientos acepta={acepta} onAcepta={(v) => { setAcepta(v); setError(null) }} extra=", y que se guarden mis parcelas y mis datos de contacto para calcular mis propuestas de riego" />
        <AnimatePresence>
          {error && (
            <motion.p role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="flex gap-2 overflow-hidden rounded-xl border border-destructive/20 bg-destructive/6 p-3 text-sm">
              <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-destructive-foreground" />{error}
            </motion.p>
          )}
        </AnimatePresence>
        <DropletButton type="submit" size="lg" className="w-full" disabled={enviando}>{enviando ? 'Creando cuenta…' : 'Crear cuenta'}</DropletButton>
      </div>
      <footer className="border-t bg-muted/40 px-6 py-3.5 text-center text-muted-foreground text-sm">¿Ya tienes cuenta? <button type="button" onClick={volver} className="font-medium text-foreground underline-offset-4 hover:underline">Entrar</button></footer>
    </form>
  )
}

/**
 * Entrar sin cuenta: qué puedes hacer, qué se guarda y la aceptación. Solo aquí se pide (no en la
 * tarjeta de entrar): es el momento en que se abre la sesión. Mismo marco que la de registro.
 */
function TarjetaInvitado({ onVolver, onRegistro }) {
  const { entrarComoInvitado } = useAuth()
  const [acepta, setAcepta] = useState(false)
  const [error, setError] = useState(null)
  const [enviando, setEnviando] = useState(false)
  // Abre una sesión de verdad (POST /api/auth/invitado, que también exige la aceptación): puede
  // tardar y puede fallar. Sin el servicio se entra en modo mirar y se dice por qué.
  const entrar = async (e) => {
    e.preventDefault()
    setError(null)
    if (!acepta) return setError('Para entrar sin cuenta marca que aceptas los términos de uso y el aviso de privacidad.')
    setEnviando(true)
    try {
      const puedeDimensionar = await entrarComoInvitado()
      if (!puedeDimensionar) setError('Por ahora solo puedes mirar: el servicio para calcular sin cuenta no está disponible. Inténtalo más tarde o entra con tu cuenta.')
    } catch (err) {
      setError(err?.message || 'No se pudo entrar. Inténtalo de nuevo.')
    } finally {
      setEnviando(false)
    }
  }
  const puntos = [
    [MapPinnedIcon, 'var(--chart-1)', 'Traza tu parcela y calcula su sistema de riego, con su propuesta en PDF.'],
    [HistoryIcon, 'var(--agua)', 'Lo que traces se guarda 30 días en este navegador. Si creas tu cuenta en ese plazo, pasa a ella.'],
    [UserRoundXIcon, 'var(--oro)', 'No te pedimos nombre ni correo. Solo usamos una cookie de sesión para saber que eres tú mientras estás dentro.'],
  ]
  return (
    <form onSubmit={entrar} noValidate className="overflow-hidden rounded-2xl border bg-card shadow-xs/5">
      <div className="grid gap-4 p-6 sm:px-8 sm:py-6">
        <button type="button" onClick={onVolver} className="-ms-2 flex h-9 items-center gap-1 justify-self-start rounded-lg px-2 text-muted-foreground text-sm hover:bg-accent hover:text-foreground"><ArrowLeftIcon className="size-4" />Volver</button>
        <header className="grid justify-items-center gap-1 text-center">
          <Mata className="size-9" />
          <h2 className="mt-2 font-semibold text-lg tracking-tight">Entrar sin cuenta</h2>
          <p className="text-muted-foreground text-sm">Prueba SIMDES sin registrarte</p>
        </header>
        <ul className="grid gap-3">
          {puntos.map(([Icono, color, texto]) => (
            <li key={texto} className="flex items-start gap-3 text-sm">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in srgb, ${color} 16%, var(--card))`, color: `color-mix(in srgb, ${color} 75%, var(--foreground))` }}><Icono className="size-4" /></span>
              <span className="pt-1.5 text-pretty">{texto}</span>
            </li>
          ))}
        </ul>
        <Consentimientos acepta={acepta} onAcepta={(v) => { setAcepta(v); setError(null) }} />
        <AnimatePresence>
          {error && (
            <motion.p role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="flex gap-2 overflow-hidden rounded-xl border border-destructive/20 bg-destructive/6 p-3 text-sm">
              <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-destructive-foreground" />{error}
            </motion.p>
          )}
        </AnimatePresence>
        <Button type="submit" size="lg" className="w-full" loading={enviando}>Entrar sin cuenta</Button>
      </div>
      <footer className="border-t bg-muted/40 px-6 py-3.5 text-center text-muted-foreground text-sm">¿Prefieres guardar tus parcelas? <button type="button" onClick={onRegistro} className="font-medium text-foreground underline-offset-4 hover:underline">Crear cuenta</button></footer>
    </form>
  )
}

// ── La escena de la milpa, con el estilo de Hojita ─────────────────────────
// Los mismos materiales que la mascota: degradado diagonal (lima → verde →
// verde hondo), un brillo blanco translúcido, la nervadura clara y una sombra
// suave al pie. Y perspectiva de verdad: cada hilera está a una DISTANCIA (D)
// y todo se proyecta con 1/D (las hileras se juntan al acercarse al horizonte,
// las matas encogen pero siguen siendo matas, con sus hojas), y lo lejano se
// funde en la bruma del cielo, como en un paisaje real.
const HZ = 300          // línea del horizonte (viewBox 800×640)
const V = 470           // punto de fuga
const ALTO_SUELO = 340  // del horizonte al borde de abajo, a distancia 1
const ANCHO = 150       // separación entre surcos, a distancia 1
const DISTANCIAS = [1.08, 1.32, 1.62, 2, 2.5, 3.1, 3.9, 4.9, 6.2, 7.9, 10, 12.8, 16.5]
const COLUMNAS = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6]
const LINEA_RIEGO = -1.5 // la manguera corre entre dos surcos
const proy = (L, D) => [V + (L * ANCHO) / D, HZ + ALTO_SUELO / D]
const f1 = (n) => n.toFixed(1)

/** Una mata en (x, y) a escala s: sombra, tallo, hojas con brillo, espiga y (de cerca) su elote. */
function Mata3({ x, y, s, hojas, elote, ids }) {
  const p = (dx, dy) => `${f1(x + dx * s)} ${f1(y + dy * s)}`
  const hoja = (h, lado, largo, k) => {
    const d = lado
    return (
      <g key={k}>
        <path d={`M${p(0, -h)} C${p(d * largo * 0.35, -h - 11)} ${p(d * largo * 0.8, -h - 9)} ${p(d * largo, -h + 4)} C${p(d * largo * 0.7, -h - 3)} ${p(d * largo * 0.3, -h - 2)} ${p(0, -h + 6)} Z`} fill={`url(#${ids.hoja})`} />
        <path d={`M${p(d * 2, -h - 1)} C${p(d * largo * 0.35, -h - 9)} ${p(d * largo * 0.7, -h - 7.5)} ${p(d * largo * 0.92, -h + 1)}`} fill="none" stroke="white" strokeOpacity="0.38" strokeWidth={Math.max(0.5, 1.6 * s)} strokeLinecap="round" />
      </g>
    )
  }
  return (
    <g>
      <ellipse cx={f1(x + 3 * s)} cy={f1(y)} rx={f1(16 * s)} ry={f1(3.2 * s)} className="fill-foreground/10" />
      <path d={`M${p(0, 0)} C${p(1.5, -34)} ${p(-1.5, -70)} ${p(0, -100)}`} fill="none" stroke={`url(#${ids.tallo})`} strokeWidth={Math.max(0.9, 5 * s)} strokeLinecap="round" />
      {hojas.map(([h, lado, largo], k) => hoja(h, lado, largo, k))}
      {elote && (
        <g>
          <path d={`M${p(1.5, -52)} C${p(9, -58)} ${p(13, -70)} ${p(10, -80)} C${p(4, -74)} ${p(1.5, -64)} ${p(1.5, -52)} Z`} fill={`url(#${ids.oro})`} />
          <path d={`M${p(4, -58)} C${p(8, -64)} ${p(9.5, -70)} ${p(9, -75)}`} fill="none" stroke="white" strokeOpacity="0.45" strokeWidth={Math.max(0.5, 1.4 * s)} strokeLinecap="round" />
          <path d={`M${p(1.5, -50)} C${p(10, -54)} ${p(15, -62)} ${p(14, -70)} C${p(8, -62)} ${p(4, -58)} ${p(1.5, -56)} Z`} fill={`url(#${ids.hoja})`} />
        </g>
      )}
      <path d={`M${p(0, -100)} l${f1(-5 * s)} ${f1(-11 * s)} M${p(0, -100)} l0 ${f1(-13 * s)} M${p(0, -100)} l${f1(5 * s)} ${f1(-11 * s)}`} stroke={`url(#${ids.oro})`} strokeWidth={Math.max(0.6, 2.4 * s)} strokeLinecap="round" fill="none" />
    </g>
  )
}

/** La milpa: el sol que sale, las colinas, los surcos en perspectiva, las matas que brotan y se mecen, y la línea de riego. */
export function Milpa({ riego }) {
  const reduce = useReducedMotion()
  const viento = useSpring(0, { stiffness: 60, damping: 12 })
  const uid = useId().replace(/:/g, '')
  const ids = { hoja: `hoja-${uid}`, tallo: `tallo-${uid}`, oro: `oro-${uid}`, cielo: `cielo-${uid}`, sol: `sol-${uid}`, halo: `halo-${uid}`, colina: `colina-${uid}`, lejana: `lejana-${uid}`, suelo: `suelo-${uid}`, bruma: `bruma-${uid}`, surco: `surco-${uid}`, manguera: `manguera-${uid}` }
  const GOTEROS = DISTANCIAS.slice(0, 10)
  // Las hojas de cada mata: altura, lado y largo. Siempre al menos tres, también de lejos.
  const hojasDe = (k) => [[24, k % 2 ? 1 : -1, 34], [44, k % 2 ? -1 : 1, 36], [62, k % 2 ? 1 : -1, 30], [78, k % 2 ? -1 : 1, 22]]
  return (
    <section aria-label="Una milpa con su línea de riego" className="relative h-[46vh] min-h-[330px] overflow-hidden lg:sticky lg:top-0 lg:h-dvh lg:min-h-0 lg:self-start"
      onPointerMove={(e) => { if (reduce) return; const r = e.currentTarget.getBoundingClientRect(); viento.set(((e.clientX - r.left) / r.width - 0.5) * 12) }}
      onPointerLeave={() => viento.set(0)}>
      <svg viewBox="0 0 800 640" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 size-full" aria-hidden="true">
        <defs>
          {/* Los materiales de Hojita */}
          <linearGradient id={ids.hoja} x1="0.15" x2="0.85" y1="0" y2="1">
            <stop offset="0" stopColor="var(--color-lime-300)" /><stop offset="0.55" stopColor="var(--color-green-500)" /><stop offset="1" stopColor="var(--color-green-700)" />
          </linearGradient>
          <linearGradient id={ids.tallo} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="var(--color-green-700)" /><stop offset="0.5" stopColor="var(--color-green-500)" /><stop offset="1" stopColor="var(--color-green-700)" />
          </linearGradient>
          <linearGradient id={ids.oro} x1="0.2" x2="0.8" y1="0" y2="1">
            <stop offset="0" stopColor="var(--color-amber-200)" /><stop offset="0.5" stopColor="var(--oro)" /><stop offset="1" stopColor="var(--color-amber-700)" />
          </linearGradient>
          {/* El cielo, más claro hacia el horizonte (por ahí entra la bruma) */}
          <linearGradient id={ids.cielo} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="color-mix(in srgb, var(--agua) 30%, var(--background))" /><stop offset="1" stopColor="color-mix(in srgb, var(--agua) 8%, var(--background))" />
          </linearGradient>
          <radialGradient id={ids.sol} cx="0.38" cy="0.32" r="0.75">
            <stop offset="0" stopColor="var(--color-amber-100)" /><stop offset="0.45" stopColor="var(--oro)" /><stop offset="1" stopColor="var(--color-amber-600)" />
          </radialGradient>
          <radialGradient id={ids.halo}>
            <stop offset="0" stopColor="var(--oro)" stopOpacity="0.32" /><stop offset="1" stopColor="var(--oro)" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={ids.colina} x1="0.2" x2="0.6" y1="0" y2="1">
            <stop offset="0" stopColor="color-mix(in srgb, var(--color-lime-300) 70%, var(--background))" /><stop offset="1" stopColor="color-mix(in srgb, var(--color-green-600) 75%, var(--background))" />
          </linearGradient>
          <linearGradient id={ids.lejana} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="color-mix(in srgb, var(--color-green-500) 28%, var(--background))" /><stop offset="1" stopColor="color-mix(in srgb, var(--color-green-600) 38%, var(--background))" />
          </linearGradient>
          {/* La tierra: honda y cálida cerca, clara y con bruma al fondo */}
          <linearGradient id={ids.suelo} x1="0" x2="0" y1={HZ} y2="640" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="color-mix(in srgb, var(--tierra) 22%, var(--background))" /><stop offset="1" stopColor="color-mix(in srgb, var(--tierra) 55%, var(--background))" />
          </linearGradient>
          <linearGradient id={ids.surco} x1="0" x2="0" y1={HZ} y2="640" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="color-mix(in srgb, var(--tierra) 30%, var(--background))" /><stop offset="1" stopColor="color-mix(in srgb, var(--tierra) 82%, var(--foreground))" />
          </linearGradient>
          <linearGradient id={ids.bruma} x1="0" x2="0" y1={HZ - 30} y2={HZ + 70} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="color-mix(in srgb, var(--agua) 8%, var(--background))" stopOpacity="0" /><stop offset="0.35" stopColor="color-mix(in srgb, var(--agua) 8%, var(--background))" stopOpacity="0.75" /><stop offset="1" stopColor="color-mix(in srgb, var(--agua) 8%, var(--background))" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={ids.manguera} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="color-mix(in srgb, var(--foreground) 70%, var(--agua))" /><stop offset="1" stopColor="color-mix(in srgb, var(--foreground) 45%, var(--agua))" />
          </linearGradient>
        </defs>

        <rect width="800" height={HZ + 2} fill={`url(#${ids.cielo})`} />
        {/* El sol sale del horizonte al entrar, con su halo */}
        <motion.g initial={reduce ? false : { y: 190, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 1.6, ease: [0.22, 1, 0.36, 1] }}>
          <circle cx="640" cy="118" r="92" fill={`url(#${ids.halo})`} />
          <circle cx="640" cy="118" r="38" fill={`url(#${ids.sol})`} />
          <path d="M618 104 Q626 92 640 90" fill="none" stroke="white" strokeOpacity="0.5" strokeWidth="4" strokeLinecap="round" />
        </motion.g>
        {/* Dos colinas: la lejana se pierde en la bruma; la cercana, con el degradado de Hojita */}
        <path d={`M0 ${HZ - 26} C150 ${HZ - 62} 300 ${HZ - 40} 430 ${HZ - 54} S690 ${HZ - 70} 800 ${HZ - 38} L800 ${HZ + 2} L0 ${HZ + 2} Z`} fill={`url(#${ids.lejana})`} />
        <path d={`M0 ${HZ - 8} C140 ${HZ - 36} 260 ${HZ - 16} 380 ${HZ - 28} S620 ${HZ - 42} 800 ${HZ - 12} L800 ${HZ + 2} L0 ${HZ + 2} Z`} fill={`url(#${ids.colina})`} />

        <rect x="0" y={HZ} width="800" height={640 - HZ} fill={`url(#${ids.suelo})`} />
        {/* Los surcos: lomos que se juntan en el punto de fuga, más anchos cerca */}
        {COLUMNAS.map((L) => {
          const [a, b] = [proy(L - 0.2, 1), proy(L + 0.2, 1)]
          return <path key={`s${L}`} d={`M${f1(a[0])} 640 L${f1(b[0])} 640 L${V} ${HZ} Z`} fill={`url(#${ids.surco})`} opacity="0.55" />
        })}
        {/* La línea de riego: la manguera y sus goteros, que se encienden conforme llenas */}
        <path d={`M${f1(proy(LINEA_RIEGO, 0.92)[0])} 640 L${V} ${HZ}`} stroke={`url(#${ids.manguera})`} strokeWidth="3" />
        {GOTEROS.map((D, g) => {
          const [x, y] = proy(LINEA_RIEGO, D)
          const on = riego * GOTEROS.length > g // se encienden de cerca hacia el fondo
          return (
            <motion.circle key={`g${D}`} cx={f1(x)} cy={f1(y)} r={f1(6.5 / D + 1)} initial={false}
              animate={{ fill: on ? 'var(--agua)' : 'color-mix(in srgb, var(--foreground) 35%, var(--background))', scale: on && !reduce ? [1, 1.5, 1] : 1 }}
              transition={{ fill: { duration: 0.3 }, scale: { duration: 1.4, repeat: on ? Infinity : 0, delay: g * 0.1 } }} style={{ transformBox: 'fill-box', originX: 0.5, originY: 0.5 }} />
          )
        })}
        {/* Las matas: de atrás hacia adelante (las cercanas tapan a las lejanas), brotando en ese orden */}
        {[...DISTANCIAS].reverse().map((D, fila) => COLUMNAS.map((L, k) => {
          const [x, y] = proy(L, D)
          if (x < -60 || x > 860) return null
          const s = 1.15 / D
          const lejania = Math.min(1, (D - 1) / 15) // 0 cerca, 1 al fondo
          return (
            <motion.g key={`${D}-${L}`} initial={reduce ? false : { scaleY: 0, opacity: 0 }} animate={{ scaleY: 1, opacity: 1 - lejania * 0.45 }}
              transition={{ delay: 0.25 + fila * 0.07 + Math.abs(L) * 0.015, type: 'spring', stiffness: 160, damping: 14 }}
              style={{ transformBox: 'fill-box', originX: 0.5, originY: 1 }}>
              <motion.g style={{ rotate: viento, transformBox: 'fill-box', originX: 0.5, originY: 1 }}>
                <Mata3 x={x} y={y} s={s} hojas={hojasDe(k + fila)} elote={D < 2.6 && (k + fila) % 2 === 0} ids={ids} />
              </motion.g>
            </motion.g>
          )
        }))}
        {/* La bruma del horizonte: lo lejano se funde con el cielo */}
        <rect x="0" y={HZ - 30} width="800" height="100" fill={`url(#${ids.bruma})`} />
      </svg>
      <div className="absolute top-5 right-5 left-5 lg:top-10 lg:left-10 lg:max-w-[46%]">
        <div className="flex items-center gap-2.5"><Mata className="size-9" /><b className="font-semibold text-xl tracking-tight">SIM<span className="text-primary">DES</span></b></div>
        <motion.div initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2, duration: 0.5 }}>
          <p className="mt-4 font-semibold text-[28px] leading-[1.1] tracking-tight lg:mt-10 lg:text-[46px]">Tu milpa, medida</p>
          <p className="mt-2 max-w-sm text-[15px] text-foreground/75 max-lg:hidden">Marca tu parcela, reparte tus cultivos y calcula tu sistema de riego solar.</p>
        </motion.div>
      </div>
    </section>
  )
}
