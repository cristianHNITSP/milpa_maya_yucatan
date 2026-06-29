import { IonTabs, IonTabBar, IonTabButton, IonIcon, IonLabel, IonRouterOutlet } from '@ionic/react';
import { Route, Redirect, useLocation } from 'react-router';

import {
    map, mapOutline,
    statsChart, statsChartOutline,
    leaf, leafOutline,
    grid, gridOutline,
    person, personOutline,
} from 'ionicons/icons';

import MapPage          from '../pages/MapPage';
import MiResumenPage    from '../pages/MiResumenPage';
import PacelasPage      from '../pages/MiParcelasPage';
import AdminResumenPage from '../pages/AdminResumenPage';
import ProfilePage      from '../pages/ProfilePage';

// Cada tab con su icono relleno (activo) y outline (inactivo): patrón nativo
// iOS/Android. Un único set de ionicons cohesivo y temático.
const TABS = [
    { tab: 'map',       href: '/map',       label: 'Mapa',         on: map,        off: mapOutline },
    { tab: 'miresumen', href: '/miresumen', label: 'Mi Resumen',   on: statsChart, off: statsChartOutline },
    { tab: 'Parcelas',  href: '/Parcelas',  label: 'Mis Parcelas', on: leaf,       off: leafOutline },
    { tab: 'admin',     href: '/admin',     label: 'Dashboard',    on: grid,       off: gridOutline },
    { tab: 'perfil',    href: '/perfil',    label: 'Mi perfil',    on: person,     off: personOutline },
];

const MainTabs = () => {
    const { pathname } = useLocation();

    return (
        <IonTabs>
            <IonRouterOutlet>
                <Redirect exact path="/" to="/map" />
                <Route path="/map"       render={() => <MapPage />}          exact />
                <Route path="/miresumen" render={() => <MiResumenPage />}    exact />
                <Route path="/Parcelas"  render={() => <PacelasPage />}      exact />
                <Route path="/admin"     render={() => <AdminResumenPage />} exact />
                <Route path="/perfil"    render={() => <ProfilePage />}      exact />
            </IonRouterOutlet>

            <IonTabBar slot="bottom">
                {TABS.map(({ tab, href, label, on, off }) => {
                    const active = pathname.toLowerCase() === href.toLowerCase();
                    return (
                        <IonTabButton key={tab} tab={tab} href={href} layout="icon-top">
                            <IonIcon icon={active ? on : off} />
                            <IonLabel className="ion-hide-sm-down">{label}</IonLabel>
                        </IonTabButton>
                    );
                })}
            </IonTabBar>
        </IonTabs>
    );
};

export default MainTabs;
