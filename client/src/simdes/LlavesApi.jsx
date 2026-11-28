import { useCallback, useEffect, useState } from 'react'
import { CheckIcon, CopyIcon, KeyRoundIcon, PlusIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { Input } from '@/components/coss/input'
import { Tarjeta } from '@/simdes/Tarjeta'
import { Hoja } from '@/simdes/Ficha'
import { apiFetch } from '@/lib/apiCliente'
import { avisoError, avisoOk } from '@/lib/avisos'
import { confirmar } from '@/lib/confirmar'

const fecha = (iso) => (iso ? new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }) : null)
const ejemplo = (llave) => `curl -H "X-API-Key: ${llave}" "${location.origin}/api/gis/raster/precipitacion?mes=6"`

async function copiar(texto, aviso) {
  try { await navigator.clipboard.writeText(texto); avisoOk(aviso) } catch { avisoError(null, 'No se pudo copiar. Selecciónalo y cópialo a mano.') }
}

/** Mi perfil → Seguridad → Acceso a datos: llaves para usar los mapas de datos (clima, suelo) desde fuera de la app. */
export function LlavesApi({ className }) {
  const [datos, setDatos] = useState(null) // { llaves, maximo }
  const [abierta, setAbierta] = useState(false)
  const [nombre, setNombre] = useState('')
  const [nueva, setNueva] = useState(null) // la llave completa, solo hasta cerrar la hoja
  const [error, setError] = useState(null)
  const [trabajando, setTrabajando] = useState(false)

  const cargar = useCallback(() => apiFetch('/api/auth/llaves').then(setDatos).catch(() => setDatos({ llaves: [], maximo: 5, fallo: true })), [])
  useEffect(() => { cargar() }, [cargar])

  const cerrar = () => { setAbierta(false); setNombre(''); setNueva(null); setError(null); cargar() }
  const crear = async () => {
    setTrabajando(true); setError(null)
    try { setNueva(await apiFetch('/api/auth/llaves', { method: 'POST', body: JSON.stringify({ nombre }) })) }
    catch (err) { setError(err.message || 'No se pudo crear la llave. Inténtalo de nuevo.') }
    finally { setTrabajando(false) }
  }
  const revocar = async (l) => {
    const ok = await confirmar({ titulo: 'Revocar la llave', descripcion: `«${l.nombre}» dejará de funcionar de inmediato. Lo que la use tendrá que cambiarse por otra llave.`, confirmar: 'Revocar', peligro: true })
    if (!ok) return
    try { await apiFetch(`/api/auth/llaves/${l.id}`, { method: 'DELETE' }); avisoOk('Llave revocada.'); cargar() } catch (err) { avisoError(err, 'No se pudo revocar la llave.') }
  }

  const llaves = datos?.llaves ?? []
  const lleno = llaves.length >= (datos?.maximo ?? 5)
  return (
    <Tarjeta i={6} className={className} titulo="Acceso a datos"
      nota="La app ya usa los mapas de clima y suelo por ti. Si quieres usarlos en tu propio script u hoja de cálculo, crea una llave.">
      {datos == null ? <p className="text-muted-foreground text-sm">Revisando…</p> : (
        <div className="grid gap-3">
          {llaves.length === 0 && <p className="text-muted-foreground text-sm">Todavía no tienes llaves. Crear una toma un momento y es gratis.</p>}
          {llaves.length > 0 && (
            <ul className="divide-y rounded-2xl border">
              {llaves.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="truncate font-medium text-sm">{l.nombre}</span>
                    <small className="text-muted-foreground text-xs">
                      <code className="font-mono">simdes_{l.prefijo}_…</code>, creada {fecha(l.creada_en)}, {l.ultimo_uso_en ? `último uso ${fecha(l.ultimo_uso_en)}` : 'sin usar todavía'}
                    </small>
                  </span>
                  <Button size="sm" variant="destructive-outline" onClick={() => revocar(l)}>Revocar</Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={lleno} onClick={() => setAbierta(true)}><PlusIcon />Crear una llave</Button>
            {lleno && <small className="text-muted-foreground text-xs">Tienes el máximo ({datos.maximo}). Revoca una para crear otra.</small>}
          </div>
        </div>
      )}

      <Hoja abierta={abierta} onCerrar={cerrar} titulo={nueva ? 'Tu llave está lista' : 'Crear una llave'}>
        <div className="grid gap-4 pb-2">
          {!nueva ? (
            <>
              <p className="text-pretty text-muted-foreground text-sm">Ponle un nombre para reconocerla después, por ejemplo qué la va a usar.</p>
              <label className="grid gap-1.5"><span className="font-medium text-sm">Nombre</span>
                <Input value={nombre} onChange={(e) => { setNombre(e.target.value); setError(null) }} onKeyDown={(e) => { if (e.key === 'Enter' && nombre.trim()) crear() }} placeholder="Mi script de clima" maxLength={60} autoFocus />
              </label>
              <Button loading={trabajando} disabled={!nombre.trim()} onClick={crear}><KeyRoundIcon />Crear llave</Button>
            </>
          ) : (
            <>
              <p className="flex items-center gap-2 font-medium text-sm"><CheckIcon className="size-4 text-success-foreground" />Cópiala ahora: por seguridad no se vuelve a mostrar.</p>
              <code className="select-all break-all rounded-xl border bg-muted/40 p-3 font-mono text-xs">{nueva.llave}</code>
              <Button variant="outline" size="sm" className="justify-self-start" onClick={() => copiar(nueva.llave, 'Llave copiada.')}><CopyIcon />Copiar llave</Button>
              <div className="grid gap-1.5">
                <p className="font-medium text-sm">Pruébala así</p>
                <code className="select-all break-all rounded-xl border bg-muted/40 p-3 font-mono text-xs">{ejemplo(nueva.llave)}</code>
                <Button variant="outline" size="sm" className="justify-self-start" onClick={() => copiar(ejemplo(nueva.llave), 'Ejemplo copiado.')}><CopyIcon />Copiar ejemplo</Button>
              </div>
              <p className="text-pretty text-muted-foreground text-xs">Si la pierdes no pasa nada: revócala y crea otra. No la compartas ni la subas a un sitio público.</p>
              <Button onClick={cerrar}>Ya la guardé</Button>
            </>
          )}
          {error && <p role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 p-2.5 text-destructive-foreground text-sm">{error}</p>}
        </div>
      </Hoja>
    </Tarjeta>
  )
}
