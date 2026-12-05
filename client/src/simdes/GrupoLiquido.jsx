import { useId, useLayoutEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import { useReducedMotion } from 'motion/react'
import { nuevoEstado, pasoLiquido, trazadoLiquido } from './liquido'

/**
 * Un CONJUNTO líquido: las piezas hijas marcadas con `data-liquido` (botones, pastillas) dejan de pintar su fondo y el
 * grupo dibuja UNA sola superficie con la unión de sus cápsulas más cuellos de metaball entre vecinas (geometría pura en
 * ./liquido.js, sin desenfoque ni filtros). El contorno se recalcula SOLO cuando algo cambia: el tamaño de una pieza
 * (ResizeObserver) o su estilo/atributos (MutationObserver: motion escribe el transform en cada cuadro de una animación,
 * y el observador corre en el mismo cuadro, antes de pintar). Sin animación en curso no hay ni un cuadro de trabajo.
 * La capa pintada es decorativa (aria-hidden); las piezas siguen siendo botones reales.
 */
export function GrupoLiquido({ className, children, ref: externa, ...resto }) {
  const raiz = useRef(null), vidrio = useRef(null), filo = useRef(null), hueco = useRef(null), sombra = useRef([])
  const quieto = useReducedMotion()
  const id = `liq${useId().replace(/\W/g, '')}`
  useLayoutEffect(() => {
    const el = raiz.current
    const estado = nuevoEstado(), ids = new WeakMap()
    let siguiente = 0
    let ultimo = null, antes = 0, cuadro = 0, mo = null
    const idDe = (p) => { if (!ids.has(p)) ids.set(p, siguiente++); return ids.get(p) }
    const pintar = () => {
      const t = performance.now()
      const dt = antes ? (t - antes) / 1000 : 0
      antes = t
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      const margen = 0.5 * rem // lo que sobresale la capa pintada del grupo (-inset-2)
      const g = el.getBoundingClientRect()
      const cajas = [...el.querySelectorAll('[data-liquido]')].map((p) => {
        const r = p.getBoundingClientRect()
        return { id: idDe(p), x: r.left - g.left + margen, y: r.top - g.top + margen, w: r.width, h: r.height, rmax: 1.25 * rem }
      })
      const { fuerzas, escalas, activo } = pasoLiquido(estado, cajas, dt, quieto)
      const d = trazadoLiquido(cajas, { fuerzas, escalas })
      if (d !== ultimo) {
        ultimo = d
        for (const n of [vidrio.current, filo.current, hueco.current, ...sombra.current]) n.setAttribute('d', d)
        mo.takeRecords() // lo que acabo de escribir yo no es un cambio de las piezas: sin esto se llamaría a sí mismo sin parar
      }
      // Solo mientras un resorte del cuello o de una gota sigue moviéndose hay un cuadro por cuadro propio; quieto, ninguno.
      if (activo) { if (!cuadro) cuadro = requestAnimationFrame(() => { cuadro = 0; pintar() }) } else antes = 0
    }
    const ro = new ResizeObserver(() => pintar())
    const mirar = () => { ro.observe(el); el.querySelectorAll('[data-liquido]').forEach((p) => ro.observe(p)) }
    mo = new MutationObserver(() => { mirar(); pintar() })
    mo.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class'] })
    mirar(); pintar()
    return () => { ro.disconnect(); mo.disconnect(); cancelAnimationFrame(cuadro) }
  }, [quieto])
  return (
    <div ref={(n) => { raiz.current = n; if (typeof externa === 'function') externa(n); else if (externa) externa.current = n }} className={cn('relative isolate', className)} {...resto}>
      {/* La superficie es UNA sola forma (el trazo `d`, relleno en el sentido nonzero) y su filo cae por DENTRO: el vidrio se
          infla 1 px con su propio trazo (todo opaco y con la opacidad en el grupo, para no doblar el color donde se montan)
          y el filo es el anillo de ese 1 px, enmascarado para que no se vean las costuras de los cuellos. */}
      <svg aria-hidden="true" className="pointer-events-none absolute -inset-2 -z-10 size-[calc(100%+1rem)] overflow-visible">
        <defs>
          <mask id={id} maskUnits="userSpaceOnUse" x="-2000" y="-2000" width="6000" height="6000">
            <rect x="-2000" y="-2000" width="6000" height="6000" fill="white" />
            <path ref={hueco} fill="black" fillRule="nonzero" />
          </mask>
        </defs>
        {/* Una sola sombra para todo el conjunto: tres capas apiladas del mismo trazo, sin desenfoque, solo por fuera. */}
        <g mask={`url(#${id})`}>
          <g transform="translate(0 5)" fill="black" stroke="black" strokeLinejoin="round">
            {[[14, 0.05], [8, 0.07], [2, 0.09]].map(([a, o], k) => <path key={a} ref={(n) => { sombra.current[k] = n }} strokeWidth={a} opacity={o} />)}
          </g>
        </g>
        <g opacity="0.92"><path ref={vidrio} className="np-liquido" fillRule="nonzero" strokeWidth="2" strokeLinejoin="round" /></g>
        <g mask={`url(#${id})`}><path ref={filo} fill="none" strokeWidth="2" strokeLinejoin="round" style={{ stroke: 'var(--np-vidrio-filo)' }} /></g>
      </svg>
      {children}
    </div>
  )
}
