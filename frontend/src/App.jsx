import { IonRouterOutlet } from '@ionic/react';
import { IonReactRouter } from '@ionic/react-router';
import { Route } from 'react-router';

import PreferenciasMenu from './components/PreferenciasMenu';
import MainTabs from './components/MainTabs';
import LoginPage from './pages/LoginPage';
import { useAuth } from './context/AuthContext';

function App() {
  const { haySesion } = useAuth();

  // Sin sesión se monta SOLO la pantalla de acceso: ni router de tabs ni menú
  // de Preferencias. Así no hay ruta que adivinar para colarse, y de paso no se
  // instancian el mapa ni el resto de páginas mientras no hacen falta.
  // `haySesion` es true tanto con cuenta como en modo invitado — quién puede
  // ver qué lo deciden `autenticado`/`esInvitado` dentro de cada página.
  if (!haySesion) return <LoginPage />;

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
