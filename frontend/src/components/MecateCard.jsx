import {
    IonCard,
    IonCardHeader,
    IonCardTitle,
    IonCardSubtitle,
    IonCardContent,
    IonBadge,
    IonChip,
    IonButton,
    IonIcon,
    IonLabel,
    IonText,
    IonGrid,
    IonRow,
    IonCol,
    IonItem,
    IonList,
    IonPopover,
    IonContent,
} from '@ionic/react';
import { useState } from 'react';
import { leafOutline, locationOutline, ellipsisVertical, sunnyOutline, chevronDown } from 'ionicons/icons';
import MapView from './MapView';
import MecateDetalleModal from './MecateDetalleModal';
import { estadoColor } from '../pages/data/mecates.data';

const diasDesde = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso)) / 86400000));

// Capas absolutas sobre el mini-mapa (badge y chips). Solo posicionan;
// el contenido visual son componentes Ionic.
const mapWrap = { position: 'relative', height: 160 };
const mapStyle = { position: 'absolute', inset: 0 };
const badgeWrap = { position: 'absolute', top: 8, right: 8 };
// Fila de chips con scroll horizontal: nunca saltan de línea ni se encogen.
const chipsWrap = {
    position: 'absolute',
    left: 4,
    right: 4,
    bottom: 4,
    display: 'flex',
    flexWrap: 'nowrap',
    gap: 4,
    overflowX: 'auto',
    scrollbarWidth: 'none',
};

// Chip sólido (no transparente): fondo pleno del color Ionic + texto blanco.
const solidChip = (color) => ({
    flexShrink: 0,
    '--background': `var(--ion-color-${color})`,
    '--color': '#fff',
});
const iconWhite = { color: '#fff' };

const MecateCard = ({ mecate }) => {
    const cultivos = mecate.cultivo.split('·').map((c) => c.trim());
    const [detalleAbierto, setDetalleAbierto] = useState(false);

    return (
        <IonCard style={{ marginBottom: 22 }}>
            {/* Preview con mini-mapa en vez de foto */}
            <div style={mapWrap}>
                <MapView
                    center={mecate.coords}
                    zoom={11}
                    interactive={false}
                    style={mapStyle}
                />
                <div style={badgeWrap}>
                    <IonBadge color="dark">#{mecate.id.split('-')[1]}</IonBadge>
                </div>
                <div style={chipsWrap}>
                    <IonChip style={solidChip(estadoColor[mecate.estado] ?? 'descanso')}>
                        <IonLabel>{mecate.estado}</IonLabel>
                    </IonChip>
                    {/* Chip de opciones: abre un menú con los cultivos (no satura la UI). */}
                    <IonChip id={`tags-${mecate.id}`} style={solidChip('milpa')}>
                        <IonIcon icon={leafOutline} style={iconWhite} />
                        <IonLabel>
                            {cultivos.length} cultivo{cultivos.length > 1 ? 's' : ''}
                        </IonLabel>
                        <IonIcon icon={chevronDown} style={iconWhite} />
                    </IonChip>
                </div>
            </div>

            {/* Context menu con las etiquetas adicionales (cultivos). */}
            <IonPopover trigger={`tags-${mecate.id}`} dismissOnSelect side="bottom" alignment="start">
                <IonContent>
                    <IonList>
                        {cultivos.map((c) => (
                            <IonItem key={c} lines="full">
                                <IonIcon slot="start" icon={leafOutline} color="success" />
                                <IonLabel>{c}</IonLabel>
                            </IonItem>
                        ))}
                    </IonList>
                </IonContent>
            </IonPopover>

            {/* Título + menú */}
            <IonCardHeader>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                    <div>
                        <IonCardTitle>{mecate.nombre}</IonCardTitle>
                        <IonCardSubtitle style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4 }}>
                            <IonIcon icon={locationOutline} />
                            {mecate.localidad}
                        </IonCardSubtitle>
                    </div>
                    <IonButton fill="clear" color="medium" size="small">
                        <IonIcon slot="icon-only" icon={ellipsisVertical} />
                    </IonButton>
                </div>
            </IonCardHeader>

            <IonCardContent>
                {/* Mini-cards de stats */}
                <IonGrid className="ion-no-padding">
                    <IonRow>
                        <IonCol size="6">
                            <IonCard className="ion-no-margin" color="light">
                                <IonCardContent>
                                    <IonText color="medium">
                                        <p className="ion-no-margin" style={{ fontSize: 11, letterSpacing: 0.5 }}>
                                            SUPERFICIE
                                        </p>
                                    </IonText>
                                    <IonText>
                                        <span style={{ fontSize: 22, fontWeight: 700 }}>{mecate.superficie}</span>
                                    </IonText>{' '}
                                    <IonText color="medium">m²</IonText>
                                </IonCardContent>
                            </IonCard>
                        </IonCol>
                        <IonCol size="6">
                            <IonCard className="ion-no-margin" color="light">
                                <IonCardContent>
                                    <IonText color="medium">
                                        <p className="ion-no-margin" style={{ fontSize: 11, letterSpacing: 0.5 }}>
                                            ANTIGÜEDAD
                                        </p>
                                    </IonText>
                                    <IonText>
                                        <span style={{ fontSize: 22, fontWeight: 700 }}>
                                            {diasDesde(mecate.fechaSiembra)}
                                        </span>
                                    </IonText>{' '}
                                    <IonText color="medium">días</IonText>
                                </IonCardContent>
                            </IonCard>
                        </IonCol>
                    </IonRow>
                </IonGrid>

                {/* Footer: generación de energía + acción */}
                <IonItem lines="none" className="ion-no-padding">
                    <IonIcon slot="start" icon={sunnyOutline} color="warning" />
                    <IonLabel>
                        <strong>{mecate.kwh}</strong> kWh/día
                    </IonLabel>
                    <IonButton slot="end" fill="clear" size="small" onClick={() => setDetalleAbierto(true)}>
                        Ver detalles
                    </IonButton>
                </IonItem>
            </IonCardContent>

            <MecateDetalleModal
                mecate={mecate}
                isOpen={detalleAbierto}
                onDidDismiss={() => setDetalleAbierto(false)}
            />
        </IonCard>
    );
};

export default MecateCard;
