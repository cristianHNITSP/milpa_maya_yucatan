import { IonRouterOutlet, IonSpinner } from '@ionic/react';
import { IonReactRouter } from '@ionic/react-router';
import { Route } from 'react-router';

import PreferenciasMenu from './components/PreferenciasMenu';
import MainTabs from './components/MainTabs';
import LoginPage from './pages/LoginPage';
import RegistroPage from './pages/RegistroPage';
import AccesoShell from './components/AccesoShell';
import { useAuth } from './context/AuthContext';
import { rutaInicioPorRol, inicioEsExterno } from './pages/data/perfil.data';
import { useEffect, useState } from 'react';
import { onPedidoRegistro } from './utils/accesoInicial';
import { confirmarDescarte } from './utils/confirmarDescarte';
import AvisoUbicacion from './components/AvisoUbicacion';

function App() {
  const { haySesion, cargandoSesion, rol } = useAuth();
  // El panel de admin vive FUERA de esta app (Flask, en /interno). Un admin
  // no entra al SPA: se le saca antes de montar nada.
  const fueraDelSpa = haySesion && inicioEsExterno(rol);

  // El salto va AQUÍ y no dentro de MainTabs, que es donde estaba: allí el
  // efecto solo corre DESPUÉS de montar el armazón de pestañas y su página,
  // así que se veía el panel de la app un instante antes de saltar al de
  // Flask. Reportado tal cual: "manda primero al admin de la app Ionic y
  // luego al Flask admin".
  useEffect(() => {
    if (fueraDelSpa) window.location.replace(rutaInicioPorRol(rol));
  }, [fueraDelSpa, rol]);
  // Acceso y registro se alternan con estado local, no con rutas: sin sesión no
  // hay router montado todavía, y montar uno solo para dos pantallas que se
  // turnan sería más maquinaria que problema. Además evita que /registro quede
  // alcanzable por URL cuando ya hay sesión.
  const [enRegistro, setEnRegistro] = useState(false);
  // Alguien puede pedir desde DENTRO de la app que la pantalla de acceso se
  // abra en el registro — hoy, el aviso de "crea una cuenta" que ve un
  // invitado. Se escucha en vez de leerlo al montar porque este componente no
  // se vuelve a montar al cerrar sesión: sigue vivo y solo cambia lo que pinta.
  // Ver utils/accesoInicial.js.
  useEffect(() => onPedidoRegistro(() => setEnRegistro(true)), []);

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

  // Rol con panel externo: no se monta el router ni una sola página de la
  // app. Se enseña el mismo spinner que mientras se resuelve la sesión —
  // es un instante y ya se está yendo a otro sitio.
  //
  // `window.location.replace` y no `assign`: así el panel de Flask no queda
  // apilado sobre la app en el historial, y el botón "atrás" del navegador
  // no devuelve a una pantalla que este rol no debe ver.
  if (fueraDelSpa) {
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
    <IonReactRouter
      /*
       * Cómo se pregunta antes de abandonar una pantalla con cambios sin
       * guardar. Sin esto, React Router usa `window.confirm`: un diálogo que
       * dibuja el NAVEGADOR, sin nuestro tema, sin respetar la escala de texto
       * de accesibilidad y con la tipografía del sistema. Es justo lo que §1.5
       * manda evitar cuando existe el componente de Ionic.
       *
       * Va aquí y no en cada pantalla a propósito: así CUALQUIER pantalla que
       * llame a `history.block` recibe nuestro diálogo, sin tener que
       * acordarse de nada. React Router pasa el mensaje que devolvió el
       * bloqueo, así que cada una puede escribir el suyo.
       */
      getUserConfirmation={(mensaje, callback) => {
        confirmarDescarte({ mensaje }).then(callback);
      }}
    >
      <PreferenciasMenu />
      {/* Fuera del layout de las páginas, como el menú de preferencias o un
          toast. Antes se montaba DENTRO del contenido de tres pantallas y eso
          traía dos problemas: empujaba el contenido al aparecer y desaparecer,
          y cada pantalla llevaba su propia copia con su propio estado.

          Aquí es una sola instancia, anclada bajo la cabecera. El componente
          decide en qué rutas se muestra —ver su `RUTAS_CON_AVISO`—, porque eso
          es asunto suyo y no del armazón. */}
      <AvisoUbicacion />
      <IonRouterOutlet id="main-content">
        <Route render={() => <MainTabs />} />
      </IonRouterOutlet>
    </IonReactRouter>
  );
}

export default App;
