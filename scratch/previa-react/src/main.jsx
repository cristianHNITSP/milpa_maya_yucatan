import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { IonApp, setupIonicReact } from '@ionic/react'
import { MotionConfig } from 'motion/react'
import '@ionic/react/css/core.css'
import './index.css'
import App from './App.jsx'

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
  return <MotionConfig reducedMotion={quieto ? 'always' : 'user'}><IonApp><App /></IonApp></MotionConfig>
}

createRoot(document.getElementById('root')).render(<StrictMode><Raiz /></StrictMode>)
