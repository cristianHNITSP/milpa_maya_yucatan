import { IonRouterOutlet } from '@ionic/react';
import { IonReactRouter } from '@ionic/react-router';
import { Route } from 'react-router';

import PreferenciasMenu from './components/PreferenciasMenu';
import MainTabs from './components/MainTabs';

function App() {

  return (
    <IonReactRouter>
      <PreferenciasMenu />
      <IonRouterOutlet id="main-content">
        <Route render={() => <MainTabs />} />
      </IonRouterOutlet>
    </IonReactRouter>
  );
}

export default App;
