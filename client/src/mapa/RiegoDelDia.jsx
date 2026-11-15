import { useEffect, useId, useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { apiFetch } from '@/lib/apiCliente'
import { MetricCard } from '@/components/devl/metric-card'

/**
 * Lo que la tarjeta del mapa cuenta del RIEGO de la parcela, con su cálculo guardado (no el texto
 * suelto de la pieza): para qué mes se dimensionó (el más justo) y con qué supuestos, y el día de ese
 * mes: arranque y apagado de la bomba, las horas pico del sol y los turnos de riego (horario del
 * backend, `horario_riego.py`). Pedido: «se muestra más información… etapa más seca o con lluvias,
 * kWp, horas pico, turnos de riego».
 */
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const cache = new Map() // `${proyecto}:${zona}` → promesa del cálculo de esa zona

export function useRiegoDeParcela(parcela, zona = 1) {
  const proyecto = parcela?.propuesta?.proyecto_id ?? null
  const [dato, setDato] = useState(null)
  useEffect(() => {
    if (!proyecto) { setDato(null); return undefined }
    const k = `${proyecto}:${zona}`
    if (!cache.has(k)) cache.set(k, apiFetch(`/api/calculos/proyectos/${proyecto}/zonas/${zona}`).catch(() => { cache.delete(k); return null }))
    let vivo = true
    cache.get(k).then((r) => { if (vivo) setDato(r ? resumir(r) : null) })
    return () => { vivo = false }
  }, [proyecto, zona])
  return dato
}

const horas = (hhmm) => { if (!hhmm) return null; const [h, m] = String(hhmm).split(':').map(Number); return h + (m || 0) / 60 }

function resumir(r) {
  const res = r.resultado ?? {}, crit = res.agronomia?.mes_critico ?? {}
  const mes = crit.mes ?? null
  const dia = r.horario?.meses?.find((m) => m.mes === mes) ?? null
  return {
    mes, nombreMes: mes ? MESES[mes - 1] : null,
    escenario: res.supuestos?.escenario === 'estudio' ? 'optimistas' : 'prudentes',
    kwp: res.ingenieria?.potencia_fv_kwp ?? r.horario?.supuestos?.kwp ?? null,
    hsp: dia?.hsp ?? crit.hsp ?? null,
    caudal: res.hidraulica?.caudal_diseno_m3h ?? null,
    horasBombeo: res.hidraulica?.horas_bombeo_dia ?? null,
    cdt: res.hidraulica?.cdt_calculada_m ?? null,
    agua: dia?.demanda_m3_dia ?? crit.demanda_m3_dia ?? null,
    arranque: dia?.arranque ?? null, apagado: dia?.apagado ?? null,
    picoDesde: dia?.pico_desde ?? null, picoHasta: dia?.pico_hasta ?? null,
    meses: r.horario?.meses ?? [],
    turnos: (dia?.horario_turnos ?? []).map((t) => ({ n: t.turno, desde: t.desde, hasta: t.hasta, min: t.minutos, m3: t.m3 })),
  }
}

/**
 * El día del mes crítico como ILUSTRACIÓN (no una barra plana, reportado «se ve básico»): el arco del
 * sol de arranque a apagado, las horas de sol fuerte iluminadas bajo el arco, los turnos de riego
 * creciendo sobre el suelo uno tras otro y el sol puesto en la hora de AHORA, que avanza.
 */
export function FranjaDelDia({ r }) {
  const reduce = useReducedMotion()
  const id = useId().replace(/:/g, '')
  const [ahora, setAhora] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setAhora(new Date()), 30_000); return () => clearInterval(t) }, [])
  const ini = Math.floor(Math.min(horas(r.arranque) ?? 6, horas(r.picoDesde) ?? 10)) - 0.5
  const fin = Math.ceil(Math.max(horas(r.apagado) ?? 18, horas(r.picoHasta) ?? 14)) + 0.5
  const W = 300, SUELO = 92, ALTO = 66, X0 = 10, X1 = W - 10
  const x = (h) => X0 + ((h - ini) / (fin - ini)) * (X1 - X0)
  const yArco = (h) => SUELO - ALTO * Math.sin(Math.PI * Math.min(1, Math.max(0, (h - ini) / (fin - ini))))
  const arco = (a, b, n = 40) => Array.from({ length: n + 1 }, (_, k) => { const h = a + ((b - a) * k) / n; return `${k ? 'L' : 'M'}${x(h).toFixed(1)},${yArco(h).toFixed(1)}` }).join('')
  const pd = horas(r.picoDesde), ph = horas(r.picoHasta)
  const hAhora = ahora.getHours() + ahora.getMinutes() / 60
  const deDia = hAhora > ini && hAhora < fin
  const enTurno = r.turnos.find((t) => hAhora >= horas(t.desde) && hAhora < horas(t.hasta))
  // El horario es el del MES MÁS JUSTO, no el de hoy: se dice así para no confundir.
  const enMes = `en ${r.nombreMes}`
  const estado = !deDia ? (hAhora < ini ? `A esta hora, ${enMes}, la bomba aún no prende (prende a las ${r.arranque})` : `A esta hora, ${enMes}, ya terminó el riego del día`)
    : enTurno ? `A esta hora, ${enMes}, regaría el turno ${enTurno.n} (hasta las ${enTurno.hasta})` : hAhora < horas(r.arranque) ? `A esta hora, ${enMes}, la bomba prende a las ${r.arranque}` : `A esta hora, ${enMes}, estaría entre turnos`
  const sol = deDia ? hAhora : (pd != null && ph != null ? (pd + ph) / 2 : (ini + fin) / 2)
  const t0 = reduce ? 0 : 0.15
  return (
    <figure className="grid gap-1" aria-label={`Riego en ${r.nombreMes}: de ${r.arranque} a ${r.apagado}, ${r.turnos.length} turnos. ${estado}`}>
      <svg viewBox={`0 0 ${W} 96`} className="w-full overflow-visible" role="img" aria-hidden>
        <defs>
          <linearGradient id={`sol${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--warning)" stopOpacity="0.42" />
            <stop offset="100%" stopColor="var(--warning)" stopOpacity="0.04" />
          </linearGradient>
          <radialGradient id={`brillo${id}`}><stop offset="0%" stopColor="var(--warning)" stopOpacity="0.55" /><stop offset="100%" stopColor="var(--warning)" stopOpacity="0" /></radialGradient>
        </defs>
        {/* Sol fuerte: lo iluminado bajo el arco */}
        {pd != null && ph != null && (
          <motion.path d={`${arco(pd, ph)}L${x(ph)},${SUELO}L${x(pd)},${SUELO}Z`} fill={`url(#sol${id})`}
            initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: t0 + 0.35, duration: 0.5 }} />
        )}
        {/* El camino del sol */}
        <motion.path d={arco(ini, fin)} fill="none" stroke="var(--warning)" strokeOpacity="0.55" strokeWidth="1.5" strokeDasharray="0.1 5" strokeLinecap="round"
          initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: t0, duration: 0.7, ease: 'easeOut' }} />
        <line x1={X0} x2={X1} y1={SUELO} y2={SUELO} stroke="currentColor" strokeOpacity="0.15" />
        {/* Turnos: crecen sobre el suelo en orden */}
        {r.turnos.map((t, i) => {
          const a = x(horas(t.desde)), b = x(horas(t.hasta)), vivo = t === enTurno
          return (
            <motion.rect key={t.n} x={a + 0.6} width={Math.max(1.5, b - a - 1.2)} rx="3" fill="var(--info)" fillOpacity={vivo ? 1 : i % 2 ? 0.55 : 0.8}
              initial={reduce ? false : { y: SUELO, height: 0 }} animate={{ y: SUELO - 14, height: 14 }}
              transition={{ delay: t0 + 0.3 + i * 0.05, type: 'spring', stiffness: 380, damping: 26 }}>
              <title>{`Turno ${t.n}: ${t.desde} a ${t.hasta}${t.m3 ? `, ${fmt1(t.m3)} m³` : ''}`}</title>
            </motion.rect>
          )
        })}
        {/* El sol, en la hora de ahora (o a mediodía si ya es de noche) */}
        <motion.g initial={reduce ? false : { opacity: 0, scale: 0.4 }} animate={{ opacity: deDia ? 1 : 0.45, scale: 1 }} transition={{ delay: t0 + 0.6, type: 'spring', stiffness: 300, damping: 18 }}
          style={{ transformOrigin: `${x(sol)}px ${yArco(sol)}px` }}>
          <circle cx={x(sol)} cy={yArco(sol)} r="13" fill={`url(#brillo${id})`} className={reduce ? '' : 'animate-pulse'} />
          <circle cx={x(sol)} cy={yArco(sol)} r="5.5" fill="var(--warning)" stroke="var(--card)" strokeWidth="1.5" />
          {deDia && <line x1={x(sol)} x2={x(sol)} y1={yArco(sol) + 7} y2={SUELO} stroke="currentColor" strokeOpacity="0.35" strokeDasharray="2 2" />}
        </motion.g>
      </svg>
      {/* Las horas en HTML (no dentro del SVG): así crecen con el texto grande como lo demás. */}
      <div aria-hidden className="relative flex justify-between gap-2 text-[0.6875rem] text-muted-foreground tabular-nums">
        <span>{r.arranque}</span>
        {pd != null && <span className="absolute -translate-x-1/2 whitespace-nowrap text-warning-foreground" style={{ left: `${(((x(pd) + x(ph)) / 2) / W) * 100}%` }}>sol fuerte {r.picoDesde}–{r.picoHasta}</span>}
        <span>{r.apagado}</span>
      </div>
      <figcaption className="flex items-start gap-1.5 text-xs leading-snug">
        <span aria-hidden className={`mt-[0.45em] size-1.5 shrink-0 rounded-full ${enTurno ? 'animate-pulse bg-info' : 'bg-muted-foreground/50'}`} />{estado}
      </figcaption>
    </figure>
  )
}
const fmt1 = (v) => Number(v).toLocaleString('es-MX', { maximumFractionDigits: 1 })

/** Lo extra (al subir la hoja): el riego mes a mes, con la metric-card de devl que usa el detalle. */
export function RiegoMesAMes({ r }) {
  if (!r?.meses?.length) return null
  const M = (s) => s[0].toUpperCase() + s.slice(1, 3)
  const pts = (f) => r.meses.map((m) => ({ label: M(MESES[m.mes - 1]), values: [m.sin_riego ? 0 : f(m) ?? 0] }))
  return (
    <MetricCard className="max-w-none" title="El riego, mes a mes" locale="es-MX" format={{ maximumFractionDigits: 1 }} delta={false} foco={new Date().getMonth()}
      series={[{ name: 'Este cálculo' }]}
      ranges={[
        { id: 'horas', label: 'Bombeo', caption: 'de bombeo al día', unidad: 'h', points: pts((m) => m.horas_bombeo) },
        { id: 'agua', label: 'Agua', caption: 'de agua al día', unidad: 'm³', points: pts((m) => m.agua_bombeada_m3) },
        { id: 'lluvia', label: 'Lluvia', caption: 'de lluvia al día, en promedio', unidad: 'mm', points: pts((m) => m.lluvia_media_mm) },
      ]} />
  )
}
