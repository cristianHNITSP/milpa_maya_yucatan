import { useEffect } from 'react'
import { animate, motion, useMotionValue, useTransform } from 'motion/react'
import { XIcon } from 'lucide-react'
import { useEscalaTexto } from '@/simdes/escala'

/**
 * El panel del mapa en el teléfono, como el menú de Preferencias pero del lado izquierdo: el mapa
 * se encoge, se redondea y se corre a la derecha, y el panel aparece debajo, a la izquierda. Todo
 * sigue al dedo: se abre arrastrando desde la orilla izquierda (o con el botón) y se cierra
 * arrastrando el mapa de vuelta o tocándolo. Un solo valor, `p` (0 a 1), mueve todo.
 *
 *   abierto / setAbierto    titulo    panel: lo de adentro    children: el mapa y lo que flota en él
 */
export function CajonMapa({ abierto, setAbierto, titulo, cabecera, panel, children }) {
  const letra = useEscalaTexto()
  const ancho = typeof window === 'undefined' ? 320 : Math.min(window.innerWidth * (letra > 1.15 ? 0.92 : 0.86), 400 * letra)
  const p = useMotionValue(0)
  const x = useTransform(p, [0, 1], [0, ancho])
  const escala = useTransform(p, [0, 1], [1, 0.9])
  const radio = useTransform(p, [0, 1], [0, 28])
  // Las esquinas redondas NO se recortan: el lienzo WebGL del mapa es una capa aparte y, con la
  // transformación en curso, ni border-radius+overflow ni clip-path lo recortaban siempre (se veía
  // redondo, cuadrado, redondo: parpadeaba). Se TAPAN: cuatro cuartos de círculo del color de
  // atrás encima del mapa. Pintar encima no depende de cómo componga el navegador.
  const sombra = useTransform(p, [0, 1], ['0 0 0 0 rgb(0 0 0 / 0)', '0 30px 60px -20px rgb(0 0 0 / 0.45)'])
  const panelX = useTransform(p, [0, 1], [-ancho * 0.25, 0])
  const panelOp = useTransform(p, [0, 0.35, 1], [0, 0.6, 1])
  const resorte = { type: 'spring', stiffness: 360, damping: 36, mass: 0.9 }
  useEffect(() => { animate(p, abierto ? 1 : 0, resorte) }, [abierto]) // eslint-disable-line react-hooks/exhaustive-deps
  const soltar = (_, i) => {
    const abre = i.velocity.x > 350 || (i.velocity.x > -350 && p.get() > 0.45)
    setAbierto(abre)
    animate(p, abre ? 1 : 0, resorte)
  }
  const cerrar = () => setAbierto(false)
  return (
    <div className="relative h-full overflow-hidden bg-sidebar">
      <motion.aside aria-label={titulo} style={{ x: panelX, opacity: panelOp, width: ancho }} className="absolute inset-y-0 left-0 flex flex-col pb-[calc(var(--alto-dock,92px)+4px)]" inert={!abierto}>
        <div className="flex items-center gap-2 px-3 pt-3 pb-2">
          <div className="min-w-0 flex-1">{cabecera}</div>
          <button type="button" onClick={cerrar} aria-label="Cerrar el panel" className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-accent"><XIcon className="size-4" /></button>
        </div>
        {/* Solo vertical: lo que entra o se arrastra de lado (SeccionesDeslizables) no abre scroll a lo ancho. */}
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain pb-4">{panel}</div>
      </motion.aside>

      <motion.div style={{ x, scale: escala, borderRadius: radio, boxShadow: sombra, transformOrigin: '0% 50%' }} className="absolute inset-0">
        <div className="absolute inset-0 overflow-hidden bg-background">{children}</div>
        {[['top-0 left-0', '100% 100%'], ['top-0 right-0', '0% 100%'], ['bottom-0 left-0', '100% 0%'], ['bottom-0 right-0', '0% 0%']].map(([sitio, centro]) => (
          <motion.span key={sitio} aria-hidden="true" className={`pointer-events-none absolute z-50 ${sitio}`}
            style={{ width: radio, height: radio, background: `radial-gradient(ellipse farthest-side at ${centro}, transparent 98%, var(--sidebar) 100%)` }} />
        ))}
        {/* Abierto: el mapa entero se toca para cerrar o se arrastra de vuelta */}
        {abierto && <motion.div className="absolute inset-0 z-40 touch-none" onTap={cerrar}
          onPan={(_, i) => p.set(Math.max(0, Math.min(1, 1 + i.offset.x / ancho)))} onPanEnd={soltar} />}
      </motion.div>
      {/* Cerrado: la orilla izquierda abre el panel siguiendo al dedo */}
      {!abierto && <motion.div aria-hidden="true" className="absolute inset-y-0 left-0 z-40 w-4 touch-none"
        onPan={(_, i) => p.set(Math.max(0, Math.min(1, i.offset.x / ancho)))} onPanEnd={soltar} />}
    </div>
  )
}
