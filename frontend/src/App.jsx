import { useState } from 'react'

import {
  IonPage,
  IonContent,
  IonHeader,
  IonTitle,
  IonToolbar,
  IonFooter,
  IonButton,
  IonTabButton,
  IonTabBar,
} from '@ionic/react'

function App() {
  const [count, setCount] = useState(0)

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>Milpa Maya Yucatán</IonTitle>
        </IonToolbar>
      </IonHeader>

      <IonContent>
        <h1>SIMDES</h1>
        <h4>Sistema de Información para la Gestión de Datos de la Milpa Maya</h4>
        <IonButton fill='outline'>Hola</IonButton>
      </IonContent>

      <IonTabBar>
        <IonTabButton>
          Tab 1
        </IonTabButton>
        <IonTabButton>
          Tab 2
        </IonTabButton>
        <IonTabButton>
          Tab 3
        </IonTabButton>
      </IonTabBar>

      <IonFooter>
        <IonToolbar>
          <IonTitle>Footer</IonTitle>
        </IonToolbar>
      </IonFooter>
    </IonPage>
  )
}

export default App
