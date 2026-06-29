import { usePlatform } from '../context/PlatformContext';
import {
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    useIonActionSheet,
} from '@ionic/react';
import { menuController } from '@ionic/core/components';
import {
    personCircle,
    search,
    ellipsisHorizontal,
    ellipsisVertical,
    cog,
    settings,
    exit,
} from 'ionicons/icons';
import { useLogoutConfirm } from '../utils/useLogoutConfirm';

const AppHeader = ({ title }) => {

    const { isIOS } = usePlatform();

    const [present] = useIonActionSheet();
    const confirmLogout = useLogoutConfirm();

    const openOptions = () => present({
        header: 'Opciones',
        buttons: [
            {
                text: 'Preferencias',
                icon: isIOS ? cog : settings,
                handler: () => menuController.open('preferencias')
            },
            {
                text: 'Cerrar sesión',
                icon: exit,
                role: 'destructive',
                handler: () => confirmLogout(),
            },
            {
                text: 'Cancelar',
                role: 'cancel'
            }
        ],
    });

    return (
    <IonHeader>
        <IonToolbar>
            <IonButtons slot="start">
                <IonButton>
                    <IonIcon slot="icon-only" icon={search} />
                </IonButton>
            </IonButtons>

            <IonTitle>{title}</IonTitle>

            <IonButtons slot="end">
                <IonButton onClick={openOptions}>
                    <IonIcon slot="icon-only" ios={ellipsisHorizontal} md={ellipsisVertical} />
                </IonButton>
            </IonButtons>
        </IonToolbar>
    </IonHeader>
    );
};

export default AppHeader;
