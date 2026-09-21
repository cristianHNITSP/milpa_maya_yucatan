import { IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonIcon, IonContent, IonText, IonAvatar } from '@ionic/react';
import {
    close,
    leafOutline,
    shieldCheckmarkOutline,
    mailOutline,
    globeOutline,
} from 'ionicons/icons';
import MarcaSimdes from './MarcaSimdes';
import './AcercaDeModal.css';
import { Seccion, SeccionTitulo, Renglon, Rotulo, Nota } from './bits/Seccion';
import Boton from './bits/Boton';

const APP = {
    subtitulo: 'Milpa Maya Yucatán',
    version: '1.0.0',
    build: '2026.06',
    // El alcance de SIMDES es dimensionar y proponer, no monitorear: la app no
    // recibe telemetría ni datos de equipos en operación (ver CLAUDE.md).
    descripcion:
        'Plataforma para dimensionar sistemas de riego solar fotovoltaico en milpas mayas de Yucatán. A partir de la parcela registrada y de los datos climatológicos del municipio calcula el déficit hídrico, la potencia necesaria y una propuesta de equipo con su costo estimado.',
    contacto: 'soporte@simdes.mx',
    sitio: 'simdes.mx',
};

const AcercaDeModal = ({ isOpen, onDidDismiss }) => (
    <IonModal isOpen={isOpen} onDidDismiss={onDidDismiss}>
        <IonHeader>
            <IonToolbar>
                <IonTitle>Acerca de</IonTitle>
                <IonButtons slot="end">
                    <Boton variante="claro" icono={close} onClick={onDidDismiss} />
                </IonButtons>
            </IonToolbar>
        </IonHeader>

        <IonContent>
            {/* Identidad de la app */}
            <div className="ion-text-center ion-padding">
                {/* Medidas en rem para que acompañen la escala de texto de
                    Accesibilidad; color y sombra por tokens. */}
                <IonAvatar
                    style={{
                        width: '5.5rem',
                        height: '5.5rem',
                        margin: '0.5rem auto 0.75rem',
                        background: 'var(--ion-color-milpa)',
                        display: 'grid',
                        placeItems: 'center',
                        boxShadow: 'var(--shadow-md)',
                    }}
                >
                    <IonIcon
                        icon={leafOutline}
                        style={{ fontSize: '2.75rem', color: 'var(--ion-color-milpa-contrast)' }}
                        aria-hidden="true"
                    />
                </IonAvatar>
                <h2 style={{ margin: 0 }}><MarcaSimdes /></h2>
                <IonText color="medium">
                    <p className="ion-no-margin">{APP.subtitulo}</p>
                </IonText>
                {/* Sin separadores decorativos (§3): cada dato es su propia
                    cápsula, con el valor en mono. */}
                <div className="chain ion-justify-content-center ion-margin-top">
                    <span className="id-tag">
                        <span className="id-tag__lbl">Versión</span>
                        <span className="id-tag__val">{APP.version}</span>
                    </span>
                    <span className="id-tag">
                        <span className="id-tag__lbl">Build</span>
                        <span className="id-tag__val">{APP.build}</span>
                    </span>
                </div>
            </div>

            {/* Descripción */}
            <Seccion>
                <SeccionTitulo>
                    <Rotulo>Qué es</Rotulo>
                </SeccionTitulo>
                <Renglon lines="none">
                    <Rotulo className="ion-text-wrap">
                        <p>{APP.descripcion}</p>
                    </Rotulo>
                </Renglon>
            </Seccion>

            {/* Contacto */}
            <Seccion>
                <SeccionTitulo>
                    <Rotulo>Contacto</Rotulo>
                </SeccionTitulo>
                <Renglon className="acerca-de__fila" button detail href={`mailto:${APP.contacto}`}>
                    <IonIcon slot="start" icon={mailOutline} color="primary" />
                    <Rotulo>Soporte</Rotulo>
                    <Nota slot="end">{APP.contacto}</Nota>
                </Renglon>
                <Renglon
                    className="acerca-de__fila"
                    button
                    detail
                    lines="none"
                    href={`https://${APP.sitio}`}
                    target="_blank"
                >
                    <IonIcon slot="start" icon={globeOutline} color="primary" />
                    <Rotulo>Sitio web</Rotulo>
                    <Nota slot="end">{APP.sitio}</Nota>
                </Renglon>
            </Seccion>

            {/* Legal */}
            <Seccion>
                <Renglon lines="none">
                    <IonIcon slot="start" icon={shieldCheckmarkOutline} color="medium" />
                    <Rotulo className="ion-text-wrap">
                        <p>© 2026 <MarcaSimdes />. Todos los derechos reservados.</p>
                    </Rotulo>
                </Renglon>
            </Seccion>
        </IonContent>
    </IonModal>
);

export default AcercaDeModal;
