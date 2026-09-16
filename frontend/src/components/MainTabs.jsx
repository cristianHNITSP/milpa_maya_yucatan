import { useEffect, useState } from 'react';
import { IonTabs, IonTabBar, IonTabButton, IonIcon, IonBadge, IonLabel, IonRouterOutlet, IonButton, useIonRouter } from '@ionic/react';
import { Route, Redirect, useLocation } from 'react-router';
import { menuController } from '@ionic/core/components';
import { useAccessibility } from '../context/AccessibilityContext';
import { useAuth } from '../context/AuthContext';
import TabPill from './TabPill';
import NotificacionesModal from './NotificacionesModal';
import { usePrimerosPasos } from '../hooks/usePrimerosPasos';
import { useAvisosReportes } from '../hooks/useAvisosReportes';
import { useAvisosProyectos } from '../hooks/useAvisosProyectos';
import { useAvisosDescargas } from '../hooks/useAvisosDescargas';
import { esModoIOS } from '../utils/platform';
import { rutaInicioPorRol } from '../pages/data/perfil.data';
import { alPedirAvisos, alPedirRuta, avisoOk, accionVerAvisos } from '../utils/avisos';
import { iniciarHub, suscribir } from '../utils/hubSocket';

import {
    map, mapOutline,
    leaf, leafOutline,
    speedometer, speedometerOutline,
    statsChart, statsChartOutline,
    person, personOutline,
    settingsOutline,
    notificationsOutline,
} from 'ionicons/icons';

import MapPage          from '../pages/MapPage';
import MiResumenPage    from '../pages/MiResumenPage';
import PacelasPage      from '../pages/MiParcelasPage';
import AdminResumenPage from '../pages/AdminResumenPage';
import NotificacionesPage from '../pages/NotificacionesPage';
import ProfilePage      from '../pages/ProfilePage';

// Cada tab con su icono relleno (activo) y outline (inactivo).
//
// ── Orden e íconos, revisados ────────────────────────────────────────────
//
// Antes: Mapa, Mi Resumen, Mis Parcelas, Dashboard, Perfil — con Mi Resumen
// llevando el ícono de gráfica de barras (`statsChart`) y el Dashboard de
// administración uno de cuadrícula (`grid`), al revés de lo que cada uno
// ES: el Dashboard de admin (AdminResumenPage.jsx) es el que está lleno de
// gráficas —dona, barras, dispersión—, y Mi Resumen es un tablero de
// MÉTRICAS propias (parcelas, hectáreas, kWp, inversión), no una lista de
// categorías. Reportado tal cual: "los íconos no son los correctos para
// representar cada sección".
//
// Orden nuevo, por flujo de trabajo: se traza en el MAPA, se administra en
// MIS PARCELAS, se revisa el resultado en MI RESUMEN — "hacer" antes que
// "revisar". Dashboard (solo admin) y Perfil se quedan al final, que es
// donde ya estaban y donde tiene sentido lo que no es tarea del día a día.
//
// Solo esto: el orden del arreglo y el ícono de cada fila. La pastilla
// (TabPill.jsx) y el resto del maquetado no se tocan — miden estos mismos
// botones, sea cual sea su ORDEN, así que no hay nada que ajustar ahí.
const TABS = [
    { tab: 'map',       href: '/map',       label: 'Mapa',         on: map,         off: mapOutline },
    { tab: 'Parcelas',  href: '/Parcelas',  label: 'Mis Parcelas', on: leaf,        off: leafOutline },
    { tab: 'miresumen', href: '/miresumen', label: 'Mi Resumen',   on: speedometer, off: speedometerOutline },
    // `soloAdmin`: se oculta a quien no tiene permiso (invitado o rol sin
    // acceso). Una pestaña que siempre lleva a un cartel de "no puedes" es
    // peor que no tenerla.
    { tab: 'admin',     href: '/admin',     label: 'Dashboard',    on: statsChart,  off: statsChartOutline, soloAdmin: true },
    { tab: 'perfil',    href: '/perfil',    label: 'Mi perfil',    on: person,      off: personOutline },
];

const esActivo = (pathname, href) => pathname.toLowerCase() === href.toLowerCase();

// Rail lateral estilo WhatsApp Desktop. Solo se muestra en escritorio (CSS);
// es un contenedor propio (no el ion-tab-bar) para tener control total del
// layout. Navega con el router vía routerLink. El último item (perfil) se
// ancla abajo con la clase `rail-item--bottom`.
const RailItem = ({ href, label, on, off, activo }) => (
    <IonButton
        className={`rail-item${activo ? ' rail-item--active' : ''}`}
        routerLink={href}
        routerDirection="root"
        fill="clear"
        title={label}
        aria-label={label}
    >
        <IonIcon slot="icon-only" icon={activo ? on : off} />
    </IonButton>
);

const DesktopRail = ({ pathname, tabs, onAvisos, pendientes }) => {
    // Perfil va abajo (junto a Preferencias); el resto arriba. `tabs` es
    // SIEMPRE `tabsVisibles` (calculado en MainTabs, ya filtrado por
    // `soloAdmin`) — nunca la lista `TABS` cruda: antes este rail la leía
    // directo de `TABS` e ignoraba el permiso por completo, así que el
    // ícono de Administración aparecía en el rail de escritorio para
    // CUALQUIER rol (incluido agricultor), aunque la pestaña móvil de abajo
    // sí lo ocultaba bien.
    const navTabs = tabs.filter((t) => t.tab !== 'perfil');
    const perfil = tabs.find((t) => t.tab === 'perfil');

    // `lq-stagger`: los íconos entran uno tras otro, escala+opacidad, SIN el
    // desenfoque de la entrada normal —se pidió expreso "sin entrar en lo
    // que respecta a blur"—, así que `--fx-blur: 0` lo apaga aquí mismo
    // (ver theme/desktop-nav.css). Solo corre una vez, al montar el raíl
    // —esta lista no se vuelve a montar entre pantallas—, y solo en
    // Material: en iOS estas clases se desactivan enteras desde
    // ios-overlays.css (§11 del sistema de diseño, "Solo Material").
    return (
        <div className="desktop-rail lq-stagger">
            {navTabs.map((t) => (
                <RailItem key={t.tab} {...t} activo={esActivo(pathname, t.href)} />
            ))}

            {/* Grupo inferior: Avisos + Preferencias (abre el menú) + Perfil. */}
            <div className="desktop-rail__bottom">
                {/* La campana JUNTO al engranaje, que es donde se pidió. En
                    escritorio no hay barra superior con botones —el raíl hace
                    ese papel—, así que el acceso a los avisos tiene que estar
                    aquí o no existe en esta plataforma. */}
                <IonButton
                    className="rail-item"
                    fill="clear"
                    title="Avisos"
                    aria-label={`Avisos${pendientes ? `, ${pendientes} sin leer` : ''}`}
                    onClick={onAvisos}
                >
                    <span style={{ position: 'relative', display: 'inline-flex' }}>
                        <IonIcon slot="icon-only" icon={notificationsOutline} />
                        {pendientes > 0 && (
                            <IonBadge
                                color="danger"
                                style={{
                                    position: 'absolute', top: -2, right: -6,
                                    fontSize: '0.6rem', minWidth: 15, height: 15,
                                    borderRadius: '50%', padding: 0,
                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                }}
                            >
                                {pendientes}
                            </IonBadge>
                        )}
                    </span>
                </IonButton>
                <IonButton
                    className="rail-item"
                    fill="clear"
                    title="Preferencias"
                    aria-label="Preferencias"
                    onClick={() => menuController.open('preferencias')}
                >
                    <IonIcon slot="icon-only" icon={settingsOutline} />
                </IonButton>
                <RailItem {...perfil} activo={esActivo(pathname, perfil.href)} />
            </div>
        </div>
    );
};

const MainTabs = () => {
    const { pathname } = useLocation();
    const { reducirMovimiento } = useAccessibility();
    const { puedeAdministrar, rol } = useAuth();
    // A dónde manda "/" — antes SIEMPRE '/map', sin mirar el rol, así que
    // un técnico entraba al mapa en vez de a su panel de administración.
    // rutaInicioPorRol (pages/data/perfil.data.js) es el único lugar que
    // decide esto; agregar/cambiar un rol no toca este archivo.
    // Los roles con panel FUERA de esta app (admin → Flask, en /interno)
    // ni siquiera llegan hasta aquí: App.jsx los saca antes de montar el
    // router, para que no lleguen a ver la app un instante. Así que este
    // valor siempre es una ruta interna.
    const rutaInicio = rutaInicioPorRol(rol);

    // Las pestañas visibles dependen del permiso. Todo lo de abajo (índice
    // activo, pastilla, navegación al soltar) trabaja sobre ESTA lista, no
    // sobre TABS, o los índices se descuadrarían al ocultar una.
    const tabsVisibles = TABS.filter((t) => !t.soloAdmin || puedeAdministrar);

    // Los avisos se abren desde el raíl de escritorio. El estado vive aquí, en
    // el armazón, y no dentro de `DesktopRail`: el modal tiene que quedar fuera
    // del raíl para que su fondo cubra la pantalla entera y no solo la columna
    // de 72 px.
    const [avisosAbierto, setAvisosAbierto] = useState(false);

    // ── "Ver en avisos", desde cualquier aviso de la app ─────────────────
    //
    // Pedido: que el aviso de documento generado lleve un botón que "manda
    // al panel, primero cerrando modales, y lo manda a la sección".
    //
    // Los modales se cierran por el DOM y no por estado: los abre quien sea
    // (el detalle de una parcela, el de un mecate, una hoja de opciones) y
    // el armazón no tiene forma de saber cuáles hay ni referencias a ellos.
    // `dismiss()` sobre un modal que no está presentado no hace nada, así
    // que barrerlos todos es seguro — incluido el de avisos, que en ese
    // momento está cerrado.
    useEffect(() => alPedirAvisos(() => {
        document.querySelectorAll('ion-modal').forEach((m) => m.dismiss?.());
        setAvisosAbierto(true);
    }), []);

    // Y "Ver en Candidatos" (o donde sea) desde un aviso: misma barrida de
    // modales, y luego la ruta. Es lo que usan los avisos de las
    // búsquedas del bot (utils/busquedasEnCurso.js) para llevar a la
    // sección y no al panel.
    const router = useIonRouter();
    useEffect(() => alPedirRuta((ruta) => {
        document.querySelectorAll('ion-modal').forEach((m) => m.dismiss?.());
        router.push(ruta, 'forward');
        // `router` de useIonRouter se recrea por render; lo que importa es
        // registrarse una vez y usar el último `push`, que es estable.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }), []);

    // ── El documento terminó: se dice, se esté donde se esté ─────────────
    //
    // El aviso vivía dentro de MiResumenPage y solo con su pestaña de
    // documentos a la vista: un PDF tarda unos segundos y suele terminar con
    // el usuario mirando otra cosa —el mapa, una parcela—, y entonces nadie
    // decía nada. Aquí, en el armazón, llega siempre.
    //
    // El botón lleva al panel de avisos, que es donde están el documento y
    // su descarga. Se registra arriba, así que `accionVerAvisos()` ya no
    // devuelve `null` cuando este efecto corre.
    useEffect(() => {
        iniciarHub();
        return suscribir('REPORTE_LISTO', (ev) => {
            // Un documento que terminó MAL ya tiene su propio aviso en la
            // tarjeta ("no se pudo generar, se puede volver a pedir"):
            // anunciarlo aquí en verde sería mentir.
            if (ev?.estado === 'error') return;
            avisoOk('Tu documento está listo.', accionVerAvisos());
        });
    }, []);
    // ── La campana del raíl cuenta LO MISMO que la de la barra móvil ─────
    //
    // Aquí solo se contaban los "primeros pasos", así que en escritorio
    // —donde no hay barra superior y este raíl es el único acceso a los
    // avisos— pedir un documento no encendía nada: ni al encolarse ni al
    // quedar listo. Reportado tal cual: "no sale nada en el badge".
    // Las tres fuentes son las de AppHeader.jsx, y por el mismo motivo van
    // sumadas: quien mira la campana ve "cosas nuevas", no cosas nuevas de
    // tres clases.
    const { pasos: pasosPendientes } = usePrimerosPasos();
    const { sinLeer: reportesSinLeer } = useAvisosReportes();
    const { sinVer: proyectosSinVer } = useAvisosProyectos();
    // Y las descargas sin conexión que el servidor ya actualizó.
    const { pendientes: descargasViejas } = useAvisosDescargas();
    const pendientes = pasosPendientes.length + reportesSinLeer + proyectosSinVer + descargasViejas;

    // Índice de la pestaña activa para la pastilla deslizante. -1 (ruta
    // desconocida) se trata como 0 para no dejarla sin sitio donde posarse.
    const indiceActivo = Math.max(0, tabsVisibles.findIndex((t) => esActivo(pathname, t.href)));

    return (
        // Shell flex: en escritorio, rail (72px) + contenido como columnas
        // hermanas en flujo normal (sin overlaps → clickable). En móvil, el
        // shell usa display:contents (CSS) y todo queda como antes.
        <div className="tabs-shell">
            <NotificacionesModal
                isOpen={avisosAbierto}
                onDidDismiss={() => setAvisosAbierto(false)}
            />
            <DesktopRail
                pathname={pathname}
                tabs={tabsVisibles}
                onAvisos={() => setAvisosAbierto(true)}
                pendientes={pendientes}
            />

            <div className="tabs-shell__main">
                <IonTabs>
                    <IonRouterOutlet animated={!reducirMovimiento}>
                        <Redirect exact path="/" to={rutaInicio} />
                        <Route path="/map"       render={() => <MapPage />}          exact />
                        <Route path="/miresumen" render={() => <MiResumenPage />}    exact />
                        <Route path="/Parcelas"  render={() => <PacelasPage />}      exact />
                        {/* No basta con ocultar el botón de la pestaña: sin esto,
                            un enlace directo a /admin montaba el componente entero
                            para cualquier rol (la pantalla ya se defendía con su
                            propio RequiereCuenta, pero el componente sí llegaba a
                            correr). Aquí ni siquiera se monta para quien no puede
                            administrar — redirige antes. */}
                        {/* Todas las notificaciones, paginadas. El panel de la campana
                            enseña solo las recientes y trae aquí. Sin pestaña propia:
                            no es un sitio al que se va, es a donde lleva el aviso. */}
                        <Route path="/notificaciones" render={() => <NotificacionesPage />} exact />
                        <Route path="/admin"     render={() => (puedeAdministrar ? <AdminResumenPage /> : <Redirect to="/map" />)} exact />
                        <Route path="/perfil"    render={() => <ProfilePage />}      exact />
                        {/* DENTRO de este mismo IonRouterOutlet a propósito,
                            aunque no tenga botón propio en la barra de abajo
                            (ver components/AjustesMapaModal.jsx): la pastilla
                            deslizante (TabPill.jsx) mide en vivo la caja de
                            la barra real y asume que ese árbol NUNCA se
                            desmonta. Puesta como ruta HERMANA de MainTabs
                            (fuera de IonTabs, en App.jsx) se rompía — sin
                            animación al volver y la pastilla se quedaba
                            "pegada" (reportado con captura). Aquí adentro
                            usa la misma transición de página que ya
                            funciona entre /map y /perfil. */}

                        {/* Cajón de sastre: cualquier URL que no case con
                            nada de arriba va al aterrizaje del rol.
                            SIN ESTO, con sesión iniciada y la URL en una
                            ruta que este router no conoce, no se montaba
                            NINGUNA página y quedaba el contenedor vacío —
                            una pantalla en blanco, sin error en consola,
                            imposible de diagnosticar mirando.
                            
                            Y no era hipotético: `/login` es exactamente ese
                            caso. Se llega ahí desde el "Cerrar sesión" del
                            panel de Flask y desde su redirección cuando la
                            sesión no alcanza; al entrar de nuevo como
                            técnico, la URL seguía en /login y la app se
                            quedaba en blanco (reportado). Va AL FINAL: el
                            outlet toma la primera ruta que case, así que
                            aquí no le quita el sitio a ninguna. */}
                        <Route render={() => <Redirect to={rutaInicio} />} />
                    </IonRouterOutlet>

                    {/* Tab bar inferior (móvil). Se oculta en escritorio vía CSS. */}
                    {/* Mismo criterio que el raíl de escritorio: entrada
                        escalonada de los botones, sin blur (ver
                        theme/ios-tabbar.css / material.css para el
                        `--fx-blur: 0` local). Solo Material — en iOS
                        ios-overlays.css apaga estas clases. */}
                    <IonTabBar slot="bottom" className="mobile-tab-bar lq-stagger">
                        {tabsVisibles.map(({ tab, href, label, on, off }) => {
                            const activo = esActivo(pathname, href);
                            return (
                                <IonTabButton
                                    key={tab}
                                    tab={tab}
                                    href={href}
                                    layout="icon-top"
                                >
                                    <IonIcon icon={activo ? on : off} />
                                    <IonLabel className="ion-hide-sm-down">{label}</IonLabel>
                                </IonTabButton>
                            );
                        })}
                    </IonTabBar>
                </IonTabs>

                {/* Pastilla deslizante con físicas sobre la barra.
                    SOLO en la piel iOS: la cápsula de vidrio es identidad de
                    iOS y en Material desentona — allí la pestaña activa se
                    marca como marca Ionic por defecto. Se comprueba el MODO,
                    no el aparato (en un navegador de escritorio con MODO_UI
                    'ios' también aplica; ver esModoIOS).

                    Se decide con un `&&` y no ocultándola por CSS a propósito:
                    así en Material NO se monta el portal, ni el bucle de
                    físicas por rAF, ni el gesto, ni el observador de layout.
                    Ocultarla con `display: none` dejaría todo ese trabajo
                    corriendo para nada.

                    Va FUERA de IonTabBar a la fuerza: su render filtra
                    cualquier hijo que no sea un IonTabButton (ver TabPill.jsx). */}
                {esModoIOS() && <TabPill
                    activeIndex={indiceActivo}
                    // Los dos argumentos importan y por motivos DISTINTOS:
                    //
                    // · DIRECCIÓN ('forward'/'back'): imprescindible para que
                    //   haya animación. El StackManager de Ionic fuerza
                    //   `duration: 0` cuando la dirección es 'root' o 'none', así
                    //   que con 'root' el animationBuilder se llamaba pero no se
                    //   veía nada (medido: cero translateX en las páginas).
                    //
                    // · ACCIÓN 'replace' y NO 'push': es lo que evita apilar. Con
                    //   la acción por defecto ('push') se creaban entradas de
                    //   historial dentro del outlet de pestañas, que Ionic no
                    //   gestiona como pila — 4 `.ion-page` visibles a la vez y
                    //   cabeceras huérfanas con la barra de carga encendida para
                    //   siempre. Cambiar de pestaña es conmutar, no apilar.
                    onSelect={(i) => {
                        // ── Navegar y animar, por separado ──────────────────
                        //
                        // NAVEGAR: se pulsa el botón de la pestaña, igual que
                        // si lo tocaras. Es el único camino fiable — medido:
                        // 30 de 30 aciertos a toda velocidad, mientras que
                        // `router.push` desde aquí desincronizaba la pastilla
                        // de forma reproducible al encadenar arrastres.
                        //
                        // ANIMAR: `router.push` admitía un constructor de
                        // animación y el clic no, así que la transición
                        // direccional se lanza a mano sobre las páginas.
                        // `IonTabs` no anima entre pestañas por su cuenta
                        // (comprobado: cero transformaciones medidas), o sea
                        // que no se pisa con nada suyo.
                        const boton = document.getElementById(`tab-button-${tabsVisibles[i].tab}`);
                        if (boton) boton.click();

                        // NOTA: aquí se intentó lanzar a mano la transición
                        // direccional (deslizarEntrePestanas) sobre las páginas
                        // entrante y saliente, ya que el clic no admite pasar un
                        // constructor de animación. No funcionó: la página nueva
                        // no se localiza de forma fiable desde fuera del outlet
                        // (medido: cero transiciones disparadas, sondeando hasta
                        // 20 cuadros).
                        //
                        // La animación SOLO se consigue pasándola a
                        // `router.push`, pero ese camino desincroniza la
                        // pastilla al encadenar arrastres (medido: falla 3 de 3
                        // veces). Se ha preferido que la pastilla no se rompa.
                    }}
                />}
            </div>
        </div>
    );
};

export default MainTabs;
