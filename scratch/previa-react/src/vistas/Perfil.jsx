import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { AtSignIcon, ShieldCheckIcon, UserRoundIcon, CameraIcon, CheckIcon, EyeIcon, EyeOffIcon, LaptopIcon, LockIcon, SmartphoneIcon, TabletIcon } from 'lucide-react'
import { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from '@/components/coss/alert-dialog'
import { Button } from '@/components/coss/button'
import { Input } from '@/components/coss/input'
import { UploadCloud } from '@/components/devl/upload-cloud'
import { Label } from '@/components/coss/label'
import { DropletButton } from '@/components/devl/droplet-button'
import { PourProgress } from '@/components/devl/pour-progress'
import { Cifras } from '@/simdes/Cifras'
import { Consejo } from '@/simdes/Hojita'
import { cn } from '@/lib/utils'
import { PARCELAS, SESIONES } from '@/simdes/datos'
import { Tarjeta, ent } from '@/simdes/Tarjeta'

const PESTANAS = [{ value: 'datos', label: 'Tus datos', icon: UserRoundIcon }, { value: 'contacto', label: 'Contacto', icon: AtSignIcon }, { value: 'seguridad', label: 'Seguridad', icon: ShieldCheckIcon }]
const TONOS = ['var(--chart-1)', 'var(--agua)', 'var(--oro)', 'var(--tierra)']
const ICONO = { escritorio: LaptopIcon, telefono: SmartphoneIcon, tableta: TabletIcon }
const INICIAL = { usuario: 'tecnico.demo', nombres: 'Técnico', apellidoPaterno: 'Demo', apellidoMaterno: 'Pech', correo: 'tecnico@milpa.mx', telefono: '', organizacion: 'CICY' }

/**
 * Mi perfil con los campos reales de la app: usuario, nombre (fijo, viene
 * del registro), contacto, organización y municipio detectado; cifras de
 * parcelas; contraseña y sesiones activas. Lo que falta se dice arriba, con
 * el anillo de cuánto está completo, y "Guardar" solo aparece si hay cambios.
 */
export default function Perfil() {
  const [form, setForm] = useState(INICIAL)
  const [sesiones, setSesiones] = useState(SESIONES)
  const [clave, setClave] = useState(false)
  const [ver, setVer] = useState(false)
  const [guardado, setGuardado] = useState(false)
  const [pestana, setPestana] = useState('datos')
  const [foto, setFoto] = useState(false)
  const [tono, setTono] = useState(TONOS[1])
  const [nueva, setNueva] = useState('')
  const fuerza = !nueva ? 0 : Math.min(4, (nueva.length >= 8) + /[0-9]/.test(nueva) + /[A-Z]/.test(nueva) + /[^A-Za-z0-9]/.test(nueva) + (nueva.length >= 12))
  const set = (k) => (e) => { setGuardado(false); setForm((f) => ({ ...f, [k]: e.target.value })) }
  const cambios = Object.keys(INICIAL).some((k) => form[k] !== INICIAL[k])
  const faltan = [!form.telefono && 'tu teléfono', 'tu foto'].filter(Boolean)
  const completo = Math.round(((7 - faltan.length) / 7) * 100)
  const cifras = [['Parcelas', PARCELAS.length], ['Propuestas', PARCELAS.filter((p) => p.kwp).length], ['Borradores', PARCELAS.filter((p) => !p.kwp).length]]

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
        <div className="grid gap-4 px-5 pb-5 @3xl:grid-cols-[auto_minmax(0,1fr)_auto] @3xl:items-end">
          <div className="relative -mt-10 size-20 @3xl:-mt-12 @3xl:size-24">
            <motion.span key={tono} initial={{ scale: 0.85 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}
              className="grid size-full place-items-center rounded-full border-4 border-card font-semibold text-2xl" style={{ background: `color-mix(in srgb, ${tono} 22%, var(--card))`, color: `color-mix(in srgb, ${tono} 70%, var(--foreground))` }}>TD</motion.span>
            <motion.button whileTap={{ scale: 0.9 }} onClick={() => setFoto(true)} type="button" aria-label="Cambiar foto de perfil" className="absolute right-0 bottom-0 grid size-8 place-items-center rounded-full border-2 border-card bg-primary text-primary-foreground"><CameraIcon className="size-4" /></motion.button>
          </div>
          <div className="min-w-0">
            <h2 className="truncate font-semibold text-2xl tracking-tight">{form.nombres} {form.apellidoPaterno} {form.apellidoMaterno}</h2>
            <p className="text-muted-foreground text-sm">Técnico en {form.organizacion || 'sin organización'}, Mérida</p>
          </div>
          <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Color de tu inicial">
            {TONOS.map((t) => (
              <button key={t} type="button" role="radio" aria-checked={tono === t} aria-label="Color de tu inicial" onClick={() => setTono(t)}
                className={cn('size-6 rounded-full border-2 transition-transform hover:scale-110', tono === t ? 'border-foreground' : 'border-card')} style={{ background: t }} />
            ))}
          </div>
        </div>
        <div className="border-t px-3 pb-3 pt-3 @3xl:px-5">
          <Cifras columnas={3} cifras={[
            { etiqueta: 'Parcelas', valor: cifras[0][1], nota: 'trazadas por ti', color: 'var(--chart-1)', onClick: () => { location.hash = '/parcelas' } },
            { etiqueta: 'Propuestas', valor: cifras[1][1], nota: 'listas para revisar', color: 'var(--chart-2)', vaso: Math.round((cifras[1][1] / cifras[0][1]) * 100), onClick: () => { location.hash = '/resumen' } },
            { etiqueta: 'Borradores', valor: cifras[2][1], nota: 'esperan su pozo', color: 'var(--oro)', onClick: () => { location.hash = '/parcelas' } },
          ]} />
        </div>
        {/* Las secciones del perfil, como pestañas de la propia cabecera: el subrayado se desliza a la elegida */}
        <nav aria-label="Secciones de tu perfil" className="flex gap-1 overflow-x-auto border-t px-3 [scrollbar-width:none] @3xl:px-5">
          {PESTANAS.map(({ value, label, icon: I }) => (
            <button key={value} type="button" onClick={() => setPestana(value)} aria-current={pestana === value ? 'page' : undefined}
              className={cn('relative flex h-12 shrink-0 items-center gap-2 px-3 text-sm outline-none transition-colors focus-visible:text-foreground', pestana === value ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}>
              <I className="size-4" />{label}
              {value === 'seguridad' && <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums">{sesiones.length}</span>}
              {pestana === value && <motion.span layoutId="perfil-pestana" className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-primary" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
            </button>
          ))}
        </nav>
      </motion.section>

      <div className="@4xl:col-span-12">
        <SeccionesPerfil pestana={pestana} items={[
            { value: 'datos', label: 'Tus datos', icon: <UserRoundIcon />, content: (
              <div className="grid gap-3 @xl:gap-4 @4xl:grid-cols-12">
      <Tarjeta i={1} className="@4xl:col-span-4" titulo={faltan.length ? `Tu perfil va al ${completo} %` : 'Tu perfil está completo'} nota={faltan.length ? `Falta ${faltan.join(' y ')}.` : 'Gracias: así el equipo técnico puede ubicarte.'}>
        <div className="flex items-center gap-4">
          <PourProgress className="shrink-0 !text-primary" value={completo} size={96} label="Perfil completo" />
          <ul className="grid gap-2 text-sm">
            {[['Usuario y correo', true], ['Teléfono', Boolean(form.telefono)], ['Foto', false]].map(([e, ok]) => (
              <li key={e} className="flex items-center gap-2"><span className={cn('grid size-5 place-items-center rounded-full', ok ? 'bg-success/16 text-success-foreground' : 'border border-dashed border-muted-foreground/50')}>{ok && <CheckIcon className="size-3" />}</span><span className={cn(!ok && 'text-muted-foreground')}>{e}</span></li>
            ))}
          </ul>
        </div>
        {faltan.length > 0 && <Consejo className="mt-4" animo="pensativo" tam={40}>Con tu teléfono te aviso por mensaje cuando una propuesta esté lista.</Consejo>}
      </Tarjeta>

      <Tarjeta i={2} className="@4xl:col-span-8" titulo="Datos personales" nota="Tu nombre viene del registro: para corregirlo, pídelo al administrador.">
        <div className="grid gap-3 @xl:grid-cols-2">
          {campo('usuario', 'Usuario', { autoComplete: 'username' })}
          {campo('nombres', 'Nombres', { disabled: true })}
          {campo('apellidoPaterno', 'Apellido paterno', { disabled: true })}
          {campo('apellidoMaterno', 'Apellido materno', { disabled: true })}
        </div>
      </Tarjeta>
              </div>) },
            { value: 'contacto', label: 'Contacto', icon: <AtSignIcon />, content: (
              <div className="grid gap-3 @xl:gap-4 @4xl:grid-cols-12">
      <Tarjeta i={3} className="@4xl:col-span-7" titulo="Contacto" nota="Para avisarte cuando tu propuesta esté lista.">
        <div className="grid gap-3">
          {campo('correo', 'Correo electrónico', { type: 'email', autoComplete: 'email' })}
          {campo('telefono', 'Teléfono', { type: 'tel', inputMode: 'tel', placeholder: '10 dígitos', autoComplete: 'tel' })}
          {campo('organizacion', 'Organización', { placeholder: 'Opcional' })}
          <div className="grid gap-1.5"><Label className="text-muted-foreground text-xs">Municipio</Label><p className="flex h-9 items-center rounded-lg border border-dashed px-3 text-sm">Mérida <small className="ms-auto text-muted-foreground text-xs">detectado por tu ubicación</small></p></div>
        </div>
      </Tarjeta>
            <Ayuda texto="Tu correo y tu teléfono solo los ve el equipo técnico que revisa tus propuestas." />
              </div>) },
            { value: 'seguridad', label: 'Seguridad', icon: <ShieldCheckIcon />, content: (
              <div className="grid gap-3 @xl:gap-4 @4xl:grid-cols-12">
      <Tarjeta i={4} className="@4xl:col-span-7" titulo="Seguridad" nota={`${sesiones.length} ${sesiones.length === 1 ? 'sesión abierta' : 'sesiones abiertas'}. Desliza a la derecha la que no reconozcas para cerrarla.`}>
        <ul className="-mx-1 grid gap-0.5">
          <AnimatePresence initial={false}>
            {sesiones.map((s) => {
              const I = ICONO[s.tipo]
              return (
                <motion.li key={s.id} layout exit={{ opacity: 0, x: 80 }} drag={s.actual ? false : 'x'} dragDirectionLock dragConstraints={{ left: 0, right: 0 }} dragElastic={{ left: 0, right: 0.5 }}
                  onDragEnd={(_, i) => { if (i.offset.x > 90) setSesiones((l) => l.filter((x) => x.id !== s.id)) }}
                  className={cn('flex items-center gap-3 rounded-xl bg-card px-1 py-2.5 text-sm', !s.actual && 'cursor-grab touch-pan-y active:cursor-grabbing')}>
                  <span className={cn('grid size-9 place-items-center rounded-full', s.actual ? 'bg-success/14 text-success-foreground' : 'bg-muted text-muted-foreground')}><I className="size-4" /></span>
                  <span className="min-w-0 flex-1"><b className="block truncate font-medium">{s.dispositivo}</b><small className="text-muted-foreground text-xs">{s.lugar}, {s.cuando}</small></span>
                  {s.actual ? <span className="rounded-full bg-success/12 px-2 py-0.5 text-success-foreground text-xs">Esta</span>
                    : <button type="button" onClick={() => setSesiones((l) => l.filter((x) => x.id !== s.id))} className="h-8 rounded-lg px-2.5 text-destructive-foreground text-xs hover:bg-destructive/8">Cerrar</button>}
                </motion.li>
              )
            })}
          </AnimatePresence>
        </ul>
        <div className="mt-3 border-t pt-3">
          <button type="button" onClick={() => setClave((c) => !c)} aria-expanded={clave} className="flex w-full items-center gap-2 rounded-lg py-1.5 text-left font-medium text-sm"><LockIcon className="size-4 text-muted-foreground" />Cambiar contraseña<span className="ms-auto text-muted-foreground text-xs">{clave ? 'Cancelar' : 'hace 3 meses'}</span></button>
          <AnimatePresence initial={false}>
            {clave && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                <div className="grid gap-2.5 pt-2">
                  {['Contraseña actual', 'Nueva contraseña', 'Confirmar nueva contraseña'].map((e) => (
                    <div key={e} className="grid gap-1.5"><Label className="text-muted-foreground text-xs">{e}</Label>
                      <Input type={ver ? 'text' : 'password'} onChange={e === 'Nueva contraseña' ? (ev) => setNueva(ev.target.value) : undefined} />
                      {e === 'Nueva contraseña' && nueva && (
                        <div className="grid gap-1">
                          <div className="flex gap-1">{[1, 2, 3, 4].map((k) => <motion.span key={k} className="h-1.5 flex-1 rounded-full" animate={{ backgroundColor: k <= fuerza ? ['var(--destructive)', 'var(--warning)', 'var(--chart-3)', 'var(--success)'][fuerza - 1] : 'var(--muted)' }} />)}</div>
                          <small className="text-muted-foreground text-xs">{['Muy corta: usa 8 letras o más', 'Débil: mezcla letras y números', 'Bien: agrega un símbolo', 'Fuerte'][fuerza - 1] ?? 'Muy corta'}</small>
                        </div>
                      )}
                    </div>
                  ))}
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setVer((v) => !v)} className="flex h-9 items-center gap-1.5 rounded-lg px-2 text-muted-foreground text-xs hover:bg-accent">{ver ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}{ver ? 'Ocultar' : 'Mostrar'}</button>
                    <DropletButton size="sm" className="ms-auto" onClick={() => setClave(false)}>Actualizar contraseña</DropletButton>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </Tarjeta>
            <Ayuda texto="Si perdiste tu teléfono, cierra aquí su sesión: tendrá que volver a entrar con tu contraseña." />
              </div>) },
          ]} />
      </div>

      {/* Cambiar la foto: la nube de devl (upload-cloud) recoge el archivo y llena su anillo */}
      <AlertDialog open={foto} onOpenChange={setFoto}>
        <AlertDialogPopup className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Tu foto</AlertDialogTitle>
            <AlertDialogDescription>Así el equipo técnico te reconoce cuando revisa tus parcelas.</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="px-6 pb-2"><UploadCloud hue="emerald" className="max-w-none" title="Suelta aquí tu foto" description="JPG o PNG, hasta 5 MB. Se recorta en círculo." fileName="mi-foto.jpg" fileSize="1.8 MB" fileType="JPG" /></div>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" />}>Cancelar</AlertDialogClose>
            <Button onClick={() => setFoto(false)}>Usar esta foto</Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>

      {/* Guardar solo existe cuando hay algo que guardar */}
      <AnimatePresence>
        {(cambios || guardado) && (
          <motion.div initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 80, opacity: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="sticky bottom-4 z-10 mx-auto flex w-full max-w-md items-center gap-3 rounded-2xl border bg-popover p-2 ps-4 shadow-lg/10 @4xl:col-span-12">
            <span className="text-sm">{guardado ? 'Cambios guardados' : 'Tienes cambios sin guardar'}</span>
            {!guardado && <>
              <DropletButton tone="neutral" size="sm" className="ms-auto" onClick={() => setForm(INICIAL)}>Descartar</DropletButton>
              <DropletButton size="sm" onClick={() => setGuardado(true)}>Guardar</DropletButton>
            </>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Al lado de cada pestaña, Hojita explica para qué sirve (en escritorio). */
function Ayuda({ texto }) {
  return <div className="hidden self-start @4xl:col-span-5 @4xl:block"><Consejo animo="pensativo">{texto}</Consejo></div>
}

/** El contenido de la pestaña elegida, que entra deslizándose. */
function SeccionesPerfil({ pestana, items }) {
  const item = items.find((i) => i.value === pestana)
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.div key={pestana} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.22 }}>{item.content}</motion.div>
    </AnimatePresence>
  )
}
