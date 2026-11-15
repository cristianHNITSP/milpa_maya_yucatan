import { lazy, Suspense } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { XIcon } from 'lucide-react'
import { useEscalaTexto } from './escala'
import Barra from './Barra'
import CabeceraHoja from './CabeceraHoja'

/**
 * Las dos piezas del armazón de escritorio. Viven aquí y no en MainTabs porque
 * Tailwind solo genera las clases de las carpetas de tailwind.css.
 *
 * `BarraLateral`: la columna de la izquierda, sobre el suelo, que se pliega.
 * `Hoja`: el panel de contenido con su encabezado; las páginas van dentro.
 */
// `bits-dock`: el nombre con el que la bienvenida y el árbitro del mapa (MapView)
// encuentran la navegación principal; era la clase del Dock de antes.
export function BarraLateral({ plegada, ...barra }) {
  return (
    <motion.aside className="bits-dock sd relative h-full shrink-0 overflow-hidden" initial={false}
      animate={{ width: plegada ? 60 : 252 }} transition={{ type: 'spring', stiffness: 420, damping: 40 }}>
      <Barra plegada={plegada} {...barra} />
    </motion.aside>
  )
}

export function Hoja({ cabecera, children }) {
  return (
    <div className="absolute inset-y-2 start-0 end-2 flex flex-col overflow-hidden rounded-2xl bg-background shadow-[0_0_0_1px_var(--color-border),0_1px_2px_color-mix(in_srgb,var(--color-foreground)_5%,transparent)]">
      <CabeceraHoja {...cabecera} />
      <div className="relative min-h-0 flex-1">{children}</div>
    </div>
  )
}

// Se baja aparte (trae el selector de paleta, los deslizadores…) y MainTabs lo
// precarga cuando el navegador está libre, así que al abrirlo ya está: sin
// esto, la primera vez el panel se abría vacío y el contenido saltaba de golpe.
export const precargarPrefs = () => import('./PanelPreferencias')
const PanelPreferencias = lazy(precargarPrefs)

/** Mientras llega el contenido de Preferencias (solo si aun así tarda). */
export function EsqueletoPrefs() {
  return (
    <div className="grid gap-5" aria-hidden="true">
      {[56, 150, 120, 170].map((h) => <div key={h} className="animate-pulse rounded-2xl bg-muted/70" style={{ height: h }} />)}
    </div>
  )
}

/**
 * Preferencias, como un segundo panel junto a la barra. EMPUJA la hoja de
 * contenido hacia la derecha (la hoja es `flex: 1`: se hace más angosta), igual
 * que al plegar o desplegar la barra. El ancho crece con el tamaño de texto.
 */
export function PanelPrefs({ abierto, onCerrar, cuenta, onPerfil }) {
  const escala = useEscalaTexto()
  return (
    <AnimatePresence initial={false}>
      {abierto && (
        <motion.section key="prefs" aria-label="Preferencias" className="sd h-full shrink-0 overflow-hidden"
          initial={{ width: 0, opacity: 0 }} animate={{ width: 340 * escala, opacity: 1 }} exit={{ width: 0, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 380, damping: 40 }}>
          <div className="flex h-full flex-col" style={{ width: 340 * escala }}>
            <div className="flex h-16 shrink-0 items-center gap-2 px-4">
              <b className="font-semibold text-[17px] tracking-tight">Preferencias</b>
              <button type="button" onClick={onCerrar} aria-label="Cerrar preferencias" className="ms-auto grid size-8 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"><XIcon className="size-4" /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3 [scrollbar-width:thin]">
              <Suspense fallback={<EsqueletoPrefs />}><PanelPreferencias cuenta={cuenta} onPerfil={onPerfil} /></Suspense>
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  )
}
