import { StrictMode } from 'react'
import { limpiarClavesRetiradas } from './utils/limpiezaLocal';
import LimiteDeError from './components/LimiteDeError';
import { createRoot } from 'react-dom/client'
import { IonApp, setupIonicReact } from '@ionic/react'

/* Core CSS required for Ionic components to work properly */
import '@ionic/react/css/core.css'

/* Basic CSS for apps built with Ionic */
import '@ionic/react/css/normalize.css'
import '@ionic/react/css/structure.css'
import '@ionic/react/css/typography.css'

/* Optional CSS utils that can be commented out */
import '@ionic/react/css/padding.css'
import '@ionic/react/css/float-elements.css'
import '@ionic/react/css/text-alignment.css'
import '@ionic/react/css/text-transformation.css'
import '@ionic/react/css/flex-utils.css'

import '@ionic/react/css/display.css'

/* Paleta oscura de Ionic en modo clase: se activa al añadir
   la clase .ion-palette-dark al <html> (lo maneja ThemeContext). */
import '@ionic/react/css/palettes/dark.class.css'

/* Paletas de alto contraste (accesibilidad): se activan con la clase
   .ion-palette-high-contrast (lo maneja AccessibilityContext). */
import '@ionic/react/css/palettes/high-contrast.class.css'
import '@ionic/react/css/palettes/high-contrast-dark.class.css'

/* Sistema de diseño (docs/SISTEMA-DE-DISENO-REFERENCIA.md).
   variables.css DEBE ir después de las paletas de Ionic de arriba: es lo que
   sustituye la paleta por defecto por la de CICY. */
import './theme/variables.css'
import './theme/liquid-glass.css'
import './theme/segmentos.css'
import './theme/info-patterns.css'

import './tailwind.css'
import './index.css'
import './theme/accessibility.css'
import './theme/desktop-nav.css'

/* Piel Material 3 para Android. Va AL FINAL: todas sus reglas están acotadas a
   `html.md`, así que en modo iOS no aporta ni un byte de estilo aplicado. */
import './theme/material.css'

/* Menús nativos en iOS: los overlays del sistema (action sheet, alerta, select,
   picker) usan colores y animación NATIVOS de iOS, no el tema. Acotado a
   `html.ios`; en Material no aplica. */
import './theme/ios-overlays.css'

/* Modales, alertas, hojas de acción y popovers con el lenguaje del kit
   (bits/). Después de las dos pieles: es la capa que las unifica. */
import './theme/overlays-bits.css'

/* Lo desactivado, con un solo lenguaje en todo el kit. El último. */
import './theme/inerte.css'

/* Barra de pestañas flotante de cristal, solo iOS. Va DESPUÉS de
   desktop-nav.css y material.css: en escritorio aquella la oculta con
   `display: none` dentro de una media query (que gana por especificidad de
   contexto), y en Material no aplica nada de este archivo. */

/* Controles de formulario con los colores fijos del sistema iOS (switch verde,
   slider azul). Solo `html.ios`; en Material conservan el color de marca, que
   es lo correcto en MD3. */
import './theme/ios-controls.css'

/* Capa de IDENTIDAD — va la ÚLTIMA a propósito.
   Los cuatro gestos propios que hacen que la app sea de alguien y no una demo
   de las guías de Apple y Google: filo teñido en las superficies agrupadas,
   medallón bajo los iconos de fila, toque tintado de marca y anillo de foco
   propio. Importada al final para que pueda rematar lo que ponen las capas de
   plataforma, y para poder quitarla de una sola línea si no convence.
   No toca la barra inferior de iOS ni el mapa. Ver theme/identidad.css. */
import './theme/identidad.css'

import { vigilarAnclaScroll } from './utils/anclaScroll';
import { vigilarRevelado } from './utils/revelar';
import { cerrarTecladoConEnter } from './utils/tecladoEnter'
import { vigilarArmazon } from './utils/armazon.js'
import { vigilarTextosDeAyuda } from './utils/textoAyudaAjustado';
import { vigilarInvitaciones } from './utils/invitarToque';
import App from './App.jsx'
import AvisosTrabajo from './components/ui/AvisosTrabajo.jsx'
import { PlatformProvider } from './context/PlatformContext.jsx'
import { ThemeProvider } from './context/ThemeContext.jsx'
import { EscenarioProvider } from './context/EscenarioContext.jsx'
import { AccessibilityProvider } from './context/AccessibilityContext.jsx'
import { AuthProvider } from './context/AuthContext.jsx'
import { ParticlesProvider } from '@tsparticles/react'
import { loadSlim } from '@tsparticles/slim'
import { LLUVIA_HABILITADA } from './utils/lluviaEstilo.js'
import { GAMA_BAJA } from './utils/movimiento';
import { sinMenuAlGirar } from './utils/sinMenuAlGirar';

// Lo que los componentes de React Bits animan SOLO con CSS (brillos,
// entradas de texto, la luz de las tarjetas) no puede preguntar por la gama
// del equipo: se lo dice esta clase, igual que `.ax-reduce-motion` les dice
// lo de reducir movimiento (components/bits/bits.css).
if (GAMA_BAJA) document.documentElement.classList.add('bits-gama-baja');

// Preferencia de accesibilidad guardada: si "reducir movimiento" está activo,
// arrancamos con las animaciones globales de Ionic desactivadas (modales,
// alerts, action-sheets…). Las transiciones de tabs se controlan en runtime
// vía la prop `animated` del IonRouterOutlet (MainTabs).
const a11yGuardado = (() => {
    try {
        return JSON.parse(localStorage.getItem('a11y')) || {};
    } catch {
        return {};
    }
})();

// ═══════════════════════════════════════════════════════════════════════════
//  MODO VISUAL — cambiar aquí para alternar entre los dos diseños nativos.
//
//    'ios' -> diseño iOS
//    'md'  -> diseño Material 3 (la piel vive en theme/material.css, acotada
//             a `html.md`; en modo iOS no aplica ninguna de sus reglas)
//
//  Ionic lee este valor UNA SOLA VEZ y escribe la clase (`ios`/`md`) y el
//  atributo `mode` en el <html>. No se puede alternar en caliente: hay que
//  recargar. Ver docs/SISTEMA-DE-DISENO-REFERENCIA.md §14.
// ═══════════════════════════════════════════════════════════════════════════
const MODO_UI = 'md' // 'ios' | 'md ';

setupIonicReact({
    mode: MODO_UI,
    animated: !a11yGuardado.reducirMovimiento,
  })

// El armazón (raíl o barra inferior) se decide aquí, no con una media query:
// ver utils/armazon.js. Antes de montar, para que el primer pintado ya salga bien.
vigilarArmazon()
vigilarTextosDeAyuda()
vigilarInvitaciones()

// El scroll no se mueve solo en ningún contenedor: si el contenido encoge
// por debajo de donde estás mirando, se compensa antes de pintar. Ver
// utils/anclaScroll.js.
vigilarAnclaScroll()
// Lo de más abajo aparece al llegar a ello (utils/revelar.js).
vigilarRevelado()
// Táctil: Enter en un campo cierra el teclado (utils/tecladoEnter.js).
cerrarTecladoConEnter()

// Se van las claves que la aplicación dejó de usar. Ver el módulo.
limpiarClavesRetiradas();

// Girar la cámara con el botón derecho no abre el menú del navegador.
sinMenuAlGirar();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {/* ── El último recurso, en la RAÍZ ────────────────────────────────────
        Los límites de error que hay están dentro de cada página, así que
        cubren lo que pasa DESPUÉS de arrancar. Lo que falle antes —un
        proveedor, el router, el propio arranque— no lo recoge nadie: React
        desmonta el árbol entero y queda una pantalla en blanco, sin un
        mensaje, sin un botón, sin nada que copiar para reportarlo. Y en el
        teléfono se manifiesta como "hay que refrescar dos veces para entrar".
        Esto no evita el fallo: evita que el fallo sea mudo. */}
    <LimiteDeError donde="la aplicación" raiz cuerpo="Recarga para volver a entrar; tus datos guardados siguen a salvo.">
    <IonApp>
      <PlatformProvider>
        <ThemeProvider>
          <EscenarioProvider>
            <AccessibilityProvider>
              {/* La sesión va DENTRO de tema y accesibilidad: la pantalla de
                  acceso también respeta modo oscuro, escala de texto y alto
                  contraste. */}
              <AuthProvider>
                {/* Motor de partículas de la lluvia (LluviaOverlay.jsx) —
                    descartada, ver LLUVIA_HABILITADA en utils/lluviaEstilo.js.
                    Con la bandera en `false` ni se monta `ParticlesProvider`:
                    su `init` (que registra el preset "slim" de tsParticles en
                    el motor compartido) no se ejecuta en absoluto, no solo se
                    deja sin usar. Cuando `LLUVIA_HABILITADA` estaba en `true`
                    vivía envolviendo <App/> aquí (y no dentro de MapView.jsx,
                    para no perder el motor cada vez que un mapa se monta y
                    desmonta) — mismo lugar si se retoma. */}
                {LLUVIA_HABILITADA ? (
                  <ParticlesProvider init={async (motor) => { await loadSlim(motor); }}>
                    <App />
                  </ParticlesProvider>
                ) : (
                  <App />
                )}
              </AuthProvider>
              {/* Avisos de trabajo en curso (components/ui/AvisosTrabajo.jsx):
                  uno para toda la app, fuera del router, para que un cálculo
                  que sigue al cambiar de pantalla no pierda su aviso. */}
              <AvisosTrabajo />
            </AccessibilityProvider>
          </EscenarioProvider>
        </ThemeProvider>
      </PlatformProvider>
    </IonApp>
    </LimiteDeError>
  </StrictMode>,
)
