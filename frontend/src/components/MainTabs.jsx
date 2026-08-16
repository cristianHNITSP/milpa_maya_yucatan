import { IonTabs, IonTabBar, IonTabButton, IonIcon, IonLabel, IonRouterOutlet, IonButton, useIonRouter } from '@ionic/react';
import { Route, Redirect, useLocation } from 'react-router';
import { menuController } from '@ionic/core/components';
import { useAccessibility } from '../context/AccessibilityContext';
import { useAuth } from '../context/AuthContext';
import TabPill from './TabPill';
import { deslizarEntrePestanas, cruzarEntrePestanas } from '../utils/transicionTabs';

import {
    map, mapOutline,
    statsChart, statsChartOutline,
    leaf, leafOutline,
    grid, gridOutline,
    person, personOutline,
    settingsOutline,
} from 'ionicons/icons';

import MapPage          from '../pages/MapPage';
import MiResumenPage    from '../pages/MiResumenPage';
import PacelasPage      from '../pages/MiParcelasPage';
import AdminResumenPage from '../pages/AdminResumenPage';
import ProfilePage      from '../pages/ProfilePage';

// Cada tab con su icono relleno (activo) y outline (inactivo).
const TABS = [
    { tab: 'map',       href: '/map',       label: 'Mapa',         on: map,        off: mapOutline },
    { tab: 'miresumen', href: '/miresumen', label: 'Mi Resumen',   on: statsChart, off: statsChartOutline },
    { tab: 'Parcelas',  href: '/Parcelas',  label: 'Mis Parcelas', on: leaf,       off: leafOutline },
    // `soloAdmin`: se oculta a quien no tiene permiso (invitado o rol sin
    // acceso). Una pestaña que siempre lleva a un cartel de "no puedes" es
    // peor que no tenerla.
    { tab: 'admin',     href: '/admin',     label: 'Dashboard',    on: grid,       off: gridOutline, soloAdmin: true },
    { tab: 'perfil',    href: '/perfil',    label: 'Mi perfil',    on: person,     off: personOutline },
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

const DesktopRail = ({ pathname }) => {
    // Perfil va abajo (junto a Preferencias); el resto arriba.
    const navTabs = TABS.filter((t) => t.tab !== 'perfil');
    const perfil = TABS.find((t) => t.tab === 'perfil');

    return (
        <div className="desktop-rail">
            {navTabs.map((t) => (
                <RailItem key={t.tab} {...t} activo={esActivo(pathname, t.href)} />
            ))}

            {/* Grupo inferior: Preferencias (abre el menú) + Perfil. */}
            <div className="desktop-rail__bottom">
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
    const router = useIonRouter();
    const { reducirMovimiento } = useAccessibility();
    const { puedeAdministrar } = useAuth();

    // Las pestañas visibles dependen del permiso. Todo lo de abajo (índice
    // activo, pastilla, navegación al soltar) trabaja sobre ESTA lista, no
    // sobre TABS, o los índices se descuadrarían al ocultar una.
    const tabsVisibles = TABS.filter((t) => !t.soloAdmin || puedeAdministrar);

    // Índice de la pestaña activa para la pastilla deslizante. -1 (ruta
    // desconocida) se trata como 0 para no dejarla sin sitio donde posarse.
    const indiceActivo = Math.max(0, tabsVisibles.findIndex((t) => esActivo(pathname, t.href)));

    return (
        // Shell flex: en escritorio, rail (72px) + contenido como columnas
        // hermanas en flujo normal (sin overlaps → clickable). En móvil, el
        // shell usa display:contents (CSS) y todo queda como antes.
        <div className="tabs-shell">
            <DesktopRail pathname={pathname} />

            <div className="tabs-shell__main">
                <IonTabs>
                    <IonRouterOutlet animated={!reducirMovimiento}>
                        <Redirect exact path="/" to="/map" />
                        <Route path="/map"       render={() => <MapPage />}          exact />
                        <Route path="/miresumen" render={() => <MiResumenPage />}    exact />
                        <Route path="/Parcelas"  render={() => <PacelasPage />}      exact />
                        <Route path="/admin"     render={() => <AdminResumenPage />} exact />
                        <Route path="/perfil"    render={() => <ProfilePage />}      exact />
                    </IonRouterOutlet>

                    {/* Tab bar inferior (móvil). Se oculta en escritorio vía CSS. */}
                    <IonTabBar slot="bottom" className="mobile-tab-bar">
                        {tabsVisibles.map(({ tab, href, label, on, off }) => {
                            const activo = esActivo(pathname, href);
                            return (
                                <IonTabButton key={tab} tab={tab} href={href} layout="icon-top">
                                    <IonIcon icon={activo ? on : off} />
                                    <IonLabel className="ion-hide-sm-down">{label}</IonLabel>
                                </IonTabButton>
                            );
                        })}
                    </IonTabBar>
                </IonTabs>

                {/* Pastilla deslizante con físicas sobre la barra. Va FUERA de
                    IonTabBar a la fuerza: su render filtra cualquier hijo que
                    no sea un IonTabButton (ver TabPill.jsx). */}
                <TabPill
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
                    onSelect={(i, direccion) => router.push(
                        tabsVisibles[i].href,
                        direccion,
                        'replace',
                        undefined,
                        reducirMovimiento ? cruzarEntrePestanas : deslizarEntrePestanas,
                    )}
                />
            </div>
        </div>
    );
};

export default MainTabs;
