import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { StoreIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { Spinner, reloj } from '@/components/devl/terminal'
import { activarBusquedas, marcarBusquedasVistas, ocultarAvisoBusqueda, useBusquedas, useHistorialBusquedas } from '@/lib/catalogo'
import { usePreferencias } from '@/lib/preferencias'
import { cn } from '@/lib/utils'
import { NotificationCentre } from '@/components/devl/notification-centre'
import { useAvisosUsuario } from '@/lib/avisosUsuario'
import { useAuth } from '@/lib/sesion'
import { navegar } from '@/lib/ruta'
import { Hojita } from './Hojita'
import { suscribir } from '@/lib/hub'
import { avisoAdvertencia, avisoError, avisoOk } from '@/lib/avisos'
import { descargarReporte } from '@/lib/miResumen'
import { marcarListo } from '@/lib/documentosListos'
import { parcelaDeProyecto } from '@/lib/misParcelas'

// Las pestañas por TIPO de aviso (las de tipo solo aparecen si hay alguno).
// Lo de la bitácora (atención y cambios) ya no va en la campana: es de Auditoría.
const PESTANAS = [
  { value: 'all', label: 'Todos', siempre: true, filtro: () => true },
  { value: 'unread', label: 'Sin leer', siempre: true, filtro: (n) => !n.read },
  { value: 'propuestas', label: 'Propuestas', filtro: (n) => n.tipo === 'propuesta' },
  { value: 'documentos', label: 'Documentos', filtro: (n) => n.tipo === 'documento' },
  { value: 'pasos', label: 'Para empezar', filtro: (n) => n.tipo === 'paso' },
]

const REGLA_ALERTA = {
  bajas_permanentes_en_cascada: 'Varias bajas permanentes seguidas de un mismo usuario',
  bajas_de_cuentas: 'Varias bajas de cuentas seguidas de un mismo usuario',
  bloqueos_repetidos_por_ip: 'Muchos bloqueos de acceso desde una misma dirección',
  sesion_robada: 'Se detectó una sesión que parece robada',
  fallos_de_acceso_a_una_cuenta: 'Muchos intentos fallidos de entrar a una cuenta',
}

const QUE_BUSCA = { bomba: 'bombas', panel_solar: 'paneles', controlador: 'controladores', tuberia: 'accesorios' }
const ease = [0.23, 1, 0.32, 1]
const hora = (ts) => new Date(ts).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })
const cuando = (ts) => (new Date(ts).toDateString() === new Date().toDateString() ? `hoy a las ${hora(ts)}`
  : `${new Date(ts).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '')}, ${hora(ts)}`)

/** Una búsqueda del bot, viva: lo que hace ahora (cambia con cada paso), su avance y su reloj. */
function FilaBusqueda({ b, ahora, alAbrir }) {
  const reduce = useReducedMotion()
  const viva = !b.terminadaEn
  const [t, resto] = b.clave.split(':')
  const que = t === 'categoria' ? QUE_BUSCA[resto] ?? resto : b.titulo?.replace(/^Más tiendas de /, '') ?? 'un equipo'
  const avance = viva && b.porRevisar ? Math.min(1, (b.revisadas ?? 0) / b.porRevisar) : null
  const enPausa = viva && b.estado === 'pausada'
  const paso = viva ? (enPausa ? 'En pausa' : b.paso ?? 'Esperando turno') : b.error ? 'Detenido' : `${b.nuevos ?? 0} ${b.nuevos === 1 ? 'nuevo' : 'nuevos'} por revisar`
  return (
    <motion.div layout={reduce ? false : 'position'} initial={reduce ? false : { opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.22, ease }} className="overflow-hidden">
      <div className="group/row relative flex gap-3 px-4 py-2.5 transition-colors [@media(hover:hover)]:hover:bg-accent/60">
        <button type="button" className="absolute inset-0 z-0 cursor-pointer outline-none focus-visible:bg-accent" aria-label={`Asistente de tiendas: ${que}, ${paso}. Abrir`} onClick={() => alAbrir(b)} />
        <span className="pointer-events-none relative mt-0.5 size-8 shrink-0">
          <span className="flex size-8 items-center justify-center rounded-full bg-success/14 text-success-foreground [&_svg]:size-4"><StoreIcon /></span>
          <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-popover font-mono text-[11px] leading-none ring-2 ring-popover">
            {enPausa ? <span className="text-warning-foreground">‖</span> : viva ? <Spinner /> : b.error ? <span className="text-destructive-foreground">✗</span> : <span className="text-success-foreground">✓</span>}
          </span>
        </span>
        <div className="pointer-events-none relative min-w-0 flex-1 pe-6">
          <p className="text-[13px] text-foreground leading-snug">
            <span className="font-medium">Asistente</span> {enPausa ? 'en pausa buscando' : viva ? 'buscando' : b.error ? 'no pudo buscar' : 'terminó de buscar'} <span className="font-medium">{que}</span>
          </p>
          {/* Cada paso nuevo sube y el anterior se va, como en la bitácora. */}
          <div className="relative mt-0.5 h-4 overflow-hidden font-mono text-[11.5px] text-muted-foreground">
            <AnimatePresence initial={false} mode="popLayout">
              <motion.span key={paso} className={cn('absolute inset-0 truncate', !viva && (b.error ? 'text-destructive-foreground' : 'text-success-foreground'))}
                initial={reduce ? false : { y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -12, opacity: 0 }} transition={{ duration: 0.2, ease }}>
                {paso}
              </motion.span>
            </AnimatePresence>
          </div>
          {viva && (
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
              {enPausa ? <span className="block h-full rounded-full bg-warning/60" style={{ width: `${Math.max(6, (avance ?? 0) * 100)}%` }} /> : avance == null
                ? <motion.span className="block h-full w-1/3 rounded-full bg-info/70" animate={reduce ? undefined : { x: ['-100%', '300%'] }} transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }} />
                : <motion.span className="block h-full rounded-full bg-success" initial={false} animate={{ width: `${Math.max(6, avance * 100)}%` }} transition={{ type: 'spring', stiffness: 160, damping: 26 }} />}
            </div>
          )}
          <p className="mt-1 text-muted-foreground text-xs tabular-nums">
            {enPausa ? `en pausa desde las ${hora(b.pausadaEn ?? ahora)}` : viva ? `desde las ${hora(b.arrancadaEn)} · lleva ${reloj(ahora - b.arrancadaEn)}` : `${cuando(b.terminadaEn)} · tardó ${reloj(b.terminadaEn - b.arrancadaEn)}`}
            {(b.tiendas ?? []).length > 0 && <> · {b.tiendas.length} {b.tiendas.length === 1 ? 'tienda' : 'tiendas'}</>}
          </p>
        </div>
        <motion.span aria-hidden initial={false} animate={{ opacity: !viva && !b.vista ? 1 : 0, scale: !viva && !b.vista ? 1 : 0.4 }} transition={{ duration: 0.18, ease }}
          className="pointer-events-none absolute top-4 right-10 size-2 rounded-full bg-info" />
        {!viva && (
          <Button size="icon-xs" variant="ghost" aria-label={`Quitar la búsqueda de ${que}`} title="Quitar" className="absolute top-1.5 right-2 z-10 text-muted-foreground" onClick={() => ocultarAvisoBusqueda(b.id)}><XIcon /></Button>
        )}
      </div>
    </motion.div>
  )
}

/** «En curso»: lo que el bot está haciendo (y lo que acaba de terminar), arriba de los avisos. */
function EnCurso({ lista, alAbrir }) {
  const [ahora, setAhora] = useState(Date.now)
  const hayViva = lista.some((b) => !b.terminadaEn)
  useEffect(() => {
    if (!hayViva) return
    const t = setInterval(() => setAhora(Date.now()), 1000)
    return () => clearInterval(t)
  }, [hayViva])
  return (
    <section>
      <h3 className="sticky top-0 z-20 bg-popover px-4 pt-2.5 pb-1 font-medium text-muted-foreground text-xs">{hayViva ? 'En curso' : 'Del asistente'}</h3>
      <AnimatePresence initial={false}>
        {lista.map((b) => <FilaBusqueda key={b.id ? `h-${b.id}` : b.clave} b={b} ahora={ahora} alAbrir={alAbrir} />)}
      </AnimatePresence>
    </section>
  )
}

/**
 * La campana: el centro de avisos de devl con los avisos reales de la persona
 * (lib/avisosUsuario.js). Tocar un aviso lleva a donde está lo que avisa; al
 * abrirla, un momento después, se avisa al servidor de que ya se vieron (lo que
 * tienes delante no cambia mientras está abierta: se recarga al cerrarla).
 */
export default function Avisos({ verMas }) {
  const { items, recargar, marcarVistos, apagados } = useAvisosUsuario()
  const [, fijarPreferencia] = usePreferencias()
  const { pedirRegistro, puedeAdministrar } = useAuth()
  // El bot: lo que trabaja ahora (en vivo) y, debajo, lo que terminó (de la BASE: persiste entre
  // recargas y aparatos, y la búsqueda siguiente de la misma categoría ya no lo pisa).
  useEffect(() => { activarBusquedas(puedeAdministrar) }, [puedeAdministrar])
  const vivas = Object.values(useBusquedas()).filter((b) => !b.terminadaEn).sort((a, b) => b.arrancadaEn - a.arrancadaEn)
  const terminadas = useHistorialBusquedas().map((f) => ({
    id: f.id, clave: f.clave, titulo: f.titulo, nuevos: f.nuevos, error: f.error, vista: f.vista,
    arrancadaEn: Date.parse(f.creada_en), terminadaEn: Date.parse(f.terminada_en ?? f.actualizada_en),
  }))
  const busquedas = [...vivas, ...terminadas]
  const ocupado = vivas.some((b) => b.estado !== 'pausada')
  const botSinLeer = terminadas.filter((b) => !b.vista).length
  const [abierto, setAbierto] = useState(false)
  const reloj = useRef(0)
  useEffect(() => {
    clearTimeout(reloj.current)
    if (abierto) reloj.current = setTimeout(() => { marcarVistos(); marcarBusquedasVistas() }, 1200)
    else recargar()
    return () => clearTimeout(reloj.current)
  }, [abierto]) // eslint-disable-line react-hooks/exhaustive-deps

  // "Tu documento está listo" se dice al momento, estés donde estés (el hub lo avisa).
  // El evento trae `reporte_id` y `proyecto_id`: «Descargar» baja el PDF ahí mismo, con el nombre de su parcela.
  useEffect(() => suscribir('REPORTE_LISTO', (ev) => {
    if (ev?.estado === 'error' || ev?.reporte_id == null) return
    marcarListo(ev.reporte_id)
    const nombre = parcelaDeProyecto(ev.proyecto_id)?.nombre
    avisoOk('Tu documento está listo.', { accion: { label: 'Descargar', onClick: () => descargarReporte(ev.reporte_id, nombre ? `Propuesta ${nombre}` : 'propuesta').catch((err) => avisoError(err, 'No se pudo descargar.')) } })
  }), [])

  // Alertas automáticas de la bitácora: solo para el panel.
  useEffect(() => {
    if (!puedeAdministrar) return undefined
    return suscribir('ALERTA_SEGURIDAD', (ev) => {
      avisoAdvertencia(`${REGLA_ALERTA[ev?.regla] ?? 'Actividad inusual en la bitácora'}.`, {
        descripcion: ev?.conteo ? `${ev.conteo} registros en ${Math.round((ev.ventana_s ?? 0) / 60)} minutos.` : undefined,
        accion: { label: 'Ver auditoría', onClick: () => navegar('/admin?pestana=auditoria') },
      })
    })
  }, [puedeAdministrar])

  const abrirAviso = (n) => {
    setAbierto(false)
    if (n.reporteListo != null) marcarListo(n.reporteListo) // llega al detalle con «Descargar PDF» resaltado
    if (n.ir === 'registro') pedirRegistro()
    else if (n.ir) navegar(n.ir)
  }
  // Tocar una búsqueda lleva a donde se ve entera: viva, al buscador; terminada con nuevos, a revisarlos.
  const abrirBusqueda = (b) => {
    setAbierto(false)
    const [t] = b.clave.split(':')
    navegar(t === 'candidato' || (t === 'categoria' && b.terminadaEn && b.nuevos) ? '/admin?pestana=candidatos' : '/admin?pestana=catalogo')
  }
  // Las búsquedas del bot tienen su pestaña («Asistente», con todas). En «Todos» van solo las 3 más recientes
  // (antes iban TODAS encima de cualquier pestaña y tapaban los avisos filtrados: «sin importar el filtro todo
  // se ve igual», reportado); en «Sin leer», las que siguen trabajando o no has visto; en las demás, ninguna.
  const enCurso = (lista) => (lista.length ? <EnCurso lista={lista} alAbrir={abrirBusqueda} /> : null)
  const arriba = (tab) => (tab === 'all' ? enCurso(busquedas.slice(0, 3))
    : tab === 'unread' ? enCurso(busquedas.filter((b) => !b.terminadaEn || !b.vista))
      : tab === 'asistente' ? enCurso(busquedas) : null)
  const pestanas = useMemo(() => {
    const conBot = PESTANAS.map((p) => (p.value === 'unread' ? { ...p, extra: busquedas.filter((b) => !b.terminadaEn || !b.vista).length } : p))
    return busquedas.length ? [...conBot.slice(0, 2), { value: 'asistente', label: 'Asistente', cuenta: busquedas.length, soloArriba: true }, ...conBot.slice(2)] : conBot
  }, [busquedas.length, busquedas.filter((b) => !b.terminadaEn || !b.vista).length]) // eslint-disable-line react-hooks/exhaustive-deps
  const vacio = apagados
    ? { titulo: 'Tienes los avisos silenciados', texto: 'Toca la campana tachada de arriba para volver a recibirlos.' }
    : { titulo: 'Estás al día', texto: 'Cuando tu propuesta esté lista o falte algo en tu cuenta, te aviso aquí.' }
  return (
    <NotificationCentre notifications={items} onVerMas={verMas} abierto={abierto} onAbiertoChange={setAbierto} onAbrirAviso={abrirAviso} onMarcarTodo={marcarVistos} pestanas={pestanas}
      silencio={{ apagados, alternar: () => fijarPreferencia('avisos', apagados) }}
      ocupado={ocupado} extraSinLeer={botSinLeer} arriba={arriba}
      vacio={vacio} hojita={(animo, tam) => <Hojita animo={animo} tam={tam} sombra={false} />}
      className="size-9 rounded-full border-0 bg-transparent text-muted-foreground shadow-none hover:bg-accent hover:text-foreground sm:size-9 dark:bg-transparent" />
  )
}
