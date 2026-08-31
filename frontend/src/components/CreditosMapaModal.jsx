import {
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonList,
    IonListHeader,
    IonLabel,
    IonItem,
    IonNote,
    IonText,
} from '@ionic/react';
import { close, openOutline } from 'ionicons/icons';
import { CREDITOS } from './mapBaseLayers';
import { useBreakpoint } from '../hooks/useBreakpoint';

/**
 * Créditos de las tecnologías y datos del mapa.
 *
 * Sustituye al control de atribución de MapLibre (desactivado en MapView), que
 * era un `<details>` diminuto en la esquina: quedaba tapado por la barra de
 * pestañas flotante, no seguía el sistema de diseño y MapLibre lo presentaba
 * abierto al arrancar, sin que el usuario lo pidiera.
 *
 * OJO, no es decorativo: la atribución de OSM (ODbL), OpenTopoMap (CC-BY-SA)
 * y Esri es OBLIGATORIA por licencia. Puede vivir detrás de un botón
 * pero tiene que ser alcanzable siempre — no lo escondas tras una condición.
 *
 * Misma forma que AcercaDeModal (header + lista): en móvil es una hoja a
 * pantalla completa con la transición nativa de cada piel, en escritorio un
 * diálogo acotado.
 *
 * @param {boolean} isOpen
 * @param {() => void} onDidDismiss
 * @param {string} baseLayer  capa activa (BASE_LAYERS): oculta los créditos de
 *                            la capa que no se está viendo
 */
const CreditosMapaModal = ({ isOpen, onDidDismiss, baseLayer }) => {
    const { isMobile } = useBreakpoint();

    return (
        <IonModal
            isOpen={isOpen}
            onDidDismiss={onDidDismiss}
            // En escritorio no tiene sentido a pantalla completa: es una lista
            // corta. Mismo criterio de diálogo acotado que AvisoModal.
            //
            // `min(30rem, 92vw)` y no un `30rem` seco: una ventana angosta
            // (DevTools acoplado, pantalla partida, zoom alto) hace que 30rem
            // ya no quepa y el diálogo se desborda del viewport en vez de
            // encogerse (reportado con captura). Con `min()` el tamaño
            // "ideal" sigue siendo 30rem×38rem en una ventana normal, pero
            // nunca pide más que el 92%/88% del espacio real disponible.
            style={!isMobile ? { '--width': 'min(30rem, 92vw)', '--height': 'min(38rem, 88vh)' } : undefined}
        >
            <IonHeader>
                <IonToolbar>
                    <IonTitle>Créditos</IonTitle>
                    <IonButtons slot="end">
                        <IonButton onClick={onDidDismiss} aria-label="Cerrar">
                            <IonIcon slot="icon-only" icon={close} />
                        </IonButton>
                    </IonButtons>
                </IonToolbar>
            </IonHeader>

            <IonContent>
                <div className="ion-padding-horizontal ion-padding-top">
                    <IonText>
                        <p className="empty__sub" style={{ maxWidth: 'none' }}>
                            El mapa se construye con datos abiertos y software libre.
                            Gracias a quienes los publican.
                        </p>
                    </IonText>
                </div>

                {CREDITOS.map((seccion) => {
                    // Un crédito con `capa` solo aplica a esa capa base; sin
                    // `capa`, siempre. Si al filtrar no queda ninguno, la
                    // sección entera se omite en vez de dejar un título huérfano.
                    const items = seccion.items.filter(
                        (c) => !c.capa || c.capa === baseLayer,
                    );
                    if (items.length === 0) return null;

                    return (
                        <IonList inset key={seccion.grupo}>
                            <IonListHeader>
                                <IonLabel>{seccion.grupo}</IonLabel>
                            </IonListHeader>

                            {items.map((c) => (
                                // Sin `url` (p. ej. un informe interno del
                                // proyecto, no un recurso público): sin
                                // `href` de por sí Ionic ya no lo pinta como
                                // pulsable, y aquí además se le quita el
                                // ícono de "abre fuera" — mostrarlo
                                // prometería un enlace que no existe.
                                <IonItem
                                    key={c.nombre}
                                    {...(c.url && { href: c.url, target: '_blank', rel: 'noreferrer' })}
                                    detail={false}
                                >
                                    <IonLabel className="ion-text-wrap">
                                        <h3>{c.nombre}</h3>
                                        <IonNote>{c.detalle}</IonNote>
                                    </IonLabel>
                                    {c.url && (
                                        <IonIcon
                                            slot="end"
                                            icon={openOutline}
                                            aria-hidden="true"
                                            color="medium"
                                        />
                                    )}
                                </IonItem>
                            ))}
                        </IonList>
                    );
                })}
            </IonContent>
        </IonModal>
    );
};

export default CreditosMapaModal;
