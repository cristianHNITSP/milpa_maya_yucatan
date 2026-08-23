import { useState, useEffect } from 'react';
import { IonGrid, IonRow, IonCol, IonFab, IonFabButton, IonIcon } from '@ionic/react';
import { addOutline } from 'ionicons/icons';
import { useIonRouter } from '@ionic/react';
import AppLayout from '../components/AppLayout';
import Mecates from '../components/Mecates';
import '../components/Mecates.css';
import { SkeletonCard } from '../components/LoadingSkeletons';
import { useSimulatedLoad } from '../hooks/useSimulatedLoad';
import { parcelas } from './data/mecates.data';
import RequiereCuenta from '../components/ui/RequiereCuenta';
import { useAuth } from '../context/AuthContext';
import { obtenerParcelasTrazadas, onCambioParcelasTrazadas, pedirModoDibujo } from '../utils/parcelasGuardadas';

const MiParcelaPage = () => {
    const [cargando, handleRefresh] = useSimulatedLoad();
    const { esInvitado } = useAuth();
    const router = useIonRouter();

    // Las que el usuario trazó en el mapa (utils/parcelasGuardadas.js) van
    // DELANTE de las de ejemplo: son suyas, y lo último que trazó es lo que
    // viene a mirar.
    const [trazadas, setTrazadas] = useState(obtenerParcelasTrazadas);
    useEffect(() => onCambioParcelasTrazadas(setTrazadas), []);
    const todas = [...trazadas, ...parcelas];

    // Lleva al mapa YA en modo trazado. La bandera se deja antes de navegar
    // porque MapPage la consume en su estado inicial (ver MapPage.jsx).
    const nuevaParcela = () => {
        pedirModoDibujo();
        router.push('/map', 'root', 'replace');
    };

    // El invitado ve la pantalla con el bloqueo dentro, no una redirección: así
    // entiende qué hay aquí y por qué le conviene una cuenta. Sin pull-to-
    // refresh ni barra de carga — no hay nada que recargar.
    if (esInvitado) {
        return (
            <AppLayout title="Mis Parcelas">
                <RequiereCuenta
                    titulo="Necesitas una cuenta"
                    mensaje="Aquí verás tus parcelas y el sistema de riego que le toca a cada una. Entra con tu cuenta para registrarlas."
                />
            </AppLayout>
        );
    }

    return (
        <AppLayout title="Mis Parcelas" onRefresh={handleRefresh} loading={cargando}>
            {cargando ? (
                // Misma grilla que Mecates.jsx (1/2/3 columnas): si el
                // skeleton fuera de una sola columna, al terminar de cargar
                // el contenido real saltaría de golpe a varias columnas.
                //
                // Y la MISMA clase `mecates-grid`, que es la que anula los
                // paddings de ion-grid/ion-col. Sin ella el skeleton nacía 10px
                // más adentro que el título "Mis Parcelas" y que las cards
                // reales, así que al terminar de cargar todo daba un salto
                // lateral. Ver components/Mecates.css.
                <IonGrid className="mecates-grid">
                    <IonRow>
                        {todas.map((p) => (
                            <IonCol key={p.id} size="12" sizeMd="6" sizeLg="4">
                                <SkeletonCard />
                            </IonCol>
                        ))}
                    </IonRow>
                </IonGrid>
            ) : (
                <Mecates parcelas={todas} />
            )}

            {/* Trazar una parcela nueva. Lleva al Mapa, que es donde ocurre;
                el botón vive aquí porque es aquí donde el usuario echa en
                falta una parcela que no tiene. */}
            <IonFab vertical="bottom" horizontal="end" slot="fixed">
                <IonFabButton onClick={nuevaParcela} aria-label="Marcar una parcela nueva en el mapa">
                    <IonIcon icon={addOutline} />
                </IonFabButton>
            </IonFab>
        </AppLayout>
    );
};

export default MiParcelaPage;
