import { Activity, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useAnimationControls, useDragControls } from 'motion/react'
import { cn } from '@/lib/utils'
import { arbitrarEje } from '@/simdes/gestoLateral'

/**
 * El contenido de una pantalla con secciones (pestañas): con el DEDO se desliza de lado para pasar a
 * la vecina, sin tocar la píldora. Es el gesto de Administración, compartido para que todas las
 * pantallas tengan el mismo resorte y el mismo umbral (a la izquierda = la siguiente).
 *
 * No pelea con nadie:
 *  - El scroll vertical es nativo (`touch-action: pan-y`); el eje lo decide `arbitrarEje` UNA vez, en el primer
 *    movimiento: de lado arranca el arrastre y el navegador no desplaza; vertical, no arranca nada.
 *  - Con ratón no se arrastra (seleccionar texto); solo dedo.
 *  - No arranca sobre lo que ya usa el gesto de lado: una tira que se desplaza de lado, la píldora
 *    de segmentos, un deslizador, una tarjeta que se arrastra, un campo de texto, el mapa. Se
 *    reconoce por su `touch-action` (quien reserva el eje x pone `none` o `pan-y`) o su scroll.
 *  - Los cajones laterales tienen su franja de orilla encima: el toque les llega a ellos.
 *
 *   valor, valores: la sección que se ve y el orden de todas     onCambiar(v): pasar a otra
 *   modo: el de AnimatePresence ('wait' donde el contenedor no está posicionado)
 */
export const RESORTE_SECCION = { type: 'spring', stiffness: 380, damping: 38 }
const UMBRAL_PX = 80, UMBRAL_VEL = 500

/** ¿Algo entre `el` y `tope` ya usa el arrastre de lado? */
export function usaArrastreLateral(el, tope) {
  for (let n = el; n && n !== tope && n.nodeType === 1; n = n.parentElement) {
    if (n.matches('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="slider"], canvas, .maplibregl-map, [data-sin-deslizar]')) return true
    const s = getComputedStyle(n)
    const ta = s.touchAction
    // `pan-y` en una lista con scroll vertical es la del bloque `hoja-gestos` de index.css: no reserva nada.
    const desplazaVertical = /(auto|scroll)/.test(s.overflowY)
    if (ta === 'none' || (ta.includes('pan-y') && !ta.includes('pan-x') && !desplazaVertical)) return true
    if (n.scrollWidth > n.clientWidth + 1 && /(auto|scroll)/.test(s.overflowX)) return true
  }
  return false
}

/**
 * El arrastre de lado que NO arranca al tocar, sino cuando `arbitrarEje` decide que el dedo va de lado
 * (ver gestoLateral.js). Con dedo solo: el ratón no arrastra y el lápiz no manda eventos táctiles.
 *   puede(e): ¿este toque es de este gesto? (el pointerdown)      lado: 1 o -1 si solo cuenta ese sentido
 * Devuelve { ref, onPointerDown } para ponerlos en el elemento al que se engancha el gesto.
 */
export function useArrastreDeLado(controles, puede, lado = 0) {
  const pendiente = useRef(null) // el pointerdown de este toque, hasta que se decida el eje
  const ref = useCallback((el) => el && arbitrarEje(el, {
    lado,
    activo: () => pendiente.current !== null,
    alX: () => { controles.start(pendiente.current); pendiente.current = null },
    alY: () => { pendiente.current = null },
  }), [controles, lado])
  const onPointerDown = (e) => { pendiente.current = e.pointerType === 'touch' && e.isPrimary && puede(e) ? e.nativeEvent : null }
  return { ref, onPointerDown }
}

/** Lo que comparten las dos formas de SeccionesDeslizables: la dirección de la entrada, el gesto del dedo y el soltar. */
function useGestoSecciones({ valor, valores, onCambiar }) {
  const controles = useDragControls()
  // La dirección de la entrada: hacia donde quedó la sección nueva respecto a la anterior.
  const previo = useRef(valor)
  const dir = useRef(1)
  if (previo.current !== valor) { dir.current = valores.indexOf(valor) >= valores.indexOf(previo.current) ? 1 : -1; previo.current = valor }
  const k = valores.indexOf(valor)

  const puede = (e) => {
    // Solo la caja de secciones MÁS CERCANA en el DOM toma el gesto. React hace burbujear los eventos
    // por SU árbol, no por el DOM: lo que va por portal (una hoja a pantalla completa, la ficha de una
    // cuenta, el detalle de una parcela) le pasaba el toque a las secciones del fondo, y deslizar dentro
    // de la hoja cambiaba la pestaña de atrás, que ni se veía (reportado). Igual con unas secciones
    // dentro de otras: se movían las dos. Las secciones de la propia hoja siguen deslizando: son las
    // más cercanas a su toque.
    if (e.target.closest?.('[data-secciones]') !== e.currentTarget) return false
    if (usaArrastreLateral(e.target, e.currentTarget)) return false
    // A media entrada o salida (x ≠ 0) no se arrastra: el arrastre detenía esa animación y, si el
    // navegador se quedaba el gesto para desplazar (pointercancel), la sección quedaba corrida 40 px
    // y desbordaba a lo ancho, o la que salía no terminaba de irse (reportado en el panel del mapa).
    return new DOMMatrix(getComputedStyle(e.currentTarget).transform).m41 === 0
  }
  const gesto = useArrastreDeLado(controles, puede)
  const soltar = (e, i) => {
    // El navegador se llevó el toque (scroll, llamada, etc.): eso nunca confirma un cambio de sección.
    if (e.type === 'pointercancel') return
    const lado = Math.abs(i.offset.x) > UMBRAL_PX ? Math.sign(i.offset.x) : Math.abs(i.velocity.x) > UMBRAL_VEL ? Math.sign(i.velocity.x) : 0
    // Que el arrastre y el impulso vayan al mismo lado (un dedo que regresa no cambia de sección).
    if (!lado || Math.sign(i.velocity.x) === -lado) return
    const sig = valores[k - lado]
    if (sig !== undefined) onCambiar(sig)
  }
  return { dir, k, gesto: { ...gesto, controles }, soltar }
}

export function SeccionesDeslizables({ conservar, ...props }) {
  return conservar ? <SeccionesVivas conservar={conservar} {...props} /> : <SeccionesClasicas {...props} />
}

function SeccionesClasicas({ valor, valores, onCambiar, modo = 'popLayout', className, children }) {
  const { dir, k, gesto, soltar } = useGestoSecciones({ valor, valores, onCambiar })
  return (
    <AnimatePresence mode={modo} initial={false} custom={dir.current}>
      <motion.div key={valor} ref={gesto.ref} data-secciones custom={dir.current} className={cn("[touch-action:pan-y_pinch-zoom]", className)}
        variants={{ entra: (d) => ({ opacity: 0, x: d * 40 }), quieta: { opacity: 1, x: 0 }, sale: (d) => ({ opacity: 0, x: d * -40 }) }}
        initial="entra" animate="quieta" exit="sale" transition={RESORTE_SECCION}
        drag="x" dragListener={false} dragControls={gesto.controles} dragConstraints={{ left: 0, right: 0 }}
        dragElastic={{ left: k < valores.length - 1 ? 0.18 : 0.05, right: k > 0 ? 0.18 : 0.05 }} dragTransition={{ bounceStiffness: 380, bounceDamping: 38 }}
        onPointerDown={gesto.onPointerDown} onDragEnd={soltar}>
        {children}
      </motion.div>
    </AnimatePresence>
  )
}

/**
 * Modo `conservar={n}` + `pintar(valor)`: las `n` secciones visitadas más recientes se quedan montadas y
 * OCULTAS (<Activity mode="hidden">, como App.jsx): al volver, la sección sigue como se dejó y cambiar es
 * solo mostrar otra, sin suspender ni volver a pintar. La que sale del tope se desmonta. La caja es UNA
 * sola (la del gesto) y la entrada de la que se muestra la anima ella; las ocultas no animan salida.
 */
function SeccionesVivas({ valor, valores, onCambiar, conservar, pintar, className }) {
  const { dir, k, gesto, soltar } = useGestoSecciones({ valor, valores, onCambiar })
  const [recientes, setRecientes] = useState([valor])
  if (recientes[0] !== valor) setRecientes([valor, ...recientes.filter((v) => v !== valor)].slice(0, conservar))
  const anim = useAnimationControls()
  const primera = useRef(true)
  useLayoutEffect(() => {
    if (primera.current) { primera.current = false; return }
    anim.set({ opacity: 0, x: dir.current * 40 })
    anim.start({ opacity: 1, x: 0, transition: RESORTE_SECCION })
  }, [valor]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <motion.div ref={gesto.ref} data-secciones className={cn("[touch-action:pan-y_pinch-zoom]", className)}
      initial={false} animate={anim}
      drag="x" dragListener={false} dragControls={gesto.controles} dragConstraints={{ left: 0, right: 0 }}
      dragElastic={{ left: k < valores.length - 1 ? 0.18 : 0.05, right: k > 0 ? 0.18 : 0.05 }} dragTransition={{ bounceStiffness: 380, bounceDamping: 38 }}
      onPointerDown={gesto.onPointerDown} onDragEnd={soltar}>
      {valores.filter((v) => recientes.includes(v)).map((v) => (
        <Activity key={v} mode={v === valor ? 'visible' : 'hidden'}>{pintar(v)}</Activity>
      ))}
    </motion.div>
  )
}
