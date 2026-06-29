import {
    IonAvatar,
    IonInput,
    IonList,
    IonListHeader,
    IonItem,
    IonLabel,
    IonButton,
    IonIcon,
    IonText,
} from '@ionic/react';
import { cameraOutline, saveOutline } from 'ionicons/icons';

import AppLayout from '../components/AppLayout';

const ProfilePage = () => (
    <AppLayout title="Mi perfil">
        {/* Cabecera de perfil */}
        <div className="ion-text-center ion-padding-top">
            <IonAvatar
                style={{
                    width: 96,
                    height: 96,
                    margin: '8px auto 0',
                    boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
                }}
            >
                <img alt="Avatar del usuario" src="https://ionicframework.com/docs/img/demos/avatar.svg" />
            </IonAvatar>
            <IonButton fill="clear" size="small" className="ion-margin-top">
                <IonIcon slot="start" icon={cameraOutline} />
                Cambiar foto
            </IonButton>
            <div className="ion-padding-horizontal">
                <h2 style={{ marginBottom: 2 }}>Mi cuenta</h2>
                <IonText color="medium">
                    <p className="ion-no-margin">correo@ejemplo.com</p>
                </IonText>
            </div>
        </div>

        {/* Datos personales */}
        <IonList inset={true}>
            <IonListHeader>
                <IonLabel>Datos personales</IonLabel>
            </IonListHeader>
            <IonItem>
                <IonInput label="Usuario" labelPlacement="stacked" placeholder="Nombre de usuario" autocomplete="username" />
            </IonItem>
            <IonItem>
                <IonInput label="Nombres" labelPlacement="stacked" placeholder="Tus nombres" />
            </IonItem>
            <IonItem>
                <IonInput label="Apellido paterno" labelPlacement="stacked" placeholder="Apellido paterno" />
            </IonItem>
            <IonItem lines="none">
                <IonInput label="Apellido materno" labelPlacement="stacked" placeholder="Apellido materno" />
            </IonItem>
        </IonList>

        {/* Contacto */}
        <IonList inset={true}>
            <IonListHeader>
                <IonLabel>Contacto</IonLabel>
            </IonListHeader>
            <IonItem>
                <IonInput
                    type="email"
                    label="Correo electrónico"
                    labelPlacement="stacked"
                    placeholder="correo@ejemplo.com"
                    autocomplete="email"
                />
            </IonItem>
            <IonItem>
                <IonInput type="tel" label="Teléfono" labelPlacement="stacked" placeholder="999 123 4567" />
            </IonItem>
            <IonItem lines="none">
                <IonInput label="Organización" labelPlacement="stacked" placeholder="Organización (opcional)" />
            </IonItem>
        </IonList>

        {/* Acción principal */}
        <div className="ion-padding">
            <IonButton expand="block">
                <IonIcon slot="start" icon={saveOutline} />
                Guardar cambios
            </IonButton>
            <IonText color="medium">
                <p className="ion-text-center ion-text-wrap" style={{ fontSize: 13 }}>
                    Tus datos se usan únicamente para gestionar tu cuenta dentro de la plataforma SIMDES
                    y no se comparten con terceros.
                </p>
            </IonText>
        </div>
    </AppLayout>
);

export default ProfilePage;
