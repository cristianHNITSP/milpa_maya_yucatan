import { IonContent, IonPage } from '@ionic/react';
import AppHeader from './AppHeader';

const AppLayout = ({ title, children, scrollY = true }) => (
    <IonPage>
        <AppHeader title={title} />
        <IonContent scrollY={scrollY} color="light">
            {children}
        </IonContent>
    </IonPage>
);

export default AppLayout;
