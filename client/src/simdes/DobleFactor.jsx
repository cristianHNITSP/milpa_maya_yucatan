import { useCallback, useEffect, useState } from 'react'
import { CheckIcon, CopyIcon, DownloadIcon, KeyRoundIcon, ShieldCheckIcon, ShieldOffIcon, SmartphoneIcon } from 'lucide-react'
import QRCode from 'qrcode'
import { Button } from '@/components/coss/button'
import { Input } from '@/components/coss/input'
import { Tarjeta } from '@/simdes/Tarjeta'
import { Hoja } from '@/simdes/Ficha'
import { apiFetch } from '@/lib/apiCliente'
import { avisoError, avisoOk } from '@/lib/avisos'
import { cn } from '@/lib/utils'

const post = (ruta, cuerpo) => apiFetch(`/api/auth/${ruta}`, { method: 'POST', body: JSON.stringify(cuerpo) })
const textoDeError = (err, porOmision) => (err.status === 403 ? 'La contraseña no es correcta.' : err.status === 401 ? 'Ese código no es correcto.' : err.status === 423 ? 'Demasiados intentos. Espera unos minutos.' : porOmision)

function Codigos({ codigos }) {
  const texto = `Códigos de recuperación de SIMDES\nCada uno sirve una sola vez. Guárdalos donde no se pierdan.\n\n${codigos.join('\n')}\n`
  const copiar = async () => { try { await navigator.clipboard.writeText(codigos.join('\n')); avisoOk('Códigos copiados.') } catch { avisoError(null, 'No se pudo copiar. Selecciónalos y cópialos a mano.') } }
  const descargar = () => {
    const url = URL.createObjectURL(new Blob([texto], { type: 'text/plain' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: 'codigos-de-recuperacion-simdes.txt' })
    a.click(); URL.revokeObjectURL(url)
  }
  return (
    <div className="grid gap-3">
      <ul className="grid grid-cols-2 gap-2 rounded-2xl border bg-muted/40 p-3 font-mono text-sm tracking-wider">
        {codigos.map((c) => <li key={c} className="select-all text-center">{c}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={copiar}><CopyIcon />Copiar</Button>
        <Button variant="outline" size="sm" onClick={descargar}><DownloadIcon />Descargar</Button>
      </div>
      <p className="text-pretty text-muted-foreground text-xs">Si pierdes tu teléfono, con uno de estos códigos entras o cambias tu contraseña. Cada uno vale una sola vez y no se pueden volver a ver.</p>
    </div>
  )
}

/** Mi perfil → Doble factor: la app de verificación (TOTP) y los códigos de recuperación. Sin correo ni servicios externos. */
export function DobleFactor({ className }) {
  const [estado, setEstado] = useState(null) // { totp_activo, codigos_disponibles }
  const [flujo, setFlujo] = useState(null) // 'activar' | 'desactivar' | 'codigos'
  const [paso, setPaso] = useState('clave') // clave -> escanear -> codigos
  const [clave, setClave] = useState('')
  const [codigo, setCodigo] = useState('')
  const [alta, setAlta] = useState(null) // { secreto, otpauth_uri, qr }
  const [codigos, setCodigos] = useState(null)
  const [error, setError] = useState(null)
  const [trabajando, setTrabajando] = useState(false)

  const cargar = useCallback(() => apiFetch('/api/auth/2fa').then(setEstado).catch(() => setEstado({ totp_activo: false, codigos_disponibles: 0, fallo: true })), [])
  useEffect(() => { cargar() }, [cargar])

  const cerrar = () => { setFlujo(null); setPaso('clave'); setClave(''); setCodigo(''); setAlta(null); setCodigos(null); setError(null); cargar() }
  const abrir = (f) => { setFlujo(f); setPaso('clave'); setError(null) }

  const correr = async (fn) => { setTrabajando(true); setError(null); try { await fn() } catch (err) { setError(textoDeError(err, 'No se pudo completar. Inténtalo de nuevo.')) } finally { setTrabajando(false) } }

  const iniciarAlta = () => correr(async () => {
    const r = await post('2fa/totp/iniciar', { password: clave })
    setAlta({ ...r, qr: await QRCode.toString(r.otpauth_uri, { type: 'svg', margin: 1, width: 192, color: { dark: '#17201A', light: '#FFFFFF' } }) })
    setClave(''); setPaso('escanear')
  })
  const confirmarAlta = () => correr(async () => { const r = await post('2fa/totp/activar', { codigo }); setCodigos(r.codigos); setPaso('codigos') })
  const nuevosCodigos = () => correr(async () => { const r = await post('2fa/codigos', { password: clave }); setCodigos(r.codigos); setClave(''); setPaso('codigos') })
  const desactivar = () => correr(async () => { await post('2fa/totp/desactivar', { password: clave, codigo }); avisoOk('Doble factor desactivado.'); cerrar() })

  const activo = estado?.totp_activo
  const pocos = estado && estado.codigos_disponibles < 3
  const titulos = { activar: 'Activar el doble factor', desactivar: 'Desactivar el doble factor', codigos: 'Códigos de recuperación nuevos' }
  const pidePassword = (accion, etiqueta) => (
    <div className="grid gap-3">
      <label className="grid gap-1.5"><span className="font-medium text-sm">Tu contraseña</span>
        <Input type="password" value={clave} onChange={(e) => { setClave(e.target.value); setError(null) }} autoComplete="current-password" autoFocus />
      </label>
      {flujo === 'desactivar' && (
        <label className="grid gap-1.5"><span className="font-medium text-sm">Código de tu app o de recuperación</span>
          <Input value={codigo} onChange={(e) => { setCodigo(e.target.value); setError(null) }} autoComplete="one-time-code" autoCapitalize="characters" className="font-mono tracking-wider" maxLength={20} />
        </label>
      )}
      <Button loading={trabajando} disabled={!clave || (flujo === 'desactivar' && !codigo)} onClick={accion}>{etiqueta}</Button>
    </div>
  )

  return (
    <Tarjeta i={5} className={className} titulo="Doble factor"
      nota={activo ? 'Para entrar hace falta tu contraseña y el código de tu app.' : 'Una capa más: además de la contraseña, un código de tu teléfono. Sin correo ni servicios externos.'}>
      {estado == null ? <p className="text-muted-foreground text-sm">Revisando…</p> : (
        <div className="grid gap-3">
          <p className={cn('flex items-center gap-2 font-medium text-sm', activo ? 'text-success-foreground' : 'text-muted-foreground')}>
            {activo ? <ShieldCheckIcon className="size-4" /> : <ShieldOffIcon className="size-4" />}{activo ? 'Activo' : 'No está activo'}
          </p>
          <p className={cn('text-sm', pocos ? 'text-warning-foreground' : 'text-muted-foreground')}>
            {estado.codigos_disponibles > 0 ? `Te quedan ${estado.codigos_disponibles} códigos de recuperación sin usar.` : 'No tienes códigos de recuperación.'}
            {pocos && ' Genera unos nuevos para no quedarte fuera de tu cuenta.'}
          </p>
          <div className="flex flex-wrap gap-2">
            {!activo && <Button size="sm" onClick={() => abrir('activar')}><SmartphoneIcon />Activar</Button>}
            <Button size="sm" variant="outline" onClick={() => abrir('codigos')}><KeyRoundIcon />{estado.codigos_disponibles > 0 ? 'Códigos nuevos' : 'Crear códigos de recuperación'}</Button>
            {activo && <Button size="sm" variant="destructive-outline" onClick={() => abrir('desactivar')}>Desactivar</Button>}
          </div>
        </div>
      )}

      <Hoja abierta={flujo != null} onCerrar={cerrar} titulo={titulos[flujo] ?? ''}>
        <div className="grid gap-4 pb-2">
          {paso === 'clave' && flujo === 'activar' && pidePassword(iniciarAlta, 'Continuar')}
          {paso === 'clave' && flujo === 'codigos' && <>
            <p className="text-pretty text-muted-foreground text-sm">Los códigos anteriores dejarán de valer. Escribe tu contraseña para crear un juego nuevo.</p>{pidePassword(nuevosCodigos, 'Crear códigos')}
          </>}
          {paso === 'clave' && flujo === 'desactivar' && pidePassword(desactivar, 'Desactivar')}

          {paso === 'escanear' && alta && (
            <div className="grid gap-4">
              <ol className="grid list-decimal gap-1 ps-5 text-pretty text-muted-foreground text-sm">
                <li>Abre tu app de verificación (Contraseñas de Apple, Google Authenticator, Aegis, Authy…).</li>
                <li>Escanea el cuadro, o pulsa «Abrir en mi app» si estás en el mismo teléfono.</li>
                <li>Escribe aquí el código de 6 dígitos que te muestre.</li>
              </ol>
              <div className="mx-auto w-48 overflow-hidden rounded-2xl border bg-white p-1" dangerouslySetInnerHTML={{ __html: alta.qr }} aria-label="Código QR para tu app de verificación" role="img" />
              <div className="grid gap-1 text-center">
                <a href={alta.otpauth_uri} className="font-medium text-primary text-sm underline-offset-4 hover:underline">Abrir en mi app</a>
                <p className="text-muted-foreground text-xs">¿No puedes escanear? Escribe esta clave a mano:</p>
                <code className="select-all break-all rounded-lg bg-muted/60 px-2 py-1.5 font-mono text-xs tracking-wider">{alta.secreto.match(/.{1,4}/g).join(' ')}</code>
              </div>
              <label className="grid gap-1.5"><span className="font-medium text-sm">Código de 6 dígitos</span>
                <Input value={codigo} onChange={(e) => { setCodigo(e.target.value); setError(null) }} inputMode="numeric" autoComplete="one-time-code" maxLength={8} placeholder="000000" className="text-center font-mono tracking-widest" />
              </label>
              <Button loading={trabajando} disabled={codigo.replace(/\D/g, '').length !== 6} onClick={confirmarAlta}>Confirmar y activar</Button>
            </div>
          )}

          {paso === 'codigos' && codigos && (
            <div className="grid gap-4">
              <p className="flex items-center gap-2 font-medium text-sm"><CheckIcon className="size-4 text-success-foreground" />{flujo === 'activar' ? 'Listo, el doble factor está activo.' : 'Códigos nuevos listos.'} Guarda estos códigos ahora:</p>
              <Codigos codigos={codigos} />
              <Button onClick={cerrar}>Ya los guardé</Button>
            </div>
          )}
          {error && <p role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 p-2.5 text-destructive-foreground text-sm">{error}</p>}
        </div>
      </Hoja>
    </Tarjeta>
  )
}
