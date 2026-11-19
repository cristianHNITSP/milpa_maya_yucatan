import { useCallback, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, FileTextIcon, MinusIcon, PauseIcon, SearchIcon, StoreIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { DropletButton } from '@/components/devl/droplet-button'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { LogStream } from '@/components/devl/log-stream'
import { StatusPill } from '@/components/devl/status-pill'
import { WebhookRelay } from '@/components/devl/webhook-relay'
import { cn } from '@/lib/utils'
import { avisoError } from '@/lib/avisos'
import { TIPOS_BUSCABLES, buscarCategoria, buscarTodo, busquedasAhora, escucharBusquedas, olvidarBusqueda, pausarBusqueda, useBusquedas, useEstadoAsistente } from '@/lib/catalogo'
import { IncidentBanner } from '@/components/devl/incident-banner'
import { Gotita } from './Carga'

export const NOMBRE_TIPO = { bomba: 'Bombas', panel_solar: 'Paneles', controlador: 'Controladores', tuberia: 'Accesorios' }
const viva = (b) => b && !b.terminadaEn
/** Qué está haciendo, en palabras cortas (para la píldora y el título). */
const EN_PAUSA = { pausando: 'pausando', pausada: 'en pausa', reanudando: 'reanudando' }
export const queHace = (b) => (!b.terminadaEn && EN_PAUSA[b.estado]) || (b.terminadaEn ? (b.error ? ({ sin_arranque: 'no arrancó', perdida: 'se perdió', servidor: 'no se lanzó' }[b.motivo] ?? 'no se pudo') : `${b.nuevos ?? 0} ${b.nuevos === 1 ? 'nuevo' : 'nuevos'}`)
  : b.fase === 'cola' ? 'esperando turno' : b.fase === 'buscadores' ? 'buscando tiendas'
    : b.porRevisar ? `página ${b.revisadas ?? 0} de ${b.porRevisar}` : 'revisando tiendas')

/** Lo que el relé de devl pinta: las tres últimas tiendas que abrió el bot, con su estado real. */
function estadoDelRele(b) {
  const ultimas = (b.tiendas ?? []).slice(-3)
  const tres = [...ultimas, ...Array(3 - ultimas.length).fill(null)]
  // En pausa la tienda que leía se queda quieta, como al terminar.
  const terminada = Boolean(b.terminadaEn) || b.estado === 'pausada'
  return {
    endpoints: tres.map((t) => ({ name: t?.dominio ?? 'En espera', path: '', icon: t?.pdf ? FileTextIcon : StoreIcon })),
    estado: {
      ends: tres.map((t) => (!t || t.estado === 'descartada' ? 'idle' : t.estado === 'leyendo' && !terminada ? 'pending' : 'ok')),
      etiquetas: tres.map((t) => (!t ? null : t.guardados ? `+${t.guardados}` : t.estado === 'descartada' ? 'descartada' : t.estado === 'leyendo' && !terminada ? null : 'revisada')),
      detalles: tres.map((t) => (!t ? 'en espera' : `${t.estado === 'descartada' ? (t.pdf ? 'PDF descartado' : 'descartada') : t.estado === 'leyendo' && !terminada ? (t.pdf ? 'leyendo PDF' : 'revisando') : 'revisada'}${t.guardados ? `, ${t.guardados} ${t.guardados === 1 ? 'guardado' : 'guardados'}` : ''}`)),
      pastilla: b.estado === 'pausada' && !b.terminadaEn ? 'en pausa' : terminada ? `${b.nuevos ?? 0} ${b.nuevos === 1 ? 'nuevo' : 'nuevos'}` : b.fase === 'tiendas' && b.porRevisar ? `${b.revisadas ?? 0} de ${b.porRevisar} páginas` : b.fase === 'buscadores' ? 'buscando tiendas' : 'esperando turno',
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
function AvisoAsistente({ estado }) {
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

/** Una pastilla por categoría con su avance; tocarla la pone en el relé (sin `elegir`, solo informa). */
function Pastillas({ busquedas, tipos, foco, elegir }) {
  return tipos.map((t) => {
    const b = busquedas[`categoria:${t}`]
    const activa = foco?.clave === b.clave
    const Cuerpo = elegir ? 'button' : 'span'
    return (
      <span key={t} className={cn('flex shrink-0 items-center gap-1 rounded-full border ps-1 transition-colors', activa && elegir ? 'border-primary/40 bg-primary/8' : 'bg-background')}>
        <Cuerpo {...(elegir ? { type: 'button', onClick: () => elegir(b.clave) } : {})} className={cn('flex items-center gap-2 py-1 ps-2 text-xs', !elegir && 'pe-2')}>
          <b className="font-medium">{NOMBRE_TIPO[t]}</b>
          {b.error ? <span className="text-destructive-foreground">{queHace(b)}</span>
            : <StatusPill size="sm" phases={[queHace(b)]} done={Boolean(b.terminadaEn)} doneLabel={queHace(b)} />}
        </Cuerpo>
        {elegir && !viva(b) && <Button size="icon-xs" variant="ghost" aria-label={`Quitar ${NOMBRE_TIPO[t]}`} onClick={() => olvidarBusqueda(b.clave)}><XIcon /></Button>}
      </span>
    )
  })
}

export function BotTiendas({ inicial = 'todo', className }) {
  const [mini, setMiniEstado] = useState(leerMini)
  const setMini = (v) => { setMiniEstado(v); guardarMini(v) }
  const busquedas = useBusquedas()
  const estado = useEstadoAsistente()
  const [alcance, setAlcance] = useState(inicial)
  const [visto, setVisto] = useState(null)
  const tipos = alcance === 'todo' ? TIPOS_BUSCABLES : [alcance]
  const corriendo = tipos.some((t) => viva(busquedas[`categoria:${t}`]))
  const conDatos = TIPOS_BUSCABLES.filter((t) => busquedas[`categoria:${t}`])
  const foco = busquedas[visto] ?? busquedas[`categoria:${tipos.find((t) => viva(busquedas[`categoria:${t}`])) ?? conDatos.find((t) => tipos.includes(t)) ?? conDatos[0]}`]

  const lanzar = async () => {
    try {
      if (alcance === 'todo') await buscarTodo()
      else await buscarCategoria(alcance)
      setVisto(null)
    } catch (err) { avisoError(err, 'No se pudo lanzar la búsqueda.') }
  }

  return (
    <section className={cn('@container overflow-hidden rounded-2xl border bg-card', className)}>
      <header className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 transition-[border-color]', mini ? 'border-transparent' : 'border-b')}>
        <div className="min-w-[min(100%,14rem)] flex-1">
          <h2 className="font-semibold text-[15px] leading-tight">Buscar candidatos en tiendas</h2>
          {/* Minimizado, el bot sigue: aquí queda lo que lleva y la campana de avisos lo enseña paso a paso. */}
          <AnimatePresence initial={false} mode="popLayout">
            <motion.p key={mini ? 'mini' : 'abierto'} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16 }} className="text-muted-foreground text-xs">
              {!mini ? 'Lo que encuentre llega a Candidatos para revisarlo: nada entra solo al catálogo.'
                : conDatos.some((t) => viva(busquedas[`categoria:${t}`])) ? 'Buscando · también en la campana de avisos' : 'Minimizado'}
            </motion.p>
          </AnimatePresence>
        </div>
        {mini ? (
          <div className="flex max-w-full gap-2 overflow-x-auto [scrollbar-width:none]"><Pastillas busquedas={busquedas} tipos={conDatos} /></div>
        ) : (
          <>
            <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
              <LiquidSegments size="sm" aria-label="Qué buscar" value={alcance} onValueChange={setAlcance} className="touch-pan-x"
                options={[{ value: 'todo', label: 'De todo' }, ...TIPOS_BUSCABLES.map((t) => ({ value: t, label: `Solo ${NOMBRE_TIPO[t].toLowerCase()}` }))]} />
            </div>
            <DropletButton size="sm" disabled={corriendo} onClick={lanzar}><SearchIcon />{corriendo ? (tipos.every((t) => !viva(busquedas[`categoria:${t}`]) || busquedas[`categoria:${t}`].estado === 'pausada') ? 'En pausa' : 'Buscando…') : alcance === 'todo' ? 'Buscar de todo' : `Buscar ${NOMBRE_TIPO[alcance].toLowerCase()}`}</DropletButton>
          </>
        )}
        <Button size="icon-sm" variant="ghost" className="text-muted-foreground" aria-expanded={!mini} aria-label={mini ? 'Abrir el buscador' : 'Minimizar el buscador'} title={mini ? 'Abrir' : 'Minimizar'} onClick={() => setMini(!mini)}>
          {mini ? <ChevronDownIcon /> : <ChevronUpIcon />}
        </Button>
      </header>

      <AvisoAsistente estado={estado} />
      <AnimatePresence initial={false}>
        {!mini && conDatos.length > 0 && foco && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }} className="overflow-hidden">
            <div className="flex gap-2 overflow-x-auto border-b px-4 py-2.5 [scrollbar-width:none]">
              <Pastillas busquedas={busquedas} tipos={conDatos} foco={foco} elegir={setVisto} />
            </div>
            <Rele b={foco} />
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}

export function Rele({ b }) {
  const { endpoints, estado } = estadoDelRele(b)
  const [tipo] = b.clave.split(':').slice(1)
  const terminada = Boolean(b.terminadaEn)
  const enPausa = !terminada && b.estado === 'pausada'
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
      <WebhookRelay hue="emerald" className="max-w-none" estado={estado} endpoints={endpoints}
        source="SIMDES" event={b.consulta ? `«${b.consulta}»` : b.clave.startsWith('categoria:') ? `${NOMBRE_TIPO[tipo]?.toLowerCase() ?? ''} en tiendas de México` : 'más tiendas de este equipo'}
        relayName="Asistente" relayDetail="revisando páginas"
        title={terminada ? (b.error ? ({ sin_arranque: 'Búsqueda sin arrancar', perdida: 'Asistente sin responder', servidor: 'No se pudo lanzar la búsqueda' }[b.motivo] ?? 'Búsqueda detenida') : b.nuevos ? `${b.nuevos} ${b.nuevos === 1 ? 'candidato nuevo' : 'candidatos nuevos'}` : 'Sin candidatos nuevos') : b.fase === 'cola' ? 'Esperando turno' : b.fase === 'buscadores' ? 'Buscando tiendas' : (b.paso ?? 'Revisando tiendas')}
        description={terminada
          ? (b.error ?? b.nota ?? (typeof b.quedan === 'number' ? (b.quedan > 0 ? `Consulta ${b.consultaN} de ${b.consultas} · faltan ${b.quedan}` : `Las ${b.consultas} consultas, hechas`) : 'Guardado en Candidatos'))
          : b.fase === 'cola' ? 'En la fila del servidor' : (b.tiendas ?? []).length ? `${(b.tiendas ?? []).length} ${(b.tiendas ?? []).length === 1 ? 'tienda revisada' : 'tiendas revisadas'}${(b.tiendas ?? []).some((t) => t.estado === 'descartada') ? ` · ${(b.tiendas ?? []).filter((t) => t.estado === 'descartada').length} descartadas` : ''}` : 'Ninguna tienda todavía'} />
      <div className="grid min-w-0 gap-2">
        {(b.tiendas ?? []).length > 0 && (
          <ul aria-label="Tiendas que abrió" className="flex flex-wrap gap-1.5">
            {b.tiendas.map((t) => ({ ...t, estado: enPausa && t.estado === 'leyendo' ? 'en_pausa' : t.estado })).map((t) => (
              <li key={t.dominio} className={cn('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs', t.estado === 'leyendo' && !terminada ? 'border-primary/40 bg-primary/8 text-foreground' : 'text-muted-foreground', t.estado === 'descartada' && 'border-dashed')}>
                {t.estado === 'leyendo' && !terminada ? <Gotita className="text-primary" label="Revisando la tienda" /> : t.estado === 'descartada' ? <MinusIcon className="size-3" /> : t.estado === 'en_pausa' ? <PauseIcon className="size-3 text-warning-foreground" /> : <CheckIcon className="size-3 text-success-foreground" />}
                <span className={t.estado === 'descartada' ? 'line-through decoration-muted-foreground/50' : 'text-foreground'}>{t.dominio}</span>
                <span>{t.estado === 'en_pausa' ? 'en pausa' : t.estado === 'leyendo' && !terminada ? (t.pdf ? 'leyendo PDF' : 'revisando') : t.estado === 'descartada' ? (t.pdf ? 'PDF descartado' : 'descartada') : 'revisada'}</span>
                {t.guardados ? <b className="font-medium text-success-foreground">+{t.guardados} {t.guardados === 1 ? 'guardado' : 'guardados'}</b> : null}
              </li>
            ))}
          </ul>
        )}
        <LogStream key={`${b.clave}-${b.arrancadaEn}`} title="Bitácora del asistente" initialLines={b.pasos ?? []} subscribe={subscribe} foldAfter={4} className="max-w-none [--alto-log:15rem]"
          terminal={{
            titulo: `asistente — ${tipo && b.clave.startsWith('categoria:') ? NOMBRE_TIPO[tipo]?.toLowerCase() : 'más tiendas'}`,
            comando: b.clave.startsWith('categoria:') ? `buscar ${NOMBRE_TIPO[tipo]?.toLowerCase() ?? ''}${b.consulta ? ` «${b.consulta}»` : ''}` : `buscar ${b.titulo?.toLowerCase() ?? 'más tiendas'}`,
            enCurso: !terminada && !enPausa,
            estado: terminada ? (b.error ? 'fallo' : 'listo') : enPausa ? 'quieto' : 'corriendo',
            // Pausar detiene al bot de verdad (solo las de categoría y ya registradas en la base).
            control: !terminada && b.busquedaId && b.clave.startsWith('categoria:')
              ? { estado: b.estado ?? 'corriendo', pidiendo: b.pidiendo, bloqueadaHasta: b.bloqueadaHasta, alternar: (pausar) => pausarBusqueda(b.clave, pausar) } : null,
            resumen: enPausa ? 'En pausa · lo encontrado ya está en Candidatos' : terminada ? (b.error ? 'No terminó bien' : <>{b.nuevos ?? 0} {b.nuevos === 1 ? 'nuevo' : 'nuevos'} por revisar<span className="text-muted-foreground"> · {(b.tiendas ?? []).length} {(b.tiendas ?? []).length === 1 ? 'tienda' : 'tiendas'}</span></>) : null,
            desde: b.arrancadaEn, hasta: enPausa ? b.pausadaEn : b.terminadaEn,
          }} />
      </div>
    </div>
  )
}
