import { useEffect, useState } from 'react';
import { IonTabs, IonTabBar, IonTabButton, IonIcon, IonLabel, IonRouterOutlet, useIonRouter } from '@ionic/react';
import { Route, Redirect, useLocation } from 'react-router';
import { menuController } from '@ionic/core/components';
import { useAccessibility } from '../context/AccessibilityContext';
import { useAuth } from '../context/AuthContext';
import Dock from './bits/Dock';
import ClickSpark from './bits/ClickSpark';
import { esArmazonAncho, esArmazonBajo, onCambioArmazon } from '../utils/armazon';
import NotificacionesModal from './NotificacionesModal';
import { usePrimerosPasos } from '../hooks/usePrimerosPasos';
import { useAvisosReportes } from '../hooks/useAvisosReportes';
import { useAvisosProyectos } from '../hooks/useAvisosProyectos';
import { useAvisosDescargas } from '../hooks/useAvisosDescargas';
import { rutaInicioPorRol } from '../pages/data/perfil.data';
import { alPedirAvisos, alPedirRuta, avisoOk, accionVerAvisos } from '../utils/avisos';
import { iniciarHub, suscribir } from '../utils/hubSocket';
import { arrancarNuevaParcela } from '../utils/nuevaParcela';

import { settingsOutline, notificationsOutline, add } from 'ionicons/icons';
import { esActivo, pestanasVisibles, perfilEnCabeceraMovil } from '../utils/pestanas';

import MapPage          from '../pages/MapPage';
import MiResumenPage    from '../pages/MiResumenPage';
import PacelasPage      from '../pages/MiParcelasPage';
import AdminResumenPage from '../pages/AdminResumenPage';
import NotificacionesPage from '../pages/NotificacionesPage';
import ProfilePage      from '../pages/ProfilePage';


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
    const tabsVisibles = pestanasVisibles(puedeAdministrar);

    // Los avisos se abren desde el Dock en escritorio. El estado vive aquí, en
    // el armazón, y no dentro del Dock: el modal tiene que quedar fuera de él
    // para que su fondo cubra la pantalla entera.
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

    // ¿Armazón de escritorio? Solo decide si el Dock suma Avisos y
    // Preferencias (en el teléfono están en la cabecera). Mismo origen que
    // el CSS (`html.armazon-ancho`), para que no se contradigan.
    const [ancho, setAncho] = useState(esArmazonAncho);
    useEffect(() => onCambioArmazon(setAncho), []);
    // ¿Poco alto (teléfono tumbado)? Ahí el raíl vertical tiene que caber
    // en ~375 px: sin el «+», que en el teléfono ya lo da "Marcar parcela".
    const [bajo, setBajo] = useState(esArmazonBajo);
    useEffect(() => {
        const medir = () => setBajo(esArmazonBajo());
        window.addEventListener('resize', medir);
        return () => window.removeEventListener('resize', medir);
    }, []);

    // Cambiar de pestaña = pulsar su botón (invisible) de la barra de Ionic:
    // ver el comentario del hueco del Dock, abajo.
    const irAPestana = (tab) => document.getElementById(`tab-button-${tab}`)?.click();

    // El «+»: trazar una parcela nueva desde cualquier pantalla (va al mapa
    // en modo de trazado). Lo pidió el usuario; sustituye al botón flotante
    // de Mis Parcelas.
    const itemNueva = {
        clave: 'nueva', etiqueta: 'Nueva parcela', icono: add, destacado: true,
        onClick: () => arrancarNuevaParcela(router),
    };
    const itemDe = ({ tab, href, label, on, off }) => ({
        clave: tab, etiqueta: label, icono: off, iconoActivo: on,
        activo: esActivo(pathname, href),
        onClick: () => irAPestana(tab),
    });
    const perfil = tabsVisibles.find((t) => t.tab === 'perfil');
    const sinPerfil = tabsVisibles.filter((t) => t.tab !== 'perfil');

    let itemsDock;
    if (ancho) {
        // Barra lateral: los sitios arriba (el «+» tras Mis Parcelas, que es
        // lo que crea) y al pie lo de la cuenta: Avisos, Preferencias y Mi
        // perfil (pedido: "el usuario va junto a notificaciones y
        // preferencias").
        const arriba = sinPerfil.map(itemDe);
        const iParcelas = arriba.findIndex((i) => i.clave === 'Parcelas') + 1;
        itemsDock = [
            ...arriba.slice(0, iParcelas), ...(bajo ? [] : [itemNueva]), ...arriba.slice(iParcelas),
            {
                clave: 'avisos', etiqueta: 'Avisos', icono: notificationsOutline,
                insignia: pendientes, alFinal: true,
                onClick: () => setAvisosAbierto(true),
            },
            {
                clave: 'preferencias', etiqueta: 'Preferencias', icono: settingsOutline,
                // `toggle` y no `open`: el raíl sigue a la vista y tocable con
                // el panel abierto (lo empuja, no lo tapa), así que el segundo
                // toque llega aquí y con `open` no hacía nada (reportado:
                // "se abre pero al presionarlo otra vez no lo cierra").
                onClick: () => menuController.toggle('preferencias'),
            },
            // Tumbado no cabe todo en el alto que deja el navegador (siete
            // botones de 32 px no entran en ~285 px; reportado con captura:
            // se cortaba abajo). Mi perfil se queda fuera: se llega igual
            // desde Preferencias, cuya tarjeta de cuenta lo abre.
            ...(perfil && !bajo ? [itemDe(perfil)] : []),
        ];
    } else {
        // Teléfono en vertical: los destinos Y el «+» tras Mis Parcelas. El
        // «+» solo se quita con el teléfono TUMBADO (arriba, `bajo`: el
        // raíl no tiene alto para él) — pedido dos veces: "en horizontal
        // quitarlo" y después "en vertical la cruz desaparece, te dije que
        // solo en horizontal". Mi perfil va a la cabecera cuando el número
        // es impar (utils/pestanas.js, `perfilEnCabeceraMovil`).
        const base = (perfilEnCabeceraMovil(puedeAdministrar) ? sinPerfil : tabsVisibles).map(itemDe);
        const iParcelas = base.findIndex((i) => i.clave === 'Parcelas') + 1;
        itemsDock = [...base.slice(0, iParcelas), itemNueva, ...base.slice(iParcelas)];
    }

    return (
        // Shell: en escritorio llena el ion-page; en móvil usa
        // display:contents (CSS) y todo queda como antes. La navegación es el
        // Dock, flotante, fuera del flujo.
        <div className="tabs-shell">
            <NotificacionesModal
                isOpen={avisosAbierto}
                onDidDismiss={() => setAvisosAbierto(false)}
            />

            {/* La navegación principal, igual en iOS y Android: el Dock
                (bits/Dock.jsx, de React Bits). En escritorio es la barra
                lateral (primera columna del armazón, vertical); en el
                teléfono flota abajo sobre el contenido. `key`: al cambiar
                de armazón se monta de nuevo en su otra forma. */}
            <Dock key={ancho ? 'v' : 'h'} items={itemsDock} vertical={ancho} sinLupa={ancho && bajo} />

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
                        {/* Las rutas sin pestaña propia (notificaciones) van
                            DENTRO de este mismo IonRouterOutlet: puestas como
                            ruta hermana de MainTabs (fuera de IonTabs, en
                            App.jsx) perdían la transición de página al volver.
                            Aquí adentro usan la misma que /map y /perfil. */}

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

                    {/* ── La barra de Ionic, sin sitio en pantalla ───────
                        No se ve ni ocupa alto (desktop-nav.css): la
                        pantalla es entera y el Dock flota encima. Se queda
                        montada porque sus botones son los que cambian de
                        pestaña: el Dock los PULSA, que es el único camino
                        fiable con IonTabs (medido: 30 de 30, contra
                        `router.push`, que desincronizaba las pestañas).
                        Invisible, además, sale del orden de tabulación y
                        del lector de pantalla: la navegación se anuncia una
                        sola vez, en el Dock. */}
                    <IonTabBar slot="bottom" className="mobile-tab-bar">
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

                <ClickSpark />
            </div>
        </div>
    );
};

export default MainTabs;
