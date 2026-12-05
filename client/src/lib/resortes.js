import { useSpring, useTransform, useVelocity } from 'motion/react'

/**
 * Los resortes de la app, con nombre según para qué sirven. Todos son de física (motion los integra con
 * rigidez, amortiguación y masa): cambian de destino a medias SIN soltar la velocidad que llevaban.
 * Úsalos en `transition={resortes.asienta}` y no escribas rigideces sueltas: si se ve mal, se ajusta aquí.
 *
 *   asienta  paneles, secciones y hojas que llegan y se quedan quietos (casi sin rebote)
 *   firme    lo que debe sentirse pegado al dedo: tarjetas que se arrastran, avisos
 *   suave    barras, leyendas y números que crecen sin prisa
 *   vivo     lo que celebra: rebote corto y claro (rebanadas, anillos)
 *   gota     brotes y retracciones (rebote de ~9 %, sin exagerar)
 *   forma    lo que cambia de TAMAÑO con contenido dentro (el globo de la guía): rebote corto, sin bambolear el texto
 *   estela   lo que sigue a otra cosa un pelo atrasado (el aro de la guía tras su hueco): se siente elástico
 */
export const resortes = {
  asienta: { type: 'spring', stiffness: 380, damping: 38 },
  firme: { type: 'spring', stiffness: 420, damping: 40 },
  suave: { type: 'spring', stiffness: 260, damping: 30 },
  vivo: { type: 'spring', stiffness: 400, damping: 25 },
  gota: { type: 'spring', stiffness: 300, damping: 21 },
  forma: { type: 'spring', stiffness: 340, damping: 27 },
  estela: { type: 'spring', stiffness: 420, damping: 30 },
}

/** Lo que aparece en el HUD del mapa: brota pequeño y llega con rebote (se pasa un poco y se asienta). */
export const BROTE = {
  oculto: { scale: 0.4, opacity: 0 },
  visible: { scale: 1, opacity: 1, transition: { scale: { type: 'spring', stiffness: 420, damping: 13 }, opacity: { duration: 0.12 } } },
}

/**
 * GELATINA: lo que se arrastra (x, y: sus valores de motion) se estira hacia donde va y se adelgaza de lado según su
 * velocidad; al frenar tiembla y se asienta. Sale de los mismos valores del arrastre, en el mismo cuadro.
 *   const gel = useGelatina(x, y)   →   <motion.div style={{ x, y, ...gel }} drag />
 */
export function useGelatina(x, y, fuerza = 0.09, activo) {
  const vx = useVelocity(x), vy = useVelocity(y)
  const n = (v) => Math.min(1, Math.abs(v) / 1400)
  const temblor = { stiffness: 520, damping: 13 }
  // `activo` (opcional, un MotionValue 0 o 1): apaga el estirón mientras no vale, p. ej. en lo que llega por sí sola.
  const a = () => (activo ? activo.get() : 1)
  const scaleX = useSpring(useTransform([vx, vy], ([p, q]) => 1 + a() * fuerza * (n(p) - 0.6 * n(q))), temblor)
  const scaleY = useSpring(useTransform([vx, vy], ([p, q]) => 1 + a() * fuerza * (n(q) - 0.6 * n(p))), temblor)
  return { scaleX, scaleY }
}

/** Prensado de botones redondos y teselas: se ensancha y se aplana al apretar; al soltar vuelve con rebote (el resorte lo pone quien lo usa). */
export const APRIETA = { scaleX: 1.08, scaleY: 0.88 }

/**
 * Clases de los popups de base-ui (menú, selector, popover): abren desde su ancla con un sobrepaso corto (el resorte
 * `--resorte` de index.css; la opacidad va aparte, rápida, para que no «parpadee») y cierran sin rebote. No cambian su forma.
 */
export const EMERGE =
  'origin-(--transform-origin) [transition:scale_0.32s_var(--resorte),opacity_0.12s_ease-out] data-starting-style:scale-90 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:[transition:scale_0.1s_ease-out,opacity_0.1s_ease-out] motion-reduce:[transition:opacity_0.12s] motion-reduce:data-starting-style:scale-100 motion-reduce:data-ending-style:scale-100'
