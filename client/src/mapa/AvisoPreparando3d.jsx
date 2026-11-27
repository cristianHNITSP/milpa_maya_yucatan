import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { DripLoader } from '@/components/devl/drip-loaders'
import { EQUIPO } from '@/lib/equipo'
import { VERSION_APP } from '@/lib/telemetriaPura'
import { alCambiarPendientes, compilacionesPendientes } from './precalentar'

/**
 * «Preparando el mapa 3D, solo esta vez»: una pastilla chica dentro del mapa (no tapa ni bloquea nada).
 * Sale solo si la preparación de los shaders (precalentar.js) pasa de 300 ms Y en este aparato aún no se
 * preparó esta versión (clave con la versión y el nombre de la gráfica). Las veces siguientes se precalienta
 * igual pero en silencio (el navegador ya trae los shaders en su caché). Se va cuando no queda nada por
 * compilar y el mapa dibuja a ritmo (3 cuadros seguidos de menos de 50 ms), o a los 15 s como tope.
 * La marca se guarda al terminar la primera preparación, salga o no el aviso.
 */
const ESPERA_MS = 300, TOPE_MS = 15000, CUADROS = 3, CUADRO_LENTO_MS = 50
const clave = () => `simdes:mapa3d-listo:${VERSION_APP}:${EQUIPO.gpu?.valor ?? 'gpu-desconocida'}`
const yaPreparado = () => { try { return localStorage.getItem(clave()) != null } catch { return false } }
const marcar = () => { try { localStorage.setItem(clave(), '1') } catch { /* sin almacenamiento: avisa otra vez */ } }

export function AvisoPreparando3d({ className }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    let temporizador = 0, tope = 0, raf = 0, mostrado = false, desde = 0
    const ocultar = () => {
      cancelAnimationFrame(raf); clearTimeout(tope); mostrado = false
      marcar(); setVisible(false)
    }
    const mirarCuadros = () => {
      let rapidos = 0, antes = performance.now()
      const paso = (t) => {
        if (!mostrado) return
        if (compilacionesPendientes() > 0) return // se retoma al terminar la siguiente
        rapidos = t - antes < CUADRO_LENTO_MS ? rapidos + 1 : 0
        antes = t
        if (rapidos >= CUADROS) ocultar()
        else raf = requestAnimationFrame(paso)
      }
      raf = requestAnimationFrame(paso)
    }
    const mostrar = () => { mostrado = true; setVisible(true); tope = setTimeout(ocultar, TOPE_MS) }
    const alCambiar = (n) => {
      if (n > 0) {
        cancelAnimationFrame(raf)
        desde ||= performance.now()
        if (!mostrado && !temporizador && !yaPreparado()) {
          temporizador = setTimeout(() => {
            temporizador = 0
            if (compilacionesPendientes() === 0 || mostrado) return
            mostrar()
          }, ESPERA_MS)
        }
      } else {
        clearTimeout(temporizador); temporizador = 0
        // Con el hilo ocupado el temporizador puede llegar tarde: lo que midió más de 300 ms cuenta igual.
        if (!mostrado && desde && performance.now() - desde > ESPERA_MS && !yaPreparado()) mostrar()
        // Toda preparación terminada cuenta como «ya preparado», haya salido el aviso o no: si solo se guardaba
        // al salir, una primera visita rápida no marcaba y el aviso salía en la SEGUNDA (medido: 2 de 3).
        if (desde) marcar()
        desde = 0
        if (mostrado) mirarCuadros()
      }
    }
    const baja = alCambiarPendientes(alCambiar)
    alCambiar(compilacionesPendientes())
    return () => { baja(); clearTimeout(temporizador); clearTimeout(tope); cancelAnimationFrame(raf) }
  }, [])
  return (
    <AnimatePresence>
      {visible && (
        <motion.div key="preparando" role="status" aria-live="polite" data-tapa-mapa=""
          initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.2 }}
          className={`pointer-events-none flex items-center gap-2 rounded-full border bg-card/95 py-1.5 ps-2.5 pe-3.5 font-medium text-sm shadow-sm ${className ?? ''}`}>
          <DripLoader variant="split" size={20} label="Preparando" siempre className="text-primary" />
          Preparando el mapa 3D, solo esta vez
        </motion.div>
      )}
    </AnimatePresence>
  )
}
