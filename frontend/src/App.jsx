import { IonRouterOutlet, IonSpinner } from '@ionic/react';
import { IonReactRouter } from '@ionic/react-router';
import { Route } from 'react-router';

import PreferenciasMenu from './components/PreferenciasMenu';
import MainTabs from './components/MainTabs';
import LoginPage from './pages/LoginPage';
import RegistroPage from './pages/RegistroPage';
import AccesoShell from './components/AccesoShell';
import { useAuth } from './context/AuthContext';
import { useState } from 'react';

function App() {
  const { haySesion, cargandoSesion } = useAuth();
  // Acceso y registro se alternan con estado local, no con rutas: sin sesión no
  // hay router montado todavía, y montar uno solo para dos pantallas que se
  // turnan sería más maquinaria que problema. Además evita que /registro quede
  // alcanzable por URL cuando ya hay sesión.
  const [enRegistro, setEnRegistro] = useState(false);

  // Mientras se resuelve /api/auth/me (¿la cookie de sesión sigue siendo
  // válida?) no se sabe todavía si hay sesión — mostrar el login de una vez
  // sería un parpadeo falso para quien SÍ tenía sesión, y se corregiría solo
  // un instante después. Una pantalla en blanco con spinner es más honesta
  // que enseñar y desdecir. Es breve: una sola petición, y de entrada nunca
  // corre para el modo invitado (ver AuthContext.jsx, no pasa por red).
  if (cargandoSesion) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh' }}>
        <IonSpinner name="crescent" />
      </div>
    );
  }

  // Sin sesión se monta SOLO la pantalla de acceso: ni router de tabs ni menú
  // de Preferencias. Así no hay ruta que adivinar para colarse, y de paso no se
  // instancian el mapa ni el resto de páginas mientras no hacen falta.
  // `haySesion` es true tanto con cuenta como en modo invitado — quién puede
  // ver qué lo deciden `autenticado`/`esInvitado` dentro de cada página.
  // Acceso y registro se alternan con estado local, no con rutas: sin sesión
  // no hay router montado todavía (ver abajo), y montar uno solo para dos
  // pantallas que se turnan sería más maquinaria que problema. Además evita que
  // /registro quede accesible por URL cuando ya hay sesión.
  if (!haySesion) {
    return (
      <AccesoShell
        enRegistro={enRegistro}
        login={<LoginPage onRegistro={() => setEnRegistro(true)} />}
        registro={<RegistroPage onVolver={() => setEnRegistro(false)} />}
      />
    );
  }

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
