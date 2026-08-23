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
 * @param {Function} [onSearch]  qué hacer al tocar la lupa de la barra. El
 *                           botón vivía aquí SIN acción conectada — tocarlo no
 *                           hacía nada (reportado: "presiono la lupa y no pasa
 *                           nada"). Solo la página del mapa tiene hoy algo que
 *                           buscar (pages/MapPage.jsx, ver utils/buscarLugar.js);
 *                           el resto de páginas simplemente no pasa esta prop y
 *                           el botón no se muestra, en vez de quedar muerto.
 */
const AppHeader = ({ title, loading = false, onSearch }) => {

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
            {/* Antes se montaba SIEMPRE, con o sin `onSearch` — un botón que no
                hace nada es peor que no tener botón: invita a tocarlo. */}
            {onSearch && (
                <IonButtons slot="start">
                    <IonButton onClick={onSearch}>
                        <IonIcon slot="icon-only" icon={search} />
                    </IonButton>
                </IonButtons>
            )}

            <IonTitle>{title}</IonTitle>

            <IonButtons slot="end">
                <IonButton onClick={openOptions}>
                    <IonIcon slot="icon-only" ios={ellipsisHorizontal} md={ellipsisVertical} />
                </IonButton>
            </IonButtons>

            {/* Dentro del IonToolbar, Ionic la ancla en absoluto a su borde
                inferior — por eso no desplaza nada al aparecer.

                Antes se mantenía SIEMPRE montada, cruzando solo la opacidad
                por estilo en línea, para evitar un salto de un frame al
                aparecer. Se cambió a montar/desmontar por `loading`:
                verificado en vivo que, con la página oculta por el router de
                pestañas (ir a otra pantalla y volver — ver
                components/AjustesMapaModal.jsx), Ionic reinicia el elemento nativo
                por su cuenta y le borra el estilo en línea; como `loading`
                no había cambiado, React nunca lo volvía a escribir, así que
                la barra se quedaba con la opacidad que le dejara Ionic al
                reactivarse la página — a veces visible, a veces "pegada"
                mostrando carga infinita sin que nada estuviera cargando de
                verdad (reportado con captura). Sin el nodo montado no hay
                estilo que perder: se pierde el fundido de entrada, pero no
                hay forma de que quede atascada. */}
            {loading && (
                <IonProgressBar type="indeterminate" color="primary" />
            )}
        </IonToolbar>
    </IonHeader>
    );
};

export default AppHeader;
