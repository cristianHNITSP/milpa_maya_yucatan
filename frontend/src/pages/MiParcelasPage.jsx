import { useState, useEffect } from 'react';
import {
    IonGrid, IonRow, IonCol, IonFab, IonFabButton, IonIcon,
    IonList, IonListHeader, IonLabel, IonItem, IonNote, IonButton, IonButtons,
    useIonAlert, useIonToast,
} from '@ionic/react';
import { addOutline, eyeOffOutline, eyeOutline, refreshOutline, trashOutline } from 'ionicons/icons';
import { useIonRouter } from '@ionic/react';
import AppLayout from '../components/AppLayout';
import Mecates from '../components/Mecates';
import '../components/Mecates.css';
import { SkeletonCard, SkeletonList } from '../components/LoadingSkeletons';
import RequiereCuenta from '../components/ui/RequiereCuenta';
import { useAuth } from '../context/AuthContext';
import {
    obtenerParcelasTrazadas, parcelasTrazadasCargando, onCambioParcelasTrazadas,
    recargarParcelasTrazadas, pedirModoDibujo,
    obtenerParcelasEliminadas, restaurarParcelaTrazada, eliminarParcelaTrazadaPermanente,
} from '../utils/parcelasGuardadas';

const MiParcelaPage = () => {
    const { esInvitado } = useAuth();
    const router = useIonRouter();
    const [presentAlert] = useIonAlert();
    const [presentToast] = useIonToast();

    // Vista "Parcelas eliminadas" — aparte de la lista principal (nunca
    // mezclada con nada de Auditoría, que ni existe para un usuario final).
    const [verEliminadas, setVerEliminadas] = useState(false);
    const [eliminadas, setEliminadas] = useState([]);
    const [cargandoEliminadas, setCargandoEliminadas] = useState(false);

    const cargarEliminadas = () =>
        Promise.resolve().then(() => setCargandoEliminadas(true))
            .then(() => obtenerParcelasEliminadas())
            .then(setEliminadas)
            .catch(() => setEliminadas([]))
            .finally(() => setCargandoEliminadas(false));

    useEffect(() => {
        if (verEliminadas) cargarEliminadas();
    }, [verEliminadas]);

    const restaurar = async (p) => {
        try {
            await restaurarParcelaTrazada(p.id.split('-')[1]);
            setEliminadas((prev) => prev.filter((x) => x.id !== p.id));
            presentToast({ message: 'Parcela restaurada.', duration: 2000, color: 'success' });
        } catch (err) {
            presentToast({ message: err.data?.error || 'No se pudo restaurar.', duration: 2600, color: 'danger' });
        }
    };

    const eliminarPermanente = (p) =>
        presentAlert({
            header: 'Eliminar permanentemente',
            message: `Esto borra "${p.nombre}" para siempre. No se puede deshacer.`,
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar para siempre',
                    role: 'destructive',
                    handler: async () => {
                        try {
                            await eliminarParcelaTrazadaPermanente(p.id.split('-')[1]);
                            setEliminadas((prev) => prev.filter((x) => x.id !== p.id));
                            presentToast({ message: 'Eliminada permanentemente.', duration: 2000, color: 'success' });
                        } catch (err) {
                            presentToast({ message: err.data?.error || 'No se pudo eliminar.', duration: 2600, color: 'danger' });
                        }
                    },
                },
            ],
        });

    // Las parcelas del usuario, de verdad — ya no hay lista de ejemplo con
    // la que mezclarlas (pages/data/mecates.data.js quedó solo para los
    // colores de estadoProyecto que sigue leyendo MecateCard.jsx).
    const [todas, setTodas] = useState(obtenerParcelasTrazadas);
    const [cargando, setCargando] = useState(parcelasTrazadasCargando);
    useEffect(() => onCambioParcelasTrazadas((lista, cargandoLista) => {
        setTodas(lista);
        setCargando(cargandoLista);
    }), []);
    useEffect(() => {
        if (!esInvitado) recargarParcelasTrazadas();
    }, [esInvitado]);

    // Lleva al mapa YA en modo trazado. La bandera se deja antes de navegar
    // porque MapPage la consume en su estado inicial (ver MapPage.jsx).
    const nuevaParcela = () => {
        pedirModoDibujo();
        router.push('/map', 'root', 'replace');
    };

    const handleRefresh = async (event) => {
        await recargarParcelasTrazadas();
        event?.detail?.complete?.();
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
            {/* Botón "Eliminadas": misma idea que AdminResumenPage.jsx — vista
                propia, aparte de la lista principal. */}
            <IonList inset>
                <IonItem lines="none">
                    <IonButtons slot="end" style={{ marginLeft: 'auto' }}>
                        <IonButton onClick={() => setVerEliminadas((v) => !v)}>
                            <IonIcon slot="start" icon={verEliminadas ? eyeOutline : eyeOffOutline} />
                            {verEliminadas ? 'Ver mis parcelas' : 'Parcelas eliminadas'}
                        </IonButton>
                    </IonButtons>
                </IonItem>
            </IonList>

            {verEliminadas ? (
                cargandoEliminadas ? (
                    <SkeletonList title="Parcelas eliminadas" rows={2} />
                ) : (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Parcelas eliminadas</IonLabel>
                        </IonListHeader>
                        {eliminadas.length === 0 && (
                            <IonItem lines="none">
                                <IonNote>No hay parcelas eliminadas.</IonNote>
                            </IonItem>
                        )}
                        {eliminadas.map((p, i) => (
                            <IonItem key={p.id} lines={i === eliminadas.length - 1 ? 'none' : 'full'}>
                                <IonLabel>
                                    <h3 style={{ fontWeight: 600 }}>{p.nombre}</h3>
                                    <IonNote>{p.cultivo}</IonNote>
                                </IonLabel>
                                <IonButtons slot="end">
                                    <IonButton onClick={() => restaurar(p)}>
                                        <IonIcon slot="start" icon={refreshOutline} />
                                        Restaurar
                                    </IonButton>
                                    <IonButton color="danger" onClick={() => eliminarPermanente(p)}>
                                        <IonIcon slot="start" icon={trashOutline} />
                                        Eliminar
                                    </IonButton>
                                </IonButtons>
                            </IonItem>
                        ))}
                    </IonList>
                )
            ) : (
                <>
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
                </>
            )}
        </AppLayout>
    );
};

export default MiParcelaPage;
