import { useState, useEffect } from 'react';
import { avisoOk, avisoError } from '../utils/avisos';
import {
    IonGrid, IonRow, IonCol, IonFab, IonFabButton, IonIcon,
    IonList, IonListHeader, IonLabel, IonItem, IonNote, IonButton, IonButtons,
    useIonAlert,} from '@ionic/react';
import { addOutline, eyeOffOutline, eyeOutline, refreshOutline, trashOutline } from 'ionicons/icons';
import { useIonRouter } from '@ionic/react';
import AppLayout from '../components/AppLayout';
import FabricaMiniaturas from '../components/FabricaMiniaturas';
import AvisoUbicacion from '../components/AvisoUbicacion';
import {
    ESTADO, consultarPermiso, ubicacionActual,
} from '../utils/permisoUbicacion';
import Mecates from '../components/Mecates';
import Paginador from '../components/Paginador';
import { usePaginaLocal } from '../utils/paginarLocal';
import { usePantallaVisible } from '../utils/cargaPerezosa';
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
    const visible = usePantallaVisible();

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
        if (verEliminadas && visible) cargarEliminadas();
    }, [verEliminadas, visible]);

    const restaurar = async (p) => {
        try {
            await restaurarParcelaTrazada(p.id.split('-')[1]);
            setEliminadas((prev) => prev.filter((x) => x.id !== p.id));
            avisoOk('Parcela restaurada.');
        } catch (err) {
            avisoError(err, 'No se pudo restaurar.');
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
                            avisoOk('Eliminada permanentemente.');
                        } catch (err) {
                            avisoError(err, 'No se pudo eliminar.');
                        }
                    },
                },
            ],
        });

    // Las parcelas del usuario, de verdad — ya no hay lista de ejemplo con
    // la que mezclarlas (pages/data/mecates.data.js quedó solo para los
    // colores de estadoProyecto que sigue leyendo MecateCard.jsx).
    const [todas, setTodas] = useState(obtenerParcelasTrazadas);
    const paginaParcelas = usePaginaLocal(todas);
    // La lista de "Eliminadas" pasa de diez en diez igual que la normal:
    // es la misma lista con el filtro invertido.
    const paginaEliminadas = usePaginaLocal(eliminadas);
    const [cargando, setCargando] = useState(parcelasTrazadasCargando);
    useEffect(() => onCambioParcelasTrazadas((lista, cargandoLista) => {
        setTodas(lista);
        setCargando(cargandoLista);
    }), []);
    // Solo cuando esta pestaña está a la vista. Ionic mantiene montadas las
    // páginas de las otras pestañas, así que sin esto la lista se pedía
    // estando en el mapa (ver utils/cargaPerezosa.js).
    useEffect(() => {
        if (!esInvitado && visible) recargarParcelasTrazadas();
    }, [esInvitado, visible]);

    // Lleva al mapa YA en modo trazado. La bandera se deja antes de navegar
    // porque MapPage la consume en su estado inicial (ver MapPage.jsx).
    const nuevaParcela = async () => {
        // Si la ubicación está concedida, se arranca ahí. No se PIDE aquí:
        // el permiso se pide en su tarjeta, con su explicación; robarle el
        // diálogo a un botón de "Nueva parcela" es justo lo que hace que la
        // gente diga que no. Sin permiso, se sigue igual que siempre.
        let centro = null;
        if (await consultarPermiso() === ESTADO.CONCEDIDO) {
            // Con TOPE. `getCurrentPosition` puede tardar sus buenos segundos
            // con el GPS frío o bajo techo, y esto está en el camino de un
            // botón: quedarse esperando convierte "Nueva parcela" en un botón
            // que no responde. La ubicación es una comodidad —centra el mapa—,
            // no un requisito: si no llega a tiempo, se sigue sin ella.
            centro = await Promise.race([
                ubicacionActual(),
                new Promise((r) => setTimeout(() => r(null), 2500)),
            ]);
        }
        pedirModoDibujo(centro);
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
        <AppLayout
            title="Mis Parcelas"
            onRefresh={handleRefresh}
            loading={cargando}
            /* Trazar una parcela nueva. Lleva al Mapa, que es donde ocurre; el
               botón vive aquí porque es aquí donde se echa en falta una parcela
               que no se tiene. Va por prop y no dentro de `children` porque
               `slot="fixed"` solo funciona en hijos directos de ion-content —
               dentro del div de columnas quedaba pegado a la primera tarjeta. */
            fab={!esInvitado && !verEliminadas && (
                <IonFab vertical="bottom" horizontal="end" slot="fixed">
                    <IonFabButton onClick={nuevaParcela} aria-label="Marcar una parcela nueva en el mapa">
                        <IonIcon icon={addOutline} />
                    </IonFabButton>
                </IonFab>
            )}
        >
            {/* El ÚNICO mapa de esta pantalla: dibuja las vistas previas de
                todas las tarjetas, una tras otra, fuera de pantalla. Antes
                cada tarjeta montaba el suyo — un contexto WebGL por tarjeta,
                y el navegador solo aguanta unos pocos. Ver la cabecera de
                utils/miniaturasParcela.js. */}
            <FabricaMiniaturas />

            {/* El permiso de ubicación se pide AQUÍ y no al arrancar la app.
                Un diálogo del sistema nada más abrir, sin contexto de para
                qué, es la forma más rápida de que alguien pulse "No
                permitir" — y ese no es caro: en Android e iOS el segundo
                rechazo equivale a "no volver a preguntar". Esta es la
                pantalla desde la que se va a marcar una parcela, así que
                aquí la pregunta tiene un porqué a la vista. Se calla sola
                cuando el permiso ya está dado. */}
            <AvisoUbicacion />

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
                        {paginaEliminadas.items.map((p, i) => (
                            <IonItem key={p.id} lines={i === paginaEliminadas.items.length - 1 ? 'none' : 'full'}>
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
                        <Paginador
                            meta={paginaEliminadas.meta}
                            onPagina={paginaEliminadas.irAPagina}
                            etiqueta="parcelas eliminadas"
                        />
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
                        <>
                            {/* De diez en diez, como el resto de la app. La
                                DESCARGA sigue trayendo todas: el mapa las
                                necesita enteras para dibujarlas y los
                                indicadores se calculan sobre el total. Lo que
                                se trocea es la vista. */}
                            <Mecates parcelas={paginaParcelas.items} />
                            <Paginador
                                meta={paginaParcelas.meta}
                                onPagina={paginaParcelas.irAPagina}
                                etiqueta="parcelas"
                            />
                        </>
                    )}

                </>
            )}
        </AppLayout>
    );
};

export default MiParcelaPage;
