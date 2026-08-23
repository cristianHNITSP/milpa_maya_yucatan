import { useState } from 'react';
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
    IonToggle,
} from '@ionic/react';
import {
    close,
    leafOutline,
    locationOutline,
    resizeOutline,
    waterOutline,
    sunnyOutline,
    rainyOutline,
    flashOutline,
    gridOutline,
    hardwareChipOutline,
    cashOutline,
    buildOutline,
    trendingUpOutline,
} from 'ionicons/icons';
import MapView from './MapView';
import { estadoProyectoColor } from '../pages/data/mecates.data';
import { LLUVIA_HABILITADA, obtenerLluviaActiva, establecerLluviaActiva } from '../utils/lluviaEstilo';

const MecateDetalleModal = ({ parcela, isOpen, onDidDismiss }) => {
    // Preferencia GLOBAL (utils/lluviaEstilo.js) — este interruptor prende o
    // apaga la lluvia en TODOS los mini-mapas 3D de la app a la vez (el de
    // aquí abajo y el de cada tarjeta en Mis Parcelas, MecateCard.jsx), no
    // solo en esta parcela. Se pidió justo "en el dimensionamiento" como el
    // lugar natural para decidirlo.
    const [lluvia, setLluvia] = useState(obtenerLluviaActiva);
    const alternarLluvia = (activo) => {
        setLluvia(activo);
        establecerLluviaActiva(activo);
    };

    if (!parcela) return null;
    // Puede no existir: las parcelas trazadas en el mapa nacen sin dimensionar.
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
                    <MapView
                        center={parcela.coords}
                        zoom={13}
                        interactive={false}
                        marker={parcela.coords}
                        precipitacionMm={parcela.precipitacionMm}
                        style={{ position: 'absolute', inset: 0 }}
                    />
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

                {/* Propuesta de dimensionamiento.

                    Una parcela recién TRAZADA en el mapa todavía no tiene
                    propuesta: existe el terreno pero nadie ha corrido el
                    dimensionamiento. Antes esta sección leía `p.deficitM3Dia`
                    a pelo y abrir una parcela así reventaba el modal entero.
                    Ahora se dice lo que pasa —que falta dimensionar— en vez de
                    enseñar ceros, que se leerían como un resultado real. */}
                {p ? (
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
                        {/* Precipitación de temporada de lluvias — el mismo dato
                            que ya usa el backend para calcular el déficit
                            hídrico de arriba (interpolar_precipitacion, ver
                            app/gis/interpolacion.py), pero mostrado tal cual:
                            pedido explícito, "que el usuario vea qué tanto
                            llueve en su zona", no solo el resultado derivado. */}
                        <IonItem>
                            <IonIcon slot="start" icon={rainyOutline} color="primary" />
                            <IonLabel>Precipitación</IonLabel>
                            <IonNote slot="end">{parcela.precipitacionMm} mm/mes</IonNote>
                        </IonItem>
                        {/* Descartada — LLUVIA_HABILITADA en utils/lluviaEstilo.js.
                            Era un adorno (no dato), y tras varias rondas de
                            rediseño no convenció; el interruptor desaparece
                            del todo en vez de quedar apagado pero visible. */}
                        {LLUVIA_HABILITADA && (
                            <IonItem lines="none">
                                <IonIcon slot="start" icon={rainyOutline} color="medium" />
                                <IonLabel className="ion-text-wrap">
                                    Lluvia animada
                                    <IonNote> según la precipitación de cada parcela</IonNote>
                                </IonLabel>
                                <IonToggle
                                    slot="end"
                                    checked={lluvia}
                                    onIonChange={(e) => alternarLluvia(e.detail.checked)}
                                    aria-label="Mostrar lluvia animada en los mini-mapas"
                                />
                            </IonItem>
                        )}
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
                ) : (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Propuesta de dimensionamiento</IonLabel>
                        </IonListHeader>
                        <IonItem lines="none">
                            <IonIcon slot="start" icon={sunnyOutline} color="medium" />
                            <IonLabel className="ion-text-wrap">
                                Falta dimensionar
                                <IonNote> Ya tienes el terreno; falta calcular el sistema de riego.</IonNote>
                            </IonLabel>
                        </IonItem>
                    </IonList>
                )}

                {/* Inversión + mantenimiento estimado por clima */}
                <IonList inset>
                    {p && (
                        <IonItem>
                            <IonIcon slot="start" icon={cashOutline} color="success" />
                            <IonLabel>Inversión estimada</IonLabel>
                            <IonNote slot="end" color="success" style={{ fontWeight: 700 }}>
                                ${p.costoMxn.toLocaleString('es-MX')} MXN
                            </IonNote>
                        </IonItem>
                    )}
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
