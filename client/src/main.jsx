import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { IonApp, setupIonicReact } from '@ionic/react'
import { MotionConfig } from 'motion/react'
import '@ionic/react/css/core.css'
import './index.css'
// Antes de pintar nada: aplica tema, paleta y accesibilidad guardados en <html>.
import './lib/preferencias'
import { instalarVida } from './lib/vida'

instalarVida()
import App from './App.jsx'
import { AuthProvider } from './lib/sesion'
import { AvisosRaiz } from './lib/avisos'
import { ConfirmarRaiz } from './lib/confirmar'
import { DocumentoRaiz } from './lib/documento'
import { Mantenimiento } from './simdes/Mantenimiento'
import { VersionNueva } from '@/simdes/VersionNueva'

// Ionic solo como base: sus hojas (avisos) y la detección del dispositivo.
// Todo lo demás es devl.dev.
setupIonicReact({ mode: 'ios' })

/** "Reducir movimiento" de Preferencias (clase en <html>) también calma a motion. */
function Raiz() {
  const [quieto, setQuieto] = useState(false)
  useEffect(() => {
    const o = new MutationObserver(() => setQuieto(document.documentElement.classList.contains('sin-movimiento')))
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => o.disconnect()
  }, [])
  return <MotionConfig reducedMotion={quieto ? 'always' : 'user'}><IonApp><AuthProvider><App /><AvisosRaiz /><ConfirmarRaiz /><DocumentoRaiz /><Mantenimiento /><VersionNueva /></AuthProvider></IonApp></MotionConfig>
}

createRoot(document.getElementById('root')).render(<StrictMode><Raiz /></StrictMode>)
