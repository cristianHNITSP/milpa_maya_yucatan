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
    waterOutline,
    sunnyOutline,
    flashOutline,
    gridOutline,
    hardwareChipOutline,
    cashOutline,
    buildOutline,
    trendingUpOutline,
} from 'ionicons/icons';
import MapView from './MapView';
import { estadoProyectoColor } from '../pages/data/mecates.data';

const MecateDetalleModal = ({ parcela, isOpen, onDidDismiss }) => {
    if (!parcela) return null;
    const [lng, lat] = parcela.coords;
    const p = parcela.propuesta;
    const hectareas = (parcela.areaM2 / 10000).toFixed(2);

    return (
        <IonModal isOpen={isOpen} onDidDismiss={onDidDismiss}>
            <IonHeader>
                <IonToolbar>
                    <IonTitle>{parcela.nombre}</IonTitle>
                    <IonButtons slot="end">
                        <IonButton onClick={onDidDismiss}>
                            <IonIcon slot="icon-only" icon={close} />
                        </IonButton>
                    </IonButtons>
                </IonToolbar>
            </IonHeader>

            <IonContent>
                {/* Ubicación (mapa estático) */}
                <div style={{ position: 'relative', height: 220 }}>
                    <MapView center={parcela.coords} zoom={13} interactive={false} marker={parcela.coords} style={{ position: 'absolute', inset: 0 }} />
                    <div style={{ position: 'absolute', top: 8, right: 8 }}>
                        <IonBadge color="dark">#{parcela.id.split('-')[1]}</IonBadge>
                    </div>
                </div>

                {/* Parcela */}
                <IonList inset>
                    <IonListHeader>
                        <IonLabel>Parcela</IonLabel>
                    </IonListHeader>
                    <IonItem>
                        <IonIcon slot="start" icon={leafOutline} color="success" />
                        <IonLabel>Cultivo</IonLabel>
                        <IonNote slot="end">{parcela.cultivo}</IonNote>
                    </IonItem>
                    <IonItem>
                        <IonIcon slot="start" icon={locationOutline} color="primary" />
                        <IonLabel>Municipio</IonLabel>
                        <IonNote slot="end">{parcela.municipio}</IonNote>
                    </IonItem>
                    <IonItem>
                        <IonIcon slot="start" icon={resizeOutline} color="primary" />
                        <IonLabel>Superficie</IonLabel>
                        <IonNote slot="end">{hectareas} ha</IonNote>
                    </IonItem>
                    <IonItem>
                        <IonIcon slot="start" icon={waterOutline} color="primary" />
                        <IonLabel>Riego</IonLabel>
                        <IonNote slot="end">{parcela.cicloRiego}</IonNote>
                    </IonItem>
                    <IonItem lines="none">
                        <IonLabel>Estado del proyecto</IonLabel>
                        {/* El contraste sale del propio color (no blanco fijo):
                            en modo oscuro varios tonos de la paleta son claros. */}
                        <IonChip
                            slot="end"
                            style={{
                                '--background': `var(--ion-color-${estadoProyectoColor[parcela.estadoProyecto]})`,
                                '--color': `var(--ion-color-${estadoProyectoColor[parcela.estadoProyecto]}-contrast)`,
                            }}
                        >
                            <IonLabel>{parcela.estadoProyecto}</IonLabel>
                        </IonChip>
                    </IonItem>
                </IonList>

                {/* Propuesta de dimensionamiento */}
                <IonList inset>
                    <IonListHeader>
                        <IonLabel>Propuesta de dimensionamiento</IonLabel>
                    </IonListHeader>
                    <IonItem>
                        <IonIcon slot="start" icon={waterOutline} color="primary" />
                        <IonLabel>Déficit hídrico</IonLabel>
                        <IonNote slot="end">{p.deficitM3Dia} m³/día</IonNote>
                    </IonItem>
                    <IonItem>
                        <IonIcon slot="start" icon={trendingUpOutline} color="medium" />
                        <IonLabel>Carga dinámica total (CDT)</IonLabel>
                        <IonNote slot="end">{p.cdtM} m</IonNote>
                    </IonItem>
                    <IonItem>
                        <IonIcon slot="start" icon={sunnyOutline} color="warning" />
                        <IonLabel>HSP promedio</IonLabel>
                        <IonNote slot="end">{parcela.hsp} h/día</IonNote>
                    </IonItem>
                    <IonItem>
                        <IonIcon slot="start" icon={flashOutline} color="warning" />
                        <IonLabel>Potencia fotovoltaica</IonLabel>
                        <IonNote slot="end">{p.potenciaFvKwp} kWp</IonNote>
                    </IonItem>
                    <IonItem>
                        <IonIcon slot="start" icon={gridOutline} color="primary" />
                        <IonLabel>Paneles</IonLabel>
                        <IonNote slot="end">{p.numPaneles} uds</IonNote>
                    </IonItem>
                    <IonItem lines="none">
                        <IonIcon slot="start" icon={hardwareChipOutline} color="medium" />
                        <IonLabel>Bomba recomendada</IonLabel>
                        <IonNote slot="end">{p.bomba}</IonNote>
                    </IonItem>
                </IonList>

                {/* Inversión + mantenimiento estimado por clima */}
                <IonList inset>
                    <IonItem>
                        <IonIcon slot="start" icon={cashOutline} color="success" />
                        <IonLabel>Inversión estimada</IonLabel>
                        <IonNote slot="end" color="success" style={{ fontWeight: 700 }}>
                            ${p.costoMxn.toLocaleString('es-MX')} MXN
                        </IonNote>
                    </IonItem>
                    <IonItem lines="none">
                        <IonIcon slot="start" icon={buildOutline} color="medium" />
                        <IonLabel className="ion-text-wrap">
                            Limpieza de paneles sugerida
                            <IonNote> (estimada por clima)</IonNote>
                        </IonLabel>
                        <IonNote slot="end">cada {parcela.mantenimientoDias} días</IonNote>
                    </IonItem>
                </IonList>
            </IonContent>
        </IonModal>
    );
};

export default MecateDetalleModal;
