import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'motion/react'
import { EyeIcon, EyeOffIcon, Trash2Icon, XIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { Input } from '@/components/coss/input'
import { Label } from '@/components/coss/label'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { LiquidSwitch } from '@/components/devl/liquid-switch'
import { apiFetch } from '@/lib/apiCliente'
import { avisoError, avisoOk } from '@/lib/avisos'
import { confirmar } from '@/lib/confirmar'
import { ROLES } from '@/lib/sesion'
import { Hoja } from '@/simdes/Ficha'
import { cn } from '@/lib/utils'
import { resortes } from '@/lib/resortes'

const NIVEL_ADMIN = 80
// Lo que se puede asignar desde aquí. `invitado` no: es una sesión sin cuenta.
const rolesAsignables = (nivel) => ['agricultor', 'tecnico', 'lectura', ...(nivel >= NIVEL_ADMIN ? ['admin'] : [])]
const CAMPOS = [
  ['nombre', 'Nombre', { autoComplete: 'off', maxLength: 150 }],
  ['apellido_paterno', 'Apellido paterno', { maxLength: 100 }],
  ['apellido_materno', 'Apellido materno', { maxLength: 100 }],
  ['email', 'Correo', { type: 'email', maxLength: 254 }],
]
const EXTRA = [['telefono', 'Teléfono', { type: 'tel', maxLength: 20 }], ['organizacion', 'Organización', { maxLength: 200 }]]
const fechaLarga = (iso) => (iso ? new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : 'Nunca')

/**
 * La ficha de una cuenta, en una hoja a la derecha (en el teléfono, la Hoja común
 * de simdes/Ficha, por portal al body). `usuario` null = alta nueva. Con las rutas de
 * /api/auth/admin/usuarios: POST (alta con rol), PATCH /<id> (datos y rol),
 * PATCH /<id>/activo, DELETE /<id>.
 * Un invitado no se edita: solo se ve y se elimina (lo mismo exige el servidor).
 */
export function FichaUsuario({ usuario, nivel, movil, onCerrar, onCambio, onActivo }) {
  const nuevo = !usuario
  const invitado = usuario?.es_invitado
  const inicial = {
    nombre: usuario?.nombre ?? '', apellido_paterno: usuario?.apellido_paterno ?? '', apellido_materno: usuario?.apellido_materno ?? '',
    email: usuario?.email ?? '', telefono: usuario?.telefono ?? '', organizacion: usuario?.organizacion ?? '',
    rol: usuario?.rol && usuario.rol !== 'sin_rol' ? usuario.rol : (nuevo ? 'agricultor' : ''), password: '',
  }
  // Sin rol, se propone Agricultor (se asigna al guardar).
  const [f, setF] = useState({ ...inicial, rol: inicial.rol || 'agricultor' })
  const [errores, setErrores] = useState({})
  const [guardando, setGuardando] = useState(false)
  const [ver, setVer] = useState(false)
  const set = (k) => (e) => { setErrores((x) => ({ ...x, [k]: null })); setF((x) => ({ ...x, [k]: e.target ? e.target.value : e })) }
  // En el teléfono la Hoja tiene su propia salida: se cierra primero y hasta que terminó
  // de irse se avisa a quien la abrió (si no, desaparecería de golpe).
  const [abierta, setAbierta] = useState(true)
  const cerrar = () => { if (!movil) { onCerrar(); return } setAbierta(false); setTimeout(onCerrar, 320) }
  useEffect(() => {
    // Si hay una confirmación abierta, Escape es suyo (no cierra también la ficha).
    // En el teléfono lo escucha la Hoja.
    if (movil) return undefined
    const esc = (e) => { if (e.key === 'Escape' && !document.querySelector('[data-confirmar]')) onCerrar() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [movil, onCerrar])

  // Un admin solo lo toca otro admin (el servidor lo vuelve a comprobar).
  const intocable = !nuevo && ['admin', 'superadmin'].includes(usuario.rol) && nivel < NIVEL_ADMIN
  const roles = rolesAsignables(nivel)
  const cambios = Object.fromEntries(Object.entries(f).filter(([k, v]) => k !== 'password' && v !== inicial[k]).map(([k, v]) => [k, v.trim?.() === '' && k !== 'nombre' && k !== 'email' ? null : v.trim?.() ?? v]))
  const hayCambios = nuevo || Object.keys(cambios).length > 0

  const guardar = async (e) => {
    e.preventDefault()
    if (!f.rol) { setErrores({ rol: 'Elige un rol.' }); return }
    // Siempre se confirma, enseñando exactamente qué cambia (antes → después).
    const etiqueta = { ...Object.fromEntries([...CAMPOS, ...EXTRA].map(([k, l]) => [k, l])), rol: 'Rol' }
    const leer = (k, v) => (k === 'rol' ? (ROLES[v]?.label ?? 'Sin rol') : v)
    const lista = nuevo
      ? ['nombre', 'apellido_paterno', 'apellido_materno', 'email', 'rol'].filter((k) => f[k]).map((k) => ({ etiqueta: etiqueta[k], despues: leer(k, f[k]) }))
      : Object.keys(cambios).map((k) => ({ etiqueta: etiqueta[k], antes: leer(k, inicial[k]), despues: leer(k, cambios[k]) }))
    const sube = ['tecnico', 'admin'].includes(f.rol) && f.rol !== inicial.rol
    const ok = await confirmar({
      titulo: nuevo ? `¿Crear la cuenta de ${f.nombre.trim()}?` : '¿Guardar los cambios?',
      descripcion: sube ? `Como ${ROLES[f.rol].label.toLowerCase()} podrá entrar al panel: ver y cambiar cuentas y catálogo.` : nuevo ? 'Podrá entrar con su correo y la contraseña que escribiste.' : undefined,
      confirmar: nuevo ? 'Crear cuenta' : 'Guardar', riesgo: sube ? 'alto' : 'medio', cambios: lista,
    })
    if (!ok) return
    setGuardando(true)
    try {
      if (nuevo) {
        const cuerpo = { ...Object.fromEntries(Object.entries(f).filter(([k]) => !EXTRA.some(([e2]) => e2 === k))), apellido_paterno: f.apellido_paterno || null, apellido_materno: f.apellido_materno || null }
        await apiFetch('/api/auth/admin/usuarios', { method: 'POST', body: JSON.stringify(cuerpo) })
        avisoOk(`Cuenta de ${f.nombre} creada.`, { descripcion: 'Comparte la contraseña por un medio seguro; podrá cambiarla en Mi perfil.' })
      } else {
        await apiFetch(`/api/auth/admin/usuarios/${usuario.id}`, { method: 'PATCH', body: JSON.stringify(cambios) })
        avisoOk('Cambios guardados.')
      }
      onCambio()
      cerrar()
    } catch (err) {
      const d = err?.data?.detalle
      if (d && typeof d === 'object') setErrores(Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])))
      avisoError(err, 'No se pudo guardar.')
    } finally { setGuardando(false) }
  }

  const eliminar = async () => {
    const ok = await confirmar({
      titulo: invitado ? '¿Mandar esta sesión sin cuenta a la papelera?' : `¿Mandar a ${usuario.nombreVisible ?? usuario.email} a la papelera?`,
      descripcion: 'Deja de poder entrar y sale de la lista. Desde la papelera se restaura o se borra para siempre.',
      confirmar: 'A la papelera', riesgo: 'medio',
      cambios: [{ etiqueta: 'Cuenta', antes: 'En la lista', despues: 'En la papelera' }],
    })
    if (!ok) return
    try {
      await apiFetch(`/api/auth/admin/usuarios/${usuario.id}`, { method: 'DELETE' })
      avisoOk('Se fue a la papelera.')
      onCambio()
      cerrar()
    } catch (err) { avisoError(err, 'No se pudo eliminar.') }
  }

  const campo = ([k, label, props]) => (
    <div key={k} className="grid gap-1.5">
      <Label htmlFor={`fu-${k}`} className="text-muted-foreground text-xs">{label}</Label>
      <Input id={`fu-${k}`} value={f[k]} onChange={set(k)} disabled={invitado || intocable} aria-invalid={Boolean(errores[k])} required={k === 'nombre' || k === 'email'} {...props} />
      {errores[k] && <small className="text-destructive-foreground text-xs">{errores[k]}</small>}
    </div>
  )

  const dato = (dt, dd) => <div key={dt}><dt className="text-muted-foreground">{dt}</dt><dd className="mt-0.5 font-medium">{dd}</dd></div>
  // El cuerpo y los botones son los mismos en el teléfono y en el escritorio; solo cambia
  // la caja que los lleva (la Hoja común, o el panel al lado del contenido).
  const cuerpo = (
    <>
      {!nuevo && (
        // auto-fit: con la letra grande del sistema dos columnas no caben en el teléfono y bajan solas a una.
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-3 rounded-xl bg-muted/50 p-3 text-xs">
          {invitado && dato('Quién es', `Sesión sin cuenta #${usuario.id}`)}
          {dato('Último acceso', fechaLarga(usuario.ultimo_login))}
          {dato(invitado ? 'Empezó' : 'Alta', fechaLarga(usuario.created_at))}
          {dato('Municipio', usuario.municipio ?? 'Sin municipio')}
          {!invitado && (
            <div className="flex items-center justify-between gap-2"><dt className="text-muted-foreground">Cuenta activa</dt>
              <dd><LiquidSwitch size="sm" aria-label="Cuenta activa" checked={usuario.activo} disabled={intocable} onCheckedChange={(v) => onActivo(usuario, v)} /></dd></div>
          )}
        </dl>
      )}

      {invitado ? (
        <p className="text-muted-foreground text-sm">Una sesión sin cuenta no tiene datos ni rol que editar: caduca sola. Si estorba, se puede eliminar.</p>
      ) : (
        <>
          {intocable && <p className="rounded-xl bg-warning/12 p-3 text-sm text-warning-foreground">Solo un administrador puede cambiar una cuenta de administrador.</p>}
          <fieldset className="grid gap-1.5" disabled={intocable}>
            <legend className="mb-1.5 text-muted-foreground text-xs">Rol</legend>
            {!nuevo && !inicial.rol && <p className="mb-1 text-warning-foreground text-xs">Esta cuenta no tenía rol: al guardar queda como {ROLES[f.rol]?.label ?? f.rol}.</p>}
            <LiquidSegments size="sm" fullWidth aria-label="Rol" value={f.rol || null} onValueChange={(v) => { setErrores((x) => ({ ...x, rol: null })); setF((x) => ({ ...x, rol: v })) }}
              options={roles.map((r) => ({ value: r, label: ROLES[r]?.label ?? r }))} />
            {errores.rol && <small className="text-destructive-foreground text-xs">{errores.rol}</small>}
          </fieldset>
          <div className="grid gap-3 @container sm:grid-cols-2">
            {CAMPOS.map((c) => (c[0] === 'nombre' || c[0] === 'email' ? <div key={c[0]} className="sm:col-span-2">{campo(c)}</div> : campo(c)))}
            {!nuevo && EXTRA.map(campo)}
          </div>
          {nuevo && (
            <div className="grid gap-1.5">
              <Label htmlFor="fu-password" className="text-muted-foreground text-xs">Contraseña (mínimo 8)</Label>
              <div className="relative">
                <Input id="fu-password" type={ver ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={128} required value={f.password} onChange={set('password')} aria-invalid={Boolean(errores.password)} className="pe-10" />
                <button type="button" aria-label={ver ? 'Ocultar' : 'Mostrar'} onClick={() => setVer((v) => !v)} className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted-foreground hover:text-foreground [&_svg]:size-4">{ver ? <EyeOffIcon /> : <EyeIcon />}</button>
              </div>
              {errores.password && <small className="text-destructive-foreground text-xs">{errores.password}</small>}
            </div>
          )}
        </>
      )}
    </>
  )
  // Guardar va por el botón (no por `type="submit"`): en el teléfono el pie de la Hoja
  // vive FUERA del formulario. Enter sigue guardando, por el onSubmit del formulario.
  const acciones = (
    <>
      {!nuevo && !intocable && <Button type="button" variant="destructive-outline" className="me-auto" onClick={eliminar}><Trash2Icon />A la papelera</Button>}
      <Button type="button" variant="ghost" onClick={cerrar}>{invitado ? 'Cerrar' : 'Cancelar'}</Button>
      {/* Como el pie del catálogo: el de guardar siempre se puede tocar. Apagado hasta tocar un
          campo parecía un botón muerto, y la pantalla no explicaba por qué. */}
      {!invitado && !intocable && <Button type="button" loading={guardando} onClick={guardar}>{nuevo ? 'Crear cuenta' : 'Guardar'}</Button>}
    </>
  )

  // El teléfono: la misma hoja que el catálogo y los candidatos. Va por portal al body, así
  // que ni la cabecera de la app ni el Dock se le encima (antes se pintaba dentro de la
  // pantalla: el nombre quedaba debajo de la cabecera y los botones debajo del Dock).
  if (movil) {
    return (
      <Hoja abierta={abierta} onCerrar={cerrar} pie={acciones}
        titulo={nuevo ? 'Nueva cuenta' : (usuario.nombreVisible ?? usuario.email)}
        nota={nuevo ? 'Entra con su correo y esta contraseña' : invitado ? 'Sesión sin cuenta, sin datos que editar' : usuario.email}>
        <form onSubmit={guardar} className="grid grid-cols-[minmax(0,1fr)] content-start gap-5">{cuerpo}</form>
      </Hoja>
    )
  }

  const capa = document.getElementById('capa-hoja')
  const hoja = (
    <motion.div className="pointer-events-auto absolute inset-0 z-30">
      <motion.div className="absolute inset-0 bg-black/20" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onCerrar} />
      <motion.form onSubmit={guardar} role="dialog" aria-modal="true" aria-label={nuevo ? 'Nueva cuenta' : 'Ficha de la cuenta'}
        initial={{ x: '104%' }} animate={{ x: 0 }} exit={{ x: '104%' }} transition={resortes.asienta}
        className="absolute inset-y-3 right-3 flex w-[min(440px,calc(100%-24px))] flex-col overflow-hidden rounded-[20px] border bg-background shadow-xl">
        <header className="flex items-start gap-3 border-b p-4">
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-medium">{nuevo ? 'Nueva cuenta' : (usuario.nombreVisible ?? usuario.email)}</h2>
            <p className="truncate text-muted-foreground text-xs">{nuevo ? 'Entra con su correo y esta contraseña' : invitado ? 'Sesión sin cuenta' : usuario.email}</p>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label="Cerrar" onClick={onCerrar}><XIcon /></Button>
        </header>
        <div className="grid flex-1 content-start gap-5 overflow-y-auto overflow-x-hidden p-4">{cuerpo}</div>
        {/* Mismo pie que la hoja del catálogo: pegado abajo, con su línea y los botones a la derecha. */}
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t px-5 pt-3 pb-4">{acciones}</footer>
      </motion.form>
    </motion.div>
  )
  return capa ? createPortal(hoja, capa) : hoja
}
