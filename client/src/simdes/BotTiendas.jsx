import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { CheckIcon, ChevronDownIcon, CpuIcon, DropletsIcon, FileTextIcon, Layers2Icon, Loader2Icon, MinusIcon, PauseIcon, SearchIcon, StoreIcon, SunIcon, TriangleAlertIcon, WrenchIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { DropletButton } from '@/components/devl/droplet-button'
import { DripTabs } from '@/components/devl/drip-tabs'
import { LogStream } from '@/components/devl/log-stream'
import { StatusPill } from '@/components/devl/status-pill'
import { WebhookRelay } from '@/components/devl/webhook-relay'
import { cn } from '@/lib/utils'
import { avisoError } from '@/lib/avisos'
import { TIPOS_BUSCABLES, buscarCategoria, buscarTodo, busquedasAhora, escucharBusquedas, olvidarBusqueda, pausarBusqueda, resumenDe, useBusqueda, useBusquedasSel, useEstadoAsistente } from '@/lib/catalogo'
import { IncidentBanner } from '@/components/devl/incident-banner'
import { Sello } from './Marca'
import { Gotita } from './Carga'

const ICONO_TIPO = { todo: <Layers2Icon />, bomba: <DropletsIcon />, panel_solar: <SunIcon />, controlador: <CpuIcon />, tuberia: <WrenchIcon /> }
export const NOMBRE_TIPO = { bomba: 'Bombas', panel_solar: 'Paneles', controlador: 'Controladores', tuberia: 'Accesorios' }
const viva = (b) => b && !b.terminadaEn
/** Qué está haciendo, en palabras cortas (para la píldora y el título). */
const EN_PAUSA = { pausando: 'pausando', pausada: 'en pausa', reanudando: 'reanudando' }
export const queHace = (b) => (!b.terminadaEn && EN_PAUSA[b.estado]) || (b.terminadaEn ? (b.error ? ({ sin_arranque: 'no arrancó', perdida: 'se perdió', servidor: 'no se lanzó' }[b.motivo] ?? 'no se pudo') : resumenDe(b))
  : b.fase === 'cola' ? 'esperando turno' : b.fase === 'buscadores' ? 'buscando tiendas'
    : b.porRevisar ? `página ${b.revisadas ?? 0} de ${b.porRevisar}` : 'revisando tiendas')

/** Lo que dice la pastilla del relé y el botón: en qué va, o lo que dejó al terminar. */
function pastillaDe(b) {
  const terminada = Boolean(b.terminadaEn) || b.estado === 'pausada'
  return b.estado === 'pausada' && !b.terminadaEn ? 'en pausa' : terminada ? resumenDe(b) : b.fase === 'tiendas' && b.porRevisar ? `${b.revisadas ?? 0} de ${b.porRevisar} páginas` : b.fase === 'buscadores' ? 'buscando tiendas' : 'esperando turno'
}

/** Lo que el relé de devl pinta: las tres últimas tiendas que abrió el bot, con su estado real. */
function estadoDelRele(b) {
  const ultimas = (b.tiendas ?? []).slice(-3)
  const tres = [...ultimas, ...Array(3 - ultimas.length).fill(null)]
  // En pausa la tienda que leía se queda quieta, como al terminar.
  const terminada = Boolean(b.terminadaEn) || b.estado === 'pausada'
  const leyendo = (t) => t.estado === 'leyendo' && !terminada
  return {
    endpoints: tres.map((t) => ({ name: t?.dominio ?? 'En espera', path: '', icon: t?.pdf ? FileTextIcon : StoreIcon })),
    estado: {
      // Descartada = error (sacudida y rebote, sin reintento). Aviso = ámbar: la tienda sirve, no dio esto.
      ends: tres.map((t) => (!t ? 'idle' : t.estado === 'descartada' ? 'fail' : t.estado === 'aviso' ? 'aviso' : leyendo(t) ? 'pending' : 'ok')),
      etiquetas: tres.map((t) => (!t ? null : t.estado === 'descartada' ? 'descartada' : t.estado === 'aviso' ? (t.etiqueta ?? 'aviso') : t.guardados ? `+${t.guardados}` : leyendo(t) ? null : 'revisada')),
      detalles: tres.map((t) => (!t ? 'en espera'
        : t.estado === 'descartada' ? `${t.pdf ? 'PDF descartado' : 'descartada'}${t.motivo ? `, ${t.motivo}` : ''}`
          : t.estado === 'aviso' ? `aviso, ${t.motivo ?? 'revisar'}`
            : `${leyendo(t) ? (t.pdf ? 'leyendo PDF' : t.listado ? `abriendo ${t.listado} del listado` : 'revisando') : 'revisada'}${t.guardados ? `, ${t.guardados} ${t.guardados === 1 ? 'guardado' : 'guardados'}` : ''}`)),
      pastilla: pastillaDe(b),
      signed: b.fase === 'tiendas' || Boolean(b.terminadaEn),
      entrando: !terminada && b.fase !== 'tiendas',
    },
  }
}

/**
 * El bot que busca candidatos en tiendas: se elige el alcance (solo una categoría o
 * de todo), se lanza, y el relé de devl enseña las tiendas que de verdad está leyendo
 * (lo publica el worker por el hub); al lado, la bitácora y lo que lleva.
 * Cada clic hace UNA consulta por categoría (~1 min); la siguiente la pide el siguiente.
 */
/**
 * Si el asistente está apagado o muy atrasado, se dice ANTES de pedir nada (incident-banner
 * de devl), no se descubre por la búsqueda que nunca arranca.
 */
function AvisoAsistente() {
  // Su propio sondeo (cada 30 s): solo esta pieza se vuelve a pintar, no el panel entero.
  const estado = useEstadoAsistente()
  if (!estado) return null
  const apagado = estado.desconocido || estado.worker === false
  const atrasado = !apagado && (estado.fila ?? 0) > 30
  if (!apagado && !atrasado) return null
  // En palabras de quien lo usa: qué pasa y qué puede hacer. Nada de «worker», «fila» ni
  // nombres de servicios, y que quede claro que lo que pida no se pierde.
  // Sin Redis no hay dónde guardar la búsqueda: ahí no se promete que «queda en espera».
  const sinFila = estado.redis === false
  const titulo = estado.desconocido ? 'No se pudo comprobar el buscador de tiendas'
    : apagado ? 'El buscador de tiendas está detenido' : 'Hay búsquedas en espera'
  const mensaje = estado.desconocido
    ? 'Puede ser un problema de conexión. Si tu búsqueda no empieza en unos minutos, repórtalo al administrador del sistema.'
    : sinFila
      ? 'Por ahora no se pueden pedir búsquedas. Repórtalo al administrador del sistema.'
      : apagado
        ? 'Las búsquedas que pidas quedan en espera y empiezan automáticamente cuando el buscador vuelva a funcionar. Si sigue detenido, repórtalo al administrador del sistema.'
        : `Hay ${estado.fila} búsquedas antes que la tuya. Empezará automáticamente cuando le toque.`
  return (
    <IncidentBanner incrustada dismissible={false} className="border-b"
      etapas={[{ id: 'aviso', label: estado.desconocido ? 'Sin conexión' : apagado ? 'Detenido' : 'En espera', tono: apagado ? 'destructive' : 'warning' }]}
      updates={[{ id: 'estado', stage: 'aviso', at: 'ahora', message: mensaje }]}
      title={titulo} subtitulo="se revisa cada 30 segundos" textoActualizaciones={() => 'ver detalle'} />
  )
}

// Minimizado o abierto: lo recuerda el aparato (las dos pantallas que lo usan comparten la clave).
const CLAVE_MINI = 'simdes:bot-minimizado'
const leerMini = () => { try { return localStorage.getItem(CLAVE_MINI) === '1' } catch { return false } }
const guardarMini = (v) => { try { localStorage.setItem(CLAVE_MINI, v ? '1' : '0') } catch { /* sin almacenamiento: vale esta visita */ } }

/* La tira de pastillas se desliza de lado; el desvanecido de la orilla derecha avisa que hay más
   (el padding final deja la última fuera de la zona desvanecida cuando se llega al tope). */
const BANDEJA = 'flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] [mask-image:linear-gradient(to_right,black_calc(100%-1.25rem),transparent)] snap-x scroll-px-4'

/**
 * Una pastilla por categoría con su avance; tocarla la pone en el relé (sin `elegir`, solo informa).
 * Cada una se suscribe SOLO a su búsqueda: un paso de otra categoría no la vuelve a pintar.
 */
const Pastilla = memo(function Pastilla({ tipo, activa, elegir }) {
  const b = useBusqueda(`categoria:${tipo}`)
  if (!b) return null
  const Cuerpo = elegir ? 'button' : 'span'
  const quitable = elegir && !viva(b)
  // El relleno es el mismo a los dos lados (la ✕ es un círculo de 1.5 rem a 0.375 rem de la orilla, como arriba y abajo);
  // en rem, así que crece con el texto grande. La píldora de estado va sin su propio borde: ya está dentro de la pastilla.
  return (
    <span className={cn('flex min-h-9 shrink-0 snap-start items-center rounded-full border ps-3 transition-colors', quitable ? 'pe-1.5' : 'pe-3', activa && elegir ? 'border-primary/40 bg-primary/8' : 'bg-background')}>
      <Cuerpo {...(elegir ? { type: 'button', onClick: () => elegir(b.clave) } : {})} className="flex items-center gap-2 py-1 text-xs">
        <b className="font-medium">{NOMBRE_TIPO[tipo]}</b>
        {b.error ? <span className="text-destructive-foreground">{queHace(b)}</span>
          : <StatusPill size="sm" className="h-auto border-0 bg-transparent p-0 shadow-none" phases={[queHace(b)]} done={Boolean(b.terminadaEn)} doneLabel={queHace(b)} />}
      </Cuerpo>
      {quitable && <Button size="icon-xs" variant="ghost" className="ms-1.5" aria-label={`Quitar ${NOMBRE_TIPO[tipo]}`} onClick={() => olvidarBusqueda(b.clave)}><XIcon /></Button>}
    </span>
  )
})
function Pastillas({ tipos, foco, elegir }) {
  return tipos.map((t) => <Pastilla key={t} tipo={t} activa={foco === `categoria:${t}`} elegir={elegir} />)
}

/** El texto del botón cambia con el deslizamiento corto de StatusPill (sube 10 px y se funde), sin blur. */
function EtiquetaDeslizante({ texto }) {
  const reduce = useReducedMotion()
  return (
    <span className="relative inline-flex h-5 min-w-0 items-center justify-center overflow-hidden">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={texto} className="truncate whitespace-nowrap" transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}
          initial={reduce ? { opacity: 0 } : { y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={reduce ? { opacity: 0 } : { y: -10, opacity: 0 }}>
          {texto}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

/* Lo que cada pieza de abajo pide a las búsquedas: un dato chico y comparable (cadena o booleano), para que
   un paso de cualquier búsqueda solo repinte a quien cambió de verdad (useBusquedasSel). */
const claveDe = (t) => `categoria:${t}`
const conDatosDe = (todas) => TIPOS_BUSCABLES.filter((t) => todas[claveDe(t)]).join(',')
const hayVivaDe = (todas) => TIPOS_BUSCABLES.some((t) => viva(todas[claveDe(t)]))
function focoDe(todas, alcance, visto) {
  if (todas[visto]) return visto
  const tipos = alcance === 'todo' ? TIPOS_BUSCABLES : [alcance]
  const conDatos = conDatosDe(todas).split(',').filter(Boolean)
  const t = tipos.find((k) => viva(todas[claveDe(k)])) ?? conDatos.find((k) => tipos.includes(k)) ?? conDatos[0]
  return todas[claveDe(t)] ? claveDe(t) : null
}
/** Qué dice el botón mientras corre: en qué categoría va y cuánto lleva (lo mismo que la píldora del relé), o «En pausa». '' = no corre. */
function textoVivoDe(todas, alcance) {
  const bs = (alcance === 'todo' ? TIPOS_BUSCABLES : [alcance]).map((t) => todas[claveDe(t)])
  if (!bs.some(viva)) return ''
  const enMarcha = bs.find((b) => viva(b) && b.estado !== 'pausada')
  return enMarcha ? `${NOMBRE_TIPO[enMarcha.clave.split(':')[1]]}, ${pastillaDe(enMarcha)}` : 'En pausa'
}

/** El botón de lanzar: se suscribe solo a su texto; al terminar enseña lo que dejó unos segundos. */
function BotonBuscar({ alcance, lanzar }) {
  const vivo = useBusquedasSel((todas) => textoVivoDe(todas, alcance))
  const corriendo = vivo !== ''
  const [recienTerminada, setRecienTerminada] = useState(null)
  const eraCorriendo = useRef(corriendo)
  useEffect(() => {
    let id
    if (eraCorriendo.current && !corriendo) {
      const todas = busquedasAhora()
      const suma = (campo) => (alcance === 'todo' ? TIPOS_BUSCABLES : [alcance]).reduce((n, t) => n + (todas[claveDe(t)]?.[campo] ?? 0), 0)
      setRecienTerminada(resumenDe({ nuevos: suma('nuevos'), actualizados: suma('actualizados'), fuentes: suma('fuentes') }))
      id = setTimeout(() => setRecienTerminada(null), 6000)
    }
    eraCorriendo.current = corriendo
    return () => clearTimeout(id)
  }, [corriendo]) // eslint-disable-line react-hooks/exhaustive-deps
  const texto = corriendo ? vivo : recienTerminada ?? (alcance === 'todo' ? 'Buscar de todo' : `Buscar ${NOMBRE_TIPO[alcance].toLowerCase()}`)
  return (
    // Hermano menor de «Nueva parcela» (App.jsx): mismo botón de gota, mismo disco con su icono, pero con UNA sola capa de sombra
    // y un resalte más corto, para ser lo principal de su tarjeta sin opacar la acción principal de la app.
    <span className={ENVOLTORIO_BOTON}>
      <DropletButton className="h-10 w-full min-w-0 ps-2 pe-5 font-semibold pointer-coarse:h-11" disabled={corriendo} onClick={lanzar}>
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary-foreground/20 transition-transform duration-500 ease-(--resorte) group-hover/buscar:-rotate-12 group-hover/buscar:scale-110 motion-reduce:transition-none">
          {corriendo ? <Loader2Icon className="size-3.5 animate-spin motion-reduce:animate-none" /> : <SearchIcon className="size-3.5" />}
        </span>
        <EtiquetaDeslizante texto={texto} />
      </DropletButton>
    </span>
  )
}
// Ancho fijo en todos sus estados: el texto vivo se recorta en vez de ensanchar el botón. En el teléfono, a lo ancho.
const ENVOLTORIO_BOTON = 'group/buscar inline-flex min-w-0 rounded-full shadow-[0_1px_2px_color-mix(in_srgb,var(--primary)_30%,transparent)] transition-transform duration-300 ease-(--resorte) hover:scale-[1.02] active:scale-[0.98] has-disabled:hover:scale-100 motion-reduce:transition-none @max-xl:w-full @xl:w-56'

/** El bloque que enseña la búsqueda elegida; se suscribe a ella sola. */
function ReleDe({ clave }) {
  const b = useBusqueda(clave)
  return b ? <Rele b={b} /> : null
}

export function BotTiendas({ inicial = 'todo', className }) {
  const [mini, setMiniEstado] = useState(leerMini)
  const setMini = (v) => { setMiniEstado(v); guardarMini(v) }
  const [alcance, setAlcance] = useState(inicial)
  const [visto, setVisto] = useState(null)
  const conDatosTxt = useBusquedasSel(conDatosDe)
  const conDatos = useMemo(() => conDatosTxt.split(',').filter(Boolean), [conDatosTxt])
  const hayViva = useBusquedasSel(hayVivaDe)
  const reduce = useReducedMotion()
  const claveFoco = useBusquedasSel((todas) => focoDe(todas, alcance, visto))

  const lanzar = async () => {
    try {
      if (alcance === 'todo') await buscarTodo()
      else await buscarCategoria(alcance)
      setVisto(null)
    } catch (err) { avisoError(err, 'No se pudo lanzar la búsqueda.') }
  }

  return (
    <section className={cn('@container overflow-hidden rounded-2xl border bg-card', className)}>
      <header className="px-4 pt-1.5 pb-3">
        {/* El título ES el botón de plegar (patrón de acordeón): toda la fila se toca, el chevron
            queda arriba a la derecha y gira al abrir. Mínimo 44 px de alto con el dedo. */}
        <h2 className="font-semibold text-[15px] leading-tight">
          <button type="button" aria-expanded={!mini} onClick={() => setMini(!mini)}
            className="-mx-4 flex min-h-11 w-[calc(100%+2rem)] cursor-pointer touch-manipulation items-center justify-between gap-3 px-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            <span className="flex min-w-0 items-center gap-3">
              <motion.span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"
                animate={hayViva && !reduce ? { scale: [1, 1.08, 1] } : { scale: 1 }}
                transition={hayViva && !reduce ? { duration: 2.4, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.2 }}>
                <StoreIcon className="size-4" />
              </motion.span>
              <span className="min-w-0">Buscar candidatos en tiendas</span>
            </span>
            <ChevronDownIcon aria-hidden className={cn('size-5 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none', !mini && 'rotate-180')} />
          </button>
        </h2>
        {/* Minimizado, el bot sigue: aquí queda lo que lleva y la campana de avisos lo enseña paso a paso. */}
        <AnimatePresence initial={false} mode="popLayout">
          <motion.p key={mini ? 'mini' : 'abierto'} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16 }} className="ps-11 text-muted-foreground text-xs">
            {!mini ? 'Lo que encuentre llega a Candidatos para revisarlo: nada entra solo al catálogo.'
              : hayViva ? 'Buscando, y lo sigues también en la campana de avisos' : 'Toca para abrir el buscador'}
          </motion.p>
        </AnimatePresence>
        {mini && conDatos.length > 0 && <div className={cn(BANDEJA, '-mx-4 mt-2.5')}><Pastillas tipos={conDatos} /></div>}
      </header>

      <AvisoAsistente />
      <AnimatePresence initial={false}>
        {!mini && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }} className="overflow-hidden">
            {/* Qué buscar: las mismas pestañas de gota de la tarjeta de abajo (en angosto, solo la elegida dice su
                nombre y las demás su icono, así que caben sin cortarse). El botón, a lo ancho en el teléfono. */}
            <div className="grid gap-3 px-4 pb-4 @xl:grid-cols-[minmax(0,36rem)_auto] @xl:items-center @xl:justify-start">
              <DripTabs orientation="horizontal" aria-label="Qué buscar" value={alcance} onValueChange={setAlcance}
                className="rounded-xl shadow-none [&>[role=tablist]]:border-b-0 pointer-coarse:[&_[role=tab]]:h-10"
                items={[{ value: 'todo', label: 'De todo', icon: ICONO_TIPO.todo }, ...TIPOS_BUSCABLES.map((t) => ({ value: t, label: NOMBRE_TIPO[t], icon: ICONO_TIPO[t] }))]} />
              <BotonBuscar alcance={alcance} lanzar={lanzar} />
            </div>
            {conDatos.length > 0 && claveFoco && (
              <>
                <div className={cn(BANDEJA, 'border-y py-2.5')}>
                  <Pastillas tipos={conDatos} foco={claveFoco} elegir={setVisto} />
                </div>
                <ReleDe clave={claveFoco} />
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}

const capital = (t) => t.charAt(0).toUpperCase() + t.slice(1)
const textoTienda = (t, terminada) => (t.estado === 'en_pausa' ? 'en pausa' : t.estado === 'leyendo' && !terminada ? (t.pdf ? 'leyendo PDF' : t.listado ? `abriendo ${t.listado}` : 'revisando') : t.estado === 'descartada' ? (t.pdf ? 'PDF descartado' : 'descartada') : t.estado === 'aviso' ? (t.motivo ?? 'aviso') : 'revisada')

/** Memo: se vuelve a pintar solo cuando avanza SU búsqueda (cambia su objeto), no con las demás. */
export const Rele = memo(function Rele({ b }) {
  const { endpoints, estado } = useMemo(() => estadoDelRele(b), [b])
  const [tipo] = b.clave.split(':').slice(1)
  const terminada = Boolean(b.terminadaEn)
  const enPausa = !terminada && b.estado === 'pausada'
  const tiendas = b.tiendas ?? []
  // La bitácora: las líneas que ya hay, y las nuevas según llegan del hub.
  const subscribe = useCallback((push) => {
    let vistas = busquedasAhora()[b.clave]?.pasos?.length ?? 0
    return escucharBusquedas((todas) => {
      const ps = todas[b.clave]?.pasos ?? []
      ps.slice(vistas).forEach(push)
      vistas = ps.length
    })
  }, [b.clave])
  return (
    <div className="grid gap-4 p-4 @3xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] @3xl:items-start">
      <WebhookRelay hue="simdes" className="max-w-none" estado={estado} endpoints={endpoints} iconoCentro={Sello}
        source="SIMDES" event={b.consulta ? `«${b.consulta}»` : b.clave.startsWith('categoria:') ? `${NOMBRE_TIPO[tipo]?.toLowerCase() ?? ''} en tiendas de México` : 'más tiendas de este equipo'}
        relayName="Asistente" relayDetail="revisando páginas"
        title={terminada ? (b.error ? ({ sin_arranque: 'Búsqueda sin arrancar', perdida: 'Asistente sin responder', servidor: 'No se pudo lanzar la búsqueda' }[b.motivo] ?? 'Búsqueda detenida') : capital(resumenDe(b))) : b.fase === 'cola' ? 'Esperando turno' : b.fase === 'buscadores' ? 'Buscando tiendas' : (b.paso ?? 'Revisando tiendas')}
        description={terminada
          ? (b.error ?? b.nota ?? (typeof b.quedan === 'number' ? (b.quedan > 0 ? `Consulta ${b.consultaN} de ${b.consultas}, faltan ${b.quedan}` : `Las ${b.consultas} consultas, hechas`) : 'Guardado en Candidatos'))
          : b.fase === 'cola' ? 'En la fila del servidor' : tiendas.length ? `${tiendas.length} ${tiendas.length === 1 ? 'tienda revisada' : 'tiendas revisadas'}${tiendas.some((t) => t.estado === 'descartada') ? `, ${tiendas.filter((t) => t.estado === 'descartada').length} descartadas` : ''}${tiendas.some((t) => t.estado === 'aviso') ? `, ${tiendas.filter((t) => t.estado === 'aviso').length} con aviso` : ''}` : 'Ninguna tienda todavía'} />
      <div className="grid min-w-0 gap-2">
        {/* Alto fijo (tres filas de pastillas, cuatro desde @3xl, lo más nuevo primero y lo demás se desliza): el bloque no crece ni se encoge
            al empezar, al sumar tiendas ni al terminar. */}
        <ul aria-label="Tiendas que abrió" className="flex h-[5.25rem] flex-wrap @3xl:h-[7.125rem] content-start gap-1.5 overflow-y-auto overscroll-contain">
          {[...tiendas].reverse().map((t) => (enPausa && t.estado === 'leyendo' ? { ...t, estado: 'en_pausa' } : t)).map((t) => (
            <li key={t.dominio} className={cn('inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-xs', t.estado === 'leyendo' && !terminada ? 'border-primary/40 bg-primary/8 text-foreground' : t.estado === 'aviso' ? 'border-warning/50 bg-warning/8 text-foreground' : 'text-muted-foreground', t.estado === 'descartada' && 'border-dashed')}>
              {t.estado === 'leyendo' && !terminada ? <Gotita className="text-primary" label="Revisando la tienda" /> : t.estado === 'descartada' ? <MinusIcon className="size-3" /> : t.estado === 'aviso' ? <TriangleAlertIcon className="size-3 text-warning-foreground" /> : t.estado === 'en_pausa' ? <PauseIcon className="size-3 text-warning-foreground" /> : <CheckIcon className="size-3 text-success-foreground" />}
              <span className={t.estado === 'descartada' ? 'line-through decoration-muted-foreground/50' : 'text-foreground'}>{t.dominio}</span>
              <span>{textoTienda(t, terminada)}</span>
              {t.guardados ? <b className="font-medium text-success-foreground">+{t.guardados} {t.guardados === 1 ? 'guardado' : 'guardados'}</b> : null}
            </li>
          ))}
        </ul>
        <LogStream key={b.clave} title="Bitácora del asistente" initialLines={b.pasos ?? []} subscribe={subscribe} foldAfter={4} className="max-w-none [--alto-log:15rem]"
          corrida={`${b.clave}-${b.arrancadaEn}`}
          terminal={{
            titulo: `asistente: ${tipo && b.clave.startsWith('categoria:') ? NOMBRE_TIPO[tipo]?.toLowerCase() : 'más tiendas'}`,
            comando: b.clave.startsWith('categoria:') ? `buscar ${NOMBRE_TIPO[tipo]?.toLowerCase() ?? ''}${b.consulta ? ` «${b.consulta}»` : ''}` : `buscar ${b.titulo?.toLowerCase() ?? 'más tiendas'}`,
            enCurso: !terminada && !enPausa,
            estado: terminada ? (b.error ? 'fallo' : 'listo') : enPausa ? 'quieto' : 'corriendo',
            // Pausar detiene al bot de verdad (solo las de categoría y ya registradas en la base).
            control: !terminada && b.busquedaId && b.clave.startsWith('categoria:')
              ? { estado: b.estado ?? 'corriendo', pidiendo: b.pidiendo, bloqueadaHasta: b.bloqueadaHasta, alternar: (pausar) => pausarBusqueda(b.clave, pausar) } : null,
            resumen: enPausa ? 'En pausa, lo encontrado ya está en Candidatos' : terminada ? (b.error ? 'No terminó bien' : <>{resumenDe(b)}<span className="text-muted-foreground"> ({tiendas.length} {tiendas.length === 1 ? 'tienda' : 'tiendas'})</span></>) : null,
            desde: b.arrancadaEn, hasta: enPausa ? b.pausadaEn : b.terminadaEn,
          }} />
      </div>
    </div>
  )
})
