import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useAnimationControls, useReducedMotion, useSpring } from 'motion/react'
import { ArrowLeftIcon, CircleAlertIcon, EyeIcon, EyeOffIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { Input } from '@/components/coss/input'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/coss/input-group'
import { DropletButton } from '@/components/devl/droplet-button'
import { LiquidCheckbox } from '@/components/devl/liquid-checkbox'
import { Hojita } from '@/simdes/Hojita'
import { Mata } from '@/simdes/Marca'
import { avisoOk } from '@/utils/avisos'
import { useAuth } from '@/context/AuthContext'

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
  const esClave = (el) => el?.type === 'password' || el?.autocomplete === 'current-password' || el?.autocomplete === 'new-password'
  return (
    <div className="sd h-full overflow-y-auto overscroll-contain bg-background">
      <div className="grid min-h-full lg:grid-cols-[minmax(0,1.15fr)_minmax(440px,1fr)]">
        <Milpa riego={riego} />
        <div className="relative grid place-items-center px-4 pt-6 pb-8 lg:min-h-dvh lg:px-10 lg:pt-14 lg:pb-4">
          <div ref={caja} className={`relative -mt-10 w-full transition-[max-width] duration-300 ease-out lg:mt-0 ${registro ? 'max-w-[400px] lg:max-w-[540px]' : 'max-w-[400px]'}`}
            onFocus={(e) => { setCampo(esClave(e.target) ? 'clave' : e.target.tagName === 'INPUT' ? 'usuario' : null); leer() }}
            onBlur={() => { setCampo(null); setMirar(null) }} onInput={leer}>
            <div className="pointer-events-none absolute -top-[48px] right-8 z-10">
              <div className="pointer-events-auto"><Hojita ref={hojita} tam={66} animo={campo ? 'contento' : 'saludo'} tapada={campo === 'clave'} mirar={mirar} sombra={false} onClick={() => {}} /></div>
            </div>
            {/* La tarjeta cambia de alto (y de ancho, arriba): se anima, no salta. */}
            <motion.div initial={false} animate={{ height: alto }} transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 38 }} className="overflow-hidden rounded-2xl">
            <div ref={contenido}>
            <AnimatePresence mode="wait" initial={false}>
              {registro ? (
                <motion.div key="registro" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ type: 'spring', stiffness: 380, damping: 34 }}>
                  <TarjetaRegistro onVolver={onVolver} />
                </motion.div>
              ) : (
                <motion.div key="entrar" initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24 }} transition={{ type: 'spring', stiffness: 380, damping: 34 }}>
                  <TarjetaEntrar onRegistro={onRegistro} />
                </motion.div>
              )}
            </AnimatePresence>
            </div>
            </motion.div>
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
function TarjetaEntrar({ onRegistro }) {
  const { iniciarSesion, entrarComoInvitado } = useAuth()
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
    avisoOk('Sesión cerrada.')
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

  // Entrar sin cuenta abre una sesión de verdad (POST /api/auth/invitado): puede
  // tardar y puede fallar. Sin el servicio se entra en modo mirar y se dice por qué.
  const sinCuenta = async () => {
    setError(null)
    setEnviando(true)
    try {
      const puedeDimensionar = await entrarComoInvitado()
      if (!puedeDimensionar) fallar('Por ahora solo puedes mirar: el servicio para calcular sin cuenta no está disponible. Inténtalo más tarde o entra con tu cuenta.')
    } catch (err) {
      fallar(err?.message || 'No se pudo entrar. Inténtalo de nuevo.')
    } finally {
      setEnviando(false)
    }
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
          <Button type="button" size="lg" variant="outline" className="w-full" disabled={enviando} onClick={sinCuenta}>Entrar sin cuenta</Button>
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
    if (!acepta) return setError('Para crear una cuenta hay que aceptar el uso de tus datos. Si prefieres no hacerlo, puedes entrar sin cuenta: verás el mapa y podrás medir, solo que nada se guardará.')
    setEnviando(true)
    const r = await registrarse(f.nombre, f.paterno, f.materno, f.correo, f.clave, acepta)
    // Si sale bien no se apaga `enviando`: App.jsx cambia a la app y esto se desmonta.
    if (!r.ok) { setError(r.error); setEnviando(false) }
  }
  const campo = (k, label, props) => (
    <label className="grid gap-1.5">
      <span className="font-medium text-sm">{label}</span>
      <Input value={f[k]} onChange={set(k)} {...props} />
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
          <div className="relative sm:col-span-2 lg:col-span-1">
            {campo('clave', 'Contraseña', { type: ver ? 'text' : 'password', placeholder: 'Mínimo 8 caracteres', autoComplete: 'new-password', maxLength: 128 })}
            <button type="button" onClick={() => setVer((v) => !v)} aria-label={ver ? 'Ocultar contraseñas' : 'Mostrar contraseñas'} className="absolute top-8 right-1.5 grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent">{ver ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}</button>
            {f.clave && <div className="mt-1.5 flex gap-1">{[1, 2, 3, 4].map((k) => <motion.span key={k} className="h-1 flex-1 rounded-full" animate={{ backgroundColor: k <= fuerza ? ['var(--color-destructive)', 'var(--color-warning)', 'var(--color-oro)', 'var(--color-success)'][fuerza - 1] : 'var(--color-muted)' }} />)}</div>}
          </div>
          <div className="sm:col-span-2 lg:col-span-1">{campo('repetir', 'Repite la contraseña', { type: ver ? 'text' : 'password', placeholder: 'La misma de arriba', autoComplete: 'new-password', maxLength: 128 })}</div>
        </div>
        <LiquidCheckbox checked={acepta} onCheckedChange={(v) => { setAcepta(v); setError(null) }} label="Acepto que se guarden mis parcelas y mis datos de contacto para calcular mis propuestas de riego" />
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

/** La milpa: el sol que sale, las matas que brotan y se mecen, y la línea de riego del surco. */
function Milpa({ riego }) {
  const reduce = useReducedMotion()
  const viento = useSpring(0, { stiffness: 60, damping: 12 })
  const HZ = 330, V = 470
  const base = (k) => -330 + k * 150
  const punto = (k, f) => [V + (base(k) - V) * (0.03 + 0.97 * f ** 1.6), HZ + 310 * f ** 1.6]
  const surco = (k) => { const [x0, y0] = punto(k, 1), [x1, y1] = punto(k, 0); return `M${x0} ${y0} L${x1} ${y1}` }
  const GOTEROS = 9
  return (
    <section aria-label="Una milpa con su línea de riego" className="relative h-[46vh] min-h-[330px] overflow-hidden lg:sticky lg:top-0 lg:h-dvh lg:min-h-0 lg:self-start"
      style={{ background: 'color-mix(in srgb, var(--color-agua) 14%, var(--color-background))' }}
      onPointerMove={(e) => { if (reduce) return; const r = e.currentTarget.getBoundingClientRect(); viento.set(((e.clientX - r.left) / r.width - 0.5) * 14) }}
      onPointerLeave={() => viento.set(0)}>
      <svg viewBox="0 0 800 640" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 size-full" aria-hidden="true">
        {/* El sol sale del horizonte al entrar */}
        <motion.circle cx="640" r="34" fill="var(--color-oro)" initial={reduce ? false : { cy: HZ + 20, opacity: 0 }} animate={{ cy: 130, opacity: 1 }} transition={{ duration: 1.6, ease: [0.22, 1, 0.36, 1] }} />
        <path d={`M0 ${HZ - 8} C140 ${HZ - 40} 260 ${HZ - 18} 380 ${HZ - 30} S620 ${HZ - 44} 800 ${HZ - 14} L800 ${HZ + 2} L0 ${HZ + 2} Z`} fill="color-mix(in srgb, var(--color-primary) 45%, var(--color-background))" />
        <rect x="0" y={HZ} width="800" height={640 - HZ} fill="color-mix(in srgb, var(--color-tierra) 26%, var(--color-background))" />
        {Array.from({ length: 10 }, (_, k) => <path key={k} d={surco(k)} stroke="color-mix(in srgb, var(--color-tierra) 55%, var(--color-background))" strokeWidth="3" />)}
        {/* La línea de riego: la manguera y sus goteros, que se encienden conforme llenas */}
        <path d={surco(3)} stroke="color-mix(in srgb, var(--color-foreground) 55%, var(--color-agua))" strokeWidth="2.5" />
        {Array.from({ length: GOTEROS }, (_, g) => {
          const f = 1 - (g + 0.5) / GOTEROS, [x, y] = punto(3, f), on = riego * GOTEROS > g
          return (
            <motion.circle key={g} cx={x} cy={y} initial={false} r={2 + f * 5}
              animate={{ fill: on ? 'var(--color-agua)' : 'color-mix(in srgb, var(--color-foreground) 35%, var(--color-background))', scale: on && !reduce ? [1, 1.6, 1] : 1 }}
              transition={{ fill: { duration: 0.3 }, scale: { duration: 1.4, repeat: on ? Infinity : 0, delay: g * 0.12 } }} style={{ transformBox: 'fill-box', originX: 0.5, originY: 0.5 }} />
          )
        })}
        {/* Las matas brotan de atrás hacia adelante y se mecen con el puntero */}
        {Array.from({ length: 6 }, (_, j) => Array.from({ length: 10 }, (_, k) => {
          const f = (j + 1.4) / 7, [x, y] = punto(k, f), h = 6 + 52 * f ** 1.6
          return (
            <motion.g key={`${j}-${k}`} initial={reduce ? false : { scaleY: 0, opacity: 0 }} animate={{ scaleY: 1, opacity: 1 }}
              transition={{ delay: 0.3 + j * 0.12 + Math.abs(k - 4.5) * 0.03, type: 'spring', stiffness: 160, damping: 14 }}
              style={{ transformBox: 'fill-box', originX: 0.5, originY: 1 }}>
              <motion.g style={{ rotate: viento, transformBox: 'fill-box', originX: 0.5, originY: 1 }}>
                <path d={`M${x} ${y} L${x} ${y - h}`} stroke="var(--color-primary)" strokeWidth={1 + h / 28} strokeLinecap="round" />
                <path d={`M${x} ${y - h * 0.55} q${h * 0.28} ${-h * 0.18} ${h * 0.42} ${-h * 0.05} M${x} ${y - h * 0.78} q${-h * 0.26} ${-h * 0.16} ${-h * 0.4} ${-h * 0.04}`} stroke="var(--color-primary)" strokeWidth={0.8 + h / 46} fill="none" strokeLinecap="round" />
                {j >= 3 && <path d={`M${x} ${y - h} l${-h * 0.06} ${-h * 0.12} M${x} ${y - h} l0 ${-h * 0.14} M${x} ${y - h} l${h * 0.06} ${-h * 0.12}`} stroke="var(--color-oro)" strokeWidth={0.8 + h / 60} strokeLinecap="round" />}
              </motion.g>
            </motion.g>
          )
        }))}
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
