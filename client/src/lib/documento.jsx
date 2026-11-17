import { useEffect, useState } from 'react'
import { FileTextIcon } from 'lucide-react'
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '@/components/coss/dialog'
import { Button } from '@/components/coss/button'
import { DropletButton } from '@/components/devl/droplet-button'
import { LiquidCheckbox } from '@/components/devl/liquid-checkbox'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { apiFetch } from '@/lib/apiCliente'
import { avisoError, avisoInfo, avisoOk } from '@/lib/avisos'
import { useAuth } from '@/lib/sesion'
import { obtenerPreferencias } from '@/lib/preferencias'

let abrir = null

/**
 * Pedir el PDF de una propuesta, preguntando lo mismo que la app anterior (MecateDetalleModal):
 * con qué supuestos (los dos, prudente u optimista), si lleva el detalle del cálculo, si además
 * sale uno por zona y si se recuerda lo del detalle. `await pedirDocumento({ proyectoId, nombre,
 * zonas })` → true si se pidió.
 */
export const pedirDocumento = (opciones) => new Promise((resolver) => (abrir ? abrir({ ...opciones, resolver }) : resolver(false)))

const ESCENARIOS = [
  { value: 'ambos', label: 'Los dos' },
  { value: 'neutro', label: 'Prudente' },
  { value: 'estudio', label: 'Optimista' },
]
const NOTA = { ambos: 'Trae los dos juegos de supuestos en un documento.', neutro: 'Con margen: lo que seguro alcanza.', estudio: 'Lo más barato que funciona en un año normal.' }

// El documento sale con los colores de la paleta que tienes elegida (el papel siempre claro).
const solicitar = (proyectoId, cuerpo) => apiFetch(`/api/reportes/proyectos/${proyectoId}`, { method: 'POST', body: JSON.stringify({ paleta: obtenerPreferencias().paleta, ...cuerpo }) })

export function DocumentoRaiz() {
  const { perfil, esInvitado, actualizarPerfil } = useAuth()
  const [pedido, setPedido] = useState(null)
  const [escenario, setEscenario] = useState('ambos')
  const [tecnico, setTecnico] = useState(false)
  const [porZona, setPorZona] = useState(false)
  const [recordar, setRecordar] = useState(false)
  const [enviando, setEnviando] = useState(false)
  useEffect(() => {
    abrir = (p) => { setEscenario('ambos'); setTecnico(Boolean(perfil?.incluir_detalle_calculo)); setPorZona(false); setRecordar(false); setPedido(p) }
    return () => { abrir = null }
  }, [perfil?.incluir_detalle_calculo])

  const cerrar = (hecho) => { pedido?.resolver(hecho); setPedido(null) }
  const generar = async () => {
    const { nombre, zonas = 1, alCambiar, parcelaId } = pedido
    let { proyectoId } = pedido
    const cuerpo = { tipo: tecnico ? 'tecnico' : 'propuesta', escenario }
    setEnviando(true)
    try {
      // Sin propuesta guardada (lo calculado sin guardar; el invitado no puede guardar): primero se escribe el
      // cálculo como proyecto —el invitado en modo «solo documento», que el servidor sí le permite— y de ahí
      // sale el PDF con las mismas opciones de siempre.
      if (!proyectoId && parcelaId) {
        const g = await apiFetch('/api/calculos/proyectos/guardar', { method: 'POST', body: JSON.stringify({ parcela_id: parcelaId, resultado: { zonas: true }, ...(esInvitado ? { solo_documento: true } : {}) }) })
        proyectoId = g?.proyecto_id
        if (!proyectoId) throw new Error('No se pudo preparar el cálculo para el documento.')
      }
      if (recordar && !esInvitado) {
        apiFetch('/api/auth/me', { method: 'PATCH', body: JSON.stringify({ incluir_detalle_calculo: tecnico }) })
          .then(({ user }) => user && actualizarPerfil(user)).catch((err) => avisoError(err, 'No se pudo guardar la preferencia.'))
      }
      const r = await solicitar(proyectoId, cuerpo)
      if (porZona && zonas > 1) await Promise.all(Array.from({ length: zonas }, (_, k) => solicitar(proyectoId, { ...cuerpo, zona: k + 1 })))
      // Ya estaba hecho (mismo cálculo): se dice, con la salida para rehacerlo (los precios
      // del catálogo pudieron cambiar sin que cambie la propuesta).
      if (r?.reutilizado && r?.estado === 'listo' && !(porZona && zonas > 1)) {
        avisoInfo(`El documento de ${nombre} ya está listo.`, { descripcion: 'Está en Mi resumen, en Documentos.', accion: { label: 'Volver a generar', onClick: () => solicitar(proyectoId, { ...cuerpo, forzar: true }).then(() => { avisoOk('Lo vuelvo a generar.', { descripcion: 'Te aviso en la campana.' }); alCambiar?.() }, (err) => avisoError(err, 'No se pudo volver a generar.')) } })
      } else {
        avisoOk(porZona && zonas > 1 ? `Preparando ${zonas + 1} documentos.` : r?.reutilizado ? 'Ese documento ya se está preparando.' : 'Preparando tu documento.', { descripcion: 'Lo ves avanzar en el detalle de la parcela y en Mi resumen, Documentos. Te aviso en la campana al terminar.' })
      }
      alCambiar?.()
      cerrar(true)
    } catch (err) { avisoError(err, 'No se pudo pedir el documento.') } finally { setEnviando(false) }
  }

  return (
    <Dialog open={Boolean(pedido)} onOpenChange={(o) => { if (!o) cerrar(false) }}>
      <DialogPopup className="max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FileTextIcon className="size-5 text-primary" />Generar el documento</DialogTitle>
          <DialogDescription>{pedido?.nombre ? `La propuesta de ${pedido.nombre}, en PDF.` : 'La propuesta, en PDF.'}</DialogDescription>
        </DialogHeader>
        <DialogPanel className="grid gap-4">
          <div className="grid gap-2">
            <span className="font-medium text-sm">Con qué supuestos</span>
            <LiquidSegments size="sm" aria-label="Con qué supuestos" value={escenario} onValueChange={setEscenario} options={ESCENARIOS} fullWidth />
            <p className="text-muted-foreground text-xs">{NOTA[escenario]}</p>
          </div>
          <div className="grid gap-3">
            <LiquidCheckbox checked={tecnico} onCheckedChange={setTecnico} label="Incluir el detalle del cálculo" description="Las fórmulas y los valores, para un técnico." />
            {pedido?.zonas > 1 && <LiquidCheckbox checked={porZona} onCheckedChange={setPorZona} label="Además, un documento por zona" description={`Salen ${pedido.zonas + 1}: el de todo y uno por cada zona.`} />}
            {!esInvitado && <LiquidCheckbox checked={recordar} onCheckedChange={setRecordar} label="Recordar lo del detalle" description="Para tus próximas propuestas." />}
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button variant="ghost" onClick={() => cerrar(false)}>Cancelar</Button>
          <DropletButton disabled={enviando} onClick={generar}><FileTextIcon />{enviando ? 'Pidiendo…' : 'Generar'}</DropletButton>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
