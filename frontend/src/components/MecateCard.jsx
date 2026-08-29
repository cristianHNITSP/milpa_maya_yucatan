import { useState } from 'react';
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
    useIonActionSheet,
    useIonRouter,
} from '@ionic/react';
import {
    leafOutline,
    locationOutline,
    ellipsisVertical,
    cashOutline,
    createOutline,
    resizeOutline,
    trashOutline,
} from 'ionicons/icons';
import MapView from './MapView';
import useVisibleEnPantalla from '../hooks/useVisibleEnPantalla';
import MecateDetalleModal from './MecateDetalleModal';
import { estadoProyectoColor } from '../pages/data/mecates.data';
import { textoMecates, textoArea } from '../utils/mecates';
import { pedirModoEdicion } from '../utils/parcelasGuardadas';

const mapWrap = { position: 'relative', height: 160 };
// El hueco del mapa mientras la tarjeta no está a la vista. Ocupa el mismo
// alto para que la lista no dé saltos al desplazarse.
const mapaEnEspera = {
    position: 'absolute',
    inset: 0,
    background: 'var(--ion-color-light, #eee)',
};
const mapStyle = { position: 'absolute', inset: 0 };
const badgeWrap = { position: 'absolute', top: 8, right: 8 };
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

// Chip sólido con el color de dominio/estado del proyecto. El texto usa el
// contraste declarado por cada color (blanco fijo se vuelve ilegible sobre los
// tonos claros de la paleta oscura). Ver theme/variables.css.
const solidChip = (color) => ({
    flexShrink: 0,
    '--background': `var(--ion-color-${color})`,
    '--color': `var(--ion-color-${color}-contrast)`,
});
// El IonIcon no hereda el --color del chip: se lo pasamos explícito.
const chipIcon = (color) => ({ color: `var(--ion-color-${color}-contrast)` });

const MecateCard = ({ parcela }) => {
    const [detalleAbierto, setDetalleAbierto] = useState(false);
    const [presentActionSheet] = useIonActionSheet();
    const router = useIonRouter();
    // Puede no existir: las parcelas trazadas en el mapa nacen sin dimensionar.
    const { propuesta } = parcela;

    // Mismo mecanismo que "Marcar parcela" (utils/parcelasGuardadas.js): deja
    // la parcela en una bandera de un solo uso y navega al Mapa, que la
    // consume al entrar y abre el asistente directo en el paso de reparto
    // (el trazo ya existe, no hay nada que dibujar — ver MapPage.jsx).
    const editar = () => {
        pedirModoEdicion(parcela);
        router.push('/map', 'root', 'replace');
    };

    // Un MapView por tarjeta es un contexto WebGL por tarjeta, y el
    // navegador solo aguanta unos pocos: pasado el tope mata los viejos y
    // la consola se llena de "WebGL context was lost". Montando solo los
    // que se ven, el número de contextos deja de crecer con la lista.
    const [refMapa, mapaVisible] = useVisibleEnPantalla();

    const abrirOpciones = () =>
        presentActionSheet({
            header: parcela.nombre,
            buttons: [
                { text: 'Editar', icon: createOutline, handler: editar },
                { text: 'Redimensionar', icon: resizeOutline, handler: () => console.log('Redimensionar', parcela.id) },
                { text: 'Eliminar', icon: trashOutline, role: 'destructive', handler: () => console.log('Eliminar', parcela.id) },
                { text: 'Cancelar', role: 'cancel' },
            ],
        });

    return (
        <IonCard style={{ marginBottom: 22 }}>
            {/* Ubicación de la parcela (mini-mapa) */}
            <div style={mapWrap} ref={refMapa}>
                {mapaVisible ? (
                    <MapView
                        center={parcela.coords}
                        zoom={11}
                        interactive={false}
                        precipitacionMm={parcela.precipitacionMm}
                        style={mapStyle}
                    />
                ) : (
                    <div style={mapaEnEspera} aria-hidden="true" />
                )}
                <div style={badgeWrap}>
                    <IonBadge color="dark">#{parcela.id.split('-')[1]}</IonBadge>
                </div>
                <div style={chipsWrap}>
                    <IonChip style={solidChip('milpa')}>
                        <IonIcon icon={leafOutline} style={chipIcon('milpa')} aria-hidden="true" />
                        <IonLabel>{parcela.cultivo}</IonLabel>
                    </IonChip>
                    <IonChip style={solidChip(estadoProyectoColor[parcela.estadoProyecto] ?? 'medium')}>
                        <IonLabel>{parcela.estadoProyecto}</IonLabel>
                    </IonChip>
                </div>
            </div>

            {/* Título + menú */}
            <IonCardHeader>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                    <div>
                        <IonCardTitle>{parcela.nombre}</IonCardTitle>
                        <IonCardSubtitle style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4 }}>
                            <IonIcon icon={locationOutline} />
                            {parcela.municipio}
                        </IonCardSubtitle>
                    </div>
                    <IonButton fill="clear" color="medium" size="small" onClick={abrirOpciones}>
                        <IonIcon slot="icon-only" icon={ellipsisVertical} />
                    </IonButton>
                </div>
            </IonCardHeader>

            <IonCardContent>
                {/* Propuesta de dimensionamiento.

                    Puede NO existir: una parcela trazada en el mapa
                    (utils/parcelasGuardadas.js) nace con el terreno medido pero
                    sin dimensionar. Antes esta tarjeta leía `propuesta.*` a
                    pelo, y al entrar a Mis Parcelas con una parcela trazada la
                    excepción dejaba la pantalla ENTERA en blanco. En su lugar
                    se dice lo que falta y se enseña la superficie, que es el
                    dato que esa parcela sí tiene. */}
                {propuesta ? (
                    <>
                    <IonGrid className="ion-no-padding">
                        <IonRow>
                            <IonCol size="6">
                                <IonCard className="ion-no-margin metric-card">
                                    <IonCardContent>
                                        <p className="metric-card__label">Potencia FV</p>
                                        <span className="metric-card__value">{propuesta.potenciaFvKwp}</span>{' '}
                                        <IonText color="medium">kWp</IonText>
                                    </IonCardContent>
                                </IonCard>
                            </IonCol>
                            <IonCol size="6">
                                <IonCard className="ion-no-margin metric-card">
                                    <IonCardContent>
                                        <p className="metric-card__label">Paneles</p>
                                        {/* null = el arreglo no cierra. Un 0
                                            aquí se leería como "no necesita
                                            paneles", que es lo contrario. */}
                                        {propuesta.numPaneles != null ? (
                                            <>
                                                <span className="metric-card__value">{propuesta.numPaneles}</span>{' '}
                                                <IonText color="medium">uds</IonText>
                                            </>
                                        ) : (
                                            <IonText color="danger">no sale</IonText>
                                        )}
                                    </IonCardContent>
                                </IonCard>
                            </IonCol>
                        </IonRow>
                    </IonGrid>

                    {/* Costo estimado + acción */}
                    <IonItem lines="none" className="ion-no-padding">
                        <IonIcon slot="start" icon={cashOutline} color="success" />
                        <IonLabel>
                            <strong>${propuesta.costoMxn.toLocaleString('es-MX')}</strong> MXN
                        </IonLabel>
                        <IonButton slot="end" fill="clear" size="small" onClick={() => setDetalleAbierto(true)}>
                            Ver detalles
                        </IonButton>
                    </IonItem>
                    </>
                ) : (
                    <>
                        <IonGrid className="ion-no-padding">
                            <IonRow>
                                <IonCol size="6">
                                    <IonCard className="ion-no-margin metric-card">
                                        <IonCardContent>
                                            <p className="metric-card__label">Superficie</p>
                                            <span className="metric-card__value">{textoMecates(parcela.areaM2)}</span>
                                        </IonCardContent>
                                    </IonCard>
                                </IonCol>
                                <IonCol size="6">
                                    <IonCard className="ion-no-margin metric-card">
                                        <IonCardContent>
                                            <p className="metric-card__label">Equivale a</p>
                                            <span className="metric-card__value">{textoArea(parcela.areaM2)}</span>
                                        </IonCardContent>
                                    </IonCard>
                                </IonCol>
                            </IonRow>
                        </IonGrid>

                        <IonItem lines="none" className="ion-no-padding">
                            <IonIcon slot="start" icon={cashOutline} color="medium" />
                            <IonLabel className="ion-text-wrap">
                                <IonText color="medium">Falta dimensionar</IonText>
                            </IonLabel>
                            <IonButton slot="end" fill="clear" size="small" onClick={() => setDetalleAbierto(true)}>
                                Ver detalles
                            </IonButton>
                        </IonItem>
                    </>
                )}
            </IonCardContent>

            <MecateDetalleModal
                parcela={parcela}
                isOpen={detalleAbierto}
                onDidDismiss={() => setDetalleAbierto(false)}
            />
        </IonCard>
    );
};

export default MecateCard;
