import {
    IonMenu,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonList,
    IonItem,
    IonIcon,
    IonLabel,
    IonToggle,
} from '@ionic/react';
import { moon, language, notifications, informationCircle, exit } from 'ionicons/icons';
import { useTheme } from '../context/ThemeContext';
import { useLogoutConfirm } from '../utils/useLogoutConfirm';

const PreferenciasMenu = ({ type = 'push' }) => {
    const { dark, toggleDark } = useTheme();
    const confirmLogout = useLogoutConfirm();

    return (
    <IonMenu menuId="preferencias" contentId="main-content" type={type} side="start">
        <IonHeader>
            <IonToolbar>
                <IonTitle>Preferencias</IonTitle>
            </IonToolbar>
        </IonHeader>
        <IonContent>
            <IonList>
                <IonItem>
                    <IonIcon slot="start" icon={moon} />
                    <IonToggle
                        color={dark ? 'dark' : 'light'}
                        checked={dark}
                        onIonChange={toggleDark}
                    >
                        Tema oscuro
                    </IonToggle>
                </IonItem>


                <IonItem button>
                    <IonIcon slot="start" icon={language} />
                    <IonLabel>Idioma</IonLabel>
                </IonItem>
                <IonItem button>
                    <IonIcon slot="start" icon={notifications} />
                    <IonLabel>Notificaciones</IonLabel>
                </IonItem>
                <IonItem button>
                    <IonIcon slot="start" icon={informationCircle} />
                    <IonLabel>Acerca de</IonLabel>
                </IonItem>
            </IonList>

            <IonList>
                <IonItem button lines="none" onClick={() => confirmLogout()}>
                    <IonIcon slot="start" icon={exit} color="danger" />
                    <IonLabel color="danger">Cerrar sesión</IonLabel>
                </IonItem>
            </IonList>
        </IonContent>
    </IonMenu>
    );
};

export default PreferenciasMenu;
