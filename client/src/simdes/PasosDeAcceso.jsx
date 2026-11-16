import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeftIcon, CircleAlertIcon, KeyRoundIcon, ShieldCheckIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { Input } from '@/components/coss/input'
import { apiFetch } from '@/lib/apiCliente'
import { avisoOk } from '@/lib/avisos'
import { useAuth } from '@/lib/sesion'

const Aviso = ({ children }) => (
  <AnimatePresence initial={false}>
    {children && (
      <motion.p role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
        className="flex gap-2 overflow-hidden rounded-xl border border-destructive/25 bg-destructive/5 p-2.5 text-destructive-foreground text-sm">
        <CircleAlertIcon className="mt-0.5 size-4 shrink-0" />{children}
      </motion.p>
    )}
  </AnimatePresence>
)

/**
 * El segundo paso del acceso: ya escribiste bien tu contraseña, falta el código de tu app (6 dígitos) o uno de tus
 * códigos de recuperación (los que guardaste al activar el doble factor).
 */
export function PasoCodigo({ desafio, onVolver }) {
  const { segundoFactor } = useAuth()
  const [codigo, setCodigo] = useState('')
  const [error, setError] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const [conRecuperacion, setConRecuperacion] = useState(false)

  const enviar = async (e) => {
    e.preventDefault()
    if (!codigo.trim()) { setError('Escribe el código.'); return }
    setEnviando(true); setError(null)
    const r = await segundoFactor(desafio, codigo)
    // Si sale bien, App.jsx cambia a la app y esto se desmonta.
    if (!r.ok) { setError(r.error); setEnviando(false); if (r.vencio) setTimeout(onVolver, 1800) }
  }
  return (
    <form onSubmit={enviar} noValidate className="grid gap-4 px-6 pt-7 pb-6 sm:px-8">
      <header className="flex flex-col items-center text-center">
        <span className="grid size-11 place-items-center rounded-2xl bg-primary/10 text-primary"><ShieldCheckIcon className="size-5" /></span>
        <h2 className="mt-4 text-balance font-semibold text-lg tracking-tight">Verifica que eres tú</h2>
        <p className="mt-1 text-pretty text-muted-foreground text-sm">
          {conRecuperacion ? 'Escribe uno de tus códigos de recuperación. Cada uno sirve una sola vez.' : 'Escribe el código de 6 dígitos que muestra tu app de verificación.'}
        </p>
      </header>
      <label className="grid gap-1.5">
        <span className="font-medium text-sm">{conRecuperacion ? 'Código de recuperación' : 'Código de tu app'}</span>
        <Input value={codigo} onChange={(e) => { setCodigo(e.target.value); setError(null) }} autoFocus autoComplete="one-time-code" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
          inputMode={conRecuperacion ? 'text' : 'numeric'} maxLength={conRecuperacion ? 20 : 8} placeholder={conRecuperacion ? 'XXXX-XXXX-XXXX' : '000000'} className="text-center font-mono tracking-widest" />
      </label>
      <Aviso>{error}</Aviso>
      <div className="grid gap-2.5">
        <Button type="submit" size="lg" className="w-full" loading={enviando}>Verificar</Button>
        <Button type="button" variant="ghost" className="w-full" onClick={() => { setConRecuperacion((v) => !v); setCodigo(''); setError(null) }}>
          <KeyRoundIcon />{conRecuperacion ? 'Usar el código de mi app' : 'Usar un código de recuperación'}
        </Button>
        <Button type="button" variant="ghost" size="sm" className="w-full" onClick={onVolver}><ArrowLeftIcon />Volver</Button>
      </div>
    </form>
  )
}

/**
 * «Olvidé mi contraseña», sin correo: con un código de recuperación (o el de tu app) pones una contraseña nueva. Si no
 * tienes ninguno, el técnico o el administrador pueden ayudarte.
 */
export function RecuperarClave({ onVolver }) {
  const [usuario, setUsuario] = useState('')
  const [codigo, setCodigo] = useState('')
  const [nueva, setNueva] = useState('')
  const [error, setError] = useState(null)
  const [enviando, setEnviando] = useState(false)

  const enviar = async (e) => {
    e.preventDefault()
    if (!usuario.trim() || !codigo.trim() || !nueva) { setError('Llena los tres campos.'); return }
    if (nueva.length < 8) { setError('La contraseña nueva debe tener al menos 8 caracteres.'); return }
    setEnviando(true); setError(null)
    try {
      await apiFetch('/api/auth/recuperacion/con-codigo', { method: 'POST', body: JSON.stringify({ identificador: usuario.trim(), codigo: codigo.trim(), password_nueva: nueva }) })
      avisoOk('Contraseña actualizada. Ya puedes entrar.')
      onVolver()
    } catch (err) {
      const d = err.data?.detalle?.password_nueva?.[0]
      setError(err.status === 423 ? 'Cuenta bloqueada temporalmente por varios intentos fallidos. Intenta en unos minutos.'
        : err.status === 400 ? (d || 'La contraseña nueva no cumple las reglas.')
          : err.status === 429 ? 'Demasiados intentos. Espera un minuto.' : 'El usuario o el código no son correctos.')
      setEnviando(false)
    }
  }
  return (
    <form onSubmit={enviar} noValidate className="grid gap-4 px-6 pt-7 pb-6 sm:px-8">
      <header className="flex flex-col items-center text-center">
        <span className="grid size-11 place-items-center rounded-2xl bg-primary/10 text-primary"><KeyRoundIcon className="size-5" /></span>
        <h2 className="mt-4 text-balance font-semibold text-lg tracking-tight">Recuperar mi contraseña</h2>
        <p className="mt-1 text-pretty text-muted-foreground text-sm">Con uno de tus códigos de recuperación (o el código de tu app) pones una contraseña nueva. Si no tienes ninguno, pídele ayuda al técnico.</p>
      </header>
      <label className="grid gap-1.5"><span className="font-medium text-sm">Correo o usuario</span>
        <Input value={usuario} onChange={(e) => { setUsuario(e.target.value); setError(null) }} autoComplete="username" autoCapitalize="none" maxLength={150} />
      </label>
      <label className="grid gap-1.5"><span className="font-medium text-sm">Código de recuperación o de tu app</span>
        <Input value={codigo} onChange={(e) => { setCodigo(e.target.value); setError(null) }} autoComplete="one-time-code" autoCapitalize="characters" autoCorrect="off" spellCheck={false} maxLength={20} placeholder="XXXX-XXXX-XXXX" className="font-mono tracking-wider" />
      </label>
      <label className="grid gap-1.5"><span className="font-medium text-sm">Contraseña nueva</span>
        <Input type="password" value={nueva} onChange={(e) => { setNueva(e.target.value); setError(null) }} autoComplete="new-password" maxLength={128} />
      </label>
      <Aviso>{error}</Aviso>
      <div className="grid gap-2.5">
        <Button type="submit" size="lg" className="w-full" loading={enviando}>Cambiar mi contraseña</Button>
        <Button type="button" variant="ghost" size="sm" className="w-full" onClick={onVolver}><ArrowLeftIcon />Volver a entrar</Button>
      </div>
    </form>
  )
}
