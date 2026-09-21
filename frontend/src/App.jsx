import { IonRouterOutlet } from '@ionic/react';
import { IonReactRouter } from '@ionic/react-router';
import { Route } from 'react-router';

import PreferenciasMenu from './components/PreferenciasMenu';
import MainTabs from './components/MainTabs';
import LoginPage from './pages/LoginPage';
import RegistroPage from './pages/RegistroPage';
import AccesoShell from './components/AccesoShell';
import PantallaMantenimiento from './components/PantallaMantenimiento';
import { useAuth } from './context/AuthContext';
import { rutaInicioPorRol, inicioEsExterno } from './pages/data/perfil.data';
import { useEffect, useState } from 'react';
import { onPedidoRegistro } from './utils/accesoInicial';
import { alPedirCuenta } from './utils/avisos';
import { confirmarDescarte } from './utils/confirmarDescarte';
import { alEntrarEnMantenimiento, apiFetch } from './utils/apiCliente';
import { cancelarAvisoProximo } from './utils/mantenimientoProximo';
import LatticeLoader from './components/bits/LatticeLoader';

function App() {
  const { haySesion, cargandoSesion, rol, esInvitado } = useAuth();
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
  // `null` = no hay mantenimiento en curso. Se levanta desde CUALQUIER
  // petición que pise una ruta protegida por `check_maintenance` (ver
  // utils/apiCliente.js) — vive aquí arriba, no dentro de MapPage/etc.,
  // porque las rutas protegidas (municipios, denue, interpolación de
  // clima) las usan varias pantallas, no solo el mapa.
  const [mantenimiento, setMantenimiento] = useState(null);
  // ¿YA SABEMOS si hay mantenimiento? Distinto de `mantenimiento === null`,
  // que solo dice "no hay" — y al arrancar, "no hay" y "todavía no
  // preguntamos" son la misma cosa vista desde fuera. Mientras esto sea
  // `false` no se pinta la aplicación: ver el bloque de espera más abajo.
  const [mantenimientoResuelto, setMantenimientoResuelto] = useState(false);
  // La cuenta atrás del aviso previo (ver AvisoMantenimientoProximo.jsx)
  // vive en utils/mantenimientoProximo.js — mismo patrón pub-sub que
  // parcelasGuardadas.js, para que AppLayout.jsx pueda montar el aviso
  // DENTRO de cada página (junto a AvisoUbicacion) sin que este componente
  // tenga que pasarle el estado. Aquí solo hace falta cancelarlo si el
  // bloqueo real ya llegó por otro camino (una petición chocó con el 503
  // antes de que la cuenta atrás terminara).
  useEffect(() => alEntrarEnMantenimiento(({ mensaje }) => {
      setMantenimiento(mensaje);
      cancelarAvisoProximo();
  }), []);
  // ── Se PREGUNTA el estado, no se espera a chocarse con él ───────────
  //
  // Antes esto pedía `/api/gis/municipios` y se enteraba por el 503. Dos
  // problemas, y el segundo es el grave:
  //
  //   · Solo corría con sesión, así que un invitado veía la aplicación
  //     entera durante el mantenimiento sin enterarse.
  //   · Y sobre todo: el 503 llega DESPUÉS del primer pintado. La app se
  //     dibujaba completa y la pantalla de mantenimiento la tapaba al
  //     volver la respuesta. Con red rápida es un parpadeo; con red lenta
  //     es una ventana en la que alguien empieza algo que va a fallar.
  //     Reportado tal cual: "veo la app y con un internet lento puede
  //     significar que un usuario haga una transacción fallida".
  //
  // `/api/estado/mantenimiento` es público, no toca la base y contesta 200
  // siempre (ver app/__init__.py), justamente para poder esperarlo antes
  // de pintar sin cobrarle una consulta a cada arranque.
  useEffect(() => {
    let vivo = true;
    apiFetch('/api/estado/mantenimiento')
      .then((estado) => {
        if (!vivo) return;
        if (estado?.mantenimiento) setMantenimiento(estado.mensaje);
      })
      .catch(() => {
        // Si esto falla no hay red, o el API está caído — que NO es
        // mantenimiento. Se sigue adelante: la app se pinta y, si de
        // verdad hay mantenimiento, el 503 de la primera ruta protegida
        // la tapa como hacía antes. Peor sería quedarse en el spinner
        // para siempre por una petición perdida.
      })
      .finally(() => { if (vivo) setMantenimientoResuelto(true); });
    return () => { vivo = false; };
  }, []);

  // Alguien puede pedir desde DENTRO de la app que la pantalla de acceso se
  // abra en el registro — hoy, el aviso de "crea una cuenta" que ve un
  // invitado. Se escucha en vez de leerlo al montar porque este componente no
  // se vuelve a montar al cerrar sesión: sigue vivo y solo cambia lo que pinta.
  // Ver utils/accesoInicial.js.
  useEffect(() => onPedidoRegistro(() => setEnRegistro(true)), []);

  // Y el aviso de "para esto necesitas una cuenta" (`avisoError` cuando el
  // backend contesta 409 con `necesita_cuenta`) lleva al mismo sitio. El
  // módulo de avisos no conoce el router, así que la aplicación le presta
  // el camino una sola vez, igual que con `alTerminarSesion`.
  useEffect(() => alPedirCuenta(() => setEnRegistro(true)), []);

  // Mientras se resuelve /api/auth/me (¿la cookie de sesión sigue siendo
  // válida?) no se sabe todavía si hay sesión — mostrar el login de una vez
  // sería un parpadeo falso para quien SÍ tenía sesión, y se corregiría solo
  // un instante después. Una pantalla en blanco con spinner es más honesta
  // que enseñar y desdecir. Es breve: una sola petición, y de entrada nunca
  // corre para el modo invitado (ver AuthContext.jsx, no pasa por red).
  // Ni la sesión ni el mantenimiento están resueltos todavía. Se espera a
  // los DOS, y por la misma razón: enseñar la aplicación y desdecirse un
  // instante después es peor que esperar. Las dos preguntas van en
  // paralelo —cada una en su efecto— así que la espera es la de la más
  // lenta, no la suma.
  if (cargandoSesion || !mantenimientoResuelto) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh' }}>
        <LatticeLoader label="Cargando" />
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
        <LatticeLoader label="Cargando" />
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
  // Sin sesión, o un INVITADO que pidió crear su cuenta.
  //
  // Lo segundo es lo que hace que la promesa se cumpla. Un invitado tiene
  // sesión de verdad (rol `invitado`, ver POST /api/auth/invitado), así que
  // `haySesion` es cierto y esta pantalla no se montaba: para llegar al
  // registro había que CERRAR SESIÓN antes, y eso borra la cookie del
  // invitado. Sin esa cookie el backend no puede reconocerlo al registrarse
  // (`_invitado_de_la_peticion`), crea una cuenta nueva, y la parcela que
  // acababa de trazar se queda colgando de un usuario abandonado: trabajo
  // perdido en silencio, justo lo que este diseño existe para evitar.
  //
  // Así que se le enseña el registro CON la sesión puesta. Al registrarse,
  // su misma fila se convierte en la cuenta y no se mueve nada.
  if (!haySesion || (esInvitado && enRegistro)) {
    return (
      <AccesoShell
        enRegistro={enRegistro}
        login={<LoginPage onRegistro={() => setEnRegistro(true)} />}
        registro={<RegistroPage onVolver={() => setEnRegistro(false)} />}
      />
    );
  }

  // Después del login/registro (esos NO están protegidos por
  // `check_maintenance`, ver auth/routes.py) y antes del router: bloquea
  // toda la app de tabs, no una pantalla suelta, porque las rutas que
  // disparan esto (municipios, denue, clima) las pisan varias.
  if (mantenimiento) {
    return (
      <PantallaMantenimiento
        mensaje={mantenimiento}
        onListo={() => setMantenimiento(null)}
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
      {/* Ni el aviso de ubicación ni el de mantenimiento próximo van aquí:
          los dos viven dentro de AppLayout (una sola instancia por página,
          arriba del todo del contenido) — fuera de IonContent el
          `position: sticky` no tiene contenedor de scroll del que colgar.
          Ver el comentario en AppLayout.jsx. */}
      <IonRouterOutlet id="main-content">
        <Route render={() => <MainTabs />} />
      </IonRouterOutlet>
    </IonReactRouter>
  );
}

export default App;
