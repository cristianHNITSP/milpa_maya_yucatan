import { useEffect, useState } from 'react'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@/components/coss/collapsible'
import { BellRingIcon, ChevronDownIcon, InfoIcon, MapIcon, MonitorIcon, MoonIcon, RotateCcwIcon, ScrollTextIcon, ShieldCheckIcon, SunIcon, SwatchBookIcon } from 'lucide-react'
import { navegar } from '@/lib/ruta'
import { AnimatePresence, motion } from 'motion/react'
import { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from '@/components/coss/alert-dialog'
import { Badge } from '@/components/coss/badge'
import { Button } from '@/components/coss/button'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { LiquidSwitch } from '@/components/devl/liquid-switch'
import { LiquidSlider } from '@/components/devl/liquid-slider'
import { borrarGuardado, ocupado } from '@/mapa/guardado'
import { restablecerRendimiento } from '@/mapa/gobernador'
import { DEFECTO, PALETAS, TEXTO_MAX, TEXTO_MIN, esOscuro, usePreferencias } from '@/lib/preferencias'
import { estadoTelemetria } from '@/lib/telemetria'
import { HAY_WEBGL } from '@/mapa/webgl'
import { SIN_GPU } from '@/lib/sinGpu'
import { avisoOk } from '@/lib/avisos'
import { confirmar } from '@/lib/confirmar'
import { FirmaCicy } from '@/simdes/LogoCicy'
import { Creditos } from '@/mapa/Creditos'
import { Mata } from './Marca'

const VERSION = '1.0.0'
const ACCESIBILIDAD = ['texto', 'contraste', 'negrita', 'movimiento']
// Sin WebGL el mapa es el básico (Leaflet): lo que solo existe en el mapa 3D sale deshabilitado, no escondido.
const SOLO_3D = !HAY_WEBGL
// El desenfoque al mover nunca se aplica sin GPU ni con «reducir movimiento» del sistema (mapa/movimiento.js, SIN_DESENFOQUE).
const SIN_DESENFOQUE = SOLO_3D || SIN_GPU || (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches)
const apagadas = (opciones) => (SOLO_3D ? opciones.map((o) => ({ ...o, disabled: true })) : opciones)

// OJO: estos van FUERA de Preferencias. Definidos dentro, cada cambio creaba un
// tipo de componente nuevo, React desmontaba el grupo y el deslizador arrancaba
// otra vez desde 0 y los interruptores perdían su animación (reportado).
function Grupo({ titulo, pie, accion, children }) {
  return (
    <section className="mb-5">
      <div className="flex min-h-6 items-center justify-between px-3 pb-1.5">
        <h3 className="text-muted-foreground text-xs">{titulo}</h3>{accion}
      </div>
      <div className="divide-y overflow-hidden rounded-2xl border bg-card">{children}</div>
      {pie && <p className="px-3 pt-1.5 text-muted-foreground text-xs">{pie}</p>}
    </section>
  )
}
function Renglon({ children }) {
  return <div className="px-3.5 py-3">{children}</div>
}
function Interruptor({ label, description, checked, onCheckedChange, disabled }) {
  return <Renglon><LiquidSwitch size="sm" label={label} description={description} className="w-full justify-between" checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} /></Renglon>
}

/**
 * El tamaño de texto. Mientras arrastras, el cambio se ve SOLO en la muestra de
 * abajo (la pantalla no se mueve y no pierdes el deslizador); al soltar, se
 * aplica a toda la app y se guarda.
 */
/** La línea de estado junto al interruptor de rendimiento: «Enviando: la última hace 12 s», «Sin conexión: 3 en espera…». */
function EstadoTelemetria() {
  const [est, setEst] = useState(estadoTelemetria)
  useEffect(() => { const r = setInterval(() => setEst(estadoTelemetria()), 1000); return () => clearInterval(r) }, [])
  return <small role="status" className="block px-3.5 pb-3 text-muted-foreground text-xs">{est.texto}{est.perdidas ? ` (${est.perdidas} perdidas por no poder enviarlas)` : ''}</small>
}

function TamanoTexto({ aplicado, onAplicar }) {
  const [valor, setValor] = useState(aplicado)
  const pendiente = valor !== aplicado
  return (
    <Renglon>
      <LiquidSlider label="Tamaño de texto" min={TEXTO_MIN} max={TEXTO_MAX} step={5} value={valor} onValueChange={setValor} onValueCommit={onAplicar} formatValue={(v) => `${v}%`} />
      <div className="mt-2 overflow-hidden rounded-xl bg-muted/60 px-3 py-2">
        <p className="text-muted-foreground leading-snug transition-[font-size] duration-150" style={{ fontSize: `${(valor / aplicado) * 0.875}rem` }}>
          Milpa de Valladolid: 0.45 kWp para regar 0.23 ha.
        </p>
      </div>
      <AnimatePresence>
        {pendiente && <motion.small initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="block overflow-hidden pt-1.5 text-muted-foreground text-xs">Suelta para aplicarlo a toda la app.</motion.small>}
      </AnimatePresence>
    </Renglon>
  )
}

/**
 * Las preferencias de SIMDES, con efecto real y guardadas en el aparato
 * (lib/preferencias.js): tema (con la gota de tema.js), paleta, idioma, avisos,
 * los consejos y la voz de Hojita, y accesibilidad. Las opciones múltiples son
 * el liquid-segments de devl; los sí/no, el liquid-switch.
 */
// La app instalada (Capacitor) abre sin internet; el navegador no.
const NATIVO = Boolean(window.Capacitor?.isNativePlatform?.())

/** Cuánto ocupa lo guardado y un botón para vaciarlo. */
function GuardadoMapa() {
  const [mb, setMb] = useState(null)
  const medir = () => ocupado().then((b) => setMb(b == null ? null : b / 1048576))
  useEffect(() => { medir() }, [])
  return (
    <Renglon>
      <span className="flex items-center gap-3">
        <span className="min-w-0 flex-1 text-sm">Lo guardado del mapa<small className="block text-muted-foreground text-xs">{mb == null ? 'Calculando…' : `Unos ${mb < 1 ? '< 1' : Math.round(mb)} MB en este aparato`}</small></span>
        <Button size="sm" variant="outline" onClick={async () => {
          const ok = await confirmar({ titulo: '¿Borrar lo guardado del mapa?', descripcion: 'Se vuelve a bajar de internet la próxima vez que lo veas. Tus parcelas no se tocan.', confirmar: 'Borrar', riesgo: 'bajo' })
          if (!ok) return
          await borrarGuardado(); medir(); avisoOk('Listo: el mapa guardado se borró.')
        }}>Borrar</Button>
      </span>
    </Renglon>
  )
}

export default function Preferencias({ tema }) {
  const [p, fijar] = usePreferencias()
  const [acerca, setAcerca] = useState(false)
  const [creditos, setCreditos] = useState(false)
  const [seccion, setSeccion] = useState('pantalla')
  const paleta = PALETAS.find((x) => x.valor === p.paleta)
  const enDefecto = ACCESIBILIDAD.every((k) => p[k] === DEFECTO[k])

  const restablecer = async () => {
    const ok = await confirmar({ titulo: 'Restablecer accesibilidad', descripcion: 'El tamaño de texto, el contraste, la negrita y el movimiento vuelven a como venían. El tema y la paleta no cambian.', confirmar: 'Restablecer' })
    if (!ok) return
    ACCESIBILIDAD.forEach((k) => fijar(k, DEFECTO[k]))
    avisoOk('Accesibilidad restablecida.')
  }
  const restablecerFluidez = async () => {
    const ok = await confirmar({ titulo: 'Restablecer el rendimiento', descripcion: 'Los cuadros por segundo, la densidad de árboles, la nitidez y la resolución al moverse vuelven a como venían, y el ajuste automático se enciende. Lo guardado del mapa no se borra.', confirmar: 'Restablecer', riesgo: 'bajo' })
    if (!ok) return
    restablecerRendimiento()
    avisoOk('Rendimiento restablecido.')
  }

  // Tres pestañas en vez de siete grupos seguidos (reportado: «muy largo y desordenado»): lo que se
  // ve (tema y accesibilidad), el mapa (y su rendimiento) y lo demás (avisos, ayuda, información).
  const ver = (k) => seccion === k
  return (
    <div className="whitespace-normal">
      {/* Tres iconos (Pantalla, Mapa, Avisos y ayuda): con texto grande las etiquetas no cabían. Sin franja con
          fondo propio detrás: era un rectángulo de esquinas cuadradas que desentonaba; la pastilla se pega arriba
          con un degradado del mismo color del panel (se funde en vez de cortar). */}
      <div className="sticky top-0 z-10 -mx-3 bg-gradient-to-b from-sidebar from-70% to-transparent px-4 pt-1 pb-3">
        <LiquidSegments fullWidth iconOnly size="sm" aria-label="Sección de preferencias" value={seccion} onValueChange={setSeccion}
          options={[{ value: 'pantalla', label: 'Pantalla', icon: <SwatchBookIcon /> }, { value: 'mapa', label: 'Mapa', icon: <MapIcon /> }, { value: 'otros', label: 'Avisos y ayuda', icon: <BellRingIcon /> }]} />
        <p aria-live="polite" className="mt-1.5 text-center font-medium text-muted-foreground text-xs">{{ pantalla: 'Pantalla', mapa: 'Mapa', otros: 'Avisos y ayuda' }[seccion]}</p>
      </div>
      {ver('pantalla') && <>
      <Grupo titulo="Apariencia" pie={paleta?.oscura
        ? `${paleta.label} es oscura de nacimiento: el modo claro u oscuro no aplica.`
        : p.modo === 'sistema' ? `Sigue al dispositivo, que ahora pide tema ${esOscuro(p) ? 'oscuro' : 'claro'}.` : `Siempre en tema ${p.modo}.`}>
        <Renglon><span className="mb-2 block text-sm">Tema</span>
          <LiquidSegments fullWidth size="sm" aria-label="Tema" value={paleta?.oscura ? 'oscuro' : p.modo} onValueChange={tema.setModo} disabled={paleta?.oscura}
            options={[{ value: 'claro', label: 'Claro', icon: <SunIcon /> }, { value: 'oscuro', label: 'Oscuro', icon: <MoonIcon /> }, { value: 'sistema', label: 'Sistema', icon: <MonitorIcon /> }]} /></Renglon>
        <Renglon><span className="mb-2 block text-sm">Paleta</span>
          <LiquidSegments fullWidth size="sm" aria-label="Paleta" value={p.paleta} onValueChange={(v) => fijar('paleta', v)}
            options={PALETAS.map((x) => ({ value: x.valor, label: x.label }))} />
          <small className="mt-1.5 block text-muted-foreground text-xs">{paleta?.nota}</small></Renglon>
      </Grupo>
      <Grupo titulo="Accesibilidad" accion={!enDefecto && <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={restablecer}><RotateCcwIcon />Restablecer</Button>}>
        <TamanoTexto key={p.texto} aplicado={p.texto} onAplicar={(v) => fijar('texto', v)} />
        <Interruptor label="Alto contraste" description="Colores y bordes más marcados." checked={p.contraste} onCheckedChange={(v) => fijar('contraste', v)} />
        <Interruptor label="Texto en negrita" description="Engrosa la letra sin cambiar su tamaño." checked={p.negrita} onCheckedChange={(v) => fijar('negrita', v)} />
        <Interruptor label="Reducir movimiento" description="Quita las animaciones y las transiciones." checked={p.movimiento} onCheckedChange={(v) => fijar('movimiento', v)} />
      </Grupo>
      </>}
      {ver('mapa') && <>
      {/* Mapa: lo que se usa (estilo, girar, árboles, el dato). Lo técnico (fluidez, medir, guardar,
          descargas) va en su propio grupo, plegado con un resumen: el menú se hacía muy largo (pedido). */}
      <Grupo titulo="Mapa" pie={SOLO_3D ? 'Tu navegador usa el mapa básico (sin aceleración gráfica): estos ajustes son del mapa 3D y se activan cuando el navegador la tenga.' : null}>
        <Renglon>
          <b className="mb-1.5 block font-medium text-sm">Estilo del mapa</b>
          <LiquidSegments fullWidth size="sm" aria-label="Estilo del mapa" value={p.mapaIndustrial ? 'industrial' : 'natural'} onValueChange={(v) => fijar('mapaIndustrial', v === 'industrial')}
            options={apagadas([{ value: 'natural', label: 'Natural' }, { value: 'industrial', label: 'Industrial' }])} />
          <small className="mt-1.5 block text-muted-foreground text-xs">{p.mapaIndustrial ? 'Como plano técnico: curvas de nivel, retícula de puntos y parcelas como placas. Sin nubes.' : 'Como se ve el campo: colores de la vegetación, cielo y nubes.'}</small>
        </Renglon>
        <Renglon>
          <b className="mb-1.5 block font-medium text-sm">Densidad de árboles</b>
          <LiquidSegments fullWidth size="sm" aria-label="Cuántos árboles" value={p.mapaArboles ?? 'normal'} onValueChange={(v) => fijar('mapaArboles', v)}
            options={apagadas([{ value: 'baja', label: 'Baja' }, { value: 'normal', label: 'Normal' }, { value: 'maxima', label: 'Máxima' }, { value: 'tupida', label: 'Tupida' }])} />
          <small className="mt-1.5 block text-muted-foreground text-xs">{p.mapaArboles === 'tupida' ? 'Selva tupida: el doble de árboles, más delgados y juntos. Solo en equipos potentes: en un teléfono lento se moverá a tirones.' : (p.mapaArboles === 'baja' ? 'Baja: cerca de la mitad de los árboles, el monte más ralo y el mapa más suave en teléfonos lentos.' : 'Con menos árboles el mapa se mueve más suave en teléfonos lentos; con más, el monte se ve más tupido.')}</small>
        </Renglon>
        <Interruptor label="Girar el mapa" description="Con dos dedos o con el clic derecho. Apagado, el norte queda siempre arriba." checked={p.mapaRotar !== false} onCheckedChange={(v) => fijar('mapaRotar', v)} disabled={SOLO_3D} />
        <Renglon>
          <LiquidSlider label="Qué tan fuerte se pinta el dato del estado" min={30} max={95} step={5} value={p.mapaOpacidadDatos ?? 78} onValueChange={(v) => fijar('mapaOpacidadDatos', v)} formatValue={(v) => `${v}%`} disabled={SOLO_3D} />
          <small className="mt-1 block text-muted-foreground text-xs">El clima o el suelo que eliges en Capas: más bajo, se ven mejor las calles y la foto debajo.</small>
        </Renglon>
        <Renglon>
          <LiquidSlider label="Desenfoque al mover el mapa" min={0} max={100} step={10} value={p.mapaDesenfoque ?? 40} onValueChange={(v) => fijar('mapaDesenfoque', v)} formatValue={(v) => (v ? `${v}%` : 'Apagado')} disabled={SIN_DESENFOQUE || p.movimiento} />
          <small className="mt-1 block text-muted-foreground text-xs">{(SIN_DESENFOQUE || p.movimiento) && !SOLO_3D ? 'No se aplica: sin aceleración gráfica o con «Reducir movimiento» encendido, el mapa se ve nítido siempre.' : 'El barrido de movimiento, como en los videojuegos, al arrastrar rápido. En 0 se apaga y el mapa se ve nítido siempre.'}</small>
        </Renglon>
      </Grupo>
      <Grupo titulo="Rendimiento y almacenamiento" accion={<Button variant="outline" size="xs" onClick={restablecerFluidez}><RotateCcwIcon />Restablecer</Button>} pie={NATIVO ? null : 'En el navegador el mapa no se descarga entero (sin internet la página no abre): se guarda lo que ves.'}>
        <Collapsible>
          <CollapsibleTrigger className="group flex w-full items-center gap-3 px-3.5 py-3 text-left">
            <span className="min-w-0 flex-1"><span className="block text-sm">Fluidez, medición y lo guardado</span>
              <small className="block text-muted-foreground text-xs">{[`${p.mapaFps === 60 ? 60 : 120} cuadros`, p.mapaGuardado !== false ? 'guarda lo que ves' : 'sin guardar', p.mapaRendimiento && 'midiendo (beta)'].filter(Boolean).join(', ')}</small></span>
            <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-data-panel-open:rotate-180" />
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <div className="divide-y border-t">
              <Renglon>
                <b className="mb-1.5 block font-medium text-sm">Fluidez al mover el mapa</b>
                <LiquidSegments fullWidth size="sm" aria-label="Cuadros por segundo" value={p.mapaFps === 60 ? 60 : 120} onValueChange={(v) => fijar('mapaFps', v)}
                  options={apagadas([{ value: 60, label: '60 cuadros' }, { value: 120, label: '120 cuadros' }])} />
                <small className="mt-1.5 block text-muted-foreground text-xs">Con 60 el procesador trabaja menos y la batería dura más; 120 se siente más suave en pantallas rápidas.</small>
              </Renglon>
              <Interruptor label={<span className="inline-flex items-center gap-1.5">Medir el rendimiento del mapa <Badge size="sm" variant="info">Beta</Badge></span>} description="En prueba. Muestra los cuadros por segundo y controles para bajar la resolución y la cantidad de árboles, y ver qué traba tu aparato." checked={Boolean(p.mapaRendimiento)} onCheckedChange={(v) => fijar('mapaRendimiento', v)} />
              <Interruptor label="Guardar en este aparato lo que veas" description="El mapa que ya viste carga al instante y se ve aunque se vaya la señal." checked={p.mapaGuardado !== false} onCheckedChange={(v) => fijar('mapaGuardado', v)} disabled={SOLO_3D} />
              <GuardadoMapa />
              {/* Predescargar todo el estado solo tiene sentido en la app instalada (abre sin internet). */}
              {NATIVO && <Renglon><span className="block text-sm">Descargas para trabajar sin internet</span><small className="text-muted-foreground text-xs">Vegetación, calles, negocios y datos de todo el estado. Llega con la app para teléfono.</small></Renglon>}
            </div>
          </CollapsiblePanel>
        </Collapsible>
      </Grupo>
      </>}
      {ver('otros') && <>
      <Grupo titulo="General" pie={p.avisos ? 'Los avisos se leen en la campana de arriba.' : 'Con los avisos apagados no te llegará nada: ni propuestas listas ni mantenimiento.'}>
        <Renglon><span className="mb-2 block text-sm">Idioma</span>
          <LiquidSegments fullWidth size="sm" aria-label="Idioma" value={p.idioma} onValueChange={(v) => fijar('idioma', v)}
            options={[{ value: 'es-MX', label: 'Español' }, { value: 'en', label: 'English', disabled: true }, { value: 'yua', label: 'Maya', disabled: true }]} /></Renglon>
        <Interruptor label="Notificaciones" description="Mantenimiento estimado y propuestas nuevas." checked={p.avisos} onCheckedChange={(v) => fijar('avisos', v)} />
      </Grupo>
      <Grupo titulo="Ayuda">
        <Interruptor label="Consejos de Hojita" description="Hojita te explica para qué sirve cada parte. Apagado, no los muestra." checked={p.consejos} onCheckedChange={(v) => fijar('consejos', v)} />
        <Interruptor label="Hojita habla en voz alta" description="Sus consejos traen «Escuchar» para leerlos en voz alta." checked={p.voz} onCheckedChange={(v) => fijar('voz', v)} />
      </Grupo>
      <Grupo titulo="Privacidad">
        <Interruptor label="Enviar datos de rendimiento de este equipo" description="Modelo y capacidad del equipo y cómo va el mapa; nunca tu cuenta ni dónde estás. Al apagarlo se deja de enviar al instante." checked={p.diagnosticoRendimiento !== false} onCheckedChange={(v) => fijar('diagnosticoRendimiento', v)} />
        <EstadoTelemetria />
      </Grupo>
      <Grupo titulo="Información">
        <button type="button" onClick={() => setAcerca(true)} className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left text-sm hover:bg-accent"><InfoIcon className="size-4 text-muted-foreground" />Acerca de SIMDES<span className="num ms-auto text-muted-foreground text-xs">{VERSION}</span></button>
        <button type="button" onClick={() => navegar('/terminos')} className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left text-sm hover:bg-accent"><ScrollTextIcon className="size-4 text-muted-foreground" />Términos de uso</button>
        <button type="button" onClick={() => navegar('/privacidad')} className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left text-sm hover:bg-accent"><ShieldCheckIcon className="size-4 text-muted-foreground" />Aviso de privacidad</button>
      </Grupo>

      </>}

      <AlertDialog open={acerca} onOpenChange={setAcerca}>
        <AlertDialogPopup className="max-w-md">
          <AlertDialogHeader>
            <div className="mb-2 flex items-center gap-3"><Mata className="size-11" /><div className="grid leading-tight"><b className="font-semibold text-lg">SIM<span className="text-primary">DES</span></b><small className="text-muted-foreground text-xs">Milpa Maya Yucatán · versión {VERSION}</small></div></div>
            <AlertDialogTitle>Acerca de SIMDES</AlertDialogTitle>
            <AlertDialogDescription>Plataforma para dimensionar sistemas de riego solar fotovoltaico en milpas mayas de Yucatán. A partir de la parcela y de los datos climatológicos del municipio calcula el déficit de agua, la potencia necesaria y una propuesta de equipo con su costo estimado.</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-1 px-6 pb-2 text-sm">
            <a className="flex items-center justify-between rounded-lg px-2 py-1.5 hover:bg-accent" href="mailto:soporte@simdes.mx">Soporte<span className="text-muted-foreground">soporte@simdes.mx</span></a>
            <a className="flex items-center justify-between rounded-lg px-2 py-1.5 hover:bg-accent" href="https://simdes.mx" target="_blank" rel="noreferrer">Sitio web<span className="text-muted-foreground">simdes.mx</span></a>
            <button type="button" onClick={() => { setAcerca(false); setCreditos(true) }} className="flex items-center justify-between rounded-lg px-2 py-1.5 text-left hover:bg-accent">Créditos del mapa<span className="text-muted-foreground">datos y software libre</span></button>
            <FirmaCicy className="px-2 pt-3" />
            <p className="px-2 pt-2 text-muted-foreground text-xs">© 2026 SIMDES. Unidad de Energía Renovable, Centro de Investigación Científica de Yucatán.</p>
          </div>
          <AlertDialogFooter><AlertDialogClose render={<Button />}>Listo</AlertDialogClose></AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
      <Creditos abierta={creditos} onCerrar={() => setCreditos(false)} />
    </div>
  )
}
