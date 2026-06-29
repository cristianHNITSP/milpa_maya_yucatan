import { StrictMode } from 'react'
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

import './index.css'
import App from './App.jsx'
import { PlatformProvider } from './context/PlatformContext.jsx'
import { ThemeProvider } from './context/ThemeContext.jsx'

setupIonicReact({
    mode: 'ios',
  })

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <IonApp>
      <PlatformProvider>
        <ThemeProvider>
          <App />
        </ThemeProvider>
      </PlatformProvider>
    </IonApp>
  </StrictMode>,
)
