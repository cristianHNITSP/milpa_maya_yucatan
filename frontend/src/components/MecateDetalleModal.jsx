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
    IonItem,
    IonLabel,
    IonNote,
    IonChip,
    IonBadge,
} from '@ionic/react';
import {
    close,
    leafOutline,
    locationOutline,
    resizeOutline,
    calendarOutline,
    timeOutline,
    sunnyOutline,
    pricetagOutline,
} from 'ionicons/icons';
import MapView from './MapView';
import { estadoColor } from '../pages/data/mecates.data';

const fmtFecha = (iso) =>
    new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });
const diasDesde = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso)) / 86400000));

const solidChip = (color) => ({ '--background': `var(--ion-color-${color})`, '--color': '#fff' });

const MecateDetalleModal = ({ mecate, isOpen, onDidDismiss }) => {
    if (!mecate) return null;
    const [lng, lat] = mecate.coords;
    const cultivos = mecate.cultivo.split('·').map((c) => c.trim());

    return (
        <IonModal isOpen={isOpen} onDidDismiss={onDidDismiss}>
            <IonHeader>
                <IonToolbar>
                    <IonTitle>{mecate.nombre}</IonTitle>
                    <IonButtons slot="end">
                        <IonButton onClick={onDidDismiss}>
                            <IonIcon slot="icon-only" icon={close} />
                        </IonButton>
                    </IonButtons>
                </IonToolbar>
            </IonHeader>

            <IonContent color="light">
                {/* Mapa de la parcela (interactivo en el detalle) */}
                <div style={{ position: 'relative', height: 220 }}>
                    <MapView
                        center={mecate.coords}
                        zoom={13}
                        marker={mecate.coords}
                        style={{ position: 'absolute', inset: 0 }}
                    />
                    <div style={{ position: 'absolute', top: 8, right: 8 }}>
                        <IonBadge color="dark">#{mecate.id.split('-')[1]}</IonBadge>
                    </div>
                </div>

                {/* Identificación */}
                <IonList inset>
                    <IonItem>
                        <IonIcon slot="start" icon={pricetagOutline} color="medium" />
                        <IonLabel>Identificador</IonLabel>
                        <IonNote slot="end">{mecate.id}</IonNote>
                    </IonItem>
                    <IonItem>
                        <IonIcon slot="start" icon={locationOutline} color="primary" />
                        <IonLabel>Localidad</IonLabel>
                        <IonNote slot="end">{mecate.localidad}</IonNote>
                    </IonItem>
                    <IonItem lines="none">
                        <IonIcon slot="start" icon={locationOutline} color="primary" />
                        <IonLabel>Coordenadas</IonLabel>
                        <IonNote slot="end">
                            {lat.toFixed(5)}, {lng.toFixed(5)}
                        </IonNote>
                    </IonItem>
                </IonList>

                {/* Estado y cultivos */}
                <IonList inset>
                    <IonListHeader>
                        <IonLabel>Estado y cultivos</IonLabel>
                    </IonListHeader>
                    <IonItem lines="none">
                        <IonLabel>Estado</IonLabel>
                        <IonChip slot="end" style={solidChip(estadoColor[mecate.estado] ?? 'descanso')}>
                            <IonLabel>{mecate.estado}</IonLabel>
                        </IonChip>
                    </IonItem>
                    <IonItem lines="none">
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '4px 0' }}>
                            {cultivos.map((c) => (
                                <IonChip key={c} style={solidChip('milpa')}>
                                    <IonIcon icon={leafOutline} style={{ color: '#fff' }} />
                                    <IonLabel>{c}</IonLabel>
                                </IonChip>
                            ))}
                        </div>
                    </IonItem>
                </IonList>

                {/* Métricas */}
                <IonList inset>
                    <IonListHeader>
                        <IonLabel>Métricas</IonLabel>
                    </IonListHeader>
                    <IonItem>
                        <IonIcon slot="start" icon={resizeOutline} color="primary" />
                        <IonLabel>Superficie</IonLabel>
                        <IonNote slot="end">{mecate.superficie} m²</IonNote>
                    </IonItem>
                    <IonItem>
                        <IonIcon slot="start" icon={sunnyOutline} color="warning" />
                        <IonLabel>Generación</IonLabel>
                        <IonNote slot="end">{mecate.kwh} kWh/día</IonNote>
                    </IonItem>
                    <IonItem>
                        <IonIcon slot="start" icon={calendarOutline} color="medium" />
                        <IonLabel>Fecha de siembra</IonLabel>
                        <IonNote slot="end">{fmtFecha(mecate.fechaSiembra)}</IonNote>
                    </IonItem>
                    <IonItem lines="none">
                        <IonIcon slot="start" icon={timeOutline} color="medium" />
                        <IonLabel>Antigüedad</IonLabel>
                        <IonNote slot="end">{diasDesde(mecate.fechaSiembra)} días</IonNote>
                    </IonItem>
                </IonList>
            </IonContent>
        </IonModal>
    );
};

export default MecateDetalleModal;
