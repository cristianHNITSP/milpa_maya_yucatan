import {
  IonSplitPane, IonMenu, IonContent, IonPage,
  IonTabs, IonTabBar, IonTabButton, IonLabel,
  IonRouterOutlet,
} from '@ionic/react';
import { Route, Redirect } from 'react-router-dom';
import { MapPin, Grid, Shield, User } from 'lucide-react';

import { SideContent }   from './SideContent';
import { MapPage }       from '../../pages/MapPage';
import { ParcelasPage }  from '../../pages/ParcelasPage';
import { AdminPage }     from '../../pages/AdminPage';
import { ProfilePage }   from '../../pages/ProfilePage';

const TABS = [
  { path: '/tabs/map',      label: 'Mapa',     icon: <MapPin size={22}/>  },
  { path: '/tabs/parcelas', label: 'Parcelas', icon: <Grid size={22}/>    },
  { path: '/tabs/admin',    label: 'Admin',    icon: <Shield size={22}/>  },
  { path: '/tabs/profile',  label: 'Perfil',   icon: <User size={22}/>    },
];

export function MainLayout() {
  return (
    <IonSplitPane contentId="main-content" when="md">
      <IonMenu contentId="main-content" menuId="app-menu">
        <IonContent>
          <SideContent />
        </IonContent>
      </IonMenu>

      {/* IonPage con id="main-content" debe ser hijo directo de IonSplitPane */}
      <IonPage id="main-content">
        <IonTabs>
          <IonRouterOutlet>
            <Route path="/tabs/map"      component={MapPage}      exact />
            <Route path="/tabs/parcelas" component={ParcelasPage} exact />
            <Route path="/tabs/admin"    component={AdminPage}    exact />
            <Route path="/tabs/profile"  component={ProfilePage}  exact />
            <Redirect exact from="/tabs" to="/tabs/map" />
          </IonRouterOutlet>

          <IonTabBar slot="bottom">
            {TABS.map(t => (
              <IonTabButton key={t.path} tab={t.path} href={t.path}>
                {t.icon}
                <IonLabel>{t.label}</IonLabel>
              </IonTabButton>
            ))}
          </IonTabBar>
        </IonTabs>
      </IonPage>
    </IonSplitPane>
  );
}
