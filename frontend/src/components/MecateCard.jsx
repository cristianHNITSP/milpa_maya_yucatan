import { useMemo, useState } from 'react';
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
    useIonAlert,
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
import { mecatesPintados } from '../utils/rejillaMecates';
import { colorDeCultivoId } from '../utils/cultivos';
import MecateDetalleModal from './MecateDetalleModal';
import { estadoProyectoColor } from '../pages/data/mecates.data';
import { textoMecates, textoArea } from '../utils/mecates';
import {
    pedirModoEdicion, borrarParcelaTrazada, restaurarParcelaTrazada,
    recargarParcelasTrazadas,
} from '../utils/parcelasGuardadas';
import { avisoOk, avisoError } from '../utils/avisos';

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
    const [presentAlert] = useIonAlert();
    const router = useIonRouter();
    // Puede no existir: las parcelas trazadas en el mapa nacen sin dimensionar.
    const { propuesta } = parcela;

    // Mismo mecanismo que "Marcar parcela" (utils/parcelasGuardadas.js): deja
    // la parcela en una bandera de un solo uso y navega al Mapa, que la
    // consume al entrar y abre el asistente directo en el paso de reparto
    // (el trazo ya existe, no hay nada que dibujar — ver MapPage.jsx).
    const irAEditar = () => {
        pedirModoEdicion(parcela);
        router.push('/map', 'root', 'replace');
    };

    // ── Las tres acciones piden confirmación ────────────────────────────
    //
    // Ninguna la pedía, y dos de ellas ni siquiera hacían nada: eran
    // `console.log('Eliminar', id)` — el borrado se veía en la consola del
    // navegador y la parcela seguía ahí.
    //
    // Editar y Redimensionar SACAN de esta pantalla y llevan al mapa, así
    // que se avisa antes: un toque despistado en el menú de tres puntos no
    // debe mudar al usuario de sección.
    const editar = () => presentAlert({
        header: 'Editar la parcela',
        message: `Se abrirá «${parcela.nombre}» en el mapa para cambiar el `
            + 'reparto de mecates. El trazo no se toca.',
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            { text: 'Editar', handler: irAEditar },
        ],
    });

    // Redimensionar es lo mismo pero avisando de lo que SÍ se puede perder:
    // mover una esquina cambia qué mecates caen dentro, y los que queden
    // fuera se llevan su cultivo. Decirlo antes evita rehacer el reparto.
    const redimensionar = () => presentAlert({
        header: 'Cambiar el trazo',
        message: 'Al mover las esquinas cambia qué mecates quedan dentro. '
            + 'Los que salgan del nuevo trazo pierden su cultivo y hay que '
            + 'repartirlos otra vez.',
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            { text: 'Continuar', handler: irAEditar },
        ],
    });

    // Eliminar va a la PAPELERA, no se borra. El backend ya lo hacía así
    // (soft delete + /restaurar + /permanente) y la pantalla no lo usaba.
    // El mensaje lo dice para que nadie crea que perdió el trabajo, y el
    // aviso deja deshacerlo sin ir a buscar la papelera.
    const eliminar = () => presentAlert({
        header: '¿Mandar a la papelera?',
        message: `«${parcela.nombre}» dejará de aparecer en tus parcelas. `
            + 'Puedes recuperarla desde la papelera; ahí se borra de verdad.',
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            {
                text: 'Mandar a la papelera',
                role: 'destructive',
                handler: async () => {
                    const idNumerico = Number(String(parcela.id).split('-').pop());
                    try {
                        await borrarParcelaTrazada(idNumerico);
                        avisoOk(`«${parcela.nombre}» está en la papelera`, {
                            texto: 'Deshacer',
                            onClick: async () => {
                                try {
                                    await restaurarParcelaTrazada(idNumerico);
                                    await recargarParcelasTrazadas();
                                    avisoOk('Parcela recuperada');
                                } catch (e) {
                                    avisoError(e.message || 'No se pudo recuperar');
                                }
                            },
                        });
                        await recargarParcelasTrazadas();
                    } catch (e) {
                        avisoError(e.message || 'No se pudo eliminar la parcela');
                    }
                },
            },
        ],
    });

    // Un MapView por tarjeta es un contexto WebGL por tarjeta, y el
    // navegador solo aguanta unos pocos: pasado el tope mata los viejos y
    // la consola se llena de "WebGL context was lost". Montando solo los
    // que se ven, el número de contextos deja de crecer con la lista.
    const [refMapa, mapaVisible] = useVisibleEnPantalla();

    // ── La vista previa: el ÁREA, no el trazo ───────────────────────────
    //
    // Antes era `center={coords} zoom={11}`, y 11 es zoom de MUNICIPIO: se
    // veía el pueblo y la parcela no aparecía por ninguna parte. Un zoom
    // fijo no puede servir a la vez a un mecate de 137 m² y a una parcela
    // de 10 ha, así que se encuadra al polígono.
    //
    // Y se enseña sin las esquinas numeradas: los vértices son andamio de
    // CAPTURA —"aquí empecé", "aquí terminé"— y en una parcela ya guardada
    // solo tapan lo que de verdad importa, que es la forma, el reparto de
    // mecates y el riego encima.
    const vertices = parcela.vertices ?? null;
    const celdasPintadas = useMemo(
        () => mecatesPintados(vertices, parcela.celdas,
                              parcela.rejilla_meta?.expandidas, colorDeCultivoId),
        [vertices, parcela.celdas, parcela.rejilla_meta],
    );

    const abrirOpciones = () =>
        presentActionSheet({
            header: parcela.nombre,
            buttons: [
                { text: 'Editar', icon: createOutline, handler: editar },
                { text: 'Redimensionar', icon: resizeOutline, handler: redimensionar },
                { text: 'Eliminar', icon: trashOutline, role: 'destructive', handler: eliminar },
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
                        // Manda sobre center/zoom cuando hay polígono; los de
                        // arriba quedan como arranque para el caso raro de una
                        // parcela sin vértices.
                        encuadrarA={vertices}
                        dibujo={vertices}
                        dibujoCerrado
                        dibujoSoloArea
                        celdasPintadas={celdasPintadas}
                        // Aspersores, cintas, paneles y bomba tal como
                        // quedaron en el proyecto guardado.
                        trazadoRiego={parcela.trazado ?? null}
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
