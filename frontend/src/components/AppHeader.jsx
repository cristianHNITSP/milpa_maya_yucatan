import { usePlatform } from '../context/PlatformContext';
import {
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonProgressBar,
    useIonActionSheet,
} from '@ionic/react';
import { menuController } from '@ionic/core/components';
import {
    search,
    ellipsisHorizontal,
    ellipsisVertical,
    cog,
    settings,
    exit,
} from 'ionicons/icons';
import { useLogoutConfirm } from '../utils/useLogoutConfirm';

/**
 * Barra de navegación superior (móvil).
 *
 * @param {string}  title
 * @param {boolean} loading  muestra la barra de progreso indeterminada pegada
 *                           al borde inferior de la barra de navegación, que es
 *                           donde la ponen tanto iOS como Material. Es el sitio
 *                           nativo: colgada de un toolbar de contenido (el de
 *                           los segmentos) se leía como si estuviera cargando
 *                           ese control, no la pantalla.
 */
const AppHeader = ({ title, loading = false }) => {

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
                text: 'Salir',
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
    <IonHeader className="app-header">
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

            {/* Dentro del IonToolbar, Ionic la ancla en absoluto a su borde
                inferior — por eso no desplaza nada al aparecer. Se mantiene
                SIEMPRE montada y solo se cruza la opacidad: montarla y
                desmontarla provoca un salto de un frame en el trazo. */}
            <IonProgressBar
                type="indeterminate"
                color="primary"
                aria-hidden={!loading}
                style={{ opacity: loading ? 1 : 0, transition: 'opacity 150ms ease' }}
            />
        </IonToolbar>
    </IonHeader>
    );
};

export default AppHeader;
